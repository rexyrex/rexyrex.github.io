// What a heavy animal does to the ground it stands on. Under each foot lies a small sheet draped over the land that
// changes the light on it: dark where the toes press in, and round them the rim they push up, bright on the side of the
// sun and shaded on the other. It is drawn over whatever the ground is there (sand, gravel, earth between the grass) and
// has no colour of its own to match. Where the foot stands in water the sheet floats on it and carries rings instead.
//
// A print belongs to where the foot was set down: it stays while the foot is there and fades as it is lifted.
import * as THREE from 'three/webgpu';
import { attribute, texture, uniform, positionWorld, vec2, vec3, float, abs, clamp, dot, exp, length, max, min, mix, select, sin } from 'three/tsl';
import { smoothstep, time } from './tsl.js';

const SOLE = 0.24;              // how far under its joint the ball of the foot treads, in the animal's own metres
const U = 15, V = 13;           // the sheet's points, ahead and across
// the three toes, from the ball of the foot: which way, how long with the claw, how thick (as they are sculpted, see rex.hpp)
const TOES = [[0.900, -0.436, 0.78, 0.105], [1, 0, 0.94, 0.115], [0.870, 0.493, 0.77, 0.105]];

export function createPrints(animal, island, noiseTex, { air }) {
    const group = new THREE.Group(), list = [], land = uniform(new THREE.Color(0, 0, 0)), rim = uniform(1), wet = uniform(0);
    for (const f of animal.feet.f) {
        const g = new THREE.BufferGeometry(), pos = new THREE.BufferAttribute(new Float32Array(U * V * 3), 3), at = new THREE.BufferAttribute(new Float32Array(U * V * 2), 2), idx = [];
        for (let i = 0; i < U - 1; i++) for (let j = 0; j < V - 1; j++) { const a = i * V + j; idx.push(a, a + 1, a + V, a + 1, a + V + 1, a + V); }
        g.setAttribute('position', pos); g.setAttribute('at', at); g.setIndex(idx); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
        const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -40 });
        const sun = uniform(new THREE.Vector2(1, 0)), held = uniform(1), p = attribute('at', 'vec2');
        const rough = noiseTex ? texture(noiseTex, positionWorld.xz.mul(0.9)).r : float(0.5);
        const near = (q) => { let d = length(q).sub(0.2); for (const [x, z, l, r] of TOES) { const n = vec2(x, z); d = min(d, length(q.sub(n.mul(clamp(dot(q, n), 0.0, l)))).sub(r)); } return d; };
        // how high the ground stands at this distance from the foot: sunk under it, heaped beside it
        const high = (d) => { const e = d.sub(0.09).div(0.085); return exp(e.mul(e).negate()).mul(rough.mul(0.05).add(0.012)).sub(smoothstep(-0.05, 0.05, d).oneMinus().mul(0.05)); };
        const d = near(p), slope = high(near(p.add(sun.mul(0.03)))).sub(high(near(p.sub(sun.mul(0.03))))).div(0.06);
        const press = smoothstep(-0.03, 0.20, d).oneMinus().mul(smoothstep(-0.05, 0.01, d)).mul(0.7), light = clamp(slope.mul(-1.5), -0.7, 0.45).mul(rim).mul(smoothstep(-0.05, 0.01, d)).sub(press);        // (nothing under the foot itself: it is hidden there, and where the land as drawn lies a little lower the sheet would show across the toes)
        // the rings: a bright line where the water climbs the leg, then waves that run outward and die within a stride
        const r = length(p.add(vec2(0.16, 0))), w = sin(r.mul(15.0).sub(time.mul(3.2)).add(rough.mul(3.0))).mul(exp(r.mul(-1.5))).mul(smoothstep(0.1, 0.24, r)).mul(smoothstep(1.7, 1.0, r)).mul(sin(time.mul(0.7).add(f.sd)).mul(0.3).add(0.7));
        const say = mix(light, w.mul(0.55).add(exp(r.sub(0.21).div(0.05).pow(2).negate()).mul(0.07)), wet), edge = smoothstep(0.42, 0.26, d);
        m.colorNode = mix(vec3(0), mix(land.mul(1.7 / Math.PI), mix(air.sky, vec3(dot(air.sky, vec3(0.33))), 0.6).mul(1.1), wet), select(say.greaterThan(0), float(1), float(0)));
        m.opacityNode = abs(say).mul(mix(edge, float(1), wet)).mul(held);
        const mesh = new THREE.Mesh(g, m); mesh.renderOrder = 6; mesh.name = 'print'; group.add(mesh); list.push({ f, pos, at, sun, held, mesh, x: 1e9, z: 0, turn: 0 });
    }
    const tilt = [0, 1, 0];
    const lay = (q, toSun, s) => {
        const f = q.f, h = f.turn, fx = Math.sin(h), fz = -Math.cos(h), deep = f.y < -0.12, wide = deep ? 1.75 : 1; island.normalAt(f.x, f.z, tilt, 0.8); const cx = f.x - tilt[0] * SOLE * s, cz = f.z - tilt[2] * SOLE * s;        // (on a slope the sole tips about the joint above it and comes down a little uphill)
        q.x = f.x; q.z = f.z; q.turn = h; wet.value = deep ? 1 : 0; q.mesh.renderOrder = deep ? 11 : 6;        // (the water itself is drawn at 10)
        for (let i = 0, k = 0; i < U; i++) for (let j = 0; j < V; j++, k++) {
            const a = deep ? (i / (U - 1) * 2 - 1) * wide : lerp3(-0.5, 1.45, i / (U - 1)), o = (j / (V - 1) * 2 - 1) * (deep ? wide : 1.0), x = cx + (fx * a - fz * o) * s, z = cz + (fz * a + fx * o) * s;
            q.at.setXY(k, a, o * f.sd); q.pos.setXYZ(k, x, deep ? 0.025 : island.heightAt(x, z) + 0.012, z);
        }
        q.at.needsUpdate = q.pos.needsUpdate = true; if (toSun) q.sun.value.set(toSun[0] * fx + toSun[1] * fz, (-toSun[0] * fz + toSun[1] * fx) * f.sd).normalize();
    };
    return {
        group, land, rim,
        // toSun: the level direction to the sun, (x, z); `soft`: how much of a rim this ground can hold (sand all of it, turf little)
        update(toSun) {
            group.visible = animal.mesh.visible; if (!group.visible) return;
            for (const q of list) { const f = q.f; if (f.t0 < 0 && (f.x !== q.x || f.z !== q.z || f.turn !== q.turn)) lay(q, toSun, animal.scale); q.held.value = f.t0 < 0 ? 1 : Math.max(0, 1 - f.up * 2.5); }
        },
    };
}
const lerp3 = (a, b, t) => a + (b - a) * t;
