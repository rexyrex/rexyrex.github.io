// The layers the bare rock is built of. Two stacks, each a list of beds from the bottom up: the sediments the
// gorge is cut through, and the lava flows the crater stands in. The cliffs are carved from these lists
// (cliffs.js: a hard bed stands out, a soft one is eaten back) and painted from the same ones (surface.js),
// so a ledge and the colour of its stone always end at the same line.
import { mulberry32, lerp } from './noise.js';

const COUNT = 64;                        // a power of two: the shader finds its bed by halving

// each bed: [height of its foot, how hard it is 0..1, r, g, b]
const stack = (y0, y1, seed, next) => {
    const rnd = mulberry32(seed), out = [];
    let y = y0;
    while (y < y1 && out.length < COUNT - 1) { const b = next(rnd, out.length, y); out.push([y, b[1], b[2], b[3], b[4]]); y += b[0]; }
    while (out.length < COUNT) out.push([1e5, 0.5, 0.2, 0.2, 0.2]);
    return out;
};

// Cream and ochre sandstone in thick banks, thin dark mudstones between them, now and then an iron-red band.
const CREAM = [0.36, 0.272, 0.182], OCHRE = [0.32, 0.225, 0.14], RUST = [0.25, 0.145, 0.092], MUD = [0.2, 0.15, 0.108], GREY = [0.3, 0.226, 0.158];
const blend = (a, b, k) => a.map((v, i) => lerp(v, b[i], k));
// No two groups are alike. One is a single bank of sandstone as high as a house or as a church, that breaks off sheer;
// under the next lies shale, metres of it, which holds no face at all and goes down as a slope; between them run ledges, thin beds
// soft and hard, that weather back into steps, five in one place and a single one in another. (Beds of one thickness, each with
// its tread and its riser, are a quarry.) The colour changes from group to group and drifts within one, not from line to line:
// a wall striped at one interval from top to bottom is a cake.
// (The number is one of many tried: with it a single bank runs through the ledge the log stop stands on, the mesas are capped by
// another, and the walls between stand on shale.)
export const SEDIMENT = (() => {
    const rnd = mulberry32(18132), out = [];
    let y = -14, tone = CREAM, last = 0;
    const add = (thick, hard, c) => { if (out.length < COUNT - 1) out.push([y, hard, ...c]); y += thick; };
    while (y < 118 && out.length < COUNT - 1) {
        tone = blend(tone, [CREAM, OCHRE, blend(OCHRE, RUST, 0.6), GREY][Math.floor(rnd() * 4)], 0.7);
        // (a great bank, then a small one, and so on by turns, or chance would now and then deal four alike)
        last = last > 9 ? lerp(3, 5.5, rnd()) : lerp(11, 21, rnd()); add(last, lerp(0.85, 1, rnd()), tone);
        if (rnd() < 0.62) add(lerp(3.2, 8, rnd()), lerp(0.02, 0.12, rnd()), blend(blend(MUD, RUST, 0.35 + 0.65 * rnd()), tone, 0.2));
        const n = Math.floor(rnd() * 5), under = blend(MUD, RUST, rnd());
        for (let i = 0; i < n; i++) { add(lerp(0.3, 1.5, rnd() ** 2), lerp(0, 0.25, rnd()), blend(under, tone, 0.35 * rnd())); if (i < n - 1) add(lerp(0.4, 2.4, rnd() ** 2), lerp(0.5, 0.85, rnd()), blend(tone, under, 0.25 + 0.3 * rnd())); }
        if (n === 0) add(lerp(0.3, 0.7, rnd()), 0.1, blend(MUD, tone, 0.3));
    }
    while (out.length < COUNT) out.push([1e5, 0.5, 0.2, 0.2, 0.2]);
    return out;
})();

// Basalt flows, thick ones and thin, some of them run together with no parting between; and between the others a
// rubbly crust that has rusted, or what the mountain threw out: grey ash, buff, or yellow where the steam got at it.
const FLOW = [0.05, 0.046, 0.046], PALE = [0.088, 0.08, 0.075], BROWN = [0.088, 0.066, 0.052];
const BETWEEN = [[0.125, 0.055, 0.034], [0.15, 0.128, 0.104], [0.165, 0.118, 0.058], [0.095, 0.085, 0.078], [0.17, 0.075, 0.044]];
export const LAVA = stack(140, 335, 47, (rnd, i) => {
    const soft = i % 2 === 1, r = rnd(), k = rnd(), t = rnd();
    if (soft) { const c = blend(BETWEEN[Math.floor(r * 5)], FLOW, k * 0.35); return [t < 0.26 ? lerp(2.6, 5.2, rnd()) : lerp(0.35, 1.7, rnd()), lerp(0, 0.25, rnd()), ...c]; }
    return [2.4 + 14 * t * t, lerp(0.7, 1, rnd()), ...blend(FLOW, r < 0.4 ? BROWN : PALE, k)];
});

// how far the beds are bent up and down (metres), from the broadest noise; the shader does the same sum
export const BEND = 4;

// index of the bed at height y (y already bent)
export const bedAt = (beds, y) => { let i = 0; for (let b = COUNT >> 1; b; b >>= 1) if (y >= beds[i + b][0]) i += b; return i; };
export const BEDS = COUNT;
