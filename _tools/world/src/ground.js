// The scanned ground: ten materials (leaf litter, soil, grass, gravel, sand, mud, pebbles, and three kinds
// of rock), each photographed and measured, laid on the island by ground shaders. Two texture arrays hold
// them all: colour with height, and slope with roughness and occlusion. The files are made by
// assets/ground.py from CC0 scans. As with every picture here they are an improvement and never a
// requirement: if they do not come, `loadGround` gives null and the ground is painted (painted.js).
import * as THREE from 'three/webgpu';
import {
    Fn, texture, vec2, vec3, vec4, float, floor, fract, sin, cos, dot, pow, max, step, mix, int, abs, dFdx, dFdy, interleavedGradientNoise, screenCoordinate, specularColor, specularColorBlended, specularF90,
} from 'three/tsl';
import { grainSeed, smoothstep } from './tsl.js';
import { getImage } from './fetch.js';

// keep in step with LAYERS in assets/ground.py
export const LAYER = { litter: 0, soil: 1, grass: 2, gravel: 3, sand: 4, mud: 5, pebbles: 6, rock: 7, strata: 8, basalt: 9 };
export const LAYERS = 10;
const VERSION = 3;

export const fetchImage = (url, ms) => new Promise((resolve) => {
    const img = new Image(); let done = false;
    const end = (v) => { if (!done) { done = true; resolve(v); } };
    img.decoding = 'async';
    img.onload = () => { (img.decode ? img.decode().catch(() => {}) : Promise.resolve()).then(() => end(img)); };
    setTimeout(() => end(null), ms);
    getImage(img, url, () => end(null));
});

export const arrayTexture = (data, s, layers, srgb, aniso) => {
    const t = new THREE.DataArrayTexture(data, s, s, layers);
    t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = aniso;
    t.needsUpdate = true;
    return t;
};

// size: side of one square, 1024 or 512 (0: no scans)
export async function loadGround({ base = '/assets/island/ground/', size = 1024 } = {}) {
    if (!size || typeof document === 'undefined' || typeof Image === 'undefined') return null;
    const q = '?v=' + VERSION;
    const [colorImg, dataImg] = await Promise.all([fetchImage(`${base}color-${size}.webp${q}`, 30000), fetchImage(`${base}data-${size}.webp${q}`, 30000)]);
    if (!colorImg || !dataImg || colorImg.naturalHeight !== size * LAYERS || dataImg.naturalHeight !== size * LAYERS) return null;
    try {
        const S = size, half = S / 2, quarter = S / 4, c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
        const cut = (img, sx, sy, sw, sh, w, h) => { if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } x.drawImage(img, sx, sy, sw, sh, 0, 0, w, h); return x.getImageData(0, 0, w, h).data; };
        const A = new Uint8Array(S * S * 4 * LAYERS), B = new Uint8Array(S * S * 4 * LAYERS), n = S * S, heights = [];
        x.imageSmoothingQuality = 'high';
        for (let l = 0; l < LAYERS; l++) {
            const o = l * n * 4, y = l * S;
            const col = cut(colorImg, 0, y, S, S, S, S); for (let i = 0; i < n; i++) { const k = i * 4; A[o + k] = col[k]; A[o + k + 1] = col[k + 1]; A[o + k + 2] = col[k + 2]; }
            const nx = cut(dataImg, 0, y, S, S, S, S); for (let i = 0; i < n; i++) B[o + i * 4] = nx[i * 4];
            const ny = cut(dataImg, S, y, S, S, S, S); for (let i = 0; i < n; i++) B[o + i * 4 + 1] = ny[i * 4];
            const ht = cut(dataImg, 2 * S, y, half, half, S, S); for (let i = 0; i < n; i++) A[o + i * 4 + 3] = ht[i * 4];
            const ro = cut(dataImg, 2 * S, y + half, quarter, quarter, S, S); for (let i = 0; i < n; i++) B[o + i * 4 + 2] = ro[i * 4];
            const ao = cut(dataImg, 2 * S + quarter, y + half, quarter, quarter, S, S); for (let i = 0; i < n; i++) B[o + i * 4 + 3] = ao[i * 4];
            // a small copy of each height, for the CPU: the cliffs are carved with the relief they will wear
            const H = 256, k = S / H, small = new Uint8Array(H * H);
            for (let j = 0; j < H; j++) for (let i = 0; i < H; i++) small[j * H + i] = A[o + ((j * k + (k >> 1)) * S + i * k + (k >> 1)) * 4 + 3];
            heights.push(small);
        }
        return { size: S, color: arrayTexture(A, S, LAYERS, true, 8), data: arrayTexture(B, S, LAYERS, false, 8), heights };
    } catch (e) { return null; }
}

