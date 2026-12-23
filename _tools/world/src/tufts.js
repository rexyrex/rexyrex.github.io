// What stands on the ground, further off than anything that grows there is drawn: bushes, tussocks, loose
// stones; and bits of shell on a beach. Each has a bright side, a dark side and a shadow, and without them a hillside
// is a cloth. (The turf between is not made of these: a meadow of domes is a meadow of things to count. surface.js gives
// it a grain, and looks into it where the eye is low.)
//
// So each is a small dome, found where the line of sight meets it before it meets the ground: it stands up, hides
// what lies behind it and throws its shade away from the sun, and it costs a few sums and not one triangle. The plane
// is cut into squares with at most one dome in each, set in so that neither the dome nor its shadow leaves the square:
// a pixel has to ask only the square it is in. Two or three such layers, turned against each other, have no order left.
import { If, vec2, vec3, float, floor, fract, sin, dot, min, max, sqrt, step, abs, saturate, mix, normalize, length, atan } from 'three/tsl';
import { smoothstep } from './tsl.js';

const hash = (c, k) => fract(sin(vec3(dot(c, vec2(127.1, 311.7)), dot(c, vec2(269.5, 183.3)), dot(c, vec2(419.2, 371.9))).add(k)).mul(43758.5453));

// `at`: where on the ground (metres, x and z); `way`: from the eye to there, a unit long; `lean`: how the ground rises
// along x and z; `sun`: the way to it (three numbers); `px`: metres to a pixel there; `rag`: a fine noise, -0.5 to
// 0.5, that makes a dome a bunch of blades. A layer: `side` of its squares, `r` the radius (least, most, in squares),
// `tall` how many radii high, `turned` by how much, `blades` how many it is cut into, `many` how many squares of a hundred hold one, `as` what it is called.
// Gives, of whatever stands in front there: `on` (0 to 1), `top` (0 at its foot, 1 at its crown), `n` its lie, `id`
// (0 to 1, one for each), `kind` what its layer is called (its number, unless told otherwise), `blade` (0 to 1) one for each of its blades; and `shade`, how much of the sun reaches the ground beside it.
export function standing({ at, way, lean, sun, px, rag, layers }) {
    const on = float(0).toVar(), top = float(0).toVar(), n = vec3(0, 1, 0).toVar(), id = float(0).toVar(), kind = float(0).toVar(), shade = float(1).toVar(), near = float(0).toVar(), blade = float(0.5).toVar();
    const flat = max(length(way.xz), 1e-3).toConst(), down = min(way.y.sub(dot(lean, way.xz)), -0.06).toConst(), up = max(float(sun.y).sub(dot(lean, vec2(sun.x, sun.z))), 0.08).toConst();
    // (a layer is left out from where its domes are finer than a pixel: from the air that is all of them)
    layers.forEach(({ side, r, tall, turned, many, ragged = 0.5, blades = 0, as }, i) => If(px.lessThan(side * (r[0] + r[1]) * 0.5 / 0.7).and(float(many).greaterThan(0.01)), () => {
        const c = Math.cos(turned), s = Math.sin(turned), rot = (v) => vec2(v.x.mul(c).sub(v.y.mul(s)), v.x.mul(s).add(v.y.mul(c)));
        const p = rot(at).div(side).toConst(), cell = floor(p).toConst(), h = hash(cell, i * 7.3).toConst(), chance = fract(h.x.add(h.y).mul(61.7)).toConst();
        // (one at the edge of its patch is a small one: no line is drawn through the middle of a tuft)
        const grown = saturate(float(many).sub(chance).mul(4.0)).toConst(), R = mix(r[0], r[1], h.z).mul(grown).mul(side).max(1e-3).toConst(), seen = smoothstep(0.7, 1.8, float(side * (r[0] + r[1]) * 0.5).div(px)).mul(step(0.05, grown)).toConst();
        const w = rot(way.xz).toConst(), sx = Math.cos(turned) * sun.x - Math.sin(turned) * sun.z, sz = Math.sin(turned) * sun.x + Math.cos(turned) * sun.z, L = vec2(sx, sz), sf = Math.hypot(sx, sz);
        const H = min(R.mul(tall), down.abs().div(flat).mul(side * 0.3)).toConst();
        // its place in the square: a little toward the sun, for the shadow falls away from it
        const q0 = fract(p).sub(0.5).sub(h.xy.sub(0.5).mul(1 - 2 * r[1] - 0.16)).sub(vec2(0.08 * sx / sf, 0.08 * sz / sf)).mul(side).add(rag.mul(R).mul(ragged)).toConst();
        // (its blades lean out all round, one longer than the next)
        const spike = blades ? hash(vec2(floor(atan(q0.y, q0.x).mul(blades / 6.2832)), h.z.mul(91.0)), 1.7).toConst() : null, reach = blades ? spike.x.mul(0.6).add(0.55) : float(1);
        const R2 = R.mul(R).mul(reach.mul(reach)).toConst(), H2 = H.mul(H).mul(reach).toConst(), out = dot(q0, q0).div(R2).sub(1).toConst();
        const a = flat.mul(flat).div(R2).add(down.mul(down).div(H2)).toConst(), b = dot(q0, w).div(R2).toConst(), d = b.mul(b).sub(a.mul(out)).toConst();
        const t = b.negate().sub(sqrt(max(d, 0.0))).div(a).toConst(), hit = step(1e-6, d).mul(step(t, 0.0)).mul(step(t, near)).mul(seen).toConst();
        const q = q0.add(w.mul(t)).toConst(), y = down.mul(t).toConst(), un = q.div(R2).toConst(), ny = y.div(H2).toConst();
        const back = vec2(un.x.mul(c).add(un.y.mul(s)), un.y.mul(c).sub(un.x.mul(s))).sub(lean.mul(ny));
        const take = step(1e-3, hit).toConst();
        n.assign(mix(n, normalize(vec3(back.x, ny, back.y).add(vec3(0, 1e-6, 0))), take)); top.assign(mix(top, saturate(y.div(H)), take)); id.assign(mix(id, h.z.add(chance).fract(), take)); kind.assign(mix(kind, float(as ?? i), take)); if (blades) blade.assign(mix(blade, spike.y, take)); on.assign(mix(on, hit, take)); near.assign(mix(near, t, take));
        const a2 = float(sf * sf).div(R2).add(up.mul(up).div(H2)).toConst(), b2 = dot(q0, L).div(R2).toConst(), d2 = b2.mul(b2).sub(a2.mul(out)).toConst();
        shade.mulAssign(float(1).sub(step(1e-6, d2).mul(step(b2, 0.0)).mul(step(0.0, out)).mul(seen)));
    }));
    // (what the dome hides behind it hides the shadows there as well)
    shade.assign(mix(shade, 1.0, step(1e-3, on)));
    return { on, top, n, id, kind, blade, shade };
}
