// The shader's half of volcano.js: the same sums, for painting what those shaped. They must stay the same.
import { Fn, vec2, vec3, float, uniformArray, renderGroup, sin, abs, max, min, sqrt, atan, dot, step, select, clamp, mix } from 'three/tsl';
import * as THREE from 'three/webgpu';
import { smoothstep } from './tsl.js';
import { hash2N } from './joints.js';
import { TONGUES, FAULTS, DIP, DYKES } from './volcano.js';

const TAU = 6.283185307;
const tongues = uniformArray(TONGUES.map((t) => new THREE.Vector4(...t.slice(0, 4)))).setGroup(renderGroup), tongues2 = uniformArray(TONGUES.map((t) => new THREE.Vector4(t[4], t[5], 0, 0))).setGroup(renderGroup);
// (at: x, z from the middle) -> (how much of a tongue, how far across it, how far down it)
export const tongueN = Fn(([at, d]) => {
    const a = atan(at.y, at.x).toConst(), best = vec3(0).toVar(), grown = smoothstep(80.0, 170.0, d).toConst();
    for (let i = 0; i < TONGUES.length; i++) {
        const A = tongues.element(i), B = tongues2.element(i), p = B.y, t = d.sub(A.y).div(A.z.sub(A.y)).toConst(), end = clamp(t.sub(0.9).div(0.1), 0.0, 1.0).toConst();
        const half = mix(A.w, B.x, t).mul(sin(d.div(23.0).add(p.mul(3.0))).mul(0.24).add(1.0).add(sin(d.div(7.3).add(p.mul(5.0))).mul(0.12))).mul(sqrt(max(float(0.0), float(1).sub(end.mul(end)))));
        const turn = a.sub(A.x).toConst(), r = turn.sub(turn.div(TAU).add(0.5).floor().mul(TAU));
        const e = r.mul(d).sub(sin(d.div(47.0).add(p)).mul(13.0).add(sin(d.div(19.0).add(p.mul(2.3))).mul(5.0)).mul(grown)).div(max(half, 0.1)).toConst();
        const k = smoothstep(1.0, 0.74, abs(e)).mul(smoothstep(0.0, 0.06, t)).mul(step(t, 1.0)).toConst();
        best.assign(select(k.greaterThan(best.x), vec3(k, e, t), best));
    }
    return best;
});

export const lavaBedN = Fn(([at, y]) => {
    const u = y.add(dot(at, vec2(...DIP))).toVar();
    for (const [a, b, c, t] of FAULTS) u.addAssign(step(y.sub(230.0).mul(0.32).add(c), dot(at, vec2(a, b))).mul(t));
    u.addAssign(sin(u.mul(0.27).add(at.x.mul(0.045)).sub(at.y.mul(0.06))).mul(2.2));
    return u.add(sin(u.mul(0.11).sub(at.x.mul(0.03)).add(at.y.mul(0.052))).mul(3.4));
});

export const columnN = Fn(([i]) => {
    const h = hash2N(i, 11.0, 5.0).toConst(), c = step(hash2N(i, 13.0, 4.0), 0.62).toConst();
    return vec2(mix(h.mul(3.6).add(2.6), h.mul(h).mul(2.7).add(1.5), c), c.mul(hash2N(i, 17.0, 4.0).mul(0.42).add(0.42)));
});

export const dykeN = Fn(([at, y]) => {
    const best = float(-9).toVar();
    for (const [a, w, l, p, top] of DYKES) { const c = Math.cos(a), s = Math.sin(a); best.assign(max(best, select(dot(at, vec2(c, s)).lessThan(20.0), float(-9), min(float(1), float(top).sub(y).div(14.0)).mul(sin(y.mul(0.31).add(2 * p)).mul(0.4).add(1.0)).mul(w).sub(abs(dot(at, vec2(s, -c)).add(y.sub(230.0).mul(l)).add(sin(y.mul(0.13).add(p)).mul(2.2)).add(sin(y.mul(0.7).add(p)).mul(0.4))))))); }
    return best;
});
