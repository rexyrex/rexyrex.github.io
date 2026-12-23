// Boulders, stones and pebbles: ten scanned shapes, each with three levels of detail and one unwrapping,
// made by assets/ground_rocks.py. What stone a rock is made of is not in its picture (that only says what is
// lighter or darker than the rest of it): it takes the colour of the place it lies in, and moss, dust or a
// wet foot with it.
//
// Rocks do not lie about singly. They come down off a cliff and stop at its foot, the largest furthest out;
// a flood leaves them in bars along a river; a big one has the pieces that broke off it lying round it. And
// for each large one there are many small. `scatter` below follows that.
//
// All of one level of detail is one draw: a vertex knows only its number, and looks up where it is in a
// texture that holds every shape. Which rocks are near enough for which level is worked out again whenever
// the camera has moved a step.
import * as THREE from 'three/webgpu';
import {
    Fn, attribute, positionLocal, normalLocal, varying, uniform, texture, textureLoad, vec2, vec3, vec4, mat4, ivec2, int, float, floor, mix, max, min,
    normalize, length, dot, cross, step, abs, fract, sin, cos, sqrt, select, positionWorld, cameraViewMatrix, dFdx, dFdy, uniformArray,
} from 'three/tsl';
import { smoothstep, grain } from './tsl.js';
import { VOLCANO, STACKS } from './island.js';
import { SEDIMENT, bedAt } from './beds.js';
import { mulberry32, clamp as cl, lerp, fbm2, perlin2, smoothstep as sstep } from './noise.js';
import { LAYER, fetchImage, arrayTexture, matte } from './ground.js';
import { getFile } from './fetch.js';

const VERSION = 1, WIDTH = 1024;
// keep in step with SHAPES in assets/ground_rocks.py
const SHAPE = { block: 0, slab: 1, wedge: 2, tooth: 3, hump: 4, split: 5, knob: 6, flag: 7, cobble: 8, stone: 9 };
const FRESH = [SHAPE.block, SHAPE.slab, SHAPE.wedge, SHAPE.tooth, SHAPE.split, SHAPE.stone, SHAPE.flag];      // broken not long ago
const WORN = [SHAPE.hump, SHAPE.knob, SHAPE.cobble, SHAPE.hump, SHAPE.flag, SHAPE.cobble];                    // rolled by water, or old

// A scan of a block is a block, with corners, and a boulder that has lain about for ten thousand years has none. So every
// rock loses its shoulders, the squarest shapes most, and has a side or two broken off, each its own: no two of a shape are
// alike, and none is a box. (Written twice, for the shader that draws it and for the sums that say how it lies.)
const ROUND = { block: 0.95, slab: 0.6, wedge: 0.5, tooth: 0.35, hump: 0.2, split: 0.8, knob: 0.15, flag: 0.85, cobble: 0.1, stone: 0.3 };
const BREAKS = [[7.13, 31.7, 0.62], [13.9, 57.1, 0.7]];           // two throws of the dice that say which way it broke, and how deep it goes
const wear = (v, e, k, luck) => {
    const r = Math.hypot(v.x / e[0], v.y / e[1], v.z / e[2]); v.multiplyScalar(1 / (1 + k * Math.max(0, r - 0.9)));
    for (const [a, b, deep] of BREAKS) {
        const t = (luck * a % 1) * 6.2832, y = (luck * b % 1) * 0.9 + 0.05, f = Math.sqrt(1 - y * y), nx = Math.cos(t) * f, nz = Math.sin(t) * f;
        const off = Math.max(0, v.x * nx + v.y * y + v.z * nz - deep * Math.hypot(e[0] * nx, e[1] * y, e[2] * nz)); v.x -= nx * off; v.y -= y * off; v.z -= nz * off;
    }
    return v;
};
const wearN = (p, e, k, luck) => {
    const q = p.div(float(1).add(k.mul(max(length(p.div(e)).sub(0.9), 0)))).toVar(), cut = vec4(0, 1, 0, 0).toVar();
    for (const [a, b, deep] of BREAKS) {
        const t = fract(luck.mul(a)).mul(6.2832).toConst(), y = fract(luck.mul(b)).mul(0.9).add(0.05).toConst(), f = sqrt(float(1).sub(y.mul(y))).toConst(), n = vec3(cos(t).mul(f), y, sin(t).mul(f)).toConst();
        const off = max(dot(q, n).sub(length(e.mul(n)).mul(deep)), 0).toConst(); q.subAssign(n.mul(off)); cut.assign(mix(cut, vec4(n, 1), step(1e-4, off)));
    }
    return { q, cut };
};

// The large ones that are set into the cliffs: keep in step with CRAGS in assets/ground_rocks.py. (They stand as they were scanned:
// nothing is worn off them or broken.)
const CRAG = { crag: 0, bluff: 1, prow: 2, buttress: 3 };

// on the crater's near edge: [metres along it, metres back from where the ground is lost from sight, size]
const RIM = [[-6.6, 0.1, 1.1], [-4.9, 0.1, 1.3], [-3.7, 0.6, 0.45], [-2.9, 0, 0.95], [-2.0, 0.5, 0.4], [-0.9, -0.1, 1.15], [-0.1, 0.3, 0.5], [1.6, 0.1, 0.55], [2.3, 0, 1.25], [3.2, 0.5, 0.5], [4.3, 0.1, 1.0], [5.7, 0.1, 0.8], [0.75, 0, 0.75]];
const LEDGE = [[306.4, 499, 0.9], [307.4, 495.8, 1.2], [306.6, 493.6, 0.7], [307.6, 491.2, 1.0], [306.8, 488.6, 1.3], [308, 486, 0.8]];

// in the hollow below the canyon's stop, what has rolled down into it and stayed
const HOLLOW = [[317.6, 489.2, 1.0, true], [313.4, 485.4, 0.7], [322.0, 485.4, 0.6], [311.2, 480.6, 0.55], [319.0, 479.0, 0.5]];

export async function loadRocks({ base = '/assets/island/ground/', size = 512 } = {}) {
    if (!size || typeof document === 'undefined') return null;
    const small = size < 512, [stones, crags] = await Promise.all([
        loadSet(base, 'rocks', size, size, 'rocks.bin', Object.values(ROUND)),
        loadSet(base, 'crags', small ? 256 : 1024, small ? 512 : 1024, small ? 'crags-small.bin' : 'crags.bin', null),
    ]);
    if (stones) stones.crags = crags;
    return stones;
}

