// Where the low green grows, and how thickly. Said once, for the two that must agree on it: the ground cover
// (cover.js), which sets a clump there, and the ground (surface.js), which is green where the clumps stand and
// goes on being green further out than any of them is drawn.
//
// Nothing here is even. In a meadow the turf closes over all but a few worn spots; in a clearing it is the other
// way about, thick patches with trodden earth between them. The two noises are ones the ground reads anyway: between
// them they have swells of eight metres and of two, so that no two patches are of a size. Round every patch lies a
// fringe where it has died back: straw, litter, a dry tuft here and there. (From far off they arrive averaged
// out, and an average falls on one side of a sharp line or the other: `blur` widens the line, so that a meadow of
// patches seen from the air is as green as its patches are, together, and the blades that lean over the bare spots with them.)
import { float, mix, saturate } from 'three/tsl';
import { smoothstep } from './tsl.js';

export const WIDE = 31, SMALL = 7.7;         // metres to a repeat, of the noise handed in as `wide` and as `small`

export const sward = ({ veg, strata, volcanic, trail, slope, h, sand, wide, small, blur = float(0.05) }) => {
    const lush = smoothstep(0.06, 0.42, veg), line = mix(0.525, 0.365, lush), n = small.r.mul(0.42).add(wide.g.mul(0.3)).add(wide.r.mul(0.62)).sub(0.17);
    // soil grows it; sand, ash, bare rock, a beaten path and a steep bank do not
    const soil = float(1).sub(trail.mul(0.97)).mul(float(1).sub(strata.mul(0.8))).mul(float(1).sub(smoothstep(0.25, 0.7, volcanic)))
        .mul(smoothstep(0.42, 0.2, slope)).mul(smoothstep(0.25, 0.9, h)).mul(float(1).sub(saturate(sand).mul(0.985)));
    const patch = smoothstep(line.sub(blur.mul(1.6)).add(0.03), line.add(blur.mul(0.4)).add(0.03), n);
    return { lush, soil, patch, fringe: smoothstep(line.sub(0.17), line.sub(0.02), n).mul(float(1).sub(patch)).mul(float(1).sub(lush.mul(0.5))) };
};
