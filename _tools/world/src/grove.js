// Draws the scanned plants (plants.js): many thousands of them, in very few draw calls.
//
// Every kind of plant has three weights and, for trees, a photograph of itself for the far distance. Which plant is
// drawn at which weight is worked out here, on the CPU, whenever the camera has moved: each weight of each kind is
// one instanced mesh whose list holds just the plants that are near enough and in view. Shadows have lists of their
// own, one for each of the sun's shadow maps, with the light weights in them.
import * as THREE from 'three/webgpu';
import {
    Fn, attribute, uniform, texture, vec2, vec3, vec4, float, mix, max, min, abs, clamp, normalize, dot, cross, sin, cos, length, fract, log2, sqrt, inverseSqrt, floor, atan, asin, select,
    positionLocal, positionWorld, cameraPosition, cameraViewMatrix, positionViewDirection, uv, saturate, fwidth, dFdx, dFdy, varying, step, faceDirection, normalView, interleavedGradientNoise, screenCoordinate,
} from 'three/tsl';
import { smoothstep, time, grain } from './tsl.js';

// ---- light through leaves ---------------------------------------------------------
// A leaf is lit from both sides: what falls on the side one sees is scattered back, what falls on the other comes
// through, greener and yellower than it went in. The second half is most of what makes a tree against the sun a tree.
class LeafLight extends THREE.PhysicalLightingModel {
    constructor(through, open, gloss) { super(); this.through = through; this.open = open; this.gloss = gloss; }
    direct(data, builder) {
        const lightColor = data.lightColor.mul(this.open), shine = vec3(0).toVar();
        super.direct({ ...data, lightColor, reflectedLight: { ...data.reflectedLight, directSpecular: shine } }, builder);
        data.reflectedLight.directSpecular.addAssign(shine.mul(this.gloss));
        // (and looked at against the sun every leaf glows, however it is turned: light goes on through one much as it came)
        const ahead = smoothstep(-0.1, 1.0, positionViewDirection.dot(data.lightDirection).negate());
        data.reflectedLight.directDiffuse.addAssign(lightColor.mul(this.through).mul(max(saturate(normalView.dot(data.lightDirection).negate()), ahead.mul(0.6))).mul(1 / Math.PI));
    }
    // What a leaf mirrors of the sky is as much light as it scatters, and none of it is green: left at full strength
    // it turns whatever stands in the shade pale and blue. Among leaves most of what would be mirrored is other leaves.
    indirect(builder) { super.indirect(builder); builder.context.reflectedLight.indirectSpecular.mulAssign(this.gloss.mul(this.open).mul(0.6)); }
}
export class LeafMaterial extends THREE.MeshStandardNodeMaterial {
    constructor(p) { super(p); this.through = vec3(0); this.open = float(1); this.gloss = float(1); }
    setupLightingModel() { return new LeafLight(this.through, this.open, this.gloss); }
}

export const qrot = (q, v) => v.add(cross(q.xyz, cross(q.xyz, v).add(v.mul(q.w))).mul(2));
const LEAFTINT = vec3(1.22, 1.38, 0.5);

