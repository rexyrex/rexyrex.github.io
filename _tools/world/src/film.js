// The film: from the light of the scene to what a screen can show.
//
// The curve is AgX (Troy Sobotka's), which does what film does with too much light: a colour that gets
// brighter goes pale instead of turning into another, purer colour, so sunlit leaves stay leaves and the
// lava's heart is white, not yellow. On its own it is flat on purpose. The look laid over it is the
// printer's: more contrast and richer colour, worked on the curve's own log scale so that neither
// clips anything.
import { Fn, vec3, float, mat3, max, clamp, log2, pow, mix, dot } from 'three/tsl';

const TO_2020 = mat3(vec3(0.6274, 0.0691, 0.0164), vec3(0.3293, 0.9195, 0.0880), vec3(0.0433, 0.0113, 0.8956));
const FROM_2020 = mat3(vec3(1.6605, -0.1246, -0.0182), vec3(-0.5876, 1.1329, -0.1006), vec3(-0.0728, -0.0083, 1.1187));
const INSET = mat3(vec3(0.856627153315983, 0.137318972929847, 0.11189821299995), vec3(0.0951212405381588, 0.761241990602591, 0.0767994186031903), vec3(0.0482516061458583, 0.101439036467562, 0.811302368396859));
const OUTSET = mat3(vec3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826), vec3(-0.11060664309660323, 1.157823702216272, -0.11060664309660294), vec3(-0.016493938717834573, -0.016493938717834257, 1.2519364065950405));
const LUMA = vec3(0.2126, 0.7152, 0.0722);

// returns display-linear light (0..1), still to be encoded for the screen
export const film = Fn(([color, exposure, contrast, colour]) => {
    const c = INSET.mul(TO_2020.mul(max(color, vec3(0)).mul(exposure))).toVar();
    c.assign(clamp(log2(max(c, vec3(1e-10))).add(12.47393).div(16.500009), 0.0, 1.0));
    const x2 = c.mul(c).toConst(), x4 = x2.mul(x2).toConst();
    c.assign(x4.mul(x2).mul(15.5).sub(x4.mul(c).mul(40.14)).add(x4.mul(31.96)).sub(x2.mul(c).mul(6.868)).add(x2.mul(0.4298)).add(c.mul(0.1191)).sub(0.00232));
    // the look: contrast about middle grey, then saturation
    c.assign(pow(max(c, vec3(0)), vec3(contrast)));
    c.assign(mix(vec3(dot(c, LUMA)), c, colour));
    c.assign(pow(max(OUTSET.mul(c), vec3(0)), vec3(2.2)));
    return clamp(FROM_2020.mul(c), 0.0, 1.0);
});
