// The sea's surface, as squares of moving water that repeat.
//
// Waves on a real sea are not a handful of trains: wind raises every length at once, each running at its own
// speed, most of them roughly down the wind. So the surface is made the way oceanographers write it down, as a
// spectrum: so much slope for every doubling of the wavelength, with random phases. A sheet is a square of
// that sea, sixty-four waves by sixty-four, and three sheets of very different size (swell, chop, ripples)
// cover everything from three hundred metres to a hand's width.
//
// Adding up four thousand waves for every point would be hopeless, but the sum splits in two: first along one
// side for each row of the spectrum, then along the other. That is two small passes of sixty-four terms, it
// needs no compute shaders, and so it is the same on every machine.
//
// Each sheet holds: r, g = slope along x and z; b = height (m); a = how much the crests bunch up here,
// which is where they sharpen and break.
import * as THREE from 'three/webgpu';
import { Fn, Loop, uniform, texture, uv, vec2, vec3, vec4, float, int, sin, cos, sqrt, length, floor, max } from 'three/tsl';
import { time } from './tsl.js';
import { mulberry32 } from './noise.js';
import { dataTexture } from './textures.js';

const TAU = 6.283185307179586, G = 9.81;
export const PER_OCTAVE = 0.0034;                  // variance of slope in each doubling of the wavelength (Cox and Munk's sea, at 7 m/s)
export const SIZES = [340, 47, 6.1];               // metres to a side

