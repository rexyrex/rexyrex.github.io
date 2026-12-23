// How the sculpted animals carry themselves. The body is moved first (it breathes, leans, turns, shoves) and the legs
// are then worked out from where the feet stand: a foot is put down somewhere on the island and stays there, on its
// own patch of ground, until it is lifted for the next step.
//
// Everything that can be is a function of the clock, so that a picture taken at a given moment is always the same one.
import * as THREE from 'three/webgpu';
import { clamp as cl, lerp, smoothstep as sstep } from './noise.js';
import { muzzle, between } from './shove.js';

const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _a = new THREE.Vector3(), _ax = new THREE.Vector3(), _m = new THREE.Matrix4();
const hash = (k, s) => { const v = Math.sin(k * 127.1 + s * 311.7) * 43758.5453; return v - Math.floor(v); };
// A look that holds still and then moves on: a new place every `every` seconds, reached quickly and kept.
export const glance = (t, every, s, quick = 0.2) => { const k = Math.floor(t / every), u = sstep(0, quick, t / every - k); return lerp(hash(k - 1, s), hash(k, s), u) * 2 - 1; };
export const breathing = (t, period, s) => { const u = (t / period + s) % 1; return u < 0.42 ? sstep(0, 0.42, u) : 1 - sstep(0.46, 0.98, u); };       // in, a little faster than out
const blinkAt = (t, s) => { let c = 0; for (let j = 0; j < 2; j++) { const every = j ? 9.7 : 5.3, k = Math.floor(t / every), at = (0.15 + 0.6 * hash(k, s + j)) * every, u = (t - k * every - at) / 0.34; if (u > 0 && u < 1) c = Math.max(c, u < 0.35 ? sstep(0, 0.35, u) : 1 - sstep(0.45, 1, u)); } return c; };

