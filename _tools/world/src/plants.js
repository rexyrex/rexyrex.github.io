// The scanned plants, as files: an atlas of leaves, a stack of barks and one packed file of shapes (all made by
// _tools/world/assets, kept in /assets/island/plants/). Loaded while the island is being raised.
// They are an improvement, never a requirement: if anything is missing, slow or undecodable the result is null
// and flora.js grows the plants it can draw by itself.
import * as THREE from 'three/webgpu';
import { getFile } from './fetch.js';

const VERSION = 3, SHAPES = 5;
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

// A scan's colours are taken in even light, so that the light can be put in later; but what lies between two needles is a
// tenth of a millimetre deep and no light in a game ever finds it. Without it a spray of fir is one flat green, and a
// crown of them dabs of paint. So it is drawn into the colours once: dark along the twig, where needles stand thick,
// dark in whatever the scan says is hidden, light at the tips. (As bright on the whole as before.)
// [how dark where it is thickest, how light at the tips, how much of the scan's own shade, red, blue]
const CARVED = [[/^(spray|firbough)/, [0.28, 1.8, 1.5, 0.95, 1.1]], [/^(ash|laurel)/, [0.42, 1.4, 1.7, 0.96, 1.05]], [/^(palm|treefern|cycad)/, [0.55, 1.3, 0.9, 1, 1]], [/^tuft/, [0.6, 1.3, 1.1, 1, 1]], [/^/, [0.75, 1.15, 0.8, 1, 1]]];
async function carve(L, w, h, R, tiles, names) {
    // how thick the leaves stand round about: the outline, averaged over squares an eighth of an inch across
    const G = 512, c = w / G, gh = h / c, T = new Float32Array(G * gh); for (let y = 0; y < h; y++) for (let x = 0, o = y * w * 4 + 3, r = Math.floor(y / c) * G; x < w; x++, o += 4) T[r + Math.floor(x / c)] += L[o]; for (let i = 0; i < T.length; i++) T[i] /= c * c * 255;
    await breathe();
    const lin = new Float32Array(256), out = new Uint8Array(4097); for (let i = 0; i < 256; i++) lin[i] = (i / 255) ** 2.2; for (let i = 0; i <= 4096; i++) out[i] = Math.round((i / 4096) ** (1 / 2.2) * 255);
    for (let j = 0; j < tiles.length; j++) {
        const r = tiles[j], x0 = Math.round(r[0] * w), y0 = Math.round(r[1] * h), x1 = Math.round((r[0] + r[2]) * w), y1 = Math.round((r[1] + r[3]) * h), [lo, hi, own, red, blue] = CARVED.find((q) => q[0].test(names[j] || ''))[1], turf = /^tuft/.test(names[j] || '');
        const shade = Float32Array.from({ length: 256 }, (_, i) => (i / 255) ** own), at = (x, y) => {
            const gx = Math.max(0, Math.min(G - 1.001, (x + 0.5) / c - 0.5)), gy = Math.max(0, Math.min(gh - 1.001, (y + 0.5) / c - 0.5)), ix = gx | 0, iy = gy | 0, fx = gx - ix, fy = gy - iy, o = iy * G + ix, thick = (T[o] * (1 - fx) + T[o + 1] * fx) * (1 - fy) + (T[o + G] * (1 - fx) + T[o + G + 1] * fx) * fy;
            let e = Math.max(0, Math.min(1, (0.85 - thick) / 0.6)); if (turf) e = e * 0.4 + 0.6 * Math.min(1, (y1 - y) / (y1 - y0) * 1.5); e = e * e * (3 - 2 * e);
            return (lo + (hi - lo) * e) * shade[R[((y >> 1) * (w >> 1) + (x >> 1)) * 4 + 2]];
        };
        let was = 0, is = 0; for (let y = y0; y < y1; y += 5) for (let x = x0; x < x1; x += 5) { const o = (y * w + x) * 4; if (L[o + 3] > 127) { const g = lin[L[o + 1]]; was += g; is += g * at(x, y); } }
        const k = is > 0 ? Math.min(3, was / is) * 4096 : 4096;
        // (The scan's own shade is a picture of half the size, and how thick the leaves stand changes over a dozen pixels:
        // once for every four of them is as good as for each, and takes a third of the time.)
        const row = new Float32Array(x1 + 2);
        for (let y = y0; y < y1; y++) {
            if (y === y0 || !(y & 1)) for (let x = x0 & ~1; x < x1; x += 2) row[x] = row[x + 1] = at(x + 0.5, (y & ~1) + 0.5) * k;
            for (let x = x0, o = (y * w + x0) * 4; x < x1; x++, o += 4) { const q = row[x], a = lin[L[o]] * q * red, b = lin[L[o + 1]] * q, c2 = lin[L[o + 2]] * q * blue; L[o] = out[a > 4096 ? 4096 : a | 0]; L[o + 1] = out[b > 4096 ? 4096 : b | 0]; L[o + 2] = out[c2 > 4096 ? 4096 : c2 | 0]; }
            if ((y & 127) === 127) await breathe();
        }
    }
}

