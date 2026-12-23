// How rock is split. Every bed is parted by joints into blocks, and a block does everything as one: it stands
// out or has fallen back, its face is turned a little its own way, and it is one piece of stone. The cliffs are
// carved from this (cliffs.js) and painted from it (surface.js), so a crack in the picture is a crack in the
// wall, and the only places where one piece of the scan meets another are the joints themselves.
//
// The same sum is written twice, for the processor and for the shader. They must stay the same.
import { Fn, vec2, vec4, float, uint, floor, fract, select, min, sin, cos, atan, length } from 'three/tsl';
import { hash2 } from './noise.js';

// The blocks are the cells round a scatter of points, one point to a square: gives how far off the nearest and
// the second nearest are, which it is (0..1), and the way to it.
const _b = [0, 0, 0, 0, 0];
export function blockAt(x, z, seed) {
    const xi = Math.floor(x), zi = Math.floor(z);
    let a = 9, b = 9, id = 0, ex = 0, ez = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const h = hash2(xi + i, zi + j, seed), dx = xi + i + 0.12 + 0.76 * h - x, dz = zi + j + 0.12 + 0.76 * ((h * 977.13) % 1) - z, d = dx * dx + dz * dz;
        if (d < a) { b = a; a = d; id = h; ex = dx; ez = dz; } else if (d < b) b = d;
    }
    _b[0] = Math.sqrt(a); _b[1] = Math.sqrt(b); _b[2] = (id * 311.7) % 1; _b[3] = ex; _b[4] = ez;
    return _b;
}

// No joint in the canyon's walls is plumb from top to foot: it wanders as it goes up. (a place and a height -> the place
// its block is looked up at)
const _w = [0, 0];
export function wander(x, z, y) {
    _w[0] = x + 0.62 * Math.sin(0.43 * y + 0.11 * z) + 0.24 * Math.sin(1.37 * y + 0.4 * x); _w[1] = z + 0.62 * Math.sin(0.39 * y - 0.12 * x + 2) + 0.24 * Math.sin(1.21 * y + 0.37 * z + 1);
    return _w;
}
export const wanderN = (p, y) => p.add(vec2(sin(y.mul(0.43).add(p.y.mul(0.11))), sin(y.mul(0.39).sub(p.x.mul(0.12)).add(2.0))).mul(0.62)).add(vec2(sin(y.mul(1.37).add(p.x.mul(0.4))), sin(y.mul(1.21).add(p.y.mul(0.37)).add(1.0))).mul(0.24));

const hashed = (x, y, s) => {
    let h = uint(x.toInt()).mul(uint(374761393)).add(uint(y.toInt()).mul(uint(668265263))).add(uint(s.toInt()).mul(uint(2147483647))).toVar();
    h.assign(h.bitXor(h.shiftRight(uint(13))).mul(uint(1274126177)));
    return float(h.bitXor(h.shiftRight(uint(16)))).div(4294967296);
};
export const hash2N = Fn(([x, y, s]) => hashed(x, y, s));

// (at, seed) -> (second nearest less nearest, which, the way to it x, z). `small` looks at the four squares round
// about and not at nine: now and then it is wrong by a sliver, and it costs less than half.
const nearest = (small) => Fn(([at, seed]) => {
    const base = floor(small ? at.sub(0.5) : at).toConst();
    const a = float(9).toVar(), b = float(9).toVar(), id = float(0).toVar(), e = vec2(0).toVar();
    for (let j = small ? 0 : -1; j <= 1; j++) for (let i = small ? 0 : -1; i <= 1; i++) {
        const c = base.add(vec2(i, j)).toConst(), h = hashed(c.x, c.y, seed).toConst();
        const v = c.add(vec2(h, fract(h.mul(977.13))).mul(0.76)).add(0.12).sub(at).toConst(), d = v.dot(v).toConst(), won = d.lessThan(a).toConst();
        b.assign(select(won, a, min(b, d))); e.assign(select(won, v, e)); id.assign(select(won, h, id)); a.assign(select(won, d, a));
    }
    return vec4(b.sqrt().sub(a.sqrt()), fract(id.mul(311.7)), e);
});
export const blockN = nearest(false), blockSmallN = nearest(true);

// ---- the slabs of the sea cliffs and the mountain's flanks: layers that lean, of uneven thickness -----------
export const HUGE = 3.4;                         // how many times larger all this is on the mountain
export const BROAD = 2.3;                        // and on the crags at its foot, and wherever else the sea has not been at the rock
export const inland = (x, z) => x * x * 0.8649 + z * z * 1.0816 < 540 * 540;
// Here and there the rock has hardly any joints and stands as one great face over several layers. Where: a place in the
// noise texture's first channel for each spot and layer (metres to a square, how far on for a layer), and how much of it counts.
export const MASS = [118, 0.021, 0.49, 0.58];
export const SLAB = 2.9, LEAN = [0.2, 0.13], SWAY = 9;
const part = (i) => 0.72 * (hash2(i, 3, 8) - 0.5);
// (every other parting is missing here and there: two layers stand there as one, and break as one)
const gone = (i) => (i & 1) === 1 && hash2(i, 9, 8) < 0.5;
// u: the height along the lean, in layers -> [which layer, its foot, its top], all in layers
const _l = [0, 0, 0];
export function layerAt(u) {
    let i = Math.floor(u);
    if (u < i + part(i)) i--; else if (u >= i + 1 + part(i + 1)) i++;
    const lo = gone(i) ? i - 1 : i, hi = gone(i + 1) ? i + 2 : i + 1;
    _l[0] = lo; _l[1] = lo + part(lo); _l[2] = hi + part(hi);
    return _l;
}
export const layerN = Fn(([u]) => {
    const p = (i) => hashed(i, float(3), float(8)).sub(0.5).mul(0.72);
    const g = (i) => fract(i.mul(0.5)).greaterThan(0.25).and(hashed(i, float(9), float(8)).lessThan(0.5));
    const i = floor(u).toConst(), k = select(u.lessThan(i.add(p(i))), i.sub(1), select(u.greaterThanEqual(i.add(1).add(p(i.add(1)))), i.add(1), i)).toConst();
    const lo = select(g(k), k.sub(1), k).toConst(), hi = select(g(k.add(1)), k.add(2), k.add(1)).toConst();
    return vec4(lo, lo.add(p(lo)), hi.add(p(hi)), 0);
});

