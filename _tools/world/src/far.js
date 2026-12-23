// What a small thing does when it is seen from far off. A balloon or a painted car is a pleasure from across a
// clearing; from the air, a quarter of a mile away, it is one red pixel that says "there is a thing here" and nothing
// more, and a dozen of them are confetti. So past a certain distance such things thin out, pixel by pixel, and are
// gone before they are that small. Nothing pops and nothing changes size, and beyond the end they are not drawn.
import { cameraPosition, positionWorld, length, float } from 'three/tsl';
import { smoothstep, grain } from './tsl.js';

// `m` is whole nearer than `from` and gone beyond `to`, in metres from the lens
export function thins(m, from, to) {
    const left = smoothstep(from, to, length(cameraPosition.sub(positionWorld))).oneMinus(), seen = left.greaterThan(grain().mul(0.998).add(0.001));
    if (m.transparent) m.opacityNode = m.opacityNode ? m.opacityNode.mul(left) : left;
    else { m.maskNode = m.maskNode ? m.maskNode.and(seen) : seen; m.maskShadowNode = float(1).greaterThan(0); }       // (the light has a lens of its own: a shadow is not judged by it)
    return m;
}
