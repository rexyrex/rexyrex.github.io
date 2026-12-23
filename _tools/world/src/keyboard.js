// The stone keyboard: twenty-seven blocks hewn one by one and set into the ground, each with its letter cut
// into its top. The cut is a real one, a V as deep as half its stroke is wide: the eye looks down into it, the sun
// throws one wall's shadow on the other, and years of dirt lie at the bottom. A key that is struck lights up from there.
import * as THREE from 'three/webgpu';
import {
    Fn, attribute, uniformArray, texture, vec2, vec3, vec4, float, mix, max, min, abs, normalize, dot, exp, length, saturate, normalGeometry, positionWorld, cameraPosition, varying, int, instanceIndex, positionGeometry, step,
} from 'three/tsl';
import { smoothstep } from './tsl.js';
import { mulberry32, lerp } from './noise.js';
import { SITES } from './island.js';
import { block, bundle } from './stone.js';
import { thins } from './far.js';
import { createBanks, boxEdge } from './soil.js';
import { LICHEN, ROCK, MOSS, EARTH, pattern, over, bent, toView } from './kit.js';

const LETTERS = 'QWERTYUIOPASDFGHJKLZXCVBNM ', COLS = 8, ROWS = 4;
const SPAN = 1.3, TALL = 1.22;           // metres of key top that one letter's square covers; letters are cut taller than they are wide, being read from a low angle
const GONE = 415;           // metres from the lens at which the keys have thinned away
const DEEP = 0.085;         // the deepest a cut goes