export function createGrove({ data, quality, noiseTex, sunDir, uEye, uWind, windDir, group }) {
    const { tex, plants } = data;
    const bias = quality.taa ? -0.7 : 0;
    const iA = attribute('iA', 'vec4'), iB = attribute('iB', 'vec4'), aux = attribute('aux', 'vec4'), frame = attribute('frame', 'vec4');
    const ca = cos(iB.x), sa = sin(iB.x);
    const rotY = (v) => vec3(v.x.mul(ca).add(v.z.mul(sa)), v.y, v.z.mul(ca).sub(v.x.mul(sa)));

    // One weight hands over to the next by dissolving, pixel by pixel, never by changing size. The lighter one has
    // arrived in full before the heavier starts to go, so what dissolves does so in front of its own stand-in.
    const reach = (base) => length(base.xz.sub(uEye.xz)).add(max(uEye.y.sub(base.y).sub(60), 0).mul(0.8));
    const fadeOf = (from, to, last) => {
        const d = reach(iA.xyz), k = varying(vec2(from ? smoothstep(from.mul(0.92), from, d) : 1, to ? float(1).sub(smoothstep(last ? to.mul(0.78) : to, last ? to : to.mul(1.08), d)) : 1)), kIn = from ? k.x : null, kOut = to ? k.y : null, n = grain();
        let show = null; if (kIn) show = kIn.greaterThan(float(1).sub(n)); if (kOut) show = show ? show.and(kOut.greaterThan(n)) : kOut.greaterThan(n);
        return { on: kIn && kOut ? kIn.mul(kOut) : kIn || kOut, show, n };
    };
    // The trunk leans with the gust that is passing, its boughs rise and fall a little after it, and the ends of the
    // sprays tremble. Slow and small: nothing here moves further between two frames than the eye would follow.
    const moved = (sway, tip, ph) => Fn(() => {
        const p = rotY(positionLocal.mul(iA.w)), base = iA.xyz;
        const gust = texture(noiseTex, base.xz.mul(1 / 140).add(windDir.mul(time.mul(0.02)))).level(0).r.mul(1.5).add(0.15).mul(uWind);
        const t = time.mul(0.75).add(iB.w.mul(6.283)), tall = min(p.y.mul(0.045), 1.5);
        const lean = sin(t).mul(0.45).add(0.6).mul(tall.mul(tall)).mul(gust).mul(0.3);
        const q = t.mul(1.7).add(ph.mul(6.283)).add(p.x.mul(0.35));
        const bough = sin(q).mul(sway).mul(gust).mul(0.05).mul(iA.w.mul(0.5).add(0.5));
        const shake = sin(q.mul(2.3).add(p.z.mul(2.1))).mul(tip).mul(gust).mul(0.022);
        return p.add(vec3(windDir.x.mul(lean).add(shake), bough.add(shake.mul(0.6)).sub(lean.mul(0.1)), windDir.y.mul(lean).add(shake.mul(0.7))));
    })();
    const patch = texture(noiseTex, iA.xz.mul(1 / 260)).level(0).r;
    // no two plants quite the same green, and whole stands lean one way or the other
    const tint = varying(mix(vec3(0.82, 1.0, 0.98), vec3(1.16, 1.03, 0.84), saturate(iB.y.mul(0.65).add(patch.mul(0.5)).sub(0.08))).mul(iB.z));

    // ---- leaves
    // How a scanned leaf takes the light, whoever draws it: N, T and C are its own normal, the direction along its
    // picture and the way out of the crown; `wash` colours all of it, what is not leaf too. Returns whether this
    // pixel is leaf at all.
    const dress = (m, { N, T, C, a, tint, round, gloss = 1, wash = vec3(1), foot = float(1) }) => {
        const tx = texture(tex.leaves, uv()).bias(bias), rl = texture(tex.relief, uv()).bias(bias), B = cross(N, T);
        const nx = rl.r.mul(2).sub(1), ny = rl.g.mul(2).sub(1), nz = sqrt(max(float(1).sub(nx.mul(nx)).sub(ny.mul(ny)), 0.05));
        const Nw = normalize(normalize(T.mul(nx).add(B.mul(ny)).add(N.mul(nz))).mul(faceDirection).mul(1 - round).add(normalize(C).mul(round)));
        m.normalNode = Nw.transformDirection(cameraViewMatrix);
        const texel = uv().mul(vec2(tex.leaves.image.width, tex.leaves.image.height)), px = length(texel.fwidth()), broad = smoothstep(0.4, 0.75, rl.a), far = smoothstep(mix(1.4, 10.0, broad), mix(5.0, 28.0, broad), px);
        // Shrunk until its leaves are gone, a bough would be one flat stroke of green. What they did to it is put back:
        // tufts that catch the light, and dark between them.
        const tuft = texture(noiseTex, texel.div(620)).g.sub(0.5).mul(far);
        const col = tx.rgb.mul(mix(vec3(1), tint, rl.a)).mul(wash).mul(tuft.mul(1.3).add(1)); m.colorNode = vec4(col, 1);
        // deep in the crown little of the sky arrives, and what does has been through other leaves first
        const open = a.x.mul(mix(0.4, 1.0, rl.b)).mul(foot);
        m.aoNode = open; m.open = mix(0.42, 1.0, smoothstep(0.02, 0.45, a.x)).mul(mix(0.65, 1.0, rl.b)).mul(foot);
        m.through = col.mul(LEAFTINT).mul(rl.a);
        m.roughnessNode = mix(float(0.75), float(0.56), rl.a); m.gloss = float(gloss); m.metalnessNode = float(0); m.envMapIntensity = 0.9;
        // An outline as sharp as the picture allows, at every distance (plants.js keeps the leaves whole as they
        // shrink); only where a whole spray is no more than a few pixels is it as many of them as it has leaf in it.
        // Needles have no outline to keep: they are finer than a pixel almost at once, and a spray of them is a haze.
        const al = tx.a, sharp = saturate(al.sub(0.5).div(clamp(fwidth(al), 0.03, 0.55)).add(0.5));
        return quality.taa ? mix(sharp, saturate(al.add(tuft.mul(0.9)).mul(mix(1.4, 1.0, broad))), far).greaterThan(grain()) : al.greaterThan(0.5);
    };
    // the last hand's breadth above the soil gets next to no light: that is what stands a plant on the ground
    const footOf = () => mix(0.28, 1.0, smoothstep(-0.04, 0.36, varying(positionWorld.y.sub(iA.y))));
    const leafMaterial = ({ from = null, to = null, last = false, lens = false, round = 0.35, gloss = 1, edge = null, flat = false }) => {
        const m = new LeafMaterial({ side: THREE.DoubleSide }), fade = from || to ? fadeOf(from, to, last) : null, a = varying(aux);
        const p = moved(aux.y, aux.z, aux.w);
        m.positionNode = fade ? p.mul(step(0.0005, fade.on)).add(iA.xyz) : p.add(iA.xyz);
        const N = varying(rotY(qrot(frame, vec3(0, 0, 1)))), seen = dress(m, { N, T: varying(rotY(qrot(frame, vec3(1, 0, 0)))), C: varying(rotY(attribute('crown', 'vec4').xyz)), a, tint, round, gloss, foot: flat ? float(1) : footOf() });
        let mask = fade && fade.show ? seen.and(fade.show) : seen;
        // a card seen from its edge is a streak of paint: it bows out, and lets those behind it be seen
        if (edge) mask = mask.and(smoothstep(edge[0], edge[1], abs(dot(normalize(N), normalize(uEye.sub(positionWorld))))).greaterThan(fract(grain().mul(5.3).add(0.61))));
        if (lens) mask = mask.and(smoothstep(1.2, 2.6, length(positionWorld.sub(uEye))).greaterThan(grain()));
        m.maskNode = mask;
        return m;
    };

    // ---- wood
    const woodMaterial = ({ from = null, to = null, last = false, lens = false }) => {
        const m = new THREE.MeshStandardNodeMaterial(), fade = from || to ? fadeOf(from, to, last) : null, a = varying(aux);
        const p = moved(aux.y, float(0), float(0)); m.positionNode = fade ? p.mul(step(0.0005, fade.on)).add(iA.xyz) : p.add(iA.xyz);
        const layer = varying(aux.z.mul(255)).add(0.5).toInt(), st = uv();
        const c = texture(tex.bark, st).depth(layer).bias(bias), r = texture(tex.barkRelief, st).depth(layer).bias(bias);
        const N = normalize(varying(rotY(frame.xyz))), P = positionWorld;
        m.normalNode = Fn(() => {
            const p1 = dFdx(P), p2 = dFdy(P), u1 = dFdx(st), u2 = dFdy(st), q2 = cross(p2, N), q1 = cross(N, p1);
            const T = q2.mul(u1.x).add(q1.mul(u2.x)), B = q2.mul(u1.y).add(q1.mul(u2.y)), k = inverseSqrt(max(max(dot(T, T), dot(B, B)), 1e-12));
            const nx = r.r.mul(2).sub(1).mul(1.3), ny = r.g.mul(2).sub(1).mul(1.3);
            return normalize(T.mul(k).mul(nx).sub(B.mul(k).mul(ny)).add(N.mul(faceDirection.mul(0).add(1)))).transformDirection(cameraViewMatrix);
        })();
        // moss climbs the foot of a trunk, further on the side the sun never reaches
        const h = P.y.sub(varying(iA.y)), blot = texture(noiseTex, vec2(P.x.add(P.z).mul(0.21), P.y.mul(0.17))).g;
        const moss = smoothstep(0.45, 0.8, blot.add(smoothstep(3.2, 0.0, h).mul(0.5)).add(N.y.mul(0.35)).sub(dot(N, sunDir).mul(0.22)).sub(0.12)).mul(smoothstep(9, 1.0, h)).mul(0.75);
        m.colorNode = vec4(mix(c.rgb.mul(varying(iB.z).mul(0.35).add(0.7)).mul(mix(0.55, 1.0, smoothstep(0.0, 0.8, h))), vec3(0.035, 0.05, 0.012).mul(c.g.mul(4).add(0.6)), moss), 1);
        m.roughnessNode = mix(r.b.mul(0.5).add(0.5), float(0.95), moss); m.metalnessNode = float(0); m.aoNode = a.x.mul(mix(0.6, 1, r.b)).mul(mix(0.35, 1.0, smoothstep(-0.05, 0.7, h))); m.envMapIntensity = 0.9;
        let mask = fade ? fade.show : null; if (lens) { const near = smoothstep(0.9, 2.0, length(positionWorld.sub(uEye))).greaterThan(grain()); mask = mask ? mask.and(near) : near; }
        if (mask) m.maskNode = mask;
        return m;
    };

    // ---- the sun's view: no light, no picture, only what is in the way
    const still = interleavedGradientNoise(screenCoordinate.xy);
    const shadeLeaf = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }), shadeWood = new THREE.MeshBasicNodeMaterial();
    shadeLeaf.positionNode = moved(aux.y, aux.z, aux.w).add(iA.xyz); shadeWood.positionNode = moved(aux.y, float(0), float(0)).add(iA.xyz);
    shadeLeaf.maskShadowNode = texture(tex.leaves, uv()).a.greaterThan(mix(0.3, 0.7, still));
    shadeLeaf.colorNode = shadeWood.colorNode = vec4(0, 0, 0, 1);

    // ---- kinds of plant, by how far each weight of them reaches
    const K = quality.name === 'ultra' ? 1 : quality.name === 'high' ? 0.8 : 0.55;
    const CLASS = {
        // (their own photographs are larger where there is room for it, and take over the sooner)
        tree: { to: [48, 128, K === 1 ? 200 : 250], far: true, cast: [0, 1, 2], lens: true, round: [0.3, 0.42, 0.55], edge: [0.08, 0.32] },
        stand: { to: [34, 105, K === 1 ? 190 : 225], far: true, cast: [0, 1, 2], lens: true, round: [0.15, 0.25, 0.45] },       // palms and tree ferns
        bush: { to: [20, 58, 190], cast: [0, 1], lens: false, round: [0.3, 0.4, 0.55], edge: [0.02, 0.18] },
        plant: { to: [14, 38, 95], cast: [0], lens: false, round: [0.25, 0.35, 0.5] },
        herb: { to: [8, 20, 52], cast: [0], lens: false, round: [0.3, 0.4, 0.55] },
        mat: { to: [9, 24, 48], cast: [], lens: false, round: [0, 0, 0], flat: true },
        log: { to: [26, 150], cast: [0], lens: false, round: [0, 0, 0] },
    };
    for (const c of Object.values(CLASS)) {
        c.to = c.to.map((d) => d * K); c.u = c.to.map((d) => uniform(d));
        c.mats = c.to.map((_, l) => { const o = { from: l ? c.u[l - 1] : null, to: c.u[l], last: !c.far && l === c.to.length - 1, lens: c.lens && l === 0, round: c.round[l], gloss: [0.45, 0.32, 0.22][l], edge: c.edge, flat: c.flat }; return { leaf: leafMaterial(o), wood: woodMaterial(o) }; });
    }
    const KINDS = {};
    const kind = (cls, ...names) => { for (const n of names) if (plants[n]) KINDS[n] = { name: n, cls: CLASS[cls], plant: plants[n], list: [], lods: [], shade: [] }; };
    kind('tree', 'fir0', 'fir1', 'fir2', 'ash', 'laurel', 'gnarl');
    kind('stand', 'palm0', 'palm1', 'palm2', 'fern0', 'fern1');
    kind('bush', 'young0', 'young1', 'bush0', 'bush1', 'bush2', 'fern2', 'cycad0', 'cycad1');
    kind('plant', 'bracken0', 'bracken1', 'willow0', 'willow1', 'willow2', 'money0', 'money1', 'money2');
    kind('herb', 'sword0', 'sword1', 'sword2', 'sword3', 'nettle0', 'nettle1', 'nettle2', 'dock0', 'dock1', 'dock2', 'grass0', 'grass1', 'grass2', 'grass3', 'grass4', 'sedge0', 'sedge1', 'herb0', 'herb1', 'tuft0', 'tuft1');
    kind('mat', 'moss', 'litter0', 'litter1'); kind('log', 'log');

    const add = (name, x, y, z, s, yaw, hue, bright, seed) => { const k = KINDS[name]; if (k) k.list.push(x, y, z, s, yaw, hue, bright, seed); };

    // ---- lists
    const CELL = 40;
    const instanced = (geo, A, B, mat) => {
        const g = new THREE.InstancedBufferGeometry(); g.index = geo.index; for (const n of Object.keys(geo.attributes)) g.setAttribute(n, geo.attributes[n]);
        g.setAttribute('iA', A); g.setAttribute('iB', B); g.instanceCount = 1; const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.matrixAutoUpdate = false; group.add(m); return m;
    };
    const makeList = (k, lod, cap, mats, layer) => {
        const P = k.plant.lods[Math.min(lod, k.plant.lods.length - 1)], A = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4), B = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); A.setUsage(THREE.DynamicDrawUsage); B.setUsage(THREE.DynamicDrawUsage);
        const L = { A, B, cap, n: 0, tris: P.tris, meshes: [], sum: 0 };
        for (const [g, m] of [[P.leaf, mats.leaf], [P.wood, mats.wood]]) if (g) {
            const mesh = instanced(g, A, B, m); L.meshes.push(mesh);
            if (layer) { mesh.layers.set(layer); mesh.castShadow = true; mesh.receiveShadow = false; } else { mesh.castShadow = false; mesh.receiveShadow = true; }
        }
        return L;
    };
    const all = [], cells = new Map(); let total = 0, built = false;
    // everything planted is sorted into squares, and every list is given room for the thickest place on the island
    const build = () => {
        for (const k of Object.values(KINDS)) {
            const n = k.list.length / 8; if (!n) continue; total += n; k.id = all.length; all.push(k);
            const by = new Map(); for (let i = 0; i < n; i++) { const c = Math.floor(k.list[i * 8] / CELL + 500) * 1000 + Math.floor(k.list[i * 8 + 2] / CELL + 500); let l = by.get(c); if (!l) by.set(c, l = []); l.push(i); }
            const data = new Float32Array(n * 8); let o = 0;
            for (const [c, l] of by) {
                let cell = cells.get(c); if (!cell) cells.set(c, cell = { x: (Math.floor(c / 1000) - 500 + 0.5) * CELL, z: ((c % 1000) - 500 + 0.5) * CELL, lo: 1e9, hi: -1e9, has: [] });
                cell.has.push([k.id, o, l.length]);
                for (const i of l) { for (let m = 0; m < 8; m++) data[o * 8 + m] = k.list[i * 8 + m]; const y = data[o * 8 + 1], h = k.plant.h * data[o * 8 + 3]; if (y < cell.lo) cell.lo = y; if (y + h > cell.hi) cell.hi = y + h; o++; }
            }
            k.data = data; k.n = n; k.list = null;
            const room = (R) => { let best = 0; for (const c of by.keys()) { let s = 0; const r = Math.ceil(R / CELL) + 1, cx = Math.floor(c / 1000), cz = c % 1000; for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) { if (Math.hypot(Math.max(0, Math.abs(a) - 1), Math.max(0, Math.abs(b) - 1)) * CELL > R) continue; const l = by.get((cx + a) * 1000 + cz + b); if (l) s += l.length; } if (s > best) best = s; } return Math.min(n, best); };
            k.lods = k.cls.to.map((d, l) => makeList(k, l, room(d * 1.1 + 4), k.cls.mats[l], 0));
            if (quality.treeShadows || k.cls !== CLASS.tree) k.shade = k.cls.cast.filter((c) => c < quality.cascades).map((c) => ({ c, L: makeList(k, k.cls === CLASS.tree || k.cls === CLASS.stand ? (c === 2 ? 2 : 1) : 1, room([60, 135, quality.shadowFar][c] + 60), { leaf: shadeLeaf, wood: shadeWood }, c + 1) }));
        }
        built = true;
    };

    // ---- the far distance: every tree's own picture, taken from eight sides and three heights when the world starts
    const far = { meshes: [], count: 0 };
    const RINGS = [0.1, 0.6, 1.1], SIDES = 8;
    const bake = (renderer) => {
        const px = K === 1 ? 11 : K >= 0.8 ? 8.6 : 4.6, most = K === 1 ? 330 : 250, W = K >= 0.8 ? 2048 : 1024, list = all.filter((k) => k.cls.far), frames = [];
        // how much room each needs; the strips of eight go on shelves, the tallest first, each on the first with room left
        const strips = [], shelves = []; let H = 0;
        // (no taller than the shot it is made from, and no wider than an eighth of a shelf)
        for (const k of list) {
            const g = k.plant.lods[0]; let R = 0, T = 0; for (const q of [g.leaf, g.wood]) if (q) { const p = q.attributes.position.array; for (let i = 0; i < p.length; i += 3) { R = Math.max(R, Math.hypot(p[i], p[i + 2])); T = Math.max(T, p[i + 1]); } }
            R *= 1.02; T *= 1.01; k.far = { R, H: T, rings: [] };
            RINGS.forEach((e, r) => {
                const lo = -R * Math.sin(e) - 0.3, hi = T * Math.cos(e) + R * Math.sin(e), q = Math.min(px, most / (hi - lo), (W / SIDES - 4) / (2 * R)), w = Math.max(24, Math.ceil(2 * R * q / 4) * 4), h = Math.max(24, Math.ceil((hi - lo) * q / 4) * 4);
                strips.push({ k, r, e, w, h, lo, hi });
            });
        }
        strips.sort((a, b) => b.h - a.h || b.w - a.w);
        for (const s of strips) {
            let f = shelves.find((f) => f.x + s.w * SIDES <= W); if (!f) { shelves.push(f = { x: 0, y: H }); H += s.h; }
            s.k.far.rings[s.r] = [f.x, f.y, s.w, s.h, s.lo, s.hi]; for (let i = 0; i < SIDES; i++) frames.push([s.k, i, s.e, f.x + i * s.w, f.y, s.w, s.h, s.lo, s.hi]); f.x += s.w * SIDES;
        }
        H = Math.ceil(H / 256) * 256;
        const opt = { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, colorSpace: THREE.NoColorSpace };
        const color = new THREE.RenderTarget(W, H, opt), relief = new THREE.RenderTarget(W, H, opt), S = 4, big = K === 1 ? 1344 : 1024;
        const shot = new THREE.RenderTarget(big, big, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true });
        // the sitter, lit by nothing: its colours first, then which way it faces and how deep it lies
        const stage = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 400), flat = (o) => Object.assign(new THREE.MeshBasicNodeMaterial(o), { toneMapped: false, fog: false });
        const right = uniform(new THREE.Vector3()), up = uniform(new THREE.Vector3()), dirF = uniform(new THREE.Vector3());
        // (two sizes sharper than it would choose: what is between the needles has to be in the picture as gaps, and there are
        // sixteen samples to each of its pixels to take care of the rest)
        const lx = texture(tex.leaves, uv()).bias(-2), rl = texture(tex.relief, uv()), cut = lx.a.greaterThan(mix(0.3, 0.7, interleavedGradientNoise(screenCoordinate.xy))), a = varying(aux);
        const lc = flat({ side: THREE.DoubleSide }); lc.positionNode = positionLocal; lc.maskNode = cut; lc.fragmentNode = vec4(lx.rgb, 1);
        const N = varying(qrot(frame, vec3(0, 0, 1))), T = varying(qrot(frame, vec3(1, 0, 0))), B = varying(qrot(frame, vec3(0, 1, 0))), C = varying(attribute('crown', 'vec4').xyz), nx = rl.r.mul(2).sub(1), ny = rl.g.mul(2).sub(1);
        const face = (n) => vec4(dot(n, right).mul(0.5).add(0.5), dot(n, up).mul(0.5).add(0.5), a.x.mul(mix(0.45, 1, rl.b)), 1);
        const raw = T.mul(nx).add(B.mul(ny)).add(N.mul(sqrt(max(float(1).sub(nx.mul(nx)).sub(ny.mul(ny)), 0.05))));
        const ln = flat({ side: THREE.DoubleSide }); ln.positionNode = positionLocal; ln.maskNode = cut; ln.fragmentNode = face(normalize(normalize(raw).mul(select(dot(raw, dirF).lessThan(0), -1, 1)).mul(0.42).add(normalize(C).mul(0.58))));
        const layer = varying(aux.z.mul(255)).add(0.5).toInt();
        // (the roots are left out: they are under the ground, and the board stands in front of it)
        const above = varying(positionLocal.y), rooted = above.greaterThan(0.06);
        const wc = flat({}); wc.positionNode = positionLocal; wc.maskNode = rooted; wc.fragmentNode = vec4(texture(tex.bark, uv()).depth(layer).rgb.mul(0.9).mul(mix(0.4, 1.0, smoothstep(0.0, 1.2, above))), 1);
        const wn = flat({}); wn.positionNode = positionLocal; wn.maskNode = rooted; const wN = normalize(varying(frame.xyz)); wn.fragmentNode = vec4(dot(wN, right).mul(0.5).add(0.5), dot(wN, up).mul(0.5).add(0.5), a.x, 1);
        const leaf = new THREE.Mesh(new THREE.BufferGeometry(), lc), wood = new THREE.Mesh(new THREE.BufferGeometry(), wc); leaf.frustumCulled = wood.frustumCulled = false; stage.add(leaf, wood);
        // the print: sixteen samples of the shot to every pixel of it
        const wall = new THREE.Scene(), eye = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1), uUV = uniform(new THREE.Vector2()), uRoot = uniform(1), ink = flat({ depthTest: false, depthWrite: false });
        // (a picture that was rendered is read from its top edge downwards)
        const s0 = texture(shot.texture, vec2(uv().x.mul(uUV.x), float(1).sub(uv().y.mul(uUV.y)))).level(2), rgb = s0.rgb.div(max(s0.a, 0.02)); ink.fragmentNode = vec4(mix(rgb, sqrt(max(rgb, 0)), uRoot), s0.a); ink.blending = THREE.NoBlending;
        const print = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).translate(0.5, 0.5, 0), ink); print.frustumCulled = false; wall.add(print);
        const old = { rt: renderer.getRenderTarget(), auto: renderer.autoClear, color: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha() };
        renderer.autoClear = true; renderer.setClearColor(0x000000, 0);
        for (const t of [color, relief]) { renderer.setRenderTarget(t); renderer.clear(); }
        for (const [k, s, e, fx, fy, w, h, lo, hi] of frames) {
            const az = s / SIDES * Math.PI * 2, d = new THREE.Vector3(Math.cos(az) * Math.cos(e), Math.sin(e), Math.sin(az) * Math.cos(e)), R = k.far.R, g = k.plant.lods[0];
            dirF.value.copy(d); right.value.set(Math.sin(az), 0, -Math.cos(az)); up.value.crossVectors(d, right.value).normalize();
            // (the picture fills the lower left corner of the shot, four samples a side to the pixel)
            const kx = w * S / big, ky = h * S / big; uUV.value.set(kx, ky);
            cam.left = -R; cam.right = -R + 2 * R / kx; cam.bottom = lo; cam.top = lo + (hi - lo) / ky; cam.near = 0.1; cam.far = 200; cam.position.copy(d).multiplyScalar(100); cam.up.copy(up.value); cam.lookAt(0, 0, 0); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
            leaf.visible = !!g.leaf; wood.visible = !!g.wood; if (g.leaf) leaf.geometry = g.leaf; if (g.wood) wood.geometry = g.wood;
            print.position.set(fx / W, 1 - (fy + h) / H, 0); print.scale.set(w / W, h / H, 1);
            for (const [t, ml, mw, root] of [[color, lc, wc, 1], [relief, ln, wn, 0]]) {
                leaf.material = ml; wood.material = mw; uRoot.value = root; renderer.autoClear = true; renderer.setRenderTarget(shot); renderer.render(stage, cam);
                renderer.autoClear = false; renderer.setRenderTarget(t); renderer.render(wall, eye);
            }
        }
        renderer.setRenderTarget(old.rt); renderer.autoClear = old.auto; renderer.setClearColor(old.color, old.alpha); shot.dispose();
        far.color = color; far.relief = relief;

        // ---- and the board each is shown on: square to the camera, the four nearest pictures shared out among its pixels
        const from = CLASS.tree.u[2], m = new LeafMaterial(); m.side = THREE.DoubleSide;
        const S0 = attribute('s0', 'vec4'), S1 = attribute('s1', 'vec4'), S2 = attribute('s2', 'vec4'), S3 = attribute('s3', 'vec4');       // R, H, from; each ring: x, y, w, h in the atlas (lo and hi follow from R and H)
        const size = S0.xy.mul(iA.w), fadeFrom = S0.z, dist = reach(iA.xyz), kIn = varying(smoothstep(fadeFrom.mul(0.92), fadeFrom, dist));
        const mid = iA.xyz.add(vec3(0, size.y.mul(0.5), 0)), toEye = normalize(uEye.sub(mid)), el = asin(clamp(toEye.y, -1, 1));
        const boardR = normalize(vec3(toEye.z, 0, toEye.x.negate())), boardU = cross(toEye, boardR), q = positionLocal.xy;
        const half = size.x.max(1), vHalf = size.y.mul(cos(el)).mul(0.5).add(size.x.mul(abs(sin(el)))).add(0.3);
        const off = boardR.mul(q.x.mul(half)).add(boardU.mul(q.y.mul(vHalf)));
        m.positionNode = off.mul(step(0.0005, kIn)).add(mid);
        const rel = off.add(vec3(0, size.y.mul(0.5), 0)).div(iA.w);          // where on the tree this corner is, its foot at nought
        const yaw = atan(toEye.z, toEye.x).add(iB.x), turn = yaw.div(Math.PI * 2 / SIDES), i0 = floor(turn), fa = smoothstep(0.3, 0.7, varying(turn.sub(i0)));
        // (one picture hands over to the next within a few degrees: two crowns shown through each other for longer are one blur)
        const e0 = select(el.lessThan(RINGS[1]), float(0), float(1)), fe = smoothstep(0.25, 0.75, varying(clamp(select(el.lessThan(RINGS[1]), el.sub(RINGS[0]).div(RINGS[1] - RINGS[0]), el.sub(RINGS[1]).div(RINGS[2] - RINGS[1])), 0, 1)));
        const spot = (side, ring) => {
            const s = side.sub(floor(side.div(SIDES)).mul(SIDES)), az = s.mul(Math.PI * 2 / SIDES), e = select(ring.lessThan(0.5), float(RINGS[0]), select(ring.lessThan(1.5), float(RINGS[1]), float(RINGS[2])));
            const F = select(ring.lessThan(0.5), S1, select(ring.lessThan(1.5), S2, S3)), lo = S0.x.mul(sin(e)).negate().sub(0.3), hi = S0.y.mul(cos(e)).add(S0.x.mul(sin(e)));
            const w = az.sub(iB.x), r = vec3(sin(w), 0, cos(w).negate()), u = cross(vec3(cos(w).mul(cos(e)), sin(e), sin(w).mul(cos(e))), r), sx = dot(rel, r).div(S0.x).mul(0.5).add(0.5), sy = dot(rel, u).sub(lo).div(hi.sub(lo));
            return varying(vec4(sx, sy, F.x.add(F.z.mul(s.add(sx))), F.y.add(F.w.mul(float(1).sub(sy)))));          // (where on the picture, and where in the atlas)
        };
        const a0 = spot(i0, e0), a1 = spot(i0.add(1), e0), b0 = spot(i0, e0.add(1)), b1 = spot(i0.add(1), e0.add(1));
        // (the mip is worked out from the board, which has no seams, and not from the pick, which jumps from one picture to another)
        const lodAt = log2(max(length(a0.zw.fwidth().mul(vec2(W, H))), 0.001)).sub(0.7 + (quality.taa ? 0.5 : 0)).max(0);
        // Which picture a spot is taken from goes by the clump and not by the pixel: where one crown is wider than the
        // other, what is left of it on the way are sprigs of leaf, and not a halo of dots against the sky.
        const g1 = grain(), clump = texture(noiseTex, a0.xy.mul(1.3)).level(lodAt), pick = (n) => clamp(n.sub(0.5).mul(1.7).add(0.5).add(g1.sub(0.5).mul(0.12)), 0.02, 0.98), g2 = pick(clump.g), g3 = pick(clump.r);
        const side = fa.greaterThan(g2), ring = fe.greaterThan(g3), both = select(ring, select(side, b1, b0), select(side, a1, a0)), at = both.xy, st = both.zw;
        const inside = at.x.greaterThan(0.004).and(at.x.lessThan(0.996)).and(at.y.greaterThan(0.004)).and(at.y.lessThan(0.996));
        const tc = texture(color.texture, st).level(lodAt), tr = texture(relief.texture, st).level(lodAt);
        // (what the picture is too coarse to hold, tufts of leaf a hand or two across with dark between them, is put back)
        const tuft = texture(noiseTex, st.mul(vec2(W, H)).div(230)).level(lodAt).g.sub(0.5);
        const nxy = tr.rg.mul(2).sub(1), nw = normalize(varying(boardR).mul(nxy.x).add(varying(boardU).mul(nxy.y)).add(varying(toEye).mul(sqrt(max(float(1).sub(dot(nxy, nxy)), 0.04)))));
        m.normalNode = nw.transformDirection(cameraViewMatrix);
        const col = tc.rgb.mul(tc.rgb).mul(tint).mul(tuft.mul(1.1).add(1)); m.colorNode = vec4(col, 1); m.through = col.mul(LEAFTINT).mul(0.55); m.aoNode = tr.b;
        // out here no shadow map darkens the side turned from the sun, so the crown's own depth has to
        m.open = mix(0.36, 1.15, smoothstep(-0.4, 0.5, dot(nw, sunDir))).mul(mix(0.6, 1.0, smoothstep(0.1, 0.6, tr.b)));
        m.roughnessNode = float(0.8); m.gloss = float(0.2); m.metalnessNode = float(0); m.envMapIntensity = 0.9;
        // (an edge, and not a veil: a crown's thin top would come apart into dots)
        const cov = quality.taa ? mix(saturate(tc.a.add(tuft.mul(0.7)).sub(0.4).mul(3.2).add(0.5)), saturate(tc.a.mul(1.25)), saturate(lodAt.sub(0.6))).greaterThan(g1) : tc.a.greaterThan(0.4); m.maskNode = inside.and(cov).and(kIn.greaterThan(float(1).sub(fract(g1.mul(3.7).add(0.19)))));
        far.material = m;
        for (const k of list) {
            const g = new THREE.InstancedBufferGeometry(), f = k.far, c4 = (v) => new THREE.BufferAttribute(new Float32Array([...v, ...v, ...v, ...v]), 4); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
            g.setAttribute('s0', c4([f.R, f.H, k.cls.to[2], 0])); f.rings.forEach((r, i) => g.setAttribute('s' + (i + 1), c4([r[0] / W, r[1] / H, r[2] / W, r[3] / H])));
            const A = new Float32Array(k.n * 4), Bq = new Float32Array(k.n * 4); for (let i = 0; i < k.n; i++) for (let j = 0; j < 4; j++) { A[i * 4 + j] = k.data[i * 8 + j]; Bq[i * 4 + j] = k.data[i * 8 + 4 + j]; }
            g.setAttribute('iA', new THREE.InstancedBufferAttribute(A, 4)); g.setAttribute('iB', new THREE.InstancedBufferAttribute(Bq, 4)); g.instanceCount = k.n;
            const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.castShadow = false; mesh.receiveShadow = true; group.add(mesh); far.meshes.push(mesh); far.count += k.n;
        }
    };

    // ---- who is drawn this frame
    const fr = new THREE.Frustum(), pm = new THREE.Matrix4(), pl = new Float32Array(24), last = { m: new Float32Array(16), p: new Float32Array(16), any: false }, stats = { drawn: 0 };
    const RUN = Math.hypot(sunDir.x, sunDir.z) / sunDir.y, sx = -sunDir.x / Math.hypot(sunDir.x, sunDir.z), sz = -sunDir.z / Math.hypot(sunDir.x, sunDir.z);
    const inView = (x, y, z, r) => { for (let i = 0; i < 24; i += 4) if (pl[i] * x + pl[i + 1] * y + pl[i + 2] * z + pl[i + 3] < -r) return false; return true; };
    const put = (L, D, o) => { if (L.n >= L.cap) return; const i = L.n++ * 4, a = L.A.array, b = L.B.array; a[i] = D[o]; a[i + 1] = D[o + 1]; a[i + 2] = D[o + 2]; a[i + 3] = D[o + 3]; b[i] = D[o + 4]; b[i + 1] = D[o + 5]; b[i + 2] = D[o + 6]; b[i + 3] = D[o + 7]; };
    let csm = null, layered = false; const splits = [0, 55, 130, 320];
    const update = (camera) => {
        if (!built) return;
        // each of the sun's shadow maps sees the ordinary world and its own list of plants, and nobody else sees those
        if (csm && !layered && csm.lights.length) { csm.lights.forEach((l, i) => l.shadow.camera.layers.enable(i + 1)); layered = true; }
        if (csm && csm.breaks.length) for (let i = 0; i < csm.breaks.length; i++) splits[i + 1] = csm.breaks[i] * csm.maxFar;
        const mw = camera.matrixWorld.elements, pe = camera.projectionMatrix.elements; let same = last.any; for (let i = 0; i < 16 && same; i++) if (Math.abs(mw[i] - last.m[i]) > (i > 11 ? 0.02 : 0.0005) || Math.abs(pe[i] - last.p[i]) > 1e-4) same = false;
        if (same) return; last.any = true; last.m.set(mw); last.p.set(pe);
        pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse.copy(camera.matrixWorld).invert()); fr.setFromProjectionMatrix(pm, renderSystem); for (let i = 0; i < 6; i++) { const p = fr.planes[i]; pl[i * 4] = p.normal.x; pl[i * 4 + 1] = p.normal.y; pl[i * 4 + 2] = p.normal.z; pl[i * 4 + 3] = p.constant; }
        const cx = mw[12], cy = mw[13], cz = mw[14], fx = -mw[8], fy = -mw[9], fz = -mw[10], nC = quality.cascades;
        for (const k of all) { for (const L of k.lods) L.n = 0; for (const s of k.shade) s.L.n = 0; }
        for (const cell of cells.values()) {
            const up = Math.max(cy - cell.hi - 60, 0) * 0.8, dc = Math.max(0, Math.hypot(cell.x - cx, cell.z - cz) - CELL * 0.75) + up; if (dc > CLASS.tree.to[2] * 1.12 + 40) continue;
            for (const [id, o0, n] of cell.has) {
                const k = all[id], T = k.cls.to, end = T[T.length - 1] * 1.09, D = k.data, H = k.plant.h, R = Math.max(k.plant.r, H * 0.5), sh = k.shade.length;
                if (dc > end + (sh > 2 ? 30 : 0)) continue;
                for (let i = o0; i < o0 + n; i++) {
                    const o = i * 8, x = D[o], y = D[o + 1], z = D[o + 2], s = D[o + 3], d = Math.hypot(x - cx, z - cz) + Math.max(cy - y - 60, 0) * 0.8, h = H * s, r = R * s + 0.6;
                    if (d < end && inView(x, y + h * 0.5, z, r)) for (let l = 0; l < T.length; l++) if (d < T[l] * 1.09 && (!l || d > T[l - 1] * 0.91)) put(k.lods[l], D, o);
                    if (!sh) continue;
                    // its shadow lies along the ground, down the sun: is any of that, or any of the plant, in what this map covers?
                    const run = h * RUN;
                    for (let j = 0; j < sh; j++) {
                        const S = k.shade[j], z0 = splits[S.c], z1 = splits[S.c + 1];
                        if (k.cls !== CLASS.tree && k.cls !== CLASS.stand && d > T[1] * 1.3) continue;
                        for (let t = 0; t < 4; t++) { const q = t / 3, px = x + sx * run * q, py = y + h * 0.5 * (1 - q), pz = z + sz * run * q, dep = (px - cx) * fx + (py - cy) * fy + (pz - cz) * fz, m = r * 0.8 + run * 0.17 + 3; if (dep > z0 - m && dep < z1 + m && inView(px, py, pz, m)) { put(S.L, D, o); break; } if (run < 2) break; }
                    }
                }
            }
        }
        stats.drawn = 0;
        const flush = (L) => { const on = L.n > 0; for (const m of L.meshes) { m.visible = on; m.geometry.instanceCount = L.n; } if (!on) return; stats.drawn += L.n * L.tris; L.A.clearUpdateRanges(); L.B.clearUpdateRanges(); L.A.addUpdateRange(0, L.n * 4); L.B.addUpdateRange(0, L.n * 4); L.A.needsUpdate = L.B.needsUpdate = true; };
        for (const k of all) { for (const L of k.lods) flush(L); for (const s of k.shade) flush(s.L); }
    };
    let renderSystem = THREE.WebGLCoordinateSystem;
    // one of everything in a row, for looking at the plants themselves
    const row = (x0, z0, dx, dz, ground) => { const out = []; let t = 0; for (const k of all) { const r = Math.max(0.6, k.plant.r); t += r * 1.1; const x = x0 + dx * t, z = z0 + dz * t; t += r * 1.1; out.push({ name: k.name, x, z, y: ground(x, z), h: k.plant.h, tris: k.plant.lods.map((l) => l.tris) }); } return out; };
    return {
        row, KINDS, plants, dress, add, build, update, stats, tex, leafMaterial, woodMaterial, get total() { return total; }, far,
        start(renderer, shadowNode) { renderSystem = renderer.coordinateSystem; csm = shadowNode; if (built) bake(renderer); },
    };
}
