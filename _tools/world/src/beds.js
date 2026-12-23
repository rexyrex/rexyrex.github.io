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
const CREAM = [0.36, 0.285, 0.2], OCHRE = [0.32, 0.225, 0.14], RUST = [0.25, 0.145, 0.092], MUD = [0.2, 0.15, 0.108], GREY = [0.29, 0.238, 0.18];
const blend = (a, b, k) => a.map((v, i) => lerp(v, b[i], k));
// They come in groups, as they were laid down: one great bank of sandstone that breaks off sheer, then a run of
// thin beds, soft and hard, that weather back into steps. The colour changes from group to group and drifts
// within one, not from line to line: a wall striped at one interval from top to bottom is a cake.
export const SEDIMENT = (() => {
    const rnd = mulberry32(77), out = [];
    let y = -14, tone = CREAM;
    const add = (thick, hard, c) => { if (out.length < COUNT - 1) out.push([y, hard, ...c]); y += thick; };
    while (y < 118 && out.length < COUNT - 1) {
        tone = blend(tone, [CREAM, OCHRE, blend(OCHRE, RUST, 0.6), GREY][Math.floor(rnd() * 4)], 0.7);
        add(lerp(6.5, 12.5, rnd()), lerp(0.82, 1, rnd()), tone);
        if (rnd() < 0.55) { add(lerp(0.3, 0.6, rnd()), 0.1, blend(MUD, tone, 0.3)); add(lerp(3, 6.5, rnd()), lerp(0.7, 0.95, rnd()), blend(tone, CREAM, 0.35 * rnd())); }
        const n = 2 + Math.floor(rnd() * 3), under = blend(MUD, RUST, rnd());
        for (let i = 0; i < n; i++) { add(lerp(0.5, 1.5, rnd()), lerp(0, 0.25, rnd()), blend(under, tone, 0.35 * rnd())); if (i < n - 1) add(lerp(0.45, 1.3, rnd()), lerp(0.5, 0.75, rnd()), blend(tone, under, 0.25 + 0.3 * rnd())); }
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
