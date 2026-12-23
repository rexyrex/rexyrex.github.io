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
import { WORLD, VOLCANO, STACKS, LOG_RIB } from './island.js';
import { clamp, lerp, smoothstep, fbm2, hash2, perlin2, ridged2 } from './noise.js';
import { blockAt, layerAt, blockSize, slabSize, swell, jog, wander, SLAB, HUGE, BROAD, MASS, inland, thrown, LEAN, SWAY } from './joints.js';
import { SEDIMENT, LAVA, BEND, bedAt } from './beds.js';
import { lavaBed, columnSize, columnTop, isColumned, dykeAt } from './volcano.js';
import { sampleWrap } from './textures.js';

const NONE = 1e6, CUT = 2e6;                  // (no carving was worked out here; stone that was too thin to stand)
let _d = 0;
const HALF = WORLD / 2, SIDE = 24, TILE = 5;  // metres along the side of a chunk; chunks along the side of a mesh
const REACH = 4.2;                           // the furthest a carving moves the face, metres

// ---- how each kind of rock is carved ---------------------------------------------------------------------
// Each is given a column (x, z), and how far a face there runs back for every metre it rises, and returns a
// function of height: metres the face stands out (+) or is eaten back (-) there. The face of a block is sheer: what
// the hillside loses by leaning back it loses all at once, on the ledge between one bed and the next. What costs
// anything is worked out once a bed and kept. (`proud`: how far out it stands among its neighbours, for its shade.)
let proud = 0, coarse = 1;                      // (`coarse`: the lattice's own spacing. What is smaller is not carved: it would come out as crumbs)
// a buttress, a recess: whole stacks of beds stand out or back together, between the joints that cross them all
const master = (x, z, size, seed, deep) => { const m = blockAt(x / size, z / size, seed); return (m[2] - 0.5) * deep + (m[3] * (hash2(Math.floor(m[2] * 4096), 1, seed) - 0.5) + m[4] * (hash2(Math.floor(m[2] * 4096), 2, seed) - 0.5)) * size * 0.22 - 0.8 * (1 - smoothstep(0.02, 0.1, m[1] - m[0])); };
// a block, in a bed: how far out it stands, how its face is turned, and the crack round it
const block = (x, z, size, shift, seed, throwOut, fallen, crack) => {
    if (coarse > size * 0.75) return 0;
    const c = blockAt(x / size + shift, z / size, seed), id = c[2], n = Math.floor(id * 4096);
    return (id - 0.5) * throwOut - (id < fallen ? 1.5 : 0) + (c[3] * (hash2(n, 5, 1) - 0.5) + c[4] * (hash2(n, 6, 1) - 0.5)) * size * 0.5 - crack * (1 - smoothstep(0.02, 0.11, c[1] - c[0]));
};
// And inside a block the stone has parted once more, along no plan: into upright pieces a stride or two thick, each broken
// off at heights of its own, its breaks aslant and its edges knocked off. Without this a cliff is made of boxes, however
// the boxes are set. (`size`: metres across a piece; `deep`: how far one stands out before the next)
const split = (x, y, z, size, deep) => {
    if (coarse > size * 0.66) return 0;
    const c = blockAt((x + 0.4 * size * Math.sin(y * 0.62 + z * 0.31)) / size, (z + 0.4 * size * Math.sin(y * 0.53 - x * 0.27 + 2)) / size, 91), id = c[2], n = Math.floor(id * 4096), e = (c[1] - c[0]) * size * 0.5;
    const tall = size * (0.8 + 1.7 * hash2(n, 3, 9)), k = (y + (c[3] * (hash2(n, 4, 9) - 0.5) + c[4] * (hash2(n, 5, 9) - 0.5)) * size * 2.4) / tall + id * 9, j = Math.floor(k), f = k - j, h = hash2(n, j, 12);
    // (nor is the face of one plumb)
    return (h - 0.5) * deep + (f - 0.5) * tall * 0.55 * (hash2(n, j, 13) - 0.5) - (h < 0.14 ? 0.6 * deep : 0) - deep * 0.55 * (1 - smoothstep(0, 0.3 * size, Math.min(e, Math.min(f, 1 - f) * tall))) ** 2;
};
// (what has come off an edge has come off in chips of every size)
const chips = (x, y, z) => (coarse > 1.2 ? 0 : 0.55 * perlin2((x + z) * 0.47 + 3, y * 0.6 + (x - z) * 0.31) + (coarse > 0.8 ? 0 : 0.34 * perlin2((x - z) * 1.1, y * 1.2 + (x + z) * 0.55)) + (coarse > 0.55 ? 0 : 0.26 * perlin2((x + z) * 1.9 + 7, y * 2.1 - (x - z) * 0.8)));

function sediment(x, z, bend, back, noise) {
    // (gullies: water comes down a wall in the same places from its head to its foot, and there every bed has gone back)
    const swells = 1.1 * fbm2(x / 31 + 3, z / 31, 2) - 3.4 * smoothstep(0.62, 0.86, ridged2(x / 37 + 4, z / 37, 2)) * smoothstep(26, 46, Math.hypot(x - 312, z - 474));
    let last = -1, mid = 0, out = 0, sheer = 0, firm = 0, foot = 0, head = 0, size = 1, loose = 1;
    return (y) => {
        const yb = y + bend, i = bedAt(SEDIMENT, yb);
        const w = wander(x, z, y), a = w[0], b = w[1];
        if (i !== last) {
            const bed = SEDIMENT[i]; last = i; foot = bed[0]; head = SEDIMENT[i + 1] ? SEDIMENT[i + 1][0] : foot + 4; const thick = Math.min(head - foot, 12);
            firm = smoothstep(0.35, 0.6, bed[1]); mid = foot + thick * 0.5; sheer = lerp(thick > 3 ? 0.08 : 0.35, 1, firm) * back; size = blockSize(thick, i);
            loose = 1 - 0.6 * smoothstep(MASS[2], MASS[3], noise(x / MASS[0] + i * MASS[1], z / MASS[0])); out = lerp(thick > 3 ? -0.5 : -1.35, 0.55 + 0.6 * bed[1], firm);
        }
        // (a buttress has its edges in another place in every bed, or they would be ruled from top to foot)
        const slip = (hash2(i, 31, 4) - 0.5) * 2.2, big = swells + master(a + slip, b - slip, 12, 7, 2.6);
        let cut = 0;
        if (coarse <= size * 0.75) {
            const c = blockAt(a / size + i * 5.1, b / size, 40 + i), id = c[2], n = Math.floor(id * 4096), e = (c[1] - c[0]) * size * 0.5, h5 = hash2(n, 5, 1), h6 = hash2(n, 6, 1);
            cut = (id - 0.5) * lerp(0.5, 2.3, firm) - (id < 0.27 * firm ? 1.5 : 0) + (c[3] * (h5 - 0.5) + c[4] * (h6 - 0.5)) * size * 0.4 - (0.35 + h5) * 1.25 * firm * (1 - smoothstep(0, 1.35, e)) ** 2;
            // (cut in large cubes a block that stands out by itself is a box: there they keep closer together)
            if (coarse > 1.1) cut *= 0.55;
        }
        // (a hard bed is worn round along its top and has lost its foot to the soft one under it)
        const worn = firm * ((coarse > 1.1 ? 0.3 : 0.95) * (1 - smoothstep(0, 1.15, head - yb)) ** 2 + 0.6 * (1 - smoothstep(0, 0.8, yb - foot)) ** 2);
        // (and here and there a piece as big as a cart has dropped out of it, and left a hollow with an overhang)
        const lost = 1.6 * firm * smoothstep(0.08, 0.4, perlin2((x - z) * 0.17 + i * 5.7, (x + z) * 0.12 + y * 0.29));
        // (no wall is plumb: it leans a little out here and back there, and the courses it is laid in stand out by turns)
        const course = yb / 1.7 + 0.5 * perlin2(x * 0.21, z * 0.21 + i), leans = (yb - mid) * 0.8 * perlin2((x - z) * 0.13 + i * 3.3, (x + z) * 0.13) + (coarse > 1.1 ? 0 : 0.75 * (hash2(Math.floor(course), i, 14) - 0.5)) + 1.5 * perlin2((x - z) * 0.055 + 5, y * 0.1 + (x + z) * 0.03);
        proud = out - lost + leans + (cut - worn) * loose + (split(x, y, z, 2.1, 1.5 * firm) + split(x + 40, y, z, 1.2, 0.7 * firm) + chips(x, y, z)) * (0.4 + 0.6 * loose);
        return proud + (yb - mid) * sheer + big;
    };
}