// ---- the feet
// spec: [{ side, hip, knee, ankle, ball, home: [ahead, out] }], names of bones and where the foot likes to stand (in the
// animal's own metres, from its middle). The ball is the joint the toes start from.
export class Feet {
    constructor(animal, spec, o = {}) {
        this.a = animal; this.o = { lift: 0.32, time: 0.55, far: 0.3, sink: 0.02, roll: 0.75, ...o }; const by = (n) => animal.species.bones[animal.species.index.get(n)];
        this.f = spec.map((q) => {
            const [H, K, A, B] = [q.hip, q.knee, q.ankle, q.ball].map(by), sd = B.z < 0 ? -1 : 1;
            return { ...q, sd, H, K, A, B, l1: Math.hypot(K.x - H.x, K.y - H.y), l2: Math.hypot(A.x - K.x, A.y - K.y), a1: Math.atan2(K.y - H.y, K.x - H.x), a2: Math.atan2(A.y - K.y, A.x - K.x), tilt: Math.atan2((A.z - H.z), H.y - A.y), fx: A.x - B.x, fy: A.y - B.y, fz: A.z - B.z,
                toes: ['A', 'B', 'C'].map((k) => 'toe' + k + q.side).filter((n) => animal.bone[n]).map((n) => { const T = by(n), d = new THREE.Vector3(T.tip[0] - T.x, 0, T.tip[2] - T.z); return { n, at: [T.x - B.x, T.y - B.y, T.z - B.z], tip: [T.tip[0] - B.x, T.tip[1] - B.y, T.tip[2] - B.z], y: T.tip[1], l: d.length(), ax: new THREE.Vector3(-d.z, 0, d.x).normalize(), bend: 0 }; }),
                x: 0, z: 0, y: 0, pitch: 0, roll: 0, from: [0, 0, 0], to: [0, 0, 0], t0: -1, up: 0, turn: 0 };
        });
        // (how far a foot reaches before its ball: a lifted one hangs no lower than its height allows, or its claws would plough the land)
        for (const f of this.f) f.reach = Math.max(0.01, ...f.toes.map((q) => q.l));
        this.set = false;
    }
    spot(f, out, dx = 0, dz = 0) { const a = this.a, s = a.scale, h = a.heading, fx = Math.sin(h), fz = -Math.cos(h), ah = (f.home[0] + dx) * s, ou = (f.home[1] * f.sd + dz) * s; out[0] = a.x + fx * ah - fz * ou; out[1] = a.z + fz * ah + fx * ou; out[2] = h; return out; }        // (model +z is to the animal's right as heading turns: x = f, z = f turned a quarter)
    ground(f, x, z) { const i = this.a.island, land = this.o.land || ((u, v) => i.heightAt(u, v)), h = this.a.heading, s = this.a.scale, r = 0.45 * s, fx = Math.sin(h), fz = -Math.cos(h); f.y = land(x, z); f.pitch = cl(Math.atan2(land(x + fx * r, z + fz * r) - land(x - fx * r * 0.4, z - fz * r * 0.4), r * 1.4), -0.45, 0.45); f.roll = cl(Math.atan2(land(x + fz * r * 0.7, z - fx * r * 0.7) - land(x - fz * r * 0.7, z + fx * r * 0.7), r * 1.4), -0.35, 0.35);        // (turned about the way it points, its right side goes down)
        // (and each toe bends at its root until its end lies on the land there: a foot as stiff as a plate runs one toe into a slope and holds another over it)
        if (f.toes.length) { _q.setFromEuler(_e.set(f.roll, 0, f.pitch, 'YZX')); const y0 = f.y + (f.B.y - this.o.sink) * s; for (const q of f.toes) { _a.fromArray(q.tip).applyQuaternion(_q); const a = _a.x * s, c = _a.z * s; q.bend = cl(Math.atan2(land(x + fx * a - fz * c, z + fz * a + fx * c) + (q.y - this.o.sink) * s - y0 - _a.y * s, q.l * s), -0.42, 0.42); } }
    }
    // put every foot down where it belongs, at once
    plant() { for (const f of this.f) { this.spot(f, f.to, f.dx || 0, f.dz || 0); f.from = f.to.slice(); f.x = f.to[0]; f.z = f.to[1]; f.turn = f.to[2]; f.t0 = -1; f.up = 0; this.ground(f, f.x, f.z); } this.set = true; }
    level() { let y = 0; for (const f of this.f) y += f.y; return y / this.f.length; }
    // lift whichever foot is furthest from where it should stand, one at a time (`rate`: how fast the animal is turning)
    follow(t, rate, hurry) {
        const T = lerp(this.o.time, 0.36, hurry), far = lerp(this.o.far, 0.2, hurry); let busy = false, worst = null, wd = far;
        for (const f of this.f) {
            if (f.t0 >= 0) { const u = (t - f.t0) / T; if (u >= 1 || u < 0) { f.t0 = -1; f.x = f.to[0]; f.z = f.to[1]; f.turn = f.to[2]; f.up = 0; this.ground(f, f.x, f.z); } else { busy = true; const e = sstep(0.05, 0.95, u), y0 = f.y0; f.x = lerp(f.from[0], f.to[0], e); f.z = lerp(f.from[1], f.to[1], e); f.turn = lerp(f.from[2], f.to[2], e); this.ground(f, f.x, f.z); f.y = lerp(y0, f.y, e); f.up = Math.sin(Math.PI * Math.pow(u, 0.85)); } }
            if (f.t0 < 0) { this.spot(f, _s, f.dx || 0, f.dz || 0); const d = (Math.hypot(_s[0] - f.x, _s[1] - f.z) + 0.5 * Math.abs(_s[2] - f.turn) * this.a.scale) / this.a.scale; if (d > wd) { wd = d; worst = f; } }
        }
        if (!busy && worst) { const f = worst, h = this.a.heading; this.a.heading = h + rate * T * 0.8; this.spot(f, f.to, f.dx || 0, f.dz || 0); this.a.heading = h; f.from[0] = f.x; f.from[1] = f.z; f.from[2] = f.turn; f.y0 = f.y; f.t0 = t; }
    }
    // The feet of an animal on the march, from nothing but how far it has come. track(d, out) says where on its way it is
    // after d metres: [x, z, heading]. Each foot stands where the middle of its step falls and is carried to the next.
    march(track, d, stride, duty) {
        const s = this.a.scale; for (const f of this.f) {
            const c = d / stride + f.beat, n = Math.floor(c), u = c - n, put = (m, out) => { track((m - f.beat + duty / 2) * stride, _w); const fx = Math.sin(_w[2]), fz = -Math.cos(_w[2]), ah = f.home[0] * s, ou = f.home[1] * f.sd * s; out[0] = _w[0] + fx * ah - fz * ou; out[1] = _w[1] + fz * ah + fx * ou; out[2] = _w[2]; };
            if (f.n !== n) { f.n = n; put(n, f.to); } if (u < duty) { f.x = f.to[0]; f.z = f.to[1]; f.turn = f.to[2]; f.up = 0; if (f.step !== n) { f.step = n; this.ground(f, f.x, f.z); f.y1 = f.y; } }
            else { if (f.step !== n + 0.5) { f.step = n + 0.5; f.y0 = this.a.island.heightAt(f.to[0], f.to[1]); put(n + 1, f.from); f.y1 = this.a.island.heightAt(f.from[0], f.from[1]); f.next = f.from.slice(); } const v = (u - duty) / (1 - duty), e = sstep(0, 1, v); f.x = lerp(f.to[0], f.next[0], e); f.z = lerp(f.to[1], f.next[1], e); f.turn = f.to[2] + wrap(f.next[2] - f.to[2]) * e; f.y = lerp(f.y0, f.y1, e); f.up = Math.sin(Math.PI * Math.pow(v, 0.8)); }
        }
    }
    // the joints of each leg, from where the body now is. `lean`: how far the foot's long bone follows the foot's place
    solve(lean = 0.38) {
        const a = this.a, B = a.bone, m = a.mesh, s = a.scale, h = a.heading, fx = Math.sin(h), fz = -Math.cos(h);
        for (const f of this.f) {
            // what the leg hangs from, as it now stands
            _m.identity(); for (let p = B[f.hip].parent; p && p.isBone; p = p.parent) { p.updateMatrix(); _m.premultiply(p.matrix); }
            const e = _m.elements, rz = Math.atan2(e[1], Math.hypot(e[0], e[2])), rx = Math.atan2(e[6], e[5]);
            const wx = f.x - m.position.x, wz = f.z - m.position.z, bx = (wx * fx + wz * fz) / s, bz = (-wx * fz + wz * fx) / s, by = (f.y - m.position.y) / s - this.o.sink + f.B.y + f.up * this.o.lift;
            const back = cl(bx - f.B.x, -1.2, 1.2), phi = lean * back - f.up * this.o.roll, c = Math.cos(phi), n = Math.sin(phi);
            // The ankle, seen from the hip. A leg that leans out leans the foot's long bone with it, and the ankle must stand
            // that much to the side for the ball to come down on its spot: how far it leans is found by going round thrice.
            const up = f.fx * n + f.fy * c; let roll = 0, th = 0; _m.invert();
            for (let i = 0; i < 3; i++) { const cc = Math.cos(th), ss = Math.sin(th); _a.set(bx + f.fx * c - f.fy * n, by + up * cc - f.fz * ss, bz + up * ss + f.fz * cc).applyMatrix4(_m).sub(B[f.hip].position); roll = -(Math.atan2(_a.z, -_a.y) - f.tilt); th = roll + rx; }
            const dy = -Math.hypot(_a.y, _a.z), dx = _a.x, d = cl(Math.hypot(dx, dy), Math.abs(f.l1 - f.l2) * 1.02, (f.l1 + f.l2) * 0.998), dir = Math.atan2(dy, dx);
            const k = Math.acos(cl((f.l1 * f.l1 + d * d - f.l2 * f.l2) / (2 * f.l1 * d), -1, 1)), bend = f.back ? -1 : 1, t1 = dir + k * bend, kx = Math.cos(t1) * f.l1, ky = Math.sin(t1) * f.l1, t2 = Math.atan2(Math.sin(dir) * d - ky, Math.cos(dir) * d - kx);
            const r1 = wrap(t1 - f.a1), r2 = wrap(t2 - f.a2);
            B[f.hip].rotation.set(roll, 0, r1); B[f.knee].rotation.set(0, 0, r2 - r1); B[f.ankle].rotation.set(0, 0, phi - rz - r2);
            // The sole lies on its patch of ground and points where it was put down, whatever the hips above it have turned to since:
            // all that the joints over it do is taken back out, or the claws would stand a hand's breadth beside their own print.
            const toe = B[f.ball]; if (toe) { toe.quaternion.identity(); for (let p = B[f.ankle]; p && p.isBone; p = p.parent) toe.quaternion.premultiply(p.quaternion); toe.quaternion.invert().multiply(_q.setFromEuler(_e.set(f.roll * (1 - f.up), wrap(h - f.turn), f.pitch * (1 - f.up) - Math.min(f.up * 0.9, Math.asin(Math.min(0.8, f.up * this.o.lift / f.reach))), 'YZX'))); }
            for (const q of f.toes) B[q.n].quaternion.setFromAxisAngle(q.ax, q.bend * (1 - f.up) - 0.18 * f.up);
            f.phi = phi;
        }
    }
}
const _s = [0, 0, 0], _w = [0, 0, 0], wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

