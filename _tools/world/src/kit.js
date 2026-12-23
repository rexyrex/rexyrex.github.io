// What the man-made things and the special ones are made of: seven surfaces photographed from the real thing
// (rock, bark, weathered wood, moss, earth, a lava crust), the sawn face of a tree, and two scanned objects, a
// sea rock and a log. assets/props/ holds the scripts that make the files; they are kept in /assets/island/props/.
// As with the photographs (photos.js) they are an improvement and never a requirement: when one is missing or
// slow there is no kit at all, and every maker of things falls back on the painted noise it is handed anyway.
import * as THREE from 'three/webgpu';
import { getFile, getImage } from './fetch.js';
import { texture, vec2, vec3, vec4, int, mix, abs, normalize, dot, saturate, cameraViewMatrix } from 'three/tsl';

const VERSION = 1;
export const LICHEN = 0, ROCK = 1, BARK = 2, WOOD = 3, MOSS = 4, EARTH = 5, CRUST = 6;
// (each one's average colour: what a picture is divided by when only its pattern is wanted)
const MEAN = [[0.142, 0.136, 0.089], [0.215, 0.135, 0.078], [0.09, 0.074, 0.044], [0.05, 0.036, 0.018], [0.087, 0.094, 0.01], [0.208, 0.157, 0.107], [0.257, 0.041, 0.387]];

const fetchImage = (url, ms) => new Promise((resolve, reject) => {
    const img = new Image(); img.decoding = 'async';
    img.onload = () => { (img.decode ? img.decode().catch(() => {}) : Promise.resolve()).then(() => resolve(img)); };
    setTimeout(() => reject(new Error(url)), ms); getImage(img, url, () => reject(new Error(url)));
});
const canvasOf = () => { const c = document.createElement('canvas'); return c.getContext('2d', { willReadFrequently: true }); };
const cut = (x, img, sx, sy, w, h) => { x.canvas.width = w; x.canvas.height = h; x.drawImage(img, sx, sy, w, h, 0, 0, w, h); return x.getImageData(0, 0, w, h).data; };
const finish = (tex, srgb, repeat) => {
    tex.format = THREE.RGBAFormat; tex.type = THREE.UnsignedByteType; tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping; tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true; tex.anisotropy = 8; tex.needsUpdate = true; return tex;
};
// a square of a sheet whose other sheet holds grey pictures side by side: colour + the last of them as alpha,
// and the first two (or three) as the channels of a second picture
const pack = (x, C, N, y, s, planes, outC, outN, at) => {
    const c = cut(x, C, 0, y, s, s), n = cut(x, N, 0, y, s * 3, s);
    for (let j = 0, o = at; j < s; j++) for (let i = 0; i < s; i++, o += 4) {
        const k = (j * s + i) * 4, r = (j * s * 3 + i) * 4, g = r + s * 4, b = g + s * 4;
        outC[o] = c[k]; outC[o + 1] = c[k + 1]; outC[o + 2] = c[k + 2]; outC[o + 3] = planes === 3 ? n[b] : 255;
        outN[o] = n[r]; outN[o + 1] = n[g]; outN[o + 2] = planes === 2 ? 128 : n[b]; outN[o + 3] = 255;
    }
};

// The camp fire, filmed: 96 moments of a flame that was worked out as burning gas (assets/props/flame.py), one second
// of them being thirty, side by side on a sheet. What is kept is how much glowing soot a line of sight goes through.
export const FLAME = { cols: 12, rows: 8, wide: 1.5, tall: 2.06 };
export async function loadFlame({ base = '/assets/island/props/', size = 768 } = {}) {
    if (!size || typeof document === 'undefined') return null;
    const img = await fetchImage(`${base}flame-${size >= 768 ? 2 : 1}.webp?v=${VERSION}`, 20000), w = img.naturalWidth, h = img.naturalHeight;
    if (!w || !h) return null;
    const d = cut(canvasOf(), img, 0, 0, w, h), o = new Uint8Array(w * h); for (let i = 0; i < o.length; i++) o[i] = d[i * 4];
    const t = new THREE.DataTexture(o, w, h, THREE.RedFormat, THREE.UnsignedByteType); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.unpackAlignment = 1; t.needsUpdate = true;
    return t;
}