function flow(x, z, bend, back) {
    const px = x - VOLCANO.x, pz = z - VOLCANO.z, swells = 1.6 * fbm2(x / 29 + 7, z / 29, 2);
    let big = swells, last = -1, foot = 0, thick = 1, hard = 0, lump = 0, top = 0, id = 0, groove = 0, tall = 3;
    return (y) => {
        const yb = lavaBed(px, pz, y + bend), i = bedAt(LAVA, yb);
        if (i !== last) {
            last = i; const slip = (hash2(i, 31, 4) - 0.5) * 3; big = swells + master(x + slip, z - slip, 15, 9, 3.4); const bed = LAVA[i], size = columnSize(i); foot = bed[0]; thick = Math.max(0.3, (LAVA[i + 1] ? LAVA[i + 1][0] : bed[0] + 6) - foot); hard = bed[1];
            top = isColumned(i) ? columnTop(i) : 0; tall = 2.2 + 3.4 * hash2(i, 19, 4);
            lump = top && hard > 0.45 ? block(x, z, 2.2, i * 2.3, 60 + i, 1.7, 0.2, 0.4) : block(x, z, size, i * 2.3, 60 + i, 2.6, 0.22, 0.9);
            if (coarse > size * 0.6) { id = 0.5; groove = 0; } else { const c = blockAt(x / size + i * 2.3, z / size, 60 + i); id = c[2]; groove = 1 - smoothstep(0.02, 0.16, c[1] - c[0]); }
        }
        // (Along the crest the beds end in the weather and no longer in steps, one above the other like a stair: there the face
        // follows the ground, and what breaks its line is what has fallen out of it.)
        const crest = smoothstep(243, 258, y), torn = crest * (0.5 + 1.8 * perlin2((x + z) * 0.13, y * 0.19 + (x - z) * 0.05) + 1.4 * perlin2((x - z) * 0.31 + 9, y * 0.37)) + split(x, y, z, 2.4, 1.3) + chips(x, y, z);
        const e = (yb - foot) / thick, sheer = (yb - foot - thick * 0.5) * back * (1 - crest) + torn, dyke = dykeAt(px, pz, y);
        // (a dyke is harder than what it came up through, and stands out of the wall like the end of another one)
        if (dyke > 0) { proud = 1.1 + 0.5 * hash2(Math.floor(y / 1.3), 3, 7); return Math.min(REACH, proud + big * 0.5); }
        if (hard < 0.45) { proud = (-1.2 + lump * 0.5) * (1 - 0.6 * crest); return proud + sheer * lerp(0.4, 1, crest) + big * (1 - 0.4 * crest); }
        // where a flow cooled slowly it is columns, each snapped off at a height of its own, and rubble above them,
        // where it cooled fast; others have only cracked into great blocks
        if (e + (id - 0.5) * 0.24 < top) { const snap = hash2(Math.floor(id * 4096), Math.floor(yb / tall + id * 9), i) - 0.5; proud = 0.5 + (id - 0.5) * 1.3 + snap * 1.1 - groove * 0.9; } else proud = (top ? -0.1 : 0.25) + lump;
        proud *= 1 - 0.6 * crest; return proud + sheer + big * (1 - 0.4 * crest);
    };
}

