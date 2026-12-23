// The lava lake in the crater. What floats on it is a skin of cooled rock, broken into rafts that drift and turn
// against each other; the melt shows only where two of them part, as a thin line that runs from yellow through
// orange to a red too dull to see within a hand's breadth. Everything that glows here is given a temperature,
// and the colour and the brightness both come from that. In a few places the melt wells up, breaks the skin
// small and throws clots of itself into the air. All of it is worked out from the island's clock.
import * as THREE from 'three/webgpu';
import {
    Fn, attribute, texture, vec2, vec3, vec4, float, mix, max, min, abs, normalize, dot, cross, sin, cos, exp, length, floor, fract, select, step, int, dFdx, dFdy, lights, property,
    positionGeometry, positionWorld, cameraPosition, cameraViewMatrix, uv, saturate, varying,
} from 'three/tsl';
import { smoothstep, time } from './tsl.js';
import { mulberry32, lerp } from './noise.js';
import { VOLCANO } from './island.js';
import { createSparks } from './fx.js';
import { CRUST, bent, toView } from './kit.js';

// What a body at T kelvin looks like here. A real one is a hundred times brighter at 1400 than at 900, and film shows
// anything that bright as cream; what the eye sees on a lake of lava by day is a dull red skin, orange where it
// tears and yellow, all but white, where it is open. So the brightness is held in and the steps are set by colour.
const glowOf = (T) => {
    const h = saturate(T.sub(640).div(780)), dull = smoothstep(0.32, 0.6, h);
    const c = mix(vec3(0.3, 0.009, 0).mul(dull.mul(dull)), vec3(0.62, 0.07, 0.001), smoothstep(0.54, 0.74, h));
    return mix(mix(c, vec3(1.15, 0.36, 0.01), smoothstep(0.72, 0.87, h)), vec3(3.1, 1.95, 0.27), smoothstep(0.86, 1.0, h));
};
const hash2 = Fn(([p]) => fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))).mul(43758.5453)));

// rafts: the plane shared out among points that wander. xy: which one this is, z: how far its edge is (in cells),
// and the way from here to its middle
const rafts = (p, rate) => {
    const c = floor(p).toVar(), f = fract(p).toVar(), near = float(9).toVar(), way = vec2(0).toVar(), id = vec2(0).toVar(), edge = float(9).toVar();
    const spot = (i, j) => { const g = vec2(i, j), h = hash2(c.add(g)); return g.add(0.5).add(sin(h.mul(6.2831).add(time.mul(h.yx.add(0.4)).mul(rate))).mul(0.36)).sub(f); };
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const o = spot(i, j).toVar(), d = dot(o, o).toVar(), is = d.lessThan(near); way.assign(select(is, o, way)); id.assign(select(is, c.add(vec2(i, j)), id)); near.assign(min(near, d)); }
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const o = spot(i, j).toVar(), a = o.sub(way).toVar(), l = dot(a, a); edge.assign(min(edge, select(l.greaterThan(1e-5), dot(o.add(way).mul(0.5), a.div(l.max(1e-5).sqrt())), 9))); }
    return { id, edge, way };
};

// where the melt comes up: x, z from the middle of the lake, how wide, how strong
export const WELLS = [[15, 9, 4.4, 1], [-14, -11, 3.4, 0.8], [-4, 21, 3.0, 0.68]];