// ---- a tail that comes after: each length of it follows the one before, late
export class Tail {
    // (`most`: how far its end may lag behind the hips, `each`: how far one length may bend against the one before)
    constructor(animal, n, most = 1.4, each = 0.4) { this.a = animal; this.n = n; this.most = most; this.each = each; this.v = new Float32Array(n + 1); this.reset(); }
    reset() { this.v.fill(this.a.heading || 0); }
    step(dt) { const v = this.v; v[0] = this.a.heading; for (let i = 1; i <= this.n; i++) { const d = wrap(v[i - 1] - v[i]); v[i] += d * Math.min(1, dt * (3.4 - 0.25 * i)); if (Math.abs(wrap(v[0] - v[i])) > this.most) v[i] = v[0] - Math.sign(wrap(v[0] - v[i])) * this.most; } }
    yaw(i) { return cl(wrap(this.v[i - 1] - this.v[i]), -this.each, this.each); }
}

// ---- eyes: the lid turns down over the ball about a line through its corners
export function blink(a, t, s, droop = 0) {
    const c = Math.max(droop, blinkAt(t, s)); for (const sd of ['L', 'R']) { const b = a.bone['lid' + sd]; if (!b) return; const q = a.species.bones[a.species.index.get('lid' + sd)]; _ax.set(q.tip[0] - q.x, q.tip[1] - q.y, q.tip[2] - q.z).normalize(); b.quaternion.setFromAxisAngle(_ax, (sd === 'L' ? 1 : -1) * 1.22 * c); }
}