// (`grow`: the mountain is built of the same slabs, several times as large. Bricked up in the sizes of a sea cliff
// it was a sea cliff's size)
function slabs(x, z, sway, back, grow, noise) {
    // (a pier between two faults stands out or back as one, and along a fault the rock is crushed and has gone)
    const fault = grow > 1 ? thrown(x - VOLCANO.x, z - VOLCANO.z) : null, pier = fault ? 1.5 * fault[1] - 2.4 * (1 - smoothstep(0, 3.2, fault[2])) : 0;
    const swells = 1.3 * fbm2(x / 27 + 1, z / 27, 2) + 0.4 + pier, lean = x * LEAN[0] + z * LEAN[1] + sway + (fault ? fault[0] : 0), S = SLAB * grow, X = x / grow, Z = z / grow;
    let last = 1e9, set = 0, foot = 0, head = 0, size = 1, mid = 0, loose = 1, big = 0;
    return (y) => {
        const Y = (y + lean) / grow, u = Y / SLAB, w = swell(u, X, Z), l = layerAt(w), i = l[0] & 63;
        if (l[0] !== last) {
            last = l[0]; foot = l[1]; head = l[2]; size = slabSize((head - foot) * SLAB, i); loose = 1 - (grow === 1 ? 0.5 : 0.85) * smoothstep(MASS[2], MASS[3], noise(x / MASS[0] + i * MASS[1], z / MASS[0])); set = (hash2(l[0], 7, 4) - 0.5) * (grow === 1 ? 1.3 : 1.9) * loose;
            // (a buttress has its edges in another place in every layer, or they would be ruled from top to foot)
            { const slip = (hash2(i, 31, 4) - 0.5) * 2.4; big = swells + (grow === HUGE ? 0 : grow > 1 ? master(x + slip * 1.6, z - slip * 1.6, 19, 3, 4.4) : master(x + slip, z - slip, 10.5, 3, 2.6)); }
            mid = (foot + head) * 0.5; for (let k = 0, m = mid; k < 9; k++) mid = m - (swell(mid, X, Z) - mid);
        }
        // Weather has taken the corners off: the edges along the joints, and most of all the upper ones. How much
        // differs from block to block, since some have only lately come to the air.
        const top = (head - w) * S, over = (w - foot) * S;
        let out = set - (0.75 * (1 - smoothstep(0, 0.95 * grow, top)) ** 2 + 0.3 * (1 - smoothstep(0, 0.6 * grow, over)) ** 2) * loose;
        if (coarse <= size * grow * 0.75) {
            const j = jog(X, Z, Y, i), c = blockAt(j[0] / size + i * 3.3, j[1] / size, 80 + i), id = c[2], n = Math.floor(id * 4096), e = (c[1] - c[0]) * size * grow * 0.5, h5 = hash2(n, 5, 1), h6 = hash2(n, 6, 1);
            // (a small block has not the room to stand out as far as a great one)
            out += ((id - 0.5) * Math.min(grow > 1 ? 3.4 : 1.8, size * grow * 0.4) - (id < 0.2 ? Math.min(1.5, size * 0.5) : 0) + (c[3] * (h5 - 0.5) + c[4] * (h6 - 0.5)) * size * grow * 0.3 - (0.25 + h5) * 0.95 * (1 - smoothstep(0, 1.1, e)) ** 2) * loose;
            // and some have not split along a plane but broken
            if (h6 < 0.42 && grow < HUGE) out += 1.0 * perlin2((x + z) * 0.52 + n, (y + (x - z) * 0.4) * 0.6);
        }
        if (grow < HUGE) out += (split(x, y, z, 2.3, 1.7) + chips(x, y, z)) * (0.35 + 0.65 * loose) + split(x + 40, y, z, 1.2, grow === 1 ? 0.5 : 0.8);
        // the sea has cut a notch where it works, and left what is above it hanging
        proud = out;
        // (and the face as a whole leans out here and back there: nothing the weather has been at is plumb from top to foot)
        return out + (Y - mid * SLAB) * grow * back + big + (grow === 1 ? 2.6 : 1.7) * perlin2((x - z) * 0.05 + 5, y * 0.085 + (x + z) * 0.02) + (grow === 1 ? 1.1 * perlin2((x + z) * 0.11 + 2, y * 0.19 + (x - z) * 0.06) : 0) - 2.2 * smoothstep(4.6, 2.4, y) * smoothstep(-1.5, 0.6, y);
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
    // (the outside of the mountain is mostly slopes of ash and rubble, and rock only where it is steeper than those lie)
    const bare = (o) => { const x = (o % N) * cell - HALF - VOLCANO.x, z = Math.floor(o / N) * cell - HALF - VOLCANO.z, d = Math.hypot(x, z); return d > 400 ? 0 : smoothstep(84, 100, d) * smoothstep(0.3, 0.55, island.infoB[o * 4] / 255); };
    for (let o = 0; o < N * N; o++) { if (wide[o] < 0.3) continue; const b = bare(o) * 0.13; K[o] = smoothstep(0.3 + b, 0.45 + b, wide[o]) * smoothstep(-9, -5, H[o]); }
    // Whoever stands on a rim looks down on the edge of the shelf below, from close by: there the gentler slope that
    // rounds it off is broken into steps as well
    for (const p of places) {
        if (p.id !== 'games' || scale > 1) continue;                      // (cut coarsely the steps would be holes)
        const i0 = Math.floor((p.cam[0] - 30 + HALF) / cell), j0 = Math.floor((p.cam[2] - 30 + HALF) / cell), n = Math.ceil(60 / cell);
        for (let j = j0; j <= j0 + n; j++) for (let i = i0; i <= i0 + n; i++) { const o = j * N + i; K[o] = Math.max(K[o], smoothstep(0.05, 0.16, wide[o]) * smoothstep(30, 20, Math.hypot(i * cell - HALF - p.cam[0], j * cell - HALF - p.cam[2]))); }
    }
    // (and the slope beside the canyon's ledge, which is no cliff but the beds come out of it all the same)
    { const i0 = Math.floor((285 + HALF) / cell), j0 = Math.floor((438 + HALF) / cell), n = Math.ceil(50 / cell); for (let j = j0; j <= j0 + n; j++) for (let i = i0; i <= i0 + n; i++) { const o = j * N + i; K[o] = Math.max(K[o], smoothstep(0.03, 0.09, wide[o]) * LOG_RIB(i * cell - HALF, j * cell - HALF)); } }
    // nothing is carved where a stop's camera, its animals or its props stand
    for (const p of places) {
        if (p.aerial) continue;
        const keep = [[p.cam[0], p.cam[2], ...(p.id !== 'games' ? [5, 9] : scale > 1 ? [15, 22] : [0.5, 3])], [p.site.x, p.site.z, p.id === 'games' || p.id === 'balloons' || p.id === 'log' ? 0 : 26, p.id === 'games' || p.id === 'balloons' || p.id === 'log' ? 0 : 40]];
        if (p.rex) keep.push([p.rex.x, p.rex.z, 6, 10]);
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
        // (The great stack is parted by cracks deeper than that, and at the bottom of one the ground would show, pale and drawn out.)
        if (k > 0.02 && i > 2 && j > 2 && i < N - 3 && j < N - 3 && Math.hypot(i * cell - HALF - STACKS[0][0], j * cell - HALF - STACKS[0][1]) < 50) for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) if (a * a + b * b < 10) lo = Math.min(lo, H[o + b * N + a]);
        // (where the ground is no steeper than gravel lies, a cell further on is hardly any lower)
        if (k > 0.02) { lo -= 1.2 * LOG_RIB(i * cell - HALF, j * cell - HALF); drawn[o] = lerp(H[o], lo, smoothstep(0.02, 0.5, k)); if (H[o] - drawn[o] > 0.02) inside[o] = 1; }
    }
    const grown = new Uint8Array(N * N);
    for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) { if (!inside[j * N + i]) continue; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) grown[(j + b) * N + i + a] = 1; }

    // ---- lookups between the grid's points
    const lin = (a, x, z) => { const fx = clamp((x + HALF) / cell, 0, N - 1.001), fz = clamp((z + HALF) / cell, 0, N - 1.001), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, o = j * N + i; return (a[o] * (1 - u) + a[o + 1] * u) * (1 - v) + (a[o + N] * (1 - u) + a[o + N + 1] * u) * v; };
    const cub = (p0, p1, p2, p3, t) => p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
    const smooth = (x, z) => { const fx = clamp((x + HALF) / cell, 1, N - 2.001), fz = clamp((z + HALF) / cell, 1, N - 2.001), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, o = (j - 1) * N + i - 1; const r = (q) => cub(H[q], H[q + 1], H[q + 2], H[q + 3], u); return cub(r(o), r(o + N), r(o + 2 * N), r(o + 3 * N), v); };
    const nd = noiseTex.userData.data, ns = noiseTex.userData.size;
    const massAt = (u, w) => sampleWrap(nd, ns, 0, u, w);
    const bendAt = (x, z) => (sampleWrap(nd, ns, 0, x / 190, z / 190) - 0.5) * BEND;

    // ---- the lattice, a chunk at a time: finely where a stop's camera is near, coarsely where none ever is
    // (the camera on the crater's rim looks into it: the outside of the mountain is not its business)
    const eyes = places.filter((p) => !p.aerial).map((p) => ({ id: p.id, at: p.cam, reach: p.id === 'games' ? 114 : 1e9, x: p.site.x, z: p.site.z, way: [p.look[0] - p.cam[0], p.look[2] - p.cam[2]], rim: p.id === 'games' }));
    // (what is seen from within reach of a hand, and the stack, is dressed with scanned rock: rocks.js asks for the skin there)
    const skin = [], dressed = (x, z) => (lookedAt(x, z) || (scale === 1 && Math.hypot(x - STACKS[1][0], z - STACKS[1][1]) < 58) || eyes.some((e) => (e.rim || e.id === 'log') && Math.hypot(x - e.at[0], z - e.at[2]) < 40) ? 1 : eyes.some((e) => e.id === 'log' && Math.hypot(x - e.at[0], z - e.at[2]) < 300) ? 3 : 0);   // (every spot, or every third)
    const lookedAt = (x, z) => Math.hypot(x - STACKS[0][0], z - STACKS[0][1]) < 58;
    // (what lies behind the crest of the stacks, as seen from the cliff they are looked at from, is only ever seen from the air)
    const cliffTop = places.find((p) => p.id === 'balloons').cam, behind = (s, x, z) => { const a = s[0] - cliffTop[0], b = s[1] - cliffTop[2]; return ((x - s[0]) * a + (z - s[1]) * b) / Math.hypot(a, b) > 0.3 * s[2]; };
    const countAt = (x0, z0) => {
        const x = x0 + SIDE / 2, z = z0 + SIDE / 2, y = lin(H, x, z); let d = 1e9, brink = false;
        for (const e of eyes) if (Math.hypot(x - e.x, z - e.z) < e.reach) {
            // (what lies behind whoever stands there, or well to the side, is only passed on the way)
            const a = x - e.at[0], b = z - e.at[2], off = Math.hypot(a, b), away = off > SIDE * 1.2 && a * e.way[0] + b * e.way[1] < 0.35 * off * Math.hypot(...e.way);
            let q = (Math.hypot(off, y - e.at[1]) - SIDE * 0.7) * (away ? 2 : 1) + (away ? 20 : 0);
            // (the crater's crest stands against the sky, and every cube in it is a step)
            if (e.rim && !away && Math.abs(Math.hypot(x - e.x, z - e.z) - 72) < 26) q = Math.min(q, 90);
            // (and its near edge is at the feet of whoever looks down into it: nothing on the island is seen from closer)
            if (e.rim && !away && q < 10) brink = true;
            d = Math.min(d, q);
        }
        // (the stack that is looked at is cut to one size all over: its outline is all edge, and every seam in it would show)
        for (let i = 0; i < 2; i++) if (Math.hypot(x - STACKS[i][0], z - STACKS[i][1]) < (i ? 40 : 58)) return behind(STACKS[i], x, z) ? Math.round(13 / scale) : i ? Math.round((scale > 1 ? 22 : 26) / scale) : Math.round((scale > 1 ? 20 : 33) / scale);   // (on a phone it may be coarse: little of it shows between the scans set into it)
        // (the canyon is all wall, and looked at from inside it)
        const more = d > 45 && island.strataAt(x, z) > 0.4 ? (scale > 1 ? (d < 75 ? 1.4 : 1) : d < 210 ? 1.25 : 1.4) : 1;
        return Math.max(5, Math.round(more * (d < 10 && scale === 1 ? (brink ? 54 : 38) : d < 45 ? 31 : d < (scale === 1 ? 118 : 96) ? 22 : d < 210 ? 12 : d < 400 ? 8 : 5) / scale));
    };
    const worn = [], tiles = new Map(), tops = new Map(), ledges = [];         // (spots on the treads of the near cliffs, where what has fallen can lie)
    let tris = 0, over = [], row = [];                          // (the chunks of the row before, and of this one, as they came out)

    const chunk = (x0, z0, ci) => {
        let hot = false;
        { const i0 = Math.floor((x0 + HALF) / cell), i1 = Math.ceil((x0 + SIDE + HALF) / cell), j0 = Math.floor((z0 + HALF) / cell), j1 = Math.ceil((z0 + SIDE + HALF) / cell); for (let j = Math.max(0, j0); j <= Math.min(N - 1, j1) && !hot; j++) for (let i = Math.max(0, i0); i <= Math.min(N - 1, i1); i++) if (grown[j * N + i]) { hot = true; break; } }
        if (!hot) return;
        const n0 = countAt(x0, z0), v = SIDE / n0;
        // (along a side it shares with a chunk cut more coarsely it is carved as that one is, or the two would not meet)
        const next = [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([a, b]) => countAt(x0 + a * SIDE, z0 + b * SIDE)), beside = next.map((n) => Math.max(v, SIDE / n));
        // One cube more than the chunk is wide, so its skin ends where its neighbour's begins. Where the neighbour is cut
        // to another size a ledge comes out a little higher or lower there, and the two lap over each other by a cube
        // or two on both sides, so that no slot is left between them. (And two more all round, only to know what stands
        // beside the outermost.)
        const lap = next.map((n) => (n === n0 ? 0 : n < n0 ? 2 : 1));
        const P = 2, i0 = P - lap[0], i1 = P + n0 + 1 + lap[1], j0 = P - lap[2], j1 = P + n0 + 1 + lap[3];
        const C = n0 + 1 + Math.max(lap[1], lap[3]), S = C + 1 + 2 * P, D = S - 1, xo = x0 - P * v, zo = z0 - P * v;
        // the height under the chunk, at the lattice's own spacing
        const margin = Math.ceil(REACH / v) + 1, w = S + 2 * margin, hh = new Float32Array(w * w);
        for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) { const x = xo + (i - margin) * v, z = zo + (j - margin) * v; const k = smoothstep(0.0, 0.4, lin(K, x, z)); hh[j * w + i] = (k > 0.999 ? smooth(x, z) : k < 0.001 ? lin(H, x, z) : lerp(lin(H, x, z), smooth(x, z), k)) + island.detailAt(x, z); }
        // (Cut as coarsely as a phone has it, what stands up alone on the great stack is a horn one cube wide: off it comes.)
        if (scale > 1 && lookedAt(x0 + SIDE / 2, z0 + SIDE / 2)) {
            const pass = (src, pick) => { const out = Float32Array.from(src); for (let j = 1; j < w - 1; j++) for (let i = 1; i < w - 1; i++) { let m = src[j * w + i]; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) m = pick(m, src[(j + b) * w + i + a]); out[j * w + i] = m; } return out; };
            const cut = pass(pass(hh, Math.min), Math.max); for (let i = 0; i < hh.length; i++) hh[i] = Math.min(hh[i], cut[i]);
        }
        const hAt = (fx, fz) => { fx += margin; fz += margin; if (fx < 0) fx = 0; else if (fx > w - 1.001) fx = w - 1.001; if (fz < 0) fz = 0; else if (fz > w - 1.001) fz = w - 1.001; const i = fx | 0, j = fz | 0, a = fx - i, b = fz - j, o = j * w + i; return (hh[o] * (1 - a) + hh[o + 1] * a) * (1 - b) + (hh[o + w] * (1 - a) + hh[o + w + 1] * a) * b; };
        let lo = 1e9, hi = -1e9;
        for (const h of hh) { if (h < lo) lo = h; if (h > hi) hi = h; }
        lo = Math.max(lo, -9); if (hi < -8) return;
        const y0 = Math.floor(lo / v - 1) * v, ny = Math.ceil((hi - y0) / v) + 3;
        const f = new Float32Array(S * S * ny), dd = new Float32Array(S * S * ny).fill(NONE), op = new Float32Array(S * S * ny), ty = new Float32Array(S * S * ny);
        const SS = S * S, ux = new Float32Array(S * S), uz = new Float32Array(S * S), hems = new Float32Array(S * S), gone = new Uint8Array(S * S), firm = new Uint8Array(S * S), ring = [], need = new Uint8Array(S * S), stay = new Uint8Array(S * S).fill(1), held = new Float32Array(ny), from = new Int32Array(S * S), to = new Int32Array(S * S);
        for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) if (Math.max(Math.abs(a), Math.abs(b)) === 2) ring.push(b * S + a);
        for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
            const x = xo + i * v, z = zo + j * v, c = j * S + i;
            const g0 = lin(ox, x, z), g1 = lin(oz, x, z), gl = Math.hypot(g0, g1), k = lin(K, x, z), q = lin(face, x, z) / (gl + 0.12), dx = -g0 * q, dz = -g1 * q;
            ux[c] = dx; uz[c] = dz; need[c] = lin(grown, x, z) > 0 || k > 0.1 ? 1 : 0;
            // (the skin's hem lies a finger under the ground)
            const hem = 0.07 * (1 - smoothstep(0.0, 0.12, k)), here = hAt(i, j) - hem;
            const r = k > 0.004 ? REACH * k : 0;
            let up = here, down = here;
            if (r) { for (const t of [-1, -0.5, 0.5, 1]) { const h = hAt(i + (dx * r * t) / v, j + (dz * r * t) / v); if (h > up) up = h; if (h < down) down = h; } up += 0.6; down -= 0.6; }
            from[c] = Math.floor((down - y0) / v) - 1; to[c] = Math.ceil((up - y0) / v) + 1;
            let carve = null, rate = 0;
            hems[c] = hem; firm[c] = k > 0.3 ? 1 : 0;
            coarse = Math.max(v, x < x0 + 2.5 ? beside[0] : 0, x > x0 + SIDE - 2.5 ? beside[1] : 0, z < z0 + 2.5 ? beside[2] : 0, z > z0 + SIDE - 2.5 ? beside[3] : 0);
            if (r) {
                const st = island.strataAt(x, z), vo = island.volcanicAt(x, z), bend = bendAt(x, z), back = 1 / Math.max(0.7, gl);
                carve = vo > 0.42 && Math.hypot(x - VOLCANO.x, z - VOLCANO.z) < 78 ? flow(x, z, bend, back) : st > 0.4 ? sediment(x, z, bend, back, massAt) : slabs(x, z, bend * (SWAY / BEND), back, vo > 0.42 ? HUGE : inland(x, z) ? BROAD : 1, massAt);
                if (vo <= 0.42 && st <= 0.4) { rate = Math.min(back, 0.6) + (lookedAt(x, z) ? 0.15 : v < 1 ? 0.8 : 0.4); stay[c] = 3; }   // (the great stack is seen against the sea, where a block back out at full depth right above each groove makes a row of teeth)
            }
            // (a ridge is not eaten away from both its sides at once, or there would be windows in it)
            const gn = Math.hypot(dx, dz) || 1, back0 = r ? Math.min(hAt(i - dx / gn * 5 / v, j - dz / gn * 5 / v), hAt(i - dx / gn * 9 / v, j - dz / gn * 9 / v)) - here : 0, whole = REACH * 0.85 * smoothstep(-5, 0.5, back0);
            // (Nor does a block by the sea stand out over nothing. Followed from the foot up, the face comes forward by no
            // more than half a metre or so for each it rises, and a hand's breadth at once: what hung further out has gone.)
            const reach = (wy) => clamp(carve(wy), -whole, REACH), stand = (wy, c) => { const d = c * k; _d = d; return wy - hAt(i - (dx * d) / v, j - (dz * d) / v) + hem; };
            const at = (wy) => { const c = reach(wy); if (!rate) return stand(wy, c); const q = (wy - y0) / v, y = Math.min(ny - 1, Math.floor(q + 1e-6)); return stand(wy, Math.min(c, held[y] + rate * (q - y) * v + 0.12)); };
            if (rate) held.fill(1e9);
            for (let y = 0; y < ny; y++) {
                const wy = y0 + y * v, o = c + y * SS;
                if (!carve || wy > up || wy < down) { f[o] = wy - here; continue; }
                let d = reach(wy); if (rate) { held[y] = y ? Math.min(d, held[y - 1] + rate * v) : d; d = Math.min(d, held[y] + 0.12); }
                f[o] = stand(wy, d); dd[o] = _d; op[o] = proud;
            }
            // Where the column passes from stone into air it is found out exactly: that is the edge of a ledge, and it
            // is as sharp as the place of its corners is true.
            for (let y = 0; y < ny - 1; y++) {
                const o = c + y * SS, p = f[o], q = f[o + SS]; if ((p < 0) === (q < 0)) continue;
                let t = p / (p - q);
                if (carve && dd[o] !== NONE && dd[o + SS] !== NONE && Math.abs(q - p) > v * 1.6) { let a = 0, b = 1; for (let n = 0; n < 6; n++) { t = (a + b) / 2; if ((at(y0 + (y + t) * v) < 0) === (p < 0)) a = t; else b = t; } }
                ty[o] = t;
            }
        }
        // What a neighbour of the same size has already settled for the columns the two share is taken from it as it is.
        // Each deciding for itself what is too thin to stand, they would now and then not agree, and between a block
        // that stands on one side of the seam and has gone on the other one would look through the mountain.
        const done = new Uint8Array(SS);
        const take = (b, di, dj, ni, nj) => {
            if (!b || b.v !== v) return;
            const up = Math.round((y0 - b.y0) / v);
            for (let j = 0; j < nj; j++) for (let i = 0; i < ni; i++) {
                const c = j * S + i, d = (j + dj) * b.S + i + di; if (done[c] || i + di >= b.S || j + dj >= b.S) continue;
                done[c] = 1; from[c] = b.from[d] - up; to[c] = b.to[d] - up;
                for (let y = 0; y < ny; y++) { const q = y + up, o = c + y * SS; if (q < 0 || q >= b.ny) continue; const r = d + q * b.S * b.S; f[o] = b.f[r]; dd[o] = b.dd[r]; op[o] = b.op[r]; ty[o] = b.ty[r]; }
            }
        };
        take(row[ci - 1], n0, 0, P + 2, S); take(over[ci], 0, n0, S, P + 2);
        row[ci] = { v, y0, ny, S, f, dd, op, ty, from, to };
        // What hangs over air is held by what stands next to it, and by nothing further off: a block that reaches out more
        // than one cube over nothing is gone from its foot to its head, and so is one so thin that it is a shelf.
        // (By the sea it has to be held along a whole side: a slab stuck to a corner is no rock.) It goes
        // from its edge inwards: taken all at once, what is thin in the middle of a ledge would be a hole in it.
        const fall = (o, c, y) => { f[o] = 0.5 * v; dd[o] = CUT; ty[o] = 0.5; if (y) ty[o - SS] = 0.5; if (y - 1 < from[c]) from[c] = y - 1; if (y + 1 > to[c]) to[c] = y + 1; };
        const loose = [], around = [-1, 1, -S, S, -S - 1, -S + 1, S - 1, S + 1];
        for (let j = 1; j < S - 1; j++) for (let i = 1; i < S - 1; i++) {
            const c = j * S + i; if (!firm[c] || done[c]) continue;
            for (let y = Math.max(1, from[c]), top = Math.min(ny - 1, to[c]); y <= top; y++) {
                const o = c + y * SS; if (f[o] >= 0 || f[o - SS] < 0) continue;
                let e = y; while (e < ny && f[c + e * SS] < 0) e++;
                let held = 0; const u = o - SS; for (const q of around) if (f[u + q] < 0) held++;
                if (held < stay[c] || (e - y) * v < 1.4) loose.push(c, y, e);
                y = e;
            }
        }
        for (let pass = 0; pass < 4; pass++) for (let n = 0; n < loose.length; n += 3) {
            const c = loose[n], o = c + loose[n + 1] * SS; if (f[o] >= 0) continue;
            const u = c + (loose[n + 2] - 1) * SS; let air = 0, sky = 0; for (const q of around) { if (f[o + q] >= 0) air++; if (f[u + q] >= 0) sky++; }
            if (air > 2 && sky > 2) for (let y = loose[n + 1]; y < loose[n + 2]; y++) fall(c + y * SS, c, y);
        }
        // Stone that is not two cubes thick any way across is a blade or a spike, and would have fallen long ago. (Looked
        // at level by level: of the sixteen places in the ring two cubes off, the square corner of a block has five.
        // Taken from its ends, a few times over: a long blade goes that way as well. And from the top down, so that what
        // only held up a blade goes with it.)
        for (let y = ny - 1; y > 0; y--) for (let pass = 0, any = 1; any && pass < 5; pass++) {
            const base = y * SS; any = 0; gone.fill(0);
            for (let j = 2; j < S - 2; j++) for (let i = 2; i < S - 2; i++) {
                const c = j * S + i, o = base + c; if (f[o] >= 0 || done[c] || (dd[o] === NONE && !firm[c])) continue;
                let n = 0; for (let q = 0; q < 16 && n < 8; q++) if (f[o + ring[q]] < 0) n++;
                // (and one that sticks out and is a single cube from top to bottom is a shelf nothing holds up)
                if (n < 5 || (n < 8 && f[o - SS] >= 0 && (y + 1 >= ny || f[o + SS] >= 0))) { gone[c] = 1; any = 1; }
            }
            if (any) for (let c = 0; c < SS; c++) if (gone[c]) fall(base + c, c, y);
        }
        // (Far off, where a cube is as large as a man, a niche one or two of them high is a square hole, and when the sun finds its back
        // wall a bright tile. There it is filled.)
        if (v > 1.3) for (let pass = 0; pass < 3; pass++) for (let j = 1; j < S - 1; j++) for (let i = 1; i < S - 1; i++) {
            const c = j * S + i; if (!firm[c] || done[c]) continue;
            for (let y = Math.max(1, from[c]), top = Math.min(ny - 3, to[c]); y <= top; y++) {
                const o = c + y * SS; if (f[o] < 0 || f[o - SS] >= 0) continue;
                const two = f[o + SS] >= 0; if (f[o + (two ? 2 : 1) * SS] >= 0) continue;
                let wall = 0; for (const q of around) if (f[o + q] < 0) wall++;
                if (wall > 3) for (const p of two ? [o, o + SS] : [o]) { f[p] = -0.5 * v; dd[p] = CUT; ty[p] = 0.5; ty[p - SS] = 0.5; }
            }
        }
        // And on the stack that is looked at no post is left standing by itself, thick as it may be: whatever is parted from
        // the rest at one level, and is no bigger than a few steps across, went with the stone that stood beside it.
        if (lookedAt(x0 + SIDE / 2, z0 + SIDE / 2)) {
            const mark = new Int32Array(SS), heap = [];
            for (let y = ny - 1; y > 0; y--) {
                const base = y * SS; mark.fill(0); let n = 0;
                for (let c0 = 0; c0 < SS; c0++) {
                    if (mark[c0] || f[base + c0] >= 0) continue;
                    n++; mark[c0] = n; heap.length = 0; heap.push(c0); let edge = false, all = true;
                    for (let h = 0; h < heap.length; h++) {
                        const c = heap[h], i = c % S, j = (c - i) / S; if (i === 0 || j === 0 || i === S - 1 || j === S - 1) { edge = true; continue; }
                        if (done[c] || !firm[c]) all = false;
                        for (const q of [-1, 1, -S, S]) if (!mark[c + q] && f[base + c + q] < 0) { mark[c + q] = n; heap.push(c + q); }
                    }
                    if (!edge && all && heap.length * v * v < 34) for (const c of heap) fall(base + c, c, y);
                }
            }
        }
        // (On the stack, how high the stone still stands where some of it has gone: what grows there is set on that.)
        if (lookedAt(x0 + SIDE / 2, z0 + SIDE / 2)) for (let j = Math.ceil((z0 + HALF) / cell); j * cell - HALF < z0 + SIDE; j++) for (let i = Math.ceil((x0 + HALF) / cell); i * cell - HALF < x0 + SIDE; i++) {
            const o = j * N + i, c = Math.round((j * cell - HALF - zo) / v) * S + Math.round((i * cell - HALF - xo) / v); if (!firm[c]) continue;
            let y = ny - 2; while (y >= 0 && f[c + y * SS] >= 0) y--;
            const h = Math.max(drawn[o], y < 0 ? -1e9 : y0 + (y + ty[c + y * SS]) * v); if (h < H[o] - 0.4) worn.push(o, h);
        }
        // (And near whoever stands somewhere, how high the stone stands now in every column: what lies about is asked of this.)
        if (v < 1.3) {
            const top = new Float32Array(SS);
            for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
                const c = j * S + i; let y = ny - 2; while (y >= 0 && f[c + y * SS] >= 0) y--;
                top[c] = Math.max(lin(drawn, xo + i * v, zo + j * v), y < 0 ? -1e9 : y0 + (y + ty[c + y * SS]) * v);
            }
            tops.set(Math.round((x0 + HALF) / SIDE) * 1000 + Math.round((z0 + HALF) / SIDE), { top, S, v, xo, zo });
        }
        // surface nets: one point in every cube the surface passes through, a face across every edge it cuts
        const idx = new Int32Array(D * D * (ny - 1)).fill(-1), pos = [], nor = [], out = [], ind = [], lies = [];
        // (only as far down and up as the skin goes between the four columns round a cube)
        const foot = (c) => Math.max(0, Math.min(from[c], from[c + 1], from[c + S], from[c + S + 1])), head = (c) => Math.min(ny - 2, Math.max(to[c], to[c + 1], to[c + S], to[c + S + 1]));
        for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) for (let y = foot(j * S + i), top = head(j * S + i); y <= top; y++) {
            const o = y * SS + j * S + i;
            const a = f[o], b = f[o + 1], c = f[o + S], d = f[o + S + 1], e = f[o + SS], g = f[o + SS + 1], h = f[o + SS + S], k = f[o + SS + S + 1];
            const m = (a < 0) + (b < 0) + (c < 0) + (d < 0) + (e < 0) + (g < 0) + (h < 0) + (k < 0);
            if (m === 0 || m === 8) continue;
            let px = 0, py = 0, pz = 0, n = 0, sx = 0, sy = 0, sz = 0, m2 = 0, jump = 0;
            // (a face that is cut across is followed from one corner of the cube to the other, as it leans)
            const level = (p, q, bx, by, bz, ax, az) => {
                const pa = f[p], pb = f[q]; if ((pa < 0) === (pb < 0)) return;
                let t = pa / (pa - pb);
                const d0 = dd[p] !== NONE ? dd[p] : dd[q], d1 = dd[q] !== NONE ? dd[q] : dd[p];
                if (d0 === CUT || d1 === CUT) t = 0.5;
                else if (d0 !== NONE && Math.abs(d0 - d1) > 0.15 * v) {
                    const cp = (j + bz) * S + i + bx, cq = cp + ax + az * S, wy = y0 + (y + by) * v, ex = (ux[cp] * d0) / v, ez = (uz[cp] * d0) / v, gx = (ux[cq] * d1) / v, gz = (uz[cq] * d1) / v;
                    let a = 0, b = 1; for (let r = 0; r < 4; r++) { t = (a + b) / 2; if ((wy - hAt(i + bx + ax * t - lerp(ex, gx, t), j + bz + az * t - lerp(ez, gz, t)) + hems[cp] < 0) === (pa < 0)) a = t; else b = t; } t = (a + b) / 2;
                }
                px += bx + ax * t; py += by; pz += bz + az * t; n++;
            };
            const rise = (p, bx, bz) => { const pa = f[p], pb = f[p + SS]; if ((pa < 0) === (pb < 0)) return; const l = Math.abs(pa - pb) / v; if (l > jump) jump = l; sx += bx; sy += ty[p]; sz += bz; m2++; };
            level(o, o + 1, 0, 0, 0, 1, 0); level(o + S, o + S + 1, 0, 0, 1, 1, 0); level(o + SS, o + SS + 1, 0, 1, 0, 1, 0); level(o + SS + S, o + SS + S + 1, 0, 1, 1, 1, 0);
            level(o, o + S, 0, 0, 0, 0, 1); level(o + 1, o + S + 1, 1, 0, 0, 0, 1); level(o + SS, o + SS + S, 0, 1, 0, 0, 1); level(o + SS + 1, o + SS + S + 1, 1, 1, 0, 0, 1);
            rise(o, 0, 0); rise(o + 1, 1, 0); rise(o + S, 0, 1); rise(o + S + 1, 1, 1);
            // Where a ledge meets a wall the cube holds both, and the point goes to the corner between them: as high as
            // the ledge, as far out as the wall. The mean of the two would round every edge off.
            const all = n + m2, k1 = n && m2 ? smoothstep(1.6, 3.5, jump) : 0;
            const mx = (px + sx) / all, my = (py + sy) / all, mz = (pz + sz) / all;
            if (k1) { px = lerp(mx, px / n, k1); pz = lerp(mz, pz / n, k1); py = lerp(my, sy / m2, k1); } else { px = mx; py = my; pz = mz; }
            const wx = xo + (i + px) * v, wz = zo + (j + pz) * v;
            let nx = (b + d + g + k) - (a + c + e + h), nyy = (e + g + h + k) - (a + b + c + d), nz = (c + d + h + k) - (a + b + e + g);
            const l = Math.hypot(nx, nyy, nz) || 1; nx /= l; nyy /= l; nz /= l;
            idx[y * D * D + j * D + i] = pos.length / 3;
            // (a ledge where turf grows is no table top: it has hummocks, and is thickest out along its edge, where nothing has trodden it)
            const sod = nyy > 0.55 && v < 2.3 && y0 + y * v > 8 && lin(K, wx, wz) > 0.3 && island.strataAt(wx, wz) < 0.3 && island.volcanicAt(wx, wz) < 0.3 ? smoothstep(0.55, 0.9, nyy) * (0.16 + 0.55 * perlin2(wx * 0.62 + 3, wz * 0.62) + 0.3 * perlin2(wx * 1.7, wz * 1.7 + 5)) : 0;
            pos.push(wx, y0 + (y + py) * v + sod, wz);
            const cc = j * S + i, dHere = (op[o] + op[o + 1] + op[o + S] + op[o + S + 1] + op[o + SS] + op[o + SS + 1] + op[o + SS + S] + op[o + SS + S + 1]) / 8;
            nor.push(nx * 127, nyy * 127, nz * 127, 127 * clamp(0.78 + dHere * 0.2, 0.25, 1));
            if (nyy > 0.97 && k1 === 0 && v < 1.3 && hash2(pos.length, 1, 17) < 0.22 * v * v && lin(steep, wx, wz) > 0.4) lies.push(pos.length / 3 - 1);
            const ol = Math.hypot(ux[cc], uz[cc]) || 1; out.push(ux[cc] / ol * 127, uz[cc] / ol * 127, 127 * clamp(lin(K, wx, wz), 0, 1), 0);
        }
        const q4 = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) ind.push(a, b, c, b, d, c); else ind.push(a, c, b, b, c, d); };
        for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
            // (here the ground lies over the skin anyway; a wall may lean a cube or more out over such ground)
            if (!need[j * S + i]) continue;
            for (let y = foot(j * S + i), top = head(j * S + i); y <= top; y++) {
            const o = y * SS + j * S + i, id = (a, b, c) => (a < 0 || b < 0 || c < 0 ? -1 : idx[b * D * D + c * D + a]);
            const s = f[o] < 0;
            if (s !== (f[o + 1] < 0)) q4(id(i, y, j), id(i, y - 1, j), id(i, y, j - 1), id(i, y - 1, j - 1), s);
            if (s !== (f[o + S] < 0)) q4(id(i, y, j), id(i - 1, y, j), id(i, y - 1, j), id(i - 1, y - 1, j), s);
            if (s !== (f[o + SS] < 0)) q4(id(i, y, j), id(i, y, j - 1), id(i - 1, y, j), id(i - 1, y, j - 1), s);
            }
        }
        if (!ind.length) return;
        // Toward a neighbour cut to another size the skin's edge is folded in: where the two do not meet at one height one
        // sees the stone's own end there, and not into it.
        if (lap.some((l) => l)) {
            const lone = new Map(), V = pos.length / 3, fold = 0.9 * Math.max(v, ...beside);
            for (let t = 0; t < ind.length; t += 3) for (let e = 0; e < 3; e++) { const a = ind[t + e], b = ind[t + (e + 1) % 3], back = b * V + a; if (!lone.delete(back)) lone.set(a * V + b, 1); }
            const near = (a) => { const x = pos[a * 3] - x0, z = pos[a * 3 + 2] - z0; return (lap[0] && x < 0) || (lap[1] && x > SIDE) || (lap[2] && z < 0) || (lap[3] && z > SIDE); }, inner = new Map();
            const deep = (a) => {
                let i = inner.get(a); if (i !== undefined) return i;
                i = pos.length / 3; inner.set(a, i);
                for (let k = 0; k < 3; k++) pos.push(pos[a * 3 + k] - nor[a * 4 + k] / 127 * fold);
                // (what is folded in lies at the bottom of a crack, where hardly any of the sky is seen)
                for (let k = 0; k < 4; k++) { nor.push(k < 3 ? nor[a * 4 + k] : 20); out.push(k < 3 ? out[a * 4 + k] : 127); }
                return i;
            };
            for (const key of lone.keys()) { const a = Math.floor(key / V), b = key % V; if (!near(a) || !near(b)) continue; const c = deep(a), d = deep(b); ind.push(b, a, c, b, c, d); }
        }
        // A chip that hangs in the air, joined to nothing, is a slip of the carving and not a rock: it is left out.
        // (What touches the chunk's side may go on in the next one, and stays.)
        const root = new Int32Array(pos.length / 3); for (let i = 0; i < root.length; i++) root[i] = i;
        const find = (i) => { while (root[i] !== i) { root[i] = root[root[i]]; i = root[i]; } return i; };
        for (let i = 0; i < ind.length; i += 3) { const a = find(ind[i]); root[find(ind[i + 1])] = a; root[find(ind[i + 2])] = a; }
        const many = new Int32Array(root.length), open = new Uint8Array(root.length), within = new Uint8Array(root.length);
        for (let i = 0; i < root.length; i++) {
            const r = find(i), px = pos[i * 3] - x0, pz = pos[i * 3 + 2] - z0; many[r]++;
            if (px < 1.5 * v || pz < 1.5 * v || px > SIDE - 0.5 * v || pz > SIDE - 0.5 * v) open[r] = 1;
            if (px >= 0 && pz >= 0 && px <= SIDE && pz <= SIDE) within[r] = 1;
        }
        // (One that lies in the strip beyond the side, all of it, is the next chunk's business, and was put there by nobody else.)
        for (let i = 0; i < root.length; i++) if (!within[i]) open[i] = 0;
        let kept = 0;
        for (let i = 0; i < ind.length; i += 3) { const r = find(ind[i]); if (many[r] < 90 && !open[r]) continue; ind[kept++] = ind[i]; ind[kept++] = ind[i + 1]; ind[kept++] = ind[i + 2]; }
        ind.length = kept; if (!kept) return;
        // (what lies on a ledge lies on one that is still there)
        for (const i of lies) { const r = find(i); if (many[r] >= 90 || open[r]) ledges.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); }
        tris += ind.length / 3;
        const every = dressed(x0 + SIDE / 2, z0 + SIDE / 2);
        if (every) for (let i = 0; i < root.length; i += every) { const r = find(i); if ((many[r] >= 90 || open[r]) && within[i] !== undefined && nor[i * 4 + 3] > 20) skin.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], nor[i * 4] / 127, nor[i * 4 + 1] / 127, nor[i * 4 + 2] / 127); }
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
        over = row; row = [];
        for (let i = 0; i < across; i++) chunk(-HALF + i * SIDE, -HALF + j * SIDE, i);
        if (pause && j % 12 === 11) await pause();
    }

    const geometries = [];
    for (const t of tiles.values()) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(t.pos), 3));
        g.setAttribute('stone', new THREE.BufferAttribute(new Int8Array(t.nor), 4, true));       // the skin's normal, and how open the spot is
        g.setAttribute('outward', new THREE.BufferAttribute(new Int8Array(t.out), 4, true));     // which way the whole face looks (x, z), how much of it is carved, and whether it is folded in
        g.setIndex(new THREE.BufferAttribute(new Uint32Array(t.ind), 1));
        g.computeBoundingSphere();
        geometries.push(g);
    }
    for (let n = 0; n < worn.length; n += 2) H[worn[n]] = worn[n + 1];
    island.ledges = ledges; island.skin = skin;
    // How high what is left of the ground stands at a place: the height map's word, but where a cliff was carved from close by the
    // stone's own (the lowest and the highest of the four columns round the place).
    island.leftAt = (x, z) => {
        const t = tops.get(Math.floor((x + HALF) / SIDE) * 1000 + Math.floor((z + HALF) / SIDE)); if (!t) return null;
        const i = Math.max(0, Math.min(t.S - 2, Math.floor((x - t.xo) / t.v))), j = Math.max(0, Math.min(t.S - 2, Math.floor((z - t.zo) / t.v))), c = j * t.S + i;
        const four = [t.top[c], t.top[c + 1], t.top[c + t.S], t.top[c + t.S + 1]]; return [Math.min(...four), Math.max(...four)];
    };
    return { drawn, geometries, tris };
}

// what surface.js needs to know of a carved face
export const cliffLook = () => {
    const s = varying(attribute('stone', 'vec4')), o = varying(attribute('outward', 'vec4'));
    return { normal: s.xyz, out: o.xy, cavity: s.w, carved: o.z, fold: o.w };
};
