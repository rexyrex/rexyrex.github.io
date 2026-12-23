// Cliffs. A height for every spot on the map can say how steep a wall is, but not that a ledge juts from it,
// that a bed has been eaten back under the one above, or that a corner has broken off; and drawn with a grid
// two and a half metres wide its edges are ruler-straight. So wherever the island is steep the ground is
// drawn again as a solid thing: a lattice of small cubes laid through the face, each corner told whether it is
// in stone or in air, and a skin drawn between the two (surface nets). The stone begins where the height map
// says, moved out or in by a carving that knows how the place is built: flat beds of sandstone and mudstone in
// the gorge, columns between crusts of cinder in the crater, leaning slabs cut by joints in the sea cliffs.
//
// The heights themselves are not touched, so everything that stands on the island still stands on it. Only
// what the terrain's rings draw is let back a little behind the skin (`drawn`), and where a cliff runs out into
// a slope skin and ground lie on each other, the ground a finger higher.
import * as THREE from 'three/webgpu';
import { attribute, varying } from 'three/tsl';
import { WORLD, VOLCANO, cells } from './island.js';
import { clamp, lerp, smoothstep, perlin2, fbm2, ridged2, hash2 } from './noise.js';
import { SEDIMENT, LAVA, BEND, bedAt } from './beds.js';
import { sampleWrap } from './textures.js';

const HALF = WORLD / 2, SIDE = 24, TILE = 5;  // metres along the side of a chunk; chunks along the side of a mesh
const REACH = 3.4;                           // the furthest a carving moves the face, metres

// ---- how each kind of rock is carved ---------------------------------------------------------------------
// Each is given a column (x, z) once and returns a function of height: metres the face stands out (+) or is
// eaten back (-) there. What costs anything is worked out once a bed and kept.
function sediment(x, z, bend) {
    const big = 1.5 * fbm2(x / 17 + 3, z / 17, 3) - 1.7 * smoothstep(0.55, 0.85, ridged2(x / 26 + 9, z / 26, 2));
    const wander = 0.5 * perlin2(x / 9, z / 9);
    let last = -1, bed = null, top = 0, out = 0, crack = 0, hard = 0;
    return (y) => {
        const yb = y + bend, i = bedAt(SEDIMENT, yb);
        if (i !== last) {
            last = i; bed = SEDIMENT[i]; top = SEDIMENT[i + 1] ? SEDIMENT[i + 1][0] : bed[0] + 4;
            const thick = Math.min(top - bed[0], 8);
            hard = clamp(bed[1] + 0.35 * perlin2(x / 23 + i * 3.7, z / 23), 0, 1);
            const s = 2.2 + thick * 0.75, c = cells(x / s + i * 5.1, z / s, 40 + i);
            crack = 1 - smoothstep(0.03, 0.13, c[1] - c[0]);
            // a block that has fallen out leaves a gap as deep as itself
            out = lerp(-1.55, 0.95, hard) + (c[2] - 0.5) * 1.7 * hard - (c[2] < 0.18 ? 1.3 * hard : 0) - crack * 0.9 * hard;
        }
        const e = (yb - bed[0]) / Math.max(0.3, top - bed[0]);
        // a bank of sandstone is rounded at its top edge and sharp underneath
        const round = -0.4 * hard * smoothstep(0.8, 1.0, e);
        const lam = 0.14 * Math.sin(yb * 5.1 + wander * 4) + 0.1 * Math.sin(yb * 11.7);
        // the foot of a wall is buried in what has come down from it
        return out + round + lam * (0.5 + hard * 0.5) + big + wander;
    };
}

