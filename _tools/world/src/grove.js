// Draws the scanned plants (plants.js): many thousands of them, in very few draw calls.
//
// Every kind of plant has three weights and, for trees, a photograph of itself for the far distance. Which plant is
// drawn at which weight is worked out here, on the CPU, whenever the camera has moved: each weight of each kind is
// one instanced mesh whose list holds just the plants that are near enough and in view. Shadows have lists of their
// own, one for each of the sun's shadow maps, with the light weights in them.
import * as THREE from 'three/webgpu';
import {
    Fn, attribute, uniform, texture, vec2, vec3, vec4, float, mix, max, min, abs, clamp, normalize, dot, cross, sin, cos, length, fract, log2, sqrt, inverseSqrt, floor, atan, asin, select,
    positionLocal, positionWorld, cameraPosition, cameraViewMatrix, positionViewDirection, uv, saturate, fwidth, dFdx, dFdy, varying, step, faceDirection, normalView, interleavedGradientNoise, screenCoordinate,
} from 'three/tsl';
import { smoothstep, time, grain } from './tsl.js';
import { timeWas, tellStep } from './breeze.js';

// ---- light through leaves ---------------------------------------------------------
// A leaf is lit from both sides: what falls on the side one sees is scattered back, what falls on the other comes
// through, greener and yellower than it went in. The second half is most of what makes a tree against the sun a tree.
// (Deep inside a crown the sun is gone and what is left has come down through the gaps from the sky. The wax on a leaf
// gives back a twenty-fifth of that as it came, uncoloured: next to the green and red a leaf scatters that is little, but
// of blue it scatters next to none, and there it is most of what one sees. So the inside of a tree is a dim blue green, not
// the brown black of the leaves' own colour in the dark. Only a little bluer than the rest, though: a wood is one green.)
const DEEP = vec3(1.45, 1.8, 2.0), LEAST = 0.36;           // (and never less than this much of the sky: a wood is dim inside and one can see into it)
class LeafLight extends THREE.PhysicalLightingModel {
    constructor(through, open, gloss, crown, sunny) { super(); this.through = through; this.open = open; this.gloss = gloss; this.crown = crown; this.sunny = sunny; }
    direct(data, builder) {
        const lightColor = data.lightColor.mul(this.open).mul(this.sunny), shine = vec3(0).toVar();
        super.direct({ ...data, lightColor, reflectedLight: { ...data.reflectedLight, directSpecular: shine } }, builder);
        data.reflectedLight.directSpecular.addAssign(shine.mul(this.gloss));
        // (and looked at against the sun every leaf glows, however it is turned: light goes on through one much as it came)
        const ahead = smoothstep(-0.1, 1.0, positionViewDirection.dot(data.lightDirection).negate());
        data.reflectedLight.directDiffuse.addAssign(lightColor.mul(this.through).mul(max(saturate(normalView.dot(data.lightDirection).negate()), ahead.mul(0.6))).mul(1 / Math.PI));
    }
    // What a leaf mirrors of the sky is as much light as it scatters, and none of it is green: left at full strength
    // it turns whatever stands in the shade pale and blue. Among leaves most of what would be mirrored is other leaves.
    // (And the sky, too, comes through a leaf from behind: at the edge of a crown, where there is sky behind it, the
    // shaded side is a soft green and only the inside goes dark.)
    indirect(builder) {
        super.indirect(builder); const to = builder.context.reflectedLight;
        to.indirectSpecular.mulAssign(this.gloss.mul(this.open).mul(0.6)); to.indirectDiffuse.mulAssign(this.open.mul(this.open).mul(0.75).add(1));
        if (this.crown) to.indirectDiffuse.mulAssign(mix(DEEP, vec3(1), smoothstep(0.25, 0.8, this.open)));
    }
}
export class LeafMaterial extends THREE.MeshStandardNodeMaterial {
    constructor(p) { super(p); this.through = vec3(0); this.open = float(1); this.gloss = float(1); this.crown = false; this.sunny = float(1); }
    setupLightingModel() { return new LeafLight(this.through, this.open, this.gloss, this.crown, this.sunny); }
}

// A tree in the far distance is a picture, and the picture already knows how much sun reaches every spot of it (see
// `bake`): what is left to do here is to multiply.
class PictureLight extends THREE.PhysicalLightingModel {
    constructor(sun, fill, sunV, leaf, inside) { super(); this.sun = sun; this.fill = fill; this.sunV = sunV; this.leaf = leaf; this.inside = inside; }
    direct({ lightDirection, lightColor, reflectedLight }) { reflectedLight.directDiffuse.addAssign(lightColor.mul(this.leaf).mul(select(dot(lightDirection, this.sunV).greaterThan(0), this.sun, this.fill)).mul(1 / Math.PI)); }
    indirect(builder) { super.indirect(builder); const to = builder.context.reflectedLight; to.indirectSpecular.mulAssign(0.1); to.indirectDiffuse.mulAssign(mix(vec3(1.22), DEEP, this.inside)); }
}
class PictureMaterial extends THREE.MeshStandardNodeMaterial {
    setupLightingModel() { return new PictureLight(this.sunNode, this.fillNode, this.sunV, this.leafNode, this.insideNode); }
}

export const qrot = (q, v) => v.add(cross(q.xyz, cross(q.xyz, v).add(v.mul(q.w))).mul(2));
const LEAFTINT = vec3(1.22, 1.38, 0.5);
// (how squarely a spray has to face the eye to be drawn: less than the first not at all, more than the second in full)
const EDGE = [0.12, 0.42];

// No trunk is a plumb line. Each leans its own way, most by a hand's breadth, one in ten so that one sees it: [which way,
// how far to a metre of height], from the number the plant is dealt. (planting.js picks that number where the way matters.)
const TILT = [17.93, 41.71, 0.17];
export const leanOf = (w) => { const f = (v) => v - Math.floor(v); return [f(w * TILT[0]) * Math.PI * 2, f(w * TILT[1]) ** 3 * TILT[2]]; };

