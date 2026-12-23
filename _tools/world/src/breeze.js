// What the wind moves says how far it has come since the last frame (see motion.js). The picture is gathered over many
// frames, and each pixel is looked for where it was a moment ago; a leaf that has swung on by itself is not there, and
// what is gathered is a smear of leaves where a leaf should be. With its step written beside its colour the old look is
// fetched from where the leaf hung a frame ago, and a bush in the wind is as sharp as one that stands still.
//
// Unlike an animal a plant does not say that it is one that moves: it hardly changes its light as it sways, so all that
// is known about it stays good, and it may be gathered for as long as the ground is.
import * as THREE from 'three/webgpu';
import { mrt, uniform, renderGroup, varying, vec2, vec4, max } from 'three/tsl';
import { time } from './tsl.js';
import { lensWas } from './motion.js';

// the island's clock at the frame before (`tick` is called once a frame, when the clock has been set)
export const timeWas = uniform(0).setGroup(renderGroup);
let last = 0;
export const tick = () => { timeWas.value = last; last = time.value; };

// was, now: the same corner of a leaf in the world. (Between the corners of a card the step is as good as even: it is
// worked out at each, and handed on as one pair of numbers.)
export const tellStep = (material, was, now) => {
    const seen = (p) => { const c = lensWas.mul(vec4(p, 1)); return c.xy.div(max(c.w, 0.05)); };
    material.mrtNode = mrt({ velocity: vec4(varying(seen(was).sub(seen(now)).mul(vec2(0.5, -0.5))), 0, 1) }).setBlendMode('velocity', new THREE.BlendMode(THREE.MaterialBlending));
};