// base: where the files are; size: 768 (large machines), 384 (phones), 0 (no kit)
export async function loadKit({ base = '/assets/island/props/', size = 768 } = {}) {
    if (!size || typeof document === 'undefined') return null;
    const q = '?v=' + VERSION, lod = size >= 768 ? 2 : 1, S = lod === 2 ? 768 : 384, T = lod === 2 ? 1024 : 512, L = MEAN.length;
    try {
        const [tc, tn, sc, sn, bin, land] = await Promise.all([
            fetchImage(`${base}tiles-${S}.webp${q}`, 20000), fetchImage(`${base}tiles-${S}-n.webp${q}`, 20000),
            fetchImage(`${base}scans-${lod}.webp${q}`, 20000), fetchImage(`${base}scans-${lod}-n.webp${q}`, 20000),
            getFile(`${base}scans-${lod}.bin${q}`).then((r) => { if (!r.ok) throw new Error('scans'); return r.arrayBuffer(); }),
            fetchImage(`${base}around.webp${q}`, 20000).catch(() => null),
        ]);
        if (tc.naturalWidth !== S || tn.naturalWidth !== S * 3 || tc.naturalHeight !== S * L || tn.naturalHeight !== S * L || sc.naturalWidth !== T || sn.naturalWidth !== T * 3) return null;
        const x = canvasOf(), n4 = S * S * 4, cd = new Uint8Array(n4 * L), nd = new Uint8Array(n4 * L);
        for (let i = 0; i < L; i++) pack(x, tc, tn, i * S, S, 3, cd, nd, i * n4);
        const tilesC = finish(new THREE.DataArrayTexture(cd, S, S, L), true, true), tilesN = finish(new THREE.DataArrayTexture(nd, S, S, L), false, true);
        const square = (y, s, planes) => {
            const c = new Uint8Array(s * s * 4), n = new Uint8Array(s * s * 4), xx = x;
            // (the log's square is half the sheet wide, its three grey pictures still one square apart)
            pack(xx, sc, sn, y, s, planes, c, n, 0);
            return { c: finish(new THREE.DataTexture(c, s, s), true, false), n: finish(new THREE.DataTexture(n, s, s), false, false) };
        };
        // the meshes: see pack.py
        const dv = new DataView(bin), len = dv.getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(bin, 4, len))), start = 4 + len;
        const mesh = (name) => {
            const h = head.find((m) => m.name === name), v = new Uint16Array(bin.slice(start + h.at, start + h.at + h.verts * 10)), ix = new Uint16Array(bin.slice(start + h.at + h.verts * 10, start + h.at + h.verts * 10 + h.index * 2));
            const p = new Float32Array(h.verts * 3), uvs = new Float32Array(h.verts * 2);
            for (let i = 0; i < h.verts; i++) {
                for (let k = 0; k < 3; k++) p[i * 3 + k] = h.lo[k] + (v[i * 5 + k] / 65535) * (h.hi[k] - h.lo[k]);
                uvs[i * 2] = v[i * 5 + 3] / 65535; uvs[i * 2 + 1] = v[i * 5 + 4] / 65535;
            }
            const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2)); g.setIndex(new THREE.BufferAttribute(ix, 1));
            g.computeVertexNormals(); return g;
        };
        // (the land round the roadster's bend, in every direction: see around.js)
        let around = null;
        if (land && land.naturalWidth) { const w = land.naturalWidth, h = land.naturalHeight; around = finish(new THREE.DataTexture(new Uint8Array(cut(x, land, 0, 0, w, h).buffer), w, h), true, true); around.wrapT = THREE.ClampToEdgeWrapping; }
        const kit = {
            lod, tilesC, tilesN, around,
            rock: { geometry: mesh('rock'), ...square(0, T, 3) }, sawn: square(T, T, 2), log: { geometry: mesh('log'), ...square(T * 2, T / 2, 3) },
            // how high a surface stands at (u, v), 0 to 1: for making its larger bumps real
            height(layer, u, v) { const i = Math.floor((u - Math.floor(u)) * S) % S, j = Math.floor((v - Math.floor(v)) * S) % S; return cd[(layer * S * S + j * S + i) * 4 + 3] / 255; },
        };
        return kit;
    } catch (e) { return null; }
}

