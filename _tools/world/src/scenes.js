// The set pieces: at each stop, something that is plainly about what the page
// says there. Standing stones that carry the app icons (the rex knocks them
// over), a laptop on a stump that the rex types at, a red roadster that flies
// the migration trail, a speaker stack in the lagoon that rings the water, and
// pterosaurs wheeling on the heat over the crater.
import * as THREE from 'three/webgpu';
import {
    dot, reflect, exp, fract, fwidth, log2, dFdx, dFdy, normalWorld, positionWorld,
    attribute, uniform, uniformArray, texture, vec2, vec3, float, mix, max, min, abs, sign, step, normalize, pow, sin, atan, length, floor, sqrt, cross,
    positionLocal, positionGeometry, normalGeometry, cameraPosition, uv, saturate, select, varying, modelWorldMatrix, cameraProjectionMatrix, cameraViewMatrix, vec4, Fn,
} from 'three/tsl';
import { smoothstep, time } from './tsl.js';
import { thins } from './far.js';
import * as TSL from 'three/tsl';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mulberry32, lerp, clamp as cl, catmull, smoothstep as ss } from './noise.js';
import { createFlock, wingStroke } from './pterosaur.js';
import { SCREEN, paintStencil } from './screens.js';
import { createStump, createLaptop, createMug, BT } from './desk.js';
import { reliefNormal } from './fx.js';
import { surfaces } from './kit.js';
import { AT, OUTLINE } from './around.js';
import { createSkerry } from './skerry.js';
import { createBanks, boxEdge } from './soil.js';
import { createMegaliths, BURY } from './megaliths.js';
import { facesOf } from './shove.js';

const col = (h) => { const c = new THREE.Color(h); return vec3(c.r, c.g, c.b); };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
// a closed Catmull-Rom loop through `pts`; u in [0, pts.length)
const loopAt = (pts, u, out) => {
    const n = pts.length, i = Math.floor(u), f = u - i;
    const p0 = pts[(i + n - 1) % n], p1 = pts[i % n], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    for (let k = 0; k < p1.length; k++) { const a = p0[k], b = p1[k], c = p2[k], d = p3[k]; out[k] = 0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (3 * b - a - 3 * c + d) * f * f * f); }
    return out;
};

