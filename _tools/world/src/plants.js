// The scanned plants, as files: an atlas of leaves, a stack of barks and one packed file of shapes (all made by
// _tools/world/assets, kept in /assets/island/plants/). Loaded while the island is being raised.
// They are an improvement, never a requirement: if anything is missing, slow or undecodable the result is null
// and flora.js grows the plants it can draw by itself.
import * as THREE from 'three/webgpu';

const VERSION = 3;
const breathe = () => new Promise((r) => setTimeout(r, 0));
const late = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('late')), ms))]);
const picture = async (url) => { const img = new Image(); img.decoding = 'async'; img.src = url; await img.decode(); return img; };

// the pixels of a picture, a strip at a time, so that the page keeps answering while they are read
async function strips(img, sx, sy, w, h, each) {
    const c = document.createElement('canvas'), H = 256; c.width = w; c.height = H; const x = c.getContext('2d', { willReadFrequently: true });
    for (let y = 0; y < h; y += H) { const n = Math.min(H, h - y); x.drawImage(img, sx, sy + y, w, n, 0, 0, w, n); each(x.getImageData(0, 0, w, n).data, y * w, n * w); await breathe(); }
}
const settings = (t, { srgb = false, repeat = false, aniso = 4 } = {}) => {
    t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true; return t;
};

async function textures(base, s, aniso) {
    const q = `${s}.webp?v=${VERSION}`;
    const [leaves, mask, relief, bark, barkRelief] = await Promise.all(['leaves', 'mask', 'relief', 'bark', 'barkrelief'].map((n) => picture(base + n + q)));
    const w = leaves.naturalWidth, h = leaves.naturalHeight, L = new Uint8Array(w * h * 4);
    await strips(leaves, 0, 0, w, h, (d, o) => L.set(d, o * 4));
    await strips(mask, 0, 0, w, h, (d, o, n) => { for (let i = 0; i < n; i++) L[(o + i) * 4 + 3] = d[i * 4]; });
    // four grey pictures, two by two: x and y of the normal, how open the place is, how much light the leaf lets through
    const rw = w / 2, rh = h / 2, R = new Uint8Array(rw * rh * 4);
    for (let k = 0; k < 4; k++) await strips(relief, (k % 2) * rw, (k >> 1) * rh, rw, rh, (d, o, n) => { for (let i = 0; i < n; i++) R[(o + i) * 4 + k] = d[i * 4]; });
    const bs = bark.naturalWidth, bn = bark.naturalHeight / bs, B = new Uint8Array(bs * bs * bn * 4), br = bs / 2, Q = new Uint8Array(br * br * bn * 4).fill(255);
    await strips(bark, 0, 0, bs, bs * bn, (d, o) => B.set(d, o * 4));
    for (let k = 0; k < 3; k++) await strips(barkRelief, k * br, 0, br, br * bn, (d, o, n) => { for (let i = 0; i < n; i++) Q[(o + i) * 4 + k] = d[i * 4]; });
    return {
        leaves: settings(new THREE.DataTexture(L, w, h), { srgb: true, aniso }), relief: settings(new THREE.DataTexture(R, rw, rh), { aniso }),
        bark: settings(new THREE.DataArrayTexture(B, bs, bs, bn), { srgb: true, repeat: true, aniso: 8 }), barkRelief: settings(new THREE.DataArrayTexture(Q, br, br, bn), { repeat: true, aniso: 4 }),
    };
}

