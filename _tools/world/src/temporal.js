// The picture over time. Every frame looks at the world from a slightly different point inside each pixel;
// this pass finds where every pixel was a moment ago, adds the new look to what is already known about it, and
// so ends up with dozens of samples a pixel for the price of one. It takes the place of multisampling (which
// only ever helped the edges of geometry, and none of the flecks inside a leaf), it smooths whatever is drawn
// with a little noise (soft shadows, sunbeams, occlusion, one level of detail giving way to the next), and it
// can enlarge: the scene may be drawn at half the pixels and put together at full size.
//
//   where was it     from the depth buffer and the two cameras; an animal adds its own step (motion.js). The car
//                    that flies past the lens is a rigid body, so what lies inside its box is looked up where the
//                    body was
//   what is here     each pixel is marked: 0 the world, 1 something that can move, 2 something that is moving.
//                    Where what moved has been and gone, or has just arrived, the picture starts afresh instead of
//                    keeping a trace of what was there
//   is it still so   the old colour has to lie within the spread of the new colours round the pixel
//   how much of each the longer a pixel has been known, the less one frame counts
import * as THREE from 'three/webgpu';
import {
    Fn, If, select, vec2, vec3, vec4, float, uniform, texture, passTexture, screenUV, floor, max, min, mix, exp, dot, sqrt, abs, clamp, saturate, length, perspectiveDepthToViewZ, context,
} from 'three/tsl';
import { smoothstep } from './tsl.js';

const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
const PHASES = 32;

// colours are compared and mixed on a curve, so that one glint among eight dark leaves does not flicker
const squash = (c, e) => c.mul(e).div(max(c.r, max(c.g, c.b)).mul(e).add(1));
const unsquash = (c, e) => c.div(max(float(1).sub(max(c.r, max(c.g, c.b))), 0.004)).div(e);
// (a broken value, not a number, would spread from frame to frame until it filled the picture: it is dropped here)
const clean = (c) => vec3(c.r.greaterThanEqual(0).select(min(c.r, 400), 0), c.g.greaterThanEqual(0).select(min(c.g, 400), 0), c.b.greaterThanEqual(0).select(min(c.b, 400), 0));
const toY = (c) => vec3(dot(c, vec3(0.25, 0.5, 0.25)), dot(c, vec3(0.5, 0, -0.5)), dot(c, vec3(-0.25, 0.5, -0.25)));
const fromY = (c) => { const t = c.x.sub(c.z); return vec3(t.add(c.y), c.x.add(c.z), t.sub(c.y)); };

export class Temporal extends THREE.Node {
    static get type() { return 'IslandTemporal'; }

    // color, depth, step: texture nodes at the size the scene is drawn; exposure: a number node, roughly 1 / white
    constructor(color, depth, camera, exposure, step) {
        super('vec4');
        this.updateBeforeType = THREE.NodeUpdateType.FRAME;
        this.color = color; this.depth = depth; this.camera = camera; this.exposure = exposure; this.step = step;
        const rt = (n) => { const t = new THREE.RenderTarget(1, 1, { depthBuffer: false, type: THREE.HalfFloatType }); t.texture.name = n; return t; };
        this.rtA = rt('temporal a'); this.rtB = rt('temporal b');
        this.out = passTexture(this, this.rtA.texture); this.past = texture(this.rtB.texture);
        this.quad = new THREE.QuadMesh(new THREE.NodeMaterial()); this.quad.name = 'temporal';
        const v3 = () => uniform(new THREE.Vector3()), v2 = () => uniform(new THREE.Vector2(1, 1));
        this.now = { r: v3(), u: v3(), f: v3(), t: v2() }; this.was = { r: v3(), u: v3(), f: v3(), t: v2() };
        this.eye = new THREE.Vector3(); this.moved = v3(); this.jitter = v2(); this.inSize = v2(); this.outSize = v2(); this.near = uniform(0.5); this.far = uniform(1000);
        this.keep = uniform(0.045); this.fresh = uniform(1); this.phase = 0; this.proj = new THREE.Matrix4(); this.inv = new THREE.Matrix4(); this.started = false; this.state = undefined; this.cut = false;
        // the body: an object, and the middle and half size of its box in its own space
        this.body = null; this.mid = new THREE.Vector3(); this.half = new THREE.Vector3(1, 1, 1);
        this.inBox = uniform(new THREE.Matrix4()); this.carry = uniform(new THREE.Matrix4()); this.bodyWas = new THREE.Matrix4(); this.bodySeen = false;
    }