// How far every point of the sheet is from the nearest edge of a letter, in metres, positive inside it (an exact
// distance transform; a pixel the edge runs through is counted by how much of it is covered)
function letterField(cell) {
    const W = COLS * cell, H = ROWS * cell, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const c = cv.getContext('2d', { willReadFrequently: true }); c.fillStyle = '#000'; c.fillRect(0, 0, W, H); c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = `700 ${Math.round(cell * 0.86)}px "IBM Plex Mono", ui-monospace, Menlo, monospace`; c.strokeStyle = '#fff'; c.lineWidth = cell * 0.018; c.lineJoin = 'round';
    // (a chisel needs room: every stroke is a little wider than in print, the thin ones most)
    for (let i = 0; i < 26; i++) { const x = (i % COLS + 0.5) * cell, y = (Math.floor(i / COLS) + 0.53) * cell; c.fillText(LETTERS[i], x, y); c.strokeText(LETTERS[i], x, y); }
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
    const keys = [], plots = [], fine = quality.post > 0, H = 1.15, UP = 0.62;            // a block's whole height, and how much of it stands out of the ground
    const stands = [], stones = bundle({ kp: 3, ka: 4, wear: 2, off: 1 }), banks = createBanks({ terrain, surf, noiseTex });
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
        // (how far each point is above the ground at its own place: the dark, the damp and the soil follow the ground and not the block)
        const off = new Float32Array(b.p.length / 3), v = new THREE.Vector3(); for (let q = 0; q < off.length; q++) { v.fromArray(b.p, q * 3).applyMatrix4(mt); off[q] = v.y - ground(v.x, v.z); }
        stones.add(b, mt, { kp, ka: [gi % COLS, Math.floor(gi / COLS), i, rnd()], wear: b.wear, off });
        keys.push({ ch: k.ch, at: -1e6, x, y: low, z, top: y + H });
        plots.push({ x, z, w, d, low, top: y + H }); clear.push([x, z, 1.6]);
        // soil has drifted up against some of them and been washed from others
        banks.ring(x, z, boxEdge(w, d, -yaw), { n: long ? 64 : 26, rnd, wide: lerp(0.16, 0.62, rnd()), high: lerp(0.03, 0.2, rnd() ** 1.5) });
        // (where nothing can grow up through it: its own outline and no more, so that grass comes up between the stones)
        const step = 0.62; for (let q = -(w - 1.05) / 2; q <= (w - 1.05) / 2 + 0.01; q += long ? (w - 1.05) / 14 : step * 0.92) for (const e of [-0.3, 0.3]) stands.push([x + q * cy - e * sy, z + q * sy + e * cy, 0.42]);
    });
    clear.push([s.x, s.z, 12]);

    const group = new THREE.Group(); group.name = 'keyboard';
    const glow = new Array(27).fill(0), uGlow = uniformArray(glow, 'float');
    const off = attribute('off', 'float'), kp = attribute('kp', 'vec3'), ka = attribute('ka', 'vec4'), wear = attribute('wear', 'vec2'), n0 = normalize(normalGeometry), P = positionWorld;
    const lit = varying(uGlow.element(int(ka.z.add(0.5))));
    const field = letterField(quality.post > 1 ? 192 : 128), seed = ka.w;
    const isKey = smoothstep(26.5, 25.5, ka.z);

    // ---- the cut. How deep it is at a point of the key's top; its edges have crumbled a little
    const crumble = texture(noiseTex, kp.xz.mul(0.9).add(seed.mul(7.0))).g.sub(0.5).mul(0.032);
    const inside = (q) => { const c = q.div(vec2(SPAN, SPAN * TALL)).add(0.5); return texture(field, ka.xy.add(c.clamp(0.02, 0.98)).div(vec2(COLS, ROWS))).level(0).r; };
    const depthAt = (q) => inside(q).add(crumble).add(0.012).clamp(0, DEEP);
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
    const shade = dot(n0, atmosphere.uSunDir).mul(-0.5).add(0.5), damp = seed.mul(11.7).fract();
    // Moss: in cushions, on the sides the sun does not reach and in the hollows, on one stone much and on the next none.
    // Nothing of it goes by height alone, or every stone would wear the same tide mark
    const cushion = texture(noiseTex, at.xz.mul(0.71).add(at.yy.mul(vec2(0.53, 0.29)))).r;
    const mossS = surf.around(MOSS, at, n0, 2.2), tuft = texture(noiseTex, at.xz.mul(2.1)).g;
    const mossy = smoothstep(0.46, 0.76, cushion.mul(0.62).add(mossS.h.sub(0.5).mul(0.34)).add(shade.mul(0.42)).add(wear.y.mul(0.25)).add(damp.sub(0.5).mul(0.3)).add(smoothstep(0.5, 0.0, off).mul(0.1)).sub(wear.x.mul(0.2)).sub(top.mul(0.16)));
    look = over(look, { ...mossS, rgb: mossS.rgb.mul(mix(vec3(0.42, 0.42, 0.6), vec3(0.86, 0.92, 1.1), mid.g)) }, mossy);
    // the foot: splashed with earth by the rain, higher on one side than on the other, and dark where it goes into the ground
    const earth = surf.around(EARTH, at, n0, 0.8), splash = mid.g.mul(0.34).add(big.g.mul(0.3)).sub(0.2).add(damp.mul(0.1));
    look = over(look, { ...earth, rgb: earth.rgb.mul(0.36) }, smoothstep(0.1, -0.06, off.sub(splash)).mul(0.85));
    look = { ...look, rgb: look.rgb.mul(smoothstep(-0.02, 0.2, off.add(mid.r.sub(0.5).mul(0.1))).mul(0.68).add(0.32)) };
    // in the cut: raw stone, darker toward the bottom where dirt has settled and little of the sky is seen
    const raw = pattern(rockA.rgb, ROCK).mul(vec3(0.2, 0.17, 0.135)).mul(tone);
    // (seen as low as this, the stroke that runs across shows only the top of its far wall, and that one the sun may be on: so all of
    // a cut is stained, from the mouth down, as old lettering is, and reads as a dark stroke whichever way it runs)
    const skyIn = mix(0.8, 0.3, smoothstep(0.0, DEEP * 0.6, dep));
    // (wind has blown dust into it, and here and there moss has found the damp at the bottom)
    const settled = smoothstep(0.02, 0.06, dep), grown = settled.mul(smoothstep(0.5, 0.62, cushion.mul(0.55).add(tuft.mul(0.35)).add(damp.mul(0.16))));
    const floorRgb = mix(mix(raw.mul(0.22), earth.rgb.mul(mix(0.12, 0.3, tuft)), 0.6), mossS.rgb.mul(vec3(0.5, 0.52, 0.7)), grown);
    // and round its mouth a lip, where the chisel broke the skin of the stone: pale, clean, and catching the light
    const lip = smoothstep(-0.05, -0.012, inside(kp.xz).add(crumble)).mul(inCut.oneMinus()).mul(top);
    m.colorNode = mix(look.rgb.mul(lip.mul(0.55).add(1)), mix(raw.mul(mix(vec3(0.62, 0.58, 0.52), vec3(0.3, 0.27, 0.23), smoothstep(0.004, 0.04, dep))), floorRgb, settled), inCut).mul(skyIn);
    m.roughnessNode = float(0.9);
    const nCut = normalize(n0.add(T.mul(lean.x).add(B.mul(lean.y)).mul(1.0)));
    m.normalNode = toView(bent(nCut, look.bend, mix(0.9, 0.35, inCut)));
    m.receivedShadowNode = Fn(([sh]) => sh.mul(cut.w));
    // the light: it lies along the bottom of the cut, washes up its walls, and a little of it over the lip
    // It is a light and not a paint: all but white in the narrow line it comes from, deep green a finger's breadth up
    // the wall, and what reaches the top of the stone falls off with the distance and takes on the stone's own grain
    const G = vec3(0.16, 0.86, 0.1), out = max(inside(kp.xz).negate(), 0), rawTone = pattern(rockA.rgb, ROCK).mul(0.3).add(0.06);
    const line = smoothstep(0.03, 0.066, dep), breath = lit.mul(lit.mul(0.35).add(0.65));
    m.emissiveNode = mix(vec3(0.2, 0.95, 0.12), vec3(0.75, 1.0, 0.55), line.mul(line)).mul(line.pow(3).mul(15.0)).add(G.mul(rawTone).mul(smoothstep(0.0, 0.05, dep).mul(13.0).add(6.0)).mul(inCut)).add(G.mul(look.rgb).mul(exp(out.mul(-17.0)).mul(5.0).add(exp(out.mul(-4.5)).mul(0.7))).mul(top).mul(inCut.oneMinus())).mul(breath);
    // (the board is the size of a house: it is still a board from over the woods, and does not go before the clearing is small)
    thins(m, GONE * 0.88, GONE);
    const mesh = new THREE.Mesh(stones.geometry(), m); mesh.castShadow = mesh.receiveShadow = true; mesh.name = 'keys'; mesh.userData.footprint = false; group.add(mesh);

    const feet = banks.mesh(); group.add(feet);

    // From the air the stones are past the end of the shadow maps, and without shadows they would be a print on the meadow. So
    // each has the shape of its shadow lying by it, which comes as the real one goes
    const SWAP = Math.min(220, quality.shadowFar * 0.72), shades = (() => {
        const S = atmosphere.uSunDir.value, run = Math.hypot(S.x, S.z) / S.y, dx = -S.x / Math.hypot(S.x, S.z), dz = -S.z / Math.hypot(S.x, S.z), p = [], ix = [];
        for (const f of plots) {
            // (the outline of the block's foot and of its top thrown down-sun, round both)
            const pts = []; for (const l of [0, (f.top - f.low) * run]) for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const u = a * f.w / 2, v = b * f.d / 2; pts.push([f.x + u * cy - v * sy + dx * l, f.z + u * sy + v * cy + dz * l]); }
            pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
            const half = (q) => { const h = []; for (const c of q) { while (h.length > 1 && (h.at(-1)[0] - h.at(-2)[0]) * (c[1] - h.at(-2)[1]) - (h.at(-1)[1] - h.at(-2)[1]) * (c[0] - h.at(-2)[0]) <= 0) h.pop(); h.push(c); } h.pop(); return h; };
            const hull = [...half(pts), ...half(pts.reverse())], o = p.length / 3; for (const [x, z] of hull) p.push(x, ground(x, z) + 0.12, z); for (let i = 2; i < hull.length; i++) ix.push(o, o + i, o + i - 1);
        }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3)); g.setIndex(ix);
        const sm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }), dist = length(cameraPosition.sub(P));
        sm.blending = THREE.CustomBlending; sm.blendSrc = THREE.ZeroFactor; sm.blendDst = THREE.SrcColorFactor; sm.blendSrcAlpha = THREE.ZeroFactor; sm.blendDstAlpha = THREE.OneFactor; sm.fog = false;
        sm.colorNode = mix(vec3(1), vec3(0.24, 0.27, 0.34), varying(smoothstep(quality.shadowFar * 0.72, quality.shadowFar * 0.94, dist).mul(smoothstep(GONE * 0.88, GONE, dist).oneMinus()))); sm.opacityNode = float(1);
        const mesh = new THREE.Mesh(g, sm); mesh.name = 'shades'; mesh.userData.footprint = false; group.add(mesh); return mesh;
    })();

    // What a lit letter throws on the grass round its stone and on the stones next to it. It is laid over them as a level
    // pool at the height of the key's top, and brightens whatever is seen through it by so much of its own colour, so that
    // each blade of grass and each stone takes the light as it takes the day's
    let spill = null; const POOL = 4, pool = Array.from({ length: POOL }, () => new THREE.Vector4()), uPool = uniformArray(pool, 'vec4');
    if (fine) {
        const g = new THREE.InstancedBufferGeometry(), sq = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2); g.index = sq.index; g.setAttribute('position', sq.attributes.position); g.instanceCount = POOL; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(s.x, ground(s.x, s.z), s.z), 14);
        const pm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }), lamp = uPool.element(int(instanceIndex)), r = length(varying(positionGeometry.xz)), far = varying(lamp.w);
        pm.blending = THREE.CustomBlending; pm.blendSrc = THREE.DstColorFactor; pm.blendDst = THREE.OneFactor; pm.blendSrcAlpha = THREE.ZeroFactor; pm.blendDstAlpha = THREE.OneFactor; pm.fog = false;
        pm.positionNode = lamp.xyz.add(vec3(positionGeometry.x, 0, positionGeometry.z).mul(2.7).mul(step(0.02, lamp.w)));
        // (its own stone has its share already: see above)
        const fall = r.mul(r).mul(6).add(1).reciprocal().mul(smoothstep(1.0, 0.4, r)).mul(smoothstep(0.2, 0.36, r).mul(0.9).add(0.1));
        pm.colorNode = vec3(0.1, 1.0, 0.13).mul(fall).mul(far.mul(far.mul(0.35).add(0.65))).mul(2.6); pm.opacityNode = float(1);
        spill = new THREE.Mesh(g, pm); spill.renderOrder = 1; spill.name = 'spill'; spill.userData.footprint = false; group.add(spill);
    }

    // types a line by itself; real key presses light their stone too. Which stone glows when is worked out from
    // the island's clock alone, so a still taken at a given moment finds the same letters lit
    const LINE = 'REXYREX TYPES IN KOREAN AND ENGLISH ', order = Array.from(LINE, (ch) => keys.findIndex((k) => k.ch === ch)), BEAT = 0.27;
    const beat = (j) => j * BEAT + 0.09 * Math.sin(j * 12.9898) - 0.02 * Math.cos(j * 78.233);
    const top0 = ground(s.x, s.z);
    let now = 0;
    const update = (t, dt, camera) => {
        // (the keys have thinned away by then: past that nothing of them is worth drawing; the light on the grass and the soil at their feet are too fine to see long before)
        const away = camera ? Math.hypot(camera.position.x - s.x, camera.position.y - top0, camera.position.z - s.z) : 0;
        group.visible = away < GONE + 13; mesh.castShadow = away < quality.shadowFar + 30; feet.visible = away < SWAP; shades.visible = away > SWAP - 14; if (spill) spill.visible = away < 110;
        now = t; for (let i = 0; i < 27; i++) { const k = (t - keys[i].at) * 2.66; glow[i] = k < 0 ? 0 : 1.4 * Math.exp(-k); }
        for (let j = Math.floor(t / BEAT) + 1, n = 0; n < 12; j--, n++) { const d = t - beat(j); if (d < 0) continue; const i = order[((j % order.length) + order.length) % order.length]; if (i >= 0) glow[i] = Math.max(glow[i], Math.min(1, d / 0.03) * Math.exp(-d * 2.66)); }
        // (the four brightest have a pool each)
        for (let n = 0, under = 1e9; n < POOL; n++) { let b = -1; for (let i = 0; i < 26; i++) if (glow[i] < under && (b < 0 || glow[i] > glow[b])) b = i; if (b < 0) { pool[n].w = 0; continue; } under = glow[b]; pool[n].set(keys[b].x, keys[b].top + 0.04, keys[b].z, glow[b]); }
    };
    return { group, keys, stands, update, press(ch) { const k = keys.find((v) => v.ch === String(ch).toUpperCase()); if (k) k.at = now; return !!k; } };
}