export function createGrove({ data, quality, noiseTex, sunDir, uEye, uWind, windDir, group }) {
    const { tex, plants } = data, sunDir3 = vec3(sunDir.x, sunDir.y, sunDir.z), sideA = new THREE.Vector3(sunDir.z, 0, -sunDir.x).normalize(), sideB = new THREE.Vector3().crossVectors(sunDir, sideA), acrossA = vec3(sideA.x, sideA.y, sideA.z), acrossB = vec3(sideB.x, sideB.y, sideB.z);
    const bias = quality.taa ? (quality.name === 'medium' ? -1.1 : -1.6) : 0;
    const iA = attribute('iA', 'vec4'), iB = attribute('iB', 'vec4'), aux = attribute('aux', 'vec4'), frame = attribute('frame', 'vec4');
    const ca = cos(iB.x), sa = sin(iB.x);
    const rotY = (v) => vec3(v.x.mul(ca).add(v.z.mul(sa)), v.y, v.z.mul(ca).sub(v.x.mul(sa)));

    // No two of a kind are built alike: one is a fifth slimmer than the next. (Taken from the number each plant is dealt.)
    const stout = fract(iB.w.mul(7.31)).mul(0.42).add(0.8);

    // One weight hands over to the next by dissolving, pixel by pixel, never by changing size. The lighter one has
    // arrived in full before the heavier starts to go, so what dissolves does so in front of its own stand-in.
    // (Both sway, each in its own way, and a trunk seen twice is a ghost: so it is over within a step, and every plant does it
    // at a distance of its own. Wherever one stands still, next to none is caught between the two. What is not drawn at all
    // further off goes in the same way, one here and one there: a belt of shrubs that are all half gone is a row of ghosts.)
    const reach = (base) => length(base.xz.sub(uEye.xz)).add(max(uEye.y.sub(base.y).sub(60), 0).mul(0.8)).mul(fract(iB.w.mul(13.7)).mul(0.12).add(0.94));
    const fadeOf = (from, to, last) => {
        const d = reach(iA.xyz), end = last ? to.mul(fract(iB.w.mul(29.3)).mul(0.3).add(0.69)) : to, k = varying(vec2(from ? smoothstep(from.mul(0.995), from, d) : 1, to ? float(1).sub(smoothstep(end, end.mul(1.006), d)) : 1)), kIn = from ? k.x : null, kOut = to ? k.y : null, n = grain();
        let show = null; if (kIn) show = kIn.greaterThan(float(1).sub(n)); if (kOut) show = show ? show.and(kOut.greaterThan(n)) : kOut.greaterThan(n);
        return { on: kIn && kOut ? kIn.mul(kOut) : kIn || kOut, show, n };
    };
    // The trunk leans with the gust that is passing, its boughs rise and fall a little after it, and the ends of the
    // sprays tremble. Slow and small: nothing here moves further between two frames than the eye would follow.
    // (`when` is the clock to go by: this frame's, or the last one's, for the step in between)
    const way = fract(iB.w.mul(TILT[0])).mul(Math.PI * 2), slant = vec3(cos(way), 0, sin(way)).mul(fract(iB.w.mul(TILT[1])).pow(3).mul(TILT[2])), upright = rotY(positionLocal.mul(vec3(stout, 1, stout)).mul(iA.w));
    const atRest = upright.add(slant.mul(max(upright.y, 0))), gust = texture(noiseTex, iA.xz.mul(1 / 140).add(windDir.mul(time.mul(0.02)))).level(0).r.mul(1.5).add(0.15).mul(uWind);
    const moved = (sway, tip, ph, when = time) => Fn(() => {
        const p = atRest, t = when.mul(0.75).add(iB.w.mul(6.283)), tall = min(p.y.mul(0.045), 1.5);
        const lean = sin(t).mul(0.45).add(0.6).mul(tall.mul(tall)).mul(gust).mul(0.3);
        const q = t.mul(1.7).add(ph.mul(6.283)).add(p.x.mul(0.35));
        const bough = sin(q).mul(sway).mul(gust).mul(0.05).mul(iA.w.mul(0.5).add(0.5));
        const shake = sin(q.mul(2.3).add(p.z.mul(2.1))).mul(tip).mul(gust).mul(0.022);
        return p.add(vec3(windDir.x.mul(lean).add(shake), bough.add(shake.mul(0.6)).sub(lean.mul(0.1)), windDir.y.mul(lean).add(shake.mul(0.7))));
    })();
    const patch = texture(noiseTex, iA.xz.mul(1 / 260)).level(0).r;
    // no two plants quite the same green, and whole stands lean one way or the other
    const tint = varying(mix(vec3(0.88, 1.01, 0.65), vec3(1.17, 1.08, 0.67), saturate(iB.y.mul(0.65).add(patch.mul(0.5)).sub(0.08))).mul(iB.z));

    // ---- leaves
    // How a scanned leaf takes the light, whoever draws it: N, T and C are its own normal, the direction along its
    // picture and the way out of the crown; `wash` colours all of it, what is not leaf too. Returns whether this
    // pixel is leaf at all.
    // (`away`, 0 to 1: a tree across a clearing is not seen as needles but as one body with a sunny side and a dark one. The
    // dark between the needles, their slopes and their shine, which close by are what makes a spray, are from there a
    // pattern of dabs and holes, the same on every tree: they step back, and the roundness of the crown comes forward.)
    const dress = (m, { N, T, C, a, tint, round, gloss = 1, wash = vec3(1), foot = float(1), dust = null, finer = 0, depth = [0.42, 0.45, 0.65, 1], away = null }) => {
        const tx = texture(tex.leaves, uv()).bias(bias - finer), rl = texture(tex.relief, uv()).bias(bias), B = cross(N, T);
        // (every needle has a slope of its own, steeper than the scan's soft picture has it: some catch the sun, their neighbours none)
        const ease = (near, far) => (away ? mix(float(near), float(far), away) : float(near)), steep = ease(1.5, 0.7);
        const nx = rl.r.mul(2).sub(1).mul(steep), ny = rl.g.mul(2).sub(1).mul(steep), nz = sqrt(max(float(1).sub(nx.mul(nx)).sub(ny.mul(ny)), 0.08));
        const Nw = normalize(normalize(T.mul(nx).add(B.mul(ny)).add(N.mul(nz))).mul(faceDirection).mul(ease(1 - round, 0.7 - round)).add(normalize(C).mul(ease(round, round + 0.3))));
        m.normalNode = Nw.transformDirection(cameraViewMatrix);
        const plain = away ? tx.rgb.mul(mix(float(1), max(dot(tx.rgb, vec3(0.3, 0.59, 0.11)), 0.004).div(0.038).pow(-0.6).min(3), away.mul(rl.a))) : tx.rgb;
        const live = plain.mul(mix(vec3(1), tint, rl.a)).mul(wash);
        // (where nothing much grows what does is half dead: grey-green, dusty, straw at the tips)
        const col = dust ? mix(live, vec3(1.32, 1.12, 0.66).mul(dot(live, vec3(0.3, 0.59, 0.11))).mul(1.15), dust.mul(rl.a)) : live; m.colorNode = vec4(col, 1);
        // deep in the crown little of the sky arrives, and what does has been through other leaves first
        const fine = away ? mix(rl.b, 0.8, away.mul(0.7)) : rl.b, open = a.x.mul(mix(0.4, 1.0, fine)).mul(foot), least = ease(LEAST, 0.27);
        m.aoNode = open.mul(least.oneMinus()).add(m.crown ? foot.mul(least) : 0);
        m.open = mix(ease(depth[0], depth[0] - 0.16), 1.0, smoothstep(0.02, ease(depth[1], depth[1] + 0.15), a.x)).mul(mix(depth[2], 1.0, fine)).mul(foot);
        if (away) {
            // (against the sun the side one sees is the dark one, and glows a little: the light comes through the leaves)
            const lit = smoothstep(-0.45, 0.6, dot(C, sunDir3)), against = smoothstep(0.1, 0.9, dot(normalize(positionWorld.sub(uEye)), sunDir3));
            m.sunny = mix(float(1), mix(mix(0.42, 0.75, against), 1.2, lit), away); m.aoNode = m.aoNode.mul(mix(float(1), mix(against.mul(0.15).add(0.9), 1.05, lit), away));
        }
        // (at the rim a leaf has the sky behind it and the sun comes through; further in it only lights the next leaf)
        m.through = col.mul(LEAFTINT).mul(rl.a).mul(mix(1, depth[3], smoothstep(0.35, 0.95, a.x)));
        m.roughnessNode = mix(float(0.75), float(0.56), rl.a); m.gloss = ease(gloss, gloss * 0.25); m.metalnessNode = float(0); m.envMapIntensity = 0.9;
        // Every frame looks at a slightly different point of each pixel, and at the picture two sizes sharper than a
        // single look would want: a needle finer than a pixel is hit or missed, and over the frames that adds up to
        // what a camera sees. Where even that size of the picture is an average, the average says how often to draw it:
        // the fringe of a spray is half air,
        // drawn a little more surely in its middle and less at its tips. (Only up close, where a leaf is many pixels wide, is its edge drawn as one.)
        const al = tx.a; if (!quality.taa) return al.greaterThan(0.4);
        const at = uv().mul(vec2(tex.leaves.image.width, tex.leaves.image.height)), size = log2(max(max(length(dFdx(at)), length(dFdy(at))), 0.01)).add(bias - finer);
        return mix(al.sub(0.5).div(clamp(fwidth(al), 0.03, 0.5)).add(0.5), al.sub(0.5).mul(2.2).add(0.5), smoothstep(-0.4, 0.6, size)).greaterThan(grain());
    };
    // the last hand's breadth above the soil gets next to no light: that is what stands a plant on the ground
    const footOf = () => mix(0.28, 1.0, smoothstep(-0.04, 0.36, varying(positionWorld.y.sub(iA.y))));
    const leafMaterial = ({ from = null, to = null, last = false, lens = false, round = 0.35, gloss = 1, edge = null, flat = false, deep = null, depth, calm = false }) => {
        const m = new LeafMaterial({ side: THREE.DoubleSide }), fade = from || to ? fadeOf(from, to, last) : null, a = varying(aux); m.crown = !flat;
        const p = moved(aux.y, aux.z, aux.w);
        m.positionNode = fade ? p.mul(step(0.0005, fade.on)).add(iA.xyz) : p.add(iA.xyz);
        if (quality.taa) tellStep(m, moved(aux.y, aux.z, aux.w, timeWas).add(iA.xyz), p.add(iA.xyz));
        // A bough is not a wall: what lies a little way in still has sun on it, further in less and less. Each look at a
        // pixel asks for the shade a different depth nearer the sun, and over the frames the light dies away gradually.
        // (and the sun is as wide as a thumbnail: what comes down through a crown ten metres up is a soft round spot by the time
        // it lands. Looked up exactly, on a leaf that lies almost along the light, it is a hard bright streak.)
        if (deep) {
            const g = grain(), in3 = quality.taa ? fract(g.mul(9.7).add(0.43)).pow(1.6).mul(deep[1]).mul(mix(0.5, 1.0, smoothstep(0.1, 0.6, a.x))).add(deep[0]) : float(deep[0] + deep[1] * 0.25);
            const turn = fract(g.mul(17.3).add(0.19)).mul(6.283), out = quality.taa ? sqrt(fract(g.mul(5.1).add(0.77))).mul(deep[2]) : float(0);
            m.receivedShadowPositionNode = positionWorld.add(sunDir3.mul(in3).add(acrossA.mul(cos(turn).mul(out))).add(acrossB.mul(sin(turn).mul(out))).mul(varying(iA.w)));
        }
        const N = varying(rotY(qrot(frame, vec3(0, 0, 1)))), seen = dress(m, { N, T: varying(rotY(qrot(frame, vec3(1, 0, 0)))), C: varying(rotY(attribute('crown', 'vec4').xyz)), a, tint, round, gloss, foot: flat ? float(1) : footOf(), dust: varying(saturate(iB.y.sub(1))), depth, away: calm ? smoothstep(30, 85, length(positionWorld.sub(uEye))) : null });
        let mask = fade && fade.show ? seen.and(fade.show) : seen;
        // a card seen from its edge is a streak of paint, and a crown full of them a painting done with a wide brush:
        // each bows out as it turns away, one sooner and one later, and lets those behind it be seen. (Each as a whole: when
        // all that stand aslant were half there, a third of a crown was mist.)
        if (edge) { const turn = mix(edge[0], edge[1], fract(a.w.mul(7.7))); mask = mask.and(smoothstep(turn.sub(0.02), turn.add(0.02), abs(dot(normalize(N), normalize(uEye.sub(positionWorld))))).greaterThan(fract(grain().mul(5.3).add(0.61)))); }
        if (lens) mask = mask.and(smoothstep(1.2, 2.6, length(positionWorld.sub(uEye))).greaterThan(grain()));
        m.maskNode = mask;
        return m;
    };

    // ---- wood
    const woodMaterial = ({ from = null, to = null, last = false, lens = false, calm = false }) => {
        const m = new THREE.MeshStandardNodeMaterial(), fade = from || to ? fadeOf(from, to, last) : null, a = varying(aux);
        const p = moved(aux.y, float(0), float(0)); m.positionNode = fade ? p.mul(step(0.0005, fade.on)).add(iA.xyz) : p.add(iA.xyz);
        if (quality.taa) tellStep(m, moved(aux.y, float(0), float(0), timeWas).add(iA.xyz), p.add(iA.xyz));
        const layer = varying(aux.z.mul(255)).add(0.5).toInt(), st = uv();
        const c = texture(tex.bark, st).depth(layer).bias(bias), r = texture(tex.barkRelief, st).depth(layer).bias(bias);
        const N = normalize(varying(rotY(frame.xyz))), P = positionWorld;
        m.normalNode = Fn(() => {
            const p1 = dFdx(P), p2 = dFdy(P), u1 = dFdx(st), u2 = dFdy(st), q2 = cross(p2, N), q1 = cross(N, p1);
            const T = q2.mul(u1.x).add(q1.mul(u2.x)), B = q2.mul(u1.y).add(q1.mul(u2.y)), k = inverseSqrt(max(max(dot(T, T), dot(B, B)), 1e-12));
            const nx = r.r.mul(2).sub(1).mul(1.3), ny = r.g.mul(2).sub(1).mul(1.3);
            return normalize(T.mul(k).mul(nx).sub(B.mul(k).mul(ny)).add(N.mul(faceDirection.mul(0).add(1)))).transformDirection(cameraViewMatrix);
        })();
        // (up among its boughs a trunk is dim, and the more so the further off: a pale pole there looks drawn over the leaves)
        // moss climbs the foot of a trunk, further on the side the sun never reaches
        const h = P.y.sub(varying(iA.y)), blot = texture(noiseTex, vec2(P.x.add(P.z).mul(0.21), P.y.mul(0.17))).g;
        const moss = smoothstep(0.45, 0.8, blot.add(smoothstep(3.2, 0.0, h).mul(0.5)).add(N.y.mul(0.35)).sub(dot(N, sunDir).mul(0.22)).sub(0.12)).mul(smoothstep(9, 1.0, h)).mul(0.75);
        m.colorNode = vec4(mix(c.rgb.mul(calm ? smoothstep(3.0, 9.0, h).mul(-0.5).add(1) : 1).mul(varying(iB.z.mul(0.35).add(0.7).mul(calm ? smoothstep(20, 80, length(iA.xyz.sub(uEye))).mul(-0.5).add(1) : 1))).mul(mix(0.55, 1.0, smoothstep(0.0, 0.8, h))), vec3(0.035, 0.05, 0.012).mul(c.g.mul(4).add(0.6)), moss), 1);
        m.roughnessNode = mix(r.b.mul(0.5).add(0.5), float(0.95), moss); m.metalnessNode = float(0); m.aoNode = a.x.mul(0.6).add(0.4).mul(mix(0.6, 1, r.b)).mul(mix(0.35, 1.0, smoothstep(-0.05, 0.7, h)));          // (inside a wood a trunk is dim, and blue with the sky, but never black) m.envMapIntensity = 0.9;
        let mask = fade ? fade.show : null; if (lens) { const near = smoothstep(0.9, 2.0, length(positionWorld.sub(uEye))).greaterThan(grain()); mask = mask ? mask.and(near) : near; }
        if (mask) m.maskNode = mask;
        return m;
    };

    // ---- the sun's view: no light, no picture, only what is in the way
    const still = interleavedGradientNoise(screenCoordinate.xy);
    const shadeLeaf = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }), shadeWood = new THREE.MeshBasicNodeMaterial();
    shadeLeaf.positionNode = moved(aux.y, aux.z, aux.w).add(iA.xyz); shadeWood.positionNode = moved(aux.y, float(0), float(0)).add(iA.xyz);
    shadeLeaf.maskShadowNode = texture(tex.leaves, uv()).a.greaterThan(mix(0.3, 0.7, still));
    shadeLeaf.colorNode = shadeWood.colorNode = vec4(0, 0, 0, 1);

    // ---- kinds of plant, by how far each weight of them reaches
    const K = quality.name === 'ultra' ? 1 : quality.name === 'high' ? 0.8 : 0.55;
    const CLASS = {
        // (a tree has two weights and then its picture. What casts its shadow is lighter: nobody counts the leaves of a shadow)
        tree: { to: K === 1 ? [47, 114] : K >= 0.8 ? [36, 98] : [24, 92], far: true, cast: [0, 1, 2], lens: true, round: [0.3, 0.34], edge: EDGE, deep: [0.12, 1.5, 0.22], depth: [0.3, 0.6, 0.5, 1.7] },
        stand: { to: K === 1 ? [34, 105] : K >= 0.8 ? [27, 90] : [19, 80], far: true, cast: [0, 1, 2], lens: true, round: [0.15, 0.25], deep: [0.1, 1.0, 0.18], depth: [0.35, 0.5, 0.6, 1.2], edge: [0.06, 0.2] },       // palms and tree ferns
        bush: { to: [20, 58, 190], cast: [0, 1], lens: false, round: [0.3, 0.4, 0.55], edge: [0.1, 0.4], deep: [0.04, 0.7, 0.12], depth: [0.4, 0.5, 0.6, 1.3] },
        plant: { to: [14, 38, 95], cast: [0], lens: false, round: [0.25, 0.35, 0.5], edge: [0.04, 0.16] },
        herb: { to: [8, 20, 52], cast: [0], lens: false, round: [0.3, 0.4, 0.55], edge: [0.08, 0.3] },
        mat: { to: [9, 24, 48], cast: [], lens: false, round: [0, 0, 0], flat: true },
        log: { to: [44, 150], cast: [0], lens: false, round: [0, 0, 0] },
        // (what stands between the trunks for a lens that flies over the wood: there it is a few pixels high, so it is only
        // ever its picture, two triangles in a call that is made anyway; and whoever stands on the ground is not shown it)
        scrub: { to: [1], far: true, cast: [], lens: false, round: [0.4], still: true },
        // (and what fringes water too far from any stop to be reached: the same, but seen from the ground as well)
        bank: { to: [1], far: true, cast: [], lens: false, round: [0.4], still: true },
    };
    for (const c of Object.values(CLASS)) {
        if (!c.far) c.to = c.to.map((d) => d * K); c.u = c.to.map((d) => uniform(d));
        c.mats = c.to.map((_, l) => { const o = { from: l ? c.u[l - 1] : null, to: c.u[l], last: !c.far && l === c.to.length - 1, lens: c.lens && l === 0, round: c.round[l], gloss: [0.45, 0.32, 0.22][l], edge: c.edge, flat: c.flat, deep: c.deep, depth: c.depth, calm: c === CLASS.tree }; return { leaf: leafMaterial(o), wood: woodMaterial(o) }; });
    }
    const KINDS = {};
    const kind = (cls, ...names) => { for (const n of names) if (plants[n]) KINDS[n] = { name: n, cls: CLASS[cls], plant: plants[n], list: [], lods: [], shade: [] }; };
    kind('tree', 'fir0', 'fir1', 'fir2', 'ash', 'laurel', 'gnarl', 'spruce0', 'spruce1', 'giant', 'shore0', 'shore1', 'snag');
    kind('stand', 'palm0', 'palm1', 'palm2', 'fern0', 'fern1');
    kind('bush', 'young0', 'young1', 'bush0', 'bush1', 'bush2', 'fern2', 'cycad0', 'cycad1');
    kind('plant', 'bracken0', 'bracken1', 'willow0', 'willow1', 'willow2', 'money0', 'money1', 'money2');
    kind('herb', 'sword0', 'sword1', 'sword2', 'sword3', 'nettle0', 'nettle1', 'nettle2', 'dock0', 'dock1', 'dock2', 'grass0', 'grass1', 'grass2', 'grass3', 'grass4', 'sedge0', 'sedge1', 'herb0', 'herb1', 'tuft0', 'tuft1');
    kind('mat', 'moss', 'litter0', 'litter1'); kind('log', 'log');
    for (const [n, of] of [['scrub0', 'bush0'], ['scrub1', 'bush1'], ['scrub2', 'bracken0'], ['scrub3', 'young1'], ['bank0', 'sedge0'], ['bank1', 'tuft1'], ['bank2', 'bush1'], ['bank3', 'log'], ['bank4', 'bracken0'], ['bank5', 'young1']]) if (plants[of]) KINDS[n] = { name: n, cls: CLASS[n.slice(0, -1)], plant: plants[of], list: [], lods: [], shade: [] };

    const add = (name, x, y, z, s, yaw, hue, bright, seed) => { const k = KINDS[name]; if (k) k.list.push(x, y, z, s, yaw, hue, bright, seed); };

    // ---- lists
    const CELL = 40;
    const instanced = (geo, A, B, mat) => {
        const g = new THREE.InstancedBufferGeometry(); g.index = geo.index; for (const n of Object.keys(geo.attributes)) g.setAttribute(n, geo.attributes[n]);
        g.setAttribute('iA', A); g.setAttribute('iB', B); g.instanceCount = 1; const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.matrixAutoUpdate = false; group.add(m); return m;
    };
    const makeList = (k, lod, cap, mats, layer) => {
        const P = typeof lod === 'number' ? k.plant.lods[Math.min(lod, k.plant.lods.length - 1)] : k.plant[lod] || k.plant.lods[lod === 'few' ? 2 : 1], A = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4), B = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
        const L = { A, B, cap, n: 0, tris: P.tris, meshes: [], sum: 0 };
        for (const [g, m] of [[P.leaf, mats.leaf], [P.wood, mats.wood]]) if (g) {
            const mesh = instanced(g, A, B, m); L.meshes.push(mesh);
            if (layer) { mesh.layers.set(layer); mesh.castShadow = true; mesh.receiveShadow = false; } else { mesh.castShadow = false; mesh.receiveShadow = true; }
        }
        return L;
    };
    const all = [], cells = new Map(); let total = 0, built = false;
    // everything planted is sorted into squares, and every list is given room for the thickest place on the island
    const build = () => {
        for (const k of Object.values(KINDS)) {
            const n = k.list.length / 8; if (!n) continue; total += n; k.id = all.length; all.push(k);
            const by = new Map(); for (let i = 0; i < n; i++) { const c = Math.floor(k.list[i * 8] / CELL + 500) * 1000 + Math.floor(k.list[i * 8 + 2] / CELL + 500); let l = by.get(c); if (!l) by.set(c, l = []); l.push(i); }
            const data = new Float32Array(n * 8); let o = 0;
            for (const [c, l] of by) {
                let cell = cells.get(c); if (!cell) cells.set(c, cell = { x: (Math.floor(c / 1000) - 500 + 0.5) * CELL, z: ((c % 1000) - 500 + 0.5) * CELL, lo: 1e9, hi: -1e9, has: [] });
                cell.has.push([k.id, o, l.length]);
                for (const i of l) { for (let m = 0; m < 8; m++) data[o * 8 + m] = k.list[i * 8 + m]; const y = data[o * 8 + 1], h = k.plant.h * data[o * 8 + 3]; if (y < cell.lo) cell.lo = y; if (y + h > cell.hi) cell.hi = y + h; o++; }
            }
            k.data = data; k.n = n; k.list = null;
            const room = (R) => { let best = 0; for (const c of by.keys()) { let s = 0; const r = Math.ceil(R / CELL) + 1, cx = Math.floor(c / 1000), cz = c % 1000; for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) { if (Math.hypot(Math.max(0, Math.abs(a) - 1), Math.max(0, Math.abs(b) - 1)) * CELL > R) continue; const l = by.get((cx + a) * 1000 + cz + b); if (l) s += l.length; } if (s > best) best = s; } return Math.min(n, best); };
            k.lods = k.cls.to.map((d, l) => makeList(k, k.cls === CLASS.tree || k.cls === CLASS.bush ? [0, 'mid', 'few'][l] : l, room(d * 1.1 + 4), k.cls.mats[l], 0));
            if (quality.treeShadows || k.cls !== CLASS.tree) k.shade = k.cls.cast.filter((c) => c < quality.cascades).map((c) => ({ c, L: makeList(k, c === 2 ? 2 : k.cls === CLASS.tree || k.cls === CLASS.bush ? 'mid' : 1, room([60, 135, quality.shadowFar][c] + 60), { leaf: shadeLeaf, wood: shadeWood }, c + 1) }));
        }
        built = true;
    };

    // ---- the far distance: every tree's own picture, taken from eight sides and three heights when the world starts
    // What makes a tree far off look like one is not its leaves but the light among them: lit tufts, and the dark
    // between. No shadow map reaches that far, so it goes into the picture. For every spot the sun is let in from eight
    // sides, through the tree's own boughs, and what arrives is kept as an average and a lean to one side or the other
    // (`c + a cos + b sin` of the way the sun lies): the tree may then stand turned however it likes.
    const far = { meshes: [], count: 0, trees: 0 }, uAloft = uniform(0);
    const RINGS = [0.1, 0.6, 1.1], SIDES = 8, SUNS = 8, sunH = Math.hypot(sunDir.x, sunDir.z), sunAz = Math.atan2(sunDir.z, sunDir.x);
    const LIT = 1.6, LEAN = 0.85;           // (how the two are fitted into a byte)
    const bake = (renderer) => {
        const fine = K === 1 ? 14 : K >= 0.8 ? 11 : 8, W = K >= 0.8 ? 4096 : 2048, S = 4, big = K === 1 ? 2048 : 1536, most = big / S - 6, list = all.filter((k) => k.cls.far), frames = [];
        // how much room each needs; the strips of eight go on shelves, the tallest first, each on the first with room left
        const strips = [], shelves = []; let H = 0;
        // (no taller and no wider than the shot it is made from, nor wider than an eighth of a shelf)
        for (const k of list) {
            const g = k.plant.lods[0], px = /ash|laurel/.test(k.name) ? fine * 1.3 : fine; let R = 0, T = 0;          // (the broad ones are planted larger than they were modelled)
            for (const q of [g.leaf, g.wood]) if (q) { const p = q.attributes.position.array; for (let i = 0; i < p.length; i += 3) { R = Math.max(R, Math.hypot(p[i], p[i + 2])); T = Math.max(T, p[i + 1]); } }
            R *= 1.02; T *= 1.01; k.far = { R, H: T, rings: [] };
            // (seen level with it a tree may be near, and fills the height of a screen; from steeply above it is far off, and small)
            RINGS.forEach((e, r) => {
                const lo = -R * Math.sin(e) - 0.3, hi = T * Math.cos(e) + R * Math.sin(e), q = Math.min(px * [1.3, 1.12, 0.65][r], most / (hi - lo), Math.min(W / SIDES - 4, most) / (2 * R)), w = Math.max(24, Math.ceil(2 * R * q / 4) * 4), h = Math.max(24, Math.ceil((hi - lo) * q / 4) * 4);
                strips.push({ k, r, e, w, h, lo, hi });
            });
        }
        strips.sort((a, b) => b.h - a.h || b.w - a.w);
        for (const s of strips) {
            let f = shelves.find((f) => f.x + s.w * SIDES <= W); if (!f) { shelves.push(f = { x: 0, y: H }); H += s.h; }
            s.k.far.rings[s.r] = [f.x, f.y, s.w, s.h, s.lo, s.hi]; for (let i = 0; i < SIDES; i++) frames.push([s.k, i, s.e, f.x + i * s.w, f.y, s.w, s.h, s.lo, s.hi]); f.x += s.w * SIDES;
        }
        frames.sort((a, b) => a[0].id - b[0].id);
        H = Math.ceil(H / 256) * 256;
        const opt = { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, colorSpace: THREE.NoColorSpace };
        // (the light and the outline at full size, the colours at half of it: no eye asks for more)
        const light = new THREE.RenderTarget(W, H, opt), color = new THREE.RenderTarget(W / 2, H / 2, opt);
        const shot = new THREE.RenderTarget(big, big, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true });
        const M = K >= 0.8 ? 640 : 384, suns = new THREE.RenderTarget(M * 4, M * 2, { type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true });
        const stage = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 400), flat = (o) => Object.assign(new THREE.MeshBasicNodeMaterial(o), { toneMapped: false, fog: false });
        const right = new THREE.Vector3(), up = new THREE.Vector3(), box = uniform(new THREE.Vector3());
        const look = (az, e) => { const d = new THREE.Vector3(Math.cos(az) * Math.cos(e), Math.sin(e), Math.sin(az) * Math.cos(e)); right.set(Math.sin(az), 0, -Math.cos(az)); up.crossVectors(d, right).normalize(); cam.near = 0.1; cam.far = 200; cam.position.copy(d).multiplyScalar(100); cam.up.copy(up); cam.lookAt(0, 0, 0); return d; };
        // (two sizes sharper than it would choose: what is between the needles has to be in the picture as gaps, and there are
        // sixteen samples to each of its pixels to take care of the rest)
        const lx = texture(tex.leaves, uv()).bias(-2), rl = texture(tex.relief, uv()), dirF = uniform(new THREE.Vector3()), dither = interleavedGradientNoise(screenCoordinate.xy), a = varying(aux), P = varying(positionLocal);
        // (the roots are left out: they are under the ground, and the board stands in front of it)
        const rooted = P.y.greaterThan(0.06), layer = varying(aux.z.mul(255)).add(0.5).toInt();
        // (and as in the models themselves, a spray seen from its edge is left out)
        const N = varying(qrot(frame, vec3(0, 0, 1))), whole = lx.a.greaterThan(mix(0.06, 0.94, dither)), cut = whole.and(abs(dot(normalize(N), dirF)).greaterThan(mix(EDGE[0], EDGE[1], fract(a.w.mul(7.7)))));
        // (cut out by hand: a material that writes its own fragment is never asked for its mask)
        const sitter = (side, cut, out) => { const m = flat({ side }); m.positionNode = positionLocal; m.fragmentNode = cut ? Fn(() => { cut.not().discard(); return out; })() : out; return m; };
        // how far towards the sun the first thing in its way is, from each of the eight sides
        const sunY = Math.asin(sunDir.y), toSun = uniform(new THREE.Vector3()), depth = vec4(dot(P, toSun).add(100), 0, 0, 1);
        const sl = sitter(THREE.DoubleSide, whole, depth), sw = sitter(THREE.DoubleSide, null, depth);
        // what the picture is of: its colours, and the light
        const lc = sitter(THREE.DoubleSide, cut, vec4(lx.rgb, 1)), wc = sitter(THREE.FrontSide, rooted, vec4(texture(tex.bark, uv()).depth(layer).rgb.mul(0.55), 1));
        const lightOf = (n, through, open) => {
            const { R, lo, tall } = { R: box.x, lo: box.y, tall: box.z }; let c = float(0), ac = float(0), as = float(0);
            for (let k = 0; k < SUNS; k++) {
                const az = k / SUNS * Math.PI * 2, ch = Math.cos(sunY), d = vec3(Math.cos(az) * ch, sunDir.y, Math.sin(az) * ch), r = vec3(Math.sin(az), 0, -Math.cos(az)), u = vec3(-Math.cos(az) * sunDir.y, ch, -Math.sin(az) * sunDir.y);
                const x = dot(P, r).div(R).mul(0.5).add(0.5), y = dot(P, u).sub(lo).div(tall), first = texture(suns.texture, vec2(x.add(k % 4).div(4), float(1).sub(y.add(k >> 2).div(2)))).level(0).r;
                const nl = dot(n, d), e = max(nl, 0).add(max(nl.negate(), 0).mul(through)).mul(float(1).sub(smoothstep(0.12, 0.55, first.sub(dot(P, d).add(100)))));
                c = c.add(e); ac = ac.add(e.mul(Math.cos(az))); as = as.add(e.mul(Math.sin(az)));
            }
            const q = open.div(SUNS); return vec4(c.mul(q).mul(LIT), ac.mul(q).mul(2 * LEAN).add(0.5), as.mul(q).mul(2 * LEAN).add(0.5), 1);
        };
        const T = varying(qrot(frame, vec3(1, 0, 0))), B = varying(qrot(frame, vec3(0, 1, 0))), C = varying(attribute('crown', 'vec4').xyz), nx = rl.r.mul(2).sub(1), ny = rl.g.mul(2).sub(1);
        const raw = T.mul(nx).add(B.mul(ny)).add(N.mul(sqrt(max(float(1).sub(nx.mul(nx)).sub(ny.mul(ny)), 0.05)))), facing = normalize(normalize(raw).mul(select(dot(raw, dirF).lessThan(0), -1, 1)).mul(0.68).add(normalize(C).mul(0.32)));
        const ll = sitter(THREE.DoubleSide, cut, Fn(() => lightOf(facing.toVar(), 0.55, mix(0.26, 1.0, smoothstep(0.02, 0.6, a.x)).mul(mix(0.5, 1, rl.b))))()), wl = sitter(THREE.FrontSide, rooted, Fn(() => lightOf(normalize(varying(frame.xyz)).toVar(), 0, a.x.mul(mix(0.35, 1.0, smoothstep(0.0, 0.9, P.y)))))());
        const leaf = new THREE.Mesh(new THREE.BufferGeometry(), lc), wood = new THREE.Mesh(new THREE.BufferGeometry(), wc); leaf.frustumCulled = wood.frustumCulled = false; stage.add(leaf, wood);
        // the print: sixteen samples of the shot to every pixel of it, carried out past the outline.
        // The colour is mostly the mean over the third of a metre around: in the scans every spray has dark in its middle, and
        // kept as it is that made a leopard's coat of every crown. What gives a tree its shape is the light, and that stays fine.
        // (a picture that was rendered is read from its top edge downwards)
        const wall = new THREE.Scene(), eye = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1), uUV = uniform(new THREE.Vector2()), at = vec2(uv().x.mul(uUV.x), float(1).sub(uv().y.mul(uUV.y)));
        const read = (l) => texture(shot.texture, at).level(l), print = (l, root) => {
            const s0 = read(l), s2 = read(l + 3), un = s0.rgb.add(s2.rgb.mul(0.02)).div(s0.a.add(s2.a.mul(0.02)).add(1e-4));
            const wide = [[1, 0.5], [2, 0.35], [3, 0.15], [4, 0.01]].map(([n, w]) => read(l + n).mul(w)).reduce((x, y) => x.add(y)), k = root ? mix(wide.rgb.div(wide.a.add(1e-4)), un, 0.4) : un;
            const m = flat({ depthTest: false, depthWrite: false }); m.fragmentNode = root ? vec4(sqrt(k), 1) : vec4(k, s0.a); m.blending = THREE.NoBlending; return m;
        };
        const pl = print(2, false), pc = print(3, true), sheet = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).translate(0.5, 0.5, 0), pl); sheet.frustumCulled = false; wall.add(sheet);
        const old = { rt: renderer.getRenderTarget(), auto: renderer.autoClear, color: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha() };
        renderer.autoClear = true; renderer.setClearColor(0x000000, 0);
        for (const t of [light, color]) { t.texture.mipmapsAutoUpdate = false; renderer.setRenderTarget(t); renderer.clear(); }
        let sat = null;
        // (As many sides of a tree as fit next to each other go into one shot, and are printed in one go: they lie next to each
        // other in the atlas too. Every shot and print is an errand of its own to the graphics card, and there are thousands.)
        for (let n = 0; n < frames.length;) {
            const [k, s, e, fx, fy, w, h, lo, hi] = frames[n], R = k.far.R, g = k.plant.lods[0], many = Math.min(SIDES - s, Math.floor(big / (w * S)));
            leaf.visible = !!g.leaf; wood.visible = !!g.wood; if (g.leaf) leaf.geometry = g.leaf; if (g.wood) wood.geometry = g.wood;
            if (sat !== k) {
                sat = k; const lo = -R * sunDir.y - 0.3, tall = k.far.H * sunH + R * sunDir.y - lo; box.value.set(R, lo, tall); leaf.material = sl; wood.material = sw; renderer.setRenderTarget(suns); renderer.autoClear = true;
                for (let i = 0; i < SUNS; i++) { toSun.value.copy(look(i / SUNS * Math.PI * 2, sunY)); cam.left = -R - (i % 4) * 2 * R; cam.right = cam.left + 8 * R; cam.bottom = lo - (i >> 2) * tall; cam.top = cam.bottom + 2 * tall; cam.updateProjectionMatrix(); cam.updateMatrixWorld(); renderer.render(stage, cam); renderer.autoClear = false; }
            }
            // (the pictures fill the lower left corner of the shot, four samples a side to the pixel)
            const kx = w * S / big, ky = h * S / big; uUV.value.set(kx * many, ky);
            sheet.position.set(fx / W, 1 - (fy + h) / H, 0); sheet.scale.set(w * many / W, h / H, 1);
            for (const [t, ml, mw, ink] of [[light, ll, wl, pl], [color, lc, wc, pc]]) {
                leaf.material = ml; wood.material = mw; renderer.setRenderTarget(shot);
                for (let i = 0; i < many; i++) {
                    dirF.value.copy(look((s + i) / SIDES * Math.PI * 2, e)); renderer.autoClear = !i; shot.texture.mipmapsAutoUpdate = i === many - 1;
                    cam.left = -R - i * 2 * R; cam.right = cam.left + 2 * R / kx; cam.bottom = lo; cam.top = lo + (hi - lo) / ky; cam.updateProjectionMatrix(); cam.updateMatrixWorld(); renderer.render(stage, cam);
                }
                sheet.material = ink; t.texture.mipmapsAutoUpdate = n + many >= frames.length; renderer.autoClear = false; renderer.setRenderTarget(t); renderer.render(wall, eye);
            }
            n += many;
        }
        renderer.setRenderTarget(old.rt); renderer.autoClear = old.auto; renderer.setClearColor(old.color, old.alpha); shot.dispose(); suns.dispose();
        far.color = color; far.light = light;

        // ---- and the board each is shown on: square to the camera, the nearest of its pictures on it
        const m = new PictureMaterial({ side: THREE.DoubleSide });
        const S0 = attribute('s0', 'vec4'), S1 = attribute('s1', 'vec4'), S2 = attribute('s2', 'vec4'), S3 = attribute('s3', 'vec4');       // R, H, from, only from the air; each ring: x, y, w, h in the atlas (lo and hi follow from R and H)
        const size = S0.xy.mul(iA.w).mul(vec2(stout, 1)), fadeFrom = S0.z, dist = reach(iA.xyz), kept = varying(vec2(smoothstep(fadeFrom.mul(0.995), fadeFrom, dist).mul(mix(1.0, uAloft, S0.w)), smoothstep(6.0, 2.0, size.y))), kIn = kept.x, low = kept.y;
        // (`low`: a shrub is no tree, and has no dark side to speak of)
        const mid = iA.xyz.add(vec3(0, size.y.mul(0.5), 0)), toEye = normalize(uEye.sub(mid)), el = asin(clamp(toEye.y, -1, 1));
        const boardR = normalize(vec3(toEye.z, 0, toEye.x.negate())), boardU = cross(toEye, boardR), q = positionLocal.xy;
        const half = size.x.max(1), vHalf = size.y.mul(cos(el)).mul(0.5).add(size.x.mul(abs(sin(el)))).add(0.3);
        const off = boardR.mul(q.x.mul(half)).add(boardU.mul(q.y.mul(vHalf)));
        m.positionNode = off.add(slant.mul(max(off.y.add(size.y.mul(0.5)), 0))).mul(step(0.0005, kIn)).add(mid);          // (leaning as the tree itself does)
        const rel = off.add(vec3(0, size.y.mul(0.5), 0)).div(vec3(stout, 1, stout).mul(iA.w));          // where on the tree this corner is, its foot at nought
        // (one picture hands over to the next within half a degree: two crowns shown through each other are neither)
        const yaw = atan(toEye.z, toEye.x).add(iB.x), turn = yaw.div(Math.PI * 2 / SIDES), i0 = floor(turn), fa = smoothstep(0.494, 0.506, varying(turn.sub(i0)));
        const e0 = select(el.lessThan(RINGS[1]), float(0), float(1)), fe = smoothstep(0.492, 0.508, varying(clamp(select(el.lessThan(RINGS[1]), el.sub(RINGS[0]).div(RINGS[1] - RINGS[0]), el.sub(RINGS[1]).div(RINGS[2] - RINGS[1])), 0, 1)));
        const spot = (side, ring) => {
            const s = side.sub(floor(side.div(SIDES)).mul(SIDES)), az = s.mul(Math.PI * 2 / SIDES), e = select(ring.lessThan(0.5), float(RINGS[0]), select(ring.lessThan(1.5), float(RINGS[1]), float(RINGS[2])));
            const F = select(ring.lessThan(0.5), S1, select(ring.lessThan(1.5), S2, S3)), lo = S0.x.mul(sin(e)).negate().sub(0.3), hi = S0.y.mul(cos(e)).add(S0.x.mul(sin(e)));
            const w = az.sub(iB.x), r = vec3(sin(w), 0, cos(w).negate()), u = cross(vec3(cos(w).mul(cos(e)), sin(e), sin(w).mul(cos(e))), r), sx = dot(rel, r).div(S0.x).mul(0.5).add(0.5), sy = dot(rel, u).sub(lo).div(hi.sub(lo));
            return varying(vec4(sx, sy, F.x.add(F.z.mul(s.add(sx))), F.y.add(F.w.mul(float(1).sub(sy)))));          // (where on the picture, and where in the atlas)
        };
        const a0 = spot(i0, e0), a1 = spot(i0.add(1), e0), b0 = spot(i0, e0.add(1)), b1 = spot(i0.add(1), e0.add(1));
        // (the mip is worked out from the board, which has no seams, and not from the pick, which jumps from one picture to another)
        const lodAt = log2(max(length(a0.zw.fwidth().mul(vec2(W, H))).mul(0.707), 0.001)).sub(quality.taa ? 0.9 : 0.3);
        const g1 = grain(), g2 = fract(g1.mul(7.13).add(0.37)), g3 = fract(g1.mul(13.7).add(0.71)), side = fa.greaterThan(g2.clamp(0.02, 0.98)), ring = fe.greaterThan(g3.clamp(0.02, 0.98)), both = select(ring, select(side, b1, b0), select(side, a1, a0)), on = both.xy, st = both.zw;
        const inside = on.x.greaterThan(0.004).and(on.x.lessThan(0.996)).and(on.y.greaterThan(0.004)).and(on.y.lessThan(0.996));
        const tl = texture(light.texture, st).level(lodAt.max(0)), tc = texture(color.texture, st).level(lodAt.sub(1).max(0));
        // the sun, and what comes back from the land and sea on the other side of the sky
        const c0 = tl.r.div(LIT), lean = tl.gb.sub(0.5).div(LEAN), from = (az) => { const w = iB.x.add(az); return varying(vec2(cos(w), sin(w))); }, toS = from(sunAz), lit = c0.add(dot(lean, toS));
        // (against the sun it is the light that has come through the leaves that is seen, greener and yellower)
        const seenFrom = varying(vec4(smoothstep(0.1, 0.9, dot(toEye, sunDir).negate()), smoothstep(90, 330, dist), dot(boardR, sunDir), dot(toEye, sunDir))), against = seenFrom.x;
        const albedo = tc.rgb.mul(tc.rgb).mul(tint); m.leafNode = albedo.mul(mix(vec3(1), LEAFTINT, against.mul(0.75))); m.colorNode = vec4(albedo, 1);
        // A crown is round, and from far off that is what one sees of it: one side in the light and the other not. A mean over
        // thousands of leaves that lie every way has lost that, so it is given back: the board is read as the front of a drum.
        // Its foot is among its neighbours, where little arrives, and what is lit is lit the more: so there is dark between two trees.
        const across = on.x.mul(2).sub(1), drum = smoothstep(-0.55, 0.75, across.mul(seenFrom.z).add(sqrt(max(float(1).sub(across.mul(across)), 0)).mul(seenFrom.w)).add(on.y.sub(0.5).mul(0.5)));
        const sunny = mix(against.add(low.mul(0.3)).add(0.18), 1.65, drum).mul(mix(0.35, 1, smoothstep(0.05, 0.75, on.y).max(low))), airy = mix(against.mul(0.5).add(0.7), 1.12, drum).mul(mix(0.4, 1, smoothstep(0.0, 0.8, on.y).max(low.mul(0.8))));
        m.sunNode = max(lit, 0).mul(max(lit, 0.001).div(0.42).pow(0.8).min(2)).mul(against.mul(0.5).add(1.12)).mul(sunny); m.fillNode = max(c0.sub(dot(lean, toS)), 0); m.sunV = sunDir3.transformDirection(cameraViewMatrix);
        // what sees much of the sun's round sees much of the sky; and it faces the way most of its light comes from
        const outward = varying(vec4(cos(iB.x), sin(iB.x), 0, 0)), wl2 = vec2(lean.x.mul(outward.x).add(lean.y.mul(outward.y)), lean.y.mul(outward.x).sub(lean.x.mul(outward.y)));
        m.normalNode = normalize(vec3(wl2.x.mul(2.2), 0.55, wl2.y.mul(2.2)).add(varying(toEye).mul(0.25))).transformDirection(cameraViewMatrix); m.aoNode = saturate(c0.div(0.4)).pow(1.1).mul(0.86 - LEAST).add(LEAST + 0.14).mul(airy);
        m.insideNode = smoothstep(0.32, 0.05, c0).mul(0.6);
        m.roughnessNode = float(0.9); m.metalnessNode = float(0); m.envMapIntensity = 0.9;
        // Its own trunk and boughs are in the shadow maps too, close by, and the board stands in the middle of them: what
        // falls on it is looked up a crown's width nearer the sun, where only the shade of others arrives.
        // (Every look at it a stride or two to one side: on a flat board the edge of a shade is a cut, straight across the trunk,
        // where a round tree among others has a dapple.)
        const astray = quality.taa ? acrossA.mul(fract(grain().mul(11.3).add(0.17)).sub(0.5).mul(4.5)).add(acrossB.mul(fract(grain().mul(5.9).add(0.53)).sub(0.5).mul(4.5))) : vec3(0);
        m.receivedShadowPositionNode = positionWorld.add(sunDir3.mul(varying(size.x.mul(1.15).add(1)).div(sunH))).add(astray);
        // (how much of a pixel is tree is how often it is drawn: a crown's edge is as fine as the twigs the picture was taken of)
        const cov = tl.a.mul(1.1);
        m.maskNode = inside.and(quality.taa ? cov.greaterThan(g1.clamp(0.02, 0.98)) : tl.a.greaterThan(0.45)).and(kIn.greaterThan(float(1).sub(fract(g1.mul(3.7).add(0.19)))));
        far.material = m;
        // all of them in one mesh: what one kind has that another has not is where its pictures are
        let total = 0; list.sort((a, b) => (a.cls === CLASS.scrub) - (b.cls === CLASS.scrub)); for (const k of list) { total += k.n; if (k.cls !== CLASS.scrub) far.trees = total; }
        const data = new Float32Array(total * 24); let o = 0;
        for (const k of list) { const f = k.far, own = [f.R, f.H, k.cls.to[k.cls.to.length - 1], k.cls === CLASS.scrub ? 1 : 0, ...f.rings.flatMap((r) => [r[0] / W, r[1] / H, r[2] / W, r[3] / H])]; for (let i = 0; i < k.n; i++, o += 24) { for (let j = 0; j < 8; j++) data[o + j] = k.data[i * 8 + j]; data.set(own, o + 8); } }
        const g = new THREE.InstancedBufferGeometry(), ib = new THREE.InstancedInterleavedBuffer(data, 24); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
        ['iA', 'iB', 's0', 's1', 's2', 's3'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(ib, 4, i * 4))); g.instanceCount = total;
        const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.castShadow = false; mesh.receiveShadow = true; group.add(mesh); far.meshes.push(mesh); far.count = total;
    };

    // ---- who is drawn this frame
    const fr = new THREE.Frustum(), pm = new THREE.Matrix4(), pl = new Float32Array(24), last = { m: new Float32Array(16), p: new Float32Array(16), any: false }, stats = { drawn: 0 };
    const RUN = Math.hypot(sunDir.x, sunDir.z) / sunDir.y, sx = -sunDir.x / Math.hypot(sunDir.x, sunDir.z), sz = -sunDir.z / Math.hypot(sunDir.x, sunDir.z);
    const inView = (x, y, z, r) => { for (let i = 0; i < 24; i += 4) if (pl[i] * x + pl[i + 1] * y + pl[i + 2] * z + pl[i + 3] < -r) return false; return true; };
    const put = (L, D, o) => { if (L.n >= L.cap) return; const i = L.n++ * 4, a = L.A.array, b = L.B.array; a[i] = D[o]; a[i + 1] = D[o + 1]; a[i + 2] = D[o + 2]; a[i + 3] = D[o + 3]; b[i] = D[o + 4]; b[i + 1] = D[o + 5]; b[i + 2] = D[o + 6]; b[i + 3] = D[o + 7]; };
    const casting = quality.treeShadows ? quality.shadowFar * 0.8 : quality.cascades > 1 ? 105 : 60;
    let csm = null, layered = false; const splits = [0, 55, 130, 320];
    const update = (camera, height) => {
        if (!built) return;
        // each of the sun's shadow maps sees the ordinary world and its own list of plants, and nobody else sees those
        if (csm && !layered && csm.lights.length) { csm.lights.forEach((l, i) => l.shadow.camera.layers.enable(i + 1)); layered = true; }
        if (csm && csm.breaks.length) for (let i = 0; i < csm.breaks.length; i++) splits[i + 1] = csm.breaks[i] * csm.maxFar;
        const mw = camera.matrixWorld.elements, pe = camera.projectionMatrix.elements; let same = last.any; for (let i = 0; i < 16 && same; i++) if (Math.abs(mw[i] - last.m[i]) > (i > 11 ? 0.02 : 0.0005) || Math.abs(pe[i] - last.p[i]) > 1e-4) same = false;
        if (same) return; last.any = true; last.m.set(mw); last.p.set(pe);
        pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse.copy(camera.matrixWorld).invert()); fr.setFromProjectionMatrix(pm, renderSystem); for (let i = 0; i < 6; i++) { const p = fr.planes[i]; pl[i * 4] = p.normal.x; pl[i * 4 + 1] = p.normal.y; pl[i * 4 + 2] = p.normal.z; pl[i * 4 + 3] = p.constant; }
        // (and from the height of the map the ground is painted as a lower storey of crowns: surface.js)
        uAloft.value = Math.min(1, Math.max(0, (height - 15) / 16)) * Math.min(1, Math.max(0, (620 - height) / 200)); for (const m of far.meshes) m.geometry.instanceCount = uAloft.value ? far.count : far.trees;
        const cx = mw[12], cy = mw[13], cz = mw[14], fx = -mw[8], fy = -mw[9], fz = -mw[10], nC = quality.cascades;
        for (const k of all) { for (const L of k.lods) L.n = 0; for (const s of k.shade) s.L.n = 0; }
        for (const cell of cells.values()) {
            const up = Math.max(cy - cell.hi - 60, 0) * 0.8, dc = Math.max(0, Math.hypot(cell.x - cx, cell.z - cz) - CELL * 0.75) + up; if (dc > Math.max(CLASS.tree.to[1] * 1.12, casting) + 40) continue;
            for (const [id, o0, n] of cell.has) {
                const k = all[id]; if (k.cls.still) continue;
                const T = k.cls.to, end = T[T.length - 1] * 1.1, D = k.data, H = k.plant.h, R = Math.max(k.plant.r, H * 0.5), sh = k.shade.length;
                if (dc > (sh && k.cls.far ? Math.max(end, casting) : end)) continue;
                for (let i = o0; i < o0 + n; i++) {
                    const o = i * 8, x = D[o], y = D[o + 1], z = D[o + 2], s = D[o + 3], d = Math.hypot(x - cx, z - cz) + Math.max(cy - y - 60, 0) * 0.8, h = H * s, r = R * s + 0.6;
                    // (at its own distance, as `reach` has it: only the few that are caught between two weights are drawn as both)
                    const q = D[o + 7] * 13.7, e = d * ((q - Math.floor(q)) * 0.12 + 0.94);
                    if (d < end && inView(x, y + h * 0.5, z, r)) for (let l = 0; l < T.length; l++) if (e < T[l] * 1.03 && (!l || e > T[l - 1] * 0.97)) put(k.lods[l], D, o);
                    if (!sh) continue;
                    // its shadow lies along the ground, down the sun: is any of that, or any of the plant, in what this map covers?
                    const run = h * RUN;
                    for (let j = 0; j < sh; j++) {
                        const S = k.shade[j], z0 = splits[S.c], z1 = splits[S.c + 1];
                        if (k.cls !== CLASS.tree && k.cls !== CLASS.stand && d > T[1] * 1.3) continue;
                        for (let t = 0; t < 4; t++) { const q = t / 3, px = x + sx * run * q, py = y + h * 0.5 * (1 - q), pz = z + sz * run * q, dep = (px - cx) * fx + (py - cy) * fy + (pz - cz) * fz, m = r * 0.8 + run * 0.17 + 3; if (dep > z0 - m && dep < z1 + m && inView(px, py, pz, m)) { put(S.L, D, o); break; } if (run < 2) break; }
                    }
                }
            }
        }
        stats.drawn = 0;
        const flush = (L) => { const on = L.n > 0; for (const m of L.meshes) { m.visible = on; m.geometry.instanceCount = L.n; } if (!on) return; stats.drawn += L.n * L.tris; L.A.clearUpdateRanges(); L.B.clearUpdateRanges(); L.A.addUpdateRange(0, L.n * 4); L.B.addUpdateRange(0, L.n * 4); L.A.needsUpdate = L.B.needsUpdate = true; };
        for (const k of all) { for (const L of k.lods) flush(L); for (const s of k.shade) flush(s.L); }
    };
    let renderSystem = THREE.WebGLCoordinateSystem;
    // one of everything in a row, for looking at the plants themselves
    const row = (x0, z0, dx, dz, ground) => { const out = []; let t = 0; for (const k of all) { const r = Math.max(0.6, k.plant.r); t += r * 1.1; const x = x0 + dx * t, z = z0 + dz * t; t += r * 1.1; out.push({ name: k.name, x, z, y: ground(x, z), h: k.plant.h, tris: k.plant.lods.map((l) => l.tris) }); } return out; };
    return {
        row, KINDS, plants, dress, add, build, update, stats, tex, leafMaterial, woodMaterial, get total() { return total; }, far,
        start(renderer, shadowNode) { renderSystem = renderer.coordinateSystem; csm = shadowNode; if (built) bake(renderer); },
    };
}
