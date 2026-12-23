// Where the heavy one stands. The grass and the ground are drawn by other modules, from maps that are made once; a foot is
// put down anew every few seconds. So the places of its two feet are kept here as uniforms, and the ground cover asks what
// has become of a tuft that grows there: pressed down, pushed outward, and dark, since a foot and a shank stand over it.
import * as THREE from 'three/webgpu';
import { uniform, vec2, float, dot, length, max, mix } from 'three/tsl';
import { smoothstep } from './tsl.js';

// x, z: the ball of the foot; the other two: which way it points, as long as one metre of the animal's own is short (1 / its scale)
const feet = [0, 1].map(() => uniform(new THREE.Vector4(1e6, 1e6, 1, 0))), weight = uniform(new THREE.Vector2(0, 0));

// foot i stands at x, z and points along `turn`; how much of the weight is on it, 0…1
export const tread = (i, x, z, turn, scale, on) => { feet[i].value.set(x, z, Math.sin(turn) / scale, -Math.cos(turn) / scale); weight.value.setComponent(i, on); };
export const treadNowhere = () => weight.value.set(0, 0);

// for a tuft rooted at w: how much of its height it keeps, how dark it stands, and which way it is pushed over
export const trodden = (w) => {
    let press = float(0), dark = float(0), push = vec2(0);
    for (const [i, f] of feet.entries()) {
        const d = w.sub(f.xy), q = vec2(dot(d, f.zw).sub(0.42), dot(d, vec2(f.w.negate(), f.z))), e = length(q.div(vec2(0.82, 0.62))), on = i ? weight.y : weight.x;
        const p = smoothstep(1.75, 0.85, e).mul(on); press = max(press, p); dark = max(dark, smoothstep(1.9, 0.6, e).mul(on)); push = push.add(d.div(max(length(d), 0.05)).mul(p));
    }
    return { keep: mix(1.0, 0.26, press), light: mix(1.0, 0.34, dark), push };
};