// The smaller sizes of a picture. An average of needles and the dark between them is neither, and four sizes down, which
// is what one sees at thirty paces, nothing is left of either. So at every size what differs from its surroundings is
// made to differ more, as a photograph is sharpened after it has been made smaller: light tips, dark twigs and a
// ragged outline, as large as they have to be to be seen at that distance.
async function sizes(image, crisp) {
    let { data: S, width: w, height: h } = image; const plain = [];
    while (w > 1 || h > 1) {
        const W = Math.max(1, w >> 1), H = Math.max(1, h >> 1), D = new Uint8Array(W * H * 4), dx = w > 1 ? 4 : 0, dy = h > 1 ? w * 4 : 0;
        for (let y = 0; y < H; y++) {
            for (let x = 0, o = y * W * 4, i = y * 2 * w * 4; x < W; x++, o += 4, i += 8) for (let k = 0; k < 4; k++) D[o + k] = (S[i + k] + S[i + dx + k] + S[i + dy + k] + S[i + dx + dy + k] + 2) >> 2;
            if ((y & 255) === 255) await breathe();
        }
        plain.push({ data: D, width: W, height: H }); S = D; w = W; h = H;
    }
    const out = [image];
    for (let l = 0; l < plain.length; l++) {
        const { data: P, width: W, height: H } = plain[l], up = plain[l + 1]; if (!up || W < 8 || H < 8) { out.push(plain[l]); continue; }
        const D = new Uint8Array(P.length), U = up.data, uw = up.width, uh = up.height;
        for (let y = 0; y < H; y++) {
            const a = Math.min(uh - 1, y >> 1) * uw, b = Math.max(0, Math.min(uh - 1, (y >> 1) + (y & 1 ? 1 : -1))) * uw;
            for (let x = 0, o = y * W * 4; x < W; x++, o += 4) {
                const c = x >> 1, d = Math.max(0, Math.min(uw - 1, c + (x & 1 ? 1 : -1))), i = (a + c) * 4, j = (a + d) * 4, m = (b + c) * 4, n = (b + d) * 4;
                for (let k = 0; k < 4; k++) { const v = P[o + k] * (1 + crisp[k]) - (U[i + k] * 9 + U[j + k] * 3 + U[m + k] * 3 + U[n + k]) * crisp[k] / 16; D[o + k] = v < 0 ? 0 : v > 255 ? 255 : v; }
            }
            if ((y & 255) === 255) await breathe();
        }
        out.push({ data: D, width: W, height: H });
    }
    return out;
}
const span = (r, w, h) => [Math.round(r[0] * w), Math.round(r[1] * h), Math.round((r[0] + r[2]) * w), Math.round((r[1] + r[3]) * h)];
// How much of a pixel is leaf is how often it is drawn as leaf (see `dress` in grove.js). A spray that is half needles and
// half air would be a veil, half there everywhere, where a real one has a dozen more behind it: so each picture is made a
// little fuller from size to size, and every bit of it made to be leaf or air rather than something of both, as much of
// the one as before: a frond that is half there all over is a pane of dirty glass. (A frond, long and narrow and mostly seen aslant, needs a little more than it had, or a
// palm far off is a bare pole.)
const FULLER = [1, 1.05, 1.12, 1.2, 1.25];
async function shrink(t, tiles) {
    const { data: S, width: w, height: h } = t.image, hist = new Uint32Array(256), full0 = h / w;
    const full = tiles.map((r) => { const [x0, y0, x1, y1] = span(r, w, h); let n = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (S[(y * w + x) * 4 + 3] > 127) n++; return n / Math.max(1, (x1 - x0) * (y1 - y0)); });
    const out = await sizes(t.image, [0.9, 0.9, 0.9, 0.8]);
    out.forEach(({ data: D, width: W, height: H }, level) => level && tiles.forEach((r, j) => {
        const [x0, y0, x1, y1] = span(r, W, H), n = (x1 - x0) * (y1 - y0); if (n < 24) return;          // (too small to have an outline)
        hist.fill(0); for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) hist[D[(y * W + x) * 4 + 3]]++;
        const want = Math.min(0.97, full[j] * (r[3] * full0 > r[2] * 2 ? 1.35 : 1) * FULLER[Math.min(level, FULLER.length - 1)]) * n * 255; let lo = -255, hi = 255;
        const firm = 1 + 0.4 * Math.min(level, 4), leaf = (v, k) => v < 6 ? 0 : Math.max(0, Math.min(255, (v - 127) * firm + 127 + k));
        for (let q = 0; q < 12; q++) { const k = (lo + hi) / 2; let sum = 0; for (let v = 6; v < 256; v++) sum += hist[v] * leaf(v, k); if (sum < want) lo = k; else hi = k; }
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const o = (y * W + x) * 4 + 3; D[o] = leaf(D[o], lo); }
    }));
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
        // (The more so in a broad crown, whose sprays are as long as a man: seen from the side, all level, they were streaks.)
        const roll = /fir|young|spruce|giant|shore/.test(name) ? 1.8 : /ash|laurel|gnarl/.test(name) ? 2.6 : 0;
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
    // (which picture is of what: a spray's card lies on it)
    const names = head.tiles.map((r) => { const s = head.sprites.find((s) => { const uv = s.cards[0].uv, n = uv.length / 2; let x = 0, y = 0; for (let k = 0; k < n; k++) { x += uv[k * 2] / n; y += uv[k * 2 + 1] / n; } return x > r[0] && x < r[0] + r[2] && y > r[1] && y < r[1] + r[3]; }); return s ? s.name : ''; });
    return { plants, tiles: head.tiles, names };
}

// size: 1 the full atlas, 0.5 the phones', 0 nothing at all
export async function loadPlants({ base = '/assets/island/plants/', size = 1, aniso = 4 } = {}) {
    if (!size || typeof document === 'undefined' || typeof DecompressionStream === 'undefined') return null;
    // one dropped connection should not cost the visitor the whole forest: whatever fails is asked for once more
    const again = (get) => get().catch(() => new Promise((r) => { setTimeout(r, 400); }).then(get));
    const file = () => getFile(`${base}plants.bin?v=${SHAPES}`).then((r) => { if (!r.ok) throw new Error('no plants'); return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); });
    const [raw, tex] = await late(Promise.all([again(file), again(() => textures(base, size < 1 ? '-s' : '', aniso))]), 25000);
    const { plants, tiles, names } = shapes(raw, size < 1 ? 2 : 1), { data, width, height } = tex.leaves.image; await carve(data, width, height, tex.relief.image.data, tiles, names); await shrink(tex.leaves, tiles);
    // (a needle's own slope as well: averaged, a spray is a sheet of card, and all of it shines or none)
    tex.relief.mipmaps = await sizes(tex.relief.image, [1.1, 1.1, 0.8, 0]); tex.relief.generateMipmaps = false;
    return { tex, plants };
}
