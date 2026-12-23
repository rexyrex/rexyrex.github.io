// The rex's desk: the stump of a felled giant, a laptop that fits its hands, and a mug. The stump is made when it
// is known where the hands come down (see scenes.js), since its height, its roots and the ground have to meet.
import * as THREE from 'three/webgpu';
import {
    Fn, attribute, uniform, texture, vec2, vec3, float, mix, max, min, abs, normalize, dot, length, saturate, floor, fract, step, sin, cos, atan, fwidth, exp,
    positionGeometry, positionWorld, normalGeometry, cameraViewMatrix, cameraPosition, modelWorldMatrix, vec4, reflect,
} from 'three/tsl';
import { smoothstep, time } from './tsl.js';
import { mulberry32, lerp, clamp, smoothstep as ss } from './noise.js';
import { bundle, perlin3, fbm3, normals } from './stone.js';
import { slab, turned, rod, box, place } from './shapes.js';
import { paintScreens, paintLegends, KEY_ROWS, SCREEN } from './screens.js';
import { createBanks } from './soil.js';
import { LICHEN, BARK, WOOD, MOSS, EARTH, pattern, over, bent, toView } from './kit.js';

const col = (h) => { const c = new THREE.Color(h); return vec3(c.r, c.g, c.b); };
export const Wd = 3.0, Dp = 2.0, LH = 2.0, BT = 0.1;                 // the machine, in metres: it is a big animal
const TILE = 1.9;                                                     // metres of trunk one picture of bark covers

