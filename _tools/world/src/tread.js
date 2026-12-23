// Where the heavy one stands. The grass and the ground are drawn by other modules, from maps that are made once; a foot is
// put down anew every few seconds. So the places of its two feet are kept here as uniforms, and the ground cover asks what
// has become of a tuft that grows there: pressed down, pushed outward, and dark, since a foot and a shank stand over it.
import * as THREE from 'three/webgpu';
import { uniform, vec2, float, clamp, dot, length, max, min, mix, step } from 'three/tsl';
import { smoothstep } from './tsl.js';

// The three toes, from the ball of the foot: which way, how long with the claw, how thick (as they are sculpted, see rex.hpp).
export const TOES = [[0.912, -0.410, 0.89, 0.090], [1, 0.02, 1.11, 0.101], [0.815, 0.580, 0.92, 0.088]];
// how far a point beside the foot (ahead, outward, in the animal's own metres) is from the edge of its sole; within it, negative
export const fromSole = (q, ball = 0.160) => { let d = length(q.add(vec2(0.04, 0))).sub(ball); for (const [x, z, l, r] of TOES) { const w = vec2(x, z), t = clamp(dot(q, w).div(l), 0.0, 1.0); d = min(d, length(q.sub(w.mul(t.mul(l)))).sub(mix(float(r), float(r * 0.3), smoothstep(0.72, 1.0, t)))); } return d; };

// x, z: the ball of the foot; the other two: which way it points, as long as one metre of the animal's own is short (1 / its scale)
const feet = [0, 1].map(() => uniform(new THREE.Vector4(1e6, 1e6, 1, 0))), weight = uniform(new THREE.Vector2(0, 0));

// foot i stands at x, z and points along `turn`; how much of the weight is on it, 0…1
export const tread = (i, x, z, turn, scale, on) => { feet[i].value.set(x, z, Math.sin(turn) / scale, -Math.cos(turn) / scale); weight.value.setComponent(i, on); };
export const treadNowhere = () => weight.value.set(0, 0);

// For a tuft rooted at w: how much of its height it keeps, how dark it stands, and which way it is pushed over. What the sole
// has come down on is flat; close beside a toe it is thrust outward; and some, by `lot` (0…1 for each tuft), have sprung up
// again and stand before the toes and across them.
export const trodden = (w, lot) => {
    const up = step(0.30, lot).mul(0.9);
    let press = float(0), dark = float(0), push = vec2(0);
    for (const [i, f] of feet.entries()) {
        const d = w.sub(f.xy), q = vec2(dot(d, f.zw), dot(d, vec2(f.w.negate(), f.z)).mul(i ? -1 : 1)), e = fromSole(q), on = i ? weight.y : weight.x;
        const p = smoothstep(0.34, 0.03, e).mul(on), away = d.sub(f.zw.div(dot(f.zw, f.zw)).mul(0.45)); press = max(press, max(smoothstep(0.05, -0.04, e).mul(on), p.mul(up.oneMinus()).mul(0.8))); dark = max(dark, smoothstep(0.72, -0.05, e).mul(on)); push = push.add(away.div(max(length(away), 0.05)).mul(p).mul(up.oneMinus()));
    }
    return { keep: mix(1.0, 0.24, press), light: mix(1.0, 0.20, dark.mul(dark.mul(0.5).add(0.5))), push };
};
