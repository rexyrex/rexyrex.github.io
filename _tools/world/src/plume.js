// The smoke over the volcano.
//
// Steam and a little ash leave the lake hot, climb, and are bent over by the wind. How such a column leans is well
// known: its height goes as the two-thirds power of how far the wind has carried it, and it grows wider in step
// with its height by swallowing the air round it. So its shape is a formula, and what makes it smoke is noise carried
// up along that curve, in billows that swell as the column does. Each pixel walks through it with a few dozen steps, as
// it does through the clouds (clouds.js), and like them it is lit by how much smoke lies toward the sun.
//
// Down in the crater it is thin, hot and nearly clear; it turns white where it meets the cool air at the rim.
import * as THREE from 'three/webgpu';
import {
    Fn, If, Loop, Break, Continue, texture3D, vec2, vec3, vec4, float, max, min, mix, exp, sqrt, pow, dot, length, normalize, saturate, clamp, select, fract,
    positionWorld, positionView, cameraPosition, cameraNear, cameraFar, screenUV, screenCoordinate, viewportDepthTexture, perspectiveDepthToViewZ, interleavedGradientNoise,
} from 'three/tsl';
import { smoothstep, time, grain, grainSeed } from './tsl.js';

const WIND = [0.93, 0.367];
const HIGH = 620, CURVE = 7.0, WIDEN = 0.26, R0 = 19;          // how high it is followed; how upright it stands; how fast it widens; its width at the lake

