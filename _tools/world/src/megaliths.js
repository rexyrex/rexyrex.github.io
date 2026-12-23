// The standing stones themselves: a dozen menhirs, each cut and weathered on its own, with a plate let into a
// dressed place on both faces: a bronze rim, and inside it, a finger's breadth down, the app's icon in fired
// enamel. They are drawn as one mesh; which stone a corner belongs to says which matrix moves it, so each can
// be knocked over by itself. (When they fall and rise is in scenes.js.)
import * as THREE from 'three/webgpu';
import {
    Fn, attribute, uniformArray, texture, vec2, vec3, vec4, float, mix, max, min, abs, normalize, dot, length, int, sign, saturate, normalGeometry, positionGeometry, normalLocal, varying, output, step,
} from 'three/tsl';
import { smoothstep } from './tsl.js';
import { mulberry32, lerp, clamp, smoothstep as ss } from './noise.js';
import { block, bundle, perlin3 } from './stone.js';
import { LICHEN, ROCK, MOSS, EARTH, pattern, over, bent, toView } from './kit.js';
import { moves } from './motion.js';

export const ICON = 1.12, BURY = 0.45;
const _inv = new THREE.Matrix4(), clamp01 = (v) => max(min(v, 1), 0);
const R = 0.2 * ICON;                                                  // the plate's corner radius
const rr = (x, y, h = ICON / 2, r = R) => { const a = Math.abs(x) - h + r, b = Math.abs(y) - h + r; return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - r; };

// the plate: a rim round a rounded square and a sheet of enamel in it, slightly domed. It faces +z at z = 0. The rim was cast by
// hand and has been knocked about for years: no two of them run alike, and none runs even
function plate(fine, seed) {
    const n = fine ? 8 : 4, E = fine ? 9 : 3, loop = [];
    for (let c = 0; c < 4; c++) for (let i = 0; i <= n; i++) { const a = (c + i / n) * Math.PI / 2, cx = c === 0 || c === 3 ? 1 : -1, cy = c < 2 ? 1 : -1; loop.push([cx * (ICON / 2 - R), cy * (ICON / 2 - R), Math.cos(a), Math.sin(a)]); if (i === n) for (let k = 1; k < E; k++) { const t = lerp(1, -1, k / E) * (ICON / 2 - R), u = -t; loop.push(c === 0 ? [t, ICON / 2 - R, 0, 1] : c === 1 ? [-(ICON / 2 - R), t, -1, 0] : c === 2 ? [u, -(ICON / 2 - R), 0, -1] : [ICON / 2 - R, u, 1, 0]); } }
    const P = [], N = [], I = [], K = [], m = loop.length;
    // across the rim: [how far out from the plate's edge, how high, normal out, normal up, 0 rim | 1 enamel]
    const prof = [[0.062, -0.05, 1, 0, 0], [0.062, 0.012, 0.9, 0.4, 0], [0.05, 0.03, 0.45, 0.9, 0], [0.014, 0.034, -0.35, 0.93, 0], [0.0, 0.022, -0.95, 0.3, 0], [-0.002, 0.0, -1, 0.1, 0], [-0.002, 0.0, 0.1, 1, 1], [-0.05, 0.0055, 0.06, 1, 1], [-0.2, 0.009, 0.02, 1, 1]];
    for (const [cx, cy, nx, ny] of loop) { const px = cx + nx * R, py = cy + ny * R, w = perlin3(px * 2.6 + seed * 9, py * 2.6, seed * 3) + 0.6 * perlin3(px * 8 + seed * 5, py * 8, seed), dent = Math.max(0, perlin3(px * 4.3, py * 4.3 + seed * 7, seed * 5) - 0.18) * 2.2; for (const [o0, z0, a, b, k] of prof) { const on = k ? 0 : 1, o = o0 + on * (o0 > 0.03 ? 0.03 : 0.009) * w - on * dent * 0.02, z = z0 > 0.005 && on ? z0 * (1 + 0.42 * w) - dent * 0.03 : z0; P.push(cx + nx * (R + o), cy + ny * (R + o), z); const l = Math.hypot(a, b); N.push(nx * a / l + (k ? 0 : 0.35 * w * ny), ny * a / l - (k ? 0 : 0.35 * w * nx), b / l); K.push(k); } }
    const q = prof.length;
    for (let i = 0; i < m; i++) for (let j = 0; j < q - 1; j++) { if (j === 5) continue; const a = i * q + j, b = ((i + 1) % m) * q + j; I.push(a, b, a + 1, b, b + 1, a + 1); }
    P.push(0, 0, 0.012); N.push(0, 0, 1); K.push(1); for (let i = 0; i < m; i++) I.push(m * q, i * q + q - 1, ((i + 1) % m) * q + q - 1);
    return { p: P, n: N, idx: I, k: K };
}

