// What the herds have left in the trail they use: eight metres of trodden mud, painted once and laid end to
// end along the path. Two-legged hunters with three long toes, broad three-toed browsers, and the round
// pans of something much heavier, each in its own stride, older ones half worn away under newer.
import * as THREE from 'three/webgpu';
import { Fn, texture, uniformArray, vec2, vec3, float, int, dot, clamp, select, renderGroup } from 'three/tsl';
import { mulberry32, perlin2, smoothstep as sstep } from './noise.js';
import { TRAIL } from './island.js';

const SPAN = 8, SIZE = 512;

// depth of the trodden ground, metres: negative in a print, a little above nothing on the lip pushed up round it
function paint() {
    const H = new Float32Array(SIZE * SIZE), rnd = mulberry32(88), px = SIZE / SPAN;
    // a print as a few ellipses: [forward, sideways, half length, half width, turned by]
    const THEROPOD = [[0.02, 0, 0.13, 0.085, 0], [0.24, 0, 0.17, 0.042, 0], [0.17, 0.12, 0.15, 0.038, 0.42], [0.17, -0.12, 0.15, 0.038, -0.42]];
    const BROWSER = [[0, 0, 0.17, 0.15, 0], [0.2, 0, 0.12, 0.075, 0], [0.13, 0.15, 0.11, 0.065, 0.55], [0.13, -0.15, 0.11, 0.065, -0.55]];
    const HEAVY = [[0, 0, 0.36, 0.31, 0], [0.3, 0.16, 0.08, 0.06, 0], [0.33, 0, 0.08, 0.06, 0], [0.3, -0.16, 0.08, 0.06, 0]];
    const stamp = (x, z, a, parts, size, deep) => {
        const R = Math.ceil(0.85 * size * px), cx = x * px, cz = z * px, ca = Math.cos(a), sa = Math.sin(a);
        for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
            const dx = i / px / size, dz = j / px / size, f = dx * ca + dz * sa, s = -dx * sa + dz * ca; let d = 9;
            for (const p of parts) { const c = Math.cos(p[4]), n = Math.sin(p[4]), u = ((f - p[0]) * c + (s - p[1]) * n) / p[2], v = (-(f - p[0]) * n + (s - p[1]) * c) / p[3]; d = Math.min(d, (Math.hypot(u, v) - 1) * Math.min(p[2], p[3])); }
            d *= size; if (d > 0.17) continue;
            const o = ((Math.floor(cz + j) % SIZE) + SIZE) % SIZE * SIZE + ((Math.floor(cx + i) % SIZE) + SIZE) % SIZE;
            const pan = -deep * sstep(0.02, -0.06, d), lip = 0.22 * deep * Math.exp(-Math.pow((d - 0.055) / 0.04, 2)), k = sstep(0.03, -0.02, d);
            H[o] = H[o] * (1 - 0.85 * k) + pan + lip;
        }
    };
    // (each trackway closes on itself after the eight metres)
    const way = (steps, z, gauge, parts, size, deep, back) => { for (let i = 0; i < steps; i++) { const t = (i + 0.5 + (rnd() - 0.5) * 0.12) / steps * SPAN, side = i % 2 ? 1 : -1; stamp(t, z + side * gauge + 0.35 * Math.sin(t / SPAN * 6.283 + z), (back ? Math.PI : 0) + side * (back ? 0.12 : -0.12) + (rnd() - 0.5) * 0.2, parts, size * (0.93 + rnd() * 0.14), deep * (0.75 + rnd() * 0.5)); } };
    way(8, 2.7, 0.5, HEAVY, 1.0, 0.05); way(10, 5.1, 0.42, HEAVY, 0.8, 0.045, true);
    way(8, 3.7, 0.24, BROWSER, 1.2, 0.05); way(10, 4.9, 0.2, BROWSER, 0.9, 0.04); way(8, 2.2, 0.2, BROWSER, 1.0, 0.04, true);
    way(6, 4.2, 0.14, THEROPOD, 1.5, 0.06); way(8, 3.2, 0.1, THEROPOD, 0.8, 0.035, true);
    for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) { const a = i / SIZE * 6.283; H[j * SIZE + i] += 0.012 * perlin2(Math.cos(a) * 5 + 9, Math.sin(a) * 5 + j / 19) + 0.006 * perlin2(Math.cos(a) * 17, Math.sin(a) * 17 + j / 6); }
    const d = new Uint8Array(SIZE * SIZE * 4), at = (i, j) => H[((j + SIZE) % SIZE) * SIZE + (i + SIZE) % SIZE];
    for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) {
        const o = (j * SIZE + i) * 4, q = (v) => Math.max(0, Math.min(255, Math.round((v * 0.5 + 0.5) * 255)));
        d[o] = q(-(at(i + 1, j) - at(i - 1, j)) * px / 2); d[o + 1] = q(-(at(i, j + 1) - at(i, j - 1)) * px / 2); d[o + 2] = Math.max(0, Math.min(255, 128 + at(i, j) * 1600)); d[o + 3] = 255;
    }
    const t = new THREE.DataTexture(d, SIZE, SIZE, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
    return t;
}

// gives, for a spot on or beside the trail: the slope the prints add to the ground (x, z), and how deep in one it is, 0..1
export function createTracks() {
    const tex = paint(); let run = 0;
    const legs = uniformArray(TRAIL.slice(0, -1).map((a, i) => { const b = TRAIL[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]); const v = new THREE.Vector4(a[0], a[1], (b[0] - a[0]) / l, (b[1] - a[1]) / l); return v; })).setGroup(renderGroup);
    const long = uniformArray(TRAIL.slice(0, -1).map((a, i) => { const b = TRAIL[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]); const v = new THREE.Vector2(l, run); run += l; return v; })).setGroup(renderGroup);
    return Fn(([xz, dx, dy]) => {
        const best = float(1e9).toVar(), uv = vec2(0).toVar(), dir = vec2(1, 0).toVar();
        for (let i = 0; i < TRAIL.length - 1; i++) {
            const g = legs.element(int(i)), l = long.element(int(i)), r = xz.sub(g.xy).toConst(), t = clamp(dot(r, g.zw), 0.0, l.x).toConst(), off = r.sub(g.zw.mul(t)).toConst(), d = dot(off, off).toConst();
            const near = d.lessThan(best).toConst();
            uv.assign(select(near, vec2(t.add(l.y), dot(r, vec2(g.w.negate(), g.z))), uv)); dir.assign(select(near, g.zw, dir)); best.assign(select(near, d, best));
        }
        const across = vec2(dir.y.negate(), dir.x).toConst(), turned = (v) => vec2(dot(v, dir), dot(v, across)).div(SPAN);
        const t = texture(tex, uv.div(SPAN).add(vec2(0, 0.5))).grad(turned(dx), turned(dy)).toConst(), n = t.xy.mul(2).sub(1).toConst();
        return vec3(dir.mul(n.x).add(across.mul(n.y)), clamp(float(0.5).sub(t.z).mul(4), 0, 1));
    });
}