// `at`: the middle of the lake; `rim`: how far above it the crater ends; `activity`: 0.35 at rest, 1 when the mountain answers
export function createPlume({ atmosphere, quality, at, rim, activity }) {
    const { uSunDir, uSunColor, skyLookup, hg } = atmosphere, noise = atmosphere.clouds.volume.tex;
    const N = [18, 24, 34, 44][quality.post] || 24, TO_SUN = quality.post >= 2 ? 4 : 2, fine = quality.post >= 1;
    const o = vec3(at.x, at.y, at.z), push = float(0.42).add(activity.mul(0.58));

    // Where a point is in the column's own terms, and how deep inside it (metres; below zero outside).
    // p: x = down the wind, y = up from the lake, z = across the wind
    const inside = (p, detail) => {
        const y = max(p.y, 0.5), grow = sqrt(y.mul(WIDEN / R0).add(1)).toConst(), lean = sqrt(y).mul(1.5 / Math.pow(CURVE, 1.5));
        const d = p.x.sub(pow(y.div(CURVE), 1.5)).div(sqrt(lean.mul(lean).add(1))).toConst(), wide = y.mul(WIDEN).add(R0).mul(mix(0.72, 1.0, activity)).toConst();
        // (the pattern rides up the column, and is stretched as the column is)
        const up = grow.sub(1).mul((2 * R0) / WIDEN).sub(time.mul(6.5)), q = vec3(d.div(grow), up, p.z.div(grow)).toConst();
        const n = texture3D(noise, q.div(118), 0).toConst();
        const s = wide.sub(length(vec2(d, p.z.add(n.a.sub(0.5).mul(wide).mul(0.5))))).add(n.r.sub(0.62).mul(1.25).add(n.g.sub(0.62).mul(0.6)).add(n.a.sub(0.5).mul(0.9)).mul(wide)).toVar();
        if (detail) { const f = texture3D(noise, q.div(31), 0); s.addAssign(f.r.sub(0.62).mul(9).add(f.g.sub(0.62).mul(5)).add(f.b.sub(0.62).mul(3)).mul(grow)); }
        // at the end of its life it comes apart
        s.subAssign(smoothstep(HIGH * 0.36, HIGH, y).mul(wide).mul(1.25));
        const body = saturate(s.div(grow.mul(4.5))).mul(pow(grow, -1.7)).mul(smoothstep(rim * 0.75, rim * 2.1, y).mul(0.975).add(0.025)).mul(smoothstep(0.0, 14.0, p.y)).mul(smoothstep(HIGH * 0.99, HIGH * 0.6, y));
        return { s, body, grow, crease: n.r.mul(0.45).add(n.g.mul(0.55)) };
    };

    const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, transparent: true, depthWrite: false, depthTest: false, fog: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    const lo = vec3(-90, 0, -215), hi = vec3(1010, HIGH, 215);
    const turn = (v) => vec3(v.x.mul(WIND[0]).add(v.z.mul(WIND[1])), v.y, v.z.mul(WIND[0]).sub(v.x.mul(WIND[1])));
    mat.outputNode = Fn(() => {
        const dir = normalize(positionWorld.sub(cameraPosition)).toConst(), ro = turn(cameraPosition.sub(o)).toConst(), rd = turn(dir).toConst(), sun = turn(uSunDir).toConst();
        const inv = vec3(1).div(select(rd.abs().lessThan(1e-5), vec3(1e-5), rd)), a = lo.sub(ro).mul(inv), b = hi.sub(ro).mul(inv), n = min(a, b), f = max(a, b);
        // as far as the first solid thing
        const z = perspectiveDepthToViewZ(viewportDepthTexture(screenUV).r, cameraNear, cameraFar).negate(), solid = z.div(max(normalize(positionView).z.negate(), 0.05));
        const t0 = max(max(max(n.x, n.y), n.z), 0).toConst(), t1 = min(min(min(f.x, f.y), f.z), solid).toConst(), out = vec4(0).toVar();
        const shake = quality.taa ? grain() : float(0.5), pick = quality.taa ? fract(interleavedGradientNoise(screenCoordinate.yx.add(vec2(29, 47))).add(grainSeed.mul(0.7548777))) : float(0.5);
        const thick = float(0.075).mul(push).toConst();
        const through = float(1).toVar(), t = t0.add(shake.mul(9)).toVar(), weight = float(0).toVar(), here = vec3(0).toVar(), fold = float(0).toVar(), reach = float(0).toVar(), luck = float(pick).toVar();
        Loop(N, () => {
            If(t.greaterThan(t1).or(through.lessThan(0.03)), () => { Break(); });
            const p = ro.add(rd.mul(t)).toConst(), c = inside(p, fine), step = max(t.mul(0.0035), c.grow.mul(4.5)).toConst();
            If(c.s.lessThanEqual(0), () => { t.addAssign(max(c.s.mul(-0.62), step)); Continue(); });
            // (the last step ends where the rock begins, not somewhere inside it)
            const take = float(1).sub(exp(c.body.mul(thick).mul(min(step, t1.sub(t))).negate())).toConst(), w = take.mul(through).toConst();
            weight.addAssign(w);
            if (quality.taa) {
                // (one of the points along the ray is lit, chosen by its share: see clouds.js)
                // (the first of them is always taken, however faint: a ray that chose nothing would be lit at no distance at all)
                const share = select(weight.greaterThan(w), w.div(max(weight, 1e-30)), 1).toConst();
                If(luck.lessThanEqual(share), () => { luck.assign(luck.div(max(share, 1e-30))); here.assign(p); fold.assign(c.crease); reach.assign(t); }).Else(() => { luck.assign(luck.sub(share).div(max(float(1).sub(share), 1e-6))); });
            } else {
                // (where no frames are gathered nothing would even out that choice, and it would show as rings on the crater
                // wall: there the middle of all of them is lit)
                here.addAssign(p.mul(w)); fold.addAssign(c.crease.mul(w)); reach.addAssign(t.mul(w));
            }
            through.mulAssign(float(1).sub(take)); t.addAssign(step);
        });
        If(weight.greaterThan(1e-4), () => {
            if (!quality.taa) { here.divAssign(weight); fold.divAssign(weight); reach.divAssign(weight); }
            const tau = float(0).toVar(); let d = 0, w = 13;
            for (let k = 0; k < TO_SUN; k++) { tau.addAssign(inside(here.add(sun.mul(d + w * 0.5)), fine && k < 2).body.mul(w)); d += w; w *= 1.9; }
            tau.mulAssign(thick);
            const mu = dot(dir, uSunDir), y = here.y;
            // steam is white; ash is not, and every bounce inside it costs more light
            const pale = mix(vec3(0.86, 0.835, 0.81), vec3(0.60, 0.545, 0.505), smoothstep(0.35, 1.0, activity)).toConst();
            const single = hg(mu, float(0.7)).mul(0.75).add(hg(mu, float(-0.2)).mul(0.35)).mul(exp(tau.negate())), more = hg(mu, float(0.35)).mul(0.5).add(0.042).mul(exp(tau.mul(-0.36))), open = mix(0.42, 1.0, smoothstep(0.35, 0.95, fold)).toConst();
            const lit = uSunColor.mul(pale.mul(single).add(pale.mul(pale).mul(more)).add(pale.mul(pale).mul(exp(tau.mul(-0.09)).mul(0.02)))).mul(mix(0.75, 1.0, open)).mul(1.25);
            const high = saturate(y.div(HIGH * 0.5)), sky = skyLookup(vec3(0, 1, 0)).mul(high.mul(0.25).add(0.42)).add(skyLookup(vec3(dir.x, 0.25, dir.z)).mul(0.2)).mul(pale).mul(open);
            const glow = vec3(1.0, 0.25, 0.045).mul(exp(y.div(-34))).mul(activity.mul(activity)).mul(2.6);
            const c = atmosphere.throughAir(lit.add(sky).add(glow), cameraPosition, cameraPosition.add(dir.mul(max(reach, 0.1)))), much = saturate(float(1).sub(through).div(0.97)).toConst();
            out.assign(vec4(c.mul(much), much));
        });
        return out;
    })();

    const g = new THREE.BoxGeometry(1100, HIGH, 430); g.translate(460, HIGH / 2, 0);
    const mesh = new THREE.Mesh(g, mat);
    mesh.position.set(at.x, at.y, at.z); mesh.rotation.y = -Math.atan2(WIND[1], WIND[0]);
    mesh.frustumCulled = true; mesh.renderOrder = 18; mesh.name = 'plume';
    return mesh;
}
