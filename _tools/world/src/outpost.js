// The ranger's lookout by the crater: a cabin of boards on a deck, on four braced legs, each on a stone of its own.
// Seen from half the island as a small thing on the skyline, and from the clearing at its foot from close by.
import * as THREE from 'three/webgpu';
import { uv, vec2, vec3, float, mix, length, saturate, texture, positionWorld, normalWorld, cameraPosition, reflect } from 'three/tsl';
import { smoothstep } from './tsl.js';
import { mulberry32, lerp } from './noise.js';
import { bundle, block, part } from './stone.js';
import { turned } from './shapes.js';
import { createTimber, place } from './timber.js';
import { createBanks, boxEdge } from './soil.js';
import { ROCK, MOSS, over, bent, toView } from './kit.js';

export function createOutpost({ x: X, z: Z, ground, surf, noiseTex, terrain, atmosphere, fine = 2 }) {
    const group = new THREE.Group(); group.name = 'outpost';
    const rnd = mulberry32(8086), y = ground(X, Z), T = createTimber({ surf, noiseTex, rnd, moss: 0.35 }), P = Math.PI;
    const at = (x, yy, z, rx = 0, ry = 0, rz = 0) => place(x, yy, z, rx, ry, rz);
    const H = 8.6, half = 1.7, POST = '#5a4a38', BEAM = '#6b5842', BOARD = '#7d6a52', DECK = '#74654f', TRIM = '#4a3c2e';
    const gy = (x, z) => ground(X + x, Z + z) - y;
    // four legs, round and a little crooked, splayed, on stones sunk into the ground
    const feet = bundle({ wear: 2 }), banks = createBanks({ terrain, surf, noiseTex });
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const fx = sx * (half + 0.24), fz = sz * (half + 0.24), g0 = gy(fx, fz), tx = sx * half, tz = sz * half;
        T.pole([[fx, g0 + 0.2, fz], [lerp(fx, tx, 0.35) + 0.03 * sx, H * 0.35, lerp(fz, tz, 0.35)], [lerp(fx, tx, 0.7), H * 0.7, lerp(fz, tz, 0.7) - 0.03 * sz], [tx, H + 0.06, tz]], (t) => lerp(0.2, 0.145, t), POST, null, { round: fine ? 11 : 7, steps: 8 });
        const b = block({ w: 0.95 + 0.2 * rnd(), h: 0.75, d: 0.9 + 0.2 * rnd(), seg: [8, 5, 8], bury: 0.42, seed: 40 + sx * 3 + sz, round: 0.07, chips: 7, bite: 0.2, rough: 0.03 }), w = rnd() * 0.6;
        feet.add(b, at(fx, g0, fz, 0, w, 0), { wear: b.wear }); banks.ring(X + fx, Z + fz, boxEdge(0.9, 0.86, w), { wide: 0.45, high: 0.14, n: 20, rnd });
        // an iron strap over the foot, bolted through
        T.thing(turned([[0.215, 0], [0.215, 0.07], [0.19, 0.07]], { steps: 12 }), at(fx, g0 + 0.42, fz), '#3a332d', { rough: 0.7, metal: 0.6 });
    }
    // girts at two heights, and a pair of crossed braces in every bay, each on its own side of the leg
    const sides = [[0, -1, 0], [0, 1, 0], [-1, 0, P / 2], [1, 0, P / 2]];
    for (const g of [2.9, 5.8]) for (const [sx, sz, ry] of sides) { const o = half + 0.24 * (1 - g / H) + 0.16; T.beam(half * 2 + 0.6 + 0.2 * rnd(), 0.16, 0.07, at(sx * o, g, sz * o, 0, ry, 0.008 * (rnd() - 0.5)), BEAM); T.thing(turned([[0, 0.028], [0.022, 0.02], [0.03, 0]].reverse(), { steps: 6 }), at(sx * (o + 0.035) + (ry ? 0 : half), g, sz * (o + 0.035) + (ry ? half : 0), ry ? 0 : sz * P / 2, 0, ry ? -sx * P / 2 : 0), '#3a3430', { metal: 0.7 }); }
    for (const [y0, y1] of [[0.45, 2.8], [3.02, 5.7], [5.92, H - 0.1]]) {
        const hh = y1 - y0, L = Math.hypot(hh, half * 2), a = Math.atan2(hh, half * 2);
        for (const [sx, sz, ry] of sides) for (const s of [1, -1]) { const o = half + 0.24 * (1 - (y0 + y1) / 2 / H) + (s > 0 ? 0.13 : 0.2); T.beam(L + 0.1, 0.11, 0.045, at(sx * o, (y0 + y1) / 2, sz * o, 0, ry, s * a), BEAM); }
    }
    // the deck: joists, then boards one by one, none quite as long as the next
    for (const dz of [-2.2, -1.32, -0.44, 0.44, 1.32, 2.2]) T.beam(4.95, 0.2, 0.09, at(0, H - 0.03, dz), BEAM);
    for (let i = 0; i < 30; i++) T.beam(0.152, 0.04, 5.05 + 0.1 * rnd(), at(-2.42 + i * 0.167, H + 0.095 + 0.006 * rnd(), 0.03 * (rnd() - 0.5), 0, 0.006 * (rnd() - 0.5), 0.02 * (rnd() - 0.5)), DECK, { tone: 0.24, bevel: 0.006 });
    const POSTS = [[-2.4, -2.4], [0, -2.4], [2.4, -2.4], [-2.4, 0], [2.4, 0], [-2.4, 2.4], [2.4, 2.4], [-0.55, 2.4], [0.75, 2.4]];
    for (const [px, pz] of POSTS) T.beam(0.09, 1.12, 0.09, at(px, H + 0.66, pz, 0.01 * (rnd() - 0.5), 0, 0.02 * (rnd() - 0.5)), TRIM);
    for (const [px, pz, ry, len] of [[0, -2.4, 0, 4.95], [-2.4, 0, P / 2, 4.95], [2.4, 0, P / 2, 4.95], [-1.48, 2.4, 0, 1.95], [1.6, 2.4, 0, 1.75]]) {
        T.beam(len, 0.035, 0.12, at(px, H + 1.235, pz, 0, ry, 0.004 * (rnd() - 0.5)), TRIM);
        for (const h of [0.52, 0.86]) T.beam(len, 0.085, 0.03, at(px + (ry ? Math.sign(px) * 0.05 : 0), H + h, pz + (ry ? 0 : Math.sign(pz) * 0.05), 0, ry, 0.008 * (rnd() - 0.5)), TRIM);
    }
    // the cabin: a dark core so that no light comes through the joints, boards and battens outside it, a door, two windows
    const CW = 1.52, y0 = H + 0.12, WH = 2.3, WIN = [[-1, 0, 0], [0, 1, -0.55]];
    T.beam(CW * 2 - 0.02, WH, CW * 2 - 0.02, at(0, y0 + WH / 2, 0), '#1a1512', { bevel: 0 });
    for (const [sx, sz, ry] of sides) for (let i = 0; i < 16; i++) {
        const u = -CW + (i + 0.5) * (CW / 8), px = ry ? sx * (CW + 0.012) : u, pz = ry ? u : sz * (CW + 0.012), w = CW / 8 - 0.008;
        const win = WIN.find(([a, b, c]) => a === sx && b === sz && Math.abs(u - c) < 0.5), door = sz === 1 && Math.abs(u - 0.6) < 0.43;
        const piece = (lo, hi) => T.beam(w, hi - lo, 0.025, at(px, y0 + (lo + hi) / 2, pz, 0, ry, 0.006 * (rnd() - 0.5)), BOARD, { tone: 0.26, bevel: 0.004 });
        if (door) piece(1.98, WH); else if (win) { piece(-0.03 * rnd(), 1.02); piece(1.86, WH); } else piece(-0.05 * rnd(), WH);
        if (i && !win) T.beam(0.045, WH, 0.018, at(px - (ry ? 0 : CW / 16), y0 + WH / 2, pz - (ry ? CW / 16 : 0), 0, ry, 0).multiply(at(0, 0, (ry ? sx : sz) * 0.02)), BOARD, { tone: 0.2, bevel: 0.003 });
    }
    for (const a of [-1, 1]) for (const b of [-1, 1]) T.beam(0.13, WH + 0.04, 0.13, at(a * (CW + 0.01), y0 + WH / 2, b * (CW + 0.01)), TRIM);
    const DZ = CW + 0.03;
    for (let i = 0; i < 5; i++) T.beam(0.162, 1.86, 0.03, at(0.6 - 0.34 + i * 0.17, y0 + 0.95, DZ), '#665540', { tone: 0.22, bevel: 0.004 });
    for (const h of [0.3, 1.58]) T.beam(0.84, 0.12, 0.025, at(0.6, y0 + h, DZ + 0.028), '#5a4a38'); T.beam(1.42, 0.11, 0.022, at(0.6, y0 + 0.94, DZ + 0.028, 0, 0, 1.0), '#5a4a38');
    for (const s of [-1, 1]) T.beam(0.08, 1.98, 0.07, at(0.6 + s * 0.475, y0 + 0.98, DZ + 0.01), TRIM); T.beam(1.1, 0.09, 0.08, at(0.6, y0 + 1.97, DZ + 0.012), TRIM);
    T.pole([[0.92, y0 + 0.88, DZ + 0.02], [0.92, y0 + 0.9, DZ + 0.07], [0.92, y0 + 1.03, DZ + 0.07], [0.92, y0 + 1.05, DZ + 0.02]], 0.011, '#2b2825', null, { wood: false, metal: 0.8, rough: 0.5, round: 6, steps: 6 });
    // the windows: old glass, not quite flat, that shows the sky and a lamp left on inside
    const pane = new THREE.MeshStandardNodeMaterial(); {
        const q = uv(), wob = texture(noiseTex, positionWorld.xy.add(positionWorld.z).mul(0.7)).rg.sub(0.5).mul(0.05), N = normalWorld.add(vec3(wob.x, wob.y, wob.x)).normalize(), V = cameraPosition.sub(positionWorld).normalize(), R = reflect(V.negate(), N), fr = float(1).sub(saturate(N.dot(V))).pow(5).mul(0.9).add(0.07);
        const lamp = smoothstep(0.55, 0.05, length(q.sub(vec2(0.62, 0.62)))), sill = smoothstep(0.24, 0.2, q.y);
        pane.colorNode = vec3(0.012, 0.013, 0.012); pane.roughnessNode = float(0.14).add(texture(noiseTex, q.mul(0.7)).g.mul(0.25));
        pane.emissiveNode = mix(vec3(0.05, 0.032, 0.016), vec3(1.0, 0.56, 0.22), lamp).mul(mix(0.75, 0.1, sill)).add(atmosphere.skyLookup(R.max(vec3(-1, 0.02, -1)).normalize()).mul(fr));
        const geos = bundle({ uv: 2 });
        for (const [sx, sz, c] of WIN) { const ry = sx ? -P / 2 : 0, g = part(new THREE.PlaneGeometry(0.96, 0.8)); geos.add(g, at(sx * (CW + 0.004) + (sx ? 0 : c), y0 + 1.44, sz * (CW + 0.004) + (sx ? c : 0), 0, ry, 0), { uv: g.uv }); }
        const m = new THREE.Mesh(geos.geometry(), pane); m.receiveShadow = true; m.name = 'windows'; group.add(m);
    }
    for (const [sx, sz, c] of WIN) {
        const ry = sx ? P / 2 : 0, o = CW + 0.035, m0 = at(sx * o + (sx ? 0 : c), y0 + 1.44, sz * o + (sx ? c : 0), 0, ry, 0);
        for (const [ox, oy, w, h, d] of [[0, 0.445, 1.2, 0.09, 0.06], [0, -0.45, 1.26, 0.07, 0.14], [-0.53, 0, 0.09, 0.84, 0.06], [0.53, 0, 0.09, 0.84, 0.06], [0, 0, 0.035, 0.8, 0.035], [0, 0.02, 0.96, 0.035, 0.035]]) T.beam(w, h, d, m0.clone().multiply(at(ox, oy, 0)), TRIM, { bevel: 0.004 });
    }
    // the roof: a low pyramid of split shakes, course over course, ridges capped
    const E0 = 2.32, RH = 1.42, ry0 = y0 + WH - 0.02, tilt = Math.atan2(RH, E0), slope = Math.hypot(RH, E0), rows = fine ? 11 : 7;
    for (const [sx, sz, ry] of [[0, 1, 0], [1, 0, P / 2], [0, -1, P], [-1, 0, -P / 2]]) {
        const face = new THREE.Matrix4().makeRotationY(ry);
        T.thing({ p: [-E0, ry0, E0, E0, ry0, E0, 0, ry0 + RH, 0], n: [0, 1, 0.6, 0, 1, 0.6, 0, 1, 0.6], idx: [0, 1, 2] }, face, '#15110e');
        T.thing({ p: [-E0, ry0, E0, E0, ry0, E0, 0, ry0 - 0.02, 0], n: [0, -1, 0, 0, -1, 0, 0, -1, 0], idx: [1, 0, 2] }, face, '#2a221b');
        T.beam(E0 * 2 + 0.04, 0.12, 0.03, face.clone().multiply(at(0, ry0 - 0.03, E0 + 0.01)), TRIM);
        for (let j = 0; j < rows; j++) {
            const t = j / rows, hw = E0 * (1 - t) + 0.02; let u = -hw;
            while (u < hw - 0.03) { const w = Math.min(hw - u, lerp(0.13, 0.27, rnd())), c = u + w / 2, s = slope * t - 0.05 * rnd() + 0.13; T.beam(w - 0.008, 0.018 + 0.012 * rnd(), slope / rows * 1.55, face.clone().multiply(at(c, ry0 + RH * (s / slope) + 0.028, E0 * (1 - s / slope), tilt - 0.045 + 0.02 * rnd(), 0.03 * (rnd() - 0.5), 0.02 * (rnd() - 0.5))), '#5b5046', { tone: 0.34, bevel: 0 }); u += w; }
        }
        const a = new THREE.Vector3(E0 + 0.02, ry0 + 0.05, E0 + 0.02).applyMatrix4(face); T.pole([[a.x, a.y, a.z], [0, ry0 + RH + 0.06, 0]], 0.05, '#4b4036', null, { straight: true, round: 6 });
    }
    // a stove pipe with its hat; a ladder; a mast with a small panel for the instruments
    T.thing(turned([[0.075, 0], [0.075, 1.35], [0.06, 1.35]], { steps: 12 }), at(-0.9, ry0 + 0.4, -0.7), '#4c4038', { rough: 0.75, metal: 0.55 }); T.thing(turned([[0.0, 0.0], [0.15, 0.0], [0.15, 0.012], [0, 0.1]], { steps: 12 }), at(-0.9, ry0 + 1.83, -0.7), '#4c4038', { rough: 0.75, metal: 0.55 });
    {
        const zt = 2.55, zb = 3.5, yb = gy(0.1, 3.5) - 0.12, yt = H + 1.15, q = (t) => [lerp(yb, yt, t), lerp(zb, zt, t)];
        for (const s of [-0.26, 0.26]) T.pole([[0.1 + s, yb, zb], [0.1 + s, yt, zt]], 0.042, BEAM, null, { straight: true, round: 8 });
        for (let i = 1; i < 27; i++) { const [yy, z] = q(i / 27); T.pole([[0.1 - 0.29, yy, z], [0.1 + 0.29, yy + 0.012 * (rnd() - 0.5), z]], 0.021, TRIM, null, { straight: true, round: 6 }); }
    }
    const IRON = { rough: 0.45, metal: 0.8 }, VX = 2.25, VZ = -2.25, VY = H + 4.3;
    T.thing(turned([[0.045, 0], [0.034, 4.2], [0, 4.2]], { steps: 8 }), at(VX, H + 0.1, VZ), '#8b8f92', IRON);
    T.thing({ ...part(new THREE.BoxGeometry(0.62, 0.42, 0.025)) }, at(VX, H + 2.5, VZ + 0.12, -0.7, 0, 0), '#0f1a30', { rough: 0.15, metal: 0.3 });
    for (const s of [-1, 1]) T.pole([[VX, H + 3.3, VZ], [s < 0 ? -1.2 : 2.4, y0 + (s < 0 ? 2.2 : 0.15), s < 0 ? -1.6 : 2.3]], 0.005, '#6a6a68', null, { straight: true, round: 4, wood: false, metal: 0.6 });
    const frame = T.mesh('outpost'); group.add(frame);
    {
        const m = new THREE.MeshStandardNodeMaterial(), s = surf.around(ROCK, positionWorld, normalWorld, 0.7), g = surf.above(MOSS, positionWorld.xz, 1.6), k = over(s, g, smoothstep(0.6, 0.95, normalWorld.y).mul(smoothstep(0.4, 0.6, texture(noiseTex, positionWorld.xz.mul(0.5)).g)).mul(0.8));
        m.colorNode = k.rgb.mul(0.9); m.roughnessNode = float(0.92); m.normalNode = toView(bent(normalWorld, k.bend, 0.8));
        const f = new THREE.Mesh(feet.geometry(), m); f.castShadow = f.receiveShadow = true; f.name = 'footings'; group.add(f);
    }
    // the cups that turn in the wind
    const V = createTimber({ surf, noiseTex, rnd }); for (let i = 0; i < 3; i++) { const m = new THREE.Matrix4().makeRotationY((i / 3) * P * 2); V.pole([[0, 0, 0], [0.55, 0, 0]], 0.012, '#8b8f92', m, { straight: true, round: 6, wood: false, metal: 0.8, rough: 0.4 }); V.thing(part(new THREE.SphereGeometry(0.085, 12, 8, 0, P)), m.clone().multiply(at(0.6, 0, 0)), '#8b8f92', IRON); V.thing(part(new THREE.SphereGeometry(0.08, 12, 8, 0, P).scale(1, 1, 0.98)), m.clone().multiply(at(0.6, 0, 0, 0, P, 0)).scale(new THREE.Vector3(1, 1, -1)), '#55585a', IRON); }
    const vane = V.mesh('vane'); vane.position.set(VX, VY, VZ); group.add(vane);
    group.position.set(X, y, Z); group.traverse((o) => { o.userData.footprint = false; });
    // the four stones, the foot of the ladder, and the ground under the hut, which people have walked bare
    const stands = [[X, Z, 1.25, false], [X + 0.1, Z + 2.6, 0.75, false], [X + 0.1, Z + 3.5, 0.5]]; for (const a of [-1, 1]) for (const b of [-1, 1]) stands.push([X + a * (half + 0.24), Z + b * (half + 0.24), 0.62]);
    const bank = banks.mesh();
    return { group, bank, stands, update(t) { vane.rotation.y = t * 4.1; } };
}
