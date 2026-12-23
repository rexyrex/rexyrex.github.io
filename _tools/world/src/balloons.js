// Toy balloons adrift over the sea cliffs. Rubber blown thin lets light through: the sun falls on the far wall and
// fills the balloon, and what one sees of the near wall is mostly that light, coloured by the rubber it has crossed.
// Toward the rim it crosses more of it, and at the neck and the crown the rubber was never stretched, so there it is
// deep and dark. On top of that lies the gloss: the sky, and one small sharp sun. All of them are one draw, their
// strings another, and where each is at a moment is a function of the clock (on both sides: see `where`).
import * as THREE from 'three/webgpu';
import {
    Fn, attribute, vec2, vec3, float, mix, max, min, normalize, dot, cross, sin, cos, pow, length, saturate, positionGeometry, normalGeometry, normalLocal, cameraPosition, cameraProjectionMatrix, screenSize, positionWorld, varying,
} from 'three/tsl';
import { smoothstep, time } from './tsl.js';
import { mulberry32, lerp } from './noise.js';
import { SITES } from './island.js';
import { turned } from './shapes.js';

// what the rubber lets through, thin
const TINTS = [[0.80, 0.022, 0.035], [0.86, 0.05, 0.075], [0.60, 0.008, 0.04], [0.90, 0.17, 0.035], [0.93, 0.56, 0.045], [0.035, 0.23, 0.74]];