// ---- the stump: x, z where it stands, `top` how high it was cut, and what stands on it (the machine: x, z, turned by
// `yaw`; the mug: x, z), for the shade they press on the wood. Everything about it is in the island's own space
export function createStump({ x, z, top, machine, mug, radius = 2.25, island, terrain, surf, noiseTex, quality, atmosphere }) {
    const rnd = mulberry32(1887), ground = (a, b) => island.heightAt(a, b), fine = quality.post > 1, NA = fine ? 208 : 72, NV = fine ? 40 : 14, NR = fine ? 10 : 4;
    // seven or eight roots run out from the foot, some thick, some no more than an arm, and go down into the soil
    const roots = []; for (let i = 0, a = rnd() * 1; a < 6.0; i++) { const k = rnd(); roots.push([a, lerp(0.55, 1.7, k), lerp(26, 9, k) * lerp(0.8, 1.2, rnd())]); a += lerp(0.5, 1.05, rnd()); }
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    const flare = (a) => { let k = 0; for (const [b, l, s] of roots) k = Math.max(k, l * Math.pow(Math.max(0, Math.cos(wrap(a - b) * 0.5)), s * 6)); return k; };
    const lobe = (a) => 0.05 * Math.sin(a * 2 + 1) + 0.035 * Math.sin(a * 5 + 2.2) + 0.045 * flare(a);
    const rim = (a) => radius * (1 + lobe(a) * 0.55);
    const side = { p: [], n: [], idx: [], uv: [], w: [] }, face = { p: [], idx: [], uv: [], w: [], n: [] };
    for (let j = 0; j <= NV; j++) for (let i = 0; i <= NA; i++) {
        const a = (i / NA) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), v = j / NV, low = v * v * v;
        // (a root wanders as it goes out)
        const at = a + (0.16 * perlin3(c * 1.7, v * 2.2, s * 1.7) + 0.05 * perlin3(c * 6, v * 4, s * 6)) * v * v;
        let r = rim(a) + radius * (0.045 * v + 0.09 * low + lobe(a) * 0.3 * v) + flare(at) * (0.17 * v * v + 0.95 * Math.pow(v, 4.2));
        const gr = ground(x + c * r, z + s * r), g0 = gr - 0.16, y0 = lerp(top, g0, Math.pow(v, 0.94));
        // the bark's own plates and furrows, standing out of the trunk
        const u = i / NA * Math.round((2 * Math.PI * radius) / TILE), t = (top - y0) / TILE, h = surf.kit ? surf.kit.height(BARK, u, t) : 0.5 + 0.5 * perlin3(a * 14, y0 * 1.3, 2);
        r += (h - 0.55) * 0.13 * ss(0, 0.05, v) * ss(1, 0.86, v) + 0.05 * fbm3(c * 2.4, y0 * 0.9, s * 2.4, 3);
        // (the saw tore the bark where it came out of it: there it is broken off below the cut, a hand deep in places)
        const bit = j === 0 ? ss(0.0, 0.42, perlin3(c * 4.1, 0.3, s * 4.1) * 0.7 + perlin3(c * 13, 4.4, s * 13) * 0.55) : 0, lip = j === 0 ? -0.012 - 0.022 * Math.max(0, perlin3(a * 31, 0.3, 4)) - 0.07 * bit : 0, bite = j === 0 ? 0.02 + 0.075 * bit : 0;
        side.p.push(x + c * (r - bite), y0 + lip, z + s * (r - bite)); side.uv.push(u, t); side.w.push(v, h, 0, y0 - gr);
    }
    for (let j = 0; j < NV; j++) for (let i = 0; i < NA; i++) { const a = j * (NA + 1) + i, b = a + NA + 1; side.idx.push(a, a + 1, b, b, a + 1, b + 1); }
    side.n = normals(side.p, side.idx);
    // (the seam where the bark's wrapping closes: both edges of it lean the same way)
    for (let j = 0; j <= NV; j++) { const a = j * (NA + 1) * 3, b = a + NA * 3; for (let k = 0; k < 3; k++) side.n[a + k] = side.n[b + k] = (side.n[a + k] + side.n[b + k]) / 2; }
    // the sawn face: hollowed a hair toward the middle, where it has dried more
    for (let j = 0; j <= NR; j++) for (let i = 0; i <= NA; i++) {
        const a = (i / NA) * Math.PI * 2, f = j === NR ? 1 : (j / (NR - 1)) * 0.965, r0 = Math.hypot(side.p[i * 3] - x, side.p[i * 3 + 2] - z), r = f * r0;
        face.p.push(x + Math.cos(a) * r, j === NR ? side.p[i * 3 + 1] : top - 0.012 * (1 - f * f) - 0.02 * ss(0.955, 1, f), z + Math.sin(a) * r); face.uv.push(0.5 + 0.485 * f * Math.cos(a), 0.5 + 0.485 * f * Math.sin(a)); face.w.push(0, 0.5, 1, 9);
    }
    for (let j = 0; j < NR; j++) for (let i = 0; i < NA; i++) { const a = j * (NA + 1) + i, b = a + NA + 1; face.idx.push(a, a + 1, b, b, a + 1, b + 1); }
    face.n = normals(face.p, face.idx);
    const o = bundle({ uv: 2, sw: 4 }); o.add(side, null, { uv: side.uv, sw: side.w }); o.add(face, null, { uv: face.uv, sw: face.w });

    const m = new THREE.MeshStandardNodeMaterial(), P = positionWorld, n0 = normalize(normalGeometry), sw = attribute('sw', 'vec4'), at = attribute('uv', 'vec2'), isTop = step(0.5, sw.z);
    const q = vec2(P.x.sub(x), P.z.sub(z)), ang = atan(q.y, q.x), U = vec3(sin(ang).negate(), 0, cos(ang)), V = vec3(0, -1, 0);
    const big = texture(noiseTex, P.xz.mul(0.17).add(P.y.mul(0.23))), mid = texture(noiseTex, P.zx.mul(0.55).add(P.y.mul(0.61)));
    // bark, greyer and paler where it has weathered, green on the side away from the sun and on the roots
    const b = surf.along(BARK, at, U, V);
    const shade = dot(n0, atmosphere.uSunDir).mul(-0.5).add(0.5);
    // (how light it is and not each colour by itself: what is grey in the picture would come out blue)
    const worn = dot(b.rgb, vec3(0.3, 0.59, 0.11)).div(0.0755);
    const barkRgb = mix(b.rgb.mul(1.15), vec3(0.128, 0.097, 0.064).mul(worn), smoothstep(0.35, 0.75, big.r)).mul(mix(0.45, 1.15, b.h)).mul(mix(1.0, 0.7, smoothstep(0.72, 1.0, sw.x)));
    const lich = surf.around(LICHEN, P, n0, 0.7), ms = surf.around(MOSS, P, n0, 1.7);
    let bark = over({ rgb: barkRgb, h: b.h, bend: b.bend }, { ...lich, rgb: lich.rgb.mul(vec3(0.92, 0.94, 0.86)) }, smoothstep(0.62, 0.95, big.g.mul(0.6).add(mid.r.mul(0.5))).mul(0.6));
    // moss: in cushions, first in the furrows and along the backs of the roots, most of it on the side away from the sun
    const cush = texture(noiseTex, at.mul(vec2(0.9, 0.7))), tuft = texture(noiseTex, P.xz.mul(2.3).add(P.yy.mul(vec2(1.7, 1.3)))).g, off = sw.w;
    const damp = shade.mul(0.34).add(max(n0.y, 0).mul(0.2)).add(smoothstep(0.55, 0.95, sw.x).mul(0.12)).add(big.g.sub(0.5).mul(0.5)).add(b.h.sub(0.5).mul(-0.42));
    const green = smoothstep(0.5, 0.66, damp.add(cush.g.mul(0.42)).add(tuft.sub(0.5).mul(0.5))).mul(smoothstep(0.0, 0.16, off.add(tuft.sub(0.5).mul(0.2))));
    bark = over(bark, { ...ms, rgb: ms.rgb.mul(mix(vec3(0.17, 0.2, 0.42), vec3(0.72, 0.8, 1.8), saturate(green.mul(0.45).add(tuft.mul(0.5)).add(ms.h.sub(0.5).mul(0.5))))) }, green);
    // where it goes into the ground: earth splashed and crept up it unevenly, and the last of the light lost in the crease
    const er = surf.around(EARTH, P, n0, 0.8), soil = smoothstep(0.1, -0.02, off.add(mid.r.sub(0.5).mul(0.3)).add(b.h.sub(0.5).mul(0.2)).add(tuft.sub(0.5).mul(0.12)));
    bark = over(bark, { ...er, rgb: er.rgb.mul(vec3(0.17, 0.165, 0.15)) }, soil.mul(0.9)); bark.rgb = bark.rgb.mul(smoothstep(-0.05, 0.3, off.add(mid.g.sub(0.5).mul(0.16))).mul(0.66).add(0.34));
    // at the cut it is broken: red-brown and fibrous in the break, and no moss on it yet
    const torn = smoothstep(0.1, 0.02, float(top).sub(P.y).add(mid.r.sub(0.5).mul(0.07)).add(b.h.sub(0.5).mul(0.05)));
    bark.rgb = mix(bark.rgb, vec3(0.08, 0.048, 0.029).mul(b.h.mul(1.1).add(0.35)), torn.mul(0.85));
    // the sawn face
    let cut;
    if (surf.kit) { const c = texture(surf.kit.sawn.c, at).bias(-0.6), l = texture(surf.kit.sawn.n, at).bias(-0.6).rg.mul(2).sub(1); cut = { rgb: c.rgb, bend: vec3(l.x, 0, l.y).mul(0.9) }; }
    else { const r = length(at.sub(0.5)).mul(2), rings = sin(r.mul(60).add(texture(noiseTex, at.mul(1.4)).r.mul(5))).mul(0.5).add(0.5); cut = { rgb: mix(vec3(0.3, 0.19, 0.1), vec3(0.2, 0.115, 0.055), rings).mul(mix(0.7, 1.05, mid.g)), bend: vec3(0) }; }
    const rr = length(at.sub(0.5)).mul(2), stale = smoothstep(0.4, 0.8, big.r.mul(0.6).add(rr.mul(0.35)));
    // (what stands on it keeps the sky off the wood round its foot; and a mug that has stood there leaves its ring)
    const c0 = Math.cos(machine.yaw), s0 = Math.sin(machine.yaw), e = P.xz.sub(vec2(machine.x, machine.z)), l0 = abs(vec2(e.x.mul(c0).sub(e.y.mul(s0)), e.x.mul(s0).add(e.y.mul(c0)))).sub(vec2(Wd / 2 - 0.05, Dp / 2 - 0.05)), far = length(max(l0, 0));
    const cup = P.xz.sub(vec2(mug.x, mug.z)), press = max(exp(far.mul(-9)).mul(0.72), exp(length(cup).sub(0.27).max(0).mul(-8.5)).mul(0.9)).oneMinus();
    const ring = smoothstep(0.02, 0.004, abs(length(cup.sub(vec2(mug.ring[0], mug.ring[1]))).sub(0.272).add(mid.b.sub(0.5).mul(0.02)))).mul(smoothstep(0.35, 0.6, texture(noiseTex, cup.mul(0.9)).r));
    const cutRgb = cut.rgb.mul(mix(vec3(1.0), vec3(0.66, 0.7, 0.74), stale)).mul(mix(0.82, 1.08, mid.g)).mul(press).mul(mix(vec3(1), vec3(0.5, 0.4, 0.33), ring));
    const topMoss = smoothstep(0.78, 0.97, rr.add(mid.r.sub(0.5).mul(0.5))).mul(smoothstep(0.45, 0.62, big.r)), top2 = over({ rgb: cutRgb, h: float(0.5), bend: cut.bend }, { ...ms, rgb: ms.rgb.mul(0.8) }, topMoss);
    // Round the wood runs the bark's own thickness, sawn through: dark, crumbling, two fingers wide here and four there, parted
    // from the wood by a crack where it has dried and shrunk
    const thick = float(0.93).sub(mid.g.sub(0.5).mul(0.03)).sub(tuft.sub(0.5).mul(0.03)), band = smoothstep(-0.004, 0.004, rr.sub(thick)).mul(isTop), parted = smoothstep(0.012, 0.0, abs(rr.sub(thick))).mul(isTop);
    const sawn = mix(top2.rgb, vec3(0.07, 0.045, 0.029).mul(tuft.mul(1.3).add(0.25)), band.mul(0.92)).mul(parted.mul(0.75).oneMinus());
    m.colorNode = mix(bark.rgb, sawn, isTop); m.roughnessNode = mix(float(0.93), float(0.74), isTop);
    m.normalNode = toView(bent(n0, mix(bark.bend, top2.bend, isTop), 1.0));
    const mesh = new THREE.Mesh(o.geometry(), m); mesh.castShadow = mesh.receiveShadow = true; mesh.name = 'stump'; mesh.userData.footprint = false;
    // (its end in the ground is ragged: crumbs of soil lie over the last of it)
    m.maskNode = off.add(tuft.sub(0.5).mul(0.22)).add(mid.g.sub(0.5).mul(0.12)).greaterThan(-0.045);
    const banks = createBanks({ terrain, surf, noiseTex, tone: 0.24, moss: 0.35, wood: true });
    banks.ring(x, z, (a) => { const i = Math.round(((a % 6.28319) / 6.28319) * NA), k = (NV * (NA + 1) + i) * 3; return Math.hypot(side.p[k] - x, side.p[k + 2] - z) - 0.1; }, { wide: 0.42, high: 0.12, n: fine ? 96 : 40, rnd, inner: 0.34 });
    const g = new THREE.Group(); g.add(mesh, banks.mesh());
    // grass comes up to it and in between its roots
    g.stands = [[x, z, radius * 1.1]]; for (const [a, l] of roots) for (const k of [0.25, 0.6]) g.stands.push([x + Math.cos(a) * (radius * 1.1 + l * k), z + Math.sin(a) * (radius * 1.1 + l * k), 0.34 - 0.14 * k]);
    return g;
}

