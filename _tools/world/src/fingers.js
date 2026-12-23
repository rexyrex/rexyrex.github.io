// The dark under the fingers of the hands that type. Half of the machine lies in the animal's own shadow, where a shadow map
// has nothing more to say: a finger that rests on the deck there and one that hangs over it look the same. So the sky that a
// finger keeps from the metal under it is worked out from the finger itself, every frame, on a sheet laid on the deck.
import * as THREE from 'three/webgpu';
import { Fn, uniform, positionLocal, vec2, vec3, float, clamp, dot, exp, length, max, mix } from 'three/tsl';
import { smoothstep } from './tsl.js';
import { Wd, Dp, BT } from './desk.js';

// each finger from its knuckle to the point of its claw, and the palm behind them, from the wrist, as the left hand is sculpted
const LINES = [[[0.10, -0.080, -0.042], [0.285, -0.225, -0.086]], [[0.10, -0.100, 0.045], [0.285, -0.260, 0.066]], [[-0.04, -0.02, 0], [0.12, -0.09, 0]]], THICK = [0.034, 0.034, 0.058];

export function createFingers(animal, desk) {
    const lines = []; for (const sd of ['L', 'R']) LINES.forEach(([a, b], i) => { const side = (p) => new THREE.Vector3(p[0], p[1], sd === 'L' ? p[2] : -p[2]); lines.push({ bone: animal.bone['hand' + sd], a: side(a), b: side(b), r: THICK[i], from: uniform(new THREE.Vector3(0, 9, 0)), to: uniform(new THREE.Vector3(0, 9, 0)) }); });
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
    m.colorNode = vec3(0);
    m.opacityNode = Fn(() => {
        const p = positionLocal.xz.toVar(), open = float(1).toVar();
        for (const l of lines) {
            const a = l.from.xz, w = l.to.xz.sub(a).toVar(), t = clamp(dot(p.sub(a), w).div(max(dot(w, w), 1e-4)), 0, 1).toVar(), d = max(length(p.sub(a.add(w.mul(t)))).sub(l.r * animal.scale), 0), up = max(mix(l.from.y, l.to.y, t).sub(l.r * animal.scale * 0.7), 0);
            // (a line where it touches; the higher it is, the wider and the fainter)
            open.mulAssign(float(1).sub(exp(d.mul(-1).div(up.mul(0.8).add(0.028))).mul(smoothstep(0.30, 0.0, up)).mul(0.62)));
        }
        return float(1).sub(open);
    })();
    const g = new THREE.PlaneGeometry(Wd * 0.99, Dp * 0.985); g.rotateX(-Math.PI / 2); g.translate(0, BT + 0.002, 0);
    const mesh = new THREE.Mesh(g, m); mesh.name = 'fingers'; mesh.renderOrder = 6; mesh.userData.footprint = false; mesh.castShadow = mesh.receiveShadow = false; desk.add(mesh);
    const v = new THREE.Vector3(), back = new THREE.Matrix4();
    return {
        update() {
            if (!desk.visible || !(mesh.visible = animal.mesh.visible)) return;
            back.copy(desk.matrixWorld).invert();
            for (const l of lines) for (const [p, u] of [[l.a, l.from], [l.b, l.to]]) { v.copy(p).applyMatrix4(l.bone.matrixWorld).applyMatrix4(back); u.value.set(v.x, v.y - BT, v.z); }
        },
    };
}