    follow(body, mid, half) { this.body = body; this.mid.copy(mid); this.half.copy(half); }

    getTextureNode() { return this.out; }

    // Called round the drawing of a frame: nudges the lens by a fraction of a pixel, and puts it back.
    begin(renderer, scale) {
        const cam = this.camera, s = renderer.getDrawingBufferSize(_size), w = Math.floor(s.x * scale), h = Math.floor(s.y * scale);
        this.phase = (this.phase + 1) % PHASES;
        const jx = halton(this.phase + 1, 2) - 0.5, jy = halton(this.phase + 1, 3) - 0.5;
        this.jitter.value.set(jx, jy); this.inSize.value.set(w, h);
        this.proj.copy(cam.projectionMatrix); this.inv.copy(cam.projectionMatrixInverse);
        cam.projectionMatrix.premultiply(_m.makeTranslation((-2 * jx) / w, (2 * jy) / h, 0));
        cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    }

    end() { this.camera.projectionMatrix.copy(this.proj); this.camera.projectionMatrixInverse.copy(this.inv); }

    updateBefore({ renderer }) {
        const s = renderer.getDrawingBufferSize(_size), cam = this.camera, N = this.now, W = this.was;
        let fresh = !this.started || this.cut; this.started = true; this.cut = false;
        if (this.rtA.width !== s.x || this.rtA.height !== s.y) { this.rtA.setSize(s.x, s.y); this.rtB.setSize(s.x, s.y); fresh = true; }
        this.outSize.value.set(s.x, s.y);
        for (const k of ['r', 'u', 'f', 't']) W[k].value.copy(N[k].value);
        cam.matrixWorld.extractBasis(N.r.value, N.u.value, N.f.value); N.f.value.negate();
        const ty = Math.tan((cam.fov * Math.PI) / 360); N.t.value.set(ty * cam.aspect, ty);
        this.moved.value.copy(cam.position).sub(this.eye); this.eye.copy(cam.position);
        // (both seen from the eye, so that no large numbers are lost in the shader: where a point is in the body's
        // box, and where that point of the body was a frame ago)
        const B = this.body;
        if (B && B.visible) {
            B.updateWorldMatrix(true, false);              // (the scene itself is only drawn further down, when the pass asks for it)
            const E = _m.makeTranslation(cam.position.x, cam.position.y, cam.position.z), toBody = _n.copy(B.matrixWorld).invert().multiply(E);
            this.carry.value.copy(this.bodySeen ? this.bodyWas : B.matrixWorld).multiply(toBody).premultiply(_o.makeTranslation(this.moved.value.x - cam.position.x, this.moved.value.y - cam.position.y, this.moved.value.z - cam.position.z));
            this.inBox.value.makeScale(1 / this.half.x, 1 / this.half.y, 1 / this.half.z).multiply(_o.makeTranslation(-this.mid.x, -this.mid.y, -this.mid.z)).multiply(toBody);
            this.bodyWas.copy(B.matrixWorld); this.bodySeen = true;
        } else { this.inBox.value.makeScale(0, 0, 0).setPosition(9, 9, 9); this.bodySeen = false; }
        // a cut (a jump to another stop): nothing of the last picture belongs in this one
        if (this.moved.value.length() > 60 || N.f.value.dot(W.f.value) < 0.8) fresh = true;
        this.fresh.value = fresh ? 1 : 0; this.near.value = cam.near; this.far.value = cam.far;
        const t = this.rtA; this.rtA = this.rtB; this.rtB = t;
        this.out.value = this.rtA.texture; this.past.value = this.rtB.texture;
        this.state = THREE.RendererUtils.resetRendererState(renderer, this.state);
        renderer.setRenderTarget(this.rtA); this.quad.render(renderer); renderer.setRenderTarget(null);
        THREE.RendererUtils.restoreRendererState(renderer, this.state);
    }

