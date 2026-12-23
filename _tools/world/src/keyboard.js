// The stone keyboard: twenty-seven blocks hewn one by one and set into the ground, each with its letter cut
// into its top. The cut is a real one, a V as deep as half its stroke is wide: the eye looks down into it and the
// sun throws one wall's shadow on the other. A key that is struck lights up from the bottom of that cut.
import * as THREE from 'three/webgpu';
import {
    Fn, attribute, uniformArray, texture, vec2, vec3, vec4, float, mix, max, min, abs, normalize, dot, exp, length, saturate, normalGeometry, positionGeometry, positionWorld, cameraPosition, varying, int,
} from 'three/tsl';
import { smoothstep, grain } from './tsl.js';
import { mulberry32, lerp } from './noise.js';
import { SITES } from './island.js';
import { block, bundle } from './stone.js';
import { LICHEN, ROCK, MOSS, EARTH, pattern, over, bent, toView } from './kit.js';

const LETTERS = 'QWERTYUIOPASDFGHJKLZXCVBNM ', COLS = 8, ROWS = 4;
const SPAN = 1.3, TALL = 1.22;           // metres of key top that one letter's square covers; letters are cut taller than they are wide, being read from a low angle
const DEEP = 0.075;         // the deepest a cut goes

// How far every point of the sheet is from the nearest edge of a letter, in metres, positive inside it (an exact
// distance transform; a pixel the edge runs through is counted by how much of it is covered)
function letterField(cell) {
    const W = COLS * cell, H = ROWS * cell, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const c = cv.getContext('2d', { willReadFrequently: true }); c.fillStyle = '#000'; c.fillRect(0, 0, W, H); c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = `700 ${Math.round(cell * 0.86)}px "IBM Plex Mono", ui-monospace, Menlo, monospace`;
    for (let i = 0; i < 26; i++) c.fillText(LETTERS[i], (i % COLS + 0.5) * cell, (Math.floor(i / COLS) + 0.53) * cell);
    const px = c.getImageData(0, 0, W, H).data, n = W * H, INF = 1e8, out = new Float32Array(n), inn = new Float32Array(n);
    for (let i = 0; i < n; i++) { const a = px[i * 4] / 255; if (a >= 1) { out[i] = 0; inn[i] = INF; } else if (a <= 0) { out[i] = INF; inn[i] = 0; } else { const d = 0.5 - a; out[i] = d > 0 ? d * d : 0; inn[i] = d < 0 ? d * d : 0; } }
    const L = Math.max(W, H), f = new Float64Array(L), z = new Float64Array(L + 1), v = new Int32Array(L);
    const pass = (g, o, s, len) => {
        let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF; f[0] = g[o];
        for (let q = 1; q < len; q++) { f[q] = g[o + q * s]; let r; do { const e = v[k]; r = (f[q] - f[e] + q * q - e * e) / (q - e) / 2; } while (r <= z[k] && --k > -1); k++; v[k] = q; z[k] = r; z[k + 1] = INF; }
        for (let q = 0, m = 0; q < len; q++) { while (z[m + 1] < q) m++; const e = v[m], r = q - e; g[o + q * s] = f[e] + r * r; }
    };
    for (const g of [out, inn]) { for (let x = 0; x < W; x++) pass(g, x, W, H); for (let y = 0; y < H; y++) pass(g, y * W, 1, W); }
    const half = new Uint16Array(n), k = SPAN / cell; for (let i = 0; i < n; i++) half[i] = THREE.DataUtils.toHalfFloat(Math.max(-0.4, (Math.sqrt(inn[i]) - Math.sqrt(out[i])) * k));
    const t = new THREE.DataTexture(half, W, H, THREE.RedFormat, THREE.HalfFloatType); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
    return t;
}

