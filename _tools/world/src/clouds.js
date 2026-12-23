// Fair-weather cumulus and a little cirrus above it.
//
// Where the clouds are is decided once, on the CPU: a square of sky with towers of rounded domes standing on one
// level, repeated for ever and carried along by the wind. It is kept as heights (how far a cloud reaches above
// its base here; outside, how far off the nearest one is), which gives three things for one small texture: a ray
// can stride across clear air, the domes have a true shape and perspective, and the shade they cast on the
// island is worked out from the very same towers.
//
// What a cloud looks like is decided along each ray: the domes are swollen and creased by cellular noise at five
// sizes, from a hundred and fifty metres down to six, and lit by how much cloud lies between a point and the
// sun. With frames gathered over time a few dozen steps a pixel are enough for a hard edge.
import * as THREE from 'three/webgpu';
import {
    Fn, If, Loop, Break, Continue, uniform, texture, texture3D, uv, vec2, vec3, vec4, float, int, uvec3, uint, max, min, exp, sqrt, mix, dot, fract, floor, length, clamp, saturate, pow, abs, atan, select, sin, cos, renderGroup,
} from 'three/tsl';
import { smoothstep, grain } from './tsl.js';
import { mulberry32, fbm2, clamp as cl, smoothstep as ss } from './noise.js';
import { dataTexture } from './textures.js';

export const TILE = 12800, N = 512, BASE = 960, TOP = 900;         // the square of sky; the level clouds stand on, and the most they rise above it
const FAR = 52000, EARTH = 6371000, ASIDE = 62, LOW = -30;         // how far a billow may swell sideways; how far a base may hang below its level
const WIND = [0.93, 0.367];                                        // the way everything here drifts: east-south-east
const SPEED = 7;                                                   // metres a second
const TWO_PI = 6.283185307179586;

