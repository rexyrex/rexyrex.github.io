// The smoke over the volcano.
//
// Steam and a little ash leave the lake hot, climb, and are bent over by the wind. How such a column leans is well
// known: its height goes as the two-thirds power of how far the wind has carried it, and it grows wider in step
// with its height by swallowing the air round it. So its shape is a formula, and what makes it smoke is noise carried
// up along that curve, in billows that swell as the column does. Each pixel walks through it with a few dozen steps, as
// it does through the clouds (clouds.js), and like them it is lit by how much smoke lies toward the sun.
//
// Down in the crater there is hardly any: a few thin threads of gas over the places where the lava wells up. It thickens
// where it meets the cool air at the rim, grey with ash there, and whitens as it climbs and turns to cloud.
import * as THREE from 'three/webgpu';
import {
    Fn, If, Loop, Break, Continue, texture3D, vec2, vec3, vec4, float, max, min, mix, exp, sqrt, inverseSqrt, pow, dot, length, normalize, saturate, clamp, select,
    positionWorld, positionView, cameraPosition, cameraNear, cameraFar, screenUV, viewportDepthTexture, perspectiveDepthToViewZ, sin, abs, log,
} from 'three/tsl';
import { smoothstep, time, grain } from './tsl.js';
import { VOLCANO } from './island.js';
import { WELLS } from './lava.js';

const WIND = [0.93, 0.367];
const HIGH = 620, CURVE = 7.0, WIDEN = 0.25, R0 = 15, LEAN = 1.5 / 7.0 ** 1.5;          // how high it is followed; how upright it stands; how fast it widens; its width at the lake

// How far along the column a height is, each metre counted the shorter the wider the column has grown: what the pattern
// is laid out by, so that a billow is as long as it is broad wherever it has got to, also where the column lies nearly
// flat on the wind. The integral has no handy form; a polynomial through it does. Returns its coefficients.
const alongFit = (() => {
    const S = 620, ys = [], us = []; let u = 0;
    for (let i = 0; i < S; i++) { const y = ((i + 0.5) / S) * HIGH; u += (Math.sqrt(1 + (2.25 * y) / CURVE ** 3) / Math.sqrt(1 + (y * WIDEN) / R0)) * (HIGH / S); ys.push((i + 1) / S); us.push(u); }
    // (least squares, four powers)
    const n = 4, M = Array.from({ length: n }, () => new Float64Array(n + 1));
    for (let i = 0; i < S; i++) for (let a = 0; a < n; a++) { for (let b = 0; b < n; b++) M[a][b] += ys[i] ** (a + b + 2); M[a][n] += us[i] * ys[i] ** (a + 1); }
    for (let c = 0; c < n; c++) { let q = c; for (let k = c; k < n; k++) if (Math.abs(M[k][c]) > Math.abs(M[q][c])) q = k; [M[c], M[q]] = [M[q], M[c]]; for (let k = 0; k < n; k++) if (k !== c) { const f = M[k][c] / M[c][c]; for (let b = c; b <= n; b++) M[k][b] -= f * M[c][b]; } }
    return M.map((row, i) => row[n] / row[i]);
})();

// The shade it throws on the ground and the sea. The sun stands behind the wind here, so the shadow lies along the wind
// too, and which height of the column shades a point can be reckoned out: nothing is looked up. Returns what is left of the sun.
export function plumeShade(sunDir, strength = 0.85) {
    const c = -(sunDir.x * WIND[0] + sunDir.z * WIND[1]) / sunDir.y, k = -(sunDir.z * WIND[0] - sunDir.x * WIND[1]) / sunDir.y, rim = VOLCANO.top - VOLCANO.floor;
    return (P) => {
        const q = P.sub(vec3(VOLCANO.x, VOLCANO.floor, VOLCANO.z)), px = q.x.mul(WIND[0]).add(q.z.mul(WIND[1])).toConst(), pz = q.z.mul(WIND[0]).sub(q.x.mul(WIND[1]));
        // the height at which the sunbeam through this point crosses the curve (near enough: over the heights that count the
        // curve leans about as far as it is high)
        const y = max(px.add(q.y.mul(c)).div(c + 1), 0).toConst(), wide = y.mul(WIDEN).add(R0).mul(sin(y.mul(0.06).sub(time.mul(0.3))).mul(0.18).add(0.95));
        const across = abs(pz.sub(y.sub(q.y).mul(k)));
        return float(1).sub(smoothstep(wide.mul(1.1), wide.mul(0.3), across).mul(smoothstep(rim * 0.9, rim * 1.7, y)).mul(smoothstep(HIGH * 0.95, HIGH * 0.4, y)).mul(select(y.greaterThan(q.y), strength, 0)));
    };
}