// ---- the machine. Bead-blasted aluminium with a cut edge, black keys in a sunken well, a glass trackpad, a glass
// screen. One mesh for all of it: `pt` says what a corner is made of
//   0 aluminium  1 a key  2 the deck (which part of it, by where it is)  3 the lid's face (likewise)  4 rubber, sockets
// `beast`: [end, end] of rounded bars in the island's own space with their thickness as w: as much of the animal in
// front of the machine as its glass can show
export function createLaptop({ surf, noiseTex, quality, atmosphere, beast, apps, icons, onIcon }) {
    const all = bundle({ uv: 2, pt: 1 }), fine = quality.post > 0, st = fine ? 7 : 3, R = 0.13;
    const edge = (h) => [[-0.014, 0, 0.3, -1], [-0.004, 0.006, 1, -0.5], [0, 0.02, 1, 0], [0, h - 0.016, 1, 0], [0, h - 0.016, 0.75, 0.6], [-0.009, h - 0.003, 0.75, 0.6], [-0.009, h - 0.003, 0.3, 1], [-0.013, h, 0, 1]];
    const body = slab(Wd, Dp, R, edge(BT), { steps: st, foot: true, top: false }); all.add(body, null, { pt: 0 });
    const lidFlat = slab(Wd, Dp, R, [[-0.013, BT, 0, 1]], { steps: st }); all.add(lidFlat, null, { pt: 2, uv: lidFlat.uv });
    // the keys, and what is printed on them
    const U = 2.62 / 14.5, GAP = 0.024, PX = 512, leg = []; let zz = -0.86;
    KEY_ROWS.forEach((row, r) => {
        const kd = r === 0 ? U * 0.62 : U; let kx = -2.62 / 2;
        row.forEach(([s, w]) => {
            const cw = w * U - GAP, cd = kd - GAP, x0 = kx + GAP / 2, z0 = zz + GAP / 2, half = s === '▼';
            const caps = half ? [[cd / 2 - 0.006, z0, '▲'], [cd / 2 - 0.006, z0 + cd / 2 + 0.006, '▼']] : [[s === '◀' || s === '▶' ? cd / 2 - 0.006 : cd, s === '◀' || s === '▶' ? z0 + cd / 2 + 0.006 : z0, s]];
            for (const [d, kz, label] of caps) {
                const cap = slab(cw, d, 0.018, [[0, 0, 1, 0], [0, 0.011, 1, 0.25], [-0.006, 0.0165, 0.35, 1]], { steps: fine ? 2 : 1 }), mx = place(x0 + cw / 2, BT + 0.001, kz + d / 2);
                all.add(cap, mx, { pt: 1, uv: cap.uv.map((v, i) => (i % 2 ? (v + kz + d / 2) / 1.0 + 0.9 : (v + x0 + cw / 2) / Wd + 0.5)) });
                leg.push([label, ((x0) / Wd + 0.5) * PX * 3, (kz + 0.9) * PX, (cw / Wd) * PX * 3, d * PX]);
            }
            kx += w * U;
        });
        zz += kd;
    });
    const kcv = document.createElement('canvas'); paintLegends(kcv, leg, PX * 3, PX * 1.12 | 0);
    const V1 = 1.12, legends = new THREE.CanvasTexture(kcv); legends.flipY = false; legends.colorSpace = THREE.NoColorSpace; legends.generateMipmaps = true; legends.minFilter = THREE.LinearMipmapLinearFilter; legends.anisotropy = 8;
    // sockets in the left side, a scoop in the front lip to open it by, feet
    for (const [z, w] of [[-0.72, 0.17], [-0.5, 0.1], [-0.33, 0.1]]) all.add(slab(0.036, w, 0.0179, [[0.006, 0, 0.7, 0.7], [0.004, 0.0035, 0, 1], [0, 0.0035, 0, 1]], { steps: 3 }), new THREE.Matrix4().makeTranslation(-Wd / 2, BT * 0.5, z).multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2)), { pt: 4 });
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) all.add(turned([[0, -0.018], [0.075, -0.018], [0.085, -0.008], [0.085, 0.004]], { steps: 14 }), place(sx * (Wd / 2 - 0.22), 0, sz * (Dp / 2 - 0.2)), { pt: 4 });
    all.add(rod([[-Wd / 2 + 0.24, BT * 0.86, -Dp / 2 + 0.045], [Wd / 2 - 0.24, BT * 0.86, -Dp / 2 + 0.045]], 0.036, 0.036, { straight: true, round: 10 }), null, { pt: 4 });
    // the lid: a thin shell, its face black glass
    const LT = 0.052, tilt = new THREE.Matrix4().makeTranslation(0, BT * 0.9, -Dp / 2 + 0.05).multiply(new THREE.Matrix4().makeRotationX(-0.27)).multiply(new THREE.Matrix4().makeTranslation(0, LH / 2 + 0.01, 0)).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
    const shell = slab(Wd, LH, R, [[-0.02, -LT, 0.4, -1], [-0.006, -LT + 0.004, 1, -0.7], [0, -LT + 0.016, 1, 0], [0, -0.008, 1, 0], [0, -0.008, 0.7, 0.7], [-0.007, 0, 0.7, 0.7]], { steps: st, foot: true, top: false }); all.add(shell, tilt, { pt: 5, uv: shell.p.flatMap((v, i) => (i % 3 === 0 ? [v, shell.p[i + 2]] : [])) });
    const glass = slab(Wd, LH, R, [[-0.007, 0, 0, 1]], { steps: st }); all.add(glass, tilt, { pt: 3, uv: glass.uv });

    // the picture: four screens in one sheet, cross-faded
    const scv = document.createElement('canvas'); paintScreens(scv, apps, icons, quality.post < 2);
    const screenTex = new THREE.CanvasTexture(scv); screenTex.flipY = false; screenTex.colorSpace = THREE.SRGBColorSpace; screenTex.generateMipmaps = true; screenTex.minFilter = THREE.LinearMipmapLinearFilter; screenTex.anisotropy = 8;
    let repaint = 0; onIcon.push(() => { clearTimeout(repaint); repaint = setTimeout(() => { paintScreens(scv, apps, icons, quality.post < 2); screenTex.needsUpdate = true; }, 60); });
    const uScreen = uniform(new THREE.Vector3(0, 1, 0));                    // showing, coming, how far along

    const m = new THREE.MeshStandardNodeMaterial(), pt = attribute('pt', 'float'), at = attribute('uv', 'vec2');
    const is = (k) => step(k - 0.5, pt).mul(step(pt, k + 0.5)), key = is(1), deck = is(2), pane = is(3), black = is(4), back = is(5);
    const box2 = (p, c, h, r) => { const d = abs(p.sub(vec2(...c))).sub(vec2(h[0] - r, h[1] - r)); return length(max(d, 0)).add(min(max(d.x, d.y), 0)).sub(r); };
    const aa = (d) => { const w = fwidth(d).max(0.0008); return smoothstep(w, w.negate(), d); };
    const well = aa(box2(at, [0, (-0.86 + zz) / 2], [2.62 / 2 + 0.012, (zz + 0.86) / 2 + 0.012], 0.03)).mul(deck);
    const padD = box2(at, [0, 0.565], [0.62, 0.36], 0.045), pad = aa(padD).mul(deck), groove = aa(abs(padD).sub(0.004)).mul(deck);
    // speaker holes either side of the keys, melting into a grey as they get too small to see
    const g = at.mul(38), dots = smoothstep(0.34, 0.26, length(fract(g).sub(0.5))), far = smoothstep(0.25, 0.8, fwidth(g.x).max(fwidth(g.y))), holes = mix(dots, float(0.28), far).mul(smoothstep(0.0, 0.004, abs(at.x).sub(1.345))).mul(smoothstep(1.455, 1.451, abs(at.x))).mul(smoothstep(-0.83, -0.826, at.y)).mul(smoothstep(0.2, 0.196, at.y)).mul(deck);
    // the pane: a black border, the picture inside it with its own round corners, a camera's notch at the top (its uv runs down from the top edge)
    const HW = Wd / 2 - 0.062, HT = LH / 2 - 0.062, shown = aa(box2(at, [0, 0], [HW, HT], 0.05)).mul(aa(box2(at, [0, -HT], [0.17, 0.045], 0.03)).oneMinus()).mul(pane);
    // (its glass runs out to the cut edge of the shell)
    const metalRim = aa(box2(at, [0, 0], [Wd / 2 - 0.009, LH / 2 - 0.009], R - 0.009)).oneMinus().mul(pane);
    const suv = at.div(vec2(HW * 2, HT * 2)).add(0.5).clamp(0.002, 0.998);
    const cell = (i) => texture(screenTex, suv.add(vec2(i.mod(2.0), floor(i.mul(0.5)))).div(vec2(SCREEN.cols, SCREEN.rows))).bias(-0.5).rgb;
    const smear = texture(noiseTex, at.mul(0.8)), fineN = texture(noiseTex, at.mul(5.0)).g;
    const print = texture(legends, vec2(at.x, at.y.div(V1))).r.mul(key).mul(smoothstep(0.9, 0.98, normalGeometry.y));
    const dark = max(max(key, black), max(well, max(pane.mul(metalRim.oneMinus()), max(groove, holes))));
    // The lid's back leans out over the edge of the bluff, so that what it mirrors is not the sky but the dark woods below, blurred,
    // with some of the low sky toward its upper edge. On it a footprint, three toes and a heel, polished into the dull metal
    const NW = normalize(modelWorldMatrix.mul(vec4(normalGeometry, 0)).xyz), RW = reflect(normalize(positionWorld.sub(cameraPosition)), NW), below = smoothstep(0.42, -0.3, RW.y).mul(back);
    const toe = (x, y, a, l, w) => { const d = at.sub(vec2(x, y)), c = Math.cos(a), s = Math.sin(a), u = d.x.mul(c).add(d.y.mul(s)), v = d.y.mul(c).sub(d.x.mul(s)); return length(vec2(u.div(w), v.div(l))).sub(1).mul(w); };
    const print3 = aa(min(min(toe(0, -0.1, 0, 0.17, 0.052), toe(-0.125, -0.045, -0.62, 0.135, 0.046)), min(toe(0.125, -0.045, 0.62, 0.135, 0.046), toe(0, 0.135, 0, 0.085, 0.075)))).mul(back).mul(smoothstep(0.3, 0.9, normalGeometry.z.negate()));
    const alu = vec3(0.46, 0.465, 0.48).mul(mix(vec3(1), vec3(0.17, 0.2, 0.17), below)).mul(print3.mul(0.62).oneMinus());
    m.colorNode = mix(mix(alu, alu.mul(0.93), pad), mix(mix(vec3(0.011), vec3(0.006), well), vec3(0.55), print.mul(0.85)), dark);
    m.metalnessNode = mix(float(0.95), float(0.0), dark);
    // skin leaves grease on what it touches: the keys' tops shine a little, the pad is clouded
    m.roughnessNode = mix(mix(float(0.44).add(fineN.sub(0.5).mul(0.05)).sub(print3.mul(0.28)), float(0.27).add(smear.g.mul(0.2)), pad), mix(mix(float(0.62), float(0.4), smear.r.mul(key)), float(0.045).add(smear.r.mul(0.03)), pane), dark);
    // What the glass mirrors, faintly: the open sky behind the animal, the dark line of the woods under it, and the
    // animal itself
    const sheen = Fn(() => {
        const V = normalize(cameraPosition.sub(positionWorld)), N = normalize(modelWorldMatrix.mul(vec4(normalGeometry, 0)).xyz), R = reflect(V.negate(), N).toVar(), fres = float(1).sub(saturate(dot(N, V))).pow(5).mul(0.95).add(0.05);
        const edge = texture(noiseTex, vec2(atan(R.z, R.x).mul(0.9), 0.37)).g.sub(0.5).mul(0.1).add(0.13);
        const c = mix(vec3(0.03, 0.042, 0.018).mul(atmosphere.uSunColor.g.mul(0.2)), atmosphere.skyMirror(normalize(vec3(R.x, max(R.y, 0.03), R.z)), float(1)), smoothstep(-0.02, 0.02, R.y.sub(edge))).toVar();
        for (let i = 0; i < beast.array.length; i += 2) {
            // (how near the mirrored line of sight comes to the bar, and where along both)
            const a = beast.element(i), d = beast.element(i + 1).xyz.sub(a.xyz), w = a.xyz.sub(positionWorld), dd = dot(d, d).max(1e-4), dr = dot(d, R), wr = dot(w, R), wd = dot(w, d), den = dd.sub(dr.mul(dr)).max(1e-4);
            const s = saturate(dr.mul(wr).sub(wd).div(den)), t = max(wr.add(s.mul(dr)), 0), gap = length(w.add(d.mul(s)).sub(R.mul(t))), thick = mix(a.w, beast.element(i + 1).w, s);
            const rough = texture(noiseTex, vec2(s.mul(0.6).add(i * 0.17), gap.mul(0.5))).g;
            c.assign(mix(c, vec3(0.13, 0.085, 0.05).mul(atmosphere.uSunColor.g).mul(0.09).mul(rough.add(0.5)), smoothstep(thick, thick.mul(0.82), gap.add(rough.sub(0.5).mul(0.12)))));
        }
        return c.mul(fres).mul(1.35);
    });
    m.emissiveNode = mix(cell(uScreen.x), cell(uScreen.y), uScreen.z).mul(shown).mul(1.75).add(quality.post > 1 ? sheen().mul(pane).mul(metalRim.oneMinus()) : vec3(0));
    const mesh = new THREE.Mesh(all.geometry(), m); mesh.castShadow = mesh.receiveShadow = true; mesh.name = 'laptop';
    return { mesh, uScreen };
}

