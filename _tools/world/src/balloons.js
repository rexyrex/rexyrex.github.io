// Toy balloons adrift over the sea cliffs. Rubber blown thin lets light through: the sun goes in at one side and
// lights the inside of the other, so that a balloon seen against the light glows, and not evenly: most toward the
// crown and the side where the sun comes in, less and deeper toward the rim, where one looks through more rubber,
// and at the neck, where it was hardly stretched, least of all. On top of that lies a thin gloss, for rubber is no
// lacquer: the sky above, the sea below, one soft into the other, and one blurred sun. All of them are one draw, their strings another,
// and where each is at a moment is a function of the clock (on both sides: see `where`).
import * as THREE from 'three/webgpu';
import {
    Fn, attribute, vec2, vec3, float, mix, max, min, abs, sign, atan, reflect, normalize, dot, cross, sin, cos, pow, exp, length, saturate, texture, positionGeometry, normalGeometry, normalLocal, cameraPosition, cameraProjectionMatrix, screenSize, positionWorld, varying, output, vec4, uniform,
} from 'three/tsl';
import { smoothstep, time, grain } from './tsl.js';
import { mulberry32, lerp } from './noise.js';
import { turned } from './shapes.js';
import { thins } from './far.js';
import { moves } from './motion.js';

// what the rubber lets through, thin
const TINTS = [[0.70, 0.016, 0.026], [0.72, 0.03, 0.06], [0.46, 0.006, 0.035], [0.84, 0.15, 0.02], [0.88, 0.50, 0.035], [0.03, 0.20, 0.66]];

const GONE = 330;                         // metres from the lens at which the last of them has thinned away