async function loadSet(base, set, tint, size, file, round) {
    const q = '?v=' + VERSION;
    try {
        const [colorImg, dataImg, bin] = await Promise.all([
            fetchImage(`${base}${set}-color-${tint}.webp${q}`, 30000), fetchImage(`${base}${set}-data-${size}.webp${q}`, 30000),
            getFile(`${base}${file}${q}`).then((r) => (r.ok ? r.arrayBuffer() : null)),
        ]);
        if (!colorImg || !dataImg || !bin) return null;
        const head = new Uint16Array(bin, 0, 2), shapes = head[0], levels = head[1], counts = new Uint16Array(bin, 4, shapes * levels * 2);
        if (colorImg.naturalHeight !== tint * shapes || dataImg.naturalHeight !== size * shapes) return null;

        // ---- the shapes: every triangle's three corners written out, shape after shape, level after level
        let at = 4 + counts.byteLength; const raw = [], most = new Array(levels).fill(0), box = [];
        for (let s = 0; s < shapes; s++) for (let l = 0; l < levels; l++) {
            const nv = counts[(s * levels + l) * 2], nt = counts[(s * levels + l) * 2 + 1];
            const u = new Uint16Array(bin, at, nv * 5); at += nv * 10; const ix = new Uint16Array(bin, at, nt * 3); at += nt * 6;
            raw.push({ u, i: new Int16Array(u.buffer, u.byteOffset, u.length), ix, nt }); if (nt > most[l]) most[l] = nt;
        }
        const starts = []; let total = 0;
        for (let l = 0; l < levels; l++) { starts.push(total); total += most[l] * 3 * shapes; }
        const rows = Math.ceil(total / WIDTH), d = new Float32Array(WIDTH * rows * 4);
        for (let s = 0; s < shapes; s++) {
            // (each turns about its middle)
            const m = raw[s * levels]; let lo = 1e9, hi = -1e9; for (let k = 0; k < m.i.length; k += 5) { lo = Math.min(lo, m.i[k + 1]); hi = Math.max(hi, m.i[k + 1]); }
            const mid = (lo + hi) / 2;
            for (let l = 0; l < levels; l++) {
                const r = raw[s * levels + l]; let o = (starts[l] + s * most[l] * 3) * 4;
                for (let k = 0; k < most[l] * 3; k++, o += 4) {
                    const v = r.ix[Math.min(k, r.nt * 3 - 1)] * 5;
                    d[o] = r.i[v] / 20000; d[o + 1] = (r.i[v + 1] - mid) / 20000; d[o + 2] = r.i[v + 2] / 20000;
                    d[o + 3] = Math.floor(r.u[v + 3] / 65535 * 4095) * 4096 + Math.floor(r.u[v + 4] / 65535 * 4095);
                }
            }
            // the coarsest level's corners, to find how a rock lies once it is turned
            const c = raw[s * levels + levels - 1], pts = []; for (let k = 0; k < c.i.length; k += 5) pts.push(c.i[k] / 20000, (c.i[k + 1] - mid) / 20000, c.i[k + 2] / 20000);
            const half = [0, 1, 2].map((a) => { let q = 1e-3; for (let i = a; i < pts.length; i += 3) q = Math.max(q, Math.abs(pts[i])); return q; });
            box.push({ pts, half, round: round ? round[s] : 0, height: (hi - lo) / 20000 });
        }
        const shapeTex = new THREE.DataTexture(d, WIDTH, rows, THREE.RGBAFormat, THREE.FloatType);
        shapeTex.minFilter = shapeTex.magFilter = THREE.NearestFilter; shapeTex.generateMipmaps = false; shapeTex.needsUpdate = true;

        // ---- their pictures
        const S = size, n = S * S, c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true }); c.width = c.height = Math.max(S, tint); x.imageSmoothingQuality = 'high';
        const cut = (img, sx, sy, w, to = S) => { x.drawImage(img, sx, sy, w, w, 0, 0, to, to); return x.getImageData(0, 0, to, to).data; };
        const A = new Uint8Array(tint * tint * 4 * shapes), B = new Uint8Array(n * 4 * shapes);
        for (let s = 0; s < shapes; s++) {
            const o = s * n * 4, y = s * S;
            A.set(cut(colorImg, 0, s * tint, tint, tint), s * tint * tint * 4);
            for (let k = 0; k < 3; k++) { const p = cut(dataImg, k * S, y, S); for (let i = 0; i < n; i++) B[o + i * 4 + k] = p[i * 4]; }
            const p = cut(dataImg, 3 * S, y, S / 2); for (let i = 0; i < n; i++) B[o + i * 4 + 3] = p[i * 4];
        }
        return { shapeTex, starts, most, box, color: arrayTexture(A, tint, shapes, true, 4), data: arrayTexture(B, S, shapes, false, 4) };
    } catch (e) { return null; }
}