function flow(x, z, bend) {
    const big = 1.7 * fbm2(x / 19 + 7, z / 19, 3) - 1.5 * smoothstep(0.5, 0.85, ridged2(x / 21 - 4, z / 21, 2));
    const col = cells(x / 2.35, z / 2.35, 5), cid = col[2], groove = 1 - smoothstep(0.02, 0.2, col[1] - col[0]);
    let last = -1, bed = null, top = 0, hard = 0, lump = 0;
    return (y) => {
        const yb = y + bend, i = bedAt(LAVA, yb);
        if (i !== last) { last = i; bed = LAVA[i]; top = LAVA[i + 1] ? LAVA[i + 1][0] : bed[0] + 6; hard = clamp(bed[1] + 0.25 * perlin2(x / 31 + i * 2.1, z / 31), 0, 1); const c = cells(x / 1.5 + i, z / 1.5, 60 + i); lump = c[2] - 0.5; }
        const e = (yb - bed[0]) / Math.max(0.3, top - bed[0]);
        if (hard < 0.45) return -1.35 + lump * 0.9 + big;
        // the lower two thirds of a flow cooled slowly, into columns, each snapped off at a height of its own;
        // the top cooled fast, into rubble
        const snap = hash2(Math.floor(cid * 4096), Math.floor(yb / 3.1 + cid * 9), i) - 0.5;
        const columns = 0.45 + (cid - 0.5) * 1.1 + snap * 0.9 - groove * 0.8;
        const blocks = 0.1 + lump * 1.5;
        return lerp(columns, blocks, smoothstep(0.6, 0.72, e + (cid - 0.5) * 0.2)) + big;
    };
}

function slabs(x, z) {
    const big = 1.9 * fbm2(x / 21 + 1, z / 21, 3) - 2.4 * smoothstep(0.5, 0.82, ridged2(x / 24 + 2, z / 24, 3)) + 0.5;
    const lean = x * 0.27 + z * 0.16 + 2.4 * perlin2(x / 34, z / 34);
    const small = cells(x / 1.9, z / 1.9, 9), chip = (small[2] - 0.5) * 0.6 - 0.35 * (1 - smoothstep(0.02, 0.2, small[1] - small[0]));
    let last = 1e9, out = 0;
    return (y) => {
        const u = (y + lean) / 3.3, i = Math.floor(u), e = u - i;
        if (i !== last) {
            last = i;
            const thick = hash2(i, 3, 8), s = 4.2 + 3 * thick, c = cells(x / s + i * 3.3, z / s, 80 + (i & 63));
            out = (hash2(i, 7, 4) - 0.5) * 1.5 + (c[2] - 0.5) * 1.7 - 0.7 * (1 - smoothstep(0.03, 0.14, c[1] - c[0]));
        }
        // the sea has cut a notch where it works, and left what is above it hanging
        const notch = -2.2 * smoothstep(4.6, 2.4, y) * smoothstep(-1.5, 0.6, y);
        return out + chip + big - 0.4 * smoothstep(0.7, 1.0, e) + notch;
    };
}

