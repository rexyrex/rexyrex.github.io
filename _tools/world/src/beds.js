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
const CREAM = [0.45, 0.375, 0.28], OCHRE = [0.37, 0.265, 0.165], RUST = [0.27, 0.15, 0.095], MUD = [0.2, 0.172, 0.145], GREY = [0.33, 0.3, 0.255];
const blend = (a, b, k) => a.map((v, i) => lerp(v, b[i], k));
export const SEDIMENT = stack(-14, 140, 77, (rnd, i) => {
    const soft = i % 2 === 1, r = rnd(), k = rnd();
    if (soft) { const c = blend(r < 0.6 ? MUD : RUST, r < 0.3 ? GREY : OCHRE, k * 0.5); return [lerp(0.5, 1.9, rnd() * rnd()) + (r > 0.85 ? 1.6 : 0), lerp(0.0, 0.3, rnd()), ...c]; }
    const c = r < 0.45 ? blend(CREAM, OCHRE, k) : r < 0.8 ? blend(OCHRE, RUST, k * 0.55) : blend(GREY, CREAM, k);
    return [lerp(1.3, 6.4, Math.pow(rnd(), 1.4)), lerp(0.55, 1, rnd()), ...c];
});

// Basalt flows with a rubbly, oxidised crust between one and the next, and thin beds of ash.
const FLOW = [0.075, 0.07, 0.07], PALE = [0.125, 0.115, 0.107], CRUST = [0.15, 0.072, 0.047], ASH = [0.17, 0.148, 0.125];
export const LAVA = stack(150, 330, 31, (rnd, i) => {
    const soft = i % 2 === 1, r = rnd(), k = rnd();
    if (soft) { const c = blend(r < 0.6 ? CRUST : ASH, r < 0.6 ? FLOW : CRUST, k * 0.5); return [lerp(0.7, 2.4, rnd()), lerp(0, 0.25, rnd()), ...c]; }
    return [lerp(4.5, 13, rnd()), lerp(0.7, 1, rnd()), ...blend(FLOW, PALE, k * 0.7)];
});

// how far the beds are bent up and down (metres), from the broadest noise; the shader does the same sum
export const BEND = 7;

// index of the bed at height y (y already bent)
export const bedAt = (beds, y) => { let i = 0; for (let b = COUNT >> 1; b; b >>= 1) if (y >= beds[i + b][0]) i += b; return i; };
export const BEDS = COUNT;