export function createKeyboard({ island, terrain, atmosphere, quality, surf, noiseTex, clear }) {
    const s = SITES.typing, rnd = mulberry32(8086), rows = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];
    const pitch = 2.05, pitchZ = 2.75, yaw = 0.67;          // the board's near edge faces the camera to the south-west
    const cy = Math.cos(yaw), sy = Math.sin(yaw), T = vec3(cy, 0, sy), B = vec3(-sy, 0, cy), ground = (x, z) => island.heightAt(x, z);
    const list = [];
    rows.forEach((row, r) => { for (let i = 0; i < row.length; i++) list.push({ ch: row[i], lx: (i - (row.length - 1) / 2 + r * 0.22) * pitch, lz: (r - 1) * pitchZ, w: 1.62 }); });
    list.push({ ch: ' ', lx: 0, lz: 2 * pitchZ, w: 8.3 });
    const keys = [], fine = quality.post > 0, H = 1.15, UP = 0.62;            // a block's whole height, and how much of it stands out of the ground
    const stones = bundle({ kp: 3, ka: 4, wear: 2 }), soil = bundle({ sk: 2 });
    const mt = new THREE.Matrix4(), ro = new THREE.Matrix4(), eu = new THREE.Euler();
    list.forEach((k, i) => {
        const x = s.x + k.lx * cy - k.lz * sy, z = s.z + k.lx * sy + k.lz * cy, long = k.w > 3;
        const low = Math.min(...[[0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]].map(([a, b]) => ground(x + a, z + b)));
        const w = k.w * lerp(0.95, 1.05, rnd()), d = 1.62 * lerp(0.95, 1.06, rnd()), top = UP * lerp(0.82, 1.16, rnd());
        const b = block({
            w, d, h: H, seg: fine ? (long ? [34, 8, 12] : [13, 8, 13]) : (long ? [16, 4, 5] : [6, 4, 6]), seed: 100 + i * 7, round: 0.045, chips: long ? 26 : 14, bite: 0.125, rough: 0.026, grain: 0.42,
            // (the foot spreads a little, as quarried blocks do, and no side is quite plumb)
            shape(p, o) { const v = 1 - p[1] / H; p[0] *= 1 + 0.07 * v + 0.02 * Math.sin(o + p[2] * 2); p[2] *= 1 + 0.06 * v; p[0] += 0.03 * Math.sin(o * 3 + p[1] * 2.6); },
            flat: (px, py, pz) => (py > H * 0.86 ? 0.75 * Math.min(1, Math.max(0, (Math.min(w / 2 - Math.abs(px), d / 2 - Math.abs(pz)) - 0.12) * 8)) : 0),
        });
        const tilt = long ? 0.35 : 1, y = low + top - H;
        ro.makeRotationFromEuler(eu.set((rnd() - 0.5) * 0.13 * tilt, -yaw + (rnd() - 0.5) * 0.08 * tilt, (rnd() - 0.5) * 0.12 * tilt)); mt.makeTranslation(x, y, z).multiply(ro);
        const gi = LETTERS.indexOf(k.ch), kp = b.p.slice(); for (let q = 1; q < kp.length; q += 3) kp[q] -= H;
        stones.add(b, mt, { kp, ka: [gi % COLS, Math.floor(gi / COLS), i, rnd()], wear: b.wear });
        keys.push({ ch: k.ch, at: -1e6, x, y: low, z });
        clear.push([x, z, 1.6]);
        // earth has washed up against it: a low bank all round, higher on one side
        {
            const n = long ? 64 : 28, P = [], N = [], K = [], I = [], hi = rnd() * 6.28;
            for (let j = 0; j < n; j++) {
                const a = (j / n) * Math.PI * 2, c = Math.cos(a), e = Math.sin(a), sq = Math.pow(Math.abs(c), 6) + Math.pow(Math.abs(e), 6), r = Math.pow(sq, -1 / 6), hx = c * r * w / 2, hz = e * r * d / 2;
                const out = lerp(0.22, 0.52, rnd()), up = lerp(0.05, 0.16, rnd()) + 0.07 * Math.max(0, Math.cos(a - hi)), l = Math.hypot(hx, hz);
                for (const [o, h, m] of [[-0.12, up * 1.25, 1], [0.1, up * 0.8, 0.8], [out * 0.55, up * 0.3, 0.45], [out, -0.01, 0]]) { const qx = hx + hx / l * o, qz = hz + hz / l * o; P.push(x + qx * cy - qz * sy, h, z + qx * sy + qz * cy); N.push(0, 1, 0); K.push(m, up); }
            }
            for (let j = 0; j < n; j++) for (let q = 0; q < 3; q++) { const a = j * 4 + q, b2 = ((j + 1) % n) * 4 + q; I.push(a, a + 1, b2, b2, a + 1, b2 + 1); }
            soil.add({ p: P, n: N, idx: I }, null, { sk: K });
        }
    });
    clear.push([s.x, s.z, 12]);

    const group = new THREE.Group(); group.name = 'keyboard';
    const glow = new Array(27).fill(0), uGlow = uniformArray(glow, 'float');
    const kp = attribute('kp', 'vec3'), ka = attribute('ka', 'vec4'), wear = attribute('wear', 'vec2'), n0 = normalize(normalGeometry), P = positionWorld;
    const lit = varying(uGlow.element(int(ka.z.add(0.5))));
    const field = letterField(quality.post > 1 ? 192 : 128), seed = ka.w;
    const isKey = smoothstep(26.5, 25.5, ka.z);

    // ---- the cut. How deep it is at a point of the key's top; its edges have crumbled a little
    const crumble = texture(noiseTex, kp.xz.mul(0.9).add(seed.mul(7.0))).g.sub(0.5).mul(0.05);
    const inside = (q) => { const c = q.div(vec2(SPAN, SPAN * TALL)).add(0.5); return texture(field, ka.xy.add(c.clamp(0.02, 0.98)).div(vec2(COLS, ROWS))).level(0).r; };
    const depthAt = (q) => inside(q).add(crumble).clamp(0, DEEP);
    const top = smoothstep(0.55, 0.9, n0.y).mul(isKey);
    const cut = Fn(() => {
        const v = normalize(P.sub(cameraPosition)), sl = vec2(dot(v, T), dot(v, B)).div(max(v.y.negate(), 0.12)).toVar(), k = float(0.92).div(length(sl).add(1)).toVar();
        const t = float(0).toVar();
        for (let i = 0; i < (fine ? 8 : 4); i++) t.addAssign(depthAt(kp.xz.add(sl.mul(t))).sub(t).mul(k));
        t.mulAssign(top);
        const q = kp.xz.add(sl.mul(t)).toVar();
        // from there toward the sun: is the other wall in the way?
        const S = atmosphere.uSunDir, sd = vec2(dot(S, T), dot(S, B)).div(max(S.y, 0.1)), open = float(1).toVar();
        if (fine) for (const f of [0.18, 0.4, 0.65, 0.9]) { const up = t.mul(f), over2 = depthAt(q.add(sd.mul(up))).sub(t.sub(up)); open.assign(min(open, saturate(over2.div(0.012).add(1.0)))); }
        return vec4(q, t, open);
    })().toVar();
    const q = cut.xy, dep = cut.z, e = 0.012;
    const lean = vec2(depthAt(q.add(vec2(e, 0))).sub(depthAt(q.sub(vec2(e, 0)))), depthAt(q.add(vec2(0, e))).sub(depthAt(q.sub(vec2(0, e))))).div(2 * e).mul(top);
    const inCut = smoothstep(0.0, 0.014, dep);

    // ---- the stone: a grey one, browner where it was freshly struck, lichen in patches, moss where water stays
    const at = P.add(vec3(seed.mul(13.1), seed.mul(5.7), seed.mul(9.3)));
    const big = texture(noiseTex, at.xz.mul(0.13).add(at.y.mul(0.21))), mid = texture(noiseTex, at.zx.mul(0.41).add(at.y.mul(0.37)));
    const m = new THREE.MeshStandardNodeMaterial();
    const rockA = surf.around(ROCK, at, n0, 0.62), rockB = surf.around(LICHEN, at, n0, 0.55);
    const tone = mix(0.72, 1.12, seed.mul(7.31).fract());
    const grey = { rgb: pattern(rockA.rgb, ROCK).mul(mix(vec3(0.15, 0.135, 0.115), vec3(0.19, 0.15, 0.115), seed.mul(3.7).fract())).mul(tone), h: rockA.h, bend: rockA.bend };
    let look = over(grey, { rgb: rockB.rgb.mul(1.05), h: rockB.h, bend: rockB.bend }, smoothstep(0.42, 0.66, big.r.add(mid.g.sub(0.5).mul(0.5)).sub(wear.x.mul(0.25))));
    // an edge that is struck or trodden is paler and bare
    look = { ...look, rgb: look.rgb.mul(wear.x.mul(0.55).mul(mid.g.add(0.4)).add(1.0)).mul(wear.y.mul(-0.5).add(1.0)) };
    const h0 = kp.y.add(H - UP);                                       // height above the ground, about
    const shade = dot(n0, atmosphere.uSunDir).mul(-0.5).add(0.5);
    const mossy = smoothstep(0.5, 0.72, mid.r.mul(0.55).add(shade.mul(0.36)).add(wear.y.mul(0.3)).add(smoothstep(0.42, 0.0, h0).mul(0.34)).sub(wear.x.mul(0.2)).sub(top.mul(0.05)));
    const mossS = surf.around(MOSS, at, n0, 2.2);
    look = over(look, { ...mossS, rgb: mossS.rgb.mul(mix(vec3(0.5, 0.42, 0.6), vec3(0.95, 0.9, 1.0), mid.g)) }, mossy);
    const earth = surf.around(EARTH, at, n0, 0.8);
    look = over(look, { ...earth, rgb: earth.rgb.mul(0.42) }, smoothstep(0.2, 0.02, h0.add(mid.g.sub(0.5).mul(0.16))));
    // in the cut: raw stone, darker toward the bottom where dirt has settled and little of the sky is seen
    const raw = pattern(rockA.rgb, ROCK).mul(vec3(0.2, 0.17, 0.135)).mul(tone);
    const skyIn = mix(1.0, 0.34, smoothstep(0.0, DEEP * 0.9, dep));
    m.colorNode = mix(look.rgb, raw.mul(mix(0.62, 0.2, smoothstep(0.012, 0.055, dep))), inCut.mul(0.92)).mul(skyIn);
    m.roughnessNode = float(0.9);
    const nCut = normalize(n0.add(T.mul(lean.x).add(B.mul(lean.y)).mul(1.0)));
    m.normalNode = toView(bent(nCut, look.bend, mix(0.9, 0.35, inCut)));
    m.receivedShadowNode = Fn(([sh]) => sh.mul(cut.w));
    // the light: it lies along the bottom of the cut, washes up its walls, and a little of it over the lip
    const G = vec3(0.31, 0.77, 0.16), out = inside(kp.xz).negate();
    const bed = smoothstep(0.022, 0.055, dep), wash = pattern(rockA.rgb, ROCK).mul(0.25);
    m.emissiveNode = G.mul(lit).mul(bed.mul(bed).mul(7.5).add(inCut.mul(wash).mul(5.0)).add(exp(max(out, 0).mul(-11.0)).mul(top).mul(inCut.oneMinus()).mul(look.rgb).mul(2.4)));
    const mesh = new THREE.Mesh(stones.geometry(), m); mesh.castShadow = mesh.receiveShadow = true; mesh.name = 'keys'; group.add(mesh);

    // ---- the earth banked against them. It lies on the ground as it is drawn, and thins out into it
    {
        const sk = attribute('sk', 'vec2'), g = new THREE.MeshStandardNodeMaterial(), at2 = P.xz;
        g.positionNode = vec3(positionGeometry.x, positionGeometry.y.add(terrain.groundHeight(positionGeometry.xz)), positionGeometry.z);
        const e2 = surf.above(EARTH, at2, 0.8), ms = surf.above(MOSS, at2, 2.2), nn = texture(noiseTex, at2.mul(0.43)), look2 = over({ ...e2, rgb: e2.rgb.mul(0.45) }, { ...ms, rgb: ms.rgb.mul(0.8) }, smoothstep(0.46, 0.66, nn.r));
        g.colorNode = look2.rgb; g.roughnessNode = float(0.95); g.normalNode = toView(bent(vec3(0, 1, 0), look2.bend, 0.9));
        g.maskNode = smoothstep(0.02, 0.5, sk.x.add(look2.h.sub(0.55).mul(0.5))).greaterThan(grain());
        const banks = new THREE.Mesh(soil.geometry(), g); banks.receiveShadow = true; banks.name = 'banks'; banks.userData.footprint = false; group.add(banks);
    }

    // types a line by itself; real key presses light their stone too. Which stone glows when is worked out from
    // the island's clock alone, so a still taken at a given moment finds the same letters lit
    const LINE = 'REXYREX TYPES IN KOREAN AND ENGLISH ', order = Array.from(LINE, (ch) => keys.findIndex((k) => k.ch === ch)), BEAT = 0.27;
    const beat = (j) => j * BEAT + 0.09 * Math.sin(j * 12.9898) - 0.02 * Math.cos(j * 78.233);
    let now = 0;
    const update = (t) => {
        now = t; for (let i = 0; i < 27; i++) { const k = (t - keys[i].at) * 2.66; glow[i] = k < 0 ? 0 : 1.4 * Math.exp(-k); }
        for (let j = Math.floor(t / BEAT) + 1, n = 0; n < 12; j--, n++) { const d = t - beat(j); if (d < 0) continue; const i = order[((j % order.length) + order.length) % order.length]; if (i >= 0) glow[i] = Math.max(glow[i], Math.min(1, d / 0.03) * Math.exp(-d * 2.66)); }
    };
    return { group, keys, update, press(ch) { const k = keys.find((v) => v.ch === String(ch).toUpperCase()); if (k) k.at = now; return !!k; } };
}
