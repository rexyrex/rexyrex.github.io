// Shapes that made things are put together from, each as a plain part { p, n, uv, idx } for `bundle` (stone.js):
// slabs with rounded corners and chamfered edges, turned things, and rods bent along a path.
import * as THREE from 'three/webgpu';

const part = () => ({ p: [], n: [], uv: [], idx: [] });
const push = (o, x, y, z, nx, ny, nz, u = 0, v = 0) => { const l = Math.hypot(nx, ny, nz) || 1; o.p.push(x, y, z); o.n.push(nx / l, ny / l, nz / l); o.uv.push(u, v); return o.p.length / 3 - 1; };

// A slab lying in x and z, its outline a rectangle w by d with corners of radius r. `prof` runs up its side as
// [out, y, normal out, normal up]; it is closed by a flat top at the last height (uv there: x and z) and, with `foot`, a bottom
export function slab(w, d, r, prof, { steps = 5, foot = false, top = true } = {}) {
    const o = part(), loop = [];
    for (let c = 0; c < 4; c++) for (let i = 0; i <= steps; i++) { const a = (c + i / steps) * Math.PI / 2, sx = c === 0 || c === 3 ? 1 : -1, sz = c < 2 ? 1 : -1; loop.push([sx * (w / 2 - r), sz * (d / 2 - r), Math.cos(a), Math.sin(a)]); }
    const m = loop.length, q = prof.length;
    for (const [cx, cz, a, b] of loop) for (const [e, y, no, nu] of prof) push(o, cx + a * (r + e), y, cz + b * (r + e), a * no, nu, b * no, cx + a * (r + e), cz + b * (r + e));
    for (let i = 0; i < m; i++) for (let j = 0; j < q - 1; j++) { const a = i * q + j, b = ((i + 1) % m) * q + j; o.idx.push(a, a + 1, b, b, a + 1, b + 1); }
    const cap = (e, y, up) => { const c = push(o, 0, y, 0, 0, up, 0, 0, 0), f = o.p.length / 3; for (const [cx, cz, a, b] of loop) push(o, cx + a * (r + e), y, cz + b * (r + e), 0, up, 0, cx + a * (r + e), cz + b * (r + e)); for (let i = 0; i < m; i++) { const a = f + i, b = f + (i + 1) % m; if (up > 0) o.idx.push(c, b, a); else o.idx.push(c, a, b); } };
    if (top) cap(prof[q - 1][0], prof[q - 1][1], 1); if (foot) cap(prof[0][0], prof[0][1], -1);
    return o;
}
// turned about y: `prof` is [radius, y] from one end to the other; the outside is on the left as it runs
// up. A corner sharper than `crease` (the cosine) keeps its edge
export function turned(prof, { steps = 32, crease = 0.6, from = 0, to = Math.PI * 2, wobble = null } = {}) {
    const o = part(), rows = [];
    const dir = (i) => { const a = prof[i], b = prof[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; };
    for (let i = 0; i < prof.length; i++) {
        const a = i ? dir(i - 1) : dir(0), b = i < prof.length - 1 ? dir(i) : a;
        if (a[0] * b[0] + a[1] * b[1] < crease) rows.push([prof[i], a, i], [prof[i], b, i]); else rows.push([prof[i], [a[0] + b[0], a[1] + b[1]], i]);
    }
    for (let k = 0; k <= steps; k++) { const t = from + (to - from) * k / steps, c = Math.cos(t), s = Math.sin(t); rows.forEach(([[r, y], [nr, ny], i]) => { const e = wobble ? wobble(t, y) : 0; push(o, c * (r + e), y, s * (r + e), c * nr, ny, s * nr, k / steps, i / (prof.length - 1)); }); }
    const q = rows.length;
    for (let k = 0; k < steps; k++) for (let j = 0; j < q - 1; j++) { if (rows[j][2] === rows[j + 1][2]) continue; const a = k * q + j, b = (k + 1) * q + j; o.idx.push(a, a + 1, b, b, a + 1, b + 1); }
    return o;
}
// a rod along `path` ([x, y, z] points, smoothed through), its section an ellipse `a` by `b` (numbers or functions of
// 0..1 along it); `up` says which way b points. uv: u round it, v along it in metres
export function rod(path, a, b = a, { steps = 24, round = 8, up = [0, 1, 0], caps = true, straight = false, square = 1 } = {}) {
    const o = part(), pts = path.map((p) => new THREE.Vector3(...p)), curve = straight ? null : new THREE.CatmullRomCurve3(pts, false, 'centripetal'), U = new THREE.Vector3(...up);
    const n = straight ? pts.length - 1 : steps, P = new THREE.Vector3(), T = new THREE.Vector3(), S = new THREE.Vector3(), B = new THREE.Vector3(), last = new THREE.Vector3(); let len = 0;
    for (let i = 0; i <= n; i++) {
        const t = i / n; if (straight) { P.copy(pts[i]); T.copy(pts[Math.min(n, i + 1)]).sub(pts[Math.max(0, i - 1)]).normalize(); } else { curve.getPoint(t, P); curve.getTangent(t, T); }
        if (i) len += P.distanceTo(last); last.copy(P);
        S.crossVectors(T, U); if (S.lengthSq() < 1e-6) S.set(1, 0, 0); S.normalize(); B.crossVectors(S, T);
        const ra = typeof a === 'function' ? a(t) : a, rb = typeof b === 'function' ? b(t) : b;
        for (let k = 0; k <= round; k++) { const w = (k / round) * Math.PI * 2, c = Math.sign(Math.cos(w)) * Math.pow(Math.abs(Math.cos(w)), square), s = Math.sign(Math.sin(w)) * Math.pow(Math.abs(Math.sin(w)), square); push(o, P.x + S.x * c * ra + B.x * s * rb, P.y + S.y * c * ra + B.y * s * rb, P.z + S.z * c * ra + B.z * s * rb, S.x * c * rb + B.x * s * ra, S.y * c * rb + B.y * s * ra, S.z * c * rb + B.z * s * ra, k / round, len); }
    }
    const q = round + 1;
    for (let i = 0; i < n; i++) for (let k = 0; k < round; k++) { const c = i * q + k, d = c + q; o.idx.push(c, d, c + 1, d, d + 1, c + 1); }
    if (caps) for (const [i, sg] of [[0, -1], [n, 1]]) { const f = i * q, nx = (o.p[(i ? f - q : f + q) * 3] - o.p[f * 3]), ny = (o.p[(i ? f - q : f + q) * 3 + 1] - o.p[f * 3 + 1]), nz = (o.p[(i ? f - q : f + q) * 3 + 2] - o.p[f * 3 + 2]); let x = 0, y = 0, z = 0; for (let k = 0; k < round; k++) { x += o.p[(f + k) * 3] / round; y += o.p[(f + k) * 3 + 1] / round; z += o.p[(f + k) * 3 + 2] / round; }
        const c = push(o, x, y, z, -nx, -ny, -nz, 0.5, o.uv[f * 2 + 1]), g = c + 1; for (let k = 0; k <= round; k++) push(o, o.p[(f + k) * 3], o.p[(f + k) * 3 + 1], o.p[(f + k) * 3 + 2], -nx, -ny, -nz, 0.5, o.uv[f * 2 + 1]); for (let k = 0; k < round; k++) if (sg > 0) o.idx.push(c, g + k + 1, g + k); else o.idx.push(c, g + k, g + k + 1); }
    return o;
}
// a plain box with its edges taken off by `e`
export function box(w, h, d, e = 0.01) {
    const o = part(), x = w / 2, y = h / 2, z = d / 2;
    const face = (n, u, v, a, b, c) => { const f = o.p.length / 3; for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) push(o, n[0] * a + u[0] * s * (b - e) + v[0] * t * (c - e), n[1] * a + u[1] * s * (b - e) + v[1] * t * (c - e), n[2] * a + u[2] * s * (b - e) + v[2] * t * (c - e), ...n, s * b, t * c); o.idx.push(f, f + 1, f + 2, f, f + 2, f + 3); return f; };
    const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1], m = (v) => v.map((q) => -q);
    const F = [face(X, m(Z), Y, x, z, y), face(m(X), Z, Y, x, z, y), face(Y, X, m(Z), y, x, z), face(m(Y), X, Z, y, x, z), face(Z, X, Y, z, x, y), face(m(Z), m(X), Y, z, x, y)];
    if (e > 0) {
        // the bevels: between every two faces that meet, and the little triangle at every corner. A corner of a face is found by where it is
        const at = {}, key = (i) => [Math.sign(o.p[i * 3]), Math.sign(o.p[i * 3 + 1]), Math.sign(o.p[i * 3 + 2])].join();
        F.forEach((f, q) => { for (let i = 0; i < 4; i++) (at[key(f + i)] ||= {})[q] = f + i; });
        const tri = (a, b, c) => { const v = (i) => new THREE.Vector3(o.p[i * 3], o.p[i * 3 + 1], o.p[i * 3 + 2]), A = v(a), nn = v(b).sub(A).cross(v(c).sub(A)); if (nn.dot(A) < 0) o.idx.push(a, c, b); else o.idx.push(a, b, c); };
        const ks = Object.keys(at); for (const k of ks) { const t = Object.values(at[k]); tri(t[0], t[1], t[2]); }
        for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < ks.length; j++) { const A = at[ks[i]], B = at[ks[j]], both = Object.keys(A).filter((q) => q in B); if (both.length === 2) { tri(A[both[0]], A[both[1]], B[both[0]]); tri(A[both[1]], B[both[1]], B[both[0]]); } }
    }
    return o;
}
export const place = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s));
