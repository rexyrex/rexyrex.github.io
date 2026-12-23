// How rock is split. Every bed is parted by joints into blocks, and a block does everything as one: it stands
// out or has fallen back, its face is turned a little its own way, and it is one piece of stone. The cliffs are
// carved from this (cliffs.js) and painted from it (surface.js), so a crack in the picture is a crack in the
// wall, and the only places where one piece of the scan meets another are the joints themselves.
//
// The same sum is written twice, for the processor and for the shader. They must stay the same.
import { Fn, vec2, vec4, ivec2, float, uint, floor, fract, select, min } from 'three/tsl';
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
