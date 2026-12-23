// What a heavy animal does to the ground it stands on. Under each foot lies a small sheet draped over the land that
// changes the light on it: dark where the toes press in, and round them the rim they push up, bright on the side of the
// sun and shaded on the other. On sand the steps that brought the animal there lie behind it as well, open to the sky,
// each a little more fallen in than the next. It is drawn over whatever the ground is there (sand, gravel, earth between
// the grass) and has no colour of its own to match. All of it is one mesh.
//
// A print belongs to where the foot was set down: it stays while the foot is there and fades as it is lifted. (What legs
// do to water is the water's affair: nothing is drawn where a foot stands in it.)
import * as THREE from 'three/webgpu';
import { Fn, attribute, texture, uniform, positionWorld, vec2, vec4, float, abs, clamp, dot, exp, length, max, min, mix, step } from 'three/tsl';
import { smoothstep } from './tsl.js';
import { fromSole, tread, treadNowhere } from './tread.js';

const SOLE = 0.24;              // how far under its joint the ball of the foot treads, in the animal's own metres
const STEPS = 5, STRIDE = 3.3;  // how many old prints there are, and metres from one print of a foot to its next (the animal's own)
const SUN = 0.53;               // the tangent of the sun's height

// The land near the eye is drawn in flat pieces of this size, that stand over its curve in every hollow and under it on every
// rise: a sheet laid on the curve would dip under them, one held clear of them would float before the toes, and a foot set
// down on the curve hovers or drowns. Both are laid on the pieces.
export const drawnLand = (island, cell = 0.5) => (x, z) => {
    // (each square is two triangles, cut the other way in every second one: see groundHeight in terrain.js)
    const i = Math.floor(x / cell), j = Math.floor(z / cell), u = x / cell - i, v = z / cell - j, h = (a, b) => island.heightAt((i + a) * cell, (j + b) * cell), b = h(1, 0), c = h(0, 1);
    if ((i + j) & 1) { if (u + v < 1) { const a = h(0, 0); return a + (b - a) * u + (c - a) * v; } const d = h(1, 1); return d + (c - d) * (1 - u) + (b - d) * (1 - v); }
    const a = h(0, 0), d = h(1, 1); return u > v ? a + (b - a) * u + (d - b) * v : a + (c - a) * v + (d - c) * u;
};