export function createRocks({ island, places, quality, terrain, noiseTex, scans, ground = null, footprints = null, keepClear = [], sunDir = null }) {
    const group = new THREE.Group(); group.name = 'rocks';
    const FULL = quality.post >= 2, sun = sunDir ? [sunDir.x / Math.hypot(sunDir.x, sunDir.z), sunDir.z / Math.hypot(sunDir.x, sunDir.z)] : [0, 0];

    // ---- where they lie ----------------------------------------------------------------------------------
    const rocks = [], clear = [];                // 16 numbers a rock, as the instances are laid out below
    // (Chance is dealt afresh for every patch of ground and every kind of stone: with one long run of it for the whole island a
    // gully cut on the mountain would rearrange the stones at the other end.)
    let draw = mulberry32(9071);
    const rnd = () => draw(), deal = (a, b = 0) => { draw = mulberry32((9071 + a * 73856093 + b * 19349663) | 0); };
    const lake = island.heightAt(VOLCANO.x, VOLCANO.z) + 1.7;
    const Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), NRM = new THREE.Vector3();
    const coastAt = (x, z) => Math.hypot(x * 0.93, z * 1.04) > 600;
    const stops = places.filter((p) => !p.aerial);
    const eyes = stops.map((p) => { const dx = p.look[0] - p.cam[0], dz = p.look[2] - p.cam[2], l = Math.hypot(dx, dz) || 1; return { x: p.cam[0], z: p.cam[2], dx: dx / l, dz: dz / l }; });
    const free = (x, z, s) => {
        for (const c of keepClear) if (Math.hypot(x - c[0], z - c[1]) < c[2] + s) return false;
        for (const p of stops) if (p.rex && Math.hypot(x - p.rex.x, z - p.rex.z) < (s > 0.12 ? 6 : 1.6) + s) return false;
        for (const e of eyes) {
            const px = x - e.x, pz = z - e.z, d = Math.hypot(px, pz); if (d < 2.2 + s * 4) return false;
            // a large one may stand beside a view but not in it
            if (s > 0.2 && d < 90) { const t = px * e.dx + pz * e.dz; if (t > 0 && s > t * 0.042 && Math.abs(px * e.dz - pz * e.dx) < 2 + t * 0.4) return false; }
        }
        return true;
    };
    // a size drawn the way stone breaks: for every one there are about four half as large
    const broken = (lo, hi) => Math.min(hi, lo * Math.pow(1 - rnd() * 0.9999, -1 / 1.75));

    // (`at`: how high it lies, where that is not the ground's own height: on a ledge of a carved cliff)
    const put = (x, z, s, set, { sink = 0.3, tumble = 0.35, at = null, anywhere = false, seen = false, melt = false } = {}) => {
        const h = at === null ? island.heightAt(x, z) : at;
        if (h < -2.5 || !(anywhere || seen || free(x, z, s))) return false;
        const strata = island.strataAt(x, z), vol = island.volcanicAt(x, z), veg = island.vegAt(x, z), coast = coastAt(x, z);
        if ((at === null && !anywhere && island.slopeAt(x, z) > (seen ? 0.48 : 0.4)) || (s > 0.3 && island.trailAt(x, z) > 0.25)) return false;
        const shape = set[Math.floor(rnd() * set.length)], b = scans.box[shape];
        // leaned with the ground, then a little off it
        const e = Math.max(0.4, s * 0.7), hx = island.heightAt(x + e, z) - island.heightAt(x - e, z), hz = island.heightAt(x, z + e) - island.heightAt(x, z - e);
        if (at === null) NRM.set(-hx / (2 * e), 1, -hz / (2 * e)).normalize(); else NRM.set(0, 1, 0);
        Q.setFromUnitVectors(UP, NRM); E.set((rnd() - 0.5) * 2 * tumble, rnd() * 6.283, (rnd() - 0.5) * 2 * tumble); Q.multiply(Q2.setFromEuler(E));
        // (in the crater none lies where the lake would have it)
        const v = rnd(), w = rnd(), bright = lerp(0.72, 1.25, rnd()), inPit = vol > 0.42 && Math.hypot(x - VOLCANO.x, z - VOLCANO.z) < 74;
        if (inPit && h < lake + 5 && !melt) return false;
        let lo = 1e9, hi = -1e9; const luck = rnd();
        for (let i = 0; i < b.pts.length; i += 3) { wear(V.set(b.pts[i], b.pts[i + 1], b.pts[i + 2]), b.half, b.round, luck).applyQuaternion(Q); if (V.y < lo) lo = V.y; if (V.y > hi) hi = V.y; }
        // (on a slope it stands on the lowest ground it touches)
        let g = h; if (at === null) for (const [a, c] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) g = Math.min(g, island.heightAt(x + a * s * 0.6, z + c * s * 0.6));
        if (anywhere && at === null) g = lerp(h - 0.12 * s, g, 0.6);
        // (Where a cliff was carved the ground it was dealt a place on may have broken away: then it has gone too.)
        // (If it broke off a step lower down the stone lies on the step.)
        const left = at === null && island.leftAt ? island.leftAt(x, z) : null;
        if (left && left[0] < h - 0.15 - 0.2 * s) { if (left[1] - left[0] > 0.5 + 0.4 * s) return true; g += left[0] - h; }
        // (Seen from across the island the ground is cut in long straight lines, and on a brow they pass well under where it is: a boulder
        // there would hang in the sky.)
        if (s > 0.5 && at === null && !stops.some((p) => Math.hypot(x - p.cam[0], z - p.cam[2]) < 90)) { let chord = h; for (const [a, c] of [[7, 0], [0, 7], [5, 5], [5, -5]]) chord = Math.min(chord, (island.heightAt(x + a, z + c) + island.heightAt(x - a, z - c)) / 2); if (h - chord > 0.25 + 0.3 * s) return false; }
        const y = g - (lo + (hi - lo) * sink) * s;
        // what stone it is
        let c = [lerp(0.15, 0.2, v), lerp(0.14, 0.172, v), lerp(0.122, 0.138, v)];
        if (coast && h < 7) c = v < 0.3 ? [0.1, 0.098, 0.096] : v < 0.75 ? [0.2, 0.18, 0.152] : [0.27, 0.225, 0.175];
        if (strata > 0.2) c = v < 0.55 ? [0.3, 0.2, 0.112] : v < 0.85 ? [0.23, 0.132, 0.072] : [0.27, 0.205, 0.135];
        if (vol > 0.42) c = v < 0.72 ? [0.062, 0.057, 0.055] : v < 0.9 ? [0.1, 0.09, 0.083] : [0.12, 0.062, 0.043];
        // (in the pit they are pieces of its walls, and as dusty)
        if (inPit) c = [lerp(0.13, 0.22, v), lerp(0.1, 0.165, v), lerp(0.08, 0.125, v)];
        // (further down they are as black as the wall they came off)
        if (inPit && h < lake + 32) c = c.map((q) => q * 0.42);
        if (melt) c = [0.062, 0.054, 0.05];
        const dry = cl(Math.max(strata, coast && h < 7 ? 0.8 : melt ? 0 : inPit ? 0.55 : 0), 0, 1);
        const moss = cl((veg * 1.3 + island.wetAt(x, z) * 0.35 - 0.12) * (1 - strata) * (1 - vol) * (coast && h < 6 ? 0 : 1) * lerp(0.35, 1.25, w), 0, 1);
        rocks.push(x, y, z, s, Q.x, Q.y, Q.z, Q.w, shape, c[0] * bright, c[1] * bright, c[2] * bright, moss, dry, luck, coast ? 1.25 : 0.28);
        if (footprints && s > 0.12 && stops.some((p) => Math.hypot(x - p.cam[0], z - p.cam[2]) < 64)) { footprints.add(x, z, s * 0.74, false, true); if (strata > 0.5) footprints.add(x, z, s * 0.6, false, false, 0.9); else if (s > 0.3) footprints.add(x - sun[0] * s * 0.5, z - sun[1] * s * 0.5, s * 0.62, s > 0.9, false, 1); }   // (its shade lies on the side away from the sun)
        if (s > 0.55) for (const p of stops) if (Math.hypot(x - p.focus.x, z - p.focus.z) < (p.zone || 0) + 12) { clear.push([x, z, s * 0.8]); break; }
        return true;
    };
    // a large one, and round it what broke off it, more of it downhill
    const cluster = (x, z, s, n, set, opt) => {
        if (!put(x, z, s, set, opt)) return;
        const gx = island.heightAt(x + 2, z) - island.heightAt(x - 2, z), gz = island.heightAt(x, z + 2) - island.heightAt(x, z - 2), gl = Math.hypot(gx, gz) || 1, pull = cl(gl / 2, 0, 0.8);
        for (let i = 0; i < n; i++) {
            const a = rnd() * 6.283, r = s * (0.75 + 1.9 * rnd() * rnd()) + 0.2, k = broken(Math.max(0.05, s * 0.08), s * 0.6);
            put(x + Math.cos(a) * r - gx / gl * pull * r, z + Math.sin(a) * r - gz / gl * pull * r, k, set, opt);
        }
    };

    // Where the crater's edge is cut coarsely it is one smooth line. There a few large ones break it, most of each in the ground:
    // they are what is left standing of the shelf (and looked down on from close by, a stone that only touches it hovers).
    // (First of all, so that chance deals them the same shapes whatever else changes on the island.)
    const rim = [], edge = [];
    if (quality.flora < 0.5) for (const p of stops) if (p.id === 'games') {
        const a0 = Math.atan2(p.cam[2] - p.site.z, p.cam[0] - p.site.x), at = (a, r) => island.heightAt(p.site.x + Math.cos(a) * r, p.site.z + Math.sin(a) * r);
        for (const [along, out, s] of RIM) {
            const a = a0 + along / 50; let r = 0, top = -1e9;
            for (let q = 57; q > 44; q -= 0.25) { const e = (at(a, q) - p.cam[1]) / Math.hypot(p.site.x + Math.cos(a) * q - p.cam[0], p.site.z + Math.sin(a) * q - p.cam[2]); if (e > top) { top = e; r = q; } }
            r += out;
            // (the triangles cut the edge's corner off: a stone set on the edge itself would hang in the air)
            if (scans.crags) { edge.push([p.site.x + Math.cos(a) * r, at(a, r) - 0.12, p.site.z + Math.sin(a) * r, s]); rim.push([p.site.x, p.site.z, a, r, s]); continue; }
            put(p.site.x + Math.cos(a) * r, p.site.z + Math.sin(a) * r, s, [SHAPE.block, SHAPE.slab, SHAPE.split], { at: at(a, r) - 0.12 - 0.2 * s, anywhere: true, sink: 0.55, tumble: 0.3 });
            rim.push([p.site.x, p.site.z, a, r, s]);
        }
    }

    const STEP = 8.5, R = 1080, many = quality.flora < 0.3 ? 0.5 : quality.flora < 0.5 ? 0.7 : 1;
    for (let gz = -R; gz < R; gz += STEP) for (let gx = -R; gx < R; gx += STEP) {
        deal(Math.round((gx + R) / STEP) + 1, Math.round((gz + R) / STEP) + 1);
        const x = gx + rnd() * STEP, z = gz + rnd() * STEP, luck = rnd(), h = island.heightAt(x, z);
        if (h < -1.2) continue;
        const slope = island.slopeAt(x, z), strata = island.strataAt(x, z), vol = island.volcanicAt(x, z);
        let up = 0, down = 0;
        for (let k = 0; k < 6; k++) { const a = k * 1.047, d = island.heightAt(x + Math.cos(a) * 10, z + Math.sin(a) * 10) - h; if (d > up) up = d; if (-d > down) down = -d; }
        const worn = coastAt(x, z) && h < 5;
        if (up > 7 && slope < 0.36) {                                     // the foot of a cliff
            for (let k = luck < 0.35 * many ? 2 : luck < 0.95 * many ? 1 : 0; k > 0; k--) cluster(x + (rnd() - 0.5) * 6, z + (rnd() - 0.5) * 6, broken(0.5, 2.9), 4 + Math.floor(rnd() * 8), worn ? WORN.concat(FRESH) : FRESH, { sink: 0.28, tumble: 0.7 });
        } else if (down > 8 && slope < 0.2) {                             // its edge
            if (luck < 0.26 * many) cluster(x, z, broken(0.35, 1.3), 2, FRESH, { sink: 0.46, tumble: 0.2 });
        } else if (h > -0.5 && h < 0.7 && island.wetAt(x, z) > 0.3 && !coastAt(x, z)) {  // a bar in the river
            if (luck < 0.4 * many) cluster(x, z, broken(0.16, 0.85), 5 + Math.floor(rnd() * 6), WORN, { sink: 0.36, tumble: 0.3 });
        } else if (worn && h < 2.2 && slope < 0.12) {                     // the beach, here and there
            if (luck < 0.2 * many * sstep(0.5, 0.68, 0.5 + 0.5 * fbm2(x / 60, z / 60, 2))) cluster(x, z, broken(0.25, 1.4), 5, WORN, { sink: 0.42, tumble: 0.3 });
        } else if (slope < 0.24 && luck < (0.045 + 0.13 * strata + 0.16 * vol + slope * 0.3) * many) {
            cluster(x, z, broken(0.24, 1.5), 3 + Math.floor(rnd() * 4), vol > 0.4 || strata > 0.4 ? FRESH : WORN.concat(FRESH), { sink: 0.4, tumble: 0.35 });
        }
    }
    // what has come loose from a cliff and got no further than the next ledge
    deal(2001);
    { const L = island.ledges || []; for (let i = 0; i < L.length; i += 3) if (rnd() < 0.5) put(L[i] + (rnd() - 0.5) * 0.6, L[i + 2] + (rnd() - 0.5) * 0.6, broken(0.16, 0.9), FRESH, { at: L[i + 1], sink: 0.25, tumble: 0.5 }); }
    // The step between the two shelves of the canyon's stop is where a bed of stone comes out of the ground: it
    // has broken up where it lies
    deal(2002);
    for (const [x, z, s] of LEDGE) { put(x, z, s, [SHAPE.block, SHAPE.slab, SHAPE.split], { anywhere: true, sink: 0.34, tumble: 0.25 }); for (let k = 0; k < 9; k++) put(x + 0.4 + rnd() * 2.6, z + (rnd() - 0.5) * 3.4, broken(0.12, 0.6), FRESH, { anywhere: true, sink: 0.3, tumble: 0.7 }); }
    for (const [x, z, s, old] of HOLLOW) {
        // (the one nearest the lens has lain there longest: worn round, and half buried in what has washed up against it)
        put(x, z, s, old ? [SHAPE.hump] : [SHAPE.block, SHAPE.slab, SHAPE.split], { anywhere: true, sink: old ? 0.52 : 0.4, tumble: old ? 0.15 : 0.4 });
        for (let k = 0; k < 14; k++) { const a = rnd() * 6.283, r = s * (0.8 + 2.6 * rnd() * rnd()); put(x + Math.cos(a) * r, z + Math.sin(a) * r, broken(0.07, 0.34), FRESH, { anywhere: true, sink: 0.35, tumble: 0.8 }); }
    }
    // Along the foot of the canyon's walls lies what has come down them, in heaps with bare ground between: under every place that
    // breaks a few as large as a hut, the smaller the more of them and the further out. (Across the valley only the large ones tell.)
    deal(2010);
    for (const p of stops) if (p.id === 'log') for (const way of [1, -1]) for (let x = p.cam[0] + 60, next = 0; x < p.cam[0] + 360; x += 3) {
        if (x < next) continue;
        let z = 0, low = 1e9; for (let q = p.cam[2] - 110; q < p.cam[2] + 110; q += 5) { const h = island.heightAt(x, q); if (h < low) { low = h; z = q; } }
        let k = 0; while (k < 80 && island.heightAt(x, z + way * 7) - island.heightAt(x, z) < 8) { z += way * 1.5; k++; }
        // (and in the bed of the wash, what floods have rolled there, along its two sides)
        for (let i = 0; i < (many < 1 ? 1 : 2); i++) { const u = x + (rnd() - 0.5) * 12, v = z - way * k * 1.5 * lerp(0.35, 1, rnd()); if (island.heightAt(u, v) < 6.5 && Math.hypot(u - p.cam[0], v - p.cam[2]) > 60) cluster(u, v, broken(0.4, 1.7), 5, WORN, { sink: 0.4, tumble: 0.3 }); }
        next = x + lerp(9, 30, rnd() ** 1.5); if (k >= 80 || island.strataAt(x, z) < 0.5 || Math.hypot(x - p.cam[0], z - p.cam[2]) < 45) continue;
        const heap = lerp(1.9, 4.4, rnd() ** 1.5), n = Math.round(lerp(12, 26, rnd()) * many * many);
        for (let i = 0; i < n; i++) {
            const f = i / n, s = heap * lerp(1, 0.12, f ** 0.55) * lerp(0.75, 1.2, rnd()), out = -way * (heap * (0.35 + 2.4 * f * rnd()) + 1.2), a = (rnd() - 0.5) * heap * (1.4 + 3.6 * f);
            put(x + a, z + out, s, [SHAPE.block, SHAPE.slab, SHAPE.split, SHAPE.block], { anywhere: true, sink: 0.2, tumble: 0.6 });
        }
    }
    // The crater's rim, to both sides of whoever stands on it: the edge is always breaking off
    deal(2003);
    for (const p of stops) if (p.id === 'games') {
        const a0 = Math.atan2(p.cam[2] - p.site.z, p.cam[0] - p.site.x), at = (a, r) => island.heightAt(p.site.x + Math.cos(a) * r, p.site.z + Math.sin(a) * r);
        for (let k = -22; k <= 22; k += quality.flora < 0.5 ? 1.5 : 0.6) {
            if (quality.flora < 0.5 && Math.abs(k) < 5) continue;          // (the ones placed by hand stand there)
            // (from the shelf inwards to where it begins to fall away)
            const a = a0 + (k + rnd()) * 0.034, shelf = at(a, 56); let r = 55; while (r > 44 && at(a, r) > shelf - 1.5) r -= 0.5;
            // (and back from there to where the edge has not broken off yet)
            let q = r - 0.4 + 3.4 * rnd(); for (let k2 = 0; k2 < 14; k2++) { const X = p.site.x + Math.cos(a) * q, Z = p.site.z + Math.sin(a) * q, l = island.leftAt && island.leftAt(X, Z); if (!l || l[0] > island.heightAt(X, Z) - 0.3) break; q += 0.4; }
            put(p.site.x + Math.cos(a) * q, p.site.z + Math.sin(a) * q, broken(0.2, 1.0), FRESH, { anywhere: true, sink: quality.flora < 0.5 ? 0.55 : 0.3, tumble: 0.5 });
        }
    }
    // along an edge somebody stands at, what is about to go over
    for (const p of stops) for (let i = 0; i < 260 * many * many; i++) {
        deal(2100 + stops.indexOf(p), i);
        const a = rnd() * 6.283, r = 4 + 28 * Math.sqrt(rnd()), x = p.cam[0] + Math.cos(a) * r, z = p.cam[2] + Math.sin(a) * r, h = island.heightAt(x, z);
        if (h < 6 || island.slopeAt(x, z) > 0.44) continue;
        let drop = 0; for (let k = 0; k < 6; k++) drop = Math.max(drop, h - island.heightAt(x + Math.cos(k * 1.047) * 5, z + Math.sin(k * 1.047) * 5));
        if (drop > 4) cluster(x, z, broken(0.15, 0.75), 2, FRESH, { seen: true, sink: 0.36, tumble: 0.5 });
    }
    // the small ones only where somebody stands close enough to see them
    for (const p of stops) {
        const n = Math.round(4200 * many);
        for (let i = 0; i < n; i++) {
            deal(2200 + stops.indexOf(p), i);
            const a = rnd() * 6.283, r = 2.5 + 26 * Math.sqrt(rnd()) * lerp(0.35, 1, rnd()), x = p.cam[0] + p.fwd[0] * 9 + Math.cos(a) * r, z = p.cam[2] + p.fwd[1] * 9 + Math.sin(a) * r;
            const h = island.heightAt(x, z), slope = island.slopeAt(x, z); if (h < -0.4 || slope > 0.3) continue;
            const strata = island.strataAt(x, z), vol = island.volcanicAt(x, z), coast = coastAt(x, z) && h < 6, bank = island.wetAt(x, z) * sstep(1.4, 0.4, h);
            // (they gather: in washes, against things, along the water)
            const patch = sstep(0.44, 0.66, 0.5 + 0.5 * fbm2(x / 4.6 + 11, z / 4.6, 3));
            if (rnd() > (0.2 + 0.38 * strata + 0.5 * vol + 0.6 * bank + (coast ? 0.2 : 0)) * (0.12 + 1.3 * patch)) continue;
            put(x, z, broken(0.035, 0.36), coast || bank > 0.3 ? WORN : FRESH.concat(WORN), { sink: 0.3, tumble: 1.2 });
        }
    }

    // (and at the foot of each large one on the crater's near edge, what has crumbled off it)
    deal(2004);
    for (const [cx, cz, a, r, s] of rim) for (let k = 0; k < 7; k++) {
        const b = a + (rnd() - 0.5) * 2.6 * s / r, q = r + s * (0.55 + 0.7 * rnd());
        put(cx + Math.cos(b) * q, cz + Math.sin(b) * q, broken(0.08, 0.34) * Math.min(1, 0.5 + s * 0.5), FRESH, { anywhere: true, sink: 0.56, tumble: 0.6 });
    }

    // On the slopes of the canyon across from its stop, what the walls above have let go of
    // (The brow the animal stands on hides the foot of the valley, and by itself it is one clean line drawn across the picture:
    // so the stones that lie along it are looked for from where the visitor stands, where the ground is highest against what is behind it.)
    for (const p of stops) if (p.id === 'log') {
        const ahead = Math.atan2(p.look[2] - p.cam[2], p.look[0] - p.cam[0]), N = many < 1 ? 16 : 74;
        for (let k = 0; k < N; k++) {
            deal(2500, k);
            const a = ahead + (rnd() - 0.5) * (many < 1 ? 0.8 : 1.7), c = Math.cos(a), d = Math.sin(a); let best = -9, far = 0;
            for (let l = 9; l < 60; l += 0.5) { const t = (island.heightAt(p.cam[0] + c * l, p.cam[2] + d * l) - p.cam[1]) / l; if (t > best + 1e-4) { best = t; far = l; } else if (t < best - 0.12) break; }
            if (far < 10 || far > 56) continue;
            const l = far - 0.2 + (rnd() - 0.7) * 1.8, near = p.rex ? Math.hypot(p.cam[0] + c * l - p.rex.x, p.cam[2] + d * l - p.rex.z) : 99; if (near > 5 && fbm2(a * 5.1, 2.7, 2) > -0.22) put(p.cam[0] + c * l, p.cam[2] + d * l, lerp(0.26, 0.95, rnd() ** 1.7), FRESH, { sink: 0.22, tumble: 0.5, seen: true });
        }
    }
    for (const p of stops) if (p.id === 'log') for (let k = 0; k < 420 * many; k++) {
        deal(2005, k);
        const t = 34 + 110 * rnd(), a = (rnd() - 0.35) * 1.3, c = Math.cos(a), q = Math.sin(a), x = p.cam[0] + (p.fwd[0] * c - p.fwd[1] * q) * t, z = p.cam[2] + (p.fwd[1] * c + p.fwd[0] * q) * t;
        if (island.strataAt(x, z) < 0.4 || island.heightAt(x, z) < 6 || island.slopeAt(x, z) < 0.04 || fbm2(x / 19 + 3, z / 19, 2) < -0.1) continue;
        cluster(x, z, broken(0.55, 2.6), 2, FRESH, { seen: true, sink: 0.34, tumble: 0.6 });
    }
    // and at the foot of every wall there what has come down it: great blocks where they stopped, and rubble of every size banked
    // up against the rock behind them (on a phone the great ones, mostly: the rest would be a pixel or two each)
    for (const p of stops) if (p.id === 'log') for (let k = 0; k < (many < 1 ? 500 : 5200); k++) {
        deal(2008, k);
        const t = 38 + 105 * rnd(), a = (rnd() - 0.42) * 1.25, c = Math.cos(a), q = Math.sin(a), x = p.cam[0] + (p.fwd[0] * c - p.fwd[1] * q) * t, z = p.cam[2] + (p.fwd[1] * c + p.fwd[0] * q) * t, h = island.heightAt(x, z);
        if (island.strataAt(x, z) < 0.4 || h < 2.5 || island.slopeAt(x, z) > 0.32) continue;
        let up = 0; for (let i = 0; i < 6; i++) up = Math.max(up, island.heightAt(x + Math.cos(i * 1.047) * 6, z + Math.sin(i * 1.047) * 6) - h);
        if (up < 2.8 || fbm2(x / 13 + 8, z / 13, 2) < -0.2) continue;
        // (it lies on what the carving has left of the ground there)
        const l = island.leftAt && island.leftAt(x, z), at = l && l[1] - l[0] < 1.2 ? l[0] : null; if (l && at === null) continue;
        put(x, z, rnd() < (many < 1 ? 0.5 : 0.24) ? broken(0.8, 3.4) : broken(0.28, 1.2), FRESH, { seen: true, sink: 0.36, tumble: 0.8, at });
    }
    // (and where the brow of the shelf breaks off, a piece of it)
    deal(2006);
    put(326.7, 495.6, 1.25, [SHAPE.block], { at: 42.9, anywhere: true, sink: 0.35, tumble: 0.2 });
    // And round the lake, where it meets the wall, what has fallen in and not sunk: a shelf of black rubble, wide in the bays and
    // gone where the wall stands sheer out of the melt.
    {
        // (the lake's level, found as lava.js finds it)
        let level = -1e9; for (let a = 0; a < 6.283; a += 0.3) for (const r of [0, 10, 20, 30, 36]) level = Math.max(level, island.heightAt(VOLCANO.x + Math.cos(a) * r, VOLCANO.z + Math.sin(a) * r));
        level += 1.7;
        const shore = (a) => { let r = 30; while (r < 66 && island.heightAt(VOLCANO.x + Math.cos(a) * r, VOLCANO.z + Math.sin(a) * r) < level) r += 0.25; return r; };
        for (let k = 0; k < 520 * many; k++) {
            deal(2007, k);
            const a = rnd() * 6.283, heaped = fbm2(Math.cos(a) * 3.1 + 5, Math.sin(a) * 3.1, 3), out = rnd(), s = broken(0.42, 2.4) * (1 - 0.4 * out);
            if (heaped < -0.2 + 0.3 * rnd()) continue;
            const r = shore(a) - 1.4 - out * out * (3 + 9 * Math.max(0, heaped));
            put(VOLCANO.x + Math.cos(a) * r, VOLCANO.z + Math.sin(a) * r, s, FRESH, { at: level + 0.1, anywhere: true, melt: true, sink: 0.45, tumble: 0.6 });
        }
    }

    // ---- the cliffs, close to ----------------------------------------------------------------------------
    // What the carving cuts is blocks: from across a valley that is rock, from a few steps it is boxes. So where somebody stands
    // near, and on the stack that stands against the sea, broken rock as it was scanned is set into the carved skin: the largest
    // first and at the corners, for an edge is what a box is known by, then smaller ones between them, every one turned its own way
    // and sunk to about its middle. What shows of the carving is what lies between.
    const crags = [];
    if (scans.crags && island.skin) {
        const box = scans.crags.box, K = island.skin, A = new THREE.Vector3();
        // `where(x, y, z)`: how large they may be there, against the largest (nought: none); `eye`: only what faces it is dressed; `level`: flat ground is
        // left alone, but for corners sharper than this; `edge`: nothing is dressed but such corners; `lying`: how
        // far they lie level, as the beds do, whichever way the wall looks; `keep`: how much of a large one the smaller ones leave bare; `form(p, tier, s)`: what the wall is on the large (which
        // way it faces there, how deep it lies, or null where such a piece has no place)
        const dress = (key, { eye, level = 0, edge = -1, lying = 0, sizes, grid, gap, proud, where, look, form = null, even = 0.2, keep = 0 }) => {
            deal(3000 + key);
            const seen = new Set(), P = [], cells = new Map(), cell = sizes[0] * 0.8, at = (x, y, z) => Math.floor(x / cell) + ',' + Math.floor(y / cell) + ',' + Math.floor(z / cell);
            for (let i = 0; i < K.length; i += 6) {
                const x = K[i], y = K[i + 1], z = K[i + 2], k = where(x, y, z); if (!k) continue;
                const id = Math.floor(x / grid) + ',' + Math.floor(y / grid) + ',' + Math.floor(z / grid); if (seen.has(id)) continue; seen.add(id);
                const p = { x, y, z, n: [K[i + 3], K[i + 4], K[i + 5]], k }; P.push(p);
                const c = at(x, y, z); if (!cells.has(c)) cells.set(c, []); cells.get(c).push(p);
            }
            const round = (p, r, f) => { const n = Math.ceil(r / cell), a = Math.floor(p.x / cell), b = Math.floor(p.y / cell), c = Math.floor(p.z / cell); for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) for (let k = -n; k <= n; k++) for (const q of cells.get((a + i) + ',' + (b + j) + ',' + (c + k)) || []) if (Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < r) f(q); };
            const done = [];
            // (Behind the brink of a wall a spot may lie within its plane and still hang over the shelf: `air` is how far above the ground is too far.
            // The stack's sides stand too far from where the height map has them for the ground to tell.)
            const air = grid < 0.8 ? 0.2 : 1e9;
            // How far a spot stands out of the rock (less than nothing: it is inside), by the bit of skin nearest to it, or by the ground where no skin is near
            const outside = (b) => { let n = null, m = 1e9; round(b, sizes[0] * 0.8, (q) => { const l = (q.x - b.x) ** 2 + (q.y - b.y) ** 2 + (q.z - b.z) ** 2; if (l < m) { m = l; n = q; } }); const up = b.y - island.heightAt(b.x, b.z); return m > (grid * (FULL && grid < 0.8 ? 1.6 : 2.7)) ** 2 ? up : Math.max((b.x - n.x) * n.n[0] + (b.y - n.y) * n.n[1] + (b.z - n.z) * n.n[2], up - air); };
            sizes.forEach((size, tier) => {
                // (how the skin lies round a spot, as far as the piece will reach, and whether the spot is a corner of it)
                for (const p of P) {
                    let a = 0, b = 0, c = 0; round(p, size * p.k * 0.8, (q) => { a += q.n[0]; b += q.n[1]; c += q.n[2]; }); const l = Math.hypot(a, b, c) || 1; p.f = [a / l, b / l, c / l];
                    let d = 0, n = 0; round(p, size * p.k * 0.8, (q) => { d += (p.x - q.x) * p.f[0] + (p.y - q.y) * p.f[1] + (p.z - q.z) * p.f[2]; n++; }); p.corner = d / n / (size * p.k); p.luck = rnd();
                }
                for (const p of [...P].sort((u, v) => v.corner * 2.4 + v.luck - u.corner * 2.4 - u.luck)) {
                    const s = size * p.k * lerp(0.78, 1.22, rnd()), dx = eye[0] - p.x, dy = eye[1] - p.y, dz = eye[2] - p.z, d = Math.hypot(dx, dy, dz);
                    if (dx * p.f[0] + dy * p.f[1] + dz * p.f[2] < -0.3 * d || d < s * 1.6 + 0.5 || p.corner < edge || (level && p.f[1] > 0.72 && p.corner < level)) continue;
                    if (done.some((q) => Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) < Math.max(gap * (q.s + s) * 0.5, keep * q.s))) continue;
                    const large = form && form(p, tier, s); if (form && !large) continue;
                    const { set, color, moss, dry, foot, wet } = look(p, s);
                    // (The wide one was scanned where it lay and is open underneath: it goes flat against a wall, deep enough to hide that, and never on an edge.)
                    let shape = set[Math.floor(rnd() * set.length)]; if (shape === CRAG.bluff && p.corner > 0.05) shape = CRAG.crag;
                    const h = box[shape].half[1];
                    const way = large ? large.n : p.f, loose = large ? large.loose : 0.7;
                    A.set(way[0] + (rnd() - 0.5) * loose, way[1] + (rnd() - 0.5) * loose, way[2] + (rnd() - 0.5) * loose).normalize(); if (lying) A.lerp(UP, lying).normalize();
                    Q.setFromUnitVectors(UP, A).multiply(Q2.setFromAxisAngle(UP, rnd() * 6.283));
                    let out = s * h * (2 * Math.min(lerp(proud[0], proud[1], rnd()), shape === CRAG.bluff ? 0.44 : 1) - 1) - (large ? large.deep : 0); const bright = lerp(1 - even, 1 + even, rnd());
                    // Every one was cut off flat where it stood on the ground, and nothing looks less like rock than that cut: on a corner
                    // of the wall it has to go in until the whole rim of it is inside. Where too little would be left to see there is no place for it.
                    if (!lying) {
                        const was = out, [hx, , hz] = box[shape].half; let bare = 0;
                        for (let k = 0; k < 4; k++) {
                            bare = -1e9;
                            for (let i = 0; i < 8; i++) { V.set(Math.cos(i * 0.785) * hx * 0.8, -h, Math.sin(i * 0.785) * hz * 0.8).applyQuaternion(Q).multiplyScalar(s); bare = Math.max(bare, outside({ x: p.x + A.x * out + V.x, y: p.y + A.y * out + V.y, z: p.z + A.z * out + V.z })); }
                            if (bare < 0) break; out -= bare + 0.06 * s;
                        }
                        if (bare > 0.1 * s || out < -0.72 * s * h || was - out > 1.1 * s * h) continue;
                    }
                    done.push({ x: p.x, y: p.y, z: p.z, s });
                    crags.push(p.x + A.x * out, p.y + A.y * out, p.z + A.z * out, s, Q.x, Q.y, Q.z, Q.w, shape, color[0] * bright, color[1] * bright, color[2] * bright, moss, dry, foot, wet);
                    if (footprints && p.f[1] > 0.45) footprints.add(p.x, p.z, s * 0.7, false, true);
                }
            });
        };
        const angular = [CRAG.crag, CRAG.bluff, CRAG.buttress, CRAG.crag, CRAG.prow], sharp = [CRAG.crag, CRAG.bluff, CRAG.crag, CRAG.buttress], crisp = [CRAG.crag, CRAG.bluff, CRAG.crag];
        // (the picture of the one is a small part of a large one, and close to the lens it is soft)
        const near = (p, q, s) => (s > 0.75 || Math.hypot(q.x - p.cam[0], q.y - p.cam[1], q.z - p.cam[2]) < 16 * s ? crisp : sharp);
        // (what stands beside or behind somebody is never seen from there. A visitor may look about a little, hence so wide; a phone
        // held upright sees less than half as much to either side.)
        const before = (p, x, z, d) => { const lx = p.look[0] - p.cam[0], lz = p.look[2] - p.cam[2]; return d < 3 || ((x - p.cam[0]) * lx + (z - p.cam[2]) * lz) / (Math.hypot(lx, lz) * Math.hypot(x - p.cam[0], z - p.cam[2]) + 1e-6) > (FULL ? 0.35 : 0.74); };
        const basalt = () => (rnd() < 0.8 ? [0.088, 0.079, 0.073] : [0.112, 0.076, 0.06]);
        deal(3100);
        for (const [x, y, z, size] of edge) for (let k = 0; k < 2; k++) {
            // (each with a smaller one leaning on it)
            const shape = sharp[Math.floor(rnd() * sharp.length)], s = size * (k ? 0.45 : 0.9), a = rnd() * 6.283, h = box[shape].half[1], c = basalt(), b = lerp(0.85, 1.25, rnd()), px = x + (k ? Math.cos(a) * size * 0.8 : 0), pz = z + (k ? Math.sin(a) * size * 0.8 : 0);
            A.set((rnd() - 0.5) * 0.45, 1, (rnd() - 0.5) * 0.45).normalize(); Q.setFromUnitVectors(UP, A).multiply(Q2.setFromAxisAngle(UP, rnd() * 6.283));
            // (deep enough that on the side of whoever stands there none of the flat cut under it is left above the ground)
            const [hx, , hz] = box[shape].half; let py = lerp(y, island.heightAt(px, pz), 0.5) - s * h * 0.5, bare = 0;
            for (let i = 0; i < 12; i++) { V.set(Math.cos(i * 0.524) * hx * 0.9, -h, Math.sin(i * 0.524) * hz * 0.9).applyQuaternion(Q).multiplyScalar(s); if (V.x * (px - VOLCANO.x) + V.z * (pz - VOLCANO.z) > 0) bare = Math.max(bare, py + V.y + 0.08 - island.heightAt(px + V.x, pz + V.z)); }
            py -= Math.min(bare, s * h * 0.9);
            crags.push(px, py, pz, s, Q.x, Q.y, Q.z, Q.w, shape, c[0] * b, c[1] * b, c[2] * b, 0, 0.3, 0.5, 0.28);
        }
        for (const p of stops) {
            // The stack is two walls that meet in a cleft, and not a heap: the largest pieces lie flush in the one or the other, those beside
            // the cleft go into it, and only what fills up between them lies as it will.
            const [sx, sz] = STACKS[0], vx = p.cam[0] - sx, vz = p.cam[2] - sz, vl = Math.hypot(vx, vz), rx = -vz / vl, rz = vx / vl;
            const cleft = (y) => 1.6 + 3.4 * perlin2(y / 19, 3.7) - 0.06 * (y - 30);
            if (p.id === 'balloons') dress(1, {                      // (the second stack is out of a phone's sight)
                eye: p.cam, sizes: FULL ? [6.6, 4, 2.5, 1.5] : [4.4, 3.1, 2.1], grid: 0.9, gap: FULL ? 0.92 : 1, proud: [0.42, 0.6], even: 0.07, keep: FULL ? 0.74 : 0,
                form: (q, tier, s) => {
                    if (!FULL && tier === 2 && q.y < 36) return null;                        // (a phone's go where they stand against the sky)
                    const own = Math.hypot(q.x - sx, q.z - sz) < 46, t = own ? (q.x - sx) * rx + (q.z - sz) * rz - cleft(q.y) : 30, by = Math.abs(t);
                    if (tier < (FULL ? 2 : 1) && by < s * 0.75) return null;
                    const side = t < 0 ? -0.55 : 0.5, c = Math.cos(side), d = Math.sin(side), n = [vx / vl * c + rx * d, 0.16, vz / vl * c + rz * d], k = !own ? 0 : tier === 0 ? 0.75 : tier === 1 ? 0.45 : 0;
                    return { n: q.f.map((v, i) => v * (1 - k) + n[i] * k), loose: tier === 0 ? 0.24 : 0.6, deep: 1.5 * sstep(2.2, 0.4, by) };
                },
                where: (x, y, z) => (y > 0.5 && (Math.hypot(x - STACKS[0][0], z - STACKS[0][1]) < 46 || (FULL && Math.hypot(x - STACKS[1][0], z - STACKS[1][1]) < 40)) ? lerp(0.75, 1, sstep(60, 20, y)) : 0),
                look: (q, s) => { const v = rnd(); return { set: s > 4.6 ? crisp : angular, color: [lerp(0.2, 0.225, v), lerp(0.179, 0.197, v), lerp(0.15, 0.163, v)], moss: q.y > 9 ? 0.55 : 0, dry: 0.1, foot: 0, wet: 3.2 }; },
            });
            if (p.id === 'games') dress(2, {
                eye: p.cam, level: FULL ? 0.02 : 0.15, sizes: FULL ? [1.5, 0.9, 0.5] : [1.15, 0.7], grid: 0.35, gap: FULL ? 0.76 : 1.04, proud: [0.38, 0.58],
                where: (x, y, z) => { const d = Math.hypot(x - p.cam[0], y - p.cam[1], z - p.cam[2]); return d < 36 && y > p.cam[1] - 22 && before(p, x, z, d) ? lerp(0.5, 1.9, sstep(4, 30, d)) : 0; },
                look: () => ({ set: sharp, color: basalt(), moss: 0, dry: 0.12, foot: 0.3, wet: 0.28 }),
            });
            // (and along the walls across the valley, whose ledges the carving leaves as straight as if they were ruled, the edges only)
            if (p.id === 'log') dress(4, {
                eye: p.cam, edge: FULL ? 0.165 : 0.2, lying: 0.8, sizes: FULL ? [2.7, 1.7] : [2.8], grid: 1.3, gap: 1.25, proud: [0.12, 0.34],
                where: (x, y, z) => { const d = Math.hypot(x - p.cam[0], z - p.cam[2]); return d > 40 && d < 290 && y > 9 && before(p, x, z, d) && fbm2(x / 23 + y / 40, z / 23, 2) > 0.02 ? lerp(0.6, 1.1, sstep(50, 200, d)) : 0; },
                look: (q) => { const c = SEDIMENT[bedAt(SEDIMENT, q.y)]; return { set: sharp, color: [c[2] * 0.9, c[3] * 0.88, c[4] * 0.88], moss: 0, dry: 1, foot: 0.3, wet: 0.28 }; },
            });
            if (p.id === 'log') dress(3, {
                eye: p.cam, level: 0.16, sizes: FULL ? [1.9, 1.1, 0.6] : [1.9, 1.1], grid: 0.45, gap: 0.92, proud: [0.34, 0.52],
                where: (x, y, z) => { const d = Math.hypot(x - p.cam[0], y - p.cam[1], z - p.cam[2]); return d < 34 && before(p, x, z, d) && !(p.rex && Math.hypot(x - p.rex.x, z - p.rex.z) < 6.5) ? lerp(0.5, 1.25, sstep(4, 24, d)) : 0; },
                look: (q, s) => { const c = SEDIMENT[bedAt(SEDIMENT, q.y)]; return { set: near(p, q, s), color: [c[2] * 0.74, c[3] * 0.72, c[4] * 0.72], moss: 0, dry: 1, foot: 0.7, wet: 0.28 }; },
            });
        }
    }

    // ---- how they are drawn ------------------------------------------------------------------------------
    const uEye = uniform(new THREE.Vector3());
    // a level is used up to so many times a rock's own size away
    const reach = quality.post >= 3 ? 0.88 : quality.post >= 2 ? 0.8 : 0.5;
    const stones = lay(scans, rocks, [20 * reach, 70 * reach, 460 * reach], [900, 2600, 9000], false);
    const walls = crags.length ? lay(scans.crags, crags, FULL ? [5.5, 15, 180] : [8.4, 10.5, 110], [160, 1200, 1500], true) : null;
    return { group, update: (camera) => { stones.update(camera); if (walls) walls.update(camera); }, clear, data: stones.data, crags, stats: { count: stones.count, levels: stones.levels, crags: crags.length / 16 } };

    // `list`: sixteen numbers a rock. `crag`: these are set into a cliff, and are part of it.
    function lay(scans, list, TO, ROOM, crag) {
    const COUNT = list.length / 16, data = new Float32Array(list);
    const iA = attribute('iA', 'vec4'), iB = attribute('iB', 'vec4'), iC = attribute('iC', 'vec4'), iD = attribute('iD', 'vec4');
    const turn = (v, q) => v.add(cross(q.xyz, cross(q.xyz, v).add(v.mul(q.w))).mul(2.0));

    const built = uniformArray(scans.box.map((b) => new THREE.Vector4(...b.half, b.round)));

    const makeMaterial = (l) => {
        const mat = new THREE.MeshStandardNodeMaterial();
        const vUV = varying(vec2(0), 'vRockUV'), vGround = varying(float(0), 'vRockGround'), vCut = varying(vec4(0), 'vRockCut'), vOut = varying(float(0), 'vRockOut');
        const far = length(iA.xyz.sub(uEye)).div(iA.w);
        // (as with the plants: the coarser level is there in full before the finer one dissolves in front of it)
        const kIn = l > 0 ? varying(smoothstep(TO[l - 1] * 0.92, TO[l - 1], far)) : null, kOut = varying(float(1).sub(smoothstep(TO[l] * (l === 2 ? 0.7 : 1), TO[l] * 1.08, far)));
        mat.positionNode = Fn(() => {
            const i = int(positionLocal.x.add(iC.x.mul(scans.most[l] * 3)).add(scans.starts[l] + 0.5)).toConst();
            const t = textureLoad(scans.shapeTex, ivec2(i.mod(WIDTH), i.div(WIDTH))).toConst();
            const u = floor(t.w.div(4096)).toConst();
            vUV.assign(vec2(u, t.w.sub(u.mul(4096))).add(0.5).div(4096));
            const b = built.element(int(iC.x.add(0.5))).toConst(), worn = crag ? { q: t.xyz, cut: vec4(0) } : wearN(t.xyz, b.xyz, b.w, iD.z);
            if (crag) vOut.assign(t.y.div(b.y));
            vCut.assign(worn.cut);
            const p = turn(worn.q, iB).toConst(), w = p.mul(iA.w).add(iA.xyz).toConst();
            normalLocal.assign(normalize(p));
            vGround.assign(terrain.gridHeight(w.xz));
            return mix(iA.xyz, w, step(0.0005, kIn ? kIn.mul(kOut) : kOut));
        })();
        const n0 = grain(), show = kIn ? kIn.greaterThan(float(1).sub(n0)).and(kOut.greaterThan(n0)) : kOut.greaterThan(n0);
        mat.maskNode = show; mat.maskShadowNode = (kIn ? kIn.mul(kOut) : kOut).greaterThan(0.5);

        const look = Fn(() => {
            const q = varying(iB), kind = varying(iC), state = varying(iD), size = varying(iA.w);
            const layer = int(kind.x.add(0.5)), bias = quality.taa ? 0.62 : 1, dx = dFdx(vUV).mul(bias), dy = dFdy(vUV).mul(bias);
            const c = texture(scans.color, vUV).depth(layer).grad(dx, dy).rgb.toConst(), d = texture(scans.data, vUV).depth(layer).grad(dx, dy).toConst();
            // (where a side has broken off it faces the way the break does, and is as rough as one)
            const own = d.xyz.mul(2).sub(1).toConst(), n = normalize(turn(mix(own, normalize(own.mul(0.6).add(vCut.xyz)), smoothstep(0.4, 0.9, vCut.w)), q)).toVar(), P = positionWorld;
            // (0.35 is what each picture comes to on the whole. The bare breaks of one or two are nearly three times that, and
            // on pale stone would be whiter than any rock is.)
            const over = max(dot(c, vec3(0.3, 0.6, 0.1)).div(0.35).sub(1), 0).toConst();
            const col = c.div(over.mul(0.6).add(1).mul(0.35)).mul(kind.yzw).toVar(), ao = d.w.toVar(), rough = float(0.88).toVar();
            const dist = length(P.sub(uEye)).toConst();
            if (FULL && ground && l < 2) {
                // the grain of the stone, finer than its own picture has it: looked at from the side it faces most
                const an = abs(n), side = grain(), sum = an.x.add(an.y).add(an.z), px = an.x.div(sum), pz = px.add(an.z.div(sum));
                const pick = (v) => select(side.lessThan(px), v.zy, select(side.lessThan(pz), v.xy, v.xz));
                const at = pick(P).div(1.3), ax = pick(dFdx(P)).mul(bias / 1.3), ay = pick(dFdy(P)).mul(bias / 1.3), k = smoothstep(26.0, 9.0, dist).mul(crag ? 1.45 : 1).toConst();
                const gc = texture(ground.color, at).depth(int(LAYER.rock)).grad(ax, ay).rgb, gn = texture(ground.data, at).depth(int(LAYER.rock)).grad(ax, ay);
                col.mulAssign(mix(vec3(1.0), vec3(dot(gc, vec3(0.333))).div(0.168), k.mul(0.6)));
                const t = gn.xy.mul(2).sub(1).mul(k.mul(0.7)), T = normalize(cross(vec3(0.31, 0.9, 0.3), n)), B = cross(n, T);
                n.assign(normalize(n.add(T.mul(t.x)).add(B.mul(t.y)))); ao.mulAssign(mix(1.0, gn.w, k));
            }
            const spot = texture(noiseTex, P.xz.add(P.y).div(3.1).add(state.z)).r.toConst();
            // moss keeps to the top, and thickest in what the rain runs into
            const moss = smoothstep(0.42, 0.62, n.y.mul(0.5).add(spot.mul(0.55)).add(float(1).sub(ao).mul(0.3)).add(state.x.mul(0.42)).sub(0.36)).mul(smoothstep(0.05, 0.3, state.x)).toConst();
            col.assign(mix(col, mix(vec3(0.035, 0.046, 0.013), vec3(0.082, 0.092, 0.026), spot.mul(0.6).add(c.g.mul(0.9))), moss.mul(0.88)));
            rough.assign(mix(rough, 1.0, moss));
            // what the ground is made of lies on it and is splashed up its foot
            const dirt = mix(vec3(0.062, 0.046, 0.03), vec3(0.3, 0.225, 0.145), state.y).toConst();
            if (crag) {
                // Rain runs down it as it does down the wall it stands in: dark where it is wet longest, by the sea white with lime
                // and what birds leave. (Along the face, so told by the way the whole piece looks.)
                const face = turn(vec3(0, 1, 0), q).toConst(), along = P.x.mul(face.z).sub(P.z.mul(face.x)).div(max(length(face.xz), 0.3)).toConst(), steep = smoothstep(0.75, 0.35, n.y).toConst();
                const run = texture(noiseTex, vec2(along, P.y.mul(0.07)).add(spot.mul(0.25)).div(5.3)).toConst(), sea = step(1.0, state.w).toConst();
                col.mulAssign(mix(1.0, mix(0.58, 1.12, smoothstep(0.34, 0.6, run.r)), steep.mul(mix(0.8, 0.5, sea))));
                // The lime comes down from where birds sit, and birds have their places: under some ledges it starts, thick, and runs out
                // further down, one streak long and the next short; most of the rock has none.
                const roost = texture(noiseTex, P.xz.mul(0.7).add(P.y.mul(vec2(0.9, 0.4))).div(37)).toConst(), high = P.y.sub(varying(iA.y)).div(size).toConst();
                const wide = texture(noiseTex, vec2(along.div(3.7), 0.37).add(spot.mul(0.02))).toConst(), top = mix(0.15, 0.95, wide.b).toConst(), long = mix(0.25, 1.5, wide.r.mul(wide.r)).toConst();
                const lime = smoothstep(0.5, 0.64, wide.g.mul(0.7).add(run.g.mul(0.35))).mul(smoothstep(top, top.sub(0.07), high)).mul(smoothstep(top.sub(long), top.sub(long.mul(0.2)), high)).mul(smoothstep(0.52, 0.64, roost.g));
                col.assign(mix(col, vec3(0.42, 0.4, 0.345).mul(c.g.mul(1.4).add(0.5)), lime.mul(steep).mul(sea).mul(smoothstep(6.0, 14.0, P.y)).mul(0.75)));
                // (the spray keeps the foot of it dark, and wind and sun bleach the head)
                const spray = smoothstep(17.0, 3.0, P.y.add(roost.r.sub(0.5).mul(16))).mul(sea).toConst();
                col.mulAssign(mix(1.0, 0.46, spray).mul(mix(1.0, 1.34, smoothstep(22.0, 50.0, P.y).mul(sea)))); rough.assign(mix(rough, 0.5, spray));
                // where it goes into the wall there is a crack, with little light in it
                ao.mulAssign(mix(0.4, 1.0, smoothstep(-0.12, 0.3, vOut.add(spot.sub(0.5).mul(0.2)))));
            }
            const above = P.y.sub(vGround).toConst(), foot = min(size.mul(0.3), 0.22).toConst();
            col.assign(mix(col, dirt, smoothstep(0.7, 0.97, n.y).mul(spot).mul(state.y.mul(0.5).add(0.12)).mul(float(1).sub(moss))));
            col.assign(mix(col, dirt.mul(0.75), smoothstep(foot, 0.0, above.add(spot.sub(0.5).mul(foot))).mul(crag ? state.z.mul(0.62) : 0.62)));
            // and light reaches it less, the nearer the ground
            ao.mulAssign(mix(crag ? mix(1.0, 0.42, state.z) : 0.42, 1.0, smoothstep(0.0, 1.0, above.div(min(size.mul(0.55), 0.6)).add(max(n.y, 0.0).mul(0.45)))));
            // the water keeps it dark as high as it reaches
            const wet = smoothstep(state.w.add(0.16), state.w.sub(0.08), P.y.add(spot.sub(0.5).mul(0.3))).toConst();
            col.mulAssign(mix(1.0, 0.42, wet)); rough.assign(mix(rough, 0.24, wet.mul(0.8)));
            col.assign(mix(col, vec3(0.03, 0.036, 0.016), smoothstep(0.1, -0.25, P.y).mul(0.6)));
            return mat4(vec4(col, rough), vec4(n, ao), vec4(0), vec4(0));
        })().toVar(crag ? 'gCrag' : 'gRock');
        mat.colorNode = look.element(0).rgb; mat.roughnessNode = look.element(0).a; mat.metalnessNode = float(0); matte(mat, look.element(0).a);
        mat.normalNode = look.element(1).xyz.transformDirection(cameraViewMatrix); mat.aoNode = look.element(1).w;
        return mat;
    };

    const levels = scans.most.map((tris, l) => {
        const g = new THREE.InstancedBufferGeometry(), num = new Float32Array(tris * 9);
        for (let i = 0; i < tris * 3; i++) num[i * 3] = i;
        g.setAttribute('position', new THREE.BufferAttribute(num, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(tris * 9).fill(0.577), 3));
        // (what is near enough for a level is a small part of all there is)
        const room = Math.min(COUNT, ROOM[l]), buf = new THREE.InstancedInterleavedBuffer(new Float32Array(room * 16), 16);
        ['iA', 'iB', 'iC', 'iD'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(buf, 4, i * 4)));
        g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
        const m = new THREE.Mesh(g, makeMaterial(l));
        m.frustumCulled = false; m.matrixAutoUpdate = false; m.receiveShadow = true; m.castShadow = l < 2;
        group.add(m);
        return { m, g, buf, room, tris, range: { start: 0, count: 0 }, from: l ? TO[l - 1] * 0.92 : 0, to: TO[l] * 1.08 };
    });

    const last = new THREE.Vector3(1e9, 0, 0), STEPS = 1.5;
    // (and the nearest of them first, for they hide one another)
    const order = Uint32Array.from({ length: COUNT }, (_, i) => i), away = new Float32Array(COUNT), nearer = (a, b) => away[a] - away[b];
    const update = (camera) => {
        const c = camera.position; uEye.value.copy(c);
        if (c.distanceToSquared(last) < STEPS * STEPS) return;
        last.copy(c);
        for (const v of levels) v.g.instanceCount = 0;
        if (crag) { for (let i = 0; i < COUNT; i++) away[i] = (data[i * 16] - c.x) ** 2 + (data[i * 16 + 1] - c.y) ** 2 + (data[i * 16 + 2] - c.z) ** 2; order.sort(nearer); }
        for (let i = 0; i < COUNT; i++) {
            const o = order[i] * 16, dx = data[o] - c.x, dy = data[o + 1] - c.y, dz = data[o + 2] - c.z, s = data[o + 3], d = Math.sqrt(dx * dx + dy * dy + dz * dz);
            const near = (d - STEPS) / s, far = (d + STEPS) / s;
            if (near > TO[2] * 1.08) continue;
            for (let l = 0; l < 3; l++) {
                const v = levels[l]; if (far < v.from || near > v.to || v.g.instanceCount >= v.room) continue;
                const a = v.buf.array, k = v.g.instanceCount++ * 16; for (let j = 0; j < 16; j++) a[k + j] = data[o + j];
            }
        }
        for (const v of levels) { v.m.visible = v.g.instanceCount > 0; v.range.count = v.g.instanceCount * 16; v.buf.updateRanges[0] = v.range; v.buf.needsUpdate = v.m.visible; }
    };
    return { update, data, levels, count: COUNT };
    }
}