// The smaller sizes of the leaf atlas. How much of a pixel is leaf is how often it is drawn as leaf (see `dress` in
// grove.js), and an average keeps that right at every size; but a spray that is half needles and half air is then a
// veil, half there everywhere, where a real one has a dozen more behind it. So each picture is made a little fuller
// from size to size, and what is full stays full: the middle of a spray closes, its fringe goes on being half air,
// and a crown against the sky has the soft edge it has in a photograph. (An outline redrawn hard at every size,
// which keeps the amount of leaf as well, makes paper cut-outs of the sprays, and of the crown a stack of plates.)
// (a frond, long and narrow and mostly seen aslant, needs a little more than it had, or a palm far off is a bare pole)
const FULLER = [1, 1.05, 1.12, 1.2, 1.25];
async function shrink(t, tiles) {
    let { data: S, width: w, height: h } = t.image, A = new Uint8Array(w * h); for (let i = 0; i < A.length; i++) A[i] = S[i * 4 + 3];
    const span = (r, w, h) => [Math.round(r[0] * w), Math.round(r[1] * h), Math.round((r[0] + r[2]) * w), Math.round((r[1] + r[3]) * h)];
    const full = tiles.map((r) => { const [x0, y0, x1, y1] = span(r, w, h); let n = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (A[y * w + x] > 127) n++; return n / Math.max(1, (x1 - x0) * (y1 - y0)); });
    const out = [t.image], hist = new Uint32Array(256), full0 = h / w;
    for (let level = 1; w > 1 || h > 1; level++) {
        const W = Math.max(1, w >> 1), H = Math.max(1, h >> 1), D = new Uint8Array(W * H * 4), B = new Uint8Array(W * H), dx = w > 1 ? 1 : 0, dy = h > 1 ? w : 0;
        for (let y = 0; y < H; y++) {
            for (let x = 0, o = y * W, i = y * 2 * w; x < W; x++, o++, i += 2) {
                const a = i * 4, b = (i + dx) * 4, c = (i + dy) * 4, d = (i + dx + dy) * 4;
                for (let k = 0; k < 3; k++) D[o * 4 + k] = Math.sqrt((S[a + k] * S[a + k] + S[b + k] * S[b + k] + S[c + k] * S[c + k] + S[d + k] * S[d + k]) / 4);
                D[o * 4 + 3] = B[o] = (A[i] + A[i + dx] + A[i + dy] + A[i + dx + dy] + 2) >> 2;
            }
            if ((y & 255) === 255) await breathe();
        }
        tiles.forEach((r, j) => {
            const [x0, y0, x1, y1] = span(r, W, H), n = (x1 - x0) * (y1 - y0); if (n < 24) return;          // (too small to have an outline)
            hist.fill(0); for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) hist[B[y * W + x]]++;
            const want = Math.min(0.97, full[j] * (r[3] * full0 > r[2] * 2 ? 1.35 : 1) * FULLER[Math.min(level, FULLER.length - 1)]) * n * 255; let lo = 1, hi = 6;
            for (let q = 0; q < 12; q++) { const k = (lo + hi) / 2; let sum = 0; for (let v = 1; v < 256; v++) sum += hist[v] * Math.min(255, v * k); if (sum < want) lo = k; else hi = k; }
            for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) D[(y * W + x) * 4 + 3] = Math.min(255, B[y * W + x] * lo);
        });
        out.push({ data: D, width: W, height: H }); S = D; A = B; w = W; h = H;
    }
    t.mipmaps = out; t.generateMipmaps = false; t.needsUpdate = true;
}

// ---- shapes ----------------------------------------------------------------------
const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
// a surface's own axes (along its picture, up its picture, out of it) as one rotation: four small numbers a corner
const axes = (t, b, n) => {
    const m00 = t[0], m10 = t[1], m20 = t[2], m01 = b[0], m11 = b[1], m21 = b[2], m02 = n[0], m12 = n[1], m22 = n[2], tr = m00 + m11 + m22; let s, q;
    if (tr > 0) { s = Math.sqrt(tr + 1) * 2; q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4]; }
    else if (m00 > m11 && m00 > m22) { s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
    else if (m11 > m22) { s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s]; }
    else { s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s]; }
    return q;
};
const attr = (g, name, a, n, normalized) => g.setAttribute(name, new THREE.BufferAttribute(a, n, normalized));