export function createBalloons({ island, places, quality, atmosphere, noiseTex }) {
    const group = new THREE.Group(); group.name = 'balloons';
    const rnd = mulberry32(99), ground = (x, z) => island.heightAt(x, z), n = Math.round(26 * Math.min(1, quality.fauna + 0.3)), fine = quality.post > 0;
    // an egg: half an ellipse over the belly, and under it one sweep down into the neck; the knot; and the rolled lip
    // that sticks out below it
    const prof = [], UP = fine ? 11 : 6, DOWN = fine ? 15 : 7, bez = (a, b, c, d, t) => { const u = 1 - t; return a * u * u * u + 3 * b * u * u * t + 3 * c * u * t * t + d * t * t * t; };
    for (let i = 0; i <= UP; i++) { const q = (1 - i / UP) * Math.PI / 2; prof.push([0.985 * Math.cos(q), 0.02 + 1.03 * Math.sin(q)]); }
    for (let i = 1; i <= DOWN; i++) { const t = i / DOWN; prof.push([bez(0.985, 0.99, 0.4, 0.072, t), bez(0.02, -0.7, -1.02, -1.35, t)]); }
    prof.push([0.1, -1.362], [0.112, -1.385], [0.085, -1.408], [0.055, -1.418], [0.075, -1.45], [0.125, -1.485], [0.158, -1.497], [0.17, -1.512], [0.158, -1.526], [0.14, -1.516], [0.05, -1.44]);
    const shape = turned(prof.reverse(), { steps: fine ? 30 : 16, crease: -1 });
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(shape.p), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(shape.n), 3)); g.setIndex(shape.idx);
    const A = new Float32Array(n * 4), B = new Float32Array(n * 4), T = new Float32Array(n * 3), list = [];
    const pl = places.find((q) => q.id === 'balloons'), fx0 = pl.look[0] - pl.cam[0], fz0 = pl.look[2] - pl.cam[2], fl = Math.hypot(fx0, fz0), fx = fx0 / fl, fz = fz0 / fl;
    for (let i = 0; i < n; i++) {
        // spread through what the camera at this stop sees: out over the water, near and far, high and low
        const t = lerp(30, 185, Math.pow((i + rnd()) / n, 0.9)), lat = (rnd() - 0.5) * 0.92 * t, r = lerp(0.85, 2.05, rnd());
        const x = pl.cam[0] + fx * t - fz * lat, z = pl.cam[2] + fz * t + fx * lat, y = Math.max(Math.max(0, ground(x, z)) + 9, pl.cam[1] + t * lerp(-0.36, 0.2, rnd())), seed = rnd();
        A.set([x, y, z, r], i * 4); B.set([seed, lerp(1.0, 1.24, rnd()), rnd() * 6.283, 1], i * 4);
        const c = TINTS[i % 3 ? Math.floor(rnd() * TINTS.length) : Math.floor(rnd() * 3)], k = lerp(0.85, 1.1, rnd()); T.set(c.map((v) => Math.min(0.97, v * k)), i * 3);
        list.push({ base: new THREE.Vector3(x, y, z), mesh: { position: new THREE.Vector3(x, y, z) }, r, seed, alive: true });
    }
    // (the one that looks largest from here hangs in the open sky, clear of the stack: over the rock it would hide its shoulder)
    {
        let k = 0, best = 0; list.forEach((q, i) => { const w = q.r / Math.hypot(q.base.x - pl.cam[0], q.base.y - pl.cam[1], q.base.z - pl.cam[2]); if (w > best) { best = w; k = i; } });
        const q = list[k], t = (q.base.x - pl.cam[0]) * fx + (q.base.z - pl.cam[2]) * fz; q.base.x += fz * 0.29 * t; q.base.z -= fx * 0.29 * t; q.base.y += 0.13 * t; A.set([q.base.x, q.base.y, q.base.z], k * 4);
    }
    // (none is cut by a rock's edge: seen from the lookout each hangs clear of the stacks with room to drift, or is moved aside until it does)
    {
        const [ex, ey, ez] = pl.cam, hidden = (x, y, z, r) => {
            for (const [a, h] of [[-r - 2.2, 0], [r + 2.2, 0], [0, 0], [0, -r * 1.6 - 0.8]]) {
                const X = x - fz * a, Z = z + fx * a, Y = y + h, l = Math.hypot(X - ex, Z - ez);
                for (let s = 14; s < l + r + 1; s += 1.5) { const u = s / l; if (ground(ex + (X - ex) * u, ez + (Z - ez) * u) > ey + (Y - ey) * Math.min(u, 1)) return true; }
            }
            return false;
        };
        list.forEach((q, i) => {
            const { x, y, z } = q.base; if (!hidden(x, y, z, q.r)) return;
            for (let k = 1; k < 34; k++) for (const e of i % 2 ? [1, -1] : [-1, 1]) { const X = x - fz * k * 1.3 * e, Z = z + fx * k * 1.3 * e; if (!hidden(X, y, Z, q.r)) { q.base.x = X; q.base.z = Z; A.set([X, y, Z], i * 4); return; } }
        });
    }
    const aB = new THREE.InstancedBufferAttribute(B, 4);
    const own = (geo) => { geo.setAttribute('bA', new THREE.InstancedBufferAttribute(A, 4)); geo.setAttribute('bB', aB); geo.setAttribute('bT', new THREE.InstancedBufferAttribute(T, 3)); geo.instanceCount = n; geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(pl.cam[0] + fx * 100, pl.cam[1], pl.cam[2] + fz * 100), 150); return geo; };
    const a = attribute('bA', 'vec4'), b = attribute('bB', 'vec4'), tint = varying(attribute('bT', 'vec3'));
    // where one is: it bobs and drifts, and leans the way it is going
    // (told twice, for this moment and for the frame before: with that the picture that is gathered over time follows each of them)
    const was = uniform(0), driftAt = (time) => vec3(sin(time.mul(0.16).add(b.x.mul(9))).mul(1.4), sin(time.mul(0.29).add(b.x.mul(20))).mul(0.75), 0), here = a.xyz.add(driftAt(time));
    const tiltAt = (time) => vec2(cos(time.mul(0.16).add(b.x.mul(9))).mul(0.13).add(pow(abs(sin(b.x.mul(131))), 1.6).mul(sign(sin(b.x.mul(131)))).mul(0.36)), sin(time.mul(0.37).add(b.x.mul(33))).mul(0.1).add(sin(b.x.mul(217)).mul(0.2))), tilt = tiltAt(time);
    // how full it was blown: a slack one hangs in a long neck, a tight one is round down to the knot
    const full = sin(b.x.mul(77)).mul(0.5).add(0.5), waist = smoothstep(0.1, -0.85, positionGeometry.y).mul(smoothstep(-1.42, -1.0, positionGeometry.y)).mul(full.sub(0.6).mul(0.34)).add(1).mul(smoothstep(-0.1, 0.95, positionGeometry.y).mul(sin(b.x.mul(91)).mul(0.05)).add(1));
    const lean = (v, tilt) => normalize(vec3(v.x.add(v.y.mul(tilt.x)), v.y.sub(v.x.mul(tilt.x)).sub(v.z.mul(tilt.y)), v.z.add(v.y.mul(tilt.y)))).mul(length(v));
    const spin = (v) => vec3(v.x.mul(cos(b.z)).sub(v.z.mul(sin(b.z))), v.y, v.x.mul(sin(b.z)).add(v.z.mul(cos(b.z))));

    const m = new THREE.MeshStandardNodeMaterial();
    // (none is quite round: a little out of true, longer or squatter; and round the knot the slack rubber is drawn into folds)
    const about = atan(positionGeometry.z, positionGeometry.x), folds = smoothstep(-0.98, -1.26, positionGeometry.y).mul(smoothstep(-1.37, -1.3, positionGeometry.y));
    const stands = (tilt, here) => here.add(lean(spin(positionGeometry.mul(vec3(sin(b.x.mul(50)).mul(0.035).add(1).mul(waist), b.y, waist))), tilt).mul(a.w).mul(b.w));
    m.positionNode = Fn(() => {
        const n0 = normalGeometry, swirl = vec3(sin(about).negate(), 0, cos(about));
        normalLocal.assign(normalize(lean(spin(normalize(n0.div(vec3(waist, b.y, waist)).add(swirl.mul(cos(about.mul(13).add(b.x.mul(40))).mul(folds).mul(0.55))))), tilt)));
        return stands(tilt, here);
    })();
    const y = positionGeometry.y, nW = normalize(varying(normalLocal, 'vBalloonN')), v = normalize(cameraPosition.sub(positionWorld)), nv = saturate(dot(nW, v)), S = atmosphere.uSunDir;
    // How much rubber the light crosses on its way out: more toward the rim, most at the neck and the crown. No
    // balloon is of one thickness: it is blown thin in patches, and drawn out in faint streaks from the crown down
    const own2 = vec2(about.mul(0.32).add(b.x.mul(7)), y.mul(0.16).add(b.x.mul(3))), blot = noiseTex ? texture(noiseTex, own2).r.mul(0.7).add(texture(noiseTex, own2.mul(vec2(5, 0.8))).g.mul(0.3)) : float(0.5);
    const thick = mix(float(0.92), float(1.1), blot).mul(mix(float(1.35), float(0.42), smoothstep(-0.95, 0.8, y))).add(smoothstep(-0.9, -1.35, y).mul(0.9)).add(exp(y.sub(1.05).div(0.05).pow2().negate()).mul(0.7)), way = thick.div(nv.mul(0.82).add(0.18)).min(5);
    const through = pow(max(tint, 0.004), vec3(way.mul(0.62).add(0.35)));
    // The sun on the inside of the wall one is looking at, and what bounces about in there and fills the rest. And through that
    // wall one sees the far one: it is brightest of all where the sun comes in, and one looks at that through rubber twice
    const sun = atmosphere.uSunColor, sky = atmosphere.skyLookup(vec3(0, 1, 0)), square = saturate(dot(nW, S).negate().mul(0.9).add(0.1));
    const beyond = normalize(nW.sub(v.mul(nv.mul(2)))), entry = saturate(dot(beyond, S)), twice = through.mul(tint.mul(0.75).add(0.12));
    const fill = sun.mul(pow(square, 1.6).mul(0.02).add(square.mul(0.014)).add(0.006)).add(sky.mul(mix(float(0.03), float(0.11), smoothstep(-0.6, 0.9, nW.y))));
    // Rubber blown this thin is not only lit by what is behind it, one sees it through: the clouds, the line of the sea, dim and red.
    // And where it turns away from the eye toward the sun, the light comes along the skin itself: a bright thin rim on that side
    const view = v.negate(), behind = mix(vec3(0.03, 0.09, 0.1).mul(sky.add(sun.mul(0.06))), atmosphere.skyMirror(normalize(vec3(view.x, max(view.y, 0.015), view.z)), float(3)), smoothstep(-0.03, 0.015, view.y));
    const clear = pow(max(tint, 0.004), vec3(way.mul(0.42).add(0.24))).mul(smoothstep(0.05, 0.6, nv)).mul(0.6), sunward = saturate(dot(nW, S).mul(0.7).add(0.42)), rim = pow(float(1).sub(nv), 3.2).mul(sunward).mul(sunward), blaze = pow(max(tint, 0.004), vec3(0.36));
    const inside = smoothstep(-1.4, -0.9, y).mul(0.5).add(0.5), wrap = saturate(dot(nW, S).mul(0.8).add(0.2));
    // the gloss: what is above mirrored as it stands at this moment, clouds and all; below, the sea
    const R = reflect(v.negate(), nW), fres = pow(float(1).sub(nv), 5.0).mul(0.1).add(0.032);
    const sea = mix(vec3(0.02, 0.055, 0.07), vec3(0.05, 0.16, 0.17), saturate(R.y.negate())).mul(sky.add(sun.mul(0.06)));
    // (toward the horizon the sea mirrors the low sky itself, and haze lies over both: there is no line between them. Landward the
    // cliff one stands on is dark under the sky, but powdery rubber mirrors no edges: a line there would read as a seam round its belly)
    const low = atmosphere.skyMirror(normalize(vec3(R.x, max(R.y, 0.02), R.z)), float(1)), inland = smoothstep(0.1, -0.35, R.x.mul(fx).add(R.z.mul(fz)));
    const over = mix(mix(sea, low, smoothstep(-0.6, 0.3, R.y)), mix(vec3(0.014, 0.018, 0.01).mul(sun), low, smoothstep(-0.5, 0.7, R.y)), inland), dry = smoothstep(-1.3, -1.0, y).mul(0.8).add(0.2);
    // What gives it its form: the thin crown turned to the sun lets the most through, the flank turned from it and the underside keep more
    // of it back and are the deeper for it, the thick rubber at the neck most of all. (Light held back by rubber loses its pale part first.)
    const lit = smoothstep(-0.7, 0.92, dot(nW, normalize(S.add(vec3(0, 0.55, 0)).add(v.mul(0.5))))), form = lit.mul(0.8).add(0.2).mul(mix(float(0.85), float(1), smoothstep(-1.15, -0.35, y))), deep = pow(max(tint, 0.004), vec3(lit.oneMinus().mul(0.25))).mul(form).mul(1.95);
    // (a faint broad band of the bright horizon across it, and under it the sea's cool light)
    const band = atmosphere.skyMirror(normalize(vec3(R.x, 0.1, R.z)), float(5)).mul(exp(R.y.sub(0.08).div(0.32).pow2().negate())).mul(0.02).add(sea.mul(smoothstep(0.1, -0.8, nW.y)).mul(0.05)).mul(dry);
    m.colorNode = tint.mul(0.1).add(0.008);
    // (all that comes through the rubber, held under what the eye can still tell apart: where the sun enters it is many times the rest)
    const come = through.mul(fill).add(behind.mul(clear)).add(twice.mul(sun).mul(pow(entry, 6.0).mul(0.75).add(pow(entry, 1.8).mul(0.34)))).mul(inside), most = sun.r.mul(0.115);
    m.emissiveNode = come.mul(most).div(max(come.r, come.g, come.b).add(most)).mul(deep).add(blaze.mul(sun).mul(rim).mul(0.14).mul(inside)).add(tint.mul(sun).mul(wrap.mul(wrap)).mul(0.004)).add(over.mul(fres).mul(dry)).add(band);
    m.roughnessNode = mix(float(0.13), float(0.4), smoothstep(-0.9, -1.35, y)); m.envMap = atmosphere.env.tex; m.envMapIntensity = 0.25;
    thins(m, GONE * 0.62, GONE);
    if (quality.taa) moves(m, stands(tiltAt(was), a.xyz.add(driftAt(was))), stands(tilt, here));
    const mesh = new THREE.Mesh(own(g), m); mesh.castShadow = true; mesh.receiveShadow = false; mesh.name = 'balloons'; group.add(mesh);

    // ---- the strings: cotton, tied under the knot, hanging and trailing a little behind. Never thinner on the screen
    // than a pixel: past that a string is drawn fainter instead
    {
        const SEG = fine ? 16 : 7, p = [], ix = []; for (let i = 0; i <= SEG; i++) p.push(-1, i / SEG, 0, 1, i / SEG, 0); for (let i = 0; i < SEG; i++) { const q = i * 2; ix.push(q, q + 1, q + 2, q + 2, q + 1, q + 3); }
        const sg = new THREE.InstancedBufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3)); sg.setIndex(ix); own(sg);
        const L = b.x.mul(37).fract().mul(2.2).add(3.1), foot = here.add(lean(vec3(0, b.y.mul(-1.4), 0), tilt).mul(a.w));
        // (it hangs, sways, and keeps the curl of the reel it came off: more of it toward the loose end)
        const loose = (t) => { const c = t.mul(t).mul(0.26).add(t.mul(0.06)), h = t.mul(t).mul(9).add(t.mul(3)).sub(time.mul(0.9)).add(b.x.mul(60)); return vec3(sin(h).mul(c).add(sin(h.mul(2.7).add(1)).mul(c).mul(0.3)), 0, cos(h.mul(0.8).add(b.x.mul(20))).mul(c)); };
        const at = (t) => { const w = t.mul(t); return foot.add(vec3(tilt.x.negate().mul(L).mul(1.1).mul(w), L.mul(t).mul(t.mul(-0.12).add(1)).negate(), tilt.y.negate().mul(L).mul(1.1).mul(w).add(sin(b.x.mul(200)).mul(0.9).mul(w)))).add(loose(t)); };
        const t = positionGeometry.y, c = at(t), dir = normalize(at(t.add(0.02)).sub(at(t.sub(0.02)))), eye = cameraPosition.sub(c), far = length(eye), px = far.mul(2).div(cameraProjectionMatrix.element(1).y.mul(screenSize.y)), half = float(0.0075), wide = max(half, px.mul(0.7)).mul(mix(1, 2.1, smoothstep(0.955, 0.985, t)));     // (it ends in a small tuft, where it was cut)
        const s = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
        s.positionNode = c.add(normalize(cross(dir, eye)).mul(positionGeometry.x.mul(wide)).mul(b.w));
        // white cotton with the light behind it: darker than a bright sea, lighter than a rock in the shade
        s.colorNode = vec3(0.6, 0.57, 0.52).mul(sun.mul(0.03).add(sky.mul(0.18))).mul(varying(smoothstep(95, 45, far)).mul(1.6).add(1));       // (near by one sees the light in its fluff)
        // A string that is thinner than a pixel ought to fade with distance; it is let off half of that, or none would
        // show. It fades by leaving pixels out, frame by frame others: drawn as something half transparent it would
        // come before the sea, which is laid over all such things, and against the water there would be no strings
        if (quality.taa) s.maskNode = varying(pow(min(float(1), half.div(wide)), 0.3)).greaterThan(grain().mul(0.99).add(0.005));
        // (its loose end swings: a long memory would wash it out, and the string would seem to stop in mid-air)
        if (quality.taa) s.outputNode = vec4(output.rgb, mix(0.6, 0.3, varying(t)));
        thins(s, GONE * 0.45, GONE * 0.8);
        const strings = new THREE.Mesh(sg, s); strings.name = 'strings'; group.add(strings);
    }
    let last = 0;
    const where = (q, t) => q.mesh.position.set(q.base.x + Math.sin(t * 0.16 + q.seed * 9) * 1.4, q.base.y + Math.sin(t * 0.29 + q.seed * 20) * 0.75, q.base.z);
    return {
        group, list, update(t, dt, camera) { was.value = last; last = t; group.visible = !camera || camera.position.distanceTo(mesh.geometry.boundingSphere.center) < GONE + 150; for (const q of list) where(q, t); },
        burst(q) { q.alive = false; B[list.indexOf(q) * 4 + 3] = 0; aB.needsUpdate = true; },
    };
}