export function createScenes({ island, places, quality, atmosphere, terrain, noiseTex, rockTex, kit = null, water, apps = [], skyLights = null, lava = null, footprints = null }) {
    const group = new THREE.Group(); group.name = 'scenes';
    const rnd = mulberry32(90210), surf = surfaces(kit, rockTex);
    const clear = [];            // [x, z, r] kept free of plants
    const stands = [];           // [x, z, r] what stands on the ground, for a mesh whose own box says too much
    const sets = [];             // { x, z, range, show(near), run(t, dt, camera) }
    const systems = [];
    const uT = uniform(0), uCamRight = uniform(new THREE.Vector3(1, 0, 0)), uCamUp = uniform(new THREE.Vector3(0, 1, 0));
    let now = 0, fauna = null, kettle = null;
    const ground = (x, z) => island.heightAt(x, z);
    const add = (mesh, parent = group, cast = true) => { mesh.castShadow = cast; mesh.receiveShadow = true; parent.add(mesh); return mesh; };
    const P = (id) => places.find((p) => p.id === id);
    const daylight = atmosphere.uSunColor.mul(0.15).add(atmosphere.skyLookup(vec3(0, 1, 0)).mul(1.25));
    const plain = (hex, rough = 0.7, extra = {}) => new THREE.MeshStandardNodeMaterial({ color: new THREE.Color(hex), roughness: rough, ...extra });

    // ---- sprites that are thrown: each has a start, a velocity and a birth time, and the
    // shader does the rest (so nothing is walked on the CPU after the throw)
    const sprites = ({ count, life, accel = [0, 0, 0], size0, size1, stretch = 0, tint = '#ffffff', gain = 1, additive = false, opacity = 1, lit = true, order = 22, carried = false }) => {
        const geo = new THREE.InstancedBufferGeometry();
        const q = new THREE.PlaneGeometry(1, 1);
        geo.index = q.index; geo.setAttribute('position', q.attributes.position); geo.setAttribute('uv', q.attributes.uv);
        const A = new Float32Array(count * 4), V = new Float32Array(count * 4);
        for (let i = 0; i < count; i++) { A[i * 4 + 3] = -1e6; V[i * 4 + 3] = 1; }
        const aA = new THREE.InstancedBufferAttribute(A, 4), aV = new THREE.InstancedBufferAttribute(V, 4);
       
        geo.setAttribute('pA', aA); geo.setAttribute('pV', aV); geo.instanceCount = count;
        // `carried`: thrown from something that is itself moving; pE is that thing's velocity
        const E = carried ? new Float32Array(count * 3) : null, aE = carried ? new THREE.InstancedBufferAttribute(E, 3) : null;
        if (carried) { geo.setAttribute('pE', aE); }
        geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
        const pA = attribute('pA', 'vec4'), pV = attribute('pV', 'vec4');
        const el = uT.sub(pA.w), age = el.div(pV.w.mul(life));
        const on = step(0.0, age).mul(step(age, 1.0));
        const g = vec3(accel[0], accel[1], accel[2]);
        const centre = pA.xyz.add(pV.xyz.mul(el)).add(g.mul(el.mul(el).mul(0.5)));
        const size = mix(float(size0), float(size1), saturate(age)).mul(on);
        const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
        const d = uv().sub(0.5).mul(2.0);
        let shape;
        if (stretch) {
            const along = normalize(pV.xyz.add(g.mul(el)).sub(carried ? attribute('pE', 'vec3') : vec3(0, 0, 0)).add(vec3(0, 1e-4, 0)));
            const side = normalize(cross(along, cameraPosition.sub(centre)));
            m.positionNode = centre.add(side.mul(positionLocal.x.mul(size))).add(along.mul(positionLocal.y.mul(size).mul(stretch)));
            // a jet that crosses right in front of the lens would be a row of bars: it thins away there
            // (a drop drawn out by its own speed: round at both ends)
            shape = smoothstep(1.0, 0.25, length(d)).mul(smoothstep(7.0, 17.0, length(cameraPosition.sub(centre))));
        } else {
            m.positionNode = centre.add(uCamRight.mul(positionLocal.x.mul(size))).add(uCamUp.mul(positionLocal.y.mul(size)));
            // (a puff of dust is not a disc: it is ragged, each in its own way, and thins from the edge in)
            const rag = lit ? texture(noiseTex, uv().mul(0.42).add(pA.xz.mul(0.37)).add(vec2(0, age.mul(0.05)))).r.sub(0.5) : float(0);
            shape = smoothstep(1.0, 0.0, length(d).add(rag.mul(1.5))).mul(smoothstep(1.0, 0.72, length(d)));
        }
        const a = shape.mul(smoothstep(0.0, 0.08, age)).mul(smoothstep(1.0, 0.5, age)).mul(on);
        const c = lit ? col(tint).mul(daylight).mul(gain) : col(tint).mul(gain);
        if (additive) { m.blending = THREE.AdditiveBlending; m.colorNode = c.mul(a).mul(opacity); m.opacityNode = float(1); } else { m.colorNode = c; m.opacityNode = a.mul(opacity); }
        m.fog = !additive;                                       // (haze is light too: added over a whole quad it would show the quad)
        const mesh = new THREE.Mesh(geo, m); mesh.frustumCulled = false; mesh.renderOrder = order; group.add(mesh);
        let cur = 0, dirty = false;
        const sys = {
            mesh,
            spawn(x, y, z, vx, vy, vz, lifeScale = 1, ex = 0, ey = 0, ez = 0, ago = 0) { const i = cur * 4; A[i] = x; A[i + 1] = y; A[i + 2] = z; A[i + 3] = now - ago; V[i] = vx; V[i + 1] = vy; V[i + 2] = vz; V[i + 3] = lifeScale; if (E) { E[cur * 3] = ex; E[cur * 3 + 1] = ey; E[cur * 3 + 2] = ez; } cur = (cur + 1) % count; dirty = true; },
            flush() { if (dirty) { aA.needsUpdate = true; aV.needsUpdate = true; if (aE) aE.needsUpdate = true; dirty = false; } },
        };
        systems.push(sys);
        return sys;
    };

    // ---- the app icons, loaded once and shared by the stones and the laptop's dock
    const icons = apps.map(() => null), onIcon = [];
    const ready = new Promise((resolve) => {
        let pending = 0;
        const done = () => { if (--pending <= 0) resolve(); };
        apps.forEach((a, i) => {
            if (!a.icon || typeof Image === 'undefined') return;
            pending++;
            const img = new Image(); img.decoding = 'async';
            img.onload = () => { icons[i] = img; for (const f of onIcon) f(i, img); done(); };
            img.onerror = done; img.src = a.icon;
        });
        if (!pending) resolve();
        setTimeout(resolve, 6000);
    });

    // ==== standing stones: one per app, its icon set into both faces =================
    const stones = [];
    const henge = { phase: 'idle', until: 0, target: -1, wanted: -1, next: 0, hit: false, t0: 0 };
    {
        const pl = P('apps'), s = pl.site, n = Math.max(apps.length, 1);
        const COLS = 4, ROWS = Math.ceil(n / COLS), CELL = 256, PAD = 10;
        const cv = document.createElement('canvas'); cv.width = COLS * CELL; cv.height = ROWS * CELL;
        const cx = cv.getContext('2d');
        const drawCell = (i, img) => {
            const x = (i % COLS) * CELL, y = Math.floor(i / COLS) * CELL, a = apps[i] || { id: '?', tint: '#cfc6ad' };
            cx.fillStyle = a.tint || '#cfc6ad'; cx.fillRect(x, y, CELL, CELL);
            if (img) cx.drawImage(img, x + PAD, y + PAD, CELL - 2 * PAD, CELL - 2 * PAD);
            else { cx.fillStyle = '#00000050'; cx.font = '800 150px system-ui, sans-serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillText(String(a.id || '?')[0].toUpperCase(), x + CELL / 2, y + CELL / 2 + 8); }
        };
        for (let i = 0; i < n; i++) drawCell(i, icons[i]);
        const iconTex = new THREE.CanvasTexture(cv); iconTex.flipY = false; iconTex.colorSpace = THREE.SRGBColorSpace; iconTex.generateMipmaps = true; iconTex.minFilter = THREE.LinearMipmapLinearFilter; iconTex.anisotropy = 8;
        onIcon.push((i, img) => { if (i < n) { drawCell(i, img); iconTex.needsUpdate = true; } });

        const cut = createMegaliths({ count: n, surf, noiseTex, iconTex, cols: COLS, rows: ROWS, quality, atmosphere, site: { x: s.x, y: ground(s.x, s.z), z: s.z } });
        group.add(cut.mesh);
        // (where the rex puts its muzzle to a stone it keeps the sky off it: a soft pool of shade that comes and goes with the head)
        const uTouch = uniform(new THREE.Vector4(0, -99, 0, 0));
        cut.mesh.material.colorNode = cut.mesh.material.colorNode.mul(smoothstep(0.62, 0.05, length(positionWorld.sub(uTouch.xyz))).mul(uTouch.w).oneMinus());
        const banks = createBanks({ terrain, surf, noiseTex, tone: 0.3, moss: 0.2, wood: true }), drift = mulberry32(77);
        // a horseshoe that opens toward the lens, so the icons on the far stones face it
        const R = 6.05, gap = 0.72, toCam = Math.atan2(pl.cam[2] - s.z, pl.cam[0] - s.x);
        const mM = new THREE.Matrix4(), mA = new THREE.Matrix4();
        // (it comes down hard and lies as the ground lies, a hand deep in it: see `lie` and SINK)
        const SINK = 0.15;
        const poseOf = (st, alpha) => mM.makeTranslation(st.x, st.y - SINK * ss(0.75, 1, alpha / st.lie), st.z).multiply(mA.makeRotationY(st.phi)).multiply(mA.makeTranslation(0, BURY, st.hz)).multiply(mA.makeRotationX(alpha)).multiply(mA.makeTranslation(0, -BURY, -st.hz))
            .multiply(mA.makeRotationY(st.twist)).multiply(mA.makeRotationZ(st.lean));
        const setStone = (i) => { const st = stones[i]; cut.setPose(i, poseOf(st, st.alpha)); if (footprints && st.mover >= 0) footprints.setFall(st.mover, st.alpha / st.lie); };
        for (let i = 0; i < n; i++) {
            const at = toCam + gap + ((i + 0.5) / n) * (Math.PI * 2 - 2 * gap), x = s.x + Math.cos(at) * R, z = s.z + Math.sin(at) * R;
            // (the ones at the horn's ends would stand with their narrow side to the lens: they are turned until their icon can be read)
            const see = Math.atan2(pl.cam[2] - z, pl.cam[0] - x) - at, side = Math.atan2(Math.sin(see), Math.cos(see)), off = Math.abs(side) > Math.PI / 2 ? side - Math.sign(side) * Math.PI : side;
            const th = at + Math.sign(off) * cl(Math.abs(off) - 0.72, 0, 0.62), ox = Math.cos(th), oz = Math.sin(th);
            stones.push({ i, id: (apps[i] && apps[i].id) || '', x, z, y: Math.min(ground(x, z), ground(x + ox, z + oz), ground(x - ox, z - oz)) - BURY, ox, oz, phi: Math.PI / 2 - th, hz: cut.stones[i].depth * 0.5, lie: cl(1.6 + Math.atan((ground(x + ox * 0.6, z + oz * 0.6) - ground(x + ox * 3.9, z + oz * 3.9)) / 3.3), 1.35, 1.85), alpha: 0, w: 0, state: 0, t: 0, rest: 0,
                lean: (rnd() - 0.5) * 0.13, twist: (rnd() - 0.5) * 0.24 + (rnd() < 0.5 ? Math.PI : 0), glow: 0, glowTo: 0 });
            banks.ring(x, z, boxEdge(cut.stones[i].w * 1.05, cut.stones[i].depth, stones[i].phi + stones[i].twist), { wide: lerp(0.1, 0.24, drift()) * (quality.post > 0 ? 1 : 0.4), high: lerp(0.045, 0.08, drift()) * (quality.post > 0 ? 1 : 0.3), n: 60, rnd: drift, grass: quality.post > 1 ? 288 : quality.post > 0 ? 126 : 0, crumbs: quality.post > 1 ? 90 : quality.post > 0 ? 40 : 0 });
            setStone(i);
            clear.push([x, z, 1.5], [x + ox * 2.2, z + oz * 2.2, 2.0]);
            // (its shade goes over with it, and the ground is kept bare where it stands and where it comes down)
            { const st = stones[i]; st.mover = footprints ? footprints.mover(cut.stones[i].geometry, poseOf(st, 0).clone(), poseOf(st, st.lie).clone()) : -1; }
        }
        group.add(banks.mesh());
        clear.push([s.x, s.z, R + 0.6]);
        const dust = sprites({ count: 96, life: 1.7, accel: [0, 0.5, 0], size0: 0.6, size1: 2.8, tint: '#b6a487', opacity: 0.34 });
        const standing = (i) => i >= 0 && i < n && stones[i].state === 0;
        const push = (i) => { const st = stones[i]; if (st.state !== 0) return; st.state = 1; st.w = 0.55; };
        const thud = (st) => { for (let k = 0; k < 12; k++) { const d = lerp(1.2, 3.0, rnd()), l = (rnd() - 0.5) * 1.6; dust.spawn(st.x + st.ox * d - st.oz * l, st.y + BURY + 0.2, st.z + st.oz * d + st.ox * l, st.ox * lerp(0.4, 1.6, rnd()) - st.oz * l * 0.5, lerp(0.3, 1.0, rnd()), st.oz * lerp(0.4, 1.6, rnd()) + st.ox * l * 0.5, lerp(0.7, 1.2, rnd())); } };
        const order = stones.map((q) => q.i); for (let i = order.length - 1; i > 0; i--) { const j = (rnd() * (i + 1)) | 0; const t = order[i]; order[i] = order[j]; order[j] = t; }
        // (it keeps to the ones it is seen from the side at. A stone that stands nearer the lens than the animal does would hide the
        // head that pushes it, and for one straight behind it its own back would: those it leaves alone unless they are asked for.
        // Four are enough to go round, the first is up again by the time the last has gone over. A wide
        // page has its panel on the right, so there it begins on the left; an upright one has room for its head on the right. And on an
        // upright page the ring is as wide as the picture, and so is an animal seen from the side: it would stand before all the icons. There
        // it goes for the stones to the left and right of the farthest one, is seen half from behind, and hides no more than two)
        { const left = typeof innerWidth === 'number' && innerWidth < innerHeight ? -1 : 1, key = (i) => { const q = stones[i], a = Math.atan2(q.z - s.z, q.x - s.x) - toCam; return (Math.abs(Math.cos(a) + 0.35) * 4 | 0) * 2 + (Math.sin(a) * left > 0 ? 0 : 1); }, seen = (i) => Math.cos(Math.atan2(stones[i].z - s.z, stones[i].x - s.x) - toCam), open = order.filter((i) => seen(i) < 0.12), side = open.filter((i) => seen(i) > -0.72), deep = open.filter((i) => seen(i) > -0.93 && seen(i) < -0.62); if (open.length) order.splice(0, n, ...(left < 0 && deep.length > 1 ? deep : side.length > 3 ? side : open)); order.sort((a, b) => key(a) - key(b)); }
        const COIL = 0.52, faces = facesOf(cut.mesh.geometry, n);           // (COIL: how far from the stone the muzzle stops, before it goes for it)
        const run = (t, dt) => {
            cut.tick();
            for (const st of stones) {
                let moved = false;
                if (st.state === 1) {              // going over: a pendulum the wrong way up
                    st.w += 7.5 * Math.sin(st.alpha + 0.12) * dt; st.alpha += st.w * dt; moved = true;
                    if (st.alpha >= st.lie) { st.alpha = st.lie; if (st.w > 1.1) { st.w *= -0.2; thud(st); } else { st.w = 0; st.state = 2; st.t = t; st.rest = 5.5 + rnd() * 3; } }
                } else if (st.state === 2) { if (t - st.t > st.rest) { st.state = 3; st.t = t; } }
                else if (st.state === 3) { const u = (t - st.t) / 1.9; st.alpha = st.lie * (1 - ss(0, 1, u)); moved = true; if (u >= 1) { st.alpha = 0; st.state = 0; } }
                if (moved) setStone(st.i);
                if (Math.abs(st.glowTo - st.glow) > 0.002) { st.glow += (st.glowTo - st.glow) * Math.min(1, dt * 6); cut.setGlow(st.i, st.glow); }
            }
            // the rex: picks a stone, turns to it, puts its head down and shoves
            const rex = fauna && fauna.rex, h = henge;
            if (!rex || fauna.rexPlace !== pl.index || !rex.act) { h.phase = 'idle'; h.until = 0; h.hit = false; uTouch.value.w = 0; return; }
            const act = rex.act, plain = !rex.touch;       // (plain: the simple animal of the lowest tier, that knows one lunge of one length and no stone)
            if (h.phase === 'idle') {
                act.step += (0 - act.step) * Math.min(1, dt * 8); act.lunge = Math.max(0, act.lunge - dt * 1.5); if (act.lunge === 0) act.face = null;
                if (!h.until) h.until = t + 1.1;
                const eager = standing(h.wanted);
                if (t >= h.until || eager) {
                    let pick = eager ? h.wanted : -1;
                    for (let k = 0; k < order.length && pick < 0; k++) { const c = order[(h.next + k) % order.length]; if (standing(c)) { pick = c; h.next = (h.next + k + 1) % order.length; } }
                    if (pick >= 0) { h.target = pick; h.phase = 'turn'; } else h.until = t + 0.5;
                }
            } else if (h.phase === 'turn') {
                const st = stones[h.target];
                const d = wrap(Math.atan2(st.x - rex.x, -(st.z - rex.z)) - rex.heading);
                rex.turnTo(rex.heading + Math.sign(d) * Math.min(Math.abs(d), 1.75 * dt));
                act.step += ((Math.abs(d) > 0.05 ? 1 : 0) - act.step) * Math.min(1, dt * 8);
                if (Math.abs(d) < 0.02) { h.phase = 'lower'; h.t0 = t; h.hit = false; act.face = faces[h.target]; act.face.aim(poseOf(st, st.alpha), rex.x, rex.z, rex.heading); act.near = COIL; act.follow = null; }
            } else if (h.phase === 'lower') {      // the head comes down in front of the stone, and the weight goes back on the hips
                const u = (t - h.t0) / 0.85; act.step *= Math.pow(0.002, dt); act.lunge = plain ? 0 : ss(0, 1, u);
                if (u >= (plain ? 0.2 : 1.1)) { h.phase = 'lunge'; h.t0 = t; }
            } else if (h.phase === 'lunge') {      // and forward, faster and faster, until the muzzle is on the rock: in that moment it begins to tip
                const u = Math.min(1, (t - h.t0) / 0.46); act.step *= Math.pow(0.002, dt); act.lunge = plain && !h.hit ? u * u : 1;
                if (!h.hit) { act.near = COIL * (1 - u * u); if (u >= 1) { h.hit = true; act.near = 0; push(h.target); h.t0 = t; } }
                else { const v = t - h.t0; act.follow = 0.46 * (1 - Math.exp(-v / 0.24)); if (v >= 0.62) { h.phase = 'back'; h.t0 = t; } }
            } else {
                const u = (t - h.t0) / 1.15; act.lunge = 1 - ss(0.12, 1, u); act.follow = 0.43 - 0.75 * ss(0, 0.7, u);
                if (u >= 1) { act.lunge = 0; act.face = null; h.phase = 'idle'; h.until = t + 0.8 + rnd() * 1.5; }
            }
            // (the stone as it lies now, for the muzzle to be held off; and the shade of the one on the other)
            if (act.face) act.face.pose(poseOf(stones[h.target], stones[h.target].alpha));
            if (!plain) uTouch.value.set(rex.touch.x, rex.touch.y, rex.touch.z, act.face ? 0.62 * act.lunge * ss(0.5, 0.03, rex.gap) : 0);
        };
        sets.push({ x: s.x, z: s.z, range: 420, run });
        henge.hover = (id) => { h2(id); };
        const h2 = (id) => { let w = -1; for (const st of stones) { const on = id != null && st.id === id; st.glowTo = on ? 1 : 0; if (on) w = st.i; } henge.wanted = w; };
    }

    // ==== the laptop on the stump: the rex types at it ================================
    let laptopReady = () => {};
    {
        const pl = P('mac');
        const F = [Math.sin(pl.rex.heading), -Math.cos(pl.rex.heading)];
        const desk = new THREE.Group(), laptop = new THREE.Group();
        group.add(desk); group.add(laptop);
        // where it will stand, near enough: the exact spot comes from the rex's own hands (see attach)
        const guess = [pl.rex.x + F[0] * 4.7, pl.rex.z + F[1] * 4.7];
        clear.push([guess[0], guess[1], 4.4], [pl.rex.x + F[0] * 2, pl.rex.z + F[1] * 2, 3.2]);

        // (chest, neck and head of the animal, as far as the screen can mirror them: see `follow`)
        const beast = uniformArray(Array.from({ length: 6 }, () => new THREE.Vector4(0, -999, 0, 0.1)), 'vec4'), bv = new THREE.Vector3();
        const machine = createLaptop({ surf, noiseTex, quality, atmosphere, beast, apps, icons, onIcon }), uScreen = machine.uScreen; laptop.add(machine.mesh);
        // (the plain animal, the one without downloads, does not say where every bone ends: there the bar is a ball)
        const follow = () => {
            const rex = fauna.rex, here = fauna.rexPlace === pl.index, S = rex.mesh.scale.x || 1;
            ['chest', 'neck', 'head'].forEach((name, i) => {
                const b = here && rex.species.bones.find((q) => q.name === name), M = b && rex.bone[name].matrixWorld;
                for (const end of [0, 1]) { const v = beast.array[i * 2 + end]; if (!M) { v.set(0, -999, 0, 0.1); continue; } if (end && b.tip) bv.set(b.tip[0] - b.x, b.tip[1] - b.y, b.tip[2] - b.z); else bv.set(0, 0, 0); bv.applyMatrix4(M); v.set(bv.x, bv.y, bv.z, [0.8, 0.62, 0.55, 0.45, 0.46, 0.24][i * 2 + end] * S); }
            });
        };
        // (no lamp for the screen's glow: a light that comes and goes with its prop changes the lighting
        // every shader in view was compiled for, and each of them is then compiled again on the spot)
        const mug = createMug({ noiseTex, quality }); desk.add(mug);

        // Seat everything where the rex's hands actually are when it rears up to type.
        laptopReady = () => {
            const rex = fauna.rex, prev = fauna.rexPlace, tips = [];
            fauna.setRex(pl.index);
            for (const tt of [0, Math.PI / 22]) {
                rex.animate(tt, 0); if (!rex.grounded) { rex.settle(); rex.animate(tt, 0); }
                rex.mesh.updateMatrixWorld(true);
                for (const sd of ['L', 'R']) { const b = rex.species.bones.find((q) => q.name === 'hand' + sd); tips.push(new THREE.Vector3(b.tip[0] - b.x, b.tip[1] - b.y, b.tip[2] - b.z).applyMatrix4(rex.bone['hand' + sd].matrixWorld)); }
            }
            fauna.setRex(prev);
            let hx = 0, hz = 0, hy = 1e9; for (const v of tips) { hx += v.x / tips.length; hz += v.z / tips.length; hy = Math.min(hy, v.y); }
            const top = hy - 0.05 - BT;                                    // the keys sit just under the fingertips
            // hands over the near rows of keys: the machine's middle lies a little beyond them
            const lx = hx + F[0] * 0.2, lz = hz + F[1] * 0.2;
            laptop.position.set(lx, top, lz); laptop.rotation.y = Math.atan2(-F[0], -F[1]) - 0.4;      // turned a little toward the lens
            const sx = lx + F[0] * 1.35, sz2 = lz + F[1] * 1.35;
            // (the mug with its handle to the side, as the stop's camera sees it)
            const mx = sx + F[0] * 0.9 + F[1] * 1.3, mz = sz2 + F[1] * 0.9 - F[0] * 1.3, vx = mx - pl.cam[0], vz = mz - pl.cam[2];
            mug.position.set(mx, top, mz); mug.rotation.y = Math.atan2(-vx, -vz) - 0.3;
            const stump = createStump({ x: sx, z: sz2, top, machine: { x: lx, z: lz, yaw: laptop.rotation.y }, mug: { x: mx, z: mz, ring: [F[0] * -0.52 + F[1] * 0.12, F[1] * -0.52 - F[0] * 0.12] }, island, terrain, surf, noiseTex, quality, atmosphere });
            desk.add(stump); stands.push(...stump.stands);
            fauna.seat(laptop); desk.updateMatrixWorld(true); laptop.updateMatrixWorld(true);
        };
        sets.push({
            x: pl.rex.x, z: pl.rex.z, range: 520,
            show(near) { desk.visible = near; laptop.visible = near; },
            run(t) {
                // a new app every few seconds, cross-faded
                follow();
                const HOLD = 4.2, FADE = 0.6, k = Math.floor(t / HOLD);
                uScreen.value.set(k % SCREEN.count, (k + 1) % SCREEN.count, 0);
                if (t - k * HOLD > HOLD - FADE) uScreen.value.z = ss(0, 1, (t - k * HOLD - (HOLD - FADE)) / FADE);
            },
        });
    }

    // ==== the roadster: flies the trail, low past the lens ============================
    // (`mid` and `half`: the box round it, in its own space)
    const car = { pos: new THREE.Vector3(), near: false, mid: new THREE.Vector3(0, 0.62, 0), half: new THREE.Vector3(2.12, 0.66, 1.06), hot: { at: new THREE.Vector3(), along: new THREE.Vector3(1, 0, 0), wide: 0.85 } };
    {
        const pl = P('tesla'), SCALE = 1.5;
        const g = new THREE.Group(); g.scale.setScalar(SCALE); group.add(g); car.group = g;
        const Q = quality.post;                              // 3 ultra, 2 high, 1 medium, 0 low: how finely everything here is cut
        const lin = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
        const at = (px, py, pz, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx, order = 'XYZ') => new THREE.Matrix4().compose(new THREE.Vector3(px, py, pz), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, order)), new THREE.Vector3(sx, sy, sz));
        const set3 = (o, x, y, z) => { o[0] = x; o[1] = y; o[2] = z; return o; };
        // ---- a mesh being put together out of many parts: at every corner a position, a normal, a tint and
        // [roughness, metalness, glow], so that everything of one kind is drawn in one go
        const bag = () => {
            const p = [], n = [], c = [], m = [], ix = [], fl = [], v3 = new THREE.Vector3(), a3 = [0, 0, 0], b3 = [0, 0, 0], d3 = [0, 0, 0];
            const o = {
                p, ix, fl,
                count: () => p.length / 3,
                vert(x, y, z, nx, ny, nz, tint, pbr) { p.push(x, y, z); n.push(nx, ny, nz); c.push(tint[0], tint[1], tint[2]); m.push(pbr[0], pbr[1], pbr[2] || 0); return p.length / 3 - 1; },
                quad(a, b, e, f) { ix.push(a, b, e, a, e, f); },
                // any geometry of three's, moved into place
                put(geo, mat, tint, pbr) {
                    const gp = geo.attributes.position, gn = geo.attributes.normal, base = p.length / 3, nm = new THREE.Matrix3().getNormalMatrix(mat), back = mat.determinant() < 0;
                    for (let i = 0; i < gp.count; i++) {
                        v3.fromBufferAttribute(gp, i).applyMatrix4(mat); p.push(v3.x, v3.y, v3.z);
                        v3.fromBufferAttribute(gn, i).applyMatrix3(nm).normalize(); n.push(v3.x, v3.y, v3.z);
                        c.push(tint[0], tint[1], tint[2]); m.push(pbr[0], pbr[1], pbr[2] || 0);
                    }
                    const gi = geo.index, nt = gi ? gi.count : gp.count;
                    for (let i = 0; i < nt; i += 3) { const a = base + (gi ? gi.getX(i) : i), b = base + (gi ? gi.getX(i + 1) : i + 1), e = base + (gi ? gi.getX(i + 2) : i + 2); if (back) ix.push(a, e, b); else ix.push(a, b, e); }
                    geo.dispose();
                    return o;
                },
                // a surface given as a function of two parameters in [0, 1]; its normals come from its own slopes
                surf(fn, nu, nv, tint, pbr, flip = false) {
                    const base = p.length / 3, e = 1e-3;
                    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
                        const u = i / nu, v = j / nv;
                        fn(Math.min(1, u + e), v, b3); fn(Math.max(0, u - e), v, d3); const ux = b3[0] - d3[0], uy = b3[1] - d3[1], uz = b3[2] - d3[2];
                        fn(u, Math.min(1, v + e), b3); fn(u, Math.max(0, v - e), d3); const vx = b3[0] - d3[0], vy = b3[1] - d3[1], vz = b3[2] - d3[2];
                        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, k = (flip ? -1 : 1) / (Math.hypot(nx, ny, nz) || 1);
                        fn(u, v, a3);
                        o.vert(a3[0], a3[1], a3[2], nx * k, ny * k, nz * k, typeof tint === 'function' ? tint(u, v) : tint, pbr);
                    }
                    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const q = base + i * (nv + 1) + j, r = q + nv + 1; if (flip) ix.push(q, q + 1, r, q + 1, r + 1, r); else ix.push(q, r, q + 1, q + 1, r, r + 1); }
                    return o;
                },
                // a round bar along a line of points
                tube(pts, r, sides, tint, pbr) {
                    const base = p.length / 3, np = pts.length, T = new THREE.Vector3(), N = new THREE.Vector3(0, 1, 0), B = new THREE.Vector3();
                    for (let i = 0; i < np; i++) {
                        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(np - 1, i + 1)];
                        T.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
                        if (i === 0 && Math.abs(T.y) > 0.9) N.set(1, 0, 0);
                        N.addScaledVector(T, -N.dot(T)).normalize(); B.crossVectors(T, N);            // the frame is carried along, never re-made: no twist
                        const rr = typeof r === 'function' ? r(i / (np - 1)) : r;
                        for (let k = 0; k < sides; k++) { const an = (k / sides) * 6.2832, cs = Math.cos(an), sn = Math.sin(an), nx = N.x * cs + B.x * sn, ny = N.y * cs + B.y * sn, nz = N.z * cs + B.z * sn; o.vert(pts[i][0] + nx * rr, pts[i][1] + ny * rr, pts[i][2] + nz * rr, nx, ny, nz, tint, pbr); }
                    }
                    for (let i = 0; i < np - 1; i++) for (let k = 0; k < sides; k++) { const a = base + i * sides + k, b = base + i * sides + (k + 1) % sides, e = a + sides, f = b + sides; ix.push(a, b, e, b, f, e); }
                    return o;
                },
                // a flat plate cut to an outline in the x-y plane, standing at z
                plate(poly, z, th, tint, pbr) {
                    let area = 0; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; area += a[0] * b[1] - b[0] * a[1]; }
                    const pts = area < 0 ? poly.slice().reverse() : poly, np = pts.length;
                    for (const sd of [1, -1]) { const base = p.length / 3; for (const q of pts) o.vert(q[0], q[1], z + (sd * th) / 2, 0, 0, sd, tint, pbr); for (let i = 1; i < np - 1; i++) { if (sd > 0) ix.push(base, base + i, base + i + 1); else ix.push(base, base + i + 1, base + i); } }
                    for (let i = 0; i < np; i++) {
                        const a = pts[i], b = pts[(i + 1) % np], ex = b[0] - a[0], ey = b[1] - a[1], l = Math.hypot(ex, ey) || 1, nx = ey / l, ny = -ex / l, base = p.length / 3;
                        o.vert(a[0], a[1], z + th / 2, nx, ny, 0, tint, pbr); o.vert(b[0], b[1], z + th / 2, nx, ny, 0, tint, pbr); o.vert(b[0], b[1], z - th / 2, nx, ny, 0, tint, pbr); o.vert(a[0], a[1], z - th / 2, nx, ny, 0, tint, pbr);
                        o.quad(base, base + 3, base + 2, base + 1);
                    }
                    return o;
                },
                // normals of everything from vertex v0 / index t0 on, from the faces that meet at each corner
                smooth(v0, t0) {
                    for (let i = v0 * 3; i < n.length; i++) n[i] = 0;
                    for (let t = t0; t < ix.length; t += 3) {
                        const a = ix[t] * 3, b = ix[t + 1] * 3, e = ix[t + 2] * 3;
                        const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[e] - p[a], vy = p[e + 1] - p[a + 1], vz = p[e + 2] - p[a + 2];
                        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
                        for (const k of [a, b, e]) { n[k] += nx; n[k + 1] += ny; n[k + 2] += nz; }
                    }
                    for (let i = v0 * 3; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]); if (l > 1e-12) { n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; } else n[i + 1] = 1; }
                },
                build() {
                    const geo = new THREE.BufferGeometry();
                    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3)); geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n), 3));
                    geo.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(c), 3)); geo.setAttribute('pbr', new THREE.BufferAttribute(new Float32Array(m), 3));
                    if (fl.length) { while (fl.length < p.length) fl.push(n[fl.length]); geo.setAttribute('flow', new THREE.BufferAttribute(new Float32Array(fl), 3)); }
                    geo.setIndex(ix); return geo;
                },
            };
            return o;
        };

        // ---- the body: one skin drawn through rings of control points, a cubic B-spline both along the car and
        // round it, so that a highlight runs the length of a wing without a kink. Stations from nose to tail:
        // [x, half width, top on the centre line, crown of the wing, floor]
        const KEY = [[2.0, 0, 0.36, 0.36, 0.36], [1.985, 0.46, 0.45, 0.445, 0.25], [1.93, 0.7, 0.505, 0.515, 0.185], [1.79, 0.825, 0.555, 0.6, 0.155], [1.57, 0.875, 0.6, 0.7, 0.14],
            [1.25, 0.9, 0.645, 0.765, 0.14], [0.9, 0.885, 0.71, 0.775, 0.14], [0.5, 0.865, 0.8, 0.78, 0.14], [0, 0.86, 0.8, 0.755, 0.14], [-0.5, 0.885, 0.82, 0.78, 0.14],
            [-0.9, 0.92, 0.855, 0.845, 0.14], [-1.25, 0.945, 0.86, 0.885, 0.15], [-1.58, 0.925, 0.855, 0.865, 0.2], [-1.82, 0.865, 0.845, 0.835, 0.27], [-1.93, 0.74, 0.815, 0.795, 0.34],
            [-1.975, 0.46, 0.72, 0.705, 0.43], [-1.99, 0, 0.57, 0.57, 0.57]];
        const NK = KEY.length, NR = 22, net = [], FLOOR = 0.14;
        for (const [x, w, yc, ys, yb] of KEY) {
            const H = ys - yb;
            // half a ring, from the middle of the top round the wing and the flank to the middle of the floor
            const half = [[0, yc], [0.32 * w, yc], [0.58 * w, lerp(yc, ys, 0.35)], [0.8 * w, ys], [0.955 * w, ys - 0.06 * H], [w, ys - 0.28 * H], [0.995 * w, ys - 0.6 * H], [0.96 * w, yb + 0.14 * H], [0.915 * w, yb + 0.02 * H], [0.8 * w, yb], [0.4 * w, yb], [0, yb]];
            const ring = half.map(([z, y]) => [x, y, z]);
            for (let k = 10; k >= 1; k--) ring.push([x, half[k][1], -half[k][0]]);
            net.push(ring);
        }
        // (past each end the skin carries on through the tip and out the other side: that is what rounds it off)
        const ghost = (tip, ring) => ring.map(([x, y, z]) => [x, 2 * tip[0][1] - y, -z]);
        net.unshift(ghost(net[0], net[1])); net.push(ghost(net[NK], net[NK - 1]));
        // What a panel mirrors shows the least unevenness in it, a hundred times enlarged: the line where the woods meet the
        // sky would wander up and down with every ring, and climb over the lip of each wheel arch. A real car is faired until
        // that line runs from lamp to lamp in one sweep. So the mirror has a skin of its own, ironed out along the car, a
        // little fuller in the flank, and without anything that is pressed into the metal
        const calm = net.map((r) => r.map((q) => q.slice()));
        for (let k = 0; k < 5; k++) { const was = calm.map((r) => r.map((q) => q.slice())); for (let i = 2; i < calm.length - 2; i++) for (let j = 0; j < NR; j++) for (const c of [1, 2]) { const [xa, xb, xc] = [was[i - 1][j][0], was[i][j][0], was[i + 1][j][0]], t = (xb - xa) / (xc - xa || 1); calm[i][j][c] = lerp(was[i][j][c], lerp(was[i - 1][j][c], was[i + 1][j][c], t), 0.6); } }
        const wS = [0, 0, 0, 0], wV = [0, 0, 0, 0];
        const basis = (t, w) => { const t2 = t * t, t3 = t2 * t; w[0] = (1 - 3 * t + 3 * t2 - t3) / 6; w[1] = (4 - 6 * t2 + 3 * t3) / 6; w[2] = (1 + 3 * t + 3 * t2 - 3 * t3) / 6; w[3] = t3 / 6; };
        const skin = (s, v, o, net_ = net) => {
            const i = Math.min(NK - 2, Math.max(0, Math.floor(s))), j = Math.floor(v);
            basis(s - i, wS); basis(v - j, wV);
            let x = 0, y = 0, z = 0;
            for (let a = 0; a < 4; a++) { const ring = net_[i + a]; for (let b = 0; b < 4; b++) { const c = ring[(((j - 1 + b) % NR) + NR) % NR], k = wS[a] * wV[b]; x += c[0] * k; y += c[1] * k; z += c[2] * k; } }
            return set3(o, x, y, z);
        };
        const ARCH = [{ x: 1.22, y: 0.33, r: 0.383 }, { x: -1.22, y: 0.345, r: 0.405 }];
        // how far in from the flank each wheel well reaches: deepest behind the axle and shallower toward its ends, so that seen
        // from below it is a bay with round shoulders and not a box
        const WELL = 0.49, well = (A, x) => WELL + 0.17 * Math.min(1, Math.abs(x - A.x) / A.r) ** 4;
        const body = (s, v, o) => {
            skin(s, v, o);
            const x = o[0], y = o[1], az = Math.abs(o[2]), sg = o[2] < 0 ? -1 : 1;
            let dz = 0, dy = 0;
            // the wings roll outward into a lip round each wheel
            for (const A of ARCH) { const d = Math.hypot(x - A.x, y - A.y) - A.r; if (d < 0.12) dz += 0.02 * ss(0.12, 0, d) * ss(0.6, 0.8, az); }
            // a scallop along the door that deepens into the intake ahead of the rear wheel
            dz -= 0.055 * ss(0.5, -0.5, x) * ss(-0.74, -0.66, x) * ss(0.27, 0.42, y) * ss(0.68, 0.52, y) * ss(0.6, 0.8, az);
            // a fairing behind each seat
            dy += 0.07 * Math.exp(-(((az - 0.37) / 0.19) ** 2)) * ss(-0.8, -0.95, x) * ss(-1.8, -1.05, x) * ss(0.6, 0.75, y);
            // and the deck kicks up into a lip at the tail
            dy += 0.052 * ss(-1.62, -1.88, x) * ss(0.66, 0.77, y);
            o[1] = y + dy; o[2] = (az + dz) * sg; return o;
        };
        const PER = Q ? 4 : 3, KV = Q >= 2 ? 3 : 2;          // stations from one ring to the next, steps round each span of a ring
        const NS = (NK - 1) * PER, NV = NR * KV;
        // (the steps round a ring lie close where the skin turns fastest, over the shoulder and down the flank, and far apart on
        // the flat top and floor)
        const VS = []; { const half = KV === 3 ? [2, 2, 3, 5, 5, 4, 4, 3, 2, 2, 1] : [1, 1, 2, 4, 3, 3, 3, 2, 1, 1, 1]; for (let j = 0; j < NR; j++) { const m = half[j < 11 ? j : NR - 1 - j]; for (let k = 0; k < m; k++) VS.push(j + k / m); } }
        const sv = [], sp = [], sn = [], sf = [], o3 = [0, 0, 0], oa = [0, 0, 0], ob = [0, 0, 0];
        const vertAt = (s, v) => {
            let nx, ny, nz;
            if (s < 1e-4) { nx = 1; ny = 0; nz = 0; } else if (s > NK - 1 - 1e-4) { nx = -1; ny = 0; nz = 0; } else {
                const e = 2e-3;
                body(s + e, v, oa); body(s - e, v, ob); const ax = oa[0] - ob[0], ay = oa[1] - ob[1], az = oa[2] - ob[2];
                body(s, v + e, oa); body(s, v - e, ob); const bx = oa[0] - ob[0], by = oa[1] - ob[1], bz = oa[2] - ob[2];
                nx = ay * bz - az * by; ny = az * bx - ax * bz; nz = ax * by - ay * bx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
            }
            // (the mirror's own normal: see `calm`)
            let fx = nx, fy = ny, fz = nz;
            if (s > 0.02 && s < NK - 1.02) {
                const e = 2e-3, side = ss(0.12, 0.5, Math.abs(nz));
                skin(s + e, v, oa, calm); skin(s - e, v, ob, calm); const ax = oa[0] - ob[0], ay = oa[1] - ob[1], az = oa[2] - ob[2];
                skin(s, v + e, oa, calm); skin(s, v - e, ob, calm); const bx = oa[0] - ob[0], by = oa[1] - ob[1], bz = oa[2] - ob[2];
                skin(s, v, oa, calm);
                fx = ay * bz - az * by; fy = az * bx - ax * bz; fz = ax * by - ay * bx; let l = Math.hypot(fx, fy, fz) || 1; fx /= l; fy /= l; fz /= l;
                fy += 1.15 * (oa[1] - 0.2) * ss(0.35, 0.8, Math.abs(fz)); fx += 0.15 * oa[0] * ss(0.35, 0.8, Math.abs(fz));
                const k = lerp(0.25, 1, side * ss(0.2, 3, s) * ss(NK - 1.2, NK - 4, s)) * ss(1.2, 3, s); fx = lerp(nx, fx, k); fy = lerp(ny, fy, k); fz = lerp(nz, fz, k); l = Math.hypot(fx, fy, fz) || 1; fx /= l; fy /= l; fz /= l;
            }
            sf.push(fx, fy, fz);
            body(s, v, o3);
            sv.push(s, v); sp.push(o3[0], o3[1], o3[2]); sn.push(nx, ny, nz);
            return sp.length / 3 - 1;
        };
        let tris = [];
        for (let i = 0; i <= NS; i++) for (let j = 0; j < NV; j++) vertAt(i / PER, VS[j]);
        for (let i = 0; i < NS; i++) for (let j = 0; j < NV; j++) { const q = i * NV + j, r = q + NV, q1 = i * NV + (j + 1) % NV, r1 = q1 + NV; if (i > 0) tris.push(q, r, q1); if (i < NS - 1) tris.push(q1, r, r1); }
        // Openings are cut out of the skin: whatever lies inside `gone` is taken away, and the new edge is put on the
        // boundary itself (found along each crossed edge, in the skin's own parameters). What comes back is that edge,
        // as [from, to] pairs with the skin that is left on their left.
        const cut = (gone) => {
            const state = new Map(), cross = new Map(), out = [], rim = [];
            const isIn = (k) => { let v = state.get(k); if (v === undefined) { v = gone(sp[k * 3], sp[k * 3 + 1], sp[k * 3 + 2]); state.set(k, v); } return v; };
            const meet = (a, b) => {                     // a stays, b goes
                const key = a < b ? a * 1e6 + b : b * 1e6 + a; let k = cross.get(key); if (k !== undefined) return k;
                const s0 = sv[a * 2], v0 = sv[a * 2 + 1], ds = sv[b * 2] - s0; let dv = sv[b * 2 + 1] - v0; if (dv > NR / 2) dv -= NR; else if (dv < -NR / 2) dv += NR;
                let lo = 0, hi = 1;
                for (let n = 0; n < 14; n++) { const t = (lo + hi) / 2; body(s0 + ds * t, v0 + dv * t, o3); if (gone(o3[0], o3[1], o3[2])) hi = t; else lo = t; }
                k = vertAt(s0 + ds * lo, v0 + dv * lo); cross.set(key, k); return k;
            };
            for (let t = 0; t < tris.length; t += 3) {
                const a = tris[t], b = tris[t + 1], c = tris[t + 2], n = (isIn(a) ? 1 : 0) + (isIn(b) ? 1 : 0) + (isIn(c) ? 1 : 0);
                if (n === 0) { out.push(a, b, c); continue; }
                if (n === 3) continue;
                let p = a, q = b, r = c;                  // turned so that the odd corner comes first
                if (n === 2) { if (!isIn(b)) { p = b; q = c; r = a; } else if (!isIn(c)) { p = c; q = a; r = b; } const pq = meet(p, q), pr = meet(p, r); out.push(p, pq, pr); rim.push([pq, pr]); }
                else { if (isIn(b)) { p = b; q = c; r = a; } else if (isIn(c)) { p = c; q = a; r = b; } const qp = meet(q, p), rp = meet(r, p); out.push(q, r, rp, q, rp, qp); rim.push([rp, qp]); }
            }
            tris = out; return rim;
        };
        // a wall let down from a cut edge, level by level: `to(level, x, y, z, out)` says where a point of the edge goes
        const skirt = (dst, rim, levels, to, tint, pbr) => {
            const colOf = new Map(), v0 = dst.count(), t0 = dst.ix.length;
            const id = (k) => { let b = colOf.get(k); if (b === undefined) { b = dst.count(); colOf.set(k, b); for (let l = 0; l <= levels; l++) { to(l, sp[k * 3], sp[k * 3 + 1], sp[k * 3 + 2], o3); dst.vert(o3[0], o3[1], o3[2], 0, 0, 0, typeof tint === 'function' ? tint(l) : tint, pbr); } } return b; };
            for (const [p, q] of rim) { const a = id(p), b = id(q); for (let l = 0; l < levels; l++) dst.quad(b + l, a + l, a + l + 1, b + l + 1); }
            dst.smooth(v0, t0);
        };
        // the windscreen: `a` across it (-1 to 1), `b` from its foot (0) to the header (1); its top corners are rounded
        const screenX = (z) => 0.5 - 0.2 * Math.pow(Math.abs(z) / 0.74, 2.2);
        const screenTop = (a) => { const k = Math.abs(a) - 0.88; return k > 0 ? 0.88 + 0.12 * Math.sqrt(Math.max(0, 1 - (k / 0.12) ** 2)) : 1; };
        const screenAt = (a, b, o) => {
            const k = Math.pow(Math.abs(a), 2.2), bow = 0.024 * Math.sin(Math.PI * b);
            return set3(o, lerp(0.5 - 0.2 * k, -0.08 - 0.1 * k, b) + bow * 0.5, lerp(0.775 - 0.02 * a * a, 1.14 - 0.02 * a * a, b) + bow * 0.85, lerp(0.74, 0.6, b) * a);
        };
        const CX = -0.18;                                 // the middle of the cockpit, which is open from the foot of the screen back to the deck
        const rimWell = ARCH.map((A) => cut((x, y, z) => Math.hypot(x - A.x, y - A.y) < A.r && Math.abs(z) > well(A, x)));
        const rimPit = cut((x, y, z) => { if (y < 0.5) return false; const xf = screenX(z) - 0.03, xr = -0.86, u = (2 * (x - xr)) / (xf - xr) - 1; return Math.pow(Math.abs(u), 5) + Math.pow(Math.abs(z / 0.705), 5) < 1; });
        const shell = bag(), chassis = bag(), NONE = [0, 0, 0], NOZ = [-1.88, 0.262, 0.6];
        { const map = new Map(); for (let t = 0; t < tris.length; t++) { const k = tris[t]; let b = map.get(k); if (b === undefined) { b = shell.vert(sp[k * 3], sp[k * 3 + 1], sp[k * 3 + 2], sn[k * 3], sn[k * 3 + 1], sn[k * 3 + 2], NONE, NONE); shell.fl.push(sf[k * 3], sf[k * 3 + 1], sf[k * 3 + 2]); map.set(k, b); } shell.ix.push(b); } }
        const BLACK = lin('#0d0d0f'), VOID = [0.002, 0.002, 0.002], HOLE = [1, 1, 0], TRIM = lin('#17171a'), LEATHER = lin('#4a3022'), SUIT = lin('#b4b3ac'), ALLOY = lin('#c6c9ce'), STEEL = lin('#3a3c40'), MATT = [0.9, 0, 0], SATIN = [0.45, 0, 0], BRIGHT = [0.22, 1, 0];
        const RB = (w, h, d, r, fine = Q >= 2 ? 2 : 1) => new RoundedBoxGeometry(w, h, d, fine, r);
        // the lip of each arch turned in; behind it a liner of moulded plastic, darker the deeper it lies, and what holds the
        // wheel: two wishbones, a drive shaft in its rubber boots, a coil spring round its damper
        const lipTo = (l, x, y, z, o) => set3(o, x, y, z - (z < 0 ? -1 : 1) * 0.025 * l);
        const deep = (k) => [0.034 * k, 0.034 * k, 0.036 * k], ARM = lin('#4a4d52'), RUBBER = lin('#1b1b1c');
        ARCH.forEach((A, k) => {
            skirt(shell, rimWell[k], 1, lipTo, NONE, NONE);
            skirt(chassis, rimWell[k], 2, (l, x, y, z, o) => { const sg = z < 0 ? -1 : 1, out = Math.abs(z) - 0.025, to = Math.min(out, well(A, x)); return set3(o, x, y, sg * lerp(out, to, l / 2)); }, (l) => deep([0.75, 0.32, 0.12][l]), MATT);
            for (const sd of [1, -1]) {
                chassis.surf((u, v, o) => { const dx = (u * 2 - 1) * A.r * 0.9995, h = Math.sqrt(A.r * A.r - dx * dx); return set3(o, A.x + dx, lerp(Math.max(FLOOR, A.y - h), A.y + h, v), sd * well(A, A.x + dx)); }, 12, 3, (u, v) => deep(lerp(0.5, 0.1, Math.sqrt(v))), MATT, sd < 0);
                const hz = 0.665 * sd, iz = (WELL - 0.03) * sd, fw = k ? -1 : 1;
                for (const [hy, iy, w] of Q >= 1 ? [[A.y - 0.13, 0.175, 0.2], [A.y + 0.14, A.y + 0.12, 0.13]] : [[A.y - 0.13, 0.175, 0.2]]) for (const dx of [-w, w]) chassis.tube([[A.x + dx, iy, iz], [A.x + dx * 0.55, lerp(iy, hy, 0.5), lerp(iz, hz, 0.55)], [A.x + dx * 0.08, hy, hz]], 0.0165, 6, ARM, [0.5, 0.5, 0]);
                chassis.tube([[A.x, A.y, iz], [A.x, A.y, sd * 0.53], [A.x, A.y, sd * 0.56], [A.x, A.y, sd * 0.62], [A.x, A.y, sd * 0.64], [A.x, A.y, sd * 0.74]], (t) => (t < 0.35 ? lerp(0.058, 0.03, t / 0.35) : t > 0.75 ? 0.045 : 0.026), 8, RUBBER, [0.55, 0.2, 0]);
                if (Q >= 2) {
                    const lo = [A.x + 0.075 * fw, A.y - 0.1, sd * 0.635], hi = [A.x + 0.12 * fw, A.y + 0.3, sd * 0.545], coil = [];
                    chassis.tube([lo, hi], 0.021, 8, lin('#9a9da2'), [0.3, 1, 0]);
                    for (let i = 0; i <= 26; i++) { const t = i / 26, a = t * 6.2832 * 3.5; coil.push([lerp(lo[0], hi[0], 0.2 + t * 0.75) + Math.cos(a) * 0.043, lerp(lo[1], hi[1], 0.2 + t * 0.75), lerp(lo[2], hi[2], 0.2 + t * 0.75) + Math.sin(a) * 0.043]); }
                    chassis.tube(coil, 0.0075, 4, lin('#a8842a'), [0.45, 0.3, 0]);
                }
                // the caliper, which stays where it is while the disc turns in it
                chassis.put(RB(0.08, 0.19, 0.05, 0.022, 1), at(A.x - 0.15 * Math.cos(0.5) * fw, A.y + 0.15 * Math.sin(0.5), sd * (k ? 0.788 : 0.761), 0, 0, k ? 0.5 : -0.5), lin('#c98a12'), [0.32, 0, 0]);
            }
        });
        // Under the floor, what a car carries there: the battery in its cast case, a subframe across each axle, the drive unit
        // between the rear wheels with cooling fins round it, brake and coolant pipes, the orange cable that carries the
        // current, and round every hover engine the collar it is bolted in by.
        {
            const CAST = lin('#8b8e92'), MB = [0.52, 0.55, -0.05], FR = [0.6, 0.35, -0.05], y0 = FLOOR + 0.004;
            chassis.put(RB(1.5, 0.07, 0.72, 0.022, 2), at(0.03, y0 - 0.017, 0), CAST, MB);
            for (let i = -3; i <= 3; i++) chassis.put(RB(1.3 - Math.abs(i) * 0.015, 0.02, 0.042, 0.009, 1), at(0.03, y0 - 0.054, i * 0.092), CAST, MB);
            for (const sx of [1, -1]) chassis.put(RB(0.05, 0.022, 0.6, 0.009, 1), at(0.03 + sx * 0.69, y0 - 0.052, 0), CAST, MB);
            for (const x of [0.88, 1.56, -0.86, -1.5]) chassis.put(RB(0.075, 0.05, 0.94, 0.016, 1), at(x, y0 - (x < -1.2 ? -0.012 : 0.008), 0), ARM, FR);
            for (const sd of [1, -1]) {
                chassis.put(RB(0.7, 0.044, 0.06, 0.014, 1), at(1.22, y0 - 0.006, sd * 0.43), ARM, FR);
                chassis.put(RB(0.66, 0.044, 0.06, 0.014, 1), at(-1.18, y0 - 0.002, sd * 0.43), ARM, FR);
                chassis.tube([[0.9, y0 - 0.02, sd * 0.4], [0.8, y0 - 0.014, sd * 0.41], [0.55, y0 - 0.012, sd * 0.405], [-0.5, y0 - 0.012, sd * 0.405], [-0.78, y0 - 0.014, sd * 0.4], [-0.92, y0 - 0.03, sd * 0.33], [-1.02, y0 - 0.02, sd * 0.2]], 0.0095, 6, lin('#a9abae'), [0.35, 1, 0]);
            }
            chassis.tube([[-0.68, y0 - 0.03, 0.12], [-0.79, y0 - 0.05, 0.13], [-0.92, y0 - 0.045, 0.1], [-1.03, y0 - 0.03, 0.06]], 0.017, 8, lin('#8f3a10'), [0.55, 0, -0.05]);
            chassis.tube([[-0.68, y0 - 0.03, 0.05], [-0.8, y0 - 0.05, 0.06], [-0.93, y0 - 0.045, 0.03], [-1.03, y0 - 0.03, 0.0]], 0.017, 8, lin('#8f3a10'), [0.55, 0, -0.05]);
            const fins = []; for (let i = 0; i <= (Q >= 2 ? 16 : 10); i++) { const t = i / (Q >= 2 ? 16 : 10), e = Math.min(t, 1 - t); fins.push(new THREE.Vector2((e < 0.06 ? 0.06 + e : 0.125) + (e > 0.06 && i % 2 ? 0.014 : 0), t * 0.56 - 0.28)); }
            chassis.put(new THREE.LatheGeometry(fins, Q >= 2 ? 20 : 12), at(-1.2, 0.205, 0, Math.PI / 2), CAST, MB);
            // (the radiators in the nose breathe out here)
            for (const sd of [1, -1]) for (let i = 0; i < 5; i++) chassis.put(RB(0.012, 0.03, 0.3, 0.005, 1), at(1.12 + i * 0.055, y0 - 0.004, sd * 0.2, 0, 0, -0.6), ARM, FR);
            const collar = [[0.098, 0.03], [0.1, -0.02], [0.106, -0.028], [0.13, -0.022], [0.137, -0.012], [0.139, 0.01]].map(([q, y]) => new THREE.Vector2(q, y));
            for (const sx of [1, -1]) for (const sz of [1, -1]) chassis.put(new THREE.LatheGeometry(collar, Q >= 2 ? 22 : 16), at(0.03 + sx * 0.56, y0, sz * 0.575), CAST, [0.4, 0.8, 0]);
        }
        // the cockpit's edge rolled over, and the tub inside it
        const pitTo = (k, drop, level) => (x, y, z, o) => set3(o, CX + (x - CX) * k, level === undefined ? y - drop : level, z * k);
        const PIT = [pitTo(1, 0), pitTo(0.988, 0.01), pitTo(0.972, 0.045), pitTo(0.95, 0, 0.5), pitTo(0.93, 0, 0.27)];
        skirt(shell, rimPit, 2, (l, x, y, z, o) => PIT[l](x, y, z, o), NONE, NONE);
        skirt(chassis, rimPit, 2, (l, x, y, z, o) => PIT[l + 2](x, y, z, o), TRIM, MATT);
        chassis.put(new THREE.PlaneGeometry(1.34, 1.36).rotateX(-Math.PI / 2), at(-0.15, 0.27, 0), lin('#111113'), MATT);
        // the dashboard under the glass, with a cowl over the dials and a screen in the middle
        const DASH = [[-0.02, 0.77], [0.1, 0.798], [0.2, 0.802], [0.275, 0.775], [0.26, 0.68], [0.2, 0.48]];
        chassis.surf((u, v, o) => { const z = (u * 2 - 1) * 0.67, cowl = 0.045 * Math.exp(-(((z + 0.37) / 0.16) ** 2)) * ss(0.1, 0.45, v) * ss(0.85, 0.6, v); catmull(DASH, v * (DASH.length - 1), o); return set3(o, screenX(z) - 0.03 - o[0], o[1] + cowl - 0.012 * z * z, z); }, 14, 10, TRIM, [0.75, 0, 0], true);
        chassis.put(new THREE.PlaneGeometry(0.24, 0.14), at(screenX(0) - 0.03 - 0.268, 0.69, 0.02, 0, -Math.PI / 2, -0.16, 1, 1, 1, 'ZYX'), lin('#16283a'), [0.3, 0, 0.5]);
        chassis.put(RB(1.0, 0.17, 0.17, 0.05, 1), at(-0.3, 0.35, 0), TRIM, [0.6, 0, 0]);
        // two seats
        for (const sd of [1, -1]) {
            const z = sd * 0.37;
            chassis.put(RB(0.5, 0.12, 0.44, 0.05), at(-0.37, 0.37, z, 0, 0, 0.1), LEATHER, [0.5, 0, -0.2]);
            chassis.put(RB(0.12, 0.62, 0.44, 0.055), at(-0.71, 0.7, z, 0, 0, 0.28), LEATHER, [0.5, 0, -0.2]);
            chassis.put(RB(0.1, 0.19, 0.25, 0.045), at(-0.835, 1.03, z, 0, 0, 0.28), LEATHER, [0.5, 0, -0.2]);
            for (const e of [1, -1]) chassis.put(RB(0.16, 0.5, 0.07, 0.03, 1), at(-0.655, 0.7, z + e * 0.21, 0, 0, 0.28), LEATHER, [0.45, 0, 0]);
            // and a hoop behind each
            const hoop = [], HN = Q >= 2 ? 18 : 13; for (let i = 0; i <= HN; i++) { const a = (i / HN) * Math.PI, y = 0.95 + 0.14 * Math.sin(a); if (!i) hoop.push([-0.84, 0.76, z - 0.15]); hoop.push([-0.87 - 0.22 * (y - 0.85), y, z - 0.15 * Math.cos(a)]); if (i === HN) hoop.push([-0.84, 0.76, z + 0.15]); }
            chassis.tube(hoop, 0.021, Q >= 2 ? 10 : 6, ALLOY, BRIGHT);
        }
        // the frame of the windscreen: up one pillar, across the header, down the other
        { const fr = [], q = [0, 0, 0]; const push = (a, b) => { screenAt(a, b, q); fr.push([q[0], q[1], q[2]]); };
            for (let i = 0; i <= 4; i++) push(-1.015, lerp(-0.08, 0.86, i / 4));
            for (let i = 0; i <= 30; i++) { const a = -1.015 + 2.03 * (0.5 - 0.5 * Math.cos((i / 30) * Math.PI)); push(a, screenTop(a / 1.015) * 1.012); }
            for (let i = 0; i <= 4; i++) push(1.015, lerp(0.86, -0.08, i / 4));
            chassis.tube(fr, (t) => lerp(0.019, 0.027, ss(0.2, 0.09, t) + ss(0.8, 0.91, t)), Q >= 2 ? 8 : 6, BLACK, [0.3, 0.2, 0]);
        }
        // the driver: white helmet, dark visor, harness, hands on the wheel
        {
            const z = -0.37, HI = Q >= 2, WHITE = lin('#dcdbd6'), GLOVE = lin('#141416');
            chassis.put(RB(0.19, 0.44, 0.34, 0.085), at(-0.6, 0.7, z, 0, 0, 0.28), SUIT, [0.8, 0, -0.35]);
            for (const e of [1, -1]) chassis.put(RB(0.022, 0.38, 0.05, 0.006, 1), at(-0.508, 0.745, z + e * 0.08, 0, 0, 0.28), lin('#a80f18'), [0.6, 0, 0]);
            // (the four belts meet in a buckle; a pack with two hoses on the chest, as a pressure suit has)
            chassis.put(RB(0.022, 0.05, 0.27, 0.006, 1), at(-0.476, 0.6, z, 0, 0, 0.28), lin('#a80f18'), [0.6, 0, 0]);
            chassis.put(new THREE.CylinderGeometry(0.03, 0.03, 0.016, HI ? 12 : 8), at(-0.462, 0.605, z, 0, 0, 0.28 - Math.PI / 2), ALLOY, [0.3, 1, 0]);
            chassis.put(RB(0.045, 0.085, 0.1, 0.012, 1), at(-0.503, 0.77, z, 0, 0, 0.28), lin('#33363b'), [0.5, 0.2, 0]);
            if (HI) for (const e of [1, -1]) chassis.tube([[-0.49, 0.8, z + e * 0.035], [-0.455, 0.85, z + e * 0.05], [-0.49, 0.905, z + e * 0.07], [-0.55, 0.93, z + e * 0.085]], 0.0125, 6, lin('#2a2c30'), [0.5, 0, 0]);
            chassis.put(new THREE.SphereGeometry(0.135, Q >= 2 ? 20 : 16, Q >= 2 ? 13 : 10), at(-0.61, 1.035, z, 0, 0, 0, 1.1, 1, 0.96), WHITE, [0.16, 0, 0]);
            chassis.put(RB(0.15, 0.1, 0.2, 0.045, 1), at(-0.545, 0.955, z), WHITE, [0.16, 0, 0]);
            chassis.put(new THREE.SphereGeometry(0.1385, 20, 8, Math.PI - 1.35, 2.7, 1.0, 0.78), at(-0.61, 1.035, z, 0, 0, 0, 1.1, 1, 0.96), lin('#b39a62'), [0.08, 1, 0]);
            // (the visor sits in a dark gasket and turns on a boss at each ear; a stripe runs over the crown, a seam round the jaw)
            {
                const on = (phi, th, r) => [-0.61 - 1.1 * r * Math.cos(phi) * Math.sin(th), 1.035 + r * Math.cos(th), z + 0.96 * r * Math.sin(phi) * Math.sin(th)], a0 = Math.PI - 1.37, a1 = Math.PI + 1.37, t0 = 0.985, t1 = 1.795, ring = [], M = HI ? 12 : 7;
                for (let i = 0; i <= M; i++) ring.push(on(lerp(a0, a1, i / M), t0, 0.139));
                for (let i = 1; i < 4; i++) ring.push(on(a1 + 0.03 * Math.sin(i * 0.785), lerp(t0, t1, i / 4), 0.139));
                for (let i = 0; i <= M; i++) ring.push(on(lerp(a1, a0, i / M), t1, 0.139));
                for (let i = 1; i <= 4; i++) ring.push(on(a0 - 0.03 * Math.sin(i * 0.785), lerp(t1, t0, i / 4), 0.139));
                chassis.tube(ring, 0.0062, 5, GLOVE, [0.6, 0, 0]);
                chassis.surf((u, v, o) => { const t = lerp(-0.9, 2.1, u), w = (v - 0.5) * 0.044, r = 0.1364; return set3(o, -0.61 + 1.1 * r * Math.sin(-t), 1.035 + r * Math.cos(t), z + w); }, HI ? 16 : 9, 1, lin('#a80f18'), [0.2, 0, 0], true);
                for (const e of [1, -1]) chassis.put(new THREE.CylinderGeometry(0.03, 0.034, 0.02, HI ? 14 : 9), at(-0.63, 1.04, z + e * 0.131, Math.PI / 2), lin('#5a5d61'), [0.4, 0.6, 0]);
                if (HI) chassis.tube(Array.from({ length: 13 }, (_, i) => on(lerp(Math.PI - 1.9, Math.PI + 1.9, i / 12), 2.02, 0.1365)), 0.0035, 4, GLOVE, [0.7, 0, 0]);
            }
            chassis.put(new THREE.TorusGeometry(0.1, 0.016, 6, 18), at(-0.605, 0.918, z, Math.PI / 2), lin('#55585c'), [0.4, 0.8, 0]);
            // the wheel, on its column
            const WX = 0.06, WY = 0.8;
            chassis.put(new THREE.TorusGeometry(0.155, 0.015, 8, Q >= 2 ? 28 : 18), at(WX, WY, z, 0, -Math.PI / 2, -0.38, 1, 1, 1, 'ZYX'), GLOVE, [0.5, 0, 0]);
            chassis.put(RB(0.02, 0.05, 0.3, 0.008, 1), at(WX + 0.005, WY, z, 0, 0, -0.38), GLOVE, [0.5, 0, 0]);
            chassis.tube([[WX, WY, z], [WX + 0.2, WY - 0.08, z]], 0.028, 8, GLOVE, [0.5, 0, 0]);
            // His arms are a stiff suit's: held out from the body, bent at the elbow, the cloth pushed up in rolls on either side of
            // the joint, a hard ring at the shoulder and at the wrist, and gloves that close round the rim of the wheel
            const CUFF = lin('#4b4e53'), KID = lin('#a9aaa8');
            for (const e of [1, -1]) {
                const sh = [-0.575, 0.875, z + e * 0.175], el = [-0.33, 0.735, z + e * 0.285], ha = [WX - 0.05, WY - 0.008, z + e * 0.165], arm = [], rad = [], L = HI ? 15 : 9;
                for (let i = 0; i <= L; i++) {
                    const t = i / L, u = t * 2, k = ss(0.8, 1.2, u), q = u < 1 ? u : u - 1, A = u < 1 ? [sh, el] : [el, ha], bend = Math.exp(-(((t - 0.5) / 0.13) ** 2));
                    const at3 = A[0].map((c, j) => lerp(c, A[1][j], q)); at3[0] -= 0.018 * bend; at3[1] -= 0.006 * bend; arm.push(at3);
                    rad.push(lerp(0.064, 0.05, k) * lerp(1, 0.8, ss(0.6, 1, t)) * (1 + 0.1 * bend) + (HI ? 0.0055 * (i % 2 ? 1 : -1) * (Math.exp(-(((t - 0.36) / 0.11) ** 2)) + Math.exp(-(((t - 0.66) / 0.11) ** 2))) : 0));
                }
                chassis.put(new THREE.SphereGeometry(0.069, 10, 7), at(sh[0], sh[1], sh[2]), SUIT, [0.8, 0, -0.35]);
                chassis.tube(arm, (t) => rad[Math.round(t * L)], 8, SUIT, [0.8, 0, -0.35]);
                const d = [0, 1, 2].map((j) => ha[j] - el[j]), on = (k) => [0, 1, 2].map((j) => el[j] + d[j] * k);
                chassis.tube([on(0.86), on(0.94)], 0.046, 8, CUFF, [0.4, 0.5, 0]);
                // (a band above and below the elbow draws the cloth in, a ring joins the sleeve on, and there is a patch on it)
                const u0 = [0, 1, 2].map((j) => el[j] - sh[j]), up_ = (k) => [0, 1, 2].map((j) => sh[j] + u0[j] * k);
                chassis.tube([up_(0.1), up_(0.17)], 0.0725, HI ? 12 : 8, CUFF, [0.45, 0.4, 0]);
                chassis.tube([up_(0.66), up_(0.74)], 0.0735, HI ? 10 : 8, lin('#a80f18'), [0.7, 0, 0]);
                if (HI) chassis.tube([on(0.24), on(0.3)], 0.0575, 10, CUFF, [0.6, 0, 0]);
                chassis.tube([on(0.92), on(1.0), on(1.12)], (t) => lerp(0.04, 0.036, t), 7, KID, [0.7, 0, 0]);
                // four fingers over the rim and a thumb along it
                chassis.put(RB(0.075, 0.034, 0.07, 0.015, 1), at(WX - 0.012, WY + 0.012, z + e * 0.158, 0, 0, 0.35), KID, [0.7, 0, 0]);
                if (HI) for (let f = 0; f < 4; f++) { const w = (f - 1.5) * 0.0195, up = w * 0.93, bx = w * 0.37; chassis.tube([[WX + bx + 0.004, WY + 0.022 + up, z + e * 0.166], [WX + bx + 0.034, WY + 0.018 + up, z + e * 0.163], [WX + bx + 0.036, WY - 0.006 + up, z + e * 0.142]], 0.0115, 5, KID, [0.7, 0, 0]); }
                chassis.tube([[WX - 0.03, WY + 0.012, z + e * 0.142], [WX - 0.004, WY + 0.026, z + e * 0.125]], 0.0125, 5, KID, [0.7, 0, 0]);
                chassis.tube([[-0.52, 0.46, z + e * 0.09], [-0.05, 0.53, z + e * 0.11], [0.2, 0.42, z + e * 0.1]], 0.07, 8, SUIT, [0.8, 0, -0.35]);
            }
        }
        // mirrors on the doors: polished bullets on thin stalks, as an old racing roadster wears them
        for (const sd of [1, -1]) {
            const mx = 0.36, my = 0.868, mz = sd * 0.885;
            chassis.put(new THREE.LatheGeometry([[0.043, -0.006], [0.044, 0], [0.04, 0.03], [0.028, 0.062], [0.012, 0.084], [0, 0.09]].map(([r, y]) => new THREE.Vector2(r, y)), Q >= 2 ? 14 : 10), at(mx - 0.03, my, mz, 0, 0, -Math.PI / 2), ALLOY, [0.12, 1, 0]);
            chassis.put(new THREE.CircleGeometry(0.043, Q >= 2 ? 14 : 10), at(mx - 0.036, my, mz, 0, -Math.PI / 2, 0), lin('#1a2026'), [0.05, 1, 0]);
            chassis.tube([[mx - 0.01, 0.74, sd * 0.8], [mx - 0.005, 0.8, sd * 0.85], [mx, my - 0.03, mz]], 0.011, 6, ALLOY, [0.2, 1, 0]);
        }
        // the engines that push it: under each corner of the tail a bell of heat-stained metal on two struts
        for (const sd of [1, -1]) {
            const mt = at(NOZ[0], NOZ[1], sd * NOZ[2], 0, 0, Math.PI / 2), bell = [[0.03, -0.2], [0.05, -0.19], [0.056, -0.15], [0.05, -0.1], [0.041, -0.075], [0.052, -0.045], [0.072, -0.01], [0.087, 0.035], [0.094, 0.075], [0.09, 0.077], [0.08, 0.035], [0.064, -0.008], [0.043, -0.045], [0.0, -0.05]];
            const TI = [lin('#77736c'), lin('#77736c'), lin('#6e6a66'), lin('#8b7a58'), lin('#8a6a3a'), lin('#7a4a50'), lin('#4c4f86'), lin('#3d5f8c'), lin('#5a6a70'), lin('#4a4a4a'), VOID, VOID, VOID, VOID];
            const n = Q >= 2 ? 22 : 12, base = chassis.count();
            bell.forEach(([r, y], i) => { const a = bell[Math.max(0, i - 1)], b2 = bell[Math.min(bell.length - 1, i + 1)], nr = b2[1] - a[1], ny = -(b2[0] - a[0]), l = Math.hypot(nr, ny) || 1; for (let k = 0; k <= n; k++) { const w = (k / n) * 6.2832, c = Math.cos(w), q = Math.sin(w), v = new THREE.Vector3(c * r, y, q * r).applyMatrix4(mt), nn = new THREE.Vector3(c * nr / l, ny / l, q * nr / l).transformDirection(mt); chassis.vert(v.x, v.y, v.z, nn.x, nn.y, nn.z, TI[i], i > 9 ? [0.9, 0, 0] : i > 6 ? [0.62, 0.7, 0] : [0.3, 1, 0]); } });
            for (let i = 0; i < bell.length - 1; i++) for (let k = 0; k < n; k++) { const a = base + i * (n + 1) + k; chassis.ix.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2); }
            for (const dz of [-0.05, 0.05]) chassis.tube([[NOZ[0] + 0.15, NOZ[1], sd * (NOZ[2] + dz * 0.6)], [NOZ[0] + 0.24, NOZ[1] + 0.12, sd * (NOZ[2] + dz)]], 0.013, 6, STEEL, [0.5, 0.8, 0]);
            chassis.tube([[NOZ[0] + 0.19, NOZ[1], sd * NOZ[2]], [NOZ[0] + 0.3, NOZ[1] - 0.01, sd * (NOZ[2] - 0.05)], [NOZ[0] + 0.42, NOZ[1] + 0.02, sd * (NOZ[2] - 0.12)]], 0.022, 8, STEEL, [0.45, 0.8, 0]);
        }
        // under the tail, the fins of the diffuser; under the nose, a splitter
        for (const z of [0, 0.25, -0.25, 0.5, -0.5]) chassis.plate([[-1.46, 0.185], [-1.9, 0.35], [-1.905, 0.245], [-1.66, 0.165]], z, 0.016, BLACK, SATIN);
        {
            const edge = (u, k, y, o) => { const t = u * 2 - 1, a = Math.abs(t); skin(3.7 * a, t < 0 ? NR - 8.3 : 8.3, o); const e = ss(0.6, 1, a), f = lerp(lerp(0.82, 1, e), 1 + 0.035 * (1 - e), k); return set3(o, 1 + (o[0] - 1) * f, y, o[2] * f); };
            const NU = Q >= 2 ? 32 : 20, LIP = lin('#37383b');
            chassis.surf((u, v, o) => edge(u, v, 0.152, o), NU, 2, LIP, SATIN);
            chassis.surf((u, v, o) => edge(u, v, 0.134, o), NU, 2, LIP, SATIN, true);
            chassis.surf((u, v, o) => edge(u, 1, lerp(0.134, 0.152, v), o), NU, 1, LIP, SATIN, true);
        }

        // ---- What the clear coat and the glass mirror: the sky with its low clouds, a line of forest standing on the
        // horizon and the ground under it (the scene's own environment is the clear sky alone, and too coarse to be
        // seen in a mirror), and the sun itself as a glint.
        const uInCar = uniform(new THREE.Matrix4());      // from the world into the car's own space
        const sunLit = skyLights && skyLights[0] && skyLights[0].colorNode ? skyLights[0].colorNode : atmosphere.uSunColor;
        // The land is a picture of the real one, taken from the middle of the bend (around.js): `around` finds what a mirrored ray meets
        // of it, as if all of it stood on a ball of so many strides across, which is near enough for it to slide along the body as
        // the car goes by. Where the land ends and the sky begins is worked out, not read: that line is as sharp as the screen
        const landT = (kit && kit.around) || (() => { const d = new Uint8Array(16 * 4); for (let i = 0; i < 16; i++) d.set(i < 8 ? [62, 78, 48, 255] : [128, 138, 78, 255], i * 4); const t = new THREE.DataTexture(d, 1, 16); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t; })();
        const lineT = (() => { const q = Uint8Array.from(atob(OUTLINE), (c) => c.charCodeAt(0)), n = q.length, d = new Uint16Array(n); for (let i = 0; i < n; i++) d[i] = THREE.DataUtils.toHalfFloat((q[(i + n - 1) % n] + 2 * q[i] + q[(i + 1) % n]) / 20 * Math.PI / 180); const t = new THREE.DataTexture(d, n, 1, THREE.RedFormat, THREE.HalfFloatType); t.wrapS = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t; })();
        const around = (R) => {
            const FAR = 40, o = positionWorld.sub(vec3(...AT)), off = o.mul(min(float(1), float(FAR * 0.6).div(max(length(o), 0.01)))), b = dot(off, R);
            const d = off.add(R.mul(sqrt(b.mul(b).add(FAR * FAR).sub(dot(off, off))).sub(b))).div(FAR), flat = max(d.x.mul(d.x).add(d.z.mul(d.z)), 1e-3), high = atan(d.y, sqrt(flat));
            const at = vec2(atan(d.z, d.x).div(6.2832), float(0.5).sub(high.div(1.5708))), step2 = (q) => vec2(d.x.mul(q.z).sub(d.z.mul(q.x)).div(flat.mul(6.2832)), q.y.div(sqrt(flat).mul(-1.5708)));
            const gx = step2(dFdx(d)), gy = step2(dFdy(d));
            // (the picture is a third of a degree fine, and a door is so flat a mirror that it shows ten degrees of it: the tops of the trees and
            // the gaps between them are drawn in over it, or the woods would be a bar with a soft edge)
            const tall = (k, u, s) => texture(noiseTex, vec2(at.x.mul(k), u)).grad(gx.mul(vec2(k, 0)).add(vec2(0, 1e-4)), gy.mul(vec2(k, 0)).add(vec2(0, 1e-4)))[s];
            const rows = tall(19, high.mul(0.35), 'r').mul(0.6).add(tall(53, high.mul(0.5).add(0.3), 'g').mul(0.4)), line = texture(lineT, vec2(at.x, 0.5)).level(0).r, over = high.sub(line).sub(rows.sub(0.42).mul(0.2).mul(smoothstep(0.0, 0.05, line))), w = max(fwidth(over).mul(0.8), 0.002);
            const stems = smoothstep(0.3, 0.62, rows).mul(1.25).add(0.3), wood = mix(float(1), stems, smoothstep(-0.12, 0.0, high));
            return { land: texture(landT, at).grad(gx, gy).rgb.mul(1.12).mul(wood), wide: texture(landT, at).grad(gx.add(vec2(0.03, 0)), gy.add(vec2(0, 0.12))).rgb.mul(1.12), open: smoothstep(w.negate(), w, over), dusk: smoothstep(-0.2, 0.25, over) };
        };
        const gloss = (F0, rough, most, normal = normalWorld, lacquer = false) => {
            const V = normalize(cameraPosition.sub(positionWorld)), N = normalize(normal), NdV = saturate(dot(N, V)), R = reflect(V.negate(), N);
            const fres = float(1).sub(NdV).pow(5.0).mul(1 - F0).add(F0).min(lacquer ? 0.34 : 1);        // (a car seen along its deck is still red: past a certain slant the coat gives no more)
            const w = around(R), up = max(R.y, 0.03);
            // (the sky as it is at this moment, clouds and all: the picture of it that the water mirrors)
            const c = mix(w.land, atmosphere.skyMirror(normalize(vec3(R.x, up, R.z)), float(0.5)), w.open);
            // (what the flakes under the coat throw back is red whatever falls on them, a blue sky or a green meadow; and they lie not
            // quite even, so that they show the same world blurred, with a trace of its sharp edges)
            const soft = mix(w.wide, atmosphere.skyMirror(normalize(vec3(R.x, max(R.y, 0.12), R.z)), float(4)), w.dusk), grey = vec3(0.32, 0.5, 0.18), light = dot(c, grey), base = mix(dot(soft, grey), light, lacquer ? 0.72 : 0.5);
            // the sun in it: a small hard highlight, widened where the surface turns faster than a pixel can show
            const peel = texture(noiseTex, positionWorld.xz.add(positionWorld.y.mul(vec2(0.7, 0.4))).mul(0.9)).rgb.sub(0.5).mul(0.012), H = normalize(atmosphere.uSunDir.add(V)), NdH = saturate(dot(normalize(N.add(peel)), H)), dx = dFdx(N), dy = dFdy(N);
            const a2 = min(dot(dx, dx).add(dot(dy, dy)).mul(1.2), 0.2).add(rough ** 4);
            const D = a2.div(NdH.mul(NdH).mul(a2.sub(1)).add(1).pow(2.0).mul(3.1416));
            const glint = min(sunLit.mul(D).mul(float(1).sub(saturate(dot(V, H))).pow(5.0).mul(1 - F0).add(F0)).mul(0.25).div(max(NdV, 0.3)).mul(smoothstep(0.0, 0.08, dot(N, atmosphere.uSunDir))), atmosphere.uSunColor.mul(most));
            // (Red under a blue sky is not mauve: what the open sky adds to it is laid on as a lighter red. A cloud and the sun are white in it, and
            // so are the woods what they are)
            if (lacquer) { const white = smoothstep(0.84, 1.02, c.r.div(max(c.b, 1e-3))); return { fres, shine: mix(c.mul(vec3(1.05, 0.8, 0.72)), mix(vec3(light).mul(vec3(0.95, 0.07, 0.06)), c.mul(vec3(1.0, 0.74, 0.7)), white.mul(0.36)), w.open).mul(fres).add(glint), mirror: c, base, glint }; }
            return { fres, shine: mix(c, vec3(light).mul(saturate(light.mul(1.25)).mul(0.95).add(0.02)).mul(vec3(1.05, 0.86, 0.85)), w.open.mul(0.72)).mul(fres).add(glint), mirror: c, base, glint };
        };
        // ---- paint: a red metallic under that clear coat, and everything that is let into the skin (lamps, grilles,
        // shut lines, the tray underneath) drawn on it by where a point is
        // the light of the two engines under the tail on what is round them (car's own space: see NOZZLE)
        const ION = vec3(0.16, 0.42, 1.0), NOZZLE = NOZ;
        const jetLight = (p, n) => { const to = vec3(NOZZLE[0] - 0.22, NOZZLE[1], NOZZLE[2]).sub(vec3(p.x, p.y, abs(p.z))), d2 = dot(to, to).add(0.012); return saturate(dot(vec3(n.x, n.y, n.z.mul(sign(p.z))), normalize(to)).mul(0.8).add(0.25)).div(d2).mul(0.95); };
        // (and of the four it stands on: each throws its light up under the floor, round the sills and on the tyre next to it. The jet
        // is as long as an arm, so what lights is its upper part, a little below the bell)
        const liftLight = (p, n) => { const to = vec3(sign(p.x).mul(0.57), -0.03, 0.575).sub(vec3(p.x, p.y, abs(p.z))), d2 = dot(to, to).add(0.03); return saturate(dot(vec3(n.x, n.y, n.z.mul(sign(p.z))), normalize(to)).mul(0.65).add(0.35)).div(d2).mul(2.6); };
        const paint = new THREE.MeshStandardNodeMaterial();
        {
            const p = positionGeometry, n = normalGeometry, az = abs(p.z);
            const band = (v, a, b, e = 0.01) => smoothstep(a - e, a + e, v).mul(smoothstep(b + e, b - e, v));
            // a line that goes faint, not ragged, when it is thinner than a pixel
            const line = (d, w) => { const aa = max(fwidth(d), 1e-5); return saturate(float(w).sub(abs(d)).div(aa).add(0.5)).mul(saturate(float(2 * w).div(aa))); };
            const down = smoothstep(-0.5, -0.8, n.y), aft = smoothstep(-0.1, -0.45, n.x), fore = smoothstep(0.3, 0.5, n.x), up = smoothstep(0.25, 0.5, n.y), flank = smoothstep(0.66, 0.7, az);
            // underneath: trays of bare metal screwed on side by side, the battery's pressed cover in the middle, and at
            // its corners four small ion engines, each a ring of light round a dark pole, that hold the car up
            const floor = down.mul(smoothstep(0.45, 0.4, p.y));
            const fq = vec2(abs(p.x.sub(0.03)).sub(0.72), az.sub(0.33)), coverD = length(max(fq, 0.0)).add(min(max(fq.x, fq.y), 0.0)).sub(0.03);
            const boltD = min(length(vec2(abs(p.x.sub(0.03)).sub(0.79).abs().sub(0.022), fract(p.z.div(0.13)).sub(0.5).mul(0.13))), length(vec2(az.sub(0.74), fract(p.x.div(0.17)).sub(0.5).mul(0.17))));
            const bolt = smoothstep(0.0105, 0.0085, boltD).mul(floor), boltRim = smoothstep(0.018, 0.011, boltD).mul(floor);
            const eq = vec2(abs(p.x.sub(0.03)).sub(0.56), az.sub(0.575)), ed = length(eq), flange = smoothstep(0.137, 0.134, ed).mul(floor), bore = smoothstep(0.1, 0.096, ed).mul(smoothstep(0.04, 0.044, ed)).mul(floor);
            const ion = exp(ed.sub(0.07).div(0.0135).pow2().negate()).mul(floor), screws = smoothstep(0.007, 0.005, length(vec2(ed.sub(0.118), fract(atan(eq.y, eq.x).mul(8 / 6.2832)).sub(0.5).mul(0.0927)))).mul(floor), spill = exp(max(ed.sub(0.1), 0).mul(-15.0)).mul(floor);
            const trayLines = max(max(line(abs(p.x.sub(0.03)).sub(0.79), 0.004), line(p.x.sub(0.03), 0.003).mul(step(0.45, az))), line(ed.sub(0.137), 0.003)).mul(floor);
            // the dark along everything that stands out from the floor, and at the mouths of the wheel wells: skylight does not get in there
            const lee = (d, w, k) => float(1).sub(exp(max(d, 0).div(w).negate()).mul(k)), bay = length(vec2(abs(p.x).sub(1.22), max(az.sub(0.5), 0).mul(0.6)));
            const under = lee(coverD, 0.045, 0.7).mul(lee(ed.sub(0.137), 0.03, 0.6)).mul(lee(abs(az.sub(0.43)).sub(0.03).add(step(abs(abs(p.x).sub(1.2)).sub(0.36), 0).oneMinus()), 0.03, 0.55)).mul(lee(bay.sub(0.33), 0.06, 0.35)).mul(lee(abs(p.x.add(1.2)).sub(0.12).add(smoothstep(0.26, 0.34, az)), 0.05, 0.6));
            // what the road has thrown up at it, thickest behind the wheels
            const mudN = texture(noiseTex, vec2(p.x.mul(0.35), p.z.mul(1.3))), mudF = texture(noiseTex, p.xz.mul(2.7)).g, mud = smoothstep(0.42, 0.75, mudN.r.mul(0.6).add(mudF.mul(0.35)).add(exp(az.sub(0.62).div(0.16).pow2().negate()).mul(0.12)));
            // the sills, rising into a valance under the tail; the mouth under the nose; the intake in each flank
            const sill = smoothstep(0.012, -0.012, p.y.sub(smoothstep(-1.4, -1.92, p.x).mul(0.2).add(0.215)));
            const mouth = fore.mul(smoothstep(1.0, 0.86, pow(az.div(0.52), 4.0).add(pow(abs(p.y.sub(0.272)).div(0.062), 4.0))));
            // (the vent is a duct a hand deep: its rear wall is the body's own metal and catches the light, three vanes stand across
            // it just inside, and further in it is dark. What is seen through its mouth is found along the line of sight)
            const V0 = normalize(cameraPosition.sub(positionWorld)), Vl = normalize(vec4(V0, 0).mul(modelWorldMatrix).xyz), inward = max(Vl.z.mul(sign(p.z)), 0.25);
            const vx = p.x.add(p.y.sub(0.48).mul(0.16)), intake = smoothstep(0.004, -0.004, length(max(abs(vec2(vx.add(0.702), p.y.sub(0.48))).sub(vec2(0.032, 0.132)), 0)).sub(0.018)).mul(flank);
            const ductX = vx.sub(Vl.x.div(inward).mul(0.1)), wallAt = saturate(vx.add(0.752).div(max(Vl.x.div(inward).mul(0.1), 1e-3))), duct = smoothstep(-0.75, -0.756, ductX).mul(exp(wallAt.mul(-2.6)));
            const vane = abs(fract(p.y.sub(Vl.y.div(inward).mul(0.022)).div(0.066)).sub(0.5)), vanes = smoothstep(0.36, 0.42, vane);
            // head lamps: a slim leaf of dark glass along each wing, a line of light down it and three small lamps
            const hx = p.x.sub(1.66), hz = az.sub(0.615), hu = hx.mul(0.866).sub(hz.mul(0.5)), hv = hx.mul(0.5).add(hz.mul(0.866));
            const hq = hu.div(0.26), leaf = float(1).sub(hq.mul(hq)).max(0.0);       // (squared by hand: `pow` of a negative number has no defined answer in a shader)
            const lamp = smoothstep(1.0, 0.95, abs(hv).div(leaf.mul(0.084).add(1e-4))).mul(smoothstep(0.26, 0.25, abs(hu))).mul(smoothstep(0.42, 0.46, p.y)).mul(smoothstep(0.0, 0.12, n.y));
            // (what is in the lamp lies four fingers under its glass, and shifts against the rim of it as the car goes by: two lenses
            // in their barrels, a step of the bright housing below them; the line of light runs just under the glass)
            const inLamp = (d) => { const q = p.sub(Vl.mul(float(d).div(max(dot(Vl, n), 0.3)))), x = q.x.sub(1.66), z = abs(q.z).sub(0.615); return vec2(x.mul(0.866).sub(z.mul(0.5)), x.mul(0.5).add(z.mul(0.866))); };
            const h1 = inLamp(0.012), h2 = inLamp(0.05), brow = line(h1.y.add(leaf.mul(0.036)), 0.009).mul(smoothstep(0.235, 0.2, abs(hu))).mul(lamp);
            const dots = min(length(h2.sub(vec2(0.085, 0.018))), length(h2.sub(vec2(-0.015, 0.018))));
            const ring = band(dots, 0.032, 0.041, 0.003).mul(lamp), beam = smoothstep(0.02, 0.004, dots).mul(lamp), lens = smoothstep(0.032, 0.029, dots).mul(lamp), house = smoothstep(-0.02, 0.05, h2.y).mul(smoothstep(0.041, 0.047, dots)).mul(lamp), bezel = band(abs(hv).div(leaf.mul(0.072).add(1e-4)), 0.86, 1.06, 0.03).mul(smoothstep(0.27, 0.25, abs(hu))).mul(smoothstep(0.42, 0.46, p.y)).mul(smoothstep(0.0, 0.12, n.y));
            // (and a dash of light either side of the mouth, which is what shows of its face from below)
            const dash = fore.mul(band(az, 0.57, 0.7, 0.008)).mul(band(p.y, 0.266, 0.284, 0.004));
            // the tail lamp: one strip of red across the back and a little way round each corner
            const lensR = band(p.y, 0.665, 0.785, 0.006).mul(aft).mul(smoothstep(-1.55, -1.62, p.x));
            const bar = band(p.y, 0.712, 0.745, 0.006).mul(lensR);
            // (under it, across the whole back, the bumper: a step with a shadow under it. A plate in a recess of its own above that, and a
            // black valance with fins below)
            const back = aft.mul(smoothstep(-1.72, -1.78, p.x)), step_ = p.y.sub(0.475), bumper = line(step_, 0.0075).mul(smoothstep(-0.05, -0.35, n.x)).mul(smoothstep(-1.62, -1.66, p.x)), lip = exp(max(step_.negate(), 0).mul(-26.0)).mul(step(step_, 0)).mul(back);
            const plateD = max(az.sub(0.2), abs(p.y.sub(0.565)).sub(0.05)), niche = smoothstep(0.03, 0.022, plateD).mul(back), plate = smoothstep(0.004, -0.004, plateD).mul(back);
            const cell = p.z.add(0.165).div(0.0412), glyph = plate.mul(step(abs(p.y.sub(0.562)), 0.03)).mul(step(abs(p.z), 0.165)).mul(step(abs(fract(cell).sub(0.5)), 0.33)).mul(smoothstep(0.4, 0.46, texture(noiseTex, vec2(cell.floor().mul(0.137).add(fract(cell).mul(0.12)), p.y.mul(2.6))).r)).mul(step(abs(cell.floor().sub(3.0)), 0.1).oneMinus());
            const fog = aft.mul(band(az, -0.1, 0.035, 0.004)).mul(band(p.y, 0.33, 0.4, 0.006)).mul(smoothstep(-1.8, -1.85, p.x));
            // shut lines: the doors, the bonnet, the lid over the tail
            const doorF = p.x.sub(0.43).sub(p.y.sub(0.5).mul(0.07)), doorR = p.x.add(0.57).add(p.y.sub(0.5).mul(0.1));
            const door = max(max(line(doorF, 0.0075), line(doorR, 0.0075)).mul(smoothstep(0.255, 0.265, p.y)), line(p.y.sub(0.262), 0.004).mul(smoothstep(0.0, 0.01, doorF.negate())).mul(smoothstep(0.0, 0.01, doorR))).mul(flank);
            const bonnet = line(pow(pow(abs(p.x.sub(1.14)).div(0.6), 4.0).add(pow(az.div(p.x.sub(0.54).mul(-0.13).add(0.58)), 4.0)), 0.25).sub(1.0).mul(0.52), 0.0062).mul(up).mul(smoothstep(0.52, 0.56, p.x));
            const lid = line(pow(pow(abs(p.x.add(1.42)).div(0.4), 4.0).add(pow(az.div(0.6), 4.0)), 0.25).sub(1.0).mul(0.5), 0.007).mul(up);
            // the handle: a bar of satin metal flush in a shallow cup, just under the shoulder at the rear edge of the door
            const hd = (w, r, up) => length(vec2(max(abs(p.x.add(0.425)).sub(w), 0), p.y.sub(0.612).sub(up).sub(p.x.add(0.425).mul(0.03)))).sub(r), cup = smoothstep(0.003, -0.003, hd(0.07, 0.02, 0)).mul(flank), grip = smoothstep(0.002, -0.002, hd(0.066, 0.009, 0.005)).mul(flank);
            const edges = max(line(doorF.sub(0.0115), 0.003), line(doorR.add(0.0115), 0.003)).mul(smoothstep(0.255, 0.265, p.y)).mul(flank), lines = saturate(max(max(max(max(door, bonnet), lid), bumper), bezel.mul(0.8)));
            const plastic = saturate(max(sill, max(mouth, intake))).mul(float(1).sub(floor)), dark = saturate(plastic.add(floor)), coat = float(1).sub(dark);
            const slats = smoothstep(-0.2, 0.5, sin(p.y.mul(6.2832 / 0.03))).mul(smoothstep(0.33, 0.24, p.y));
            const gl = gloss(0.06, 0.07, 34, modelWorldMatrix.mul(vec4(attribute('flow', 'vec3'), 0)).xyz, true);
            // (the flakes in it are too small to be seen one by one; the paint is darker where it is seen along itself than square on)
            const N0 = normalize(normalWorld), face = saturate(dot(N0, V0));
            const grit = texture(noiseTex, vec2(p.x.add(p.y.mul(0.31)), p.z.sub(p.y.mul(0.87))).mul(9.0)).rgb.sub(0.5), near = smoothstep(0.012, 0.002, fwidth(p.x).add(fwidth(p.y)).add(fwidth(p.z)));
            let c = mix(col('#1c0106'), col('#56040d'), face.mul(face)).mul(grit.x.mul(near).mul(0.5).add(1));
            c = mix(c, vec3(0.02, 0.001, 0.0015), lensR); c = mix(c, vec3(0.006), niche); c = mix(c, vec3(0.62, 0.61, 0.56).mul(glyph.mul(0.92).oneMinus()), plate); c = c.mul(lip.mul(0.6).oneMinus());
            c = mix(c, vec3(0.003).add(vec3(0.07, 0.074, 0.08).mul(house)).mul(lens.oneMinus()).add(vec3(0.03, 0.035, 0.05).mul(lens)), lamp);
            c = mix(c, vec3(0.6, 0.62, 0.65), ring);
            // (a shut line is a gap a finger deep, all but black, and the edge of the panel behind it catches the light)
            c = mix(c, vec3(0.0015), max(lines, cup.mul(0.85))); c = mix(c, vec3(0.42, 0.43, 0.45), grip);
            c = c.mul(float(1).sub(gl.fres));                                              // what the coat throws back never reaches the paint
            c = mix(c, mix(vec3(0.014), mix(vec3(0.002), vec3(0.05), slats), mouth), plastic);
            c = mix(c, vec3(0.0025).add(vec3(0.16, 0.006, 0.012).mul(duct)).add(vec3(0.05, 0.052, 0.056).mul(vanes)), intake);
            const tunnel = smoothstep(-1.28, -1.4, p.x);
            let tray = mix(vec3(0.15, 0.154, 0.16), vec3(0.24, 0.245, 0.25), flange).mul(mudF.mul(0.35).add(0.8));
            tray = mix(tray, vec3(0.012), max(trayLines, max(boltRim.sub(bolt), bore)).mul(0.9)); tray = mix(tray, vec3(0.4), max(bolt, screws)); tray = mix(mix(tray, vec3(0.13, 0.095, 0.062), mud.mul(bore.oneMinus()).mul(0.85)), vec3(0.03), tunnel).mul(under).mul(mix(vec3(1), vec3(0.8, 0.94, 0.62), saturate(normalWorld.y.negate())));
            // (oil, blown back in streaks from where the drive unit sits)
            tray = mix(tray, vec3(0.009, 0.008, 0.007), smoothstep(-0.75, -1.2, p.x).mul(smoothstep(0.5, 0.64, mudN.g.mul(0.7).add(mudF.mul(0.3)))).mul(0.8));
            c = mix(c, tray, floor);
            paint.colorNode = c; paint.envMap = atmosphere.env.tex; paint.envMapIntensity = 0.05;      // (the coat has a mirror of its own: this is what the flakes gather. Without a map of its own a material takes the scene's strength, whatever is written here)
            paint.roughnessNode = mix(mix(mix(float(0.31), float(0.2), max(lamp, lensR)), float(0.62), plastic), mix(mix(float(0.48), float(0.9), mud), float(0.9), tunnel), floor);
            paint.metalnessNode = mix(mix(mix(float(0.62), float(0.9), lamp), intake.mul(0.3), plastic), mix(mix(float(0.45), float(0.05), mud), float(0.0), tunnel), floor);
            paint.normalNode = reliefNormal(bolt.mul(0.004).sub(lines.mul(0.004)).sub(cup.sub(grip).mul(0.006)).mul(max(floor, coat)));
            paint.emissiveNode = vec3(0.92, 0.96, 1.0).mul(beam.mul(5.0).add(brow.mul(3.4)).add(dash.mul(2.6))).add(vec3(1.0, 0.014, 0.01).mul(bar.mul(2.3).add(fog.mul(1.6)))).add(ION.mul(ion.mul(7.0).add(spill.mul(tray).mul(2.6)))).add(vec3(1.0, 0.34, 0.08).mul(smoothstep(0.012, 0.004, ed)).mul(floor).mul(2.0)).add(ION.mul(jetLight(p, n).add(liftLight(p, n))).mul(c.add(0.03))).add(gl.shine.mul(lamp.mul(0.62).oneMinus()).add(gl.base.mul(mix(vec3(0.95, 0.012, 0.014), vec3(0.8, 0.01, 0.012), gl.fres)).mul(max(max(lines, cup), max(max(lensR, niche), lamp)).mul(0.97).oneMinus())).mul(coat).mul(lines.mul(0.96).oneMinus())).add(gl.base.mul(vec3(0.5, 0.05, 0.05)).mul(edges).mul(coat)).add(gl.mirror.mul(grip).mul(0.35)).add(gl.mirror.mul(gl.fres.mul(0.5).add(0.05)).mul(floor).mul(under).mul(mud.mul(0.8).oneMinus()));
        }
        add(new THREE.Mesh(shell.build(), paint), g);
        // everything that is not paint or glass: one material, told what it is at every corner
        const parts = new THREE.MeshStandardNodeMaterial();
        { const t = attribute('tint', 'vec3'), k = attribute('pbr', 'vec3'); 
            // a tyre (its glow is written as less than nothing): blocks of tread with grooves between them, fine ribs
            // round its wall, and the dust of the trail in all of it
            const p = positionGeometry, tyre = step(k.z, -0.5), r = length(p.xy), a = atan(p.y, p.x), crown = smoothstep(0.302, 0.309, r).mul(tyre);
            const seen = smoothstep(0.02, 0.006, fwidth(a).min(fwidth(p.z).add(0.004))), gz = min(min(abs(p.z), abs(abs(p.z).sub(0.036))), abs(abs(p.z).sub(0.068))), groove = smoothstep(0.0052, 0.0036, gz);
            const lug = abs(fract(a.mul(56 / 6.2832).add(abs(p.z).mul(9.0)).add(step(0.036, abs(p.z)).mul(0.5))).sub(0.5)), sipe = smoothstep(0.44, 0.47, lug).mul(step(0.006, abs(p.z))), cut = max(groove, sipe.mul(0.8)).mul(crown);
            const ribs = sin(r.mul(900)).mul(smoothstep(0.236, 0.24, r)).mul(smoothstep(0.288, 0.284, r)).mul(smoothstep(0.0015, 0.0006, fwidth(r))).mul(tyre);
            const dusty = texture(noiseTex, vec2(a.mul(0.48), r.mul(3.0).add(p.z.mul(2.0)))).g.mul(tyre);
            parts.colorNode = mix(t.mul(cut.mul(0.75).oneMinus()), vec3(0.15, 0.112, 0.074), smoothstep(0.35, 0.8, dusty).mul(0.12).add(tyre.mul(0.03)).mul(cut.mul(0.5).oneMinus()));
            // (a wheel stands in its arch: the upper part of it sees hardly any sky)
            const inCar = uInCar.mul(vec4(positionWorld, 1)).xyz, turnedIn = normalize(uInCar.mul(vec4(normalWorld, 0)).xyz), wheel = step(0.7, abs(inCar.x)).mul(step(length(vec2(abs(inCar.x).sub(1.22), inCar.y.sub(0.337))), 0.37)).mul(step(0.55, abs(inCar.z)));
            const roofed = wheel.mul(smoothstep(0.42, 0.62, inCar.y).mul(smoothstep(0.93, 0.8, abs(inCar.z)).mul(0.35).add(0.5)));
            parts.colorNode = parts.colorNode.mul(roofed.oneMinus());
            // (what is bright metal mirrors the same woods and sky as the paint does: a wheel is dark where it looks at the trees)
            const gm = gloss(0.5, 0.2, 1.2), chrome = smoothstep(0.6, 1.0, k.y).mul(smoothstep(0.5, 0.25, k.x));
            // leather is stitched in flutes and worn pale along them; cloth hangs in creases, grey in their folds
            const hide = step(k.z, -0.1).mul(step(-0.3, k.z)), cloth = step(k.z, -0.3).mul(step(-0.5, k.z)), sit = abs(p.z).sub(0.37), flute = abs(fract(sit.div(0.098).add(0.5)).sub(0.5)).mul(smoothstep(0.16, 0.14, abs(sit))).mul(smoothstep(0.03, 0.012, fwidth(sit))).mul(hide), soft = texture(noiseTex, vec2(p.x.add(p.z.mul(0.7)).mul(0.7), p.y.sub(p.z.mul(0.4)).mul(1.0))), fold = abs(soft.r.sub(0.5)).mul(5).min(1);
            parts.colorNode = parts.colorNode.mul(mix(float(1), smoothstep(0.5, 0.44, flute).mul(0.5).add(0.5).mul(soft.g.mul(0.3).add(0.82)), hide)).mul(mix(vec3(1), vec3(0.5, 0.51, 0.55).add(fold.mul(0.5)).mul(soft.b.mul(0.25).add(0.86)), cloth));
            // what hangs under the floor is as dirty as a road leaves it: dust baked on, oil run back from the drive unit, and
            // deep shade wherever one thing sits on another. What light there is comes up off the grass, and is green
            const low = step(k.z, -0.02).mul(step(-0.1, k.z)), grimeN = texture(noiseTex, vec2(p.x.mul(0.55), p.z.mul(1.7))), grimeF = texture(noiseTex, p.xz.mul(3.1)).g, oil = smoothstep(-0.7, -1.3, p.x).mul(smoothstep(0.5, 0.62, grimeN.g.mul(0.7).add(grimeF.mul(0.3)))).mul(low), dirt = smoothstep(0.36, 0.72, grimeN.r.mul(0.6).add(grimeF.mul(0.42))).mul(low);
            const crease = mix(float(1), smoothstep(0.15, 0.085, p.y).mul(0.72).add(0.28), low), below = saturate(normalWorld.y.negate());
            parts.colorNode = mix(mix(parts.colorNode, vec3(0.12, 0.092, 0.06), dirt.mul(0.75)), vec3(0.011, 0.01, 0.009), oil.mul(0.85)).mul(crease).mul(mix(vec3(1), vec3(0.8, 0.94, 0.62), below.mul(tyre.oneMinus())));
            parts.roughnessNode = mix(mix(k.x, float(0.92), dirt), float(0.3), oil); parts.metalnessNode = k.y.mul(max(dirt, oil).mul(0.9).oneMinus()); parts.colorNode = parts.colorNode.mul(chrome.mul(0.72).oneMinus());
            parts.normalNode = reliefNormal(cut.mul(-0.006).add(ribs.mul(0.0007)).add(flute.mul(flute).mul(-0.055)).add(fold.mul(cloth).mul(0.02)), max(max(seen, 0.35), cloth.add(hide)));
            parts.emissiveNode = t.mul(max(k.z, 0)).add(ION.mul(liftLight(inCar, turnedIn)).mul(parts.colorNode.add(0.03))).add(gm.mirror.mul(t).mul(chrome).mul(0.75).mul(roofed.oneMinus())).add(gm.glint.mul(chrome).mul(0.5)).add(gm.mirror.mul(smoothstep(0.24, 0.18, k.x)).mul(step(k.y, 0.01)).mul(step(0.01, k.x)).mul(gm.fres.sub(0.5).max(0).mul(1.6).add(0.05))).add(ION.mul(jetLight(p, normalGeometry)).mul(t.add(0.01)).mul(tyre.oneMinus()).mul(step(p.x, -0.9))); }
        add(new THREE.Mesh(chassis.build(), parts), g);
        // the glass: tinted, darker along its top; what is behind it shows through square on, and the sky lies on it
        // seen along it (its light is added to what is behind, which the tint has dimmed)
        {
            const pane = bag();
            pane.surf((u, v, o) => { const a = u * 2 - 1; return screenAt(a, v * screenTop(a), o); }, Q >= 2 ? 20 : 12, Q >= 2 ? 6 : 4, NONE, NONE, true);
            const glass = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
            // (and along its foot the black band a screen is bonded by, which also hides where it meets the body)
            const gl = gloss(0.08, 0.1, 0.6), frit = smoothstep(0.83, 0.812, positionGeometry.y), through = mix(float(0.62), float(0.3), smoothstep(1.02, 1.13, positionGeometry.y)).mul(float(1).sub(frit));
            glass.colorNode = gl.shine.add(vec3(0.012, 0.02, 0.024).mul(daylight).mul(float(1).sub(frit)));
            glass.opacityNode = float(1).sub(through.mul(float(1).sub(gl.fres))); thins(glass, 230, 370);
            const m = new THREE.Mesh(pane.build(), glass); m.renderOrder = 20; add(m, g, false);
        }

        // (from the air it is a red speck that crawls: it is gone before it is that small, see far.js)
        thins(paint, 230, 370); thins(parts, 230, 370);
        // ---- a wheel: tyre, rim, ten spokes, a disc behind them. Its outer face looks along +z.
        const wheelGeo = (() => {
            const b = bag(), SEG = [18, 22, 26, 28][Q], R = 0.32, HW = 0.108, RR = 0.214, up = new THREE.Matrix4().makeRotationX(Math.PI / 2);
            const lathe = (pts, seg = SEG) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
            const RIM = lin('#c9ccd0'), SIDE = lin('#3b3d41'), rubber = lin('#18181a'), iron = lin('#46484c');
            const wall = [[RR + 0.004, -HW + 0.03], [RR + 0.006, -HW + 0.006], [RR + 0.03, -HW - 0.002], [RR + 0.06, -HW - 0.006], [R - 0.045, -HW - 0.002], [R - 0.016, -HW + 0.014], [R - 0.003, -HW + 0.04], [R, -HW * 0.45]];
            b.put(lathe(wall.concat([[R + 0.001, 0]], wall.slice().reverse().map(([r, y]) => [r, -y]))), up, rubber, [0.86, 0, -1]);
            b.put(lathe([[RR + 0.012, HW - 0.03], [RR + 0.014, HW - 0.006], [RR + 0.006, HW + 0.002], [RR - 0.006, HW - 0.004], [RR - 0.012, HW - 0.024]]), up, ALLOY, [0.28, 1, 0]);
            // (the barrel behind the spokes is black with the dust of the brakes, and so is the disc but for the ring the pads run on:
            // what lies between two spokes is dark)
            b.put(lathe([[RR - 0.012, HW - 0.024], [RR - 0.02, HW - 0.05], [RR - 0.026, 0], [RR - 0.026, -HW + 0.02], [RR - 0.01, -HW + 0.004]]), up, lin('#1d1e20'), [0.6, 0.3, 0]);
            const ZH = HW - 0.046, r0 = 0.05, r1 = RR - 0.014;
            for (let k = 0; k < 10; k++) {
                const th = (Math.floor(k / 2) / 5 + (k % 2 ? 0.026 : -0.026)) * 6.2832, cx = Math.cos(th), sx = Math.sin(th);
                const rail = (u, side, back, out) => { const r = lerp(r0, r1, u), w = lerp(0.036, 0.03, u) + 0.014 * u ** 6, z = lerp(HW - 0.05, HW - 0.018, u ** 1.7) - back * lerp(0.04, 0.02, u); return set3(out, cx * r - (sx * side * w) / 2, sx * r + (cx * side * w) / 2, z); };
                b.surf((u, v, out) => rail(u, v * 2 - 1, 0, out), 4, 1, RIM, [0.26, 1, 0]);
                b.surf((u, v, out) => rail(u, 1, v, out), 4, 1, SIDE, [0.5, 0.6, 0]);
                b.surf((u, v, out) => rail(u, -1, v, out), 4, 1, SIDE, [0.5, 0.6, 0], true);
            }
            b.put(lathe([[0.07, ZH - 0.035], [0.068, ZH - 0.004], [0.06, ZH], [0.03, ZH + 0.006], [0, ZH + 0.008]], 20), up, ALLOY, [0.26, 1, 0]);
            if (Q >= 2) for (let k = 0; k < 5; k++) { const th = (k / 5) * 6.2832 + 0.3; b.put(new THREE.CylinderGeometry(0.008, 0.008, 0.014, 6), at(Math.cos(th) * 0.042, Math.sin(th) * 0.042, ZH + 0.008, Math.PI / 2), STEEL, [0.4, 1, 0]); }
            const ZD = HW - 0.09;
            b.put(lathe([[0.176, ZD - 0.014], [0.176, ZD - 0.0005], [0.1755, ZD], [0.09, ZD], [0.075, ZD + 0.02]], SEG), up, lin('#4f5257'), [0.45, 0.7, 0]);
            // (the ring the pads have run on is bright, and drilled; the bell in its middle is not)
            if (Q >= 1) for (let k = 0; k < 24; k++) { const th = (k / 24) * 6.2832, r = k % 2 ? 0.118 : 0.15; b.put(new THREE.CircleGeometry(0.0062, 6), at(Math.cos(th) * r, Math.sin(th) * r, ZD + 0.0012), VOID, HOLE); }
            b.put(lathe([[0.092, ZD + 0.001], [0.088, ZD + 0.012], [0.06, ZD + 0.014]], 16), up, iron, [0.6, 0.4, 0]);
            // (and a shield behind the disc, so that the wheel is closed when it is seen from under the car)
            b.put(lathe([[0, ZD - 0.03], [0.186, ZD - 0.03], [0.186, ZD - 0.018], [0, ZD - 0.018]], 16), up, BLACK, [0.7, 0.3, 0]);
            return b.build();
        })();
        const wheels = [];
        for (const [wx, wz, wy, k, kw] of [[1.22, 0.742, 0.33, 1.03, 1], [1.22, -0.742, 0.33, 1.03, 1], [-1.22, 0.766, 0.345, 1.078, 1.16], [-1.22, -0.766, 0.345, 1.078, 1.16]]) {
            const w = new THREE.Group(); w.position.set(wx, wy, wz); g.add(w);
            const m = add(new THREE.Mesh(wheelGeo, parts), w); m.scale.set(k, k, kw); if (wz < 0) m.rotation.x = Math.PI;
            wheels.push(w);
        }
        // ---- what comes out of the engines: a jet of ionised gas. Seen from the side it is a flame: a white-hot core that
        // draws out to a point, a blue sheath round it that swells just behind the bell, tapers and is torn off, and it is
        // never the same length twice. Each is one strip that turns about its own axis to face the lens. Looked at from in
        // front a jet is a round thing and a strip cannot be one: each has a second quad, a disc that faces the lens, which
        // takes over as the nozzle turns this way. The four that hold the car up are half as long
        {
            const jets = [], J = 12, quadG = new THREE.PlaneGeometry(2, 1, 1, 1).translate(0, 0.5, 0), jg = new THREE.InstancedBufferGeometry(); jg.index = quadG.index; jg.setAttribute('position', quadG.attributes.position); jg.setAttribute('uv', quadG.attributes.uv);
            for (const disc of [0, 1]) {
                for (const sd of [1, -1]) jets.push([NOZ[0] - 0.055, NOZ[1], sd * NOZ[2], 0, 2.5, disc ? 0.34 : 0.2, 1, disc]);
                for (const sx of [1, -1]) for (const sz of [1, -1]) jets.push([0.03 + sx * 0.56, 0.13, sz * 0.575, 1, disc ? 0.5 : 0.95, disc ? 0.3 : 0.25, disc ? 0.7 : 0.85, disc]);
            }
            const jA = new Float32Array(J * 4), jB = new Float32Array(J * 4); jets.forEach((j, i) => { jA.set(j.slice(0, 4), i * 4); jB.set([j[4], j[5], j[6], (i % 6) * 0.37 + j[7] * 10], i * 4); });
            jg.setAttribute('jA', new THREE.InstancedBufferAttribute(jA, 4)); jg.setAttribute('jB', new THREE.InstancedBufferAttribute(jB, 4)); jg.instanceCount = J;
            const a = attribute('jA', 'vec4'), b = attribute('jB', 'vec4'), axis = mix(vec3(-1, 0, 0), vec3(0, -1, 0), a.w), disc = step(5, b.w);
            const from = modelWorldMatrix.mul(vec4(a.xyz, 1)).xyz, dir = normalize(modelWorldMatrix.mul(vec4(axis, 0)).xyz), s1 = positionGeometry.y, mid = from.add(dir.mul(s1.mul(b.x).mul(SCALE)));
            const eye = normalize(cameraPosition.sub(mid)), side = normalize(cross(dir, eye).add(vec3(0, 1e-5, 0))), to = normalize(cameraPosition.sub(from)), flat = normalize(cross(vec3(0, 1, 0), to)), lift = cross(to, flat), turned = dot(dir, to);
            const strip = mid.add(side.mul(positionGeometry.x.mul(b.y).mul(SCALE))), round = from.add(dir.mul(0.05)).add(to.mul(0.3)).add(flat.mul(positionGeometry.x).add(lift.mul(s1.sub(0.5).mul(2))).mul(b.y.mul(SCALE)));
            const jm = new THREE.NodeMaterial(); jm.transparent = true; jm.depthWrite = false; jm.side = THREE.DoubleSide; jm.forceSinglePass = true; jm.blending = THREE.AdditiveBlending; jm.fog = false;
            // (it is light laid over the picture, but the picture under it is gathered over many frames, and a jet is gone from there long
            // before: so it turns the fourth channel to below nought, which marks that place as such, see temporal.js)
            if (quality.taa) { jm.blending = THREE.CustomBlending; jm.blendSrc = jm.blendDst = THREE.OneFactor; jm.blendSrcAlpha = THREE.ZeroFactor; jm.blendDstAlpha = THREE.OneMinusSrcAlphaFactor; }
            jm.vertexNode = cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(mix(strip, round, disc), 1));
            const sideOn = mix(smoothstep(0.98, 0.75, abs(turned)), smoothstep(0.75, 0.25, abs(turned)), a.w);
            const gain = varying(b.z.mul(mix(sideOn, smoothstep(0.1, 0.85, turned), disc))), away = varying(smoothstep(370, 230, length(cameraPosition.sub(from)))), sd = varying(b.w), lng = varying(b.x);
            jm.fragmentNode = Fn(() => {
                const x = uv().x.sub(0.5).mul(2), t = time, m = uv().y.mul(lng);
                // (its unevenness is that of a gas, all soft: the finest grain of the noise would tear it into crumbs)
                const n1 = texture(noiseTex, vec2(m.mul(0.21).sub(t.mul(1.7)), x.mul(0.1).add(sd))).level(3).r.sub(0.5), n2 = texture(noiseTex, vec2(m.mul(0.55).sub(t.mul(2.9)), x.mul(0.34).add(sd.mul(3)))).level(2).g.sub(0.5);
                const pant = texture(noiseTex, vec2(t.mul(0.83).add(sd), sd)).b.mul(0.4).add(0.78);          // how far it reaches at this moment
                // A white-hot core that leaves the bell as wide as the bell's throat and thins evenly to nothing, and round it burning gas
                // that spreads as it goes and is torn along its edge, more the further it has come. Neither has a rim: a line round it,
                // or knots of light strung along its middle, and it is a glass tube with beads in it
                const s = uv().y.div(pant), r = abs(x.add(n1.mul(s).mul(0.42))), leave = smoothstep(-0.01, 0.05, s).mul(0.55).add(0.45);
                const thin = r.div(float(0.2).mul(saturate(s.mul(1.15).oneMinus()).pow(0.7)).add(0.012)), core = exp(thin.mul(thin).negate()).mul(exp(s.mul(-6.5))).mul(smoothstep(0.85, 0.25, s));
                const ragged = r.add(n2.mul(s.mul(0.55).add(0.06))).max(0).div(s.mul(0.24).add(0.235)), gas = exp(ragged.mul(ragged).mul(-1.7)).mul(exp(s.mul(-3.6))).mul(smoothstep(1.0, 0.3, s)).mul(n2.mul(1.1).add(1));
                const c = mix(vec3(0.13, 0.36, 1.0), vec3(0.2, 0.2, 0.85), smoothstep(0.1, 0.7, s)).mul(gas).mul(1.35).add(mix(vec3(0.95, 0.97, 1.0), vec3(0.16, 0.4, 1.0), smoothstep(0.02, 0.3, s)).mul(core).mul(7.5)).mul(leave).mul(smoothstep(1.0, 0.75, abs(x)));
                // and end on: a hot heart, the ring of the bell's mouth, a glow about it
                const q = length(uv().sub(0.5).mul(2)), glow = vec3(0.7, 0.86, 1.0).mul(exp(q.mul(q).mul(-46))).mul(6).add(vec3(0.1, 0.3, 1.0).mul(exp(q.mul(q).mul(-9)).mul(1.5).add(exp(q.mul(-3.6)).mul(0.35)))).mul(smoothstep(1.0, 0.6, q));
                const shine = mix(c, glow, step(5, sd)).mul(gain).mul(away).mul(sin(t.mul(61).add(sd.mul(20))).mul(0.07).add(pant.mul(0.5)).add(0.42));
                return vec4(shine, quality.taa ? saturate(shine.b.mul(3)).mul(2) : float(1));
            })();
            const jet = new THREE.Mesh(jg, jm); jet.frustumCulled = false; jet.renderOrder = 23; jet.name = 'jets'; g.add(jet);
        }
        // the dust its engines blow off the trail when it comes in low
        const kick = sprites({ count: quality.post >= 2 ? 150 : 70, life: 2.9, accel: [0, 0.12, 0], size0: 0.7, size1: 3.8, tint: '#a39a8c', opacity: 0.13, order: 18 });
        let blown = 0;
        // the loop it flies, given as [ahead, to the right, above the eye] of this stop's camera
        // (A lap it can be watched all the way round, on a wide screen with the page's panel on its left as on an upright
        // one with the panel below: long and narrow, straight ahead. It comes down towards the lens, takes the bend in
        // front of it at the height of the eye, slowly, and goes back up the valley)
        const ctrl = [[59, -3.7, 10], [58.7, 6.2, 8.7], [50, 10.3, 7], [32.2, 1.1, 1.5], [20.7, -0.1, 0.2], [21.4, -4.7, 0.2], [35.3, -2.6, 3.2], [51.7, -8.2, 7.1]];
        const pts = ctrl.map(([f, r, h]) => { const q = pl.at(f, r); return [q.x, Math.max(ground(q.x, q.z) + 2.1, pl.cam[1] + h), q.z]; });
        const N = 720, tab = new Float32Array(N + 1), a = [0, 0, 0], b = [0, 0, 0];
        loopAt(pts, 0, a);
        for (let i = 1; i <= N; i++) {
            loopAt(pts, (i / N) * pts.length, b);
            const ds = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
            // unhurried where it can be seen well, quick round the back
            const v = lerp(4.2, 15, ss(22, 48, Math.hypot(b[0] - pl.cam[0], b[2] - pl.cam[2])));
            tab[i] = tab[i - 1] + ds / v;
            if (b[1] - ground(b[0], b[2]) < 22 && i % 12 === 0) clear.push([b[0], b[2], 8.5]);
            a[0] = b[0]; a[1] = b[1]; a[2] = b[2];
        }
        const period = tab[N];
        const uAt = (when) => { const tt = ((when % period) + period) % period; let lo = 0, hi = N; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (tab[mid] <= tt) lo = mid; else hi = mid; } return ((lo + (tt - tab[lo]) / (tab[hi] - tab[lo] || 1)) / N) * pts.length; };
        const p0 = [0, 0, 0], p1 = [0, 0, 0], p2 = [0, 0, 0], e = new THREE.Euler(0, 0, 0, 'YXZ');
        let bank = 0;
        const START = -0.15;                         // (the stills, taken at five and a half seconds, find it in the bend)
        const DRIFT = 0.55;                          // how far its tail hangs out near the lens: nose on, or tail on, one would see little of it
        sets.push({
            x: pl.cam[0], z: pl.cam[2], range: 460,
            show(near) { g.visible = near; car.near = near; },
            run(t, dt) {
                const u = uAt(t + START);
                loopAt(pts, u, p0); loopAt(pts, u + 0.02, p1); loopAt(pts, u + 0.04, p2);
                const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2], hl = Math.hypot(dx, dz) || 1;
                const way = Math.atan2(-dz, dx), yaw2 = Math.atan2(-(p2[2] - p1[2]), p2[0] - p1[0]);
                const turn = wrap(yaw2 - way) / 0.02;                       // per unit of the loop: enough to tell which way and how hard
                // It leans into its turns; but close to the lens it tips its open side towards whoever is watching, and
                // however it turns there it never shows them more of its underside than a glimpse
                const away = Math.hypot(p0[0] - pl.cam[0], p0[2] - pl.cam[2]), yaw = way - DRIFT * ss(52, 30, away), beside = ((pl.cam[0] - p0[0]) * Math.sin(yaw) + (pl.cam[2] - p0[2]) * Math.cos(yaw)) / away, show = ss(44, 27, away);
                bank = lerp(cl(-turn * 0.5, -0.6, 0.6), 0.27 * cl(beside * 1.6, -1, 1), show);
                const bob = 0.12 * Math.sin(t * 2.3);
                g.position.set(p0[0], p0[1] + bob, p0[2]);
                e.set(bank, yaw, Math.atan2(dy, hl) * 0.8 + 0.03 * Math.sin(t * 1.7) + 0.09 * show);
                g.quaternion.setFromEuler(e);
                g.updateWorldMatrix(true, false); uInCar.value.copy(g.matrixWorld).invert();
                car.pos.copy(g.position);
                car.hot.along.set(-6, 0, 0).applyQuaternion(g.quaternion); car.hot.at.set(-1.95 * SCALE, 0.3 * SCALE, 0).applyQuaternion(g.quaternion).add(g.position);
                {
                    const gy = ground(p0[0], p0[2]), up = p0[1] - gy, bare = island.trailAt(p0[0], p0[2]);
                    blown += dt * 46 * ss(15, 5, up) * (0.3 + 0.7 * ss(0.05, 0.5, bare));       // (off the trail there is less that is loose)
                    const nb = Math.floor(blown); blown -= nb;
                    for (let j = 0; j < nb; j++) { const a = rnd() * 6.283, r = 0.6 + 2.2 * rnd(), c = Math.cos(a), q = Math.sin(a), sp = lerp(1.4, 4.2, rnd()); kick.spawn(p0[0] + c * r, gy + 0.25, p0[2] + q * r, c * sp + dx / hl * 1.5, lerp(0.15, 0.7, rnd()), q * sp + dz / hl * 1.5, lerp(0.7, 1.2, rnd()), 0, 0, 0, dt * rnd()); }
                }
                for (const w of wheels) w.rotation.z = -t * 0.35;                      // (nothing drives them up here: they turn over slowly, and can be seen)
                // the rex watches it go by
                const rex = fauna && fauna.rex;
                if (rex && rex.act && fauna.rexPlace === pl.index) {
                    const rel = wrap(Math.atan2(p0[0] - rex.x, -(p0[2] - rex.z)) - rex.heading), el = Math.atan2(p0[1] - (rex.mesh.position.y + 4.5), Math.hypot(p0[0] - rex.x, p0[2] - rex.z));
                    const gz = rex.act.gaze || (rex.act.gaze = [0, 0]);
                    const k = Math.min(1, (dt || 0.016) * 4);
                    gz[0] += (cl(-rel, -1.0, 1.0) - gz[0]) * k; gz[1] += (cl(el, -0.2, 0.55) - gz[1]) * k;
                }
            },
        });
    }

    car.group.traverse((o) => { o.userData.footprint = false; });   // (it flies: it stands on nothing, wherever it is parked while the footprints are drawn)

    // ==== the speaker in the lagoon ====================================================
    // A stage stack on a boulder: a sub below, a three-way cabinet on it. One count runs all of it. The rings on
    // the water are a wave that water.js sends out from here at a fixed rate; a bar of the music is one of those
    // rings, counted from the moment its crest comes out from under the rock, and the cones, the light round
    // them, the meter and the drops thrown off the water are all read from that count. So sound and water agree,
    // and everything is a function of the clock: a still can be replayed.
    {
        const pl = P('music'), sp = pl.speaker;
        const g = new THREE.Group(); group.add(g);
        // It plays to the rex, half turned from the lens; and so the sun, which stands behind it and to the left, comes round
        // the corner and rakes across its front
        const yaw = Math.atan2(pl.cam[0] - sp.x, pl.cam[2] - sp.z) - 0.74;
        const HI = quality.post >= 2, MID = quality.post === 1;          // ultra and high; medium; otherwise low
        const TAU = Math.PI * 2, DEG = Math.PI / 180;
        const TOP = 0.72, SC = 1.45;                      // how far the rock stands out of the water; how large the stack is built
        const lin = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
        // the beat. water.js tilts the water by sin(RING_K * r - RING_W * t), so a crest stands wherever that phase is a whole
        // turn: the count of bars is the count of crests that have come out from under the rock's rim, BORN metres from the
        // middle, where a ring first shows. (That also puts the stills, taken at seven seconds, a moment after a kick.)
        const RING_W = 5.6, RING_K = 2.1, BORN = 3.29, BAR = TAU / RING_W, BAR0 = (-RING_K * BORN) / TAU;
        const uKick = uniform(0), uSnare = uniform(0), uGlow = uniform(0), uLevel = uniform(0);

        // ---- how the parts are made: a profile carried round a path (a circle for anything turned, a rounded
        // rectangle for anything boxed), gathered into one geometry with what its material needs to know at
        // each vertex: `col`, `fin` (four numbers) and `aux` (two)
        const bag = () => ({ p: [], n: [], c: [], f: [], x: [], i: [] });
        const vert = (b, px, py, pz, nx, ny, nz, c, f, x) => { b.p.push(px, py, pz); b.n.push(nx, ny, nz); b.c.push(c[0], c[1], c[2]); b.f.push(f[0], f[1], f[2], f[3]); b.x.push(x ? x[0] : 1, x ? x[1] : 0); return b.p.length / 3 - 1; };
        // (a triangle is wound to face the way its corners' normals do, so no builder has to think about it)
        const tri = (b, i0, i1, i2) => {
            const p = b.p, n = b.n, a = i0 * 3, e = i1 * 3, c = i2 * 3;
            const ux = p[e] - p[a], uy = p[e + 1] - p[a + 1], uz = p[e + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
            const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
            if (fx * fx + fy * fy + fz * fz < 1e-16) return;
            if (fx * (n[a] + n[e] + n[c]) + fy * (n[a + 1] + n[e + 1] + n[c + 1]) + fz * (n[a + 2] + n[e + 2] + n[c + 2]) < 0) b.i.push(i0, i2, i1); else b.i.push(i0, i1, i2);
        };
        const circle = (M) => (o) => { const xy = [], out = []; for (let k = 0; k < M; k++) { const a = (k / M) * TAU, c = Math.cos(a), s = Math.sin(a); out.push(c, s); xy.push(o * c, o * s); } return { xy, out }; };
        const rounded = (hw, hh, r0, nc) => (o, rc = Math.max(0, r0 + o)) => {
            const xy = [], out = [], w = hw + o, h = hh + o; rc = Math.min(rc, w, h);
            for (let q = 0; q < 4; q++) { const sx = q === 0 || q === 3 ? 1 : -1, sy = q < 2 ? 1 : -1; for (let k = 0; k <= nc; k++) { const a = ((q + k / nc) * Math.PI) / 2, c = Math.cos(a), s = Math.sin(a); out.push(c, s); xy.push(sx * (w - rc) + rc * c, sy * (h - rc) + rc * s); } }
            return { xy, out };
        };
        const val = (v, i, pt) => (typeof v === 'function' ? v(i, pt) : v);
        // runs: [{ pts: [[out from the path, along the axis, the normal's angle?, the path's corner radius?], …], c, f, x }].
        // A run is shaded smooth; two runs share no vertices, so the edge between them stays crisp.
        const skin = (b, path, runs) => {
            for (const run of runs) {
                const pts = run.pts; let prev = -1;
                for (let i = 0; i < pts.length; i++) {
                    const [o, z, na, rc] = pts[i];
                    let no = 0, nz = 0;
                    if (na !== undefined && na !== null) { no = Math.cos(na); nz = Math.sin(na); }
                    else { if (i > 0) { no += z - pts[i - 1][1]; nz -= o - pts[i - 1][0]; } if (i < pts.length - 1) { no += pts[i + 1][1] - z; nz -= pts[i + 1][0] - o; } const l = Math.hypot(no, nz) || 1; no /= l; nz /= l; }
                    const r = path(o, rc === null ? undefined : rc), M = r.xy.length / 2, base = b.p.length / 3;
                    const c = val(run.c, i, pts[i]), f = val(run.f, i, pts[i]), x = val(run.x, i, pts[i]);
                    for (let k = 0; k < M; k++) vert(b, r.xy[k * 2], r.xy[k * 2 + 1], z, r.out[k * 2] * no, r.out[k * 2 + 1] * no, nz, c, f, x);
                    if (prev >= 0) for (let k = 0; k < M; k++) { const k1 = (k + 1) % M; tri(b, prev + k, base + k, prev + k1); tri(b, prev + k1, base + k, base + k1); }
                    prev = base;
                }
            }
            return b;
        };
        const cap = (b, r, z, nz, fin) => { const M = r.xy.length / 2, c0 = vert(b, 0, 0, z, 0, 0, nz, fin.c, fin.f, fin.x); for (let k = 0; k < M; k++) vert(b, r.xy[k * 2], r.xy[k * 2 + 1], z, 0, 0, nz, fin.c, fin.f, fin.x); for (let k = 0; k < M; k++) tri(b, c0, c0 + 1 + k, c0 + 1 + ((k + 1) % M)); return b; };
        const _v = new THREE.Vector3(), _m3 = new THREE.Matrix3();
        const put = (dst, src, m) => {
            const base = dst.p.length / 3; if (m) _m3.getNormalMatrix(m);
            for (let k = 0; k < src.p.length; k += 3) {
                _v.set(src.p[k], src.p[k + 1], src.p[k + 2]); if (m) _v.applyMatrix4(m); dst.p.push(_v.x, _v.y, _v.z);
                _v.set(src.n[k], src.n[k + 1], src.n[k + 2]); if (m) _v.applyMatrix3(_m3).normalize(); dst.n.push(_v.x, _v.y, _v.z);
            }
            for (const v of src.c) dst.c.push(v); for (const v of src.f) dst.f.push(v); for (const v of src.x) dst.x.push(v); for (const v of src.i) dst.i.push(base + v);
            return dst;
        };
        const raw = (geo, fin) => { const b = bag(), gp = geo.attributes.position, gn = geo.attributes.normal, ix = geo.index; for (let k = 0; k < gp.count; k++) vert(b, gp.getX(k), gp.getY(k), gp.getZ(k), gn.getX(k), gn.getY(k), gn.getZ(k), fin.c, fin.f, fin.x); for (let k = 0; k < (ix ? ix.count : gp.count); k++) b.i.push(ix ? ix.getX(k) : k); return b; };
        // normals from the faces, for shapes that are not a profile round a path
        const smooth = (b) => {
            const p = b.p, n = b.n; n.fill(0);
            for (let k = 0; k < b.i.length; k += 3) {
                const a = b.i[k] * 3, e = b.i[k + 1] * 3, c = b.i[k + 2] * 3;
                const ux = p[e] - p[a], uy = p[e + 1] - p[a + 1], uz = p[e + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
                const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
                for (const q of [a, e, c]) { n[q] += fx; n[q + 1] += fy; n[q + 2] += fz; }
            }
            for (let k = 0; k < n.length; k += 3) { const l = Math.hypot(n[k], n[k + 1], n[k + 2]) || 1; n[k] /= l; n[k + 1] /= l; n[k + 2] /= l; }
            return b;
        };
        const solid = (b, names = ['col', 'fin']) => {
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3));
            if (names.includes('col')) geo.setAttribute('col', new THREE.Float32BufferAttribute(b.c, 3));
            if (names.includes('fin')) geo.setAttribute('fin', new THREE.Float32BufferAttribute(b.f, 4));
            if (names.includes('aux')) geo.setAttribute('aux', new THREE.Float32BufferAttribute(b.x, 2));
            geo.setIndex(b.i);
            return geo;
        };
        const arc = (co, cz, r, a0, a1, n) => { const a = []; for (let i = 0; i <= n; i++) { const t = (a0 + ((a1 - a0) * i) / n) * DEG; a.push([co + r * Math.cos(t), cz + r * Math.sin(t), t]); } return a; };
        const steps = (n, f) => { const a = []; for (let i = 0; i <= n; i++) a.push(f(i / n)); return a; };
        const T = (x, y, z, s = 1) => new THREE.Matrix4().makeTranslation(x, y, z).scale(_v.set(s, s, s));
        const rpath = (q, cx, cy, hw, hh, r) => { q.moveTo(cx + hw - r, cy - hh); q.absarc(cx + hw - r, cy - hh + r, r, -90 * DEG, 0); q.absarc(cx + hw - r, cy + hh - r, r, 0, 90 * DEG); q.absarc(cx - hw + r, cy + hh - r, r, 90 * DEG, 180 * DEG); q.absarc(cx - hw + r, cy - hh + r, r, 180 * DEG, 270 * DEG); q.closePath(); return q; };
        const round = (x, y, r) => new THREE.Path().absarc(x, y, r, 0, TAU, true);

        // ---- the stack: a sub below, a three-way cabinet on top, their fronts in one plane
        const stack = new THREE.Group(); stack.position.y = TOP - 0.15; stack.rotation.z = 0.012;                   // (its feet have settled into the hollows of the stone: the box itself sits on it)
        stack.rotation.x = -0.008; stack.scale.setScalar(SC); g.add(stack);
        const body = bag(), live = bag();                 // what stands still; what the sound moves or lights
        const NC = HI ? 6 : MID ? 4 : 3, NA = HI ? 5 : 3, SEG = HI ? 64 : MID ? 48 : 36;
        const RHO = 0.09, LIP = 0.14, BEV = 0.035, REC = 0.1, RIN = 0.12, FOOT = 0.07;
        // fin of what stands still: roughness, metalness, what it is (0 plain, 1 tolex, 2 the baffle's board, 3 plain and set
        // into the front, where the sun never comes), how much sky reaches it
        const TOLEX = { c: lin('#1b1b1e'), f: [0.56, 0, 1, 1] }, BOARD = { c: lin('#26262a'), f: [0.82, 0, 2, 1] };
        const CHROME = { c: lin('#cfd2d6'), f: [0.27, 1, 0, 1] }, ALU = { c: lin('#9fa3aa'), f: [0.36, 1, 3, 1] }, TRIM = { c: lin('#74777d'), f: [0.3, 1, 3, 1] };
        const CAST = { c: lin('#2b2d31'), f: [0.5, 0.6, 0, 1] }, RUBBER = { c: lin('#0c0c0d'), f: [0.85, 0, 0, 1] }, BLACK = { c: lin('#08080a'), f: [0.36, 0, 3, 1] }, BOLT = { c: lin('#18191c'), f: [0.42, 0.8, 3, 1] };
        const PAPER = lin('#3a3936'), DOME = lin('#9a9da2');
        const shaded = (fin, ao) => ({ c: fin.c, f: [fin.f[0], fin.f[1], fin.f[2], ao] });
        const SUB = { w: 2.5, h: 2.3, d: 1.9, y: FOOT, z: 0, grip: 0.42 }, TOPC = { w: 2.3, h: 2.5, d: 1.6, y: FOOT + 2.3 + 0.05, z: 0.15, grip: 0.5 };       // (its feet sit in cups in the top of the sub)
        for (const c of [SUB, TOPC]) { c.yc = c.y + c.h / 2; c.zb = c.z + c.d / 2 - REC; }
        // The sun comes in over the edge of the box at a slant: what of the baffle and of the cones it reaches is worked
        // out, since a shadow map knows nothing of a lip a hand deep. (in the stack's own space, per metre of depth)
        const S0 = atmosphere.uSunDir.value, sz = S0.x * Math.sin(yaw) + S0.z * Math.cos(yaw), slant = [(S0.x * Math.cos(yaw) - S0.z * Math.sin(yaw)) / Math.max(sz, 0.05), S0.y / Math.max(sz, 0.05)];
        const reached = (p, c, w, h, r) => { const q = abs(p.xy.add(vec2(...slant).mul(c.z.sub(p.z))).sub(c.xy)).sub(vec2(w, h)).add(r); return smoothstep(0.012, -0.012, length(max(q, 0)).add(min(max(q.x, q.y), 0)).sub(r)).mul(sz > 0.05 ? 1 : 0); };

        // a corner protector: a steel cap pressed to fit the corner, three rounded legs with a boss at the point, its
        // edge rolled under, a screw through each leg
        const corner = (b, H, S) => {
            const n = HI ? 7 : MID ? 5 : 4, L = 0.22, seen = new Map(), cb = bag(), SCREW = { c: BOLT.c, f: [0.42, 0.8, 0, 1] };
            // a point of the cabinet's own surface pushed out by `e`: on face A, `a` and `c` from the corner along its two edges
            const on = (A, a, c, e) => {
                const B = (A + 1) % 3, C = (A + 2) % 3, p = [0, 0, 0]; p[A] = S[A] * H[A]; p[B] = S[B] * (H[B] - a); p[C] = S[C] * (H[C] - c);
                const q = p.map((v, k) => cl(v, -(H[k] - RHO), H[k] - RHO)), d = [p[0] - q[0], p[1] - q[1], p[2] - q[2]], dl = Math.hypot(d[0], d[1], d[2]) || 1;
                return { p, n: d.map((v) => v / dl), at: q.map((v, k) => v + (d[k] / dl) * (RHO + e)) };
            };
            const at = (A, i, j) => {
                const k = Math.max(i, j), l = Math.hypot(i, j) || 1, m = k > n ? 1.07 : k / n, e = k > n ? -0.004 : 0.011 + 0.014 * (1 - m) * (1 - m);
                const v = on(A, (L * m * i) / l, (L * m * j) / l, e), key = v.p.map((x) => Math.round(x * 2e4)).join();
                if (seen.has(key)) return seen.get(key);
                let nr = v.n;
                if (k > n) {
                    // the rolled edge faces half outward
                    const u = on(A, (L * i) / l, (L * j) / l, 0.011), t = v.at.map((x, q) => x - u.at[q]), dn = t[0] * nr[0] + t[1] * nr[1] + t[2] * nr[2], tt = t.map((x, q) => x - nr[q] * dn), tl = Math.hypot(tt[0], tt[1], tt[2]) || 1;
                    nr = nr.map((x, q) => x + tt[q] / tl); const nl = Math.hypot(nr[0], nr[1], nr[2]); nr = nr.map((x) => x / nl);
                }
                const id = vert(cb, v.at[0], v.at[1], v.at[2], nr[0], nr[1], nr[2], CHROME.c, CHROME.f);
                seen.set(key, id); return id;
            };
            for (let A = 0; A < 3; A++) for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) { const a = at(A, i, j), e = at(A, i + 1, j), c = at(A, i, j + 1), d = at(A, i + 1, j + 1); tri(cb, a, e, c); tri(cb, e, d, c); }
            for (let A = 0; A < 3; A++) {
                const v = on(A, 0.132, 0.132, 0.017), B = (A + 1) % 3, C = (A + 2) % 3, ax = [0, 0, 0], NB = HI ? 10 : 6; ax[A] = S[A];
                const c0 = vert(cb, v.at[0], v.at[1], v.at[2], ax[0], ax[1], ax[2], SCREW.c, SCREW.f);
                for (let k = 0; k < NB; k++) { const t = (k / NB) * TAU, q = [0, 0, 0], r = [0, 0, 0]; q[B] = Math.cos(t); q[C] = Math.sin(t); for (let h = 0; h < 3; h++) r[h] = ax[h] + q[h] * 0.7; const rl = Math.hypot(r[0], r[1], r[2]); vert(cb, v.at[0] + q[0] * 0.022 - ax[0] * 0.007, v.at[1] + q[1] * 0.022 - ax[1] * 0.007, v.at[2] + q[2] * 0.022 - ax[2] * 0.007, r[0] / rl, r[1] / rl, r[2] / rl, SCREW.c, SCREW.f); }
                for (let k = 0; k < NB; k++) tri(cb, c0, c0 + 1 + k, c0 + 1 + ((k + 1) % NB));
            }
            put(b, cb);
        };
        // a cabinet: a shell with every edge rounded, a lip round the front, a bevelled trim, and the baffle set back behind
        // it with a hole cut for whatever is mounted (`holes`: paths in the baffle's own x and y)
        const cabinet = (K, holes) => {
            const hw = K.w / 2, hh = K.h / 2, hd = K.d / 2, b = bag(), path = rounded(hw, hh, RHO, NC);
            skin(b, path, [
                { ...TOLEX, pts: [...arc(-RHO, -hd + RHO, RHO, -90, 0, NA), ...arc(-RHO, hd - RHO, RHO, 0, 90, NA), [-LIP, hd, 90 * DEG, RIN]] },
                { ...TRIM, pts: [[-LIP, hd, null, RIN], [-LIP - BEV, hd - BEV, null, RIN - BEV]] },
                { c: BLACK.c, f: (i) => [0.7, 0, 3, i ? 0.35 : 0.8], pts: [[-LIP - BEV, hd - BEV, null, RIN - BEV], [-LIP - BEV, hd - REC, null, RIN - BEV]] },
            ]);
            cap(b, path(-RHO), -hd, -1, TOLEX);
            const sh = rpath(new THREE.Shape(), 0, 0, hw - LIP - BEV + 0.01, hh - LIP - BEV + 0.01, RIN - BEV);
            for (const h of holes) sh.holes.push(h);
            put(b, raw(new THREE.ShapeGeometry(sh, HI ? 12 : 7), BOARD), T(0, 0, hd - REC));
            for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) corner(b, [hw, hh, hd], [sx, sy, sz]);
            // rubber feet
            const foot = skin(bag(), circle(HI ? 20 : 12), [{ ...RUBBER, pts: [[0.12, 0], [0.115, 0.045], ...arc(0.09, 0.045, 0.025, 0, 90, 2), [0, 0.07, 90 * DEG]] }]);
            for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(b, foot, T(sx * (hw - 0.3), -hh, sz * (hd - 0.3)).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)));
            // a handle let into each side: a cast dish with a bar across it (the shell's material leaves the hole)
            const hp = rounded(0.3, 0.17, 0.07, NC), dish = bag();
            skin(dish, hp, [
                { ...CAST, pts: [[0.055, -0.004, null, 0.125], [0.048, 0.012, null, 0.118], [0.004, 0.012, null, 0.074], [-0.012, 0.0, null, 0.058]] },
                { c: CAST.c, f: (i) => [0.5, 0.6, 3, i ? 0.3 : 0.9], pts: [[-0.012, 0.0, null, 0.058], [-0.02, -0.12, null, 0.05]] },
            ]);
            cap(dish, hp(-0.02, 0.05), -0.12, 1, { c: CAST.c, f: [0.5, 0.6, 3, 0.25] });
            put(dish, raw(new THREE.CylinderGeometry(0.024, 0.024, 0.58, HI ? 14 : 8).rotateZ(Math.PI / 2), shaded(CAST, 0.7)), T(0, 0.01, -0.035));
            for (const s of [-1, 1]) put(b, dish, T(s * hw, K.grip, 0).multiply(new THREE.Matrix4().makeRotationY((s * Math.PI) / 2)));
            put(body, b, T(0, K.yc, K.z));
        };
        // a driver, written for a radius of one: the basket's rim and its bolts, the channel the light sits in, the rolled
        // surround, the cone, the dust cap. fin of what the sound moves or lights: roughness, how near the light it is, how
        // far it travels on the kick, and on the snare; aux: how much sky reaches it, and the cone's rings (or -1: bare metal)
        const driver = (K, R, dy, kick, snare, bolts) => {
            const path = circle(SEG), m = T(0, K.yc + dy, K.zb, R), rim = bag(), lv = bag(), NS = HI ? 10 : 6;
            skin(rim, path, [{ ...ALU, pts: [[1.0, -0.004], [0.984, 0.022]] }, { ...ALU, pts: [[0.984, 0.022], [0.936, 0.022]] }, { ...ALU, pts: [[0.936, 0.022], [0.918, 0.008]] }]);
            const hex = new THREE.CylinderGeometry(0.021, 0.021, 0.02, 6).rotateX(Math.PI / 2).toNonIndexed(); hex.computeVertexNormals();
            for (let k = 0; k < bolts; k++) { const a = ((k + 0.5) / bolts) * TAU; put(rim, raw(hex, BOLT), T(0.96 * Math.cos(a), 0.96 * Math.sin(a), 0.03)); }
            put(body, rim, m);
            const CAPR = 0.27, CAPH = 0.1, RS = (CAPR * CAPR + CAPH * CAPH) / (2 * CAPH), cz = (t) => -0.04 - 0.32 * Math.pow(t, 1.4);
            skin(lv, path, [
                { c: BOLT.c, f: [0.4, 0.8, 0, 0], x: [0.9, 0], pts: [[0.918, 0.008], [0.915, -0.055]] },
                { c: BLACK.c, f: [0.5, 1, 0, 0], x: [1, 0], pts: [[0.915, -0.055], [0.882, -0.055]] },
                { c: RUBBER.c, x: [0.9, 0], pts: [[0.882, -0.055], [0.88, -0.04], ...arc(0.802, -0.04, 0.06, 0, 180, NS)], f: (i) => { const w = i < 2 ? 0 : (1 - Math.cos(((i - 2) / NS) * Math.PI)) / 2; return [0.4, lerp(0.75, 0.62, w), kick * R * w, snare * R * w]; } },
                { c: PAPER, pts: steps(HI ? 12 : 7, (t) => [lerp(0.742, CAPR, t), cz(t)]), f: (i, p) => [0.62, 0.62 * Math.exp(-(0.742 - p[0]) * 4.2), kick * R, snare * R], x: (i, p) => [lerp(0.5, 0.95, (p[0] - CAPR) / (0.742 - CAPR)), p[0] * 22] },
                { c: DOME, pts: arc(0, cz(1) + CAPH - RS, RS, 90 - Math.asin(CAPR / RS) / DEG, 90, HI ? 8 : 5), f: [0.26, 0.04, kick * R, snare * R], x: (i, p) => [lerp(0.85, 0.65, p[0] / CAPR), -1] },
            ]);
            put(live, lv, m);
            return round(0, dy, R * 0.97);
        };
        // a bass port: a flared mouth and the dark of the tube behind it
        const port = (K, R, dx, dy) => {
            const path = circle(HI ? 28 : MID ? 20 : 16);
            const b = skin(bag(), path, [{ ...BLACK, pts: [[1.24, -0.01], [1.2, 0.03], [1.08, 0.03]] }, { c: BLACK.c, f: (i, p) => [0.36, 0, 3, cl(1 + p[1] * 0.9, 0.03, 1)], pts: [...arc(1.08, -0.27, 0.3, 90, 180, HI ? 6 : 4), [0.78, -2.6]] }]);
            cap(b, path(0.78), -2.6, 1, shaded(BLACK, 0.02));
            put(body, b, T(dx, K.yc + dy, K.zb, R));
            return round(dx, dy, R * 1.15);
        };
        // the horn: a flare drawn in to a slot, with a little of the same light down its throat
        const horn = (K, dy) => {
            const hw = 0.74, hh = 0.3, path = rounded(hw, hh, 0.11, NC), b = bag();
            skin(b, path, [
                { c: BLACK.c, f: [0.3, 0, 0, 0], x: [1, 0], pts: [[0.012, -0.004, null, 0.12], [0, 0.02, null, 0.11], [-0.07, 0.02, null, 0.09]] },
                { c: BLACK.c, pts: steps(HI ? 12 : 7, (t) => { const u = Math.pow(t, 1.3); return [-0.07 - 0.185 * (1 - Math.pow(1 - u, 2.4)), 0.02 - 0.44 * u, null, lerp(0.09, 0.04, u)]; }), f: (i, p) => [0.28, 0.9 * Math.pow((0.02 - p[1]) / 0.44, 2), 0, 0], x: (i, p) => [lerp(1, 0.4, (0.02 - p[1]) / 0.44), 0] },
            ]);
            cap(b, path(-0.255, 0.04), -0.42, 1, { c: BLACK.c, f: [0.5, 0.9, 0, 0], x: [0.3, 0] });
            put(live, b, T(0, K.yc + dy, K.zb));
            const hex = new THREE.CylinderGeometry(0.018, 0.018, 0.016, 6).rotateX(Math.PI / 2).toNonIndexed(); hex.computeVertexNormals();
            for (const [x, y] of [[-0.46, hh - 0.035], [0.46, hh - 0.035], [-0.46, 0.035 - hh], [0.46, 0.035 - hh], [hw - 0.035, 0], [0.035 - hw, 0]]) put(body, raw(hex, BOLT), T(x, K.yc + dy + y, K.zb + 0.026));
            return rpath(new THREE.Path(), 0, dy, hw - 0.02, hh - 0.02, 0.09);
        };
        // the meter: a strip of lamps behind glass at the bottom of a shallow well
        const meterM = new THREE.MeshStandardNodeMaterial({ color: new THREE.Color('#050506'), roughness: 0.16 });
        {
            const u = uv(), N = 25, k = floor(u.x.mul(N)), cell = u.x.mul(N).sub(k), d = abs(k.add(0.5).div(N).sub(0.5)).mul(2.0);      // 0 in the middle, 1 at either end
            // (too far off to tell one lamp from the next, they run together rather than flicker)
            const lamp = mix(smoothstep(0.1, 0.22, cell).mul(smoothstep(0.9, 0.78, cell)), float(0.72), smoothstep(0.25, 0.7, TSL.fwidth(u.x.mul(N)))).mul(smoothstep(0.1, 0.24, u.y)).mul(smoothstep(0.9, 0.76, u.y));
            const hue = mix(mix(col('#4fe06a'), col('#ffd24a'), smoothstep(0.56, 0.62, d)), col('#ff4a3a'), smoothstep(0.8, 0.86, d));
            meterM.emissiveNode = hue.mul(lamp).mul(mix(2.4, 0.07, smoothstep(-0.02, 0.02, d.sub(uLevel))));
        }
        const meter = (K, dy) => {
            const hw = 0.62, hh = 0.05, path = rounded(hw, hh, 0.03, NC), b = bag();
            skin(b, path, [{ ...TRIM, pts: [[0.022, -0.004, null, 0.05], [0.016, 0.012, null, 0.045], [0, 0.012, null, 0.03]] }, { ...shaded(BLACK, 0.5), pts: [[0, 0.012, null, 0.03], [-0.008, -0.02, null, 0.022]] }]);
            put(body, b, T(0, K.yc + dy, K.zb));
            const face = new THREE.Mesh(new THREE.PlaneGeometry((hw - 0.004) * 2, (hh - 0.004) * 2), meterM); face.position.set(0, K.yc + dy, K.zb - 0.02); stack.add(face);
            return rpath(new THREE.Path(), 0, dy, hw + 0.008, hh + 0.008, 0.035);
        };
        {
            const holes = [driver(SUB, 0.86, 0, 0.1, 0.02, 8)];
            for (const sx of [-1, 1]) for (const sy of [-1, 1]) holes.push(port(SUB, 0.115, sx * 0.89, sy * 0.79));
            cabinet(SUB, holes);
            cabinet(TOPC, [driver(TOPC, 0.51, -0.5, 0.04, 0.085, 6), horn(TOPC, 0.42), meter(TOPC, 0.89)]);
            // (a rubber mat between the two: without it the bright water shows through the crack)
            put(body, raw(new THREE.BoxGeometry(SUB.w - 0.42, 0.07, TOPC.d - 0.3), RUBBER), T(0, SUB.y + SUB.h + 0.024, TOPC.z));
        }
        // (the whole shell is in the shadow map, the faces toward the sun too: with only the far ones in it the sun
        // would come in through the back and out at every hole in the baffle)
        const stencil = paintStencil();
        const bodyM = new THREE.MeshStandardNodeMaterial({ shadowSide: THREE.DoubleSide });
        {
            const pg = positionGeometry, ng = normalGeometry, cA = attribute('col', 'vec3'), fA = attribute('fin', 'vec4');
            const tol = saturate(float(1).sub(abs(fA.z.sub(1.0)))), board = saturate(fA.z.sub(1.0));
            // tolex: a pebbled grain, worked out rather than looked up so that it shades cleanly close to, and let go of
            // before a pebble is as small as a pixel
            const q = pg.mul(SC * 240.0), w3 = pow(abs(ng), vec3(8.0));
            const pebble = (u, v) => { const a = u.mul(0.5).add(v.mul(0.87)), c = u.mul(0.87).sub(v.mul(0.5)); return sin(u.add(sin(v.mul(0.37).add(1.3)).mul(1.7))).mul(sin(v.mul(0.93).add(sin(u.mul(0.41)).mul(1.7)))).mul(0.6).add(sin(a.mul(1.31).add(sin(c.mul(0.33)).mul(2.1))).mul(sin(c.mul(1.19).add(1.2))).mul(0.5)); };
            const grain = pebble(q.z, q.y).mul(w3.x).add(pebble(q.x, q.z).mul(w3.y)).add(pebble(q.x, q.y).mul(w3.z)).div(w3.x.add(w3.y).add(w3.z));
            const close = smoothstep(0.95, 0.35, length(TSL.fwidth(q))).mul(tol);
            const scuff = texture(noiseTex, vec2(pg.x.add(pg.z), pg.y.add(pg.x.sub(pg.z).mul(0.5))).mul(0.31)), speck = texture(noiseTex, pg.xy.mul(2.3)).g;
            bodyM.colorNode = cA.mul(mix(float(1), mix(0.82, 1.2, scuff.g).mul(grain.mul(0.12).mul(close).add(1.0)), tol)).mul(mix(float(1), mix(0.8, 1.25, speck), board));
            bodyM.roughnessNode = fA.x.add(scuff.r.sub(0.5).mul(0.16).mul(tol));
            bodyM.metalnessNode = fA.y;
            bodyM.normalNode = reliefNormal(grain.mul(0.0008), close);
            // years on the road: along every edge the cloth is rubbed grey, then through to the ply under it; a line of
            // salt where the lagoon has been up the sub's foot; dust on what faces up; and the name sprayed on through
            // a stencil, a little of it missing
            const upper = step((SUB.y + SUB.h + TOPC.y) / 2, pg.y), mid = vec3(0, mix(float(SUB.yc), float(TOPC.yc), upper), mix(float(SUB.z), float(TOPC.z), upper)), half = mix(vec3(SUB.w / 2, SUB.h / 2, SUB.d / 2), vec3(TOPC.w / 2, TOPC.h / 2, TOPC.d / 2), upper);
            const e = half.sub(abs(pg.sub(mid))), edge = e.x.add(e.y).add(e.z).sub(max(e.x, max(e.y, e.z))).sub(min(e.x, min(e.y, e.z)));          // the middle one: how far along the face the nearest edge is
            const rub = texture(noiseTex, vec2(pg.x.add(pg.z), pg.y.add(pg.x.sub(pg.z).mul(0.6))).mul(1.7)), ragged = rub.g.mul(0.7).add(scuff.b.mul(0.5));
            const worn = smoothstep(0.02, -0.02, edge.sub(ragged.sub(0.42).mul(0.16))).mul(tol), grey = smoothstep(0.1, 0.0, edge.sub(ragged.sub(0.4).mul(0.3))).mul(tol);
            const scrape = smoothstep(0.74, 0.8, texture(noiseTex, vec2(pg.x.add(pg.z).mul(0.23).add(pg.y.mul(0.1)), pg.y.mul(2.9))).g).mul(tol).mul(0.35);
            const tideY = pg.y.sub(SUB.y).sub(scuff.r.mul(0.35)), salted = smoothstep(0.16, 0.13, tideY).mul(smoothstep(0.02, 0.12, tideY)).mul(max(tol, board)).mul(0.35), soaked = smoothstep(0.12, 0.05, tideY).mul(max(tol, board));
            const dust = smoothstep(0.5, 0.95, ng.y).mul(rub.r.mul(0.5).add(0.3)).mul(tol);
            // (the name on both sides of each cabinet and what it is rated for on its front: one picture, two halves)
            const side = step(0.9, abs(ng.x)).mul(tol), sq = vec2(pg.z.sub(mid.z).mul(sign(ng.x).negate()), pg.y.sub(mid.y).add(0.42)).div(vec2(1.3, 0.44)), fq = vec2(pg.x.add(0.73), pg.y.sub(mid.y).add(mix(float(1.02), float(1.0), upper))).div(vec2(0.42, 0.14));
            const inside = (q) => step(max(abs(q.x), abs(q.y)), 0.5), isB = board.mul(upper), sUV = mix(vec2(sq.x.add(0.5), sq.y.add(0.5).mul(0.5).add(0.5)), vec2(fq.x.add(0.5), fq.y.add(0.5).mul(0.5)), isB);
            const paint = texture(stencil, sUV).r.mul(max(side.mul(inside(sq)), isB.mul(inside(fq)))).mul(smoothstep(0.24, 0.42, ragged)).mul(0.9);
            // (the stone it stands on keeps the sky off the foot of the whole stack)
            const base = smoothstep(-0.02, 0.42, pg.y.sub(SUB.y)).mul(0.65).add(0.35);
            let coat = bodyM.colorNode;
            coat = mix(coat, vec3(0.075, 0.074, 0.075), max(grey.mul(0.75), scrape)); coat = mix(coat, vec3(0.2, 0.135, 0.075).mul(rub.r.mul(0.7).add(0.6)), worn); coat = mix(coat, vec3(0.52, 0.51, 0.47), paint);
            bodyM.colorNode = mix(mix(coat, vec3(0.2, 0.18, 0.14), max(dust, salted)), coat.mul(0.55), soaked).mul(base.mul(0.5).add(0.5));
            bodyM.roughnessNode = mix(mix(fA.x.add(scuff.r.sub(0.5).mul(0.16).mul(tol)), float(0.8), max(max(worn, dust), max(paint, salted))), float(0.32), soaked.mul(0.7));
            // the lip keeps the sky off the edges of the baffle, and the cabinet above keeps it off the top of the one below
            const up = step((SUB.y + SUB.h + TOPC.y) / 2, pg.y);
            const dq = abs(pg.xy.sub(vec2(0, mix(float(SUB.yc), float(TOPC.yc), up)))).sub(vec2(mix(float(SUB.w / 2), float(TOPC.w / 2), up), mix(float(SUB.h / 2), float(TOPC.h / 2), up)).sub(LIP + BEV));
            const recess = mix(float(1), smoothstep(0.0, 0.2, max(dq.x, dq.y).negate()).mul(0.5).add(0.5), board);
            const fp = max(abs(pg.x).sub(TOPC.w / 2), abs(pg.z.sub(TOPC.z)).sub(TOPC.d / 2));
            const band = smoothstep(SUB.y + SUB.h - 0.03, SUB.y + SUB.h - 0.01, pg.y).mul(smoothstep(TOPC.y + 0.03, TOPC.y + 0.01, pg.y));
            const gap = mix(float(1), smoothstep(-0.3, 0.06, fp).mul(0.8).add(0.2), band);
            bodyM.aoNode = fA.w.mul(recess).mul(gap).mul(base);
            // (and the sun: the shadow map is too coarse for a gap a hand deep, and would let it in)
            const open = reached(pg, vec3(0, mix(float(SUB.yc), float(TOPC.yc), up), mix(float(SUB.zb), float(TOPC.zb), up).add(REC)), mix(float(SUB.w), float(TOPC.w), up).div(2).sub(LIP), mix(float(SUB.h), float(TOPC.h), up).div(2).sub(LIP), RIN);
            const sunny = mix(float(1), open, step(1.5, fA.z)).mul(mix(float(1), smoothstep(0.06, 0.2, fp), band));
            bodyM.receivedShadowNode = TSL.Fn(([shadow]) => shadow.mul(sunny));
            // where a handle is let in, the shell is not drawn
            const hole = (K) => { const d = abs(vec2(pg.z.sub(K.z), pg.y.sub(K.yc + K.grip))).sub(vec2(0.325 - 0.09, 0.195 - 0.09)); return length(max(d, 0.0)).add(min(max(d.x, d.y), 0.0)).sub(0.09); };
            bodyM.maskNode = tol.mul(step(0.9, abs(ng.x))).mul(step(min(hole(SUB), hole(TOPC)), 0.0)).lessThan(0.5);
        }
        const liveM = new THREE.MeshStandardNodeMaterial();
        {
            const cA = attribute('col', 'vec3'), fA = attribute('fin', 'vec4'), xA = attribute('aux', 'vec2');
            // the cone, its cap and the inner edge of the surround go out and back along the driver's axis with the beat
            liveM.positionNode = positionLocal.add(vec3(0, 0, fA.z.mul(uKick).add(fA.w.mul(uSnare))));
            const ph = xA.y.mul(TAU), ringed = step(0.5, xA.y).mul(smoothstep(1.6, 0.6, TSL.fwidth(ph)));
            // pressed paper: fibres every way, darker where it has drunk the damp, a little dust lying in the lower half
            const upper = step((SUB.y + SUB.h + TOPC.y) / 2, positionGeometry.y), cen = vec2(0, mix(float(SUB.yc), float(TOPC.yc - 0.5), upper)), rel = positionGeometry.xy.sub(cen), ang = atan(rel.y, rel.x);
            const paper = step(0.5, xA.y), fibre = texture(noiseTex, positionGeometry.xy.mul(3.1)), blot = texture(noiseTex, positionGeometry.xy.mul(0.7)).r;
            const fluff = smoothstep(0.1, -0.6, rel.y).mul(fibre.r).mul(paper.mul(0.16).add(step(xA.y, -0.5).mul(0.25)).add(0.03));
            liveM.colorNode = mix(cA.mul(sin(ph).mul(0.07).mul(ringed).add(1.0)).mul(mix(float(1), fibre.g.mul(0.7).add(0.5).mul(blot.mul(0.6).add(0.65)), paper)), vec3(0.2, 0.18, 0.15), fluff);
            liveM.roughnessNode = max(fA.x, paper.mul(0.82)).add(step(xA.y, -0.5).mul(fibre.g.mul(0.3))); liveM.metalnessNode = step(xA.y, -0.5);
            liveM.normalNode = reliefNormal(sin(ph).mul(0.0015).mul(ringed).add(fibre.g.mul(paper).mul(0.004)));
            liveM.aoNode = xA.x;
            const pg = positionGeometry, deep = (a, b) => mix(float(a), float(b), upper);
            const sunIn = reached(pg, vec3(0, deep(SUB.yc, TOPC.yc), deep(SUB.zb, TOPC.zb).add(REC)), deep(SUB.w, TOPC.w).div(2).sub(LIP), deep(SUB.h, TOPC.h).div(2).sub(LIP), RIN).mul(reached(pg, vec3(cen, deep(SUB.zb, TOPC.zb).add(0.02)), deep(0.86, 0.51), deep(0.86, 0.51), deep(0.86, 0.51)));
            liveM.receivedShadowNode = TSL.Fn(() => sunIn);
            // a strip of light in the channel behind the surround: seen directly only down the channel, and everywhere
            // else as what it throws on the rubber and the cone
            const led = mix(col('#2fc8ff'), col('#66dcf6'), uGlow);
            // (a strip is a row of separate lamps under a milky cover: brighter over each)
            const lamps = mix(float(1), sin(ang.mul(mix(float(96), float(60), upper))).mul(0.45).add(0.85), smoothstep(1.6, 0.6, TSL.fwidth(ang.mul(96)).min(9)));
            liveM.emissiveNode = led.mul(smoothstep(0.93, 0.97, fA.y).mul(lamps).mul(uGlow.mul(1.7).add(0.85)).add(fA.y.mul(fA.y).mul(uGlow.mul(0.8).add(0.4)).mul(cA.g.mul(4).add(0.05))));
        }
        add(new THREE.Mesh(solid(body), bodyM), stack);
        add(new THREE.Mesh(solid(live, ['col', 'fin', 'aux']), liveM), stack, false);

        // ---- the rock under it (skerry.js)
        const cyw = Math.cos(yaw), syw = Math.sin(yaw);
        // (it stands in open water: nothing grows there to be kept off it)
        add(createSkerry({ kit, surf, rockTex, noiseTex, swing: 0.92, top: TOP, seat: [(SUB.w / 2) * SC, (SUB.d / 2) * SC], bed: (x, z) => ground(sp.x + x * cyw + z * syw, sp.z - x * syw + z * cyw), fine: quality.post }), g).userData.footprint = false;

        // ---- drops: every bar the bass slaps the water against the rock in a handful of places and throws a fan of
        // drops from each, and the snare a few more. Where a drop is, is worked out from the count alone: thrown, it
        // rises and falls back to the water. A bead with a glint on it, drawn out a little while it is fast and never
        // drawn smaller than a pixel (dimmer instead).
        const NDROP = HI ? 168 : MID ? 98 : 56, JETS = 7;
        const dg = new THREE.InstancedBufferGeometry(), dq = new THREE.PlaneGeometry(2, 2);
        dg.index = dq.index; dg.setAttribute('position', dq.attributes.position); dg.setAttribute('uv', dq.attributes.uv);
        { const rs = mulberry32(5150), s = new Float32Array(NDROP * 4); for (let i = 0; i < s.length; i++) s[i] = rs(); dg.setAttribute('seed', new THREE.InstancedBufferAttribute(s, 4)); }
        dg.instanceCount = NDROP; dg.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
        const dropM = new THREE.NodeMaterial(); dropM.transparent = true; dropM.depthWrite = false; dropM.blending = THREE.AdditiveBlending; dropM.fog = false;
        {
            const a = attribute('seed', 'vec4'), weak = step(0.64, a.w);
            const ph = uT.mul(RING_W / TAU).add(BAR0).sub(weak.mul(0.5)).sub(a.z.mul(0.03)), n = floor(ph), age = ph.sub(n).mul(BAR);
            const jet = floor(a.x.mul(JETS)), h1 = a.x.mul(JETS).sub(jet), h2 = TSL.fract(a.y.add(n.mul(0.75488))), h3 = TSL.fract(a.z.mul(7.13).add(n.mul(0.56984))), h4 = TSL.fract(a.w.mul(13.7).add(n.mul(0.31)));
            const th = TSL.fract(jet.mul(0.7548).add(n.mul(0.61803)).add(weak.mul(0.37))).mul(TAU).add(h1.sub(0.5).mul(0.4)), cs = TSL.cos(th), sn = sin(th);
            const vy = mix(1.6, 5.2, h3.mul(h3).mul(0.5).add(h3.mul(0.5))).mul(mix(1.0, 0.6, weak)), vr = mix(0.15, 1.5, h4), vt = h2.sub(0.5).mul(1.3), life = age.div(vy.mul(2 / 9.81)), on = step(life, 1.0);
            const vel = vec3(cs.mul(vr).sub(sn.mul(vt)), vy.sub(age.mul(9.81)), sn.mul(vr).add(cs.mul(vt)));
            const far = h2.mul(h4).mul(0.1).add(1.0);
            const p = vec3(cs.mul(3.5).mul(far).add(vel.x.mul(age)), vy.mul(age).sub(age.mul(age).mul(4.905)).add(0.03), sn.mul(3.7).mul(far).add(vel.z.mul(age)));
            const mv = TSL.modelViewMatrix.mul(TSL.vec4(p, 1.0)), vv = TSL.modelViewMatrix.mul(TSL.vec4(vel, 0.0)).xy;
            const big = TSL.fract(a.w.mul(7.9)), sz = mix(0.024, 0.07, big.mul(big)).mul(life.mul(-0.3).add(1.0));
            const px = mv.z.negate().mul(2.8).div(TSL.cameraProjectionMatrix.element(1).y.mul(TSL.screenSize.y));      // a pixel and a half, in metres, that far off
            const along = normalize(vv.add(vec2(1e-4, 1e-3))), reach = min(length(vel).mul(0.28), 1.5).add(1.0);
            const off = along.mul(positionGeometry.y.mul(reach)).add(vec2(along.y, along.x.negate()).mul(positionGeometry.x)).mul(max(sz, px)).mul(on);
            dropM.vertexNode = TSL.cameraProjectionMatrix.mul(TSL.vec4(mv.xy.add(off), mv.zw));
            const lit = daylight.mul(smoothstep(0.0, 0.05, life)).mul(smoothstep(1.0, 0.75, life)).mul(pow(saturate(sz.div(max(px, 1e-5))), 1.4)).mul(on);
            // the body of the drop is faint; what shows is the sky caught in it
            const q = uv().sub(0.5).mul(2.0), r = length(q);
            const bead = TSL.exp(r.mul(r).mul(-5.0)).mul(0.2).add(TSL.exp(length(q.sub(vec2(-0.2, 0.24))).pow(2.0).mul(-16.0)).mul(0.75));
            dropM.fragmentNode = TSL.vec4(TSL.varying(lit).mul(bead).mul(smoothstep(1.0, 0.7, r)), 1.0);
        }
        { const drops = new THREE.Mesh(dg, dropM); drops.frustumCulled = false; drops.renderOrder = 22; g.add(drops); }

        g.position.set(sp.x, 0, sp.z); g.rotation.y = yaw;
        if (water && water.uRipple) water.uRipple.value.set(sp.x, sp.z, 0.3, yaw);
        // a drum hit: up in a hundredth of a bar, away at its own rate; scaled to peak at one
        const hit = (f, fall) => (Math.exp(-fall * f) * (1 - Math.exp(-90 * f))) / (Math.pow(fall / (fall + 90), fall / 90) * (90 / (fall + 90)));
        sets.push({
            x: sp.x, z: sp.z, range: 700,
            show(near) { g.visible = near; },
            run(t) {
                // the kick lands as a crest comes out from under the rock, the snare half way to the next
                const bars = (RING_W * t) / TAU + BAR0, f = bars - Math.floor(bars), f2 = (f + 0.5) % 1;
                const kick = hit(f, 9), snare = hit(f2, 15);
                uKick.value = kick - 0.08; uSnare.value = snare - 0.05; uGlow.value = Math.max(kick, 0.55 * snare);
                uLevel.value = 0.14 + 0.86 * Math.max(hit(f, 4.5), 0.6 * hit(f2, 6));
            },
        });
    }

    // ==== the kettle over the crater ===================================================
    // Pterosaurs on the heat that comes off the lava: three wheeling the same way round on the rising
    // air, a pair chasing each other through them, and one that drops across the lake and climbs out.
    {
        const pl = P('games');
        const fx = pl.fwd[0], fz = pl.fwd[1], rx = -fz, rz = fx;
        const C = [pl.cam[0] + fx * 36, pl.cam[1] - 11, pl.cam[2] + fz * 36];
        const NB = quality.fauna >= 1 ? 6 : 4, SC = 2.0;
        // (lit by the sky alone, plus the lake's glow worked out for them: the lamp that lights the crater's walls is a
        // single point, and would burn out anything that flew close to it)
        const flock = createFlock(NB, { shadows: quality.fauna >= 1, noiseTex, moving: !!quality.taa, detail: quality.fauna >= 1 ? 1.25 : 0.8, lights: skyLights, glow: lava ? { x: lava.x, y: lava.y, z: lava.z, radius: 62, strength: 4 } : null }); group.add(flock.mesh);
        // (they keep below the lens and lean gently into their turns: level with it, or on one wing tip, a pterosaur is seen along the
        // edge of its wings, and that is a paddle)
        const KETTLE = [[19, 4.5, 0.4], [26, -0.5, 2.6], [31, 8.5, 4.6]];      // radius, height, where on the circle it starts
        // where each one is at a given moment (right, forward, up of the lake's middle): all of it a
        // function of time, so a still can be replayed
        // `wide` is 1 on a wide screen, where the page's panel takes the left of the view and the kettle stands
        // off to the right, and 0 on an upright one, where it draws in and stands further off to stay inside a narrow frame
        const way = (i, t, out, wide) => {
            let r, f, u;
            if (i < 3) { const k = KETTLE[i], a = (7.2 / k[0]) * t + k[2]; r = k[0] * Math.cos(a) + 2; f = k[0] * 0.72 * Math.sin(a) + 4; u = k[1] + 1.4 * Math.sin(0.23 * t + i * 2.1); }
            else if (i === 3) { const a = 0.4 * t + 2.2; r = 30 * Math.cos(a) + 1; f = 20 * Math.sin(a) + 2; u = 1.5 - 7.5 * Math.cos(a - 0.5) + 2.5 * Math.sin(2 * a); }            // the stoop: low over the lava on the near side
            else { const q = t - (i - 4) * 1.25; r = 22 * Math.sin(0.5 * q); f = 15 * Math.sin(1.0 * q + 0.6) + 4; u = 6 * Math.sin(0.75 * q + 1.0) + 1; }                       // tag, through a figure of eight
            out[0] = r * lerp(0.3, 0.72, wide) + 4 * wide; out[1] = u; out[2] = f * lerp(0.8, 0.9, wide) + 3 + 3 * wide;
            return out;
        };
        // Where two ways cross, one goes over and the other under, always the same one. And none of them comes up to the lens or down to the crust.
        const OVER = [4, 2, 5, 1, 0, 3], me = [0, 0, 0], it = [0, 0, 0];
        const path = (i, t, out, wide = 1) => {
            way(i, t, me, wide); const r = me[0], f = me[2]; let u = me[1];
            for (let j = 0; j < NB; j++) if (j !== i) { way(j, t, it, wide); u += (OVER[i] > OVER[j] ? 3 : -3) * ss(13, 2.5, Math.hypot(r - it[0], f - it[2])); }
            if (u > 8) u = 8 + (u - 8) * 0.35; else if (u < -5) u = -5 + (u + 5) * 0.35;
            out[0] = C[0] + rx * r + fx * f; out[1] = C[1] + u; out[2] = C[2] + rz * r + fz * f;
            return out;
        };
        const a0 = [0, 0, 0], a1 = [0, 0, 0], a2 = [0, 0, 0], stroke = {};
        let wideNow = 1;
        kettle = { count: NB, at: (i, t) => path(i, t, [0, 0, 0], wideNow) };
        sets.push({
            x: C[0], z: C[2], range: 520,
            show(near) { flock.mesh.visible = near; },
            run(t, dt, camera) {
                const D = 0.06, wide = cl((camera.aspect - 0.6) / 0.8, 0, 1);
                wideNow = wide;
                for (let i = 0; i < NB; i++) {
                    path(i, t, a0, wide); path(i, t + D, a1, wide); path(i, t + 2 * D, a2, wide);
                    const vx = (a1[0] - a0[0]) / D, vy = (a1[1] - a0[1]) / D, vz = (a1[2] - a0[2]) / D, sp = Math.hypot(vx, vz) || 1;
                    const yaw = Math.atan2(-vz, vx);
                    const rate = wrap(Math.atan2(-(a2[2] - a1[2]), a2[0] - a1[0]) - yaw) / D;
                    const bank = cl(-Math.atan(sp * rate / 9.8) * 0.75, -0.62, 0.62);
                    const pitch = Math.atan2(vy, sp) * 0.9;
                    // they flap to climb and to keep up, and hold their wings out the rest of the time
                    const climb = cl(0.1 + vy * 0.24, 0, 1), now_and_then = Math.pow(Math.max(0, Math.sin(t * 0.37 + i * 2.3)), 6) * 0.7;
                    const power = i < 3 ? Math.max(now_and_then, climb * 0.5) : Math.max(climb, now_and_then * 0.6);
                    wingStroke(t * 3.3 + i * 1.9, power, stroke);
                    // dropping fast, the wings come in
                    const tuck = cl(-vy * 0.06 - 0.1, 0, 0.45);
                    flock.set(i, a0[0], a0[1], a0[2], SC * (0.9 + 0.2 * ((i * 0.37) % 1)), yaw, bank, stroke.flap - tuck * 0.25, pitch, stroke.curl, stroke.fold + tuck, (i * 0.31) % 1);
                }
                flock.commit();
            },
        });
    }

    const _r = new THREE.Vector3(), _u = new THREE.Vector3(), _f = new THREE.Vector3();
    const update = (t, dt, camera) => {
        now = t; uT.value = t;
        camera.matrixWorld.extractBasis(_r, _u, _f); uCamRight.value.copy(_r); uCamUp.value.copy(_u);
        const cx = camera.position.x, cz = camera.position.z;
        for (const s of sets) { const near = Math.hypot(s.x - cx, s.z - cz) < s.range; if (s.show) s.show(near); if (near) s.run(t, dt, camera); }
        for (const s of systems) s.flush();
    };

    return {
        group, update, clear, stands, ready, stones, car, get kettle() { return kettle; },
        attach(f) { fauna = f; laptopReady(); },
        hoverApp(id) { henge.hover(id); },
    };
}
