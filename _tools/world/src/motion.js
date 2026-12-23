// What moves by itself says so. The picture is gathered over many frames (temporal.js), and for that every pixel has to
// find where it was a frame ago. The ground, the rocks and the trees stand still, so the two cameras tell; an animal
// does not, so beside its colour it writes a second value: how far it has come across the picture by its own doing.
//
//   `velocity`   the name three looks for: with it, a skinned mesh keeps the pose of the frame before
//   what it holds  the step back in the picture (in screen widths and heights), on top of the camera's own
//   its fourth channel, and the colour's  0 for the animal: see `own` below and "what is here" in temporal.js
import * as THREE from 'three/webgpu';
import { mrt, output, uniform, varying, vec2, vec4, max, positionLocal, positionPrevious, modelWorldMatrix } from 'three/tsl';

// the lens of the frame before: its projection (without the nudge each frame gets) and where it stood
export const lensWas = uniform(new THREE.Matrix4());
const lensNow = new THREE.Matrix4();
export function lensStep(camera) {
    camera.updateMatrixWorld();
    lensWas.value.copy(lensNow); lensNow.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
}

// What the scene is drawn into: the colour, and beside it the steps. Whatever says nothing about itself stands still;
// what is only laid over the picture (smoke, glass) has nothing in the fourth channel, and leaves the step beneath it.
export function twoPictures() {
    const both = mrt({ output, velocity: vec4(0) });
    both.setBlendMode('velocity', new THREE.BlendMode(THREE.MaterialBlending));
    return both;
}

// before, now: the same point of the animal in the world, a frame ago and in this one (worked out for each corner)
const step = (before, now) => {
    const seen = (p) => { const c = varying(lensWas.mul(vec4(p, 1)).xyw); return c.xy.div(max(c.z, 1e-3)); };
    return vec4(seen(before).sub(seen(now)).mul(vec2(0.5, -0.5)), 0, 1);
};

export function moves(material, before, now) {
    material.outputNode = vec4(output.rgb, 0);
    material.mrtNode = mrt({ velocity: step(before, now) }).setBlendMode('velocity', new THREE.BlendMode(THREE.MaterialBlending));
}

// a skinned animal: three keeps the last pose of its bones, this keeps the last place of the whole
export function movesOnBones(material) {
    const placeWas = uniform(new THREE.Matrix4()), kept = new WeakMap();
    placeWas.onObjectUpdate(({ object, frameId }, self) => {
        let k = kept.get(object); if (!k) kept.set(object, (k = { frameId, was: object.matrixWorld.clone(), now: object.matrixWorld.clone() }));
        if (k.frameId !== frameId) { k.frameId = frameId; k.was.copy(k.now); k.now.copy(object.matrixWorld); }
        self.value.copy(k.was);
    });
    moves(material, placeWas.mul(vec4(positionPrevious, 1)).xyz, modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz);
}

// A material that works out its whole pixel by itself (a flame, a spark) writes one picture only. Said as an output
// instead of a fragment, three puts the second beside it.
export function besides(scene) {
    scene.traverse((o) => { for (const m of [].concat(o.material || [])) if (m.isNodeMaterial && m.fragmentNode && !m.outputNode) { m.outputNode = m.fragmentNode; m.fragmentNode = null; m.colorNode = m.colorNode || vec4(0); } });
}
