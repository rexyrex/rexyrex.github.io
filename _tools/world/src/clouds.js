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
const FAR = 52000, EARTH = 6371000;
const WIND = [0.93, 0.367];                                        // the way everything here drifts: east-south-east
const SPEED = 7;                                                   // metres a second
const TWO_PI = 6.283185307179586;

// ---- where the clouds are (CPU) ------------------------------------------------------------------
export function bakeCloudField(sunDir, seed = 20, cover = 0.27) {
    const rnd = mulberry32(seed), cell = TILE / N;
    const T = new Float32Array(N * N).fill(-1500), G = new Float32Array(N * N).fill(0.4);
    const splat = (cx, cz, reach, g, f) => {
        const i0 = Math.floor((cx - reach) / cell), i1 = Math.ceil((cx + reach) / cell), j0 = Math.floor((cz - reach) / cell), j1 = Math.ceil((cz + reach) / cell);
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
            const v = f(Math.hypot((i + 0.5) * cell - cx, (j + 0.5) * cell - cz)), o = (((j % N) + N) % N) * N + (((i % N) + N) % N);
            if (v > T[o]) { T[o] = v; G[o] = g; }
        }
    };
    let area = 0;
    for (let k = 0; k < 4000 && area < cover * TILE * TILE; k++) {
        const x = rnd() * TILE, z = rnd() * TILE;
        // they gather in loose rows down the wind, with clear lanes between
        const a = (x * WIND[0] + z * WIND[1]) / TILE, b = (-x * WIND[1] + z * WIND[0]) / TILE;
        const want = 0.5 + 0.9 * fbm2((x / TILE) * 3 + 0.3, (z / TILE) * 3 + 0.7, 3, 2, 0.5, 3) + 0.12 * Math.sin(b * TWO_PI * 5 + 1.5 * Math.sin(a * TWO_PI));
        if (rnd() > ss(0.42, 0.78, want)) continue;
        // many small ones to every large one
        const R = 105 / Math.pow(1 - rnd() * 0.962, 0.62), g = cl(R / 430, 0.2, 1);
        const H = Math.min(TOP * 0.93, R * (0.72 + 0.6 * rnd()) + 40);
        const n = 4 + Math.round(R / 42);
        for (let t = 0; t < n; t++) {
            const an = rnd() * TWO_PI, d = t === 0 ? 0 : Math.sqrt(rnd()) * 0.85, s = d * R;
            const dx = Math.cos(an) * s * 1.3, dz = Math.sin(an) * s * 0.82;
            const cx = x + dx * WIND[0] - dz * WIND[1], cz = z + dx * WIND[1] + dz * WIND[0];
            const r = R * (0.27 + 0.27 * rnd()) * (1.12 - 0.35 * d), y = H * (1 - 0.72 * Math.pow(d, 1.6)) * (0.68 + 0.36 * rnd());
            splat(cx, cz, r + 260, g, (q) => (q > r ? r - q : y > r ? y - r + Math.sqrt(r * r - q * q) : y * Math.sqrt(1 - (q / r) * (q / r))));
        }
        splat(x, z, R * 1.5 + 1500, g, (q) => (q > R * 1.5 + 200 ? R * 1.5 - q : -1500));
        area += Math.PI * R * R * 0.8;
    }
    const half = THREE.DataUtils.toHalfFloat, data = new Uint16Array(N * N * 4);
    // How much sunlight comes through to each point of the level the clouds stand on, looking up the sunbeam
    const shade = new Float32Array(N * N), run = Math.hypot(sunDir.x, sunDir.z) / sunDir.y, ax = sunDir.x / sunDir.y, az = sunDir.z / sunDir.y;
    const K = 15, dh = TOP / K, dl = dh * Math.hypot(1, run);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        let l = 0;
        for (let k = 0; k < K; k++) {
            const h = (k + 0.5) * dh, u = Math.round(i + (ax * h) / cell), v = Math.round(j + (az * h) / cell), o = (((v % N) + N) % N) * N + (((u % N) + N) % N);
            l += cl((T[o] - h + 30) / 70, 0, 1) * dl;
        }
        shade[j * N + i] = Math.exp(-l / 95);
    }
    for (let o = 0; o < N * N; o++) { data[o * 4] = half(T[o]); data[o * 4 + 1] = half(G[o]); data[o * 4 + 2] = half(shade[o]); data[o * 4 + 3] = half(1); }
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

    // x: how far a cloud reaches above its base here, or how far off the nearest is (below zero); y: how big it is
    const column = (xz, drift) => { const f = texture(field.tex, xz.add(drift).div(TILE)).level(0).rg; return vec2(f.x.sub(float(1).sub(roomFor(xz)).mul(850)), f.y); };

    // metres inside the cloud (below zero outside). p.y is counted from the clouds' base.
    // (whole numbers of them to a square of sky, so the pattern still meets itself when the drift comes round)
    const VOL = TILE / 13, FINE = TILE / 89;
    const body = (p, col, drift, churn) => {
        const q = vec3(p.x.add(drift.x), p.y.sub(churn), p.z.add(drift.y)).div(VOL);
        const n = texture3D(volume.tex, q, 0);
        const swell = n.r.sub(0.62).mul(165).add(n.g.sub(0.62).mul(78)).add(n.b.sub(0.62).mul(34)).add(n.a.sub(0.5).mul(90));
        // (the base is where rising air reaches its dew point: nearly level, and only a little ragged)
        const up = p.y.add(n.a.sub(0.5).mul(70)).add(n.b.mul(16));
        return { s: min(col.x.sub(p.y).mul(0.62).add(swell.mul(col.y)), up.mul(0.8)), crease: n.g.mul(0.55).add(n.b.mul(0.45)) };
    };
    const thick = (s, y) => saturate(s.div(26)).mul(mix(0.35, 1.0, smoothstep(0.0, 260.0, y)));

    const SIGMA = 0.05;                                           // how fast a dense cloud puts out light, per metre
    // `steps`, `sunSteps`: how finely; `jitter`: a number from 0 to 1. Returns light (rgb) and what still gets through (a)
    const march = (ro, rd, { steps, sunSteps, jitter, drift, churn, limit = null, fine = true, sky }) => Fn(() => {
        const mu = dot(rd, uSunDir), flat = max(length(rd.xz), 1e-3).toConst();
        const y0 = ro.y.sub(BASE).toConst(), low = float(-30), high = float(TOP);
        // where the ray meets a level: the sea curves away, and a far cloud stands that much lower
        const meet = (h) => { const c = h.sub(y0), dy = rd.y; return c.mul(2).div(max(dy.add(sqrt(max(dy.mul(dy).add(c.mul(2 / EARTH)), 0))), 1e-6)); };
        const t0 = float(0).toVar(), t1 = float(-1).toVar();
        If(y0.lessThan(low), () => { t0.assign(meet(low)); t1.assign(meet(high)); If(rd.y.lessThan(-0.012), () => { t1.assign(-1); }); })
            .ElseIf(y0.lessThan(high), () => { t1.assign(select(rd.y.greaterThan(0), meet(high), low.sub(y0).div(min(rd.y, -1e-4)))); })
            .Else(() => { If(rd.y.lessThan(-1e-4), () => { t0.assign(high.sub(y0).div(rd.y)); t1.assign(low.sub(y0).div(rd.y)); }); });
        t1.assign(min(t1, limit ? min(limit, FAR) : float(FAR)));
        const light = vec3(0).toVar(), through = float(1).toVar(), t = float(t0).toVar(), reach = float(0).toVar(), weight = float(1e-5).toVar();
        const sigma = float(SIGMA);
        // sunlight inside a cloud has bounced many times: a sharp forward lobe where it is thin, and under
        // it two broad ones that reach much deeper
        const lobe = hg(mu, float(0.78)).mul(0.9).add(hg(mu, float(-0.25)).mul(0.25)).toConst(), mid = hg(mu, float(0.42)).mul(0.55).add(0.055).toConst();
        const above = skyLookup(vec3(0, 1, 0)).toConst(), round = skyLookup(vec3(rd.x, 0.25, rd.z)).toConst();
        If(t1.greaterThan(t0), () => {
            Loop(steps, () => {
                If(t.greaterThan(t1).or(through.lessThan(0.012)), () => { Break(); });
                const px = max(t.mul(0.0016), float(10)).toConst();
                const p = ro.add(rd.mul(t)).toVar(); p.y.addAssign(t.mul(t).mul(0.5 / EARTH).sub(BASE));
                const col = column(p.xz, drift).toConst();
                // (nothing here swells a cloud by more than this)
                const clear = col.x.sub(max(p.y, 0)).add(col.y.mul(130)).toConst();
                If(clear.lessThan(0), () => { t.addAssign(max(clear.negate().mul(0.85).div(max(flat, 0.35)), px.mul(1.5))); Continue(); });
                const b = body(p, col, drift, churn), s = float(b.s).toVar(), crease = float(b.crease).toVar();
                if (fine) If(s.greaterThan(-22).and(s.lessThan(60)), () => {
                    const f = texture3D(volume.tex, vec3(p.x.add(drift.x), p.y.sub(churn.mul(1.6)), p.z.add(drift.y)).div(FINE), 0);
                    const k = smoothstep(16000.0, 2500.0, t);
                    s.addAssign(f.r.sub(0.62).mul(26).add(f.g.sub(0.62).mul(13)).add(f.b.sub(0.62).mul(6)).mul(k).mul(mix(0.6, 1.0, col.y)));
                    crease.assign(mix(crease, crease.mul(0.6).add(f.r.mul(0.25)).add(f.g.mul(0.15)), k));
                });
                If(s.lessThanEqual(0), () => { t.addAssign(max(s.negate().mul(0.7), px)); Continue(); });
                const ds = min(px.mul(1.7), t1.sub(t).add(1)).toConst(), rho = thick(s, p.y).mul(sigma).toConst();
                // toward the sun: a few strides, each longer than the last
                const tau = float(0).toVar();
                {
                    let d = 0, w = 16;
                    for (let k = 0; k < sunSteps; k++) {
                        const q = p.add(uSunDir.mul(d + w * 0.5)).toConst(), c = column(q.xz, drift).toConst();
                        tau.addAssign(thick(body(q, c, drift, churn).s, q.y).mul(w)); d += w; w *= 2.05;
                    }
                }
                tau.mulAssign(sigma);
                const h01 = saturate(p.y.div(max(col.x, 60))).toConst(), open = mix(0.5, 1.0, smoothstep(0.35, 0.95, crease)).toConst();
                const sun = lobe.mul(exp(tau.negate())).add(mid.mul(exp(tau.mul(-0.28)))).add(exp(tau.mul(-0.07)).mul(0.035));
                // from the sky above, from the bright air all round, and a little off the sea below
                const amb = above.mul(mix(0.18, 0.62, h01)).add(round.mul(mix(0.16, 0.26, h01))).add(uSunColor.mul(0.009)).mul(open);
                const L = uSunColor.mul(sun).mul(mix(0.8, 1.0, open)).mul(1.55).add(amb);
                const a = float(1).sub(exp(rho.mul(ds).negate())).toConst();
                light.addAssign(L.mul(a).mul(through)); reach.addAssign(t.mul(a).mul(through)); weight.addAssign(a.mul(through));
                through.mulAssign(float(1).sub(a));
                t.addAssign(ds);
            });
        });
        // the air in front of it: it dims what is far off, blue first, and puts the sky's own light in its place
        const d = reach.div(weight), air = exp(vec3(8.2e-6, 1.52e-5, 3.2e-5).mul(d).mul(1.15).negate());
        const a = float(1).sub(through);
        return vec4(light.mul(air).add(sky.mul(vec3(1).sub(air)).mul(a)), through);
    })();

    // cirrus: ice, far above. Fibres drawn out along the high wind, in patches; thin enough to see the blue through
    const cirrus = (ro, rd, drift, sky) => Fn(() => {
        const t = float(8800).div(max(rd.y.add(0.02), 0.03)), p = ro.xz.add(rd.xz.mul(t)).add(drift.mul(1.6)).toConst();
        const q = vec2(p.x.mul(0.82).add(p.y.mul(0.57)), p.y.mul(0.82).sub(p.x.mul(0.57))).toConst();
        const w = texture(noiseTex, q.mul(1 / 61000)).level(0).rg.sub(0.5).toConst();
        const where = smoothstep(0.5, 0.78, texture(noiseTex, q.mul(1 / 97000).add(0.37)).level(0).r.add(w.y.mul(0.3)));
        const a = texture(noiseTex, vec2(q.x.mul(1 / 52000), q.y.mul(1 / 9000)).add(w.mul(vec2(0.35, 1.1)))).level(0).r;
        const b = texture(noiseTex, vec2(q.x.mul(1 / 21000), q.y.mul(1 / 2300)).add(w.mul(vec2(0.9, 2.4)))).level(0).g;
        const f = smoothstep(0.42, 0.95, a.mul(0.62).add(b.mul(0.42))).mul(where).mul(smoothstep(0.02, 0.2, rd.y));
        const mu = dot(rd, uSunDir), lit = uSunColor.mul(hg(mu, float(0.7)).mul(0.9).add(0.105)).add(sky.mul(0.35));
        return vec4(lit, f.mul(0.5));
    })();

    // ---- the whole sky as a picture: what the water mirrors, and on small machines what the dome itself shows.
    // Across: the compass. Up: the square root of the height, so the horizon gets most of it.
    const W = Q.mapW, H = Q.mapH;
    const mapUV = (d) => vec2(atan(d.z, d.x.add(1e-6)).div(TWO_PI).add(0.5), sqrt(clamp(d.y, 0.0, 1.0)).mul(1 - 1 / H).add(0.5 / H));
    const makeMap = (skyOf) => {
        const target = () => { const r = new THREE.RenderTarget(W, H, { depthBuffer: false, type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping }); r.texture.name = 'sky map'; return r; };
        const rts = [target(), target()], now = texture(rts[0].texture), was = texture(rts[1].texture), uBlend = uniform(1);
        const uEye = uniform(new THREE.Vector3(0, 60, 0)), uD = uniform(new THREE.Vector2()), uC = uniform(0);
        const mat = new THREE.NodeMaterial();
        mat.fragmentNode = Fn(() => {
            const q = uv(), a = q.x.sub(0.5).mul(TWO_PI), v = saturate(q.y.sub(0.5 / H).div(1 - 1 / H)), y = v.mul(v), r = sqrt(max(float(1).sub(y.mul(y)), 0));
            const rd = vec3(cos(a).mul(r), y, sin(a).mul(r)).toConst();
            return vec4(skyOf(uEye, rd, { steps: Q.mapSteps, sunSteps: Q.mapSun, jitter: float(0.5), drift: uD, churn: uC, fine: Q.mapFine }), 1);
        })();
        const quad = new THREE.QuadMesh(mat); quad.name = 'sky map';
        let strip = 0, front = 0, first = true, blend = 1;
        // `strips`: how many frames one picture is spread over
        const update = (renderer, eye) => {
            const S = first ? 1 : Q.strips;
            if (strip === 0) { uEye.value.copy(eye); uD.value.copy(uDrift.value); uC.value = uChurn.value; }
            const back = rts[1 - front], w = Math.ceil(W / S), prev = renderer.getRenderTarget(), clear = renderer.autoClear;
            back.scissorTest = S > 1; back.scissor.set(strip * w, 0, Math.min(w, W - strip * w), H);
            // (the small copies the water reads are only made when the picture is whole)
            back.texture.generateMipmaps = strip === S - 1;
            renderer.autoClear = false; renderer.setRenderTarget(back); quad.render(renderer); renderer.setRenderTarget(prev); renderer.autoClear = clear;
            blend = Math.min(1, blend + 1 / S); uBlend.value = blend;
            if (++strip >= S) { strip = 0; front = 1 - front; now.value = rts[front].texture; was.value = rts[1 - front].texture; blend = first ? 1 : 0; uBlend.value = blend; first = false; }
        };
        return { now, was, uBlend, update, invalidate() { first = true; strip = 0; } };
    };

    const update = (renderer, seconds) => {
        volume.bake(renderer);
        const k = SPEED * seconds;
        uDrift.value.set(-(WIND[0] * k) % TILE, -(WIND[1] * k) % TILE); uChurn.value = seconds * 1.1;
    };
    return { Q, march, cirrus, makeMap, mapUV, update, uDrift, uChurn, roomFor, run, volume, jitter: grain };
}
