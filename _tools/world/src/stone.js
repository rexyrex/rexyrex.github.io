// Stones, one at a time: a block is cut to size, its corners are struck off along planes of their own, and what
// is left is roughened. No two are alike. Every corner also learns how exposed it is (an edge that wears and pales)
// and how sheltered (a hollow that holds dirt and moss), which no picture laid on afterwards could know.
import * as THREE from 'three/webgpu';
import { mulberry32, lerp, clamp } from './noise.js';

// gradient noise in three dimensions, about -1 to 1
const H = (x, y, z) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1440662683) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return (h ^ (h >>> 16)) >>> 0; };
const G = [[1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0], [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1], [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1]];
const f5 = (t) => t * t * t * (t * (t * 6 - 15) + 10);
export function perlin3(x, y, z) {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), a = x - xi, b = y - yi, c = z - zi, u = f5(a), v = f5(b), w = f5(c);
    const g = (i, j, k) => { const q = G[H(xi + i, yi + j, zi + k) % 12]; return q[0] * (a - i) + q[1] * (b - j) + q[2] * (c - k); };
    return lerp(lerp(lerp(g(0, 0, 0), g(1, 0, 0), u), lerp(g(0, 1, 0), g(1, 1, 0), u), v), lerp(lerp(g(0, 0, 1), g(1, 0, 1), u), lerp(g(0, 1, 1), g(1, 1, 1), u), v), w);
}
export const fbm3 = (x, y, z, oct = 4) => { let s = 0, a = 1, n = 0; for (let i = 0; i < oct; i++) { s += a * perlin3(x + i * 17.1, y - i * 9.7, z + i * 5.3); n += a; a *= 0.5; x *= 2.03; y *= 2.03; z *= 2.03; } return s / n; };

// w, h, d: size (it stands on y = 0, or hangs below it by `bury`). seg: how finely each way is divided.
// round: the least radius of its edges. chips: how many pieces are struck off, `bite` how deep (of the size).
// shape(p): moves a corner after that and before the roughening. rough: depth of the roughness, `grain` its size
export function block({ w, h, d, seg = [10, 5, 10], bury = 0, seed = 1, round = 0.05, chips = 8, bite = 0.12, shape = null, rough = 0.02, grain = 0.35, foot = false, flat = null }) {
    const rnd = mulberry32(seed), [nx, ny, nz] = seg;
    // the rows crowd toward the edges, where the shape is
    const row = (n) => Array.from({ length: n + 1 }, (_, i) => { const t = (i / n) * 2 - 1; return Math.sign(t) * (1 - Math.pow(1 - Math.abs(t), 1.55)); });
    const X = row(nx), Y = row(ny), Z = row(nz), id = new Map(), p = [], idx = [];
    const at = (i, j, k) => { const key = i + j * 1000 + k * 1000000; let v = id.get(key); if (v === undefined) { v = p.length / 3; id.set(key, v); p.push(X[i] * w / 2, Y[j] * h / 2, Z[k] * d / 2); } return v; };
    const quad = (a, b, c, e) => idx.push(a, b, c, a, c, e);
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) { quad(at(i, ny, k), at(i, ny, k + 1), at(i + 1, ny, k + 1), at(i + 1, ny, k)); if (foot) quad(at(i, 0, k), at(i + 1, 0, k), at(i + 1, 0, k + 1), at(i, 0, k + 1)); }
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { quad(at(i, j, nz), at(i + 1, j, nz), at(i + 1, j + 1, nz), at(i, j + 1, nz)); quad(at(i, j, 0), at(i, j + 1, 0), at(i + 1, j + 1, 0), at(i + 1, j, 0)); }
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) { quad(at(nx, j, k), at(nx, j + 1, k), at(nx, j + 1, k + 1), at(nx, j, k + 1)); quad(at(0, j, k), at(0, j, k + 1), at(0, j + 1, k + 1), at(0, j + 1, k)); }
    const n = p.length / 3, m = Math.min(w, h, d), o = rnd() * 100;
    // where it is struck: a direction that points out over an edge or a corner, and how far in the cut lies
    const cuts = [];
    for (let i = 0; i < chips; i++) {
        const c = [rnd() < 0.5 ? -1 : 1, rnd() < 0.8 ? 1 : -1, rnd() < 0.5 ? -1 : 1], two = rnd();
        const v = [c[0] * lerp(0.35, 1, rnd()), c[1] * lerp(0.25, 1, rnd()), c[2] * lerp(0.35, 1, rnd())]; if (two < 0.3) v[0] *= 0.08; else if (two < 0.55) v[2] *= 0.08; else if (two < 0.75) v[1] *= 0.06;
        const l = Math.hypot(...v), q = v.map((a) => a / l), reach = Math.abs(q[0]) * w / 2 + Math.abs(q[1]) * h / 2 + Math.abs(q[2]) * d / 2;
        cuts.push([...q, reach - m * bite * lerp(0.35, 1.25, rnd() * rnd()) - round * 0.4]);
    }
    const q = [0, 0, 0], struck = new Float32Array(n);
    for (let i = 0; i < n; i++) {
        q[0] = p[i * 3]; q[1] = p[i * 3 + 1]; q[2] = p[i * 3 + 2];
        const r = Math.min(m * 0.45, round * (1 + 0.9 * perlin3(q[0] * 1.7 + o, q[1] * 1.7, q[2] * 1.7)));
        const cx = clamp(q[0], -w / 2 + r, w / 2 - r), cy = clamp(q[1], -h / 2 + r, h / 2 - r), cz = clamp(q[2], -d / 2 + r, d / 2 - r);
        const ex = q[0] - cx, ey = q[1] - cy, ez = q[2] - cz, l = Math.hypot(ex, ey, ez); if (l > r) { q[0] = cx + ex / l * r; q[1] = cy + ey / l * r; q[2] = cz + ez / l * r; }
        for (const [a, b, c, e] of cuts) { const over = a * q[0] + b * q[1] + c * q[2] - e + 0.018 * m * perlin3(q[0] * 5 / m + o, q[1] * 5 / m, q[2] * 5 / m); if (over > 0) { q[0] -= a * over; q[1] -= b * over; q[2] -= c * over; struck[i] = Math.min(1, struck[i] + over / (m * 0.05)); } }
        q[1] += h / 2 - bury;
        if (shape) shape(q, o);
        p[i * 3] = q[0]; p[i * 3 + 1] = q[1]; p[i * 3 + 2] = q[2];
    }
    // roughened along its own normals; `flat(x, y, z)` keeps a dressed face level (0 to 1)
    let nrm = normals(p, idx);
    for (let i = 0; i < n; i++) {
        const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2], k = flat ? 1 - flat(x, y, z) : 1, g = 1 / grain;
        const a = (fbm3(x * g + o, y * g, z * g, 3) * 1.6 + 0.5 * Math.abs(perlin3(x * g * 3.1, y * g * 3.1 + o, z * g * 3.1)) - 0.2) * rough * k;
        p[i * 3] += nrm[i * 3] * a; p[i * 3 + 1] += nrm[i * 3 + 1] * a; p[i * 3 + 2] += nrm[i * 3 + 2] * a;
    }
    nrm = normals(p, idx);
    // how it bends at each corner: outward (an edge) or inward (a hollow)
    const bend = new Float32Array(n), cnt = new Float32Array(n), wear = new Float32Array(n * 2);
    const link = (a, b) => { const vx = p[b * 3] - p[a * 3], vy = p[b * 3 + 1] - p[a * 3 + 1], vz = p[b * 3 + 2] - p[a * 3 + 2], l = Math.hypot(vx, vy, vz) || 1; bend[a] -= (vx * nrm[a * 3] + vy * nrm[a * 3 + 1] + vz * nrm[a * 3 + 2]) / l; cnt[a]++; };
    for (let i = 0; i < idx.length; i += 3) { const a = idx[i], b = idx[i + 1], c = idx[i + 2]; link(a, b); link(b, c); link(c, a); link(b, a); link(c, b); link(a, c); }
    for (let i = 0; i < n; i++) { const v = bend[i] / (cnt[i] || 1); wear[i * 2] = clamp(v * 2.6, 0, 1); wear[i * 2 + 1] = Math.max(clamp(-v * 4, 0, 1), struck[i] * 0.0); }
    return { p: new Float32Array(p), n: nrm, wear, idx: new Uint32Array(idx), count: n };
}
export function normals(p, idx) {
    const n = new Float32Array(p.length);
    for (let i = 0; i < idx.length; i += 3) {
        const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3, ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
        const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const k of [a, b, c]) { n[k] += x; n[k + 1] += y; n[k + 2] += z; }
    }
    for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
    return n;
}