// ---- where the clouds are (CPU) ------------------------------------------------------------------
export function bakeCloudField(sunDir, seed = 20, cover = 0.14) {
    const rnd = mulberry32(seed), cell = TILE / N, wrap = (i) => ((i % N) + N) % N;
    let T = new Float32Array(N * N).fill(-1500);
    const size = new Float32Array(N * N).fill(0.4);
    // raise the ground of the pattern to a dome (radius r, height y), and outside it to the distance from its edge
    const splat = (cx, cz, r, y, reach, g) => {
        const i0 = Math.floor((cx - reach) / cell), i1 = Math.ceil((cx + reach) / cell), j0 = Math.floor((cz - reach) / cell), j1 = Math.ceil((cz + reach) / cell), rr = 1 / (r * r);
        for (let j = j0; j <= j1; j++) {
            const dz = (j + 0.5) * cell - cz, row = wrap(j) * N;
            for (let i = i0; i <= i1; i++) {
                const dx = (i + 0.5) * cell - cx, qq = dx * dx + dz * dz, k = qq * rr, v = k < 1 ? (y > 0 ? y * Math.pow(1 - Math.pow(k, 1.25), 0.62) : -1500) : r - Math.sqrt(qq), o = row + wrap(i);
                if (v > T[o]) { T[o] = v; size[o] = g; }
            }
        }
    };
    let area = 0;
    for (let k = 0; k < 6000 && area < cover * TILE * TILE; k++) {
        const x = rnd() * TILE, z = rnd() * TILE;
        // they gather in loose rows down the wind, with clear lanes between
        const a = (x * WIND[0] + z * WIND[1]) / TILE, b = (-x * WIND[1] + z * WIND[0]) / TILE;
        const want = 0.5 + 0.9 * fbm2((x / TILE) * 3 + 0.3, (z / TILE) * 3 + 0.7, 3, 2, 0.5, 3) + 0.12 * Math.sin(b * TWO_PI * 5 + 1.5 * Math.sin(a * TWO_PI));
        if (rnd() > ss(0.44, 0.8, want)) continue;
        // many small ones to every large one
        const R = 95 / Math.pow(1 - rnd() * 0.965, 0.6), g = cl(R / 430, 0.26, 1);
        const big = ss(110, 330, R), H = Math.min(TOP * 0.93, R * ((0.42 + 0.33 * big) + (0.35 + 0.35 * big) * rnd()) + 30), n = 5 + Math.round(R / 38), long = 2.1 - 0.75 * big;
        for (let t = 0; t < n; t++) {
            const an = rnd() * TWO_PI, d = t === 0 ? 0 : Math.sqrt(rnd()) * 0.88, s = d * R, dx = Math.cos(an) * s * long, dz = Math.sin(an) * s * 0.8;
            // (a cloud is a crowd of heads, each at its own age: the tallest stands anywhere but in the middle, and some have already sunk;
            // none is much taller than it is wide, or it would be a sugar loaf)
            const r = R * (0.3 + 0.27 * rnd()) * (1.1 - 0.35 * d), y = Math.min(r * 1.45 + 20, H * (1 - 0.6 * d * d) * (0.34 + 0.7 * Math.pow(rnd(), 0.7)) * (t === 0 ? 0.72 : 1));
            // (followed further out than any billow can swell a cloud: cut short, the billow would end in a wall)
            splat(x + dx * WIND[0] - dz * WIND[1], z + dx * WIND[1] + dz * WIND[0], r, y, r + 420, g);
        }
        splat(x, z, R * 1.5, 0, R * 1.5 + 1500, g);
        area += Math.PI * R * R * 0.8;
    }
    // (softened by two cells: read between its cells, a sheer wall would show them as flutes, a curtain hung in the cloud)
    for (const [di, dj] of [[1, 0], [0, 1], [1, 0], [0, 1], [1, 0], [0, 1]]) { const B = new Float32Array(N * N); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) B[j * N + i] = T[j * N + i] * 0.5 + 0.25 * (T[wrap(j + dj) * N + wrap(i + di)] + T[wrap(j - dj) * N + wrap(i - di)]); T = B; }
    // (and how big the cloud is changes smoothly from one to the next: it sets how far the billows swell, and a step in it is a step in the cloud)
    let G = size;
    for (let k = 0; k < 6; k++) { const B = new Float32Array(N * N), di = k & 1, dj = 1 - di; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { let a = 0; for (let m = -3; m <= 3; m++) a += G[wrap(j + dj * m) * N + wrap(i + di * m)]; B[j * N + i] = a / 7; } G = B; }
    // How high the highest cloud within ASIDE of each place reaches: billows also swell sideways, out of a tall flank, and a ray that goes by has to know
    const W = new Float32Array(N * N), wide = Math.ceil(ASIDE / cell), disc = [];
    for (let v = -wide; v <= wide; v++) for (let u = -wide; u <= wide; u++) if (u * u + v * v <= (wide + 0.3) ** 2) disc.push([u, v]);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { let m = -1e4; for (const [u, v] of disc) { const q = T[wrap(j + v) * N + wrap(i + u)]; if (q > m) m = q; } W[j * N + i] = m; }
    const half = THREE.DataUtils.toHalfFloat, data = new Uint16Array(N * N * 4);
    // How much sunlight comes through to each point of the level the clouds stand on, looking up the sunbeam
    const shade = new Float32Array(N * N), ax = sunDir.x / sunDir.y, az = sunDir.z / sunDir.y, K = 14, dh = TOP / K, dl = dh * Math.sqrt(1 + ax * ax + az * az);
    for (let k = 0; k < K; k++) {
        const h = (k + 0.5) * dh, u = Math.round((ax * h) / cell), v = Math.round((az * h) / cell);
        for (let j = 0; j < N; j++) { const row = wrap(j + v) * N; for (let i = 0; i < N; i++) { const q = T[row + wrap(i + u)] - h + 30; if (q > 0) shade[j * N + i] += (q > 70 ? 1 : q / 70) * dl; } }
    }
    // and how high the shade of the clouds up-sun stands at each place: whatever is that far below it is in the dark
    let line = new Float32Array(N * N).fill(-1500); const flat = Math.hypot(sunDir.x, sunDir.z), sl = sunDir.y / flat;
    for (let k = 3; k < 60; k++) {
        const d = k * cell, u = Math.round((sunDir.x / flat) * k), v = Math.round((sunDir.z / flat) * k), drop = d * sl;
        for (let j = 0; j < N; j++) { const row = wrap(j + v) * N; for (let i = 0; i < N; i++) { const q = T[row + wrap(i + u)] - drop, o = j * N + i; if (q > line[o]) line[o] = q; } }
    }
    // (It is read off a plan, so on a wall every step in it is an upright line: one side of a head white, the other grey, as if cut with a knife. The
    // edge of such a shade is as soft as the tops it falls through are ragged.)
    for (let k = 0; k < 4; k++) { const B = new Float32Array(N * N), di = k & 1, dj = 1 - di; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { let a = 0; for (let m = -2; m <= 2; m++) a += Math.max(line[wrap(j + dj * m) * N + wrap(i + di * m)], -300); B[j * N + i] = a / 5; } line = B; }
    for (let o = 0; o < N * N; o++) { shade[o] = Math.exp(-shade[o] / 95); data[o * 4] = half(T[o]); data[o * 4 + 1] = half(G[o]); data[o * 4 + 2] = half(line[o]); data[o * 4 + 3] = half(W[o]); }
    const tex = dataTexture(data, N, N, { type: THREE.HalfFloatType, repeat: true });
    return { tex, shade, N, T };
}