// ---- an enamel mug with coffee in it and a spoon. The enamel is thick and glossy, and where it has been knocked off
// the iron under it has rusted. 0 enamel, 1 the blue rim, 2 coffee, 3 steel
export function createMug({ noiseTex, quality }) {
    const all = bundle({ pt: 1 }), n = quality.post > 0 ? 40 : 18, dent = (a, y) => 0.004 * Math.sin(a * 2 + 1) * y + 0.003 * Math.sin(a * 3 + y * 6);
    all.add(turned([[0, 0.012], [0.24, 0.012], [0.262, 0], [0.285, 0.006], [0.296, 0.03], [0.302, 0.08], [0.322, 0.34], [0.337, 0.594]], { steps: n, wobble: dent }), null, { pt: 0 });
    all.add(turned([[0.337, 0.592], [0.352, 0.597], [0.359, 0.61], [0.354, 0.624], [0.341, 0.629], [0.33, 0.622], [0.326, 0.6]], { steps: n, wobble: dent, crease: -1 }), null, { pt: 1 });
    all.add(turned([[0.326, 0.602], [0.314, 0.34], [0.3, 0.2]], { steps: n, wobble: dent }), null, { pt: 0 });
    all.add(turned([[0.3145, 0.505], [0.3, 0.498], [0, 0.498]], { steps: n }), null, { pt: 2 });
    all.add(rod([[0.3, 0.52, 0], [0.36, 0.535, 0], [0.46, 0.52, 0], [0.525, 0.44, 0], [0.525, 0.32, 0], [0.47, 0.21, 0], [0.38, 0.165, 0], [0.295, 0.17, 0]], 0.052, 0.016, { steps: 26, round: 10, up: [0, 0, 1], square: 0.8 }), null, { pt: 0 });
    all.add(rod([[-0.12, 0.1, 0.1], [-0.2, 0.45, 0.17], [-0.262, 0.7, 0.215], [-0.32, 0.92, 0.25], [-0.35, 1.01, 0.263]], (t) => lerp(0.014, 0.036, ss(0.45, 0.93, t)) * (1 - 0.35 * ss(0.94, 1, t)), 0.009, { steps: 22, round: 8, up: [0.76, 0.2, -0.62] }), null, { pt: 3 });
    const m = new THREE.MeshStandardNodeMaterial(), pt = attribute('pt', 'float'), is = (k) => step(k - 0.5, pt).mul(step(pt, k + 0.5)), P = positionGeometry, rim = is(1), brew = is(2), steel = is(3), a = atan(P.z, P.x);
    const n1 = texture(noiseTex, vec2(a.mul(0.32), P.y.mul(0.9))), n2 = texture(noiseTex, P.xz.mul(1.9).add(P.y.mul(1.3))), n3 = texture(noiseTex, P.xy.mul(5.0).add(P.z.mul(3.0))).g;
    // knocked where a mug is knocked: the lip, the foot, the outside of the handle
    const risk = max(smoothstep(0.575, 0.625, P.y).mul(0.13), max(smoothstep(0.07, 0.0, P.y).mul(0.15), smoothstep(0.5, 0.54, P.x).mul(0.12)));
    const chipD = n2.g.mul(0.72).add(n3.mul(0.28)).add(risk).sub(0.76), chip = smoothstep(0.0, 0.012, chipD).mul(steel.oneMinus()).mul(brew.oneMinus()), rust = smoothstep(-0.035, 0.0, chipD).mul(chip.oneMinus()).mul(steel.add(brew).oneMinus());
    const speck = smoothstep(0.8, 0.86, n3).mul(0.25), drip = smoothstep(0.6, 0.72, n1.g).mul(smoothstep(0.2, 0.55, P.y)).mul(smoothstep(0.62, 0.55, P.y)).mul(0.35);
    let c = mix(vec3(0.55, 0.53, 0.47), vec3(0.03, 0.075, 0.19), rim);
    c = mix(c.mul(speck.oneMinus()), vec3(0.2, 0.11, 0.045), drip.mul(rim.oneMinus())); c = mix(c, vec3(0.24, 0.105, 0.035), rust.mul(0.55)); c = mix(c, mix(vec3(0.02, 0.018, 0.018), vec3(0.11, 0.04, 0.014), smoothstep(0.4, 0.65, n1.g)), chip);
    // coffee: nearly black, a paler skin of oil and small bubbles against the wall
    const r = length(P.xz), foam = smoothstep(0.283, 0.306, r.add(n3.sub(0.5).mul(0.03))).mul(brew);
    c = mix(c, mix(vec3(0.016, 0.0065, 0.003), vec3(0.15, 0.085, 0.04), foam.mul(0.7)), brew); c = mix(c, vec3(0.56, 0.55, 0.53), steel);
    c = c.mul(smoothstep(-0.02, 0.13, P.y).mul(0.5).add(0.5));                      // (and little under its belly)
    // (little light finds its way down inside: where the wall looks toward the middle)
    const within = smoothstep(-0.05, -0.2, dot(normalGeometry.xz, P.xz.div(max(r, 0.01))));
    m.colorNode = c.mul(mix(1.0, 0.5, smoothstep(0.6, 0.5, P.y).mul(within).mul(brew.oneMinus()).mul(steel.oneMinus())));
    m.roughnessNode = mix(mix(mix(float(0.13).add(n1.g.sub(0.4).max(0).mul(0.3)), 0.85, chip), mix(float(0.035), float(0.4), foam), brew), float(0.24), steel); m.metalnessNode = steel;
    const wave = vec3(sin(P.x.mul(23).add(P.y.mul(9))), 0, cos(P.z.mul(21).add(P.y.mul(7)))).mul(0.018);
    m.normalNode = Fn(() => normalize(modelWorldMatrix.mul(vec4(normalize(normalGeometry.add(wave.mul(brew.oneMinus()))), 0)).xyz))().transformDirection(cameraViewMatrix);
    const mesh = new THREE.Mesh(all.geometry(), m); mesh.castShadow = mesh.receiveShadow = true; mesh.name = 'mug';
    return mesh;
}