// Where the eyes are turned: to whoever is looking, as far as an eye turns in its socket, or, at a desk, to what is on the screen.
// They go there in one jump and rest, then go off for a moment and come back: an eye that slides, or never moves, is glass.
const _d = new THREE.Vector3(), _h = new THREE.Matrix4(), TURN = 0.36;
export function look(a, t, s, desk) {
    if (!a.bone.eyeL || !a.eye) return; const head = a.bone.head; _h.copy(head.matrixWorld).invert();
    for (const sd of ['L', 'R']) {
        const b = a.bone['eye' + sd], q = a.species.bones[a.species.index.get('eye' + sd)], n = sd === 'L' ? 1 : -1; _ax.set(q.tip[0] - q.x, q.tip[1] - q.y, q.tip[2] - q.z).normalize();
        if (desk) _d.set(0.88, -0.36, 0.30 * n); else { _d.copy(a.eye).applyMatrix4(_h).sub(b.position).normalize(); if (_d.dot(_ax) < 0.25) _d.set(0.72, 0, 0.70 * n); }        // (whom this eye cannot see at all it does not look for)
        _d.x += 0.16 * glance(t, 3.1, s + 8, 0.04); _d.y += 0.10 * glance(t + 1, 4.3, s + 9, 0.04); _d.normalize();
        const far = Math.acos(cl(_d.dot(_ax), -1, 1)); _q.setFromUnitVectors(_ax, _d); b.quaternion.identity().slerp(_q, Math.min(1, TURN / Math.max(far, 1e-4)));
    }
}