export function createWaves({ quality, wind = [0.93, 0.367], swell = [0.62, 0.785], seed = 5 }) {
    const { size: S, waves: K, every = 1 } = quality.sea, n = SIZES.length, rnd = mulberry32(seed);
    const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd() * 0.9999999)) * Math.cos(TAU * rnd());
    const peak = 34, rough = 0.85;                  // the longest wave this wind has had time to raise; a little under a full sea, in the lee of an island
    const SWELL = 0.9 / 4;                          // the old swell from a storm far away: 0.9 m from trough to crest
    // how waves of one length share themselves out over the compass
    const fan = (s) => { let t = 0; for (let i = 0; i < 360; i++) t += Math.pow(Math.abs(Math.cos((i * Math.PI) / 360)), 4 * s) * (TAU / 360); return (c) => Math.pow(Math.max(0, c * 0.5 + 0.5), 2 * s) / t; };
    const fans = [fan(3.2), fan(1.7), fan(0.8)];

    // ---- the spectrum: for each wave, its size and phase at the start, and those of the one that runs the other way
    const h0 = new Float32Array(K * K * n * 2), swells = [];
    for (let c = 0; c < n; c++) {
        const dk = TAU / SIZES[c];
        // (each sheet begins where the one above it stops, so no wave is counted twice)
        const from = c === 0 ? 0 : (TAU / SIZES[c - 1]) * (K / 2), to = dk * (K / 2);
        for (let j = 0; j < K; j++) for (let i = 0; i < K; i++) {
            const kx = (i - K / 2) * dk, kz = (j - K / 2) * dk, k = Math.hypot(kx, kz);
            if (k === 0 || k <= from || k > to || i === 0 || j === 0) continue;
            const along = (kx * wind[0] + kz * wind[1]) / k, len = TAU / k;
            // long waves keep to the wind; the little ones run every way, though seldom against it
            let v = (PER_OCTAVE / Math.LN2) * rough * fans[len > 12 ? 0 : len > 2 ? 1 : 2](along) * Math.exp(-1.25 * Math.pow(len / peak, 2)) * Math.pow(k, -4) * dk * dk;
            // and the swell is long, low, and all one way
            const off = (kx * swell[0] + kz * swell[1]) / k;
            if (c === 0 && off > 0) { const w = Math.pow(off, 50) * Math.exp(-Math.pow(Math.log(len / 92) / 0.3, 2)); if (w > 1e-4) swells.push([i, j, w]); }
            const a = Math.sqrt(v) / 2, o = ((c * K + j) * K + i) * 2;
            h0[o] = gauss() * a; h0[o + 1] = gauss() * a;
        }
    }
    { let t = 0; for (const [, , w] of swells) t += w; for (const [i, j, w] of swells) { const a = (SWELL * Math.sqrt(w / t)) / 2, o = (j * K + i) * 2; h0[o] += gauss() * a; h0[o + 1] += gauss() * a; } }
    const spec = new Float32Array(K * K * n * 4);
    for (let c = 0; c < n; c++) for (let j = 1; j < K; j++) for (let i = 1; i < K; i++) {
        const o = (c * K + j) * K + i, m = (c * K + (K - j)) * K + (K - i);
        spec[o * 4] = h0[o * 2]; spec[o * 4 + 1] = h0[o * 2 + 1]; spec[o * 4 + 2] = h0[m * 2]; spec[o * 4 + 3] = -h0[m * 2 + 1];
    }
    const nearest = { type: THREE.FloatType, mag: THREE.NearestFilter, min: THREE.NearestFilter };
    const specTex = dataTexture(spec, K, K * n, nearest);
    specTex.minFilter = specTex.magFilter = THREE.NearestFilter;

    const mul = (a, b) => vec2(a.x.mul(b.x).sub(a.y.mul(b.y)), a.x.mul(b.y).add(a.y.mul(b.x)));
    const turn = (p) => vec2(cos(p), sin(p));

    // ---- first pass: across. One row for every row of the spectrum, all the sheets stacked
    const half = new THREE.RenderTarget(S, K * n, { depthBuffer: false, type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false });
    half.texture.name = 'waves, half summed';
    const across = new THREE.NodeMaterial();
    across.fragmentNode = Fn(() => {
        const q = uv(), row = floor(q.y.mul(K * n)).toConst(), c = floor(row.div(K)).toConst(), m = row.sub(c.mul(K)).sub(K / 2).toConst();
        const sizes = vec3(...SIZES), L = c.lessThan(0.5).select(sizes.x, c.lessThan(1.5).select(sizes.y, sizes.z)).toConst(), dk = float(TAU).div(L).toConst(), kz = m.mul(dk).toConst();
        const sum = vec4(0).toVar();
        Loop({ start: int(1), end: int(K), type: 'int' }, ({ i }) => {
            const f = float(i), e = f.sub(K / 2), kx = e.mul(dk).toConst(), k = max(length(vec2(kx, kz)), 1e-5).toConst();
            const s = texture(specTex, vec2(f.add(0.5).div(K), row.add(0.5).div(K * n))).level(0).toConst();
            const w = turn(sqrt(k.mul(G).add(k.mul(k).mul(k).mul(7.4e-5))).mul(time).negate()).toConst();
            // the wave now, and the one that runs against it, which together make the surface a real number
            const h = mul(mul(s.xy, w).add(mul(s.zw, vec2(w.x, w.y.negate()))), turn(e.mul(TAU).mul(q.x))).toConst();
            // two real sheets travel in each complex number: slope x with slope z, height with bunching
            sum.addAssign(vec4(mul(h, vec2(kz.negate(), kx)), mul(h, vec2(1, k))));
        });
        return sum;
    })();

    // ---- second pass: down, once for each sheet
    const uSheet = uniform(0);
    const down = new THREE.NodeMaterial();
    down.fragmentNode = Fn(() => {
        const q = uv(), sum = vec4(0).toVar();
        Loop({ start: int(1), end: int(K), type: 'int' }, ({ i }) => {
            const f = float(i), a = texture(half.texture, vec2(q.x, uSheet.mul(K).add(f).add(0.5).div(K * n))).level(0).toConst(), r = turn(f.sub(K / 2).mul(TAU).mul(q.y)).toConst();
            sum.addAssign(vec4(mul(a.xy, r), mul(a.zw, r)));
        });
        return sum;
    })();
    const sheets = SIZES.map((_, c) => {
        const rt = new THREE.RenderTarget(S, S, { depthBuffer: false, type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: quality.light.aniso });
        rt.texture.name = 'waves ' + c;
        return rt;
    });
    const quadA = new THREE.QuadMesh(across), quadB = new THREE.QuadMesh(down);
    quadA.name = quadB.name = 'waves';

    let tick = 0, drawnAt = -1e9;
    const update = (renderer) => {
        // (small machines draw them every other frame, unless the clock has been moved: see light.js)
        const jumped = Math.abs(time.value - drawnAt) > 0.25;
        if (tick++ % every && !jumped) return;
        drawnAt = time.value;
        const prev = renderer.getRenderTarget();
        renderer.setRenderTarget(half); quadA.render(renderer);
        for (let c = 0; c < n; c++) { uSheet.value = c; renderer.setRenderTarget(sheets[c]); quadB.render(renderer); }
        renderer.setRenderTarget(prev);
    };
    return { spec, tex: sheets.map((r) => r.texture), update, S, K };
}