export function createPrints(animal, island, noiseTex, cell = 0.5) {
    const U = cell > 0.5 ? 13 : 21, V = cell > 0.5 ? 9 : 17;            // a sheet's points, ahead and across
    const drawn = drawnLand(island, cell);
    const N = 2 + STEPS, n = U * V, g = new THREE.BufferGeometry(), idx = [];
    const pos = new THREE.BufferAttribute(new Float32Array(N * n * 3), 3), at = new THREE.BufferAttribute(new Float32Array(N * n * 2), 2), lit = new THREE.BufferAttribute(new Float32Array(N * n * 4), 4);
    for (let q = 0; q < N; q++) for (let i = 0; i < U - 1; i++) for (let j = 0; j < V - 1; j++) { const a = q * n + i * V + j; idx.push(a, a + 1, a + V, a + 1, a + V + 1, a + V); }
    g.setAttribute('position', pos); g.setAttribute('at', at); g.setAttribute('lit', lit); g.setIndex(idx); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5); g.setDrawRange(0, 0);
    const land = uniform(new THREE.Color(0, 0, 0)), rim = uniform(1), held = uniform(new THREE.Vector2(1, 1)), stony = uniform(0);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -20 });
    // `lit`: the way to the sun in the foot's own frame, whose print it is (0 and 1: a foot that stands there; 2: nobody's any more), how deep
    const look = Fn(() => {
        const p = attribute('at', 'vec2').toVar(), k = attribute('lit', 'vec4').toVar(), sun = k.xy, deep = k.w, old = step(1.5, k.z);
        const rough = (noiseTex ? texture(noiseTex, positionWorld.xz.mul(0.9)).r : float(0.5)).toVar(), fine = (noiseTex ? texture(noiseTex, positionWorld.xz.mul(3.1)).r : float(0.5)).sub(0.5).mul(0.03).toVar();
        // how far from the edge of the sole, inside it negative; each toe runs out into the mark of its claw
        const near = (q) => fromSole(q).add(fine);
        // (in sand and gravel the hollow is wider than the foot that stands in it: its wall has slid down round the toes)
        const wide = smoothstep(0.05, 0.07, deep).mul(old.oneMinus()).mul(0.055).toVar();
        // how high the ground stands there: the floor of the print, then the rim, higher where the sand happened to give
        const high = (at) => { const d = at.sub(wide), e = d.sub(0.085).div(0.07); return deep.mul(exp(e.mul(e).negate()).mul(rough.mul(0.85).add(0.22)).mul(rim).sub(smoothstep(-0.055, 0.03, d).oneMinus())); };
        const d = near(p).toVar(), h = high(d).toVar(), by = 0.028;
        const fore = near(p.add(sun.mul(by))).toVar(), aft = near(p.sub(sun.mul(by))).toVar(), slope = high(fore).sub(high(aft)).div(by * 2).toVar();
        // (1 on that side of a toe which the sun shines on: there the dark is only a line, and that well in under the toe. The land
        // is not as even as the sheet, and wherever a little of the sole's own ground looks out it must be in the sun)
        const sunny = smoothstep(-0.2, 0.5, fore.sub(aft).div(by * 2)).toVar(), under = max(d.add(sunny.mul(0.045)), 0).toVar();
        // the near wall of the print, or its rim, keeps the sun from the floor behind it
        const behind = max(high(near(p.add(sun.mul(0.06)))).sub(h).sub(0.06 * SUN), high(near(p.add(sun.mul(0.12)))).sub(h).sub(0.12 * SUN)), shade = smoothstep(-0.004, 0.012, behind).toVar();
        // (that wall is in the open only behind an old print: where the foot still stands the toe fills the hollow, and a dark wedge on
        // the sunny side of it would be taken for its shadow, fallen the wrong way, and the foot for hovering)
        const open = clamp(slope.mul(mix(-1.9, -1.5, old)), mix(mix(-0.30, -0.60, smoothstep(0.07, 0.12, d)), -0.6, old), 0.55).mul(shade.oneMinus()).sub(shade.mul(mix(0.10, 0.62, old))).sub(smoothstep(0.03, -0.05, d).mul(0.10)).toVar();
        // and beside a foot that stands there, the dark under its edge, where neither the sun nor much of the sky comes in
        // (and the first hand's breadth of the shadow it throws, from the toe itself on: a shadow map begins its own a little way off)
        const cast = smoothstep(0.05, -0.04, min(near(p.add(sun.mul(0.10))), near(p.add(sun.mul(0.24))).add(0.035)));
        // (gravel does not close round a toe as turf and sand do: a dark that is deepest at the edge is an ink line there, drawn along each
        // toe. What a foot on stones has is the shade under its arch, and a faint wide one round the whole of it)
        const arch = exp(dot(p.sub(vec2(0.10, 0)), p.sub(vec2(0.10, 0))).mul(-3.2)).mul(0.44).add(exp(max(d, 0).mul(-2.0)).mul(0.17));
        const foot = mix(max(exp(under.mul(mix(-16, -34, sunny))).mul(0.62).add(exp(under.mul(-2.6)).mul(mix(0.42, 0.40, sunny))), cast.mul(0.66)), arch, stony).toVar();
        const stands = max(open.mul(smoothstep(0.0, 0.05, d)).mul(stony.mul(-0.75).add(1)).mul(foot.oneMinus()).sub(foot), -0.90).mul(mix(held.x, held.y, clamp(k.z, 0, 1)));
        // (an old print has slumped and the wind has been over it: drawn as sharply as a fresh one, a row of them is creased cloth)
        const say = mix(stands, open.mul(0.74), old).mul(mix(smoothstep(1.0, 0.3, d), smoothstep(0.56, 0.26, d), old)).toVar();
        return vec4(land.mul(1.05 / Math.PI).mul(step(0.0, say)), abs(say));
    })();
    m.colorNode = look.rgb; m.opacityNode = look.a;
    const mesh = new THREE.Mesh(g, m); mesh.renderOrder = 6; mesh.name = 'prints'; mesh.userData.footprint = false;
    const group = new THREE.Group(); group.add(mesh);

    const list = animal.feet.f.map((f) => ({ f, x: 1e9, z: 0, turn: 0 })), tilt = [0, 1, 0]; let kept = 0, sand = false, stood = null;
    // one sheet: where, which way it points, which foot's (its side), whose, how deep
    const lay = (q, x0, z0, h, sd, who, dip, toSun, s) => {
        const fx = Math.sin(h), fz = -Math.cos(h), sx = toSun ? toSun[0] * fx + toSun[1] * fz : 1, sz = toSun ? (-toSun[0] * fz + toSun[1] * fx) * sd : 0, l = Math.hypot(sx, sz) || 1; island.normalAt(x0, z0, tilt, 0.8); const cx = x0 - tilt[0] * SOLE * s, cz = z0 - tilt[2] * SOLE * s;        // (on a slope the sole tips about the joint above it and comes down a little uphill)
        for (let i = 0, k = q * n; i < U; i++) for (let j = 0; j < V; j++, k++) {
            const a = who < 2 ? -1.20 + 3.30 * i / (U - 1) : -0.55 + 2.25 * i / (U - 1), o = (j / (V - 1) * 2 - 1) * (who < 2 ? 1.55 : 0.95), x = cx + (fx * a - fz * o) * s, z = cz + (fz * a + fx * o) * s;
            at.setXY(k, a, o * sd); lit.setXYZW(k, sx / l, sz / l, who, dip); pos.setXYZ(k, x, drawn(x, z) + (who < 2 ? 0.024 : 0.030), z);
        }
        at.needsUpdate = pos.needsUpdate = lit.needsUpdate = true;
    };
    // The way it came: back from each foot by its stride, the two sides taking turns, on a line that bends a little.
    const trail = (toSun, s) => {
        kept = 0; if (!sand) return; const [L, R] = animal.feet.f, H = animal.heading;
        for (let i = 0; i < STEPS; i++) {
            const f = i & 1 ? L : R, back = (0.62 + i * 0.5) * STRIDE * s, bend = 0.035 * i, h = H - bend * 2, wide = 0.30 * f.sd * s, x = animal.x - Math.sin(H - bend) * back - -Math.cos(h) * wide, z = animal.z + Math.cos(H - bend) * back + Math.sin(h) * wide;
            const y = island.heightAt(x, z); if (y < 0.35) break; const up = Math.abs(island.heightAt(x + 1, z) - y) + Math.abs(island.heightAt(x, z + 1) - y); if (up > 0.45) break;
            lay(2 + kept++, x, z, h + 0.06 * f.sd, f.sd, 2, 0.070 * (1 - 0.075 * i), toSun, s);
        }
    };
    return {
        group, land,
        // `v`: how much of a rim this ground can hold (sand all of it, turf little); on sand the way it came shows as well
        ground(v) { rim.value = v; sand = v > 0.9; stony.value = v > 0.4 && !sand ? 1 : 0; stood = null; },
        // toSun: the level direction to the sun, (x, z)
        update(toSun) {
            const wet = animal.feet.f.some((f) => f.y < -0.12); group.visible = animal.mesh.visible && !wet; if (!group.visible) { treadNowhere(); return; } const s = animal.scale;
            if (stood !== animal.stop && toSun) { stood = animal.stop; trail(toSun, s); g.setDrawRange(0, (2 + kept) * (U - 1) * (V - 1) * 6); for (const q of list) q.x = 1e9; }
            for (let i = 0; i < 2; i++) { const q = list[i], f = q.f; if (f.t0 < 0 && (f.x !== q.x || f.z !== q.z || f.turn !== q.turn)) { q.x = f.x; q.z = f.z; q.turn = f.turn; lay(i, f.x, f.z, f.turn, f.sd, i, sand ? 0.095 : rim.value > 0.4 ? 0.045 : 0.03, toSun, s); } const on = f.t0 < 0 ? 1 : Math.max(0, 1 - f.up * 2.5); held.value.setComponent(i, on); tread(i, f.x, f.z, f.turn, s, on); }
        },
    };
}