// several unrelated values of `grain()` for one pixel: what one of them decides must not decide the next thing too
export const grainAt = (k) => interleavedGradientNoise(screenCoordinate.xy.add(grainSeed.mul(5.588238)).add(vec2(k * 41.7, k * 17.3)));

// ---- laying a square without showing that it is one ---------------------------------------------------
// The plane is cut into triangles; round each corner the square is laid with a shift (and a turn) of its own,
// and a point belongs to one of its three corners, the nearer the likelier (after Mikkelsen, "Practical
// real-time hex-tiling"). The choice is made by a grain that changes with every frame, so a single reading
// becomes the blend of all three once the frames are gathered.
//
// `spin`: 1 for ground, which has no up; 0 for rock faces. Gives (uv, cos, sin).
const hash2 = (v) => fract(sin(vec2(dot(v, vec2(127.1, 311.7)), dot(v, vec2(269.5, 183.3)))).mul(43758.5453));
export const patch = Fn(([at, r, spin]) => {
    const st = at.mul(1.55);
    const sk = vec2(st.x.sub(st.y.mul(0.57735)), st.y.mul(1.1547)).toConst();
    const base = floor(sk).toConst(), f = fract(sk).toConst(), z = float(1).sub(f.x).sub(f.y).toConst();
    const s = step(0.0, z.negate()).toConst(), s2 = s.mul(2).sub(1).toConst();
    const w = pow(max(vec3(z.negate().mul(s2), s.sub(f.y.mul(s2)), s.sub(f.x.mul(s2))), vec3(0.0)), vec3(6.0)).toConst();
    const t = r.mul(w.x.add(w.y).add(w.z)).toConst();
    const corner = t.lessThan(w.x).select(vec2(s, s), t.lessThan(w.x.add(w.y)).select(vec2(s, float(1).sub(s)), vec2(float(1).sub(s), s))).add(base).toConst();
    const h = hash2(corner).toConst(), a = h.x.mul(6.2832).mul(spin), c = cos(a).toConst(), n = sin(a).toConst();
    return vec4(at.x.mul(c).sub(at.y.mul(n)).add(h.x.mul(7.31)), at.x.mul(n).add(at.y.mul(c)).add(h.y), c, n);
});

// reads one layer at `uv`, whose own derivatives are given: the shifted coordinates jump from pixel to pixel
export const turn = (d, p) => vec2(d.x.mul(p.z).sub(d.y.mul(p.w)), d.x.mul(p.w).add(d.y.mul(p.z)));
export const readLayer = (tex, layer, p, dx, dy) => texture(tex, p.xy).depth(layer).grad(turn(dx, p), turn(dy, p));

// Turf, litter, gravel and broken stone do not shine at a low angle as a smooth sheet of the same roughness would: what one
// sees from there is the near side of every blade and stone, and the gaps between them. (With the sheet's shine a far bank
// is as pale as putty, and a wood's floor is the blue of the sky.) `rough`: the material's roughness; what is smoother keeps its shine.
export const matte = (mat, rough) => {
    mat.setupSpecular = () => {
        const k = smoothstep(0.95, 0.55, rough).toConst(), f0 = vec3(0.04).mul(k.mul(0.8).add(0.2)).toConst();
        specularColor.assign(f0); specularColorBlended.assign(f0); specularF90.assign(k.mul(0.94).add(0.06));
    };
};
