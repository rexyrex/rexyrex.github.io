// Earth that has gathered at the foot of what stands on the island: a low bank round it, lying on the ground as
// the ground is drawn, moss and needles on it, thinning out into the land. Without one a thing looks set down on
// the grass this morning. One mesh for all the feet of a place.
import * as THREE from 'three/webgpu';
import { attribute, texture, vec3, float, mix, positionGeometry, positionWorld } from 'three/tsl';
import { smoothstep, grain } from './tsl.js';
import { bundle } from './stone.js';
import { MOSS, EARTH, over, bent, toView } from './kit.js';

export function createBanks({ terrain, surf, noiseTex, tone = 0.45, moss = 0.5 }) {
    const b = bundle({ sk: 1 });
    return {
        // x, z: middle; edge(a): how far out the thing's side is at that angle; wide, high: of the bank; n: how many steps round
        ring(x, z, edge, { wide = 0.4, high = 0.12, n = 26, rnd = Math.random, inner = 0.12, lean = 0 } = {}) {
            const P = [], N = [], K = [], I = [], hi = rnd() * 6.28;
            for (let j = 0; j < n; j++) {
                const a = (j / n) * Math.PI * 2, c = Math.cos(a), e = Math.sin(a), r = edge(a), out = wide * (0.6 + 0.8 * rnd()), up = high * (0.55 + 0.6 * rnd() + 0.45 * Math.cos(a - (lean || hi)));
                for (const [o, h, m] of [[-inner, up * 1.2, 1], [0.08, up * 0.85, 0.85], [0.08 + out * 0.5, up * 0.32, 0.5], [0.08 + out, -0.015, 0]]) { P.push(x + c * (r + o), h, z + e * (r + o)); N.push(0, 1, 0); K.push(m); }
            }
            for (let j = 0; j < n; j++) for (let q = 0; q < 3; q++) { const a = j * 4 + q, d = ((j + 1) % n) * 4 + q; I.push(a, d, a + 1, d, d + 1, a + 1); }
            b.add({ p: P, n: N, idx: I }, null, { sk: K });
        },
        mesh() {
            const sk = attribute('sk', 'float'), g = new THREE.MeshStandardNodeMaterial(), at = positionWorld.xz;
            g.positionNode = vec3(positionGeometry.x, positionGeometry.y.add(terrain.groundHeight(positionGeometry.xz)), positionGeometry.z);
            const e = surf.above(EARTH, at, 0.8), ms = surf.above(MOSS, at, 2.2), nn = texture(noiseTex, at.mul(0.43));
            const look = over({ ...e, rgb: e.rgb.mul(tone).mul(nn.g.mul(0.5).add(0.75)) }, { ...ms, rgb: ms.rgb.mul(mix(vec3(0.3, 0.33, 0.7), vec3(0.75, 0.82, 1.7), nn.g)) }, smoothstep(0.66 - moss * 0.4, 0.86 - moss * 0.4, nn.r));
            g.colorNode = look.rgb; g.roughnessNode = float(0.95); g.normalNode = toView(bent(vec3(0, 1, 0), look.bend, 0.9));
            g.maskNode = smoothstep(0.02, 0.5, sk.add(look.h.sub(0.55).mul(0.5))).greaterThan(grain());
            const m = new THREE.Mesh(b.geometry(), g); m.receiveShadow = true; m.name = 'banks'; m.userData.footprint = false; return m;
        },
    };
}
// the outline of a block w by d, as `edge` wants it
export const boxEdge = (w, d, yaw = 0) => (a) => { const c = Math.abs(Math.cos(a + yaw)) / (w / 2), s = Math.abs(Math.sin(a + yaw)) / (d / 2); return Math.pow(Math.pow(c, 6) + Math.pow(s, 6), -1 / 6); };