// thin: of how many sprays one is kept in a tree's middle weight
function shapes(raw, thin) {
    const u32 = new Uint32Array(raw, 0, 2); if (u32[0] !== 0x504c4e54) throw new Error('not plants');
    const head = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 8, u32[1]))), at = 8 + u32[1];
    const get = (T, o, n) => new T(raw, at + o, n);
    // each photographed spray's card, with the axes of its surface worked out once
    const cards = head.sprites.map((s) => s.cards.map((c) => {
        const n = c.p.length / 3, rows = n / 3 - 1, P = (r, k) => [c.p[(r * 3 + k) * 3], c.p[(r * 3 + k) * 3 + 1], c.p[(r * 3 + k) * 3 + 2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], q = [];
        for (let r = 0; r <= rows; r++) for (let k = 0; k < 3; k++) { const t = norm(sub(P(r, Math.min(2, k + 1)), P(r, Math.max(0, k - 1)))), up = sub(P(Math.min(rows, r + 1), k), P(Math.max(0, r - 1), k)), nn = norm(cross(t, up)); q.push(axes(t, cross(nn, t), nn)); }
        const top = c.p[(n - 1) * 3 + 1] || 1; return { n, rows, p: c.p, uv: c.uv, q, top };
    }));
    // (and once more as nothing but its four corners)
    for (const s of cards) { const c = s[1], pick = (a, w) => [0, 2, 3, 5].flatMap((k) => a.slice(k * w, k * w + w)); s.push({ n: 4, rows: 0, p: pick(c.p, 3), uv: pick(c.uv, 2), q: pick(c.q, 1), top: c.top }); }
    const plants = {};
    for (const [name, H] of Object.entries(head.plants)) {
        // A fir's sprays are photographed lying flat, and flat they lie along its boughs: from the side one sees shelves.
        // Each is turned about its own stem, some one way and some the other, as twigs grow all round a bough.
        const roll = /fir|young|spruce|giant|shore/.test(name) ? 1.8 : 0;
        const weight = (L, every = 1) => {
            const out = { leaf: null, wood: null, tris: 0 }, x = H.x / 32767, C = H.c, E = H.e;
            const flat = L.cards && !L.cards.rows, nC = L.cards ? Math.floor(L.cards.n / every) : 0, vC = flat ? 4 : L.cards ? (L.cards.rows + 1) * 3 : 0, nL = L.leaf ? L.leaf.v : 0, V = nC * vC + nL, I = nC * (flat ? 6 : L.cards ? L.cards.rows * 12 : 0) + (L.leaf ? L.leaf.n : 0);
            if (V) {
                const p = new Float32Array(V * 3), f = new Int8Array(V * 4), uv = new Uint16Array(V * 2), a = new Uint8Array(V * 4), cr = new Int8Array(V * 4), ix = V > 65535 ? new Uint32Array(I) : new Uint16Array(I); let v = 0, i = 0;
                if (nC) {
                    const c = L.cards, cp = get(Int16Array, c.p, c.n * 3), cq = get(Int8Array, c.q, c.n * 4), cs = get(Uint16Array, c.s, c.n), ck = get(Uint8Array, c.k, c.n), ca = get(Uint8Array, c.a, c.n * 2), wide = every > 1 ? every ** 0.42 : 1;
                    for (let j = 0, end = nC * every; j < end; j += every) {
                        const K = cards[ck[j]][2 - c.rows], s = cs[j] / 65535 * c.sm * wide; let q = [cq[j * 4] / 127, cq[j * 4 + 1] / 127, cq[j * 4 + 2] / 127, cq[j * 4 + 3] / 127], ql = Math.hypot(...q) || 1; for (let k = 0; k < 4; k++) q[k] /= ql;
                        if (roll) { const t = (((j * 0.7548777 + 0.31) % 1) - 0.5) * roll; q = qmul(q, [0, Math.sin(t / 2), 0, Math.cos(t / 2)]); }
                        const v0 = v, ph = (j * 97) % 256;
                        for (let k = 0; k < K.n; k++, v++) {
                            const lx = K.p[k * 3] * s, ly = K.p[k * 3 + 1] * s, lz = K.p[k * 3 + 2] * s, tx = 2 * (q[1] * lz - q[2] * ly), ty = 2 * (q[2] * lx - q[0] * lz), tz = 2 * (q[0] * ly - q[1] * lx);
                            p[v * 3] = cp[j * 3] * x + lx + q[3] * tx + q[1] * tz - q[2] * ty; p[v * 3 + 1] = cp[j * 3 + 1] * x + ly + q[3] * ty + q[2] * tx - q[0] * tz; p[v * 3 + 2] = cp[j * 3 + 2] * x + lz + q[3] * tz + q[0] * ty - q[1] * tx;
                            const w = qmul(q, K.q[k]); for (let m = 0; m < 4; m++) f[v * 4 + m] = Math.round(w[m] * 127);
                            uv[v * 2] = K.uv[k * 2] * 65535; uv[v * 2 + 1] = K.uv[k * 2 + 1] * 65535;
                            a[v * 4] = ca[j * 2]; a[v * 4 + 1] = ca[j * 2 + 1]; a[v * 4 + 2] = Math.max(0, Math.min(1, K.p[k * 3 + 1] / K.top)) * 255; a[v * 4 + 3] = ph;
                        }
                        if (flat) { for (const e of [0, 1, 2, 1, 3, 2]) ix[i++] = v0 + e; }
                        for (let r = 0; r < c.rows; r++) for (let k = 0; k < 2; k++) { const e = v0 + r * 3 + k; ix[i++] = e; ix[i++] = e + 1; ix[i++] = e + 3; ix[i++] = e + 1; ix[i++] = e + 4; ix[i++] = e + 3; }
                    }
                }
                if (nL) {
                    const c = L.leaf, cp = get(Int16Array, c.p, nL * 3), cf = get(Int8Array, c.f, nL * 6), cu = get(Uint16Array, c.uv, nL * 2), ca = get(Uint8Array, c.a, nL * 3), ci = get(Uint16Array, c.i, c.n), v0 = v;
                    for (let k = 0; k < nL; k++, v++) {
                        for (let m = 0; m < 3; m++) p[v * 3 + m] = cp[k * 3 + m] * x;
                        const n = norm([cf[k * 6], cf[k * 6 + 1], cf[k * 6 + 2]]), t0 = [cf[k * 6 + 3], cf[k * 6 + 4], cf[k * 6 + 5]], d = n[0] * t0[0] + n[1] * t0[1] + n[2] * t0[2], t = norm([t0[0] - n[0] * d, t0[1] - n[1] * d, t0[2] - n[2] * d]), w = axes(t, cross(n, t), n);
                        for (let m = 0; m < 4; m++) f[v * 4 + m] = Math.round(w[m] * 127);
                        uv[v * 2] = cu[k * 2]; uv[v * 2 + 1] = cu[k * 2 + 1]; a[v * 4] = ca[k * 3]; a[v * 4 + 1] = ca[k * 3 + 1]; a[v * 4 + 2] = ca[k * 3 + 1]; a[v * 4 + 3] = ca[k * 3 + 2];
                    }
                    for (let k = 0; k < c.n; k++) ix[i++] = ci[k] + v0;
                }
                for (let k = 0; k < V; k++) { const n = norm([(p[k * 3] - C[0]) / E[0], (p[k * 3 + 1] - C[1]) / E[1], (p[k * 3 + 2] - C[2]) / E[2]]); for (let m = 0; m < 3; m++) cr[k * 4 + m] = n[m] * 127; }
                const g = new THREE.BufferGeometry(); attr(g, 'position', p, 3); attr(g, 'frame', f, 4, true); attr(g, 'uv', uv, 2, true); attr(g, 'aux', a, 4, true); attr(g, 'crown', cr, 4, true); g.setIndex(new THREE.BufferAttribute(ix, 1)); out.leaf = g; out.tris += I / 3;
            }
            if (L.wood) {
                const c = L.wood, n = c.v, cp = get(Int16Array, c.p, n * 3), cf = get(Int8Array, c.f, n * 3), cu = get(Int16Array, c.uv, n * 2), ca = get(Uint8Array, c.a, n * 2);
                const p = new Float32Array(n * 3), f = new Int8Array(n * 4), uv = new Float32Array(n * 2), a = new Uint8Array(n * 4);
                for (let k = 0; k < n; k++) { for (let m = 0; m < 3; m++) { p[k * 3 + m] = cp[k * 3 + m] * x; f[k * 4 + m] = cf[k * 3 + m]; } uv[k * 2] = cu[k * 2] / 32767 * c.um; uv[k * 2 + 1] = cu[k * 2 + 1] / 32767 * c.um; a[k * 4] = ca[k * 2]; a[k * 4 + 1] = ca[k * 2 + 1]; a[k * 4 + 2] = H.bark; }
                const g = new THREE.BufferGeometry(); attr(g, 'position', p, 3); attr(g, 'frame', f, 4, true); attr(g, 'uv', uv, 2); attr(g, 'aux', a, 4, true); g.setIndex(new THREE.BufferAttribute(get(Uint16Array, c.i, c.n).slice(), 1)); out.wood = g; out.tris += c.n / 3;
            }
            return out;
        };
        // A tree from fifty metres off has every spray it has close by, each on two triangles instead of eight. Fewer and
        // larger ones cost as much, and are sheets of cloth on a pole: those are only good enough to throw a shadow.
        // (The same for shrubs and young firs; those are drawn a long way off as well, with one spray in four.)
        const L0 = H.lods[0], whole = (every, wood) => weight({ cards: { ...L0.cards, rows: 0 }, wood: H.lods[wood].wood }, every), many = L0.cards && L0.cards.n > 60;
        plants[name] = { name, h: H.h, r: H.r, lods: H.lods.map((L) => weight(L)), mid: many ? whole(thin, 1) : null, few: many && H.h < 7 ? whole(4, 2) : null };
    }
    return { plants, tiles: head.tiles };
}

// size: 1 the full atlas, 0.5 the phones', 0 nothing at all
export async function loadPlants({ base = '/assets/island/plants/', size = 1, aniso = 4 } = {}) {
    if (!size || typeof document === 'undefined' || typeof DecompressionStream === 'undefined') return null;
    // one dropped connection should not cost the visitor the whole forest: whatever fails is asked for once more
    const again = (get) => get().catch(() => new Promise((r) => { setTimeout(r, 400); }).then(get));
    const file = () => fetch(`${base}plants.bin?v=${VERSION}`).then((r) => { if (!r.ok) throw new Error('no plants'); return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); });
    const [raw, tex] = await late(Promise.all([again(file), again(() => textures(base, size < 1 ? '-s' : '', aniso))]), 25000);
    const { plants, tiles } = shapes(raw, size < 1 ? 2 : 1); await shrink(tex.leaves, tiles);
    return { tex, plants };
}