// ---- reading a surface ---------------------------------------------------------------------------------
// Every reader gives { rgb, h, bend }: colour, height (0 to 1), and by how much the surface leans away from flat,
// as a vector to add to the normal in the space `p` is measured in. Without a kit the same readers give the
// painted noise in the surface's average colour, so nobody who calls them has to know which it is.
const BIAS = -0.7;          // (frames are gathered over time wherever there is a kit: the pictures can be read a little sharp)
export const pattern = (rgb, layer) => rgb.div(vec3(...MEAN[layer]));
export function surfaces(kit, rockTex) {
    const C = (layer, at) => (kit ? texture(kit.tilesC, at).depth(int(layer)).bias(BIAS) : null);
    const N = (layer, at) => texture(kit.tilesN, at).depth(int(layer)).bias(BIAS).rg.mul(2).sub(1);
    // one flat reading: xy = lean, plus colour and height
    const flat = (layer, at) => {
        if (kit) { const c = C(layer, at); return { c, b: N(layer, at) }; }
        // (what grew has a grain: the noise is drawn out along it)
        const r = texture(rockTex, layer === BARK || layer === WOOD ? at.mul(vec2(1.5, 0.2)) : at.mul(0.6)); return { c: vec4(vec3(...MEAN[layer]).mul(mix(0.45, 1.5, r.b)), r.b), b: r.rg.mul(2).sub(1).mul(0.7) };
    };
    return {
        kit,
        // laid on from three sides, for things with no wrapping of their own. `n` decides how much of each side shows
        around(layer, p, n, scale, sharp = 5) {
            const w0 = abs(n).pow(sharp), w = w0.div(dot(w0, vec3(1, 1, 1)).max(1e-4)), q = p.mul(scale);
            const X = flat(layer, vec2(q.z, q.y)), Y = flat(layer, vec2(q.x, q.z).add(0.37)), Z = flat(layer, vec2(q.x, q.y).add(0.71));
            const c = X.c.mul(w.x).add(Y.c.mul(w.y)).add(Z.c.mul(w.z));
            return { rgb: c.rgb, h: c.a, bend: vec3(0, X.b.y, X.b.x).mul(w.x).add(vec3(Y.b.x, 0, Y.b.y).mul(w.y)).add(vec3(Z.b.x, Z.b.y, 0).mul(w.z)) };
        },
        // laid flat, from above
        above(layer, xz, scale) { const q = flat(layer, xz.mul(scale)); return { rgb: q.c.rgb, h: q.c.a, bend: vec3(q.b.x, 0, q.b.y) }; },
        // along a wrapping of its own: `at` in repeats, `U` and `V` the ways its two directions run
        along(layer, at, U, V) { const q = flat(layer, at); return { rgb: q.c.rgb, h: q.c.a, bend: U.mul(q.b.x).add(V.mul(q.b.y)) }; },
    };
}
// one surface over another where k is 1, the higher grain of the two winning where they meet
export const over = (a, b, k, soft = 0.25) => {
    const t = saturate(k.mul(1 + 2 * soft).sub(soft + 0.5).add(b.h.sub(a.h).mul(0.6).mul(k.mul(k.oneMinus()).mul(4))).div(soft * 2).add(0.5));
    return { rgb: mix(a.rgb, b.rgb, t), h: mix(a.h, b.h, t), bend: mix(a.bend, b.bend, t), t };
};
export const bent = (n, bend, k = 1) => normalize(n.add(bend.mul(k)));
export const toView = (n) => n.transformDirection(cameraViewMatrix);