// Many made things drawn as one: `add(part, matrix, extra)` appends a part ({ p, n, idx, ... }) moved by a matrix, and
// `extra` gives further numbers per corner as { name: value | [values] | Float32Array of the part's own }
export function bundle(sizes = {}) {
    const P = [], Nn = [], I = [], X = {}; for (const k in sizes) X[k] = [];
    const v = new THREE.Vector3(), nm = new THREE.Matrix3(); let count = 0;
    return {
        add(part, matrix = null, extra = {}) {
            const n = part.p.length / 3; if (matrix) nm.getNormalMatrix(matrix);
            const flip = matrix && matrix.determinant() < 0;
            for (let i = 0; i < n; i++) {
                v.set(part.p[i * 3], part.p[i * 3 + 1], part.p[i * 3 + 2]); if (matrix) v.applyMatrix4(matrix); P.push(v.x, v.y, v.z);
                v.set(part.n[i * 3], part.n[i * 3 + 1], part.n[i * 3 + 2]); if (matrix) v.applyMatrix3(nm).normalize(); Nn.push(v.x, v.y, v.z);
                for (const k in sizes) { const s = sizes[k], e = extra[k]; for (let j = 0; j < s; j++) X[k].push(e === undefined ? 0 : typeof e === 'number' ? e : e.length === s ? e[j] : e[i * s + j]); }
            }
            for (let i = 0; i < part.idx.length; i += 3) I.push(part.idx[i] + count, part.idx[i + (flip ? 2 : 1)] + count, part.idx[i + (flip ? 1 : 2)] + count);
            count += n; return this;
        },
        get size() { return count; },
        geometry() {
            const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(Nn), 3));
            for (const k in sizes) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(X[k]), sizes[k]));
            g.setIndex(count < 65536 ? new THREE.BufferAttribute(new Uint16Array(I), 1) : new THREE.BufferAttribute(new Uint32Array(I), 1)); g.computeBoundingSphere(); g.computeBoundingBox();
            return g;
        },
    };
}
// an ordinary geometry as a part
export const part = (g) => { const q = g.index ? g : null; if (!g.attributes.normal) g.computeVertexNormals(); return { p: g.attributes.position.array, n: g.attributes.normal.array, uv: g.attributes.uv ? g.attributes.uv.array : null, idx: q ? g.index.array : Uint32Array.from({ length: g.attributes.position.count }, (_, i) => i) }; };