// ==== the Tyrannosaurus ===========================================================
export function rexSetup(a) {
    // (a hand ends at the point of its lower claw, and that is what the desk is set under: with the middle of the hand for its end the claws stand in the metal)
    for (const b of a.species.bones) if (/^hand[LR]$/.test(b.name)) b.tip = [b.x + 0.30, b.y - 0.345, b.z];
    a.feet = new Feet(a, ['L', 'R'].map((s) => ({ side: s, hip: 'thigh' + s, knee: 'shin' + s, ankle: 'foot' + s, ball: 'toe' + s, home: s === 'L' ? [0.74, 0.47] : [0.26, 0.47] })));
    a.tail = new Tail(a, 6, 0.55, 0.13); a.was = 0; a.rate = 0; a.sweep = 0; a.sweptAt = null; a.snout = muzzle(a, 'head', 'jaw'); a.touch = new THREE.Vector3(); a.gap = 9; a.drive = 0;
}
const N3 = ['neck', 'neck2', 'neck3'], TAIL_BEND = [0, 0.20, 0.20, 0.19, 0.16, 0.14, 0.11], TAIL_SAG = [0, 0.48, 0.34, 0.18, 0, 0, 0], TAIL_LIFT = [0, 0, 0, 0.20, 0.27, 0.28, 0.25], TAIL_CURL = [0, 0, 0, 0.08, 0.26, 0.33, 0.33];          // (what share of its bend each length of the tail takes)
// How it carries itself at each stop (by the stop's id), on top of everything else it does. yaw: which way it looks (left
// is more); neck: how far the neck is lowered, with the muzzle kept level; nod: the head alone, up; tip: the head on one
// side; jaw: how far it hangs open; growl: how much the jaw trembles, in long breaths; side: metres of weight over the
// right leg, whose thigh swells under it; twist: the hips turned from the feet; low: metres it sinks into its knees; pitch: the back tipped up at the
// front; tail: to which side it is bent; arc: the line of the tail, which hangs a little behind the hips, lifts again towards its
// end, and there bends on to the same side or (below nought) back to the other; feet: the left foot and the right one ahead of where they would stand (one well before
// the other, and that one before which leaves both to be seen from where the visitor looks: the other way round they stand
// one behind the other, and tonnes of animal on a single post).
export const MOOD = {
    top: { yaw: 0.50, neck: 0.34, nod: 0.02, tip: -0.10, jaw: 0.17, growl: 1, side: -0.14, twist: 0.07, low: 0.06, pitch: -0.03, tail: 1.3, arc: [0.20, 0.44, 0.34], feet: [-0.42, 0.40] },
    typing: { yaw: -0.42, neck: 0.02, nod: 0.02, tip: 0.10, jaw: 0.13, growl: 0.6, side: 0.13, twist: -0.05, low: 0.12, pitch: -0.06, tail: -1.2, arc: [0.14, 0.30, -0.40], feet: [0.54, -0.58] },
    balloons: { yaw: -0.10, neck: -0.10, nod: 0.18, tip: 0.10, jaw: 0.24, growl: 0.4, side: 0.07, twist: 0.05, low: 0, pitch: 0.05, tail: -1, arc: [0.12, 0.52, 0.25], feet: [0, 0.12] },
    apps: { yaw: -0.40, neck: -0.16, nod: 0.02, tip: 0.06, jaw: 0.10, growl: 1, side: 0.12, twist: 0.05, low: 0.08, pitch: 0.05, tail: 1.2, arc: [0.16, 0.34, -0.30], feet: [-0.44, 0.30], back: 0.22 },
    tesla: { yaw: -0.16, neck: 0.30, nod: 0.06, tip: 0.08, jaw: 0.13, growl: 0.5, side: -0.13, twist: 0.12, low: 0.13, pitch: -0.02, tail: -1.1, arc: [0.24, 0.34, 0.42], feet: [0.42, -0.60] },
    music: { yaw: 0.05, neck: 0.12, nod: 0, tip: 0.10, jaw: 0.07, growl: 0, side: 0.09, twist: -0.06, low: 0.02, pitch: 0, tail: 1.2, arc: [0.10, 0.56, -0.28], feet: [-0.10, 0.22] },
    log: { yaw: 0.30, neck: 0.10, nod: 0.04, tip: -0.12, jaw: 0.15, growl: 0.8, side: 0.13, twist: 0.05, low: 0.09, pitch: 0.02, tail: 1.1, arc: [0.22, 0.38, -0.38], feet: [0.42, -0.46] },
    contact: { yaw: 0.40, neck: 0.16, nod: -0.04, tip: 0.16, jaw: 0.13, growl: 1, side: 0.13, twist: 0.08, low: 0.05, pitch: 0.01, tail: -1.2, arc: [0.18, 0.48, 0.32], feet: [-0.34, 0.24] },
};
const CALM = { arc: [0.10, 0.30, 0.20], back: 0, yaw: 0, neck: 0, nod: 0, tip: 0, jaw: 0.04, growl: 0, side: 0, twist: 0, low: 0, pitch: 0, tail: 0, feet: [0, 0] };
// where each foot would stand at time t, before it is put there
export function rexStance(a, t) { const act = a.act || {}, k = act.typing, M = k ? CALM : MOOD[act.mood] || CALM, s = a.seed; for (const f of a.feet.f) { const e = Math.floor(t / 17 + (f.sd > 0 ? 0 : 0.5)); f.dx = k ? 0.22 * f.sd : M.feet[f.sd < 0 ? 0 : 1] + 0.14 * (hash(e, s + f.sd) - 0.5); f.dz = f.sd * (k ? 0.04 : 0.11 + 0.08 * (hash(e, s + 3 + f.sd) - 0.5)); } }
// act (scenes.js and fauna.js write it): typing and lunge 0…1, step (how fast it is turning on the spot), gaze [left, up], beat 0…1;
// for a shove also face (the stone, see shove.js), near (how far from it the muzzle is to be) and, once it has touched, follow (how
// much further it has pushed since)
export function rexMove(a, t, dt) {
    const B = a.bone, act = a.act || {}, s = a.seed, k = act.typing || 0, L = act.lunge || 0, step = Math.min(1, act.step || 0), quiet = (1 - k) * (1 - L);
    if (dt > 0) { a.rate += (wrap(a.heading - a.was) / dt - a.rate) * Math.min(1, dt * 10); a.was = a.heading; } else a.was = a.heading;
    // now and then it puts a foot down somewhere else
    const F = a.feet, M = k ? CALM : MOOD[act.mood] || CALM;
    rexStance(a, t); if (!F.set) F.plant();
    if (dt > 0) { a.tail.step(dt); F.follow(t, a.rate, step); }

    // ---- the body: its weight goes from one leg to the other, slowly, and all the way onto the one that stands while the other steps
    const br = breathing(t, 4.6, s), slow = Math.sin(t * 0.23 + s * 17), slow2 = Math.sin(t * 0.37 + s * 5.3); let side = (M.side + 0.03 * Math.sin(t * 0.29 + s * 4)) * quiet; for (const f of F.f) side -= 0.15 * f.sd * f.up; let mid = 0; for (const f of F.f) mid += ((f.x - a.mesh.position.x) * Math.sin(a.heading) - (f.z - a.mesh.position.z) * Math.cos(a.heading)) / a.scale / F.f.length;
    const r = a.root, up = Math.max(F.f[0].up, F.f[1].up);
    r.position.set(a.rootRest.x - (M.back || 0) * quiet + cl(mid - 0.5, -0.3, 0.3) * 0.6, a.rootRest.y + (F.level() - a.mesh.position.y) / a.scale - 0.05 - M.low * quiet + 0.012 * br - 0.03 * up, side);
    r.rotation.set(-side * 0.42, (M.twist + 0.03 * slow) * quiet + 0.05 * (F.f[0].up - F.f[1].up), (M.pitch + 0.02 * slow2) * quiet + 0.006 * br);
    // the ribs open and close; the throat with them
    if (B.ribs) B.ribs.scale.set(1, 1 + 0.016 * br, 1 + 0.034 * br); B.chest.rotation.set(side * 0.20, (-0.5 * M.twist - 0.04 * slow) * quiet, 0.008 * br);

    // ---- neck and head: it looks at one thing, then at another
    const gz = act.gaze, still = gz ? 0.35 : 0.6, yaw = (0.34 * glance(t, 7.1, s + 1, 0.3) + 0.05 * slow2) * still + (gz ? gz[0] : M.yaw - 0.5 * M.twist), nod = (0.11 * glance(t + 2, 7.9, s + 2, 0.3) + 0.03 * slow) * still + (gz ? gz[1] : 0), tip = M.tip + 0.08 * glance(t + 4, 9.1, s + 3, 0.28) * still, dn = M.neck;
    // (by the lagoon its head goes down on the kick of the drum: the loudspeaker's own count of bars, see RING_W in scenes.js)
    const bob = act.beat ? act.beat * Math.pow(0.5 + 0.5 * Math.cos(5.6 * t - 6.91 - 0.7), 2) : 0;
    B.neck.rotation.set(0, yaw * 0.24, -0.05 - 0.48 * dn + nod * 0.22 - 0.05 * bob + 0.012 * br); B.neck2.rotation.set(0, yaw * 0.24, -0.02 - 0.36 * dn + nod * 0.22 - 0.07 * bob); B.neck3.rotation.set(tip * 0.4, yaw * 0.22, 0.10 * dn + nod * 0.2 + 0.05 * bob); B.head.rotation.set(tip * 0.6, yaw * 0.30, 0.03 + 0.62 * dn + M.nod + nod * 0.36 - 0.10 * bob);
    // The jaw is never quite shut, so that the teeth show; now and then a long slow gape. (It is modelled open: shut is 0.24 up.)
    const gape = Math.pow(Math.max(0, Math.sin(t * 0.17 + s * 11)), 24), rumble = M.growl * sstep(0.1, 0.7, Math.sin(t * 0.9 + s * 6)) * (0.006 * Math.sin(t * 31) + 0.004 * Math.sin(t * 47 + 1)); let jaw = 0.186 - M.jaw - 0.012 * br - 0.02 * bob - (0.36 - M.jaw) * gape + rumble;
    // ---- The tail, level, swinging late and little. Seen from before or behind it is foreshortened, and there a bend the wrong
    // way folds it up into a stump: so it is carried a little to that side on which more of its length shows (`eye`: the lens),
    // and never bent so far that it stops being one long taper.
    let sweep = (M.tail || (s > 0.5 ? 0.5 : -0.5)) * 0.09; if (a.eye) { const ex = a.eye.x - a.mesh.position.x, ez = a.eye.z - a.mesh.position.z, l = Math.hypot(ex, ez) || 1, sh = Math.sin(a.heading), ch = Math.cos(a.heading), along = (-ex * sh + ez * ch) / l, across = (ex * ch + ez * sh) / l; sweep = cl(sweep - 0.58 * along * across / (Math.abs(across) + 0.2), -0.42, 0.42); }
    if (a.sweptAt !== a.stop) { a.sweptAt = a.stop; a.sweep = sweep; } else a.sweep += (sweep - a.sweep) * Math.min(1, dt * 0.7);
    for (let i = 1; i <= 6; i++) B['tail' + i].rotation.set(0, a.tail.yaw(i) + (0.022 + 0.008 * i) * Math.sin(t * 0.62 - i * 0.75 + s * 3) + 0.03 * slow + a.sweep * TAIL_BEND[i] + M.arc[2] * TAIL_CURL[i] * a.sweep / 0.42, M.arc[0] * TAIL_SAG[i] - M.arc[1] * TAIL_LIFT[i] + 0.010 * Math.sin(t * 0.41 - i * 0.6 + s) - (i === 1 ? r.rotation.z * 0.6 : 0));
    for (const [sd, o] of [['L', 0], ['R', 2.1]]) { B['arm' + sd].rotation.set(0, 0, 0.10 + 0.07 * Math.sin(t * 0.7 + s + o)); B['fore' + sd].rotation.set(0, 0, 0.06 + 0.09 * Math.sin(t * 0.55 + s * 2 + o)); B['hand' + sd].rotation.set(0, 0, -0.10 + 0.14 * Math.sin(t * 0.83 + s + o)); }

    // ---- set pieces (scenes.js asks for these)
    if (L > 0.001) {                                                   // it lowers its head to the height of the plate, chin in, and shoves with the front of its snout, the whole weight behind it
        r.rotation.z -= 0.17 * L; r.position.y -= 0.16 * L; r.rotation.y *= 1 - L;
        B.neck.rotation.z = lerp(B.neck.rotation.z, -0.30, L); B.neck2.rotation.z = lerp(B.neck2.rotation.z, -0.27, L); B.neck3.rotation.z = lerp(B.neck3.rotation.z, -0.06, L); B.head.rotation.z = lerp(B.head.rotation.z, 0.22, L); for (const n of N3) B[n].rotation.y *= 1 - L; B.head.rotation.y *= 1 - L; B.head.rotation.x *= 1 - L;
        jaw = lerp(jaw, 0.17, L); B.tail1.rotation.z += 0.13 * L; B.tail2.rotation.z += 0.07 * L;
        // the body goes as far as brings the muzzle to where it is wanted, and never a finger's breadth into the rock
        if (act.face) {
            const room = between(act.face, a.snout, a.touch) - 0.015; let go;
            // (once it is nearer than it should be it gives way at once, not by degrees: on the way down the head comes past the top of the stone)
            if (act.follow === null) { go = Math.min(room, 1.5) - act.near; go = a.drive = go * (go < 0 ? Math.min(1, L * 5) : L); } else go = L * (a.drive + act.follow);
            go = cl(Math.min(go, room), -0.75, 0.80); a.gap = room - go; r.position.x += go / a.scale; a.touch.x += go * act.face.fx; a.touch.z += go * act.face.fz;
        }
    } else a.gap = 9;
    if (k > 0.001) {                                                   // reared up at a desk, tapping, its head on one side to see the screen
        r.rotation.z += 0.25 * k; r.position.y += 0.04 * k; r.position.x += 0.10 * k; B.tail1.rotation.z -= 0.13 * k; B.tail2.rotation.z -= 0.14 * k; B.tail3.rotation.z -= 0.02 * k; B.tail4.rotation.z += 0.08 * k;
        const g = 0.05 * glance(t, 3.7, s + 5, 0.12); B.chest.rotation.z -= 0.05 * k; B.neck.rotation.set(0, lerp(B.neck.rotation.y, -0.42 + 0.02 * slow, k), lerp(B.neck.rotation.z, 0.15, k)); B.neck2.rotation.set(0.05 * k, lerp(B.neck2.rotation.y, -0.24 + 0.02 * slow2, k), lerp(B.neck2.rotation.z, -0.07, k)); B.neck3.rotation.set(0.08 * k, lerp(B.neck3.rotation.y, 0.30, k), lerp(B.neck3.rotation.z, -0.27, k)); B.head.rotation.set(0.16 * k, lerp(B.head.rotation.y, 0.32 + g, k), lerp(B.head.rotation.z, -0.36 + 0.4 * g, k));
        const tap = (o) => Math.pow(Math.max(0, Math.sin(t * 11 + o)), 2), tl = tap(0), tr = tap(2.4 + Math.sin(t * 1.7));
        for (const [sd, p] of [['L', tl], ['R', tr]]) { B['arm' + sd].rotation.z = lerp(B['arm' + sd].rotation.z, 0.62 + 0.05 * p, k); B['fore' + sd].rotation.z = lerp(B['fore' + sd].rotation.z, 0.12 + 0.10 * p, k); B['hand' + sd].rotation.z = lerp(B['hand' + sd].rotation.z, -0.62 - 0.235 * p, k); B['hand' + sd].rotation.y = (sd === 'L' ? -0.5 : 0.5) * k; B['arm' + sd].rotation.x = (sd === 'L' ? -0.34 : 0.34) * k; }            // (the elbows out and the hands turned in, so that from the lens arm, hand and both fingers are seen apart)
        jaw = lerp(jaw, 0.170 + 0.02 * g, k);
    }
    // (At the desk its arms are a fifth longer than they ought to be. The whole joke hangs on them, and from ten metres off nobody has measured.)
    for (const sd of ['L', 'R']) B['arm' + sd].scale.setScalar(1 + 0.2 * k);
    B.jaw.rotation.set(0, 0, jaw); blink(a, t, s, 0.02); look(a, t, s, k > 0.5);
    // The thigh that carries the weight swells to the side, and the shank under it does not (a swelling along the axis the knee
    // turns about is undone exactly by the joint below).
    for (const f of F.f) { const load = 1 + 0.15 * cl(0.5 + side * f.sd * 3.6, 0, 1) * (1 - f.up), H = B[f.hip], K = B[f.knee]; if (f.kz === undefined) f.kz = K.position.z; H.scale.z = load; K.scale.z = 1 / load; K.position.z = f.kz / load; }
    F.solve();
}