// `at`: the middle of the lake; `rim`: how far above it the crater ends; `activity`: 0.35 at rest, 1 when the mountain answers
export function createPlume({ atmosphere, quality, at, rim, activity }) {
    const { uSunDir, uSunColor, skyLookup, hg } = atmosphere, noise = atmosphere.clouds.volume.tex;
    const N = [18, 28, 48, 64][quality.post] || 24, STEP = quality.post >= 2 ? 3.4 : 4.5, TO_SUN = quality.post >= 2 ? 3 : 2, fine = quality.post >= 1;
    const o = vec3(at.x, at.y, at.z), push = float(0.42).add(activity.mul(0.58));

    // Where a point is in the column's own terms, and how deep inside it (metres; below zero outside).
    // p: x = down the wind, y = up from the lake, z = across the wind
    // `from`: the height at which there is smoke at all. Across the crater one looks past the threads below and sees the column begin
    // at the rim; looked down into from the clouds, all those threads lie one over the other, and it stands in the vent itself.
    const inside = (p, detail, from) => {
        // (Measured square to the column, from the point of its axis that is nearest, and not from the one at the same height: where the
        // column lies over on the wind the two are far apart, and a pattern laid out by height would be drawn into flat streaks.)
        const y0 = max(p.y, 0.5).toConst(), l0 = sqrt(y0).mul(LEAN).toConst(), y = clamp(y0.add(p.x.sub(pow(y0.div(CURVE), 1.5)).mul(l0).div(l0.mul(l0).add(1))), 0.5, HIGH * 1.1).toConst();
        const grow = sqrt(y.mul(WIDEN / R0).add(1)).toConst(), lean = sqrt(y).mul(LEAN).toConst(), al = inverseSqrt(lean.mul(lean).add(1)).toConst();
        const d = p.x.sub(pow(y.div(CURVE), 1.5)).sub(p.y.sub(y).mul(lean)).mul(al).toConst(), wide = y.mul(WIDEN).add(R0).mul(mix(0.72, 1.0, activity)).mul(mix(0.5, 1.0, smoothstep(rim * 0.9, rim * 3.2, y))).toConst();
        // (it leaves the crater as a rope of smoke in the middle of it, with the sky all round, and opens out above the rim)
        // (the pattern rides up the column, and is stretched as the column is)
        const v = y.div(HIGH), up = v.mul(alongFit[3]).add(alongFit[2]).mul(v).add(alongFit[1]).mul(v).add(alongFit[0]).mul(v).sub(time.mul(6.5)), q = vec3(d.div(grow), up, p.z.div(grow)).toConst();
        const n = texture3D(noise, q.div(104), 0).toConst();
        // (It is one mass, with heads that stand out of it and not a heap of balls: no single size of billow may be deep enough to part it. And the
        // farther down the wind the more of them have run into one another.)
        const old = smoothstep(HIGH * 0.16, HIGH * 0.62, y).toConst();
        // (Over the vent it boils: there the billows are small and tight, like the head of a cauliflower, and only higher up do they run together into large ones.)
        const young = smoothstep(HIGH * 0.42, rim * 1.1, y).toConst();
        const s = wide.mul(1.08).sub(length(vec2(d, p.z.add(n.a.sub(0.5).mul(wide).mul(0.6))))).add(n.r.sub(0.62).mul(young.mul(-0.2).add(0.95)).add(n.g.sub(0.62).mul(young.mul(0.2).add(0.8))).add(n.b.sub(0.62).mul(young.mul(0.1).add(0.42))).mul(old.mul(-0.5).add(1)).add(n.a.sub(0.5).mul(0.9)).mul(wide)).toVar();
        // (the small curls only matter where the edge is)
        if (detail) If(abs(s).lessThan(grow.mul(15)), () => { const f = texture3D(noise, q.div(31), 0); s.addAssign(f.r.sub(0.62).mul(11).add(f.g.sub(0.62).mul(9)).add(f.b.sub(0.62).mul(7)).mul(grow).mul(smoothstep(HIGH * 0.62, HIGH * 0.2, y).mul(0.75).add(0.25))); });
        // at the end of its life it comes apart
        // (and by then its curls have run into one another: it is wide, soft and has no edge to speak of)
        s.subAssign(smoothstep(HIGH * 0.36, HIGH, y).mul(wide).mul(0.7));
        // (how thick it is well inside; toward its outline it thins out to nothing, over a good few metres)
        const full = pow(grow, -1.45).mul(smoothstep(from.mul(rim), from.mul(0.75).add(0.79).mul(rim), p.y)).mul(smoothstep(HIGH * 0.99, HIGH * 0.3, y)).toConst();
        const body = smoothstep(0.0, 1.0, s.div(grow.mul(mix(2.4, 26.0, smoothstep(rim * 1.6, HIGH * 0.75, y))))).mul(full);
        return { s, body, full, grow, wide, d, lean, al, crease: n.r.mul(0.45).add(n.g.mul(0.55)) };
    };

    // What rises off the lake inside the crater: a thread of gas from each place where the lava wells up, that sways, widens
    // and is gone before the rim. A thread is narrower than the steps the smoke is walked in, and needs no walking: a ray
    // passes it at one point, and how much of it lies along the ray there is known. x, z from the middle of the lake down
    // and across the wind, how wide it starts, how strong it is.
    const THREADS = WELLS.map(([x, z, r, k]) => [x * WIND[0] + z * WIND[1], z * WIND[0] - x * WIND[1], r, k]);
    const IN = 60;
    // Returns how much hides what is behind it (x), and how high the middle of that is (y), how far down the wind (z) and across (w)
    const threads = (ro, rd, t1) => {
        const sum = vec4(0).toVar(), crease = float(0).toVar(), all = float(1e-4).toVar(), flat = max(dot(rd.xz, rd.xz), 0.02).toConst(), more = min(inverseSqrt(flat), 2.2).toConst(), side = vec2(rd.z.negate(), rd.x).mul(inverseSqrt(flat)).toConst();
        THREADS.forEach(([x, z, r0, k], i) => {
            const sway = (y) => vec2(x, z).add(vec2(sin(y.mul(0.19).sub(time.mul(0.5)).add(i * 2.1)).mul(0.17).add(sin(y.mul(0.083).sub(time.mul(0.27)).add(i * 1.3)).mul(0.2)).add(y.mul(0.0042)), sin(y.mul(0.155).sub(time.mul(0.39)).add(i * 3.7 + 1)).mul(0.2).add(sin(y.mul(0.071).sub(time.mul(0.21)).add(i * 0.9)).mul(0.2))).mul(y));
            const past = (at) => dot(at.sub(ro.xz), rd.xz).div(flat), y0 = clamp(ro.y.add(rd.y.mul(past(vec2(x, z)))), 0, rim).toConst(), at = sway(y0).toConst(), t = past(at).toConst(), q = ro.add(rd.mul(t)).toConst();
            const wide = y0.mul(0.26).add(r0 * 0.36).toConst(), off = dot(q.xz.sub(at), side).div(wide).toConst();
            If(abs(off).lessThan(3.0).and(q.y.greaterThan(0)).and(q.y.lessThan(rim * 0.95)).and(t.greaterThan(0)), () => {
                // It curls as it goes up: the pattern pushes it to and fro, and tears it. The eddies are as large as the thread is wide
                // wherever they are, small and quick at its foot, broad and slow further up: they are laid out by the logarithm of its
                // width. And it has no sides: what bounds it is only where the pattern has pushed it to
                const up = log(wide.div(r0 * 0.36)).toConst(), n = texture3D(noise, vec3(off.mul(0.07).add(i * 0.37), up.mul(0.31).sub(time.mul(0.016)), i * 0.23 + 0.1), 0).toConst();
                const m = texture3D(noise, vec3(off.mul(0.17).add(n.a.mul(0.22)), up.mul(0.74).sub(time.mul(0.045)), time.mul(0.006).add(i * 0.61)), 0).toConst(), rough = off.add(n.a.sub(0.5).mul(3.4)).add(m.a.sub(0.5).mul(2.0)).toConst();
                // (most of what is looked through here is clear air: past the edge of the gas nothing more is asked)
                If(abs(rough).lessThan(2.1), () => {
                    const l = fine ? texture3D(noise, vec3(off.mul(0.42).add(m.a.mul(0.4)), up.mul(1.9).sub(time.mul(0.1)).add(m.r.mul(0.25)), i * 0.47 + 0.3), 0).toConst() : m;
                    const bent = rough.add(l.a.sub(0.5).mul(0.7)).toConst(), folds = saturate(abs(m.a.sub(0.5).add(bent.mul(0.1)).add(l.a.sub(0.5).mul(0.35))).mul(-3.6).add(1)).mul(0.6).add(l.r.mul(0.55)).toConst();
                    // (at the source it is wisps, with clear air between them)
                    // (and right over the melt it is one soft glow: torn there, it would show holes with an edge to them)
                    const torn = mix(float(0.42), smoothstep(mix(0.2, 0.05, smoothstep(0.0, 16.0, q.y)), 1.0, folds), smoothstep(1.0, 17.0, q.y).mul(fine ? 0.8 : 0.6).add(fine ? 0.2 : 0.06)).toConst();
                    const veil = max(exp(bent.mul(bent).mul(-1.5)).sub(0.02), 0).mul(torn.mul(0.95).add(smoothstep(2.0, 22.0, q.y).mul(0.16))).mul(smoothstep(3.0, 2.2, abs(off)));
                    crease.addAssign(veil.mul(folds)); all.addAssign(veil);
                    const tau = veil.mul(smoothstep(0.4, 6.0, q.y)).mul(exp(q.y.mul(-2.7 / rim))).mul(smoothstep(rim * 0.9, rim * 0.4, q.y)).mul(i ? k * 1.0 : 0.5).mul(more)
                        .mul(smoothstep(wide.negate(), wide, t1.sub(t))).mul(smoothstep(0.0, 12.0, t)).toConst();
                    sum.addAssign(vec4(tau, q.mul(tau).yxz));
                });
            });
        });
        return { gas: vec4(sum.x, sum.yzw.div(max(sum.x, 1e-4))).toConst(), fold: crease.div(all).toConst() };
    };

    const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, transparent: true, depthWrite: false, depthTest: false, fog: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    // (Smoke rises some metres in the time a picture is gathered over, and its billows would be drawn out into strokes of a brush. So it leaves a mark
    // in the picture's alpha, as the sea does, see temporal.js: something below one wherever there is smoke, and hardly less where there is much or little of it.)
    if (quality.taa) { mat.blendSrcAlpha = THREE.SrcAlphaFactor; mat.blendDstAlpha = THREE.OneMinusSrcAlphaFactor; }
    const hi = vec3(1010, HIGH, 215);
    const turn = (v) => vec3(v.x.mul(WIND[0]).add(v.z.mul(WIND[1])), v.y, v.z.mul(WIND[0]).sub(v.x.mul(WIND[1])));
    mat.outputNode = Fn(() => {
        const dir = normalize(positionWorld.sub(cameraPosition)).toConst(), ro = turn(cameraPosition.sub(o)).toConst(), rd = turn(dir).toConst(), sun = turn(uSunDir).toConst();
        // (And from down in the crater one looks through its first wisps at the far wall. The sun stands behind that, and the wall's own shade lies on
        // them: lit as the smoke above is, they would be a bright veil over black rock. There it begins above the crags.)
        const within = smoothstep(rim * 1.5, rim * 0.9, ro.y).mul(smoothstep(VOLCANO.rim * 1.6, VOLCANO.rim * 1.1, length(ro.xz)));
        const from = mix(smoothstep(-0.55, -0.8, rd.y).mul(-0.76).add(0.84), 1.35, within).toConst(), lo = vec3(-90, from.sub(0.04).mul(rim), -215).toConst();
        const inv = vec3(1).div(select(rd.abs().lessThan(1e-5), vec3(1e-5), rd)), a = lo.sub(ro).mul(inv), b = hi.sub(ro).mul(inv), n = min(a, b), f = max(a, b);
        // (below that there is only the gas, and it is not walked through)
        // as far as the first solid thing
        const z = perspectiveDepthToViewZ(viewportDepthTexture(screenUV).r, cameraNear, cameraFar).negate(), solid = z.div(max(normalize(positionView).z.negate(), 0.05));
        const t0 = max(max(max(n.x, n.y), n.z), 0).toConst(), t1 = min(min(min(f.x, f.y), f.z), solid).toConst(), out = vec4(0).toVar();
        const shake = quality.taa ? grain() : float(0.5), thick = float(0.2).mul(push).toConst();
        // (what is lit is the middle of all the smoke along the ray: one point of it, taken by chance, would show as grain)
        const through = float(1).toVar(), t = t0.add(shake.mul(9)).toVar(), weight = float(0).toVar(), here = vec3(0).toVar(), fold = float(0).toVar(), reach = float(0).toVar(), left = float(0).toVar();
        Loop(N, () => {
            If(t.greaterThan(t1).or(through.lessThan(0.03)), () => { Break(); });
            const p = ro.add(rd.mul(t)).toConst(), c = inside(p, fine, from), step = max(t.mul(0.0035), c.grow.mul(STEP)).toConst();
            If(c.s.lessThanEqual(0), () => { t.addAssign(max(c.s.mul(-0.36), step.mul(0.8))); left.assign(1); Continue(); });
            // (What the ray has only brushed past counts for little once it meets more smoke farther on: the middle between two billows
            // lies in the sun, and would be a white dab on the one behind.)
            If(left.greaterThan(0), () => {
                const keep = smoothstep(0.55, 0.95, weight).mul(0.96).add(0.04).toConst(); weight.mulAssign(keep); here.mulAssign(keep); fold.mulAssign(keep); reach.mulAssign(keep); left.assign(0);
            });
            // (the last step ends where the rock begins, not somewhere inside it)
            const take = float(1).sub(exp(c.body.mul(thick).mul(min(step, t1.sub(t))).negate())).toConst(), w = take.mul(through).toConst();
            weight.addAssign(w); here.addAssign(p.mul(w)); fold.addAssign(c.crease.mul(w)); reach.addAssign(t.mul(w));
            through.mulAssign(float(1).sub(take)); t.addAssign(step);
        });
        If(weight.greaterThan(1e-4), () => {
            here.divAssign(weight); fold.divAssign(weight); reach.divAssign(weight);
            // How much smoke lies toward the sun. Most of it is the column itself, and how far it is out of a round column is
            // known: that gives it a lit side and a shaded one. The billows that stand between are found by looking, each look
            // for a longer stretch than the last and so with a softer edge: read as all or nothing, two or three looks would
            // leave the smoke two or three flat tones, like torn paper.
            const m = inside(here, false, from), al = m.al, sd = vec2(sun.x.sub(sun.y.mul(m.lean)).mul(al), sun.z).toConst(), at = vec2(m.d, here.z).toConst();
            const A = max(dot(sd, sd), 0.06).toConst(), B = dot(at, sd).toConst(), out0 = sqrt(max(B.mul(B).sub(A.mul(dot(at, at).sub(m.wide.mul(m.wide)))), 0)).sub(B).div(A);
            const tau = clamp(out0, 0, m.wide.mul(3)).mul(m.full).mul(0.5).toVar(); let d = 0, w = quality.post >= 2 ? 6 : 13; const turned = float(0).toVar();
            for (let k = 0; k < TO_SUN; k++) { const c = inside(here.add(sun.mul(d + w * 0.5)), false, from); tau.addAssign(smoothstep(-0.9 * w, 1.3 * w, c.s).mul(c.full).mul(w * 0.85));
                // (does it grow deeper that way or less deep? That is how far a billow is turned to the sun, and it goes over softly from its lit side to its shaded one)
                // (Asked over the breadth of a billow: over a step or two every curl would have two sides, and look dabbed on with a brush.)
                if (k < 2) turned.addAssign(clamp(m.s.sub(c.s).div((d + w * 0.5) * 1.3), -1, 1).mul(k ? 0.6 : 0.4)); d += w; w *= quality.post >= 2 ? 2.4 : 2.6; }
            // (and no smoke is so thin toward the sun that it shines like a white flake among the rest)
            tau.assign(tau.mul(thick).add(0.32)); const faced = mix(smoothstep(-0.8, 0.8, turned), 0.55, smoothstep(HIGH * 0.2, HIGH * 0.7, here.y)).toConst();
            const mu = dot(dir, uSunDir), y = here.y.toConst();
            // steam is white; ash is not, and every bounce inside it costs more light
            const ash = smoothstep(HIGH * 0.42, rim * 1.1, y).mul(0.62).mul(smoothstep(rim * 0.5, rim * 1.1, y)).max(smoothstep(0.35, 1.0, activity).mul(0.85)).toConst();
            const pale = mix(vec3(0.85, 0.85, 0.835), vec3(0.50, 0.482, 0.452), ash).toConst();
            const single = hg(mu, float(0.7)).mul(0.75).add(hg(mu, float(-0.2)).mul(0.35)).mul(exp(tau.negate())), more = hg(mu, float(0.35)).mul(0.5).add(0.042).mul(exp(tau.mul(-0.5))), open = mix(0.36, 1.0, smoothstep(0.46, 0.84, fold)).toConst();
            const lit = uSunColor.mul(pale.mul(single).add(pale.mul(pale).mul(more)).add(pale.mul(pale).mul(exp(tau.mul(-0.09)).mul(0.02)))).mul(mix(0.6, 1.0, open)).mul(mix(0.62, 1.3, faced)).mul(1.75);
            // (its underside sees the ground and not the sky)
            const high = saturate(y.div(HIGH * 0.5)), under = saturate(m.d.mul(m.lean).mul(al).div(m.wide).mul(0.62).add(0.5)), sky = skyLookup(vec3(0, 1, 0)).mul(high.mul(0.25).add(0.42)).mul(mix(1.25, 0.5, under)).add(skyLookup(vec3(dir.x, 0.25, dir.z)).mul(0.2)).mul(pale).mul(open);
            const c = atmosphere.throughAir(lit.add(sky), cameraPosition, cameraPosition.add(dir.mul(max(reach, 0.1)))), much = saturate(float(1).sub(through).div(0.97)).mul(quality.taa ? 0.94 : 1).toConst();
            out.assign(vec4(c.mul(much), much));
        });
        // the gas in the crater, for the rays that go down into it
        const mid = dot(ro.xz, rd.xz).negate().div(max(dot(rd.xz, rd.xz), 0.02)).toConst(), low = ro.add(rd.mul(mid)).toConst();
        If(dot(low.xz, low.xz).lessThan(IN * IN).and(low.y.greaterThan(-50)).and(low.y.lessThan(rim * 1.6)), () => {
            const { gas, fold: lap } = threads(ro, rd, solid), much = float(1).sub(exp(gas.x.mul(activity.mul(0.5).add(0.5)).mul(-0.62))).toConst(), y = gas.y;
            // the wall of the crater keeps the sun off it until it is well up; near the lava it is lit from below
            const slant = max(sun.xz.length(), 1e-3), over = y.add(gas.z.mul(sun.x.negate()).sub(gas.w.mul(sun.z)).div(slant).add(VOLCANO.rim).mul(sun.y.div(slant))).sub(rim);
            const mu = dot(dir, uSunDir), lit = uSunColor.mul(hg(mu, float(0.6)).mul(0.6).add(0.05)).mul(smoothstep(-9.0, 9.0, over));
            // (and what has only just left the melt is hot and clear yet: there the sun finds little to whiten)
            const c = lit.mul(1.1).mul(exp(y.div(-8)).mul(-0.8).add(1)).add(skyLookup(vec3(0, 1, 0)).mul(smoothstep(-4.0, 34.0, y).mul(0.2).add(0.035))).mul(vec3(0.84, 0.83, 0.82)).mul(mix(0.42, 1.35, lap)).add(vec3(1.0, 0.25, 0.04).mul(exp(y.div(-12)).mul(0.3).add(exp(y.div(-3.2)).mul(2.8))).mul(activity.mul(1.6).add(1.5)).mul(mix(1.25, 0.8, lap)));
            // (the smoke above it is nearer or further by turns, and either is thin where both are seen)
            // (close over the melt it is clear still, and only glows: what lies behind it shows through)
            out.assign(out.add(vec4(c.mul(much), much.mul(smoothstep(-3.0, 13.0, y).mul(0.8).add(0.2))).mul(out.a.oneMinus())));
        });
        return out;
    })();

    const g = new THREE.BoxGeometry(1100, HIGH, 430); g.translate(460, HIGH / 2, 0);
    const mesh = new THREE.Mesh(g, mat);
    mesh.position.set(at.x, at.y, at.z); mesh.rotation.y = -Math.atan2(WIND[1], WIND[0]);
    mesh.frustumCulled = true; mesh.renderOrder = 18; mesh.name = 'plume';
    return mesh;
}