    setup(builder) {
        const { color, depth, step, past, now, was, exposure: e } = this;
        this.quad.material.contextNode = context(builder.getSharedContext());
        this.quad.material.fragmentNode = Fn(() => {
            const inS = this.inSize, P = screenUV.mul(inS), cell = floor(P.sub(this.jitter)).toVar();
            const grow = max(this.outSize.x.div(inS.x), 1.0);
            // ---- the new look: the nine samples nearest this pixel, weighted by how near each really fell
            const sum = vec3(0).toVar(), ws = float(0).toVar(), top = float(0).toVar(), m1 = vec3(0).toVar(), m2 = vec3(0).toVar(), dMin = float(2).toVar(), front = vec2(0).toVar();
            for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
                const at = cell.add(vec2(x + 0.5, y + 0.5)).toConst(), q = clamp(at.div(inS), vec2(0), vec2(1)).toConst();
                const seen = color.sample(q).toConst(), c = toY(squash(clean(seen.rgb), e)).toConst(), d = at.add(this.jitter).sub(P).mul(grow).toConst();
                const w = exp(dot(d, d).mul(-2.0)).toConst();
                sum.addAssign(c.mul(w)); ws.addAssign(w); top.assign(max(top, w));
                m1.addAssign(c); m2.addAssign(c.mul(c));
                const dz = depth.sample(q).r.toConst();
                If(dz.lessThan(dMin), () => { dMin.assign(dz); front.assign(q); });
            }
            const fresh = sum.div(max(ws, 1e-4)).toVar(), mean = m1.div(9).toConst(), dev = sqrt(max(m2.div(9).sub(mean.mul(mean)), 0)).toConst();
            // ---- where it was
            const z = perspectiveDepthToViewZ(dMin, this.near, this.far).negate();
            const ray = now.f.add(now.r.mul(screenUV.x.mul(2).sub(1).mul(now.t.x))).add(now.u.mul(float(1).sub(screenUV.y.mul(2)).mul(now.t.y)));
            const seen = ray.mul(z).toConst(), box = abs(this.inBox.mul(vec4(seen, 1)).xyz).toConst(), onBody = max(box.x, max(box.y, box.z)).lessThan(1).toConst();
            const rel = select(onBody, this.carry.mul(vec4(seen, 1)).xyz, seen.add(this.moved)).toConst(), fz = max(dot(rel, was.f), 1e-3);
            // (at an edge the nearer of the two sides says how it moved: its outline goes with it)
            const own = step.sample(front).xy.toConst(), told = color.sample(front).a.toConst(), able = told.lessThan(0.6).toConst();
            const kind = select(onBody.or(able.and(length(own.mul(this.outSize)).greaterThan(0.4))), float(2), select(able, float(1), float(0))).toConst();
            const old = vec2(dot(rel, was.r).div(fz.mul(was.t.x)), dot(rel, was.u).div(fz.mul(was.t.y)).negate()).mul(0.5).add(0.5).add(own).toConst();
            const speed = length(old.sub(screenUV).mul(this.outSize)).toConst();
            const lost = old.x.lessThan(0).or(old.x.greaterThan(1)).or(old.y.lessThan(0)).or(old.y.greaterThan(1)).or(this.fresh.greaterThan(0.5));
            // ---- the old picture there, read with a sharp filter (a plain one would blur a little more every frame)
            const S = this.outSize, pos = old.mul(S), c0 = floor(pos.sub(0.5)).add(0.5).toConst(), f = pos.sub(c0).toConst();
            const w0 = f.mul(f.mul(float(1).sub(f.mul(0.5))).sub(0.5)), w1 = f.mul(f).mul(f.mul(1.5).sub(2.5)).add(1), w2 = f.mul(f.mul(float(2).sub(f.mul(1.5))).add(0.5)), w3 = f.mul(f).mul(f.mul(0.5).sub(0.5));
            const w12 = w1.add(w2).toConst(), t12 = c0.add(w2.div(w12)).div(S).toConst(), t0 = c0.sub(1).div(S).toConst(), t3 = c0.add(2).div(S).toConst();
            const taps = [[t12.x, t0.y, w12.x.mul(w0.y)], [t0.x, t12.y, w0.x.mul(w12.y)], [t12.x, t12.y, w12.x.mul(w12.y)], [t3.x, t12.y, w3.x.mul(w12.y)], [t12.x, t3.y, w12.x.mul(w3.y)]];
            const h = vec3(0).toVar(), hw = float(0).toVar();
            for (const [x, y, w] of taps) { const k = w.toConst(); h.addAssign(past.sample(vec2(x, y)).rgb.mul(k)); hw.addAssign(k); }
            const hist = clamp(h.div(hw), vec3(-1), vec3(1)).toVar(), mark = past.sample(floor(old.mul(S)).add(0.5).div(S)).a.toVar();
            // (the body slides by parts of a pixel, and along its outline the nearest pixel of the old picture is now on it, now beside it:
            // it has been known if any of the four round the place was)
            If(onBody, () => { for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) mark.assign(max(mark, past.sample(c0.add(vec2(x, y)).div(S)).a)); });
            const known = mark.fract().mul(64).toVar();
            // (the mark is the whole part, the count what is left: read from one pixel, for a blend of two marks is a third)
            const before = floor(mark).toConst(), swapped = abs(kind.sub(before)).greaterThan(1.5);
            // ---- the old colour has to be a colour that could be here now
            const spread = dev.mul(mix(1.7, 0.95, saturate(speed.mul(0.5)))).add(0.0015);
            const off = hist.sub(mean).toConst(), r3 = abs(off).div(spread).toConst(), over = max(r3.x, max(r3.y, r3.z)).toConst();
            If(over.greaterThan(1), () => { hist.assign(mean.add(off.div(over))); known.mulAssign(mix(1.0, 0.5, saturate(over.sub(1).mul(0.5)))); });
            // (what moves changes its light and its shape as it goes: there the last few frames count)
            // (and below nought is what flies with the body but is only light on what lies behind it, a jet: no place in the old picture is its own)
            known.assign(min(known, select(told.lessThan(-0.1), float(1.5), select(kind.greaterThan(0.5), float(14), float(64)))));
            // (nor does water ever lie still, or smoke, though the place where it is does: short waves would run together, and billows into streaks)
            If(told.greaterThan(0.62).and(told.lessThan(0.95)), () => { known.assign(min(known, 5)); });
            // ---- together
            const gone = lost.or(swapped).toConst(), n = gone.select(float(0), known).toConst();
            const floorA = mix(this.keep, this.keep.mul(2.2), saturate(speed.mul(0.25)));
            const a = max(float(1).div(n.add(1)), floorA).mul(mix(1.0, saturate(top.mul(1.6)), saturate(n.sub(0.5)))).toConst();
            const got = mix(hist, fresh, gone.select(float(1), a));
            return vec4(max(got.x, 0), got.yz, min(n.add(1), 60).div(64).add(kind));
        })();
        this.quad.material.needsUpdate = true;
        const props = builder.getNodeProperties(this); props.textureNode = this.out;
        return this.out;
    }

    // The finished colour at a pixel, in the scene's own light, with the slight softness of the averaging taken out
    // again (more of it on what moves on its own: that is gathered from fewer frames, and is what one looks at).
    // Where a picture has only just begun to gather (round a wing that beats, behind a head that turns) an
    // edge still shows the steps of the few pixels it was drawn in: there it is smoothed along itself instead.
    resolved(sharp = 0.35) {
        const t = this.out, px = vec2(1).div(this.outSize), e = this.exposure;
        const c4 = t.sample(screenUV).toConst(), c = c4.rgb.toVar(), young = smoothstep(10.0, 3.0, c4.a.fract().mul(64)).toConst();
        const l = (x, y) => t.sample(screenUV.add(vec2(x, y).mul(px))).toConst();
        const la = l(1, 0), lb = l(-1, 0), ld = l(0, 1), lg = l(0, -1), a = la.x, b = lb.x, d = ld.x, g = lg.x;
        // (not along the outline of what flies past: that is only as fine as the few frames it is known from, and sharpened it is a row of teeth)
        const same = max(max(abs(la.a.floor().sub(c4.a.floor())), abs(lb.a.floor().sub(c4.a.floor()))), max(abs(ld.a.floor().sub(c4.a.floor())), abs(lg.a.floor().sub(c4.a.floor())))).lessThan(1.5).toConst();
        const lo = min(c.x, min(min(a, b), min(d, g))), hi = max(c.x, max(max(a, b), max(d, g)));
        const y = clamp(c.x.add(c.x.mul(4).sub(a).sub(b).sub(d).sub(g).mul(select(c4.a.greaterThan(1.99), select(same, float(Math.min(1, sharp * 1.6)), float(0)), float(sharp)).mul(0.25))), mix(c.x, lo, 0.6), mix(c.x, hi, 0.6)).toConst();
        c.assign(vec3(y, c.yz.mul(y.div(max(c.x, 1e-4)))));
        If(young.greaterThan(0.01), () => {
            const step = max(this.outSize.x.div(this.inSize.x), 1.0).toConst(), h = step.mul(0.75).toConst();
            const at = (o) => t.sample(screenUV.add(o.mul(px))).rgb;
            const nw = at(vec2(-1, -1).mul(h)).x.toConst(), ne = at(vec2(1, -1).mul(h)).x.toConst(), sw = at(vec2(-1, 1).mul(h)).x.toConst(), se = at(vec2(1, 1).mul(h)).x.toConst();
            const least = min(c4.x, min(min(nw, ne), min(sw, se))).toConst(), most = max(c4.x, max(max(nw, ne), max(sw, se))).toConst();
            // along the edge: across it is where the light changes
            const dir = vec2(nw.add(ne).sub(sw).sub(se), ne.add(se).sub(nw).sub(sw)).toVar();
            const slack = max(nw.add(ne).add(sw).add(se).mul(0.03), 0.008);
            dir.assign(clamp(dir.div(min(abs(dir.x), abs(dir.y)).add(slack)), vec2(-7), vec2(7)).mul(step));
            const near = at(dir.mul(-1 / 6)).add(at(dir.mul(1 / 6))).mul(0.5).toConst();
            const wide = near.mul(0.5).add(at(dir.mul(-0.5)).add(at(dir.mul(0.5))).mul(0.25)).toConst();
            const along = wide.x.lessThan(least).or(wide.x.greaterThan(most)).select(near, wide);
            c.assign(mix(c, along, young.mul(smoothstep(0.02, 0.08, most.sub(least)))));
        });
        return unsquash(clamp(fromY(c), vec3(0), vec3(0.996)), e);
    }

    dispose() { this.rtA.dispose(); this.rtB.dispose(); this.quad.material.dispose(); }
}
const _size = new THREE.Vector2(), _m = new THREE.Matrix4(), _n = new THREE.Matrix4(), _o = new THREE.Matrix4();