// ---- the noise they are made of (GPU, once) --------------------------------------------------------
// A cube that repeats: r, g, b = rounded cells, small, smaller and smallest; a = soft billows
function createNoiseVolume(S) {
    const rt = new THREE.RenderTarget3D(S, S, S, { depthBuffer: false, type: THREE.UnsignedByteType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
    rt.texture.wrapR = THREE.RepeatWrapping; rt.texture.name = 'cloud noise'; rt.texture.generateMipmaps = false;
    const uZ = uniform(0);
    const rand = Fn(([c, per]) => {
        const v = uvec3(c.add(per.mul(4)).mod(per)).mul(uint(1664525)).add(uint(1013904223)).toVar();
        v.x.addAssign(v.y.mul(v.z)); v.y.addAssign(v.z.mul(v.x)); v.z.addAssign(v.x.mul(v.y));
        v.assign(v.bitXor(v.shiftRight(uvec3(16, 16, 16))));
        v.x.addAssign(v.y.mul(v.z)); v.y.addAssign(v.z.mul(v.x)); v.z.addAssign(v.x.mul(v.y));
        return vec3(v.shiftRight(uvec3(8, 8, 8))).div(16777216.0);
    });
    const cells = Fn(([p, per]) => {
        const c = floor(p).toConst(), f = fract(p).toConst(), d = float(9).toVar();
        Loop({ start: int(-1), end: int(1), type: 'int', condition: '<=', name: 'x' }, { start: int(-1), end: int(1), type: 'int', condition: '<=', name: 'y' }, { start: int(-1), end: int(1), type: 'int', condition: '<=', name: 'z' }, ({ x, y, z }) => {
            const o = vec3(float(x), float(y), float(z)), q = o.add(rand(c.add(o), per)).sub(f);
            d.assign(min(d, dot(q, q)));
        });
        // (one less the square of the distance: a round cap over every seed, and a crease where two meet)
        return saturate(float(1).sub(d));
    });
    const soft = Fn(([p, per]) => {
        const c = floor(p).toConst(), f = fract(p).toConst(), u = f.mul(f).mul(f).mul(f.mul(f.mul(6).sub(15)).add(10)).toConst();
        const g = (x, y, z) => { const o = vec3(x, y, z); return dot(rand(c.add(o).add(37), per).mul(2).sub(1), f.sub(o)); };
        const a = mix(mix(g(0, 0, 0), g(1, 0, 0), u.x), mix(g(0, 1, 0), g(1, 1, 0), u.x), u.y), b = mix(mix(g(0, 0, 1), g(1, 0, 1), u.x), mix(g(0, 1, 1), g(1, 1, 1), u.x), u.y);
        return mix(a, b, u.z);
    });
    const mat = new THREE.NodeMaterial();
    mat.fragmentNode = Fn(() => {
        const p = vec3(uv(), uZ).toVar();
        const n = soft(p.mul(4), float(4)).add(soft(p.mul(8), float(8)).mul(0.5)).add(soft(p.mul(16), float(16)).mul(0.25)).add(soft(p.mul(32), float(32)).mul(0.125));
        return vec4(cells(p.mul(5), float(5)), cells(p.mul(11), float(11)), cells(p.mul(24), float(24)), saturate(n.mul(0.62).add(0.5)));
    })();
    const quad = new THREE.QuadMesh(mat); quad.name = 'cloud noise';
    let done = false;
    const bake = (renderer) => {
        if (done) return; done = true;
        const prev = renderer.getRenderTarget(), layer = renderer.getActiveCubeFace();
        for (let z = 0; z < S; z++) { uZ.value = (z + 0.5) / S; renderer.setRenderTarget(rt, z); quad.render(renderer); }
        renderer.setRenderTarget(prev, layer); mat.dispose();
    };
    return { tex: rt.texture, bake };
}

export function createClouds({ sunDir, field, noiseTex, quality, skyLookup, uSunDir, uSunColor, hg }) {
    const Q = quality.clouds;                                     // steps along a ray, steps toward the sun, size of the noise
    const volume = createNoiseVolume(Q.noise);
    // where the wind has carried the pattern to: added to a place in the world to find its place in the pattern
    const uDrift = uniform(new THREE.Vector2()).setGroup(renderGroup), uChurn = uniform(0).setGroup(renderGroup);
    const run = vec2(sunDir.x / sunDir.y, sunDir.z / sunDir.y);

    // The sky right over the island is kept open, so the view down on it from above is never shut off:
    // clouds shrink as they come over it and grow again beyond. 1 out at sea, 0 over the middle.
    const roomFor = (xz) => smoothstep(700.0, 2100.0, length(xz.sub(vec2(-40, 60))));

    // (Seen from the side their level bases would lie one behind the other like boards. So the farther out the fewer of them there are:
    // only the tall ones stand on the horizon, with the haze between them.)
    // x: how far a cloud reaches above its base here, or how far off the nearest is (below zero); y: how big it is; z: how high the shade
    // of the clouds up-sun stands; w: how far the highest cloud within ASIDE of here reaches
    const lessen = (xz) => { const away = length(xz.sub(vec2(-40, 60))).toConst(); return smoothstep(2100.0, 700.0, away).mul(850).add(smoothstep(7000.0, 34000.0, away).mul(210)); };
    const column = (xz, drift) => { const f = texture(field.tex, xz.add(drift).div(TILE)).level(0), less = lessen(xz).toConst(); return vec4(f.x.sub(less), f.y, f.z.sub(less), f.w.sub(less)); };

    // metres inside the cloud (below zero outside). p.y is counted from the clouds' base.
    // (whole numbers of them to a square of sky, so the pattern still meets itself when the drift comes round)
    const VOL = TILE / 13, FINE = TILE / 89;
    const REACH = 150, roomTo = (p, col) => col.w.sub(max(p.y, 0)).add(col.y.mul(REACH));
    const body = (p, col, drift, churn, still = false) => {
        const q = vec3(p.x.add(drift.x), p.y.sub(churn), p.z.add(drift.y)).div(VOL);
        const n = texture3D(volume.tex, q, 0);
        // (Past the outline of its domes a cloud is torn: shreds and thin veils that reach over to the next head, with no hard edge of their own.
        // A crisp one a few metres across would be a crumb in the sky.)
        // (The domes are heights over a plan. Were the billows laid on top of them only, the flank of a tall one would go up as straight as a ruler: so
        // they also swell sideways, by looking up the height a little beside the place.)
        const aside = vec2(n.r.sub(0.62).mul(1.3).add(n.b.sub(0.62).mul(1.2)), n.a.sub(0.5).mul(2.0).add(n.g.sub(0.62).mul(1.6))).toConst(), top = col.x.toVar(), dusk = col.z.toVar();
        // (only where there is a flank: over the back of a cloud a place and the one beside it are as high as each other. And its shade does not ask.)
        const steep = smoothstep(18.0, 60.0, col.w.sub(col.x)).toConst();
        // (nor is it asked for where even the highest cloud round about would not reach: there the ray only wants to know how far it may go)
        const might = col.w.sub(p.y).mul(0.62).add(n.r.sub(0.62).mul(165).add(n.g.sub(0.62).mul(78)).add(n.b.sub(0.62).mul(34)).add(n.a.sub(0.5).mul(90)).add(18).mul(col.y)).toConst();
        if (!still) If(steep.greaterThan(0), () => { top.assign(col.w); If(might.greaterThan(-45), () => { const there = texture(field.tex, p.xz.add(drift).add(aside.mul(2.2).div(max(length(aside).mul(2.2), 1)).mul(steep).mul(ASIDE * 0.9)).div(TILE)).level(0).xz.sub(lessen(p.xz)).toConst(); top.assign(there.x); dusk.assign(there.y); }); });
        const torn = smoothstep(15.0, -50.0, top).mul(0.75).toConst();
        const swell = n.r.sub(0.62).mul(165).add(n.g.sub(0.62).mul(78)).add(n.b.sub(0.62).mul(34)).add(n.a.sub(0.5).mul(90)).add(torn.mul(24));
        // (the base is where rising air reaches its dew point: nearly level, and only a little ragged)
        // (Not on one level from end to end, though: seen from the side that is a line drawn with a ruler. And no hollow goes in deep, or it is a hole
        // punched into the grey.)
        const on = p.xz.add(drift).mul(TWO_PI / TILE).toConst(), sag = sin(on.x.mul(9).add(on.y.mul(5))).add(sin(on.y.mul(14).sub(on.x.mul(6)).add(1.3))).mul(12);
        // (What hangs lower hangs the less the lower it would, and nothing comes down to LOW: there the rays begin, and would cut it off level. They begin no
        // deeper than they must, for one that climbs slowly spends half its steps in the first few metres.)
        const hang = sag.sub(max(n.a, 0.37).sub(0.5).mul(150)).sub(n.g.sub(0.5).mul(46)).sub(n.b.mul(16)).toConst(), up = p.y.sub(hang.div(max(hang.negate(), 0).div(36).add(1)));
        // (no billow stands out further than REACH: a ray strides across the air by that promise, and what broke it would be cut off sheer)
        return { s: min(min(top.sub(p.y).mul(0.62).add(swell.mul(col.y)), roomTo(p, col)), up.mul(0.62)), crease: n.g.mul(0.55).add(n.b.mul(0.45)), worn: max(smoothstep(0.42, 0.68, n.a), torn), up, torn, top, dusk, size: col.y, knob: n.r.mul(0.35).add(n.g.mul(0.4)).add(n.b.mul(0.25)) };
    };
    // the smallest billows, laid over that
    const grit = (p, drift, churn) => texture3D(volume.tex, vec3(p.x.add(drift.x), p.y.sub(churn.mul(1.6)), p.z.add(drift.y)).div(FINE), 0);
    const curls = (f) => f.r.sub(0.62).mul(30).add(f.g.sub(0.62).mul(17)).add(f.b.sub(0.62).mul(9));
    // (where a cloud is growing its edge is as sharp as a wall; where it is dying the dry air has eaten into it, and it frays out)
    // (`blur`: seen over so many metres, the edge is that much softer)
    const thick = (s, y, worn, blur = 0) => saturate(s.add(blur * 0.45).div(mix(13, 62, worn).add(blur * 0.9))).mul(mix(0.3, 1.0, smoothstep(-20.0, 260.0, y)));

    const SIGMA = 0.07;                                           // how fast a dense cloud puts out light, per metre
    // `steps`, `sunSteps`: how finely; `jitter`: a number from 0 to 1. Returns light (rgb) and what still gets through (a)
    const march = (ro, rd, { steps, sunSteps, jitter, two = false, drift, churn, limit = null, fine = true, sky, from = null, mark = null }) => Fn(() => {
        const mu = dot(rd, uSunDir), flat = max(length(rd.xz), 1e-3).toConst();
        const y0 = ro.y.sub(BASE).toConst(), low = float(LOW), high = float(TOP);
        // where the ray meets a level: the sea curves away, and a far cloud stands that much lower
        const meet = (h) => { const c = h.sub(y0), dy = rd.y; return c.mul(2).div(max(dy.add(sqrt(max(dy.mul(dy).add(c.mul(2 / EARTH)), 0))), 1e-6)); };
        const t0 = float(0).toVar(), t1 = float(-1).toVar();
        If(y0.lessThan(low), () => { t0.assign(meet(low)); t1.assign(meet(high)); If(rd.y.lessThan(-0.012), () => { t1.assign(-1); }); })
            .ElseIf(y0.lessThan(high), () => { t1.assign(select(rd.y.greaterThan(0), meet(high), low.sub(y0).div(min(rd.y, -1e-4)))); })
            .Else(() => { If(rd.y.lessThan(-1e-4), () => { t0.assign(high.sub(y0).div(rd.y)); t1.assign(low.sub(y0).div(rd.y)); }); });
        t1.assign(min(t1, limit ? min(limit, FAR) : float(FAR)));
        // (`from`: how far off the first cloud is, if that is known already)
        if (from) t0.assign(max(t0, from.mul(0.985).sub(40)));
        // (Seen from above, what is left of a cloud where the sky over the island opens is a slip a few metres deep: a ray that comes down through it
        // meets it or steps over it, and it would be a patch of dots. So such a slip is let go thin, and a steep ray takes shorter strides.)
        const steep = smoothstep(-0.3, -0.8, rd.y).toConst();
        const through = float(1).toVar(), t = float(t0).add(max(t0.mul(0.0036), 17).mul(jitter)).toVar(), stride = mix(0.62, 0.95, jitter).toConst(), reach = float(0).toVar(), weight = float(0).toVar();
        // Lighting every point along the ray would cost far too much, and lighting one of them taken by chance would show
        // as grain wherever a white cloud stands behind a grey one. So the points are gathered into two heaps, the cloud
        // that is met first and whatever stands well behind it, and the middle of each is lit. (On small machines: one heap.)
        const heap = () => ({ at: vec4(0).toVar(), what: vec4(0).toVar(), reach: float(0).toVar() });
        // (They are told apart by the air between them. The middle of two heads with air between lies in that air, where the sun shines
        // unhindered: every head would be drawn round with a thin white line. With one heap to fill, what the ray has only
        // brushed past is all but forgotten when it meets the next.)
        const A = heap(), B = two ? heap() : null, first = float(-1).toVar(), gap = float(0).toVar();
        const open = (far) => { if (two) gap.addAssign(select(first.lessThan(0), 0, far)); else gap.assign(1); };
        const forget = () => If(gap.greaterThan(0), () => { const keep = smoothstep(0.3, 0.8, weight).mul(0.96).add(0.04).toConst(); A.at.mulAssign(keep); A.what.mulAssign(keep); A.reach.mulAssign(keep); gap.assign(0); });
        If(t1.greaterThan(t0), () => {
            // (A ray that has gone on for long without meeting anything runs along beside a cloud. The longer it does so, the longer are its strides: given up
            // before it is through it would leave a slit there.)
            Loop(steps, ({ i }) => {
                If(t.greaterThan(t1).or(through.lessThan(0.08)), () => { Break(); });
                const px = max(t.mul(0.0025), float(10.5)).toConst(), hurry = max(float(i).sub(steps * 0.4), 0).mul(5 / steps).add(1).toConst();
                const p = ro.add(rd.mul(t)).toVar(); p.y.addAssign(t.mul(t).mul(0.5 / EARTH).sub(BASE));
                const col = column(p.xz, drift).toConst();
                const wide = mark ? t.mul(0.008).add(25).toConst() : float(0);
                const clear = roomTo(p, col).add(wide).toConst();
                // (a ray that comes down steeply from above falls toward the tops as fast as it goes along: it may leap no further
                // than that, or it lands on the far side of a low cloud, and that cloud is dots)
                If(clear.lessThan(0), () => { t.addAssign(max(clear.negate().mul(stride).div(max(max(flat, rd.y.mul(-1.9)), 0.35)), px.mul(1.5))); open(200); Continue(); });
                const b = body(p, col, drift, churn), s = float(b.s).toVar(), crease = float(b.crease).toVar();
                const near = fine ? smoothstep(18000.0, 3000.0, t).mul(mix(0.6, 1.0, col.y)).toConst() : float(0);
                // (they reach out some twenty metres, over a torn edge twice that: farther off than that they change nothing)
                if (fine) If(s.greaterThan(b.torn.mul(-26).sub(22)).and(s.lessThan(60)), () => {
                    const f = grit(p, drift, churn).toConst();
                    s.addAssign(curls(f).mul(near).mul(b.torn.mul(1.2).add(1))); crease.assign(mix(crease, crease.mul(0.5).add(f.r.mul(0.3)).add(f.g.mul(0.2)), near));
                });
                if (mark) If(mark.greaterThan(FAR).and(s.greaterThan(wide.negate())), () => { mark.assign(t); });
                If(s.lessThanEqual(0), () => {
                    // (`s` counts the height, and beside a flank that says nothing of how near it is: there the strides are short)
                    const far = max(min(s.negate().mul(stride).mul(steep.mul(-0.5).add(1)), select(col.w.greaterThan(p.y), t.mul(0.012).add(58).mul(hurry), 1e5)), px.mul(1.7).mul(hurry)).toConst(); t.addAssign(far); open(far); Continue();
                });
                const ds = min(px.mul(mix(3.2, 1.3, through)), t1.sub(t).add(1)).toConst();
                const a = float(1).sub(exp(thick(s, p.y, b.worn).mul(ds).mul(smoothstep(20.0, 190.0, col.x).oneMinus().mul(steep).oneMinus()).mul(-SIGMA))).toConst(), w = a.mul(through).toConst();
                const put = (h, w) => { h.at.addAssign(vec4(p, 1).mul(w)); h.what.addAssign(vec4(b.top, b.dusk, crease, near).mul(w)); h.reach.addAssign(t.mul(w)); };
                if (two) {
                    If(first.lessThan(0), () => { first.assign(t); });
                    const behind = max(smoothstep(260.0, 900.0, t.sub(first)), smoothstep(8.0, 60.0, gap)).mul(w).toConst(); put(A, w.sub(behind)); put(B, behind);
                } else { forget(); put(A, w); }
                weight.addAssign(w);
                through.mulAssign(float(1).sub(a));
                t.addAssign(ds);
            });
        });
        const light = vec3(0).toVar();
        // (a ray that ran out of steps has not found the sky empty: whoever asks where to begin looking begins here)
        if (mark) If(mark.greaterThan(FAR).and(t.lessThan(t1)), () => { mark.assign(t); });
        If(weight.greaterThan(1e-5), () => {
            const silver = smoothstep(0.04, 0.5, through).mul(0.75).add(0.25).toConst();
            const lit = (h, sunSteps) => {
                const all = max(h.at.w, 1e-9).toConst(), at = h.at.xyz.div(all).toConst(), what = h.what.div(all).toConst();
                // toward the sun: a few strides, each longer than the last and each looking less sharply: taken as all or nothing,
                // three or four looks would leave a cloud three or four flat tones; and beyond them, what the clouds further up-sun take
                const tau = float(0).toVar();
                // The base of a cloud lies under the whole of it, and is its darkest part right out to its lower edge: what light comes down to it has
                // come through everything above. The few strides toward the sun miss that where the edge of the base is thin, and would draw a
                // white line under the grey. So it is told by the height over the base. (`frail`: how worn the edge is here, `bulge`: a billow or the hollow by it)
                const under = float(0).toVar(), frail = float(0).toVar(), bulge = float(0).toVar();
                let d = 0, w = 14;
                for (let k = 0; k < sunSteps; k++) {
                    const q = at.add(uSunDir.mul(d + w * 0.5)).toConst(), c = column(q.xz, drift).toConst(), b = body(q, c, drift, churn, true);
                    if (k === 0) { under.assign(smoothstep(130.0, 10.0, mix(b.up, q.y, 0.45)).mul(smoothstep(0.24, 0.75, b.size).mul(0.6).add(0.4))); frail.assign(b.worn); bulge.assign(smoothstep(0.54, 0.84, mix(b.knob, what.z, 0.25))); }
                    tau.addAssign(thick(fine && k < 2 ? b.s.add(curls(grit(q, drift, churn)).mul(what.w)) : b.s, q.y, b.worn, w).mul(w)); d += w; w *= 2.05;
                }
                // (that shade has a soft edge: it falls through ragged tops, and the light bends round them inside the cloud. Nor is it black: white walls stand
                // round it, and by their light it is a paler place in the cloud and not a hole.)
                tau.addAssign(smoothstep(-90.0, 260.0, what.y.sub(at.y)).pow(1.6).mul(120));
                // (With the sun behind the cloud the grey of the base passes into the glow over it, sooner toward the rim.)
                tau.addAssign(under.mul(150).mul(mix(1.0, smoothstep(-60.0, 260.0, what.x).mul(0.75).add(0.25), smoothstep(0.1, 0.75, mu))));
                // (Its bright rim is a few metres of thin cloud. Miles off that is far less than a pixel, and must not be drawn a pixel wide:
                // a dome with such an outline is a dome of glass.)
                tau.addAssign(smoothstep(5000.0, 17000.0, h.reach.div(all)).mul(20)); tau.mulAssign(SIGMA);
                const h01 = saturate(at.y.div(max(what.x, 60))).mul(under.mul(-0.7).add(1)).toConst(), fold = mix(what.z, 0.72, under.mul(0.7)).toConst(), open = mix(0.5, 1.0, smoothstep(0.35, 0.95, fold)).toConst();
                // sunlight inside a cloud has bounced many times: a sharp forward lobe where it is thin, and under
                // it two broad ones that reach much deeper
                // (The sharp one is the silver lining, and belongs to an edge with nothing but sky behind it. Where one head stands in front of
                // another, both would else be drawn round with a white line.)
                // (Nor is it a line of one width: broad and dazzling where a billow's thin edge bulges toward the sun, next to nothing where the edge is worn
                // or lies in a hollow, and none along the base.)
                const rim = silver.mul(mix(1.9, 0.2, frail)).mul(mix(0.3, 1.0, bulge)).mul(under.oneMinus()), deep = tau.mul(mix(0.7, 2.2, frail)).toConst();
                const lobe = hg(mu, float(0.78)).mul(0.9).mul(rim), wide = hg(mu, float(-0.25)).mul(0.25), mid = hg(mu, float(0.42)).mul(0.55).add(0.078);
                // (and it does not end where the rim does: part of it goes on inward and fades there, over the first billows)
                const sun = lobe.mul(exp(deep.negate()).mul(0.62).add(exp(deep.mul(-0.33)).mul(0.3))).add(wide.mul(exp(tau.negate()).mul(0.62).add(exp(tau.mul(-0.33)).mul(0.3)))).add(mid.mul(exp(tau.mul(-0.28)))).add(exp(tau.mul(-0.07)).mul(0.035));
                // from the sky above, from the bright air all round, and a little off the sea below
                const amb = skyLookup(vec3(0, 1, 0)).mul(mix(0.18, 0.62, h01)).add(skyLookup(vec3(rd.x, 0.25, rd.z)).mul(mix(0.16, 0.26, h01))).add(uSunColor.mul(vec3(0.021, 0.023, 0.024)).mul(mix(1.0, 0.5, h01))).mul(open);
                // Daylight also soaks down through the cloud from its top. Under the middle of a big one little of it arrives, toward
                // the rim and through the thin places more and more: that is what gives a base its shape
                const above = max(max(what.x.sub(at.y), 0), under.mul(330)).mul(mix(1.35, 0.6, fold)), soaked = uSunColor.mul(0.072).add(skyLookup(vec3(0, 1, 0)).mul(0.3)).mul(exp(above.mul(-1 / 270)));
                // A head in another's shade, or with the sun behind it, has only the sky's light, and that comes from all sides. What still shows its
                // billows is how much of the sky each hollow between them sees: there that counts for more than on a side in the sun.
                const dim = smoothstep(1.2, 5.0, tau).toConst(), hollow = mix(1.0, smoothstep(0.56, 0.84, fold).mul(0.42).add(0.66), dim).toConst();
                // On the side in the sun the billows stand out by themselves: bright where they bulge toward it, dimmer round their flanks, and each hollow
                // between them half shut to the light. Down at the base there are none.
                const round = mix(1.0, exp(tau.mul(tau).div(tau.add(1.2)).mul(-0.4)).mul(0.62).add(0.78), smoothstep(0.6, 0.0, mu)), relief = mix(1.0, bulge.mul(0.34).add(0.76).mul(round), under.oneMinus());
                // (A kilometre up the sun has come through less of the dust, and is whiter than down here.)
                return uSunColor.mul(vec3(0.97, 1.0, 1.07)).mul(sun).mul(relief).mul(mix(0.8, 1.0, open)).mul(1.55).add(amb).add(soaked.mul(h01.oneMinus())).mul(hollow);
            };
            if (two) {
                // (a heap too small to be seen goes in with the other)
                const share = B.at.w.div(weight).toConst(), back = select(share.lessThan(0.06), 0, select(share.greaterThan(0.94), 1, share)).toConst();
                If(back.lessThan(1), () => { light.addAssign(lit(A, sunSteps).mul(float(1).sub(back))); });
                If(back.greaterThan(0), () => { light.addAssign(lit(B, Math.max(2, sunSteps - 1)).mul(back)); });
                reach.assign(A.reach.add(B.reach).div(weight));
            } else { light.assign(lit(A, sunSteps)); reach.assign(A.reach.div(max(A.at.w, 1e-9))); }
            // the air in front of it dims what is far off, blue first, and puts the sky's own light in its place;
            // the furthest melt into the horizon
            const air = exp(vec3(1.5e-5, 1.95e-5, 2.7e-5).mul(reach).mul(smoothstep(6000.0, 34000.0, reach).mul(0.75).add(1.0)).negate());
            const gone = saturate(through.sub(0.08).div(0.92)); through.assign(mix(gone, 1.0, smoothstep(9000.0, 42000.0, reach)));
            light.assign(mix(sky, light, air).mul(float(1).sub(through)));
        });
        return vec4(light, through);
    })();

    // cirrus: ice, far above. Fibres drawn out along the high wind, in patches; thin enough to see the blue through
    const cirrus = (ro, rd, drift, sky) => Fn(() => {
        const t = float(8800).div(max(rd.y.add(0.015), 0.03)), p = ro.xz.add(rd.xz.mul(t)).add(drift.mul(1.6)).toConst();
        const u = p.x.mul(0.78).add(p.y.mul(0.625)).toConst(), v = p.y.mul(0.78).sub(p.x.mul(0.625)).toConst();
        const w = texture3D(volume.tex, vec3(u.div(90000), v.div(52000), 0.13), 0).a.sub(0.5).toConst();
        const where = smoothstep(0.5, 0.72, texture3D(volume.tex, vec3(u.div(150000).add(0.61), v.div(88000), 0.41), 0).a);
        const v1 = v.add(w.mul(6500)).toConst();
        const a = texture3D(volume.tex, vec3(u.div(88000), v1.div(13000), 0.7), 0).a, b = texture3D(volume.tex, vec3(u.div(30000), v1.div(3600), 0.27), 0).a, c = texture3D(volume.tex, vec3(u.div(15000), v1.div(1500), 0.9), 0).a;
        const f = smoothstep(0.44, 0.92, a.mul(0.5).add(b.mul(0.34)).add(c.mul(0.2))).mul(where).mul(smoothstep(0.03, 0.22, rd.y));
        const mu = dot(rd, uSunDir), lit = uSunColor.mul(hg(mu, float(0.7)).mul(0.9).add(0.105)).add(sky.mul(0.35));
        return vec4(lit, f.mul(0.42));
    })();

    // ---- the whole sky as a picture: what the water mirrors, and on small machines what the dome itself shows.
    // Across: the compass. Up: the square root of the height, so the horizon gets most of it.
    const W = Q.mapW, H = Q.mapH;
    const mapUV = (d) => vec2(atan(d.z, d.x.add(1e-6)).div(TWO_PI).add(0.5), sqrt(clamp(d.y, 0.0, 1.0)).mul(1 - 1 / H).add(0.5 / H));
    const makeMap = (skyOf) => {
        const target = () => { const r = new THREE.RenderTarget(W, H, { depthBuffer: false, type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping }); r.texture.name = 'sky map'; return r; };
        // (Where the dome fades from the last picture to this one both are on show, and neither may be drawn into: the strips of a third, half done, would be
        // seen beside what they replace, with a seam straight up the sky between them. Elsewhere only the finished one is read, and two will do.)
        const rts = Q.direct ? [target(), target()] : [target(), target(), target()], now = texture(rts[0].texture), was = texture(rts[1].texture), uBlend = uniform(1);
        const uEye = uniform(new THREE.Vector3(0, 60, 0)), uD = uniform(new THREE.Vector2()), uC = uniform(0);
        const mat = new THREE.NodeMaterial();
        mat.fragmentNode = Fn(() => {
            const q = uv(), a = q.x.sub(0.5).mul(TWO_PI), v = saturate(q.y.sub(0.5 / H).div(1 - 1 / H)), y = v.mul(v), r = sqrt(max(float(1).sub(y.mul(y)), 0));
            const rd = vec3(cos(a).mul(r), y, sin(a).mul(r)).toConst();
            // (the fourth channel: how far off the first cloud is in this direction, erring on the near side)
            const mark = float(FAR * 1.2).toVar(), c = skyOf(uEye, rd, { steps: Q.mapSteps, sunSteps: Q.mapSun, jitter: float(0.5), drift: uD, churn: uC, fine: Q.mapFine, mark }).toConst();
            return vec4(c, mark);
        })();
        const quad = new THREE.QuadMesh(mat); quad.name = 'sky map';
        let strip = 0, front = 0, first = true, blend = 1;
        // `strips`: how many frames one picture is spread over
        const update = (renderer, eye) => {
            const S = first ? 1 : Q.strips;
            if (strip === 0) { uEye.value.copy(eye); uD.value.copy(uDrift.value); uC.value = uChurn.value; }
            const next = (front + 1) % rts.length, back = rts[next], w = Math.ceil(W / S), prev = renderer.getRenderTarget(), clear = renderer.autoClear;
            back.scissorTest = S > 1; back.scissor.set(strip * w, 0, Math.min(w, W - strip * w), H);
            // (the small copies the water reads are only made when the picture is whole)
            back.texture.generateMipmaps = strip === S - 1;
            renderer.autoClear = false; renderer.setRenderTarget(back); quad.render(renderer); renderer.setRenderTarget(prev); renderer.autoClear = clear;
            blend = Math.min(1, blend + 1 / S); uBlend.value = blend;
            if (++strip >= S) { strip = 0; was.value = rts[front].texture; front = next; now.value = rts[front].texture; blend = first ? 1 : 0; uBlend.value = blend; first = false; }
        };
        // the nearest cloud in or next to a direction
        const nearest = (rd) => {
            const at = mapUV(rd).mul(vec2(W, H)).sub(0.5).floor().add(0.5).toConst(), read = (x, y) => now.sample(at.add(vec2(x, y)).div(vec2(W, H))).level(0).a;
            return min(min(read(0, 0), read(1, 0)), min(read(0, 1), read(1, 1)));
        };
        return { now, was, uBlend, nearest, update, invalidate() { first = true; strip = 0; } };
    };

    const update = (renderer, seconds) => {
        volume.bake(renderer);
        const k = SPEED * seconds;
        uDrift.value.set(-(WIND[0] * k) % TILE, -(WIND[1] * k) % TILE); uChurn.value = seconds * 1.1;
    };
    return { Q, march, cirrus, makeMap, mapUV, update, uDrift, uChurn, roomFor, run, volume, jitter: grain };
}
