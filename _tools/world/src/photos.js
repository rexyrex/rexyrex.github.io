// Photographs laid over the painted world: the plant sprites (made by textures.py, kept in
// /assets/island/tex/). What the ground is photographed with is loaded by ground.js.
// They are an improvement, never a requirement: a file that is missing, slow
// or undecodable leaves that part of the world painted the way it always was.

import { getImage } from './fetch.js';

const VERSION = 2;
const fetchImage = (url, ms) => new Promise((resolve) => {
    if (typeof Image === 'undefined') { resolve(null); return; }
    const img = new Image(); let done = false;
    const end = (v) => { if (!done) { done = true; resolve(v); } };
    img.decoding = 'async';
    img.onload = () => { (img.decode ? img.decode().catch(() => {}) : Promise.resolve()).then(() => end(img)); };
    setTimeout(() => end(null), ms);
    getImage(img, url, () => end(null));
});
const pixels = (img, sx, sy, sw, sh, w, h) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
    return x.getImageData(0, 0, w, h).data;
};

// base: where the files are; size: 0 = no photographs at all
export async function loadPhotos({ base = '/assets/island/tex/', size = 768, onProgress = () => {} } = {}) {
    const out = { flora: null, skin: null };
    if (!size || typeof document === 'undefined') return out;
    const q = '?v=' + VERSION;
    const flora = await fetchImage(base + 'flora.webp' + q, 20000);
    onProgress(1);
    try {
        if (flora && flora.naturalWidth === flora.naturalHeight * 2) {
            const n = flora.naturalHeight;
            out.flora = { size: n, rgb: pixels(flora, 0, 0, n, n, n, n), mask: pixels(flora, n, 0, n, n, n, n) };
        }
    } catch (e) { out.flora = null; }
    return out;
}
