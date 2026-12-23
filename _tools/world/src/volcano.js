// How the mountain is built. It was not cast in one piece: lava has run down it in tongues, water has cut ravines
// between them and spread what it took out in fans below, and in the crater, where one sees inside, the beds dip,
// thin out and are thrown up and down along faults, with dykes standing through them.
//
// The ground is shaped from this (island.js), the crater's wall carved (cliffs.js) and both are painted (surface.js),
// so whatever the shader needs is written twice, here and in volcanoN.js. They must stay the same.
import { hash2, lerp, smoothstep, clamp } from './noise.js';

const TAU = 6.283185307, wrap = (a) => a - TAU * Math.floor(a / TAU + 0.5);

// ---- lava that has run down the outside --------------------------------------------------------------------
// [which way from the middle, where it leaves the rim and where it stopped (metres from the middle), half its width
// there and there, what its bends are drawn from]
export const TONGUES = [
    [2.25, 66, 338, 9, 21, 0.7], [1.6, 84, 292, 6, 17, 2.9], [2.0, 128, 262, 5, 12, 4.4],
    [3.32, 82, 322, 8, 20, 5.2], [4.85, 82, 286, 7, 18, 1.3], [5.75, 84, 300, 7, 17, 3.6],
];
const sway = (d, p) => (13 * Math.sin(d / 47 + p) + 5 * Math.sin(d / 19 + 2.3 * p)) * smoothstep(80, 170, d);
// (a: the way from the middle, d: how far) -> [how much of a tongue lies here, how far across it, -1..1]
const _t = [0, 0];
export function tongueAt(a, d) {
    _t[0] = 0; _t[1] = 0;
    for (const [at, d0, d1, w0, w1, p] of TONGUES) {
        const t = (d - d0) / (d1 - d0); if (t <= 0 || t >= 1) continue;
        const half = lerp(w0, w1, t) * (1 + 0.24 * Math.sin(d / 23 + 3 * p) + 0.12 * Math.sin(d / 7.3 + 5 * p)) * Math.sqrt(1 - clamp((t - 0.9) / 0.1, 0, 1) ** 2);
        const e = (wrap(a - at) * d - sway(d, p)) / Math.max(half, 0.1), k = smoothstep(1.0, 0.74, Math.abs(e)) * smoothstep(0, 0.06, t);
        if (k > _t[0]) { _t[0] = k; _t[1] = e; }
    }
    return _t;
}
// ---- what water has cut, and where it has left it -----------------------------------------------------------
// [which way, how deep at the deepest, half its width there, what its bends are drawn from]
const RAVINES = [[0.5, 15, 20, 1.1], [1.36, 19, 21, 0.2], [1.82, 13, 15, 3.1], [2.58, 20, 23, 5.5], [2.97, 14, 16, 2.2], [3.72, 18, 21, 4.1], [4.3, 13, 16, 0.9], [5.25, 17, 20, 2.7], [6.05, 13, 17, 1.9]];
// -> [how deep the ground is cut here, how much of a fan lies here 0..1]
const _r = [0, 0];
export function ravineAt(a, d) {
    let cut = 0, fan = 0;
    if (d > 76 && d < 372) for (const [at, deep, half, p] of RAVINES) {
        const e = Math.abs(wrap(a - at) * d - (9 * Math.sin(d / 39 + p) + 4 * Math.sin(d / 15 + 2 * p)) * smoothstep(80, 150, d));
        const w = half * lerp(0.35, 1, smoothstep(76, 170, d)), c = deep * smoothstep(78, 165, d) * smoothstep(278, 205, d) * Math.max(0, 1 - e / w) ** 1.25;
        if (c > cut) cut = c;
        const f = smoothstep(170, 235, d) * smoothstep(332 + 40 * Math.sin(p * 7), 262, d + e * 0.6) * smoothstep(1, 0.3, e / lerp(5, 34, clamp((d - 190) / 130, 0, 1)));
        if (f > fan) fan = f;
    }
    _r[0] = cut; _r[1] = fan;
    return _r;
}

// ---- the crater --------------------------------------------------------------------------------------------
// Where the wall has come down: [which way, how wide a piece of the circle, how far the rim has moved back, how high
// what fell lies against the wall]. None of it where the stop's camera stands.
export const SCARS = [[1.45, 0.2, 11, 15], [2.7, 0.24, 19, 25], [3.62, 0.2, 14, 19], [4.5, 0.25, 20, 26], [5.4, 0.18, 10, 14]];

// The beds as they lie now: a height in the crater (x, z from its middle) -> the height it was laid down at. They lean
// to one side, are thrown along three faults, and swell and pinch out.
export const FAULTS = [[0.31, 0.95, 20, 6.5], [-0.26, 0.966, -27, -5], [0.97, 0.24, -12, 4.5]], DIP = [-0.05, 0.13];
export const lavaBed = (x, z, y) => {
    let u = y + x * DIP[0] + z * DIP[1];
    for (const [a, b, c, t] of FAULTS) if (x * a + z * b > c + 0.32 * (y - 230)) u += t;
    u += 2.2 * Math.sin(u * 0.27 + 0.045 * x - 0.06 * z);
    return u + 3.4 * Math.sin(u * 0.11 - 0.03 * x + 0.052 * z);
};
// Not every flow cooled into columns, and those that did not into columns of one size.
// (which bed) -> metres across a column, or the size of the blocks where there are none; whether there are; how much of the flow they take up
export const isColumned = (i) => hash2(i, 13, 4) < 0.62;
export const columnSize = (i) => { const h = hash2(i, 11, 5); return isColumned(i) ? 1.5 + 2.7 * h * h : 2.6 + 3.6 * h; };
export const columnTop = (i) => 0.42 + 0.42 * hash2(i, 17, 4);
// Dykes: where lava came up through a crack and stayed. [which way from the middle, half its width, how it leans, its bends,
// how far up it got]
export const DYKES = [[3.05, 2.1, 0.22, 0.4, 247], [3.98, 1.5, -0.3, 2.1, 290], [2.36, 1.6, 0.34, 4.0, 236], [4.95, 2.3, 0.16, 5.1, 258], [1.75, 1.7, -0.24, 1.2, 290]];
// -> metres inside the nearest one's side (less than nothing: outside)
export const dykeAt = (x, z, y) => {
    let best = -9;
    for (const [a, w, l, p, top] of DYKES) { const c = Math.cos(a), s = Math.sin(a); if (x * c + z * s < 20) continue; const k = w * Math.min(1, (top - y) / 14) * (1 + 0.4 * Math.sin(y * 0.31 + 2 * p)) - Math.abs(x * s - z * c + l * (y - 230) + 2.2 * Math.sin(y * 0.13 + p) + 0.4 * Math.sin(y * 0.7 + p)); if (k > best) best = k; }
    return best;
};