export function createBalloons({ island, places, quality, atmosphere }) {
    const group = new THREE.Group(); group.name = 'balloons';
    const rnd = mulberry32(99), ground = (x, z) => island.heightAt(x, z), n = Math.round(26 * Math.min(1, quality.fauna + 0.3)), fine = quality.post > 0;
    // crown, belly, neck; the knot; and the rolled lip that sticks out below it
    const key = [[0, 1.06], [0.2, 1.035], [0.45, 0.94], [0.7, 0.76], [0.89, 0.5], [0.985, 0.18], [0.985, -0.12], [0.9, -0.44], [0.735, -0.74], [0.52, -0.99], [0.31, -1.17], [0.165, -1.27], [0.092, -1.325], [0.07, -1.35]];
    const curve = new THREE.CatmullRomCurve3(key.map(([a, b]) => new THREE.Vector3(a, b, 0)), false, 'centripetal'), prof = curve.getPoints(fine ? 26 : 12).map((p) => [Math.max(0, p.x), p.y]);
    prof.push([0.1, -1.362], [0.112, -1.385], [0.085, -1.408], [0.055, -1.418], [0.075, -1.45], [0.125, -1.485], [0.158, -1.497], [0.17, -1.512], [0.158, -1.526], [0.14, -1.516], [0.05, -1.44]);
    const shape = turned(prof.reverse(), { steps: fine ? 30 : 16, crease: -1 });
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(shape.p), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(shape.n), 3)); g.setIndex(shape.idx);
    const A = new Float32Array(n * 4), B = new Float32Array(n * 4), T = new Float32Array(n * 3), list = [];
    const pl = places.find((q) => q.id === 'balloons'), fx0 = pl.look[0] - pl.cam[0], fz0 = pl.look[2] - pl.cam[2], fl = Math.hypot(fx0, fz0), fx = fx0 / fl, fz = fz0 / fl;
    for (let i = 0; i < n; i++) {
        // spread through what the camera at this stop sees: out over the water, near and far, high and low
        const t = lerp(30, 185, Math.pow((i + rnd()) / n, 0.9)), lat = (rnd() - 0.5) * 0.92 * t, r = lerp(1.05, 1.95, rnd());
        const x = pl.cam[0] + fx * t - fz * lat, z = pl.cam[2] + fz * t + fx * lat, y = Math.max(Math.max(0, ground(x, z)) + 9, pl.cam[1] + t * lerp(-0.36, 0.2, rnd())), seed = rnd();
        A.set([x, y, z, r], i * 4); B.set([seed, lerp(0.92, 1.12, rnd()), rnd() * 6.283, 1], i * 4);
        const c = TINTS[i % 2 === 0 ? Math.floor(rnd() * TINTS.length) : Math.floor(rnd() * 3)], k = lerp(0.85, 1.1, rnd()); T.set(c.map((v) => Math.min(0.97, v * k)), i * 3);
        list.push({ base: new THREE.Vector3(x, y, z), mesh: { position: new THREE.Vector3(x, y, z) }, r, seed, alive: true });
    }
    const aB = new THREE.InstancedBufferAttribute(B, 4); aB.setUsage(THREE.DynamicDrawUsage);
    const own = (geo) => { geo.setAttribute('bA', new THREE.InstancedBufferAttribute(A, 4)); geo.setAttribute('bB', aB); geo.setAttribute('bT', new THREE.InstancedBufferAttribute(T, 3)); geo.instanceCount = n; geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(pl.cam[0] + fx * 100, pl.cam[1], pl.cam[2] + fz * 100), 150); return geo; };
    const a = attribute('bA', 'vec4'), b = attribute('bB', 'vec4'), tint = varying(attribute('bT', 'vec3'));
    // where one is: it bobs and drifts, and leans the way it is going
    const drift = vec3(sin(time.mul(0.23).add(b.x.mul(9))).mul(1.6), sin(time.mul(0.5).add(b.x.mul(20))).mul(1.1), 0), here = a.xyz.add(drift);
    const tilt = vec2(cos(time.mul(0.23).add(b.x.mul(9))).mul(0.13), sin(time.mul(0.37).add(b.x.mul(33))).mul(0.1));
    const lean = (v) => normalize(vec3(v.x.add(v.y.mul(tilt.x)), v.y.sub(v.x.mul(tilt.x)).sub(v.z.mul(tilt.y)), v.z.add(v.y.mul(tilt.y)))).mul(length(v));
    const spin = (v) => vec3(v.x.mul(cos(b.z)).sub(v.z.mul(sin(b.z))), v.y, v.x.mul(sin(b.z)).add(v.z.mul(cos(b.z))));

    const m = new THREE.MeshStandardNodeMaterial();
    // (none is quite round: a little out of true, longer or squatter)
    m.positionNode = Fn(() => {
        normalLocal.assign(normalize(lean(spin(normalize(normalGeometry.div(vec3(1, b.y, 1)))))));
        const p = positionGeometry.mul(vec3(sin(b.x.mul(50)).mul(0.03).add(1), b.y, 1));
        return here.add(lean(spin(p)).mul(a.w).mul(b.w));
    })();
    const y = positionGeometry.y, nW = normalize(varying(normalLocal, 'vBalloonN')), v = normalize(cameraPosition.sub(positionWorld)), nv = saturate(dot(nW, v)), S = atmosphere.uSunDir;
    // how much rubber the light crosses: once at the near wall, slantwise near the rim; thick at the neck and the crown
    const thick = float(1).add(smoothstep(-0.62, -1.3, y).mul(3.6)).add(smoothstep(0.92, 1.06, y).mul(0.9)), way = thick.div(nv.mul(0.88).add(0.12)).min(9);
    const through = pow(max(tint, 0.004), vec3(way.mul(0.72).add(0.2)));
    // the far wall as it is seen through the near one, and the glow of everything that bounces about inside
    const far = nW.sub(v.mul(nv.mul(2))).negate(), farLit = pow(saturate(dot(far, S).mul(-0.55).add(0.45)), 1.7);
    const sun = atmosphere.uSunColor, sky = atmosphere.skyLookup(vec3(0, 1, 0));
    const fill = sun.mul(farLit.mul(0.23).add(0.014)).add(sky.mul(0.42)), wrap = saturate(dot(nW, S).mul(0.8).add(0.2));
    const inside = smoothstep(-1.2, -0.9, y).mul(0.85).add(0.15);
    m.colorNode = tint.mul(0.3).add(0.012);
    m.emissiveNode = through.mul(fill).mul(inside).add(tint.mul(sun).mul(wrap.mul(wrap)).mul(0.03));
    m.roughnessNode = mix(float(0.13), float(0.42), smoothstep(-0.9, -1.35, y));
    const mesh = new THREE.Mesh(own(g), m); mesh.castShadow = true; mesh.receiveShadow = false; mesh.name = 'balloons'; group.add(mesh);

    // ---- the strings: cotton, tied under the knot, hanging and trailing a little behind. Never thinner on the screen
    // than a pixel: past that a string is drawn fainter instead
    {
        const SEG = fine ? 16 : 7, p = [], ix = []; for (let i = 0; i <= SEG; i++) p.push(-1, i / SEG, 0, 1, i / SEG, 0); for (let i = 0; i < SEG; i++) { const q = i * 2; ix.push(q, q + 1, q + 2, q + 2, q + 1, q + 3); }
        const sg = new THREE.InstancedBufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3)); sg.setIndex(ix); own(sg);
        const L = b.x.mul(37).fract().mul(4.5).add(4.5), foot = here.add(lean(vec3(0, b.y.mul(-1.4), 0)).mul(a.w));
        const at = (t) => { const w = t.mul(t); return foot.add(vec3(tilt.x.negate().mul(L).mul(1.5).mul(w).add(sin(t.mul(5.0).sub(time.mul(1.1)).add(b.x.mul(60))).mul(0.12).mul(t)), L.mul(t).negate(), tilt.y.negate().mul(L).mul(1.2).mul(w).add(cos(t.mul(4.1).sub(time.mul(0.9)).add(b.x.mul(80))).mul(0.12).mul(t)).add(sin(b.x.mul(200)).mul(0.5).mul(w)))); };
        const t = positionGeometry.y, c = at(t), dir = normalize(at(t.add(0.02)).sub(at(t.sub(0.02)))), eye = cameraPosition.sub(c), px = length(eye).mul(2).div(cameraProjectionMatrix.element(1).y.mul(screenSize.y)), half = float(0.011), wide = max(half, px.mul(0.62));
        const s = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
        s.positionNode = c.add(normalize(cross(dir, eye)).mul(positionGeometry.x.mul(wide)).mul(b.w));
        s.colorNode = vec3(0.62, 0.58, 0.5).mul(sun.mul(0.17).add(sky.mul(0.7)));
        s.opacityNode = varying(min(float(1), half.div(wide).mul(1.35))).mul(b.w).mul(0.9);
        const strings = new THREE.Mesh(sg, s); strings.name = 'strings'; group.add(strings);
    }
    const where = (q, t) => q.mesh.position.set(q.base.x + Math.sin(t * 0.23 + q.seed * 9) * 1.6, q.base.y + Math.sin(t * 0.5 + q.seed * 20) * 1.1, q.base.z);
    return {
        group, list, update(t) { for (const q of list) where(q, t); },
        burst(q) { q.alive = false; B[list.indexOf(q) * 4 + 3] = 0; aB.needsUpdate = true; },
    };
}