export function createMegaliths({ count: n, surf, noiseTex, iconTex, cols, rows, quality, atmosphere, site }) {
    const rnd = mulberry32(5150), fine = quality.post > 1, all = bundle({ si: 2, wear: 2, ic: 4 }), out = [];
    for (let i = 0; i < n; i++) {
        const w = lerp(1.72, 2.1, rnd()), h = lerp(3.15, 4.15, rnd()) + BURY, d = lerp(0.62, 0.86, rnd()), iy = lerp(2.0, 2.2, rnd()), zf = lerp(0.27, 0.33, rnd());
        const slant = lerp(-0.42, 0.42, rnd()), peak = lerp(0.05, 0.5, rnd()), bow = lerp(-0.1, 0.1, rnd()), thin = lerp(0.62, 0.86, rnd()), twist = lerp(-0.12, 0.12, rnd());
        // (level a whole cell of the stone's own net beyond the plate: a cell that lay half on it would rise over its corner)
        const net = fine ? 0.1 : 0.32, near = (x, y) => 1 - ss(0.075 + net, 0.26 + net * 1.3, rr(x, y - iy));
        const g = block({
            w, h, d, bury: BURY, seg: fine ? [15, 28, 8] : [8, 14, 4], seed: 300 + i * 17, round: 0.07, chips: 20, bite: 0.42, rough: 0.075, grain: 0.95, foot: true,
            shape(p, o) {
                const v = clamp((p[1] + BURY) / h, 0, 1), u = p[0] / (w / 2);
                const wide = lerp(1.06, thin, v * v) + 0.07 * perlin3(v * 3.2, u > 0 ? o : o + 9, 0.5) + 0.05 * Math.sin(v * 5 + o);
                p[0] = p[0] * wide + bow * Math.sin(v * Math.PI) * 1.2;
                p[2] = p[2] * lerp(1.32, 0.72, v) + twist * v * p[0] * 0.6 + 0.09 * perlin3(p[0] * 1.1 + o, p[1] * 0.8, p[2] > 0 ? 3 : 8);
                // Below the ground it was never dressed at all: broken off the bed it came from, narrower, its end all at angles.
                // It shows when the stone is down
                const u2 = ss(0.12, -BURY, p[1]);
                if (u2 > 0) { const e = perlin3(p[0] * 2.3 + o * 3, p[1] * 2.1, p[2] * 2.6 + o), f = perlin3(p[0] * 5.1, o * 5, p[2] * 4.7); p[0] *= 1 - u2 * (0.17 + 0.3 * e); p[2] *= 1 - u2 * (0.2 + 0.36 * f); p[1] += u2 * u2 * (0.16 + 0.34 * e + 0.2 * f + 0.22 * Math.sin(o * 7 + p[0] * 1.7)); }
                const t = ss(0.72, 1, v); p[1] += t * (slant * u - peak * u * u) * 0.9;
                // the place dressed for the plate, a little lower than the face round it
                const k = near(p[0], p[1]); if (k > 0) p[2] = lerp(p[2], Math.sign(p[2]) * zf, k);
            },
            flat: (x, y) => near(x, y),
        });
        const cell = [i % cols, Math.floor(i / cols)], sd = rnd();
        all.add(g, null, { si: [i, 0], wear: g.wear, ic: [cell[0], cell[1], sd, iy] });
        for (const s of [1, -1]) {
            const sheet = plate(fine, i * 0.37 + (s > 0 ? 0 : 5.3)), mx = new THREE.Matrix4().makeTranslation(0, iy, s * (zf - 0.004)); if (s < 0) mx.multiply(new THREE.Matrix4().makeRotationY(Math.PI));
            const si = []; for (const k of sheet.k) si.push(i, 1 + k); all.add(sheet, mx, { si, ic: [cell[0], cell[1], sd, iy] });
        }
        // (what it takes up on the ground: a little less than itself, so that the grass comes right up to it)
        const geo = new THREE.BoxGeometry(w * 0.84, h - 0.3, d * 0.86).translate(0, h / 2 - BURY, 0);
        out.push({ geometry: geo, depth: d * 1.3, w, d });
    }
    const mats = out.map(() => new THREE.Matrix4()), were = out.map(() => new THREE.Matrix4()), stir = out.map(() => 0), glow = out.map(() => 0), suns = out.map(() => new THREE.Vector3()), uS = uniformArray(suns, 'vec3'), uM = uniformArray(mats, 'mat4'), uG = uniformArray(glow, 'float');
    const si = attribute('si', 'vec2'), ic = attribute('ic', 'vec4'), wear = attribute('wear', 'vec2'), pg = positionGeometry, n0 = normalize(normalGeometry), who = int(si.x.add(0.5));
    const m = new THREE.MeshStandardNodeMaterial();
    m.positionNode = Fn(() => { const M = uM.element(who); normalLocal.assign(M.mul(vec4(normalGeometry, 0)).xyz); return M.mul(vec4(positionGeometry, 1)).xyz; })();
    const isPlate = smoothstep(0.4, 0.6, si.y), isEnamel = smoothstep(1.4, 1.6, si.y), lit = varying(uG.element(who)), seed = ic.z;
    // what is local turned into the world: the sun's side and the wet side stay where they are when a stone stands
    const M3 = (v) => normalize(uM.element(int(varying(si.x).add(0.5))).mul(vec4(v, 0)).xyz);

    // ---- the stone
    const at = pg.add(vec3(seed.mul(17.3), seed.mul(5.1), seed.mul(11.7))), off = pg.y;
    const big = texture(noiseTex, at.xy.mul(0.1).add(at.z.mul(0.17))), mid = texture(noiseTex, at.yx.mul(0.33).add(at.z.mul(0.29))), blot = texture(noiseTex, at.xy.mul(0.62).add(at.zz.mul(0.41)));
    const A = surf.around(ROCK, at, n0, 0.42), L = surf.around(LICHEN, at, n0, 0.5);
    const tone = mix(0.78, 1.14, seed.mul(7.31).fract());
    const grey = { rgb: pattern(A.rgb, ROCK).mul(mix(vec3(0.125, 0.118, 0.104), vec3(0.165, 0.142, 0.115), seed.mul(3.7).fract())).mul(tone), h: A.h, bend: A.bend };
    // the dressed place round the plate is bare: chiselled in strokes, cleaner than the rest
    const c = vec2(pg.x, pg.y.sub(ic.w)), b = abs(c).sub(ICON / 2 - R), dist = length(max(b, 0.0)).add(min(max(b.x, b.y), 0.0)).sub(R), face = smoothstep(0.75, 0.95, abs(n0.z)), dressed = smoothstep(0.2, 0.09, dist.add(mid.g.sub(0.5).mul(0.12))).mul(face);
    let look = over(grey, { rgb: L.rgb.mul(1.0), h: L.h, bend: L.bend }, smoothstep(0.4, 0.62, big.r.add(mid.g.sub(0.5).mul(0.55)).sub(wear.x.mul(0.2)).sub(dressed.mul(0.4))));
    look = { ...look, rgb: look.rgb.mul(wear.x.mul(0.5).mul(mid.g.add(0.4)).add(1.0)).mul(wear.y.mul(-0.45).add(1.0)).mul(mix(1.0, 0.72, smoothstep(0.52, 0.72, blot.g))) };
    // (moss and lichen grew while it stood: what was the shaded side then is so still, however it lies now)
    const shade = dot(n0, varying(uS.element(who))).mul(-0.5).add(0.5), up = n0.y;
    const mossy = smoothstep(0.5, 0.72, mid.r.mul(0.5).add(shade.mul(0.3)).add(up.max(0).mul(0.22)).add(wear.y.mul(0.25)).add(smoothstep(1.3, 0.0, off).mul(0.2)).add(A.h.sub(0.5).mul(-0.3)).add(texture(noiseTex, at.xy.mul(1.3).add(at.zz.mul(0.9))).g.sub(0.5).mul(0.42)).sub(wear.x.mul(0.16)).sub(dressed.mul(0.5))).mul(smoothstep(-0.02, 0.14, off.add(big.g.sub(0.5).mul(0.3))));
    const mossS = surf.around(MOSS, at, n0, 1.9);
    look = over(look, { ...mossS, rgb: mossS.rgb.mul(mix(vec3(0.5, 0.42, 0.6), vec3(0.95, 0.9, 1.0), mid.g)) }, mossy);
    const earth = surf.around(EARTH, at, n0, 0.8);
    // (rain splashes it with soil a hand high; further down it is stained by the earth it stood in, which clings in the hollows)
    const splash = off.sub(mid.g.mul(0.4)).sub(big.g.mul(0.3)).sub(blot.r.mul(0.24)).sub(A.h.mul(0.1)).add(0.04);
    look = over(look, { ...earth, rgb: earth.rgb.mul(0.36) }, max(smoothstep(0.16, -0.1, splash).mul(smoothstep(0.62, 0.38, A.h).mul(0.55).add(0.15)), smoothstep(0.02, -0.1, off).mul(smoothstep(0.52, 0.66, A.h.oneMinus().mul(0.75).add(blot.g.mul(0.35)).add(wear.y.mul(0.3)).sub(wear.x.mul(0.2)))).mul(0.62)));
    look = { ...look, rgb: look.rgb.mul(mix(vec3(0.7, 0.62, 0.54), vec3(1), smoothstep(-0.1, 0.24, splash))).mul(smoothstep(-0.03, 0.16, off).mul(0.4).add(0.6)) };
    const near = smoothstep(0.085, 0.05, dist).mul(face);                                       // dirt and shade in the joint against the rim
    const stone = look.rgb.mul(mix(1.0, 0.4, near)).toVar();

    // ---- The plate: the icon the right way round from either side. It is cut into the same stone, what is pale in it standing up
    // and what is dark sunk, and painted; the paint has gone from the edges first and holds longest where it lies deep
    const q = vec2(pg.x.mul(sign(n0.z)), pg.y.sub(ic.w).negate()).div(ICON), inner = 236 / 256;
    const read = (dx, dy) => texture(iconTex, vec2(ic.x, ic.y).add(clamp01(q.add(vec2(dx, dy)).add(0.5)).mul(inner).add(10 / 256)).div(vec2(cols, rows))).bias(-0.7).rgb, high = (c) => dot(c, vec3(0.3, 0.59, 0.11)), E = 0.0125;
    const icon = read(0, 0).toVar(), hE = high(read(E, 0)).toVar(), hW = high(read(-E, 0)).toVar(), hS = high(read(0, E)).toVar(), hN = high(read(0, -E)).toVar(), h0 = high(icon).toVar();
    const slope = vec2(hE.sub(hW), hS.sub(hN)).toVar(), lies = hE.add(hW).add(hS).add(hN).mul(0.25).sub(h0).toVar(), arris = smoothstep(0.03, 0.2, length(slope)).toVar();          // (lies: above nought in a hollow, below it on an edge)
    const age = texture(noiseTex, q.mul(1.1).add(seed.mul(9.0))), fineN = texture(noiseTex, q.mul(4.3).add(seed.mul(3.0)));
    const craze = smoothstep(0.05, 0.015, fineN.a).mul(smoothstep(0.45, 0.7, age.r)), chip = smoothstep(-0.02, -0.004, dist.add(fineN.g.sub(0.72).mul(0.07)).add(age.g.sub(0.5).mul(0.03)));
    // (gone: flaked off down to the stone. And where the sun and the rain come at the edge the colour has bleached and worn
    // down to the pale ground coat, with no sharp border to it)
    const flat = dot(icon, vec3(0.3, 0.59, 0.11)), blue = smoothstep(0.04, 0.3, icon.b.sub(max(icon.g, icon.r.mul(0.75)))).toVar();
    const gone = smoothstep(blue.mul(-0.05).add(0.64), blue.mul(-0.05).add(0.72), fineN.g.mul(0.6).add(age.g.mul(0.42)).add(A.h.sub(0.5).mul(0.3)).add(arris.mul(0.13)).add(lies.mul(-0.5)).add(smoothstep(-0.2, 0.0, dist).mul(0.07))).toVar(), bleach = smoothstep(-0.16, 0.0, dist.add(age.r.sub(0.5).mul(0.16)).add(fineN.r.sub(0.5).mul(0.05)));
    // It has stood in the weather for years: the colours have gone flat, dirt lies along the rim and in whatever is cut deep,
    // and mud has splashed the lower edge. It is dull, and it is lit by nothing but the day
    const rimShade = smoothstep(-0.075, -0.004, dist), nook = smoothstep(0.56, 0.9, abs(q.x).add(abs(q.y)).add(age.g.sub(0.5).mul(0.3)));     // (nook: the corners, that no rain washes)
    const dust = saturate(smoothstep(-0.13, 0.0, dist).mul(age.g.add(0.1)).mul(0.75).add(smoothstep(0.0, 0.12, lies).mul(0.6)).add(smoothstep(0.24, 0.5, q.y).mul(age.g.add(0.15)).mul(0.5)).add(age.r.sub(0.45).max(0).mul(0.6)).add(nook.mul(0.75)).add(0.075));
    // (blue and violet are the pigments that keep least in the open: they go grey, then green, and flake first)
    const paint = mix(mix(vec3(flat), icon, mix(0.62, 0.3, blue)).mul(mix(vec3(1), vec3(0.88, 1.06, 0.86), blue)).mul(0.27).add(0.004), vec3(0.2, 0.19, 0.165), bleach.mul(0.5)).mul(pattern(A.rgb, ROCK).mul(0.65).add(0.35)), glaze = mix(paint, grey.rgb.mul(1.15), gone.mul(0.9));
    const enamel = mix(mix(glaze.mul(mix(1.0, 0.6, craze)), vec3(0.105, 0.085, 0.058), dust), vec3(0.075, 0.05, 0.034), chip).mul(rimShade.mul(-0.35).add(1)).mul(smoothstep(0.0, 0.16, lies).mul(-0.45).add(1));
    // (verdigris creeps: faint at first, thickest where the wet stands, along the lower rail and in the corners)
    const patina = smoothstep(0.3, 0.95, mid.r.mul(0.55).add(fineN.g.mul(0.3)).add(age.g.mul(0.2)).add(smoothstep(-0.2, 0.55, q.y).mul(0.16)).add(nook.mul(0.12))), bronze = mix(vec3(0.33, 0.2, 0.09), vec3(0.09, 0.15, 0.115), patina);
    // (and it does not go round unbroken: here lichen has grown across it, there it is knocked off down to the stone or lies under dirt)
    const lost = smoothstep(0.5, 0.6, blot.g.mul(0.42).add(mid.g.mul(0.34)).add(fineN.g.mul(0.24)).add(L.h.sub(0.5).mul(0.25)).add(nook.mul(0.03))), grime = smoothstep(0.35, 0.8, fineN.g.mul(0.6).add(age.g.mul(0.5)));
    const rim = mix(bronze.mul(mix(0.35, 1.1, grime.oneMinus())), look.rgb.mul(0.92), lost);
    m.colorNode = mix(stone, mix(rim, enamel, isEnamel), isPlate);
    m.roughnessNode = mix(float(0.92), mix(mix(mix(0.42, 0.75, patina), 0.9, max(lost, grime.mul(0.6))), mix(mix(0.5, 0.8, dust.mul(1.5).saturate()), 0.9, max(chip, gone)), isEnamel), isPlate);
    m.metalnessNode = isPlate.mul(isEnamel.oneMinus()).mul(patina.oneMinus()).mul(lost.oneMinus()).mul(grime.oneMinus()).mul(0.85);
    const stroke = vec3(0, texture(noiseTex, vec2(at.x.mul(0.6), at.y.mul(5.0))).g.sub(0.5).mul(dressed).mul(0.5), 0);
    const wave = mix(look.bend.mul(lost.mul(0.8).add(0.25)).add(vec3(fineN.r.sub(0.5), fineN.b.sub(0.5), 0).mul(0.5)), look.bend.mul(0.55).add(vec3(slope.x.mul(sign(n0.z)).negate(), slope.y, 0).mul(1.5)), isEnamel);
    m.normalNode = toView(M3(bent(n0, mix(look.bend.mul(mix(1.0, 0.45, dressed)).add(stroke), wave, isPlate), 1.0)));
    // (its shaded side does not only see the blue of the sky: the sunlit ground before it throws its own warm light on it, most low down)
    const wn = M3(n0), bounce = atmosphere.uSunColor.mul(atmosphere.uSunDir.y.max(0.1)).mul(vec3(0.115, 0.095, 0.048)).mul(wn.y.mul(-0.35).add(0.5)).mul(smoothstep(4.4, 0.2, off).mul(0.6).add(0.4)).mul(smoothstep(0.5, -0.2, dot(wn, atmosphere.uSunDir)).mul(0.7).add(0.3));
    m.emissiveNode = icon.mul(isEnamel).mul(chip.oneMinus()).mul(lit.mul(0.9)).add(m.colorNode.mul(bounce).mul(0.62));
    // (while a stone goes over or is set up again it tells the picture, which is gathered over many frames, where it was a frame ago)
    if (quality.taa) { const uW = uniformArray(were, 'mat4'), uB = uniformArray(stir, 'float'); moves(m, uW.element(who).mul(vec4(positionGeometry, 1)).xyz, uM.element(who).mul(vec4(positionGeometry, 1)).xyz); m.outputNode = vec4(output.rgb, step(varying(uB.element(who)), 0.5)); }
    const mesh = new THREE.Mesh(all.geometry(), m); mesh.castShadow = mesh.receiveShadow = true; mesh.name = 'megaliths';
    mesh.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(site.x, site.y + 2, site.z), 13);        // (its corners are kept round nought: only the matrices know where they are)
    mesh.userData.footprint = false;
    return { mesh, stones: out, tick() { for (let i = 0; i < mats.length; i++) if (stir[i]) { were[i].copy(mats[i]); stir[i]--; } }, setPose(i, mt) { if (!stir[i]) were[i].copy(suns[i].lengthSq() ? mats[i] : mt); stir[i] = 2; mats[i].copy(mt); if (!suns[i].lengthSq()) suns[i].copy(atmosphere.uSunDir.value).transformDirection(_inv.copy(mt).invert()); }, setGlow(i, v) { glow[i] = v; } };
}