// How large the blocks of a bed are: for how thick it is, and from bed to bed by chance, since a wall whose
// blocks are all of a size has been built by somebody.
export const blockSize = (thick, i) => (1.5 + 0.5 * Math.min(thick, 9)) * (0.7 + 1.1 * hash2(i, 11, 4) ** 2);
export const blockSizeN = (thick, i) => min(thick, 9.0).mul(0.5).add(1.5).mul(hashed(i, float(11), float(4)).pow(2).mul(1.1).add(0.7));
export const COLUMN = 2.35;                      // metres across a column of the lava flows

// Nothing in a sea cliff is evenly spaced. The layers crowd together here and draw apart there (`swell`: height
// in layers -> the same, unevenly), and the joints lean, each layer's its own way, and run closer or wider as
// they go (`jog`: a place -> the place its block is looked up at, all in metres of the slab's own size).
export const swell = (u, x, z) => u + 0.62 * Math.sin(0.8 * u + 0.05 * x - 0.04 * z);
export const swellN = (u, p) => u.add(sin(u.mul(0.8).add(p.x.mul(0.05)).sub(p.y.mul(0.04))).mul(0.62));
export const LEANS = 0.42, JOG = 1.6, WAVE = 0.33;
const _j = [0, 0];
export function jog(x, z, y, i) {
    const a = x + y * LEANS * (hash2(i, 21, 4) - 0.5), b = z + y * LEANS * (hash2(i, 22, 4) - 0.5);
    _j[0] = a + JOG * Math.sin(WAVE * b + i * 1.7); _j[1] = b + JOG * Math.sin(WAVE * a + i * 2.3);
    return _j;
}
// (the shader wants the lean by itself as well, to lay its picture along it, and the way back from a block's middle)
export const leanN = Fn(([i]) => vec2(hashed(i, float(21), float(4)), hashed(i, float(22), float(4))).sub(0.5).mul(LEANS));
export const jogN = (p, i) => p.add(vec2(sin(p.y.mul(WAVE).add(i.mul(1.7))), sin(p.x.mul(WAVE).add(i.mul(2.3)))).mul(JOG));
export const unjogN = (q, i) => { let p = q; for (let k = 0; k < 3; k++) p = q.sub(vec2(sin(p.y.mul(WAVE).add(i.mul(1.7))), sin(p.x.mul(WAVE).add(i.mul(2.3)))).mul(JOG)).toConst(); return p; };
// a few great masses, some middling, and clusters of small ones
export const slabSize = (thick, i) => (1.2 + 0.42 * Math.min(thick, 9)) * (0.62 + 2.3 * hash2(i, 11, 4) ** 3);
export const slabSizeN = (thick, i) => min(thick, 9.0).mul(0.42).add(1.2).mul(hashed(i, float(11), float(4)).pow(3).mul(2.3).add(0.62));

// No bed runs from one end of the mountain's walls to the other, or they would be masonry. Every thirty metres or so
// round the mountain a fault goes up through it, and what stands between two of them has been lifted or dropped,
// and tipped, on its own. (dx, dz: from the mountain's middle) -> [how far the beds are thrown here, how far the
// whole pier between its faults stands out (-1..1), how far off the nearest fault is], in metres.
const TAU = 6.283185307, SECTORS = 41, THROW = 9, TIP = 0.5;
const _f = [0, 0, 0];
export function thrown(dx, dz) {
    const d = Math.hypot(dx, dz), a = Math.atan2(dz, dx) * SECTORS / TAU + 0.34 * Math.sin(d / 37 + 1) + 0.15 * Math.sin(d / 14);
    const k = a + 0.3 * Math.sin(2.2 * a + 0.5), i = Math.floor(k), f = k - i, wide = d * TAU / SECTORS / (1 + 0.66 * Math.cos(2.2 * a + 0.5));
    _f[0] = (hash2(i, 5, 31) - 0.5) * THROW + (f - 0.5) * Math.min(wide, 60) * (hash2(i, 6, 31) - 0.5) * 2 * TIP;
    _f[1] = hash2(i, 7, 31) * 2 - 1; _f[2] = Math.min(f, 1 - f) * wide;
    return _f;
}
export const thrownN = Fn(([at]) => {
    const d = length(at).toConst(), a = atan(at.y, at.x).mul(SECTORS / TAU).add(sin(d.div(37.0).add(1.0)).mul(0.34)).add(sin(d.div(14.0)).mul(0.15)).toConst();
    const k = a.add(sin(a.mul(2.2).add(0.5)).mul(0.3)).toConst(), i = floor(k).toConst(), f = k.sub(i).toConst(), wide = d.mul(TAU / SECTORS).div(cos(a.mul(2.2).add(0.5)).mul(0.66).add(1.0)).toConst();
    return vec2(hashed(i, float(5), float(31)).sub(0.5).mul(THROW).add(f.sub(0.5).mul(min(wide, 60.0)).mul(hashed(i, float(6), float(31)).sub(0.5)).mul(2 * TIP)), min(f, float(1).sub(f)).mul(wide));
});
