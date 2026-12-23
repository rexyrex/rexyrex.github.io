// Earth that has gathered at the foot of what stands on the island: a low bank round it, lying on the ground as
// the ground is drawn, moss and needles on it, thinning out into the land. Without one a thing looks set down on
// the grass this morning. One mesh for all the feet of a place.
import * as THREE from 'three/webgpu';
import { attribute, texture, vec3, float, mix, saturate, dFdx, dFdy, positionGeometry, positionWorld } from 'three/tsl';
import { smoothstep, grain } from './tsl.js';
import { lerp } from './noise.js';
import { bundle } from './stone.js';
import { MOSS, EARTH, over, bent, toView } from './kit.js';
import { LAYER, patch, readLayer, grainAt } from './ground.js';

// `wood`: under trees it is not bare earth but what the ground round about is made of: leaves and twigs, rotting into
// black soil toward the thing itself
export function createBanks({ terrain, surf, noiseTex, tone = 0.45, moss = 0.5, wood = false }) {
    const b = bundle({ sk: 1 });
    return {
        // x, z: middle; edge(a): how far out the thing's side is at that angle; wide, high: of the bank; n: how many steps round;
        // rough: how unevenly it lies against the thing; grass: blades that have come up in it, close against the thing
        ring(x, z, edge, { wide = 0.4, high = 0.12, n = 26, rnd = Math.random, inner = 0.12, lean = 0, rough = 0, grass = 0 } = {}) {
            const P = [], N = [], K = [], I = [], hi = rnd() * 6.28, wave = (a, k) => Math.sin(a * 2 + hi * k) * 0.55 + Math.sin(a * 5 + hi * k * 2.3) * 0.45;
            for (let j = 0; j < n; j++) {
                const a = (j / n) * Math.PI * 2, c = Math.cos(a), e = Math.sin(a), r = edge(a), out = wide * (0.6 + 0.8 * rnd()), up = high * (0.77 + 0.16 * rnd() + 0.26 * wave(a, 1.7) + 0.45 * Math.cos(a - (lean || hi)) + rough * (Math.sin(a * 4 + hi * 3.1) * 0.5 + Math.sin(a * 7 + hi * 5.3) * 0.35 + 0.3 * (rnd() - 0.5)));
                // (its height goes up and down in long waves: from one step to the next it would cut a hem of scallops into the thing)
                for (const [o, h, m] of [[-inner, up * 1.1, 1], [0.08, up * 0.8, 0.85], [0.08 + out * 0.5, up * 0.32, 0.5], [0.08 + out, -0.015, 0]]) { P.push(x + c * (r + o), h, z + e * (r + o)); N.push(0, 1, 0); K.push(m); }
            }
            for (let j = 0; j < n; j++) for (let q = 0; q < 3; q++) { const a = j * 4 + q, d = ((j + 1) % n) * 4 + q; I.push(a, d, a + 1, d, d + 1, a + 1); }
            // (a blade is written as more than the bank can be: 2 at its root, 3 at its tip. They stand in tufts, not in a row)
            for (let j = 0, a0 = 0, s0 = 0; j < grass; j++) {
                if (j % 9 === 0) { a0 = rnd() * 6.283; s0 = 0.02 + 0.16 * rnd() ** 2; }
                const a = a0 + (rnd() - 0.5) * 0.24, r = edge(a) + s0 + 0.1 * (rnd() - 0.3), tall = lerp(0.14, 0.42, rnd() ** 1.3), w = lerp(0.007, 0.014, rnd()), t = rnd() * 6.283, bx = Math.cos(t) * w, bz = Math.sin(t) * w, l = tall * lerp(0.1, 0.7, rnd()), u = a + (rnd() - 0.5) * 2.2, lx = Math.cos(u) * l, lz = Math.sin(u) * l, X = x + Math.cos(a) * r, Z = z + Math.sin(a) * r, q = P.length / 3;
                P.push(X - bx, -0.03, Z - bz, X + bx, -0.03, Z + bz, X - bx * 0.8 + lx * 0.35, tall * 0.62, Z - bz * 0.8 + lz * 0.35, X + bx * 0.8 + lx * 0.35, tall * 0.62, Z + bz * 0.8 + lz * 0.35, X + lx, tall, Z + lz);
                for (let k = 0; k < 5; k++) N.push(0, 1, 0); K.push(2, 2, 2.62, 2.62, 3); I.push(q, q + 1, q + 2, q + 1, q + 3, q + 2, q + 2, q + 3, q + 4);
            }
            b.add({ p: P, n: N, idx: I }, null, { sk: K });
        },
        mesh() {
            const sk = attribute('sk', 'float'), g = new THREE.MeshStandardNodeMaterial(), at = positionWorld.xz;
            g.positionNode = vec3(positionGeometry.x, positionGeometry.y.add(terrain.groundHeight(positionGeometry.xz)), positionGeometry.z);
            const e = surf.above(EARTH, at, 0.8), ms = surf.above(MOSS, at, 2.2), nn = texture(noiseTex, at.mul(0.43));
            let bed = { ...e, rgb: e.rgb.mul(tone).mul(nn.g.mul(0.5).add(0.75)) };
            if (wood && terrain.ground) {
                const G = terrain.ground, lay = (l, size, k) => { const uv = at.div(size), p = patch(uv, grainAt(k), 1.0), dx = dFdx(uv), dy = dFdy(uv), c = readLayer(G.color, l, p, dx, dy), d = readLayer(G.data, l, p, dx, dy), s = d.xy.mul(2).sub(1); return { rgb: c.rgb.mul(d.w), h: c.a, bend: vec3(s.x.mul(p.z).sub(s.y.mul(p.w)), 0, s.y.negate().mul(p.z).sub(s.x.mul(p.w))).mul(0.8) }; };
                const rot = lay(LAYER.soil, 1.9, 5); bed = over({ ...rot, rgb: rot.rgb.mul(vec3(0.5, 0.5, 0.52)) }, lay(LAYER.litter, 1.7, 4), smoothstep(0.95, 0.35, sk.add(nn.b.sub(0.5).mul(0.7))));
            }
            const look = over(bed, { ...ms, rgb: ms.rgb.mul(mix(vec3(0.3, 0.33, 0.7), vec3(0.75, 0.82, 1.7), nn.g)) }, smoothstep(0.66 - moss * 0.4, 0.86 - moss * 0.4, nn.r));
            // (trodden and dripped on, the last hand's breadth is bare packed earth, and in the angle under the thing it is dark)
            const near = sk.add(nn.b.sub(0.5).mul(0.25)), foot = smoothstep(0.7, 0.93, near), blade = smoothstep(1.4, 1.6, sk), tip = saturate(sk.sub(2));
            const soil = mix(look.rgb, e.rgb.mul(tone * 0.62), smoothstep(0.55, 0.85, near).mul(0.8)).mul(foot.mul(0.78).oneMinus());
            g.colorNode = mix(soil, mix(vec3(0.02, 0.034, 0.008), mix(vec3(0.062, 0.098, 0.018), vec3(0.15, 0.14, 0.05), smoothstep(0.45, 0.75, nn.b)), tip), blade); g.aoNode = mix(foot.mul(0.7).oneMinus(), tip.mul(0.6).add(0.4), blade); g.roughnessNode = mix(float(0.95), float(0.6), blade); g.side = THREE.DoubleSide; g.normalNode = toView(bent(vec3(0, 1, 0), look.bend, 0.9));
            g.maskNode = smoothstep(0.02, 0.5, sk.add(look.h.sub(0.55).mul(0.5))).greaterThan(grain());
            const m = new THREE.Mesh(b.geometry(), g); m.receiveShadow = true; m.name = 'banks'; m.userData.footprint = false; return m;
        },
    };
}
// the outline of a block w by d, as `edge` wants it
export const boxEdge = (w, d, yaw = 0) => (a) => { const c = Math.abs(Math.cos(a + yaw)) / (w / 2), s = Math.abs(Math.sin(a + yaw)) / (d / 2); return Math.pow(Math.pow(c, 6) + Math.pow(s, 6), -1 / 6); };
