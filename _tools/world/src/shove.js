// The rex puts its head to a standing stone. No two stones are cut alike, they stand turned a little this way and that, and
// the animal breathes: a lunge of a fixed length ends now short of the stone and now inside it. So the way from the muzzle to
// the rock is measured, on the stone's own triangles, and the body is moved by just so much (see `reach` in gait.js).
import * as THREE from 'three/webgpu';

const _v = new THREE.Vector3(), _m = new THREE.Matrix4();

// The outside of a head, as few points: those that lie furthest out in a number of directions, ahead and below and to the sides.
// They are kept as they lie to the bone, so they go where it goes.
export function muzzle(animal, name, also) {
    const mesh = animal.caster || animal.mesh, g = mesh.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, bones = mesh.skeleton.bones, bone = animal.bone[name], me = bones.indexOf(bone), it = bones.indexOf(animal.bone[also]);
    animal.mesh.updateWorldMatrix(true, false); animal.mesh.updateMatrixWorld(true); _m.copy(bone.matrixWorld).invert();
    const far = [], best = [], out = [];
    for (let a = -5; a <= 4; a++) for (const s of [-0.7, -0.25, 0.25, 0.7]) { const e = a * 0.3; far.push(Math.cos(e) * Math.cos(s), Math.sin(e), Math.sin(s) * Math.cos(e)); best.push(-1e9); out.push(0, 0, 0); }
    for (let i = 0; i < g.attributes.position.count; i++) {
        let w = 0; for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === me || si.getComponent(i, k) === it) w += sw.getComponent(i, k); if (w < 0.9) continue;
        mesh.getVertexPosition(i, _v).applyMatrix4(mesh.matrixWorld).applyMatrix4(_m);
        for (let k = 0; k < best.length; k++) { const d = _v.x * far[k * 3] + _v.y * far[k * 3 + 1] + _v.z * far[k * 3 + 2]; if (d > best[k]) { best[k] = d; out[k * 3] = _v.x; out[k * 3 + 1] = _v.y; out[k * 3 + 2] = _v.z; } }
    }
    return { bone, at: new Float32Array(out), n: best.length };
}

// The stones of a ring, each as something to run into: its triangles, picked out of the ring's one mesh while the world is being
// built (in the middle of a walk it would cost a frame). Only one is ever being pushed, so what is worked out for it is kept once.
export function facesOf(geometry, count) {
    const p = geometry.attributes.position, s = geometry.attributes.si, ix = geometry.index, n = ix ? ix.count : p.count, t = Array.from({ length: count }, () => []);
    for (let i = 0; i < n; i += 3) { const to = t[Math.round(s.getX(ix ? ix.getX(i) : i))]; if (to) for (let k = 0; k < 3; k++) { const j = ix ? ix.getX(i + k) : i + k; to.push(p.getX(j), p.getY(j), p.getZ(j)); } }
    const most = Math.max(0, ...t.map((q) => q.length)), use = new Float32Array(most), now = new Float32Array(most); return t.map((q) => new Face(q, use, now));
}
class Face {
    constructor(corners, use, now) { this.all = new Float32Array(corners); this.use = use; this.now = now; this.n = 0; }
    // from where, and which way: only what looks at the animal and lies in the head's path is kept
    aim(matrix, x, z, heading) {
        this.x = x; this.z = z; this.fx = Math.sin(heading); this.fz = -Math.cos(heading); this.use.set(this.all); this.n = this.all.length; this.pose(matrix);
        const q = this.now; let m = 0;
        for (let i = 0; i < this.all.length; i += 9) {
            const back = (q[i + 3] - q[i]) * (q[i + 7] - q[i + 1]) - (q[i + 4] - q[i + 1]) * (q[i + 6] - q[i]);
            if (Math.min(q[i], q[i + 3], q[i + 6]) > 0.8 || Math.max(q[i], q[i + 3], q[i + 6]) < -0.8 || Math.abs(back) < 1e-6) continue;
            for (let k = 0; k < 9; k++) this.use[m + k] = this.all[i + k]; m += 9;
        }
        this.n = m; this.pose(matrix);
    }
    // where it stands now: every corner as (across, up, ahead)
    pose(matrix) { const e = matrix.elements, a = this.use, q = this.now; for (let i = 0; i < this.n; i += 3) { const x = a[i], y = a[i + 1], z = a[i + 2], X = e[0] * x + e[4] * y + e[8] * z + e[12] - this.x, Y = e[1] * x + e[5] * y + e[9] * z + e[13], Z = e[2] * x + e[6] * y + e[10] * z + e[14] - this.z; q[i] = -X * this.fz + Z * this.fx; q[i + 1] = Y; q[i + 2] = X * this.fx + Z * this.fz; } }
    // how far a point can still go before it touches (9 when it would go past)
    gap(px, py, pz) {
        const q = this.now, X = px - this.x, Z = pz - this.z, u = -X * this.fz + Z * this.fx, d = X * this.fx + Z * this.fz; let near = 9;
        for (let i = 0; i < this.n; i += 9) {
            const ax = q[i] - u, ay = q[i + 1] - py, bx = q[i + 3] - u, by = q[i + 4] - py, cx = q[i + 6] - u, cy = q[i + 7] - py;
            const c = ax * by - ay * bx, a = bx * cy - by * cx, b = cx * ay - cy * ax; if ((a < 0 || b < 0 || c < 0) && (a > 0 || b > 0 || c > 0)) continue;
            const w = a + b + c; if (Math.abs(w) < 1e-9) continue; const z = (a * q[i + 2] + b * q[i + 5] + c * q[i + 8]) / w - d; if (z < near) near = z;
        }
        return near;
    }
}

// The least gap between a muzzle and a stone, and where: `at` is filled with that point of the muzzle.
export function between(face, m, at) {
    m.bone.updateWorldMatrix(true, false); let near = 9;
    for (let k = 0; k < m.n; k++) { _v.fromArray(m.at, k * 3).applyMatrix4(m.bone.matrixWorld); const g = face.gap(_v.x, _v.y, _v.z); if (g < near) { near = g; at.copy(_v); } }
    return near;
}