// (`pause` is awaited now and then, so that a page that is loading goes on answering)
export async function carveCliffs({ island, noiseTex, places, quality, pause = null }) {
    const N = island.N, cell = island.cell, H = island.height, scale = quality.cliffs;
    const drawn = Float32Array.from(H);
    if (!scale) return { drawn, geometries: [], tris: 0 };

    // ---- where: how steep the ground is, a little spread out, and which way it faces
    const steep = new Float32Array(N * N), gx = new Float32Array(N * N), gz = new Float32Array(N * N);
    for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) {
        const o = j * N + i; if (H[o] < -9 && H[o + 1] < -9 && H[o - 1] < -9 && H[o + N] < -9 && H[o - N] < -9) continue;
        const a = (H[o + 1] - H[o - 1]) / (2 * cell), b = (H[o + N] - H[o - N]) / (2 * cell);
        gx[o] = a; gz[o] = b; steep[o] = 1 - 1 / Math.sqrt(1 + a * a + b * b);
    }
    const blur = (src, r) => {
        const t = new Float32Array(N * N), out = new Float32Array(N * N), w = 1 / (2 * r + 1);
        for (let j = 0; j < N; j++) { let a = 0; const q = j * N; for (let i = -r; i <= r; i++) a += src[q + clamp(i, 0, N - 1)]; for (let i = 0; i < N; i++) { t[q + i] = a * w; a += src[q + Math.min(N - 1, i + r + 1)] - src[q + Math.max(0, i - r)]; } }
        for (let i = 0; i < N; i++) { let a = 0; for (let j = -r; j <= r; j++) a += t[clamp(j, 0, N - 1) * N + i]; for (let j = 0; j < N; j++) { out[j * N + i] = a * w; a += t[Math.min(N - 1, j + r + 1) * N + i] - t[Math.max(0, j - r) * N + i]; } }
        return out;
    };
    const wide = blur(steep, 2), ox = blur(blur(gx, 2), 2), oz = blur(blur(gz, 2), 2);
    // (on a sharp crest the two sides face opposite ways and there is no outward to carve along: carved all the
    // same it comes out as blades and hoops. How far the slopes round about agree says how much of it is a face)
    const all = new Float32Array(N * N); for (let o = 0; o < N * N; o++) all[o] = Math.hypot(gx[o], gz[o]);
    const sum = blur(blur(all, 2), 2), face = new Float32Array(N * N);
    for (let o = 0; o < N * N; o++) face[o] = smoothstep(0.3, 0.72, Math.hypot(ox[o], oz[o]) / (sum[o] + 0.05));
    const K = new Float32Array(N * N);
    for (let o = 0; o < N * N; o++) K[o] = smoothstep(0.3, 0.45, wide[o]) * smoothstep(-9, -5, H[o]);
    // nothing is carved where a stop's camera, its animals or its props stand
    for (const p of places) {
        if (p.aerial) continue;
        const keep = [[p.cam[0], p.cam[2], 7, 12], [p.site.x, p.site.z, p.id === 'games' || p.id === 'balloons' || p.id === 'log' ? 0 : 26, p.id === 'games' || p.id === 'balloons' || p.id === 'log' ? 0 : 40]];
        if (p.rex) keep.push([p.rex.x, p.rex.z, 8, 14]);
        for (const [x, z, r0, r1] of keep) {
            if (!r1) continue;
            const i0 = Math.floor((x - r1 + HALF) / cell), i1 = Math.ceil((x + r1 + HALF) / cell), j0 = Math.floor((z - r1 + HALF) / cell), j1 = Math.ceil((z + r1 + HALF) / cell);
            for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) K[j * N + i] *= smoothstep(r0, r1, Math.hypot(i * cell - HALF - x, j * cell - HALF - z));
        }
    }
    // the rings draw the ground one cell behind the skin: the lowest of the cells round about
    const inside = new Uint8Array(N * N);
    for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) {
        const o = j * N + i; let k = 0, lo = H[o];
        for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const q = o + b * N + a; if (K[q] > k) k = K[q]; if (H[q] < lo) lo = H[q]; }
        if (k > 0.02) { drawn[o] = lerp(H[o], lo, smoothstep(0.02, 0.5, k)); if (H[o] - drawn[o] > 0.02) inside[o] = 1; }
    }
    const grown = new Uint8Array(N * N);
    for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) { if (!inside[j * N + i]) continue; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) grown[(j + b) * N + i + a] = 1; }

    // ---- lookups between the grid's points
    const lin = (a, x, z) => { const fx = clamp((x + HALF) / cell, 0, N - 1.001), fz = clamp((z + HALF) / cell, 0, N - 1.001), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, o = j * N + i; return (a[o] * (1 - u) + a[o + 1] * u) * (1 - v) + (a[o + N] * (1 - u) + a[o + N + 1] * u) * v; };
    const cub = (p0, p1, p2, p3, t) => p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
    const smooth = (x, z) => { const fx = clamp((x + HALF) / cell, 1, N - 2.001), fz = clamp((z + HALF) / cell, 1, N - 2.001), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, o = (j - 1) * N + i - 1; const r = (q) => cub(H[q], H[q + 1], H[q + 2], H[q + 3], u); return cub(r(o), r(o + N), r(o + 2 * N), r(o + 3 * N), v); };
    const nd = noiseTex.userData.data, ns = noiseTex.userData.size;
    const bendAt = (x, z) => (sampleWrap(nd, ns, 0, x / 190, z / 190) - 0.5) * BEND;

    // ---- the lattice, a chunk at a time: finely where a stop's camera is near, coarsely where none ever is
    // (the camera on the crater's rim looks into it: the outside of the mountain is not its business)
    const eyes = places.filter((p) => !p.aerial).map((p) => ({ at: p.cam, reach: p.id === 'games' ? 86 : 1e9, x: p.site.x, z: p.site.z }));
    const countAt = (x0, z0) => {
        const x = x0 + SIDE / 2, z = z0 + SIDE / 2, y = lin(H, x, z); let d = 1e9;
        for (const e of eyes) if (Math.hypot(x - e.x, z - e.z) < e.reach) d = Math.min(d, Math.hypot(x - e.at[0], y - e.at[1], z - e.at[2]) - SIDE * 0.7);
        return Math.max(6, Math.round((d < 45 ? 34 : d < 110 ? 24 : d < 230 ? 15 : d < 420 ? 10 : 6) / scale));
    };
    const tiles = new Map();
    let tris = 0;

    const chunk = (x0, z0) => {
        let hot = false;
        { const i0 = Math.floor((x0 + HALF) / cell), i1 = Math.ceil((x0 + SIDE + HALF) / cell), j0 = Math.floor((z0 + HALF) / cell), j1 = Math.ceil((z0 + SIDE + HALF) / cell); for (let j = Math.max(0, j0); j <= Math.min(N - 1, j1) && !hot; j++) for (let i = Math.max(0, i0); i <= Math.min(N - 1, i1); i++) if (grown[j * N + i]) { hot = true; break; } }
        if (!hot) return;
        const n0 = countAt(x0, z0), v = SIDE / n0;
        // (one cube more than the chunk is wide, so its skin ends where its neighbour's begins; two if the neighbour
        // is cut more coarsely, whose skin begins later)
        const C = n0 + (countAt(x0 + SIDE, z0) < n0 || countAt(x0, z0 + SIDE) < n0 ? 2 : 1), S = C + 1;
        // the height under the chunk, at the lattice's own spacing
        const margin = Math.ceil(REACH / v) + 1, w = S + 2 * margin, hh = new Float32Array(w * w);
        for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) { const x = x0 + (i - margin) * v, z = z0 + (j - margin) * v; hh[j * w + i] = lerp(lin(H, x, z), smooth(x, z), smoothstep(0.0, 0.4, lin(K, x, z))) + island.detailAt(x, z); }
        const hAt = (fx, fz) => { fx += margin; fz += margin; if (fx < 0) fx = 0; else if (fx > w - 1.001) fx = w - 1.001; if (fz < 0) fz = 0; else if (fz > w - 1.001) fz = w - 1.001; const i = fx | 0, j = fz | 0, a = fx - i, b = fz - j, o = j * w + i; return (hh[o] * (1 - a) + hh[o + 1] * a) * (1 - b) + (hh[o + w] * (1 - a) + hh[o + w + 1] * a) * b; };
        let lo = 1e9, hi = -1e9;
        for (const h of hh) { if (h < lo) lo = h; if (h > hi) hi = h; }
        lo = Math.max(lo, -9); if (hi < -8) return;
        const y0 = Math.floor(lo / v - 1) * v, ny = Math.ceil((hi - y0) / v) + 3;
        const f = new Float32Array(S * S * ny), dd = new Float32Array(S * S * ny);
        const ux = new Float32Array(S * S), uz = new Float32Array(S * S), need = new Uint8Array(S * S);
        for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
            const x = x0 + i * v, z = z0 + j * v, c = j * S + i;
            const g0 = lin(ox, x, z), g1 = lin(oz, x, z), gl = Math.hypot(g0, g1), k = lin(K, x, z), q = lin(face, x, z) / (gl + 0.12), dx = -g0 * q, dz = -g1 * q;
            ux[c] = dx; uz[c] = dz; need[c] = lin(grown, x, z) > 0 || k > 0.1 ? 1 : 0;
            // (the skin's hem lies a finger under the ground)
            const hem = 0.07 * (1 - smoothstep(0.0, 0.12, k)), here = hAt(i, j) - hem;
            const r = k > 0.004 ? REACH * k : 0;
            let up = here, down = here;
            if (r) { for (const t of [-1, -0.5, 0.5, 1]) { const h = hAt(i + (dx * r * t) / v, j + (dz * r * t) / v); if (h > up) up = h; if (h < down) down = h; } up += 0.6; down -= 0.6; }
            let carve = null;
            if (r) {
                const st = island.strataAt(x, z), vo = island.volcanicAt(x, z), bend = bendAt(x, z);
                carve = vo > 0.42 && Math.hypot(x - VOLCANO.x, z - VOLCANO.z) < 78 ? flow(x, z, bend) : st > 0.4 ? sediment(x, z, bend) : slabs(x, z);
            }
            for (let y = 0; y < ny; y++) {
                const wy = y0 + y * v, o = c + y * S * S;
                if (!carve || wy > up || wy < down) { f[o] = wy - here; dd[o] = 0; continue; }
                let d = carve(wy); d = d > REACH ? REACH : d < -REACH * 0.7 ? -REACH * 0.7 : d; dd[o] = d;
                f[o] = wy - hAt(i - (dx * d * k) / v, j - (dz * d * k) / v) + hem;
            }
        }
        // surface nets: one point in every cube the surface passes through, a face across every edge it cuts
        const idx = new Int32Array(C * C * (ny - 1)).fill(-1), pos = [], nor = [], out = [], ind = [], SS = S * S;
        for (let y = 0; y < ny - 1; y++) for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) {
            const o = y * SS + j * S + i;
            const a = f[o], b = f[o + 1], c = f[o + S], d = f[o + S + 1], e = f[o + SS], g = f[o + SS + 1], h = f[o + SS + S], k = f[o + SS + S + 1];
            const m = (a < 0) + (b < 0) + (c < 0) + (d < 0) + (e < 0) + (g < 0) + (h < 0) + (k < 0);
            if (m === 0 || m === 8) continue;
            let px = 0, py = 0, pz = 0, n = 0;
            const edge = (p, q, ax, ay, az, bx, by, bz) => { if ((p < 0) === (q < 0)) return; const t = p / (p - q); px += ax + (bx - ax) * t; py += ay + (by - ay) * t; pz += az + (bz - az) * t; n++; };
            edge(a, b, 0, 0, 0, 1, 0, 0); edge(c, d, 0, 0, 1, 1, 0, 1); edge(e, g, 0, 1, 0, 1, 1, 0); edge(h, k, 0, 1, 1, 1, 1, 1);
            edge(a, c, 0, 0, 0, 0, 0, 1); edge(b, d, 1, 0, 0, 1, 0, 1); edge(e, h, 0, 1, 0, 0, 1, 1); edge(g, k, 1, 1, 0, 1, 1, 1);
            edge(a, e, 0, 0, 0, 0, 1, 0); edge(b, g, 1, 0, 0, 1, 1, 0); edge(c, h, 0, 0, 1, 0, 1, 1); edge(d, k, 1, 0, 1, 1, 1, 1);
            px /= n; py /= n; pz /= n;
            const wx = x0 + (i + px) * v, wz = z0 + (j + pz) * v;
            let nx = (b + d + g + k) - (a + c + e + h), nyy = (e + g + h + k) - (a + b + c + d), nz = (c + d + h + k) - (a + b + e + g);
            const l = Math.hypot(nx, nyy, nz) || 1; nx /= l; nyy /= l; nz /= l;
            idx[y * C * C + j * C + i] = pos.length / 3;
            pos.push(wx, y0 + (y + py) * v, wz);
            const cc = j * S + i, dHere = (dd[o] + dd[o + 1] + dd[o + S] + dd[o + S + 1] + dd[o + SS] + dd[o + SS + 1] + dd[o + SS + S] + dd[o + SS + S + 1]) / 8;
            nor.push(nx * 127, nyy * 127, nz * 127, 127 * clamp(0.78 + dHere * 0.2, 0.25, 1));
            const ol = Math.hypot(ux[cc], uz[cc]) || 1; out.push(ux[cc] / ol * 127, uz[cc] / ol * 127, 0, 0);
        }
        // (cubes along the far sides belong to the next chunk; its own first row laps over this one's last, so the
        // two never show a gap even where they are cut to different sizes)
        const q4 = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) ind.push(a, b, c, b, d, c); else ind.push(a, c, b, b, c, d); };
        for (let y = 0; y < ny - 1; y++) for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) {
            // (here the ground lies over the skin anyway; a wall may lean a cube or more out over such ground)
            if (!need[j * S + i]) continue;
            const o = y * SS + j * S + i, id = (a, b, c) => (a < 0 || b < 0 || c < 0 ? -1 : idx[b * C * C + c * C + a]);
            const s = f[o] < 0;
            if (s !== (f[o + 1] < 0)) q4(id(i, y, j), id(i, y - 1, j), id(i, y, j - 1), id(i, y - 1, j - 1), s);
            if (s !== (f[o + S] < 0)) q4(id(i, y, j), id(i - 1, y, j), id(i, y - 1, j), id(i - 1, y - 1, j), s);
            if (s !== (f[o + SS] < 0)) q4(id(i, y, j), id(i, y, j - 1), id(i - 1, y, j), id(i - 1, y, j - 1), s);
        }
        if (!ind.length) return;
        // A chip that hangs in the air, joined to nothing, is a slip of the carving and not a rock: it is left out.
        // (What touches the chunk's side may go on in the next one, and stays.)
        const root = new Int32Array(pos.length / 3); for (let i = 0; i < root.length; i++) root[i] = i;
        const find = (i) => { while (root[i] !== i) { root[i] = root[root[i]]; i = root[i]; } return i; };
        for (let i = 0; i < ind.length; i += 3) { const a = find(ind[i]); root[find(ind[i + 1])] = a; root[find(ind[i + 2])] = a; }
        const many = new Int32Array(root.length), open = new Uint8Array(root.length);
        for (let i = 0; i < root.length; i++) {
            const r = find(i), px = pos[i * 3] - x0, pz = pos[i * 3 + 2] - z0; many[r]++;
            if (px < 1.5 * v || pz < 1.5 * v || px > SIDE - 0.5 * v || pz > SIDE - 0.5 * v) open[r] = 1;
        }
        let kept = 0;
        for (let i = 0; i < ind.length; i += 3) { const r = find(ind[i]); if (many[r] < 90 && !open[r]) continue; ind[kept++] = ind[i]; ind[kept++] = ind[i + 1]; ind[kept++] = ind[i + 2]; }
        ind.length = kept; if (!kept) return;
        tris += ind.length / 3;
        const key = Math.floor((x0 + HALF) / (SIDE * TILE) + 0.01) + 64 * Math.floor((z0 + HALF) / (SIDE * TILE) + 0.01);
        let t = tiles.get(key); if (!t) { t = { pos: [], nor: [], out: [], ind: [] }; tiles.set(key, t); }
        const base = t.pos.length / 3;
        for (let i = 0; i < pos.length; i++) t.pos.push(pos[i]);
        for (let i = 0; i < nor.length; i++) t.nor.push(nor[i]);
        for (let i = 0; i < out.length; i++) t.out.push(out[i]);
        for (let i = 0; i < ind.length; i++) t.ind.push(ind[i] + base);
    };
    const across = Math.floor(WORLD / SIDE);
    for (let j = 0; j < across; j++) {
        for (let i = 0; i < across; i++) chunk(-HALF + i * SIDE, -HALF + j * SIDE);
        if (pause && j % 12 === 11) await pause();
    }

    const geometries = [];
    for (const t of tiles.values()) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(t.pos), 3));
        g.setAttribute('stone', new THREE.BufferAttribute(new Int8Array(t.nor), 4, true));       // the skin's normal, and how open the spot is
        g.setAttribute('outward', new THREE.BufferAttribute(new Int8Array(t.out), 4, true));     // which way the whole face looks (x, z)
        g.setIndex(new THREE.BufferAttribute(new Uint32Array(t.ind), 1));
        g.computeBoundingSphere();
        geometries.push(g);
    }
    return { drawn, geometries, tris };
}

// what surface.js needs to know of a carved face
export const cliffLook = () => {
    const s = varying(attribute('stone', 'vec4')), o = varying(attribute('outward', 'vec4'));
    return { normal: s.xyz, out: o.xy, cavity: s.w };
};