export function createLava({ island, terrain, quality, surf, noiseTex, uActivity, skyLights }) {
    const group = new THREE.Group(); group.name = 'lava';
    const ground = (x, z) => island.heightAt(x, z), rnd = mulberry32(1669), X = VOLCANO.x, Z = VOLCANO.z, fine = quality.post > 0;
    let y = -1e9; for (let a = 0; a < 6.283; a += 0.3) for (const r of [0, 10, 20, 30, 36]) y = Math.max(y, ground(X + Math.cos(a) * r, Z + Math.sin(a) * r));
    y += 1.7;                                            // over the highest point of the floor: the lake covers it all and meets the walls

    const m = new THREE.MeshStandardNodeMaterial(); m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -4;
    const q = positionWorld.xz.sub(vec2(X, Z));
    const cover = float(y).sub(terrain.gridHeight(positionWorld.xz)).toVar();              // how deep it stands over the rock here
    // (it thins away to nothing at its shore: the ground far off is drawn in big triangles, and a lake that
    // ended in a line would end along their edges)
    m.transparent = true; m.opacityNode = smoothstep(0.12, 0.7, cover); m.maskNode = cover.greaterThan(0.05);

    // how far the wall is: its distance from the middle is measured once all the way round, and goes with the disc's rim
    const shoreAt = attribute('shore', 'vec2'), wall = shoreAt.x.oneMinus().mul(shoreAt.y).sub(0.9);      // (the carved rock stands a stride in front of the land's own slope)
    const leaning = property('vec3', 'lavaLean');
    const lake = Fn(() => {
        // the whole skin drifts to the south-east, and swirls slowly as it goes
        const at = q.sub(vec2(0.11, 0.07).mul(time)), sw = texture(noiseTex, q.mul(0.0052).add(vec2(time.mul(0.0011), time.mul(-0.0008)))).rg.sub(0.5);
        const base = at.add(sw.mul(9.0)).toVar();
        // a tear does not run straight: it zigzags, in big steps and small
        const z1 = texture(noiseTex, base.mul(0.031)).rg.sub(0.5), z2 = texture(noiseTex, base.mul(0.117)).gr.sub(0.5), z3 = texture(noiseTex, base.mul(0.46)).gr.sub(0.5);
        const torn = base.add(z1.mul(5.2)).add(z2.mul(1.9)).add(z3.mul(0.55)).toVar();
        const well = float(0).toVar(); for (const [wx, wz, r, k] of WELLS) well.assign(max(well, smoothstep(r * 2.6, r * 0.25, length(q.sub(vec2(wx, wz)).add(sw.mul(7.0)))).mul(k)));
        const CELL = 9.5, A = rafts(torn.div(CELL), 0.055), dA = A.edge.mul(CELL).max(0).toVar();
        const h = hash2(A.id).toVar(), h2 = hash2(A.id.add(17.3)).toVar();
        // how lively a stretch of seam is: some are open and running, some have closed and gone dark
        const life = texture(noiseTex, base.mul(0.0125).add(vec2(time.mul(0.0017), 0.31))).r, open = smoothstep(0.3, 0.62, life.add(well.mul(0.35))).toVar();
        // near a well the skin is young and breaks small
        let dB = float(9), tile = h2.x;
        if (fine) { const B = rafts(torn.add(z2.mul(1.2)).div(2.7), 0.16); dB = B.edge.mul(2.7).max(0); tile = hash2(B.id.add(5.1)).x; }
        const young = saturate(well.mul(1.15).add(exp(dA.mul(-0.55)).mul(open).mul(0.55))).toVar();

        // the skin: each raft carries its own piece of it, turned its own way
        const a = h.x.mul(6.2831).add(sin(time.mul(0.013).add(h.y.mul(40))).mul(0.14)), cs = cos(a), sn = sin(a), turn = (v) => vec2(v.x.mul(cs).sub(v.y.mul(sn)), v.x.mul(sn).add(v.y.mul(cs)));
        // (ropes no wider than a hand on one raft, twice that on the next: a lake with one size of fold looks as small as a pan)
        const S = mix(float(0.15), float(0.26), h2.y), rel = base.sub(A.id.add(0.5).mul(CELL)), uvA = turn(rel).mul(S).add(h2.mul(7));
        let skin = vec4(0.5, 0, 0.4, 0.5), lean = vec2(0, 0);
        if (surf.kit) {
            const gx = turn(dFdx(base)).mul(S.mul(0.6)), gy = turn(dFdy(base)).mul(S.mul(0.6)), K = surf.kit;
            skin = texture(K.tilesC, uvA).depth(int(CRUST)).grad(gx, gy).toVar();
            const b = texture(K.tilesN, uvA).depth(int(CRUST)).grad(gx, gy).rg.mul(2).sub(1); lean = vec2(b.x.mul(cs).add(b.y.mul(sn)), b.y.mul(cs).sub(b.x.mul(sn)));
        } else { const r = texture(noiseTex, uvA.mul(2.0)); skin = vec4(r.g, smoothstep(0.12, 0.04, r.a), r.r, r.g); }

        // The skin is thrown into ropes where it was pushed, along the edges and in streams across; between them lie plates
        // that set flat, each tipped a little its own way and parted from the next by a dark joint
        const ropy = smoothstep(0.5, 0.62, h.y.mul(0.35).add(z1.x.add(0.5).mul(0.4)).add(z2.x.add(0.5).mul(0.3)).add(exp(dA.mul(-1.4)).mul(0.16)).sub(well.mul(0.1))).toVar();
        const joint = max(smoothstep(0.13, 0.03, dB).mul(ropy.oneMinus()), smoothstep(0.2, 0.05, dA)).toVar();

        // ---- how hot. The melt itself is at 1420 K; skin over it loses heat by the minute
        const w = mix(0.07, 0.55, open.mul(open)).mul(mix(0.5, 1.5, z3.x.add(0.5))).add(well.mul(0.35));
        const seam = exp(dA.div(w).negate().mul(1.15)), warm = exp(dA.mul(-0.95)).mul(open);
        const small = smoothstep(0.2, 0.0, dB).mul(smoothstep(0.35, 0.95, young.add(z2.y.mul(0.8))));
        // (cracks of the skin itself: they glow where it is thin)
        const tear = skin.y.mul(saturate(young.mul(1.4).sub(0.12)));
        const roil = texture(noiseTex, q.mul(0.09).add(sw.mul(3.0)).add(vec2(time.mul(0.021), time.mul(-0.034)))).g;
        const spill = smoothstep(0.62, 1.05, well.add(roil.mul(0.75)).sub(0.12)).mul(mix(1.0, 0.5, smoothstep(0.12, 0.75, dB.add(skin.x.sub(0.5).mul(0.5)))));
        const heat = max(max(seam.mul(mix(0.78, 1.0, open)), small.mul(0.86)), max(tear.mul(0.8), max(warm.mul(0.42).mul(mix(0.7, 1.2, skin.x)), spill.mul(mix(0.78, 1.0, roil))))).toVar();
        // Against the walls most of the skin has frozen fast: a shelf of old crust, here three strides wide, there gone. The
        // rafts scrape along its outer edge and tear a thin line open, in places only; and where there is no shelf the
        // melt is sucked under at the rock itself, for a few metres, and then nothing again
        const fast = texture(noiseTex, positionWorld.xz.mul(0.0173)), chip = texture(noiseTex, positionWorld.xz.mul(0.19)).rg.sub(0.5), lick = texture(noiseTex, positionWorld.xz.mul(0.071).add(vec2(time.mul(0.021), time.mul(0.013)))).g;
        const shelf = smoothstep(0.42, 0.68, fast.g).mul(5.6).add(chip.x.mul(2.2)).add(chip.y.mul(1.1)).sub(0.35), on = smoothstep(-0.12, 0.12, shelf.sub(wall)), torn2 = exp(abs(shelf.sub(wall)).div(mix(0.05, 0.3, lick)).negate()).mul(smoothstep(0.4, 0.56, lick.mul(0.7).add(fast.b.mul(0.35))));
        const under = smoothstep(1.7, 0.2, wall.add(chip.x.mul(2.4))).mul(smoothstep(0.42, 0.6, lick.mul(0.6).add(fast.r.mul(0.45)))).mul(on.oneMinus());
        heat.assign(max(mix(heat.mul(smoothstep(0.1, 0.9, cover)), tear.mul(0.62).mul(smoothstep(0.5, 0.7, lick)), on), max(torn2.mul(mix(0.7, 0.95, lick)), under.mul(0.92))));
        leaning.assign(vec3(lean.x, 0, lean.y).mul(mix(0.3, 1.25, ropy)).add(vec3(sin(tile.mul(90)), 0, cos(tile.mul(70))).mul(ropy.oneMinus()).mul(0.16)).add(vec3(z3.x, 0, z3.y).mul(0.35)).add(vec3(z1.x, 0, z1.y).mul(0.35)).add(vec3(A.way.x, 0, A.way.y).mul(-0.22).mul(smoothstep(1.6, 0.0, dA))));
        const T = mix(float(640), float(1420), heat.pow(0.8));
        return vec4(T, dA, mix(mix(float(0.4), skin.x, 0.5), skin.x, ropy).mul(mix(tile.mul(1.1).add(0.4), 0.95, ropy)).mul(joint.mul(-0.85).add(1)), h.y).toVar();
    });
    // (the picture is needed for the colour, the lean and the glow: all three are read out of one pass)
    const L = lake().toVar();
    const plateTone = mix(0.35, 1.45, L.w), rim = smoothstep(1.3, 0.15, L.y);
    // fresh skin is black glass, old skin is dull and has gone silver
    m.colorNode = mix(vec3(0.007, 0.0062, 0.006), vec3(0.058, 0.054, 0.052), L.z.mul(plateTone)).mul(mix(1.0, 0.55, rim));
    m.roughnessNode = mix(float(0.5), float(0.85), L.z);
    m.normalNode = toView(bent(vec3(0, 1, 0), leaning.add(L.x.mul(0)), 1.0));
    if (skyLights) m.lightsNode = lights(skyLights);                                       // (lit by the sky alone: the lamp that reddens the walls hangs right over it)
    m.emissiveNode = glowOf(L.x).mul(uActivity.mul(0.45).add(0.84));
    const RIM = 58, g = new THREE.CircleGeometry(RIM, fine ? 160 : 64); g.rotateX(-Math.PI / 2);
    {
        const gp = g.attributes.position, sh = new Float32Array(gp.count * 2); let mean = 0;
        for (let i = 1; i < gp.count; i++) { const c = gp.getX(i) / RIM, e = gp.getZ(i) / RIM; let r = 12; while (r < RIM && ground(X + c * r, Z + e * r) < y) r += 0.25; sh[i * 2] = RIM / r; sh[i * 2 + 1] = r; mean += r / (gp.count - 1); }
        sh[1] = mean; g.setAttribute('shore', new THREE.BufferAttribute(sh, 2));
    }
    const mesh = new THREE.Mesh(g, m); mesh.position.set(X, y, Z); mesh.name = 'lake'; group.add(mesh);

    // ---- clots thrown up where it wells: flung, drawn out by their speed, going from yellow to a dull red as they fall
    if (fine) {
        const N = quality.post > 1 ? 330 : 150, quad = new THREE.PlaneGeometry(2, 2), geo = new THREE.InstancedBufferGeometry(); geo.index = quad.index; geo.setAttribute('position', quad.attributes.position); geo.setAttribute('uv', quad.attributes.uv);
        const sd = new Float32Array(N * 4), wl = new Float32Array(N * 4);
        for (let i = 0; i < N; i++) { const k = WELLS[i % 9 < 5 ? 0 : i % 9 < 7 ? 1 : 2]; for (let j = 0; j < 4; j++) sd[i * 4 + j] = rnd(); wl.set([k[0], k[1], k[2], k[3]], i * 4); }
        geo.setAttribute('sd', new THREE.InstancedBufferAttribute(sd, 4)); geo.setAttribute('wl', new THREE.InstancedBufferAttribute(wl, 4)); geo.instanceCount = N; geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(X, y, Z), 60);
        const s = attribute('sd', 'vec4'), k = attribute('wl', 'vec4'), burst = floor(s.x.mul(6)), life = burst.mul(0.19).add(1.35), turn = time.div(life).add(burst.mul(0.37)).add(s.w.mul(0.09)).add(k.x.mul(0.13)), n = floor(turn), t = fract(turn).mul(life);
        const r = hash2(vec2(n, s.y.mul(91.7))), r2 = hash2(vec2(n.add(0.5), s.z.mul(57.3)));
        // (they come in bursts, half a hundred at a time: one clot alone in the air hangs there like a thing) and each well
        // breathes: now it only spits, now it stands up
        const breath = sin(time.mul(0.9).add(k.x)).mul(0.35).add(sin(time.mul(2.3).add(k.y)).mul(0.25)).add(0.6).max(0.12), up = mix(3.6, 12.0, r.x.mul(r.x)).mul(k.w.mul(0.45).add(0.6)).mul(breath.mul(0.5).add(0.62));
        const ang = r.y.mul(6.2831), side = mix(0.3, 3.4, r2.x.mul(r2.x)), v0 = vec3(cos(ang).mul(side), up, sin(ang).mul(side)), from = vec3(k.x.add(X), y, k.y.add(Z)).add(vec3(cos(ang), 0, sin(ang)).mul(r2.y.mul(k.z).mul(0.24)));
        const vel = v0.sub(vec3(0, 9.8, 0).mul(t)), p = from.add(v0.mul(t)).sub(vec3(0, 4.9, 0).mul(t.mul(t)));
        const toEye = normalize(cameraPosition.sub(p)), alongV = normalize(vel.sub(toEye.mul(dot(vel, toEye))).add(vec3(0, 1e-4, 0))), across = normalize(cross(alongV, toEye));
        const size = mix(0.045, 0.34, s.z.mul(s.z).mul(s.z)).mul(smoothstep(0.0, 0.9, t.div(life)).mul(-0.6).add(1)).mul(r.x.mul(-0.6).add(1)).mul(k.w.mul(0.5).add(0.5)), alive = step(float(y).sub(0.15), p.y);
        const cm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }); cm.fog = false;
        cm.positionNode = p.add(across.mul(positionGeometry.x.mul(size))).add(alongV.mul(positionGeometry.y.mul(size).mul(length(vel).mul(0.16).add(1.0)))).mul(alive);
        const T = varying(float(1430).sub(t.mul(mix(150.0, 330.0, r.x)).mul(mix(1.6, 0.8, s.z)))), ragged = texture(noiseTex, uv().mul(vec2(0.5, 0.8)).add(s.xy.mul(7)).add(t.mul(0.3))).g.sub(0.5), d = length(uv().sub(0.5).mul(vec2(2, 2).mul(mix(1.0, 1.7, uv().y)))).add(ragged.mul(2.1));
        cm.colorNode = glowOf(T).mul(smoothstep(1.0, 0.55, d)).mul(uActivity.mul(0.5).add(0.9)); cm.opacityNode = float(1);
        const clots = new THREE.Mesh(geo, cm); clots.renderOrder = 21; clots.name = 'clots'; group.add(clots);
    }
    // the air over it glows: a few soft sheets of light stacked above the lake, thinning as they rise
    {
        const gm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
        const r = length(uv().sub(0.5).mul(2.0)), lift = positionWorld.y.sub(y);
        const wisp = texture(noiseTex, positionWorld.xz.mul(0.011).add(vec2(time.mul(0.006), lift.mul(0.02)))).r;
        // (seen edge-on a sheet would show as a line: it fades as the eye comes level with it)
        const edgeOn = smoothstep(0.03, 0.2, abs(normalize(cameraPosition.sub(positionWorld)).y));
        gm.colorNode = vec3(1.0, 0.145, 0.013).mul(smoothstep(1.0, 0.1, r).pow(1.6)).mul(wisp.mul(1.1).add(0.3)).mul(exp(lift.mul(-0.07))).mul(edgeOn).mul(uActivity.mul(0.3).add(0.55)).mul(0.015);
        gm.fog = false;
        const sheet = new THREE.CircleGeometry(74, 40); sheet.rotateX(-Math.PI / 2);
        for (const h of [1.5, 4, 7.5, 12, 18]) { const s = new THREE.Mesh(sheet, gm); s.position.set(X, y + h, Z); s.renderOrder = 19; s.frustumCulled = false; group.add(s); }
    }
    if (fine) group.add(createSparks({ count: quality.post >= 2 ? 700 : 260, origin: [X, y + 0.4, Z], radius: 44, height: 58, life: 8, size: 0.13, spread: 5.5, drift: [9, 3.5], gain: 7, amount: uActivity.mul(0.8).add(0.2), seed: 11 }));
    // by day it lights the foot of the walls and no more
    const lamp = new THREE.PointLight(0xff6a1e, 0, 66, 2); lamp.position.set(X, y + 4, Z); group.add(lamp);
    const update = (t) => { lamp.intensity = (5200 + 600 * Math.sin(t * 0.6)) * (0.6 + 0.4 * uActivity.value); };
    return { group, update, at: { x: X, y, z: Z } };
}