// ==== the plant-eaters ============================================================
// stride: metres covered while each foot steps once; duty: how much of that a foot stands; low: how far the body sinks into
// its knees when it walks; roll, lean: how much the long bone of the foot tips when it is lifted, and as it falls behind
const HERD = {
    hadro: { stride: 2.5, duty: 0.64, low: 0.05, lift: 0.26, roll: 0.75, lean: 0.36, tail: 5, home: [[0.42, 0.18], [0.16, -0.16]] },
    trike: { stride: 1.7, duty: 0.68, low: 0.07, lift: 0.17, roll: 0.55, lean: 0.30, tail: 3, home: [[0.14, 0.12], [0.02, -0.06]] },
    sauropod: { stride: 3.2, duty: 0.72, low: 0.16, lift: 0.34, roll: 0.42, lean: 0.24, tail: 5, home: [[0.22, 0.30], [0.05, -0.12]] },
};
// (a slow walk: left hind, left fore, right hind, right fore, a quarter of a step apart)
export function herdSetup(a) {
    const h = a.gaitOf = HERD[a.species.key], S = a.species.bones, at = (n) => S[a.species.index.get(n)], spec = [];
    for (const [i, sd] of [[0, 'L'], [1, 'R']]) { const b = at('toe' + sd), q = at('fing' + sd); spec.push({ side: sd, hip: 'thigh' + sd, knee: 'shin' + sd, ankle: 'foot' + sd, ball: 'toe' + sd, beat: i * 0.5, idle: h.home[i][0], home: [b.x, Math.abs(b.z)] }, { side: sd, hip: 'arm' + sd, knee: 'fore' + sd, ankle: 'hand' + sd, ball: 'fing' + sd, back: true, beat: i * 0.5 + 0.22, idle: h.home[i][1], home: [q.x, Math.abs(q.z)] }); }
    a.feet = new Feet(a, spec, { lift: h.lift, roll: h.roll, time: 0.9, far: 0.3 * a.species.def.hip / 2.7, sink: 0.015 }); a.tail = new Tail(a, h.tail); a.was = 0; a.rate = 0;
}
export function herdMove(a, t, dt) {
    const B = a.bone, h = a.gaitOf, F = a.feet, s = a.seed, key = a.species.key, H = a.species.def.hip, walking = !!a.track, k = walking ? 1 : 0, r = a.root;
    if (walking) F.march(a.track, a.gone, h.stride * a.scale, h.duty);
    else {
        // standing about: now and then a foot is put down somewhere else
        for (const f of F.f) { const e = Math.floor(t / 23 + f.beat * 1.7), q = hash(e, s + f.beat * 9 + f.sd); f.dx = f.idle * (0.6 + 0.8 * q) + 0.10 * (q - 0.5); f.dz = 0.08 * (hash(e, s + 3 + f.beat) - 0.5); }
        if (!F.set) { F.plant(); for (const f of F.f) { F.spot(f, _s, f.dx, f.dz); f.x = _s[0]; f.z = _s[1]; f.to[0] = f.x; f.to[1] = f.z; F.ground(f, f.x, f.z); } a.mesh.position.y = F.level(); } if (dt > 0) F.follow(t, 0, 0);
    }
    if (dt > 0) a.tail.step(dt);
    const br = breathing(t, 5.2 + s, s), slow = Math.sin(t * 0.23 + s * 17), slow2 = Math.sin(t * 0.37 + s * 5.3), ph = walking ? (a.gone / (h.stride * a.scale)) * Math.PI * 2 : 0, reach = sstep(0.3, 0.8, a.reach || 0);
    let back = 0, fore = 0; for (const f of F.f) if (f.back) fore += f.y / 2; else back += f.y / 2; const span = Math.abs(F.f[1].home[0] - F.f[0].home[0]) * a.scale, pitch = cl(Math.atan2(fore - back, span), -0.4, 0.4) * 0.85, dip = key === 'hadro' ? 0.10 * reach : key === 'trike' ? 0.05 * reach : 0;
    r.position.set(a.rootRest.x, a.rootRest.y + (back - a.mesh.position.y) / a.scale - (k ? h.low : 0.012 * H) + k * 0.008 * H * Math.cos(ph * 2) + 0.003 * H * br, k * 0.016 * H * Math.sin(ph + 0.6) + (1 - k) * 0.008 * H * slow); r.position.x += Math.sin(pitch) * a.rootRest.y * 0.4;
    r.rotation.set(-k * 0.022 * Math.sin(ph + 0.6), k * 0.035 * Math.sin(ph + 1.2), pitch - dip + k * 0.010 * Math.sin(ph * 2 + 1));
    const sway = -k * 0.030 * Math.sin(ph + 1.2), chest = 1 + 0.022 * br; B.chest.rotation.set(0, sway, -dip * 0.6 + 0.004 * br); B.chest.scale.set(1, 1, chest);
    const T = h.tail; for (let i = 1; i <= T; i++) B['tail' + i].rotation.set(0, a.tail.yaw(i) + (0.020 + 0.010 * i) * Math.sin(t * 0.55 - i * 0.7 + s * 3) + 0.03 * slow + k * 0.030 * Math.sin(ph + 0.9 - i * 0.55), (key === 'sauropod' ? 0.02 : -0.012) + 0.012 * Math.sin(t * 0.41 - i * 0.6 + s) - (i === 1 ? r.rotation.z * 0.6 : 0));
    // ---- where it looks; how its neck goes down to the water or the ground, and how a long neck nods as it walks
    const quiet = 1 - 0.75 * reach, yaw = (0.42 * glance(t, 9.3, s + 1, 0.28) + 0.05 * slow2) * quiet * (1 - 0.6 * k), nod = (0.14 * glance(t + 2, 8.7, s + 2, 0.28) + 0.03 * slow) * quiet, step = k * 0.02 * Math.sin(ph * 2 + 2.2);
    if (key === 'hadro') { const sip = reach * 0.03 * Math.sin(t * 1.7); B.neck1.rotation.set(0, yaw * 0.35, -0.70 * reach + nod * 0.3 + step); B.neck2.rotation.set(0, yaw * 0.35, -0.62 * reach + nod * 0.3 + step); B.head.rotation.set(0.10 * glance(t + 5, 11, s + 4, 0.3) * quiet, yaw * 0.4, 0.42 * reach + 0.02 + nod * 0.5 - step * 2 + sip); }
    else if (key === 'trike') { B.neck.rotation.set(0, yaw * 0.4, -0.30 * reach + nod * 0.3 + step - pitch * 0.3); B.head.rotation.set(0.05 * slow2, yaw * 0.5, -0.24 * reach + nod * 0.5 - step * 1.6 - pitch * 0.3); }
    else { for (let i = 1; i <= 4; i++) B['neck' + i].rotation.set(0, yaw * 0.22 + 0.03 * Math.sin(t * 0.19 + i * 0.6 + s * 7) + k * 0.010 * Math.sin(ph - i * 0.5), -reach * 0.24 + nod * 0.12 + 0.012 * Math.sin(t * 0.27 + i + s * 3) + step * 0.35 - (i === 1 ? pitch * 0.7 : 0)); B.head.rotation.set(0, yaw * 0.4, reach * 0.55 + nod * 0.5 + 0.05 * slow2); }
    F.solve(h.lean);
}
