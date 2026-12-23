// The lava lake in the crater. What floats on it is a skin of cooled rock, broken into rafts that drift and turn
// against each other; the melt shows only where two of them part, as a thin line that runs from yellow through
// orange to a red too dull to see within a hand's breadth. Everything that glows here is given a temperature,
// and the colour and the brightness both come from that. In a few places the melt wells up, breaks the skin
// small and throws clots of itself into the air. All of it is worked out from the island's clock.
import * as THREE from 'three/webgpu';
import {
    Fn, If, attribute, texture, vec2, vec3, vec4, float, mix, max, min, abs, normalize, dot, cross, sin, cos, exp, length, floor, fract, select, step, int, dFdx, dFdy, lights, property, normalWorld,
    positionGeometry, positionWorld, cameraPosition, uv, saturate, varying,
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
    const c = mix(vec3(0.3, 0.009, 0).mul(dull.mul(dull)), vec3(0.62, 0.07, 0.001), smoothstep(0.5, 0.72, h));
    return mix(mix(mix(c, vec3(1.2, 0.33, 0.008), smoothstep(0.68, 0.84, h)), vec3(2.3, 1.05, 0.07), smoothstep(0.8, 0.94, h)), vec3(4.0, 2.75, 0.62), smoothstep(0.93, 1.0, h));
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

// The big plates. They lie long in the direction the skin is carried (their cells are drawn out along it), and not every
// seam between two of them is open: whether it is belongs to the pair, and where the skin lies quiet most are closed, so
// that several cells make one large plate of no regular shape. hot: the brightest of the seams near a point, warm: what
// they shine on beside them; thin: how a seam's width varies along it, slack: where along it it closes
const FLOW = [0.8437, 0.5369], LONG = 14.5, BROAD = 8.2, CELL = 10.5;
const plates = (at, rate, torn, thin, slack) => {
    const p = vec2(at.x.mul(FLOW[0]).add(at.y.mul(FLOW[1])).div(LONG), at.y.mul(FLOW[0]).sub(at.x.mul(FLOW[1])).div(BROAD)).toVar();
    const c = floor(p).toVar(), f = fract(p).toVar(), near = float(9).toVar(), way = vec2(0).toVar(), mine = vec2(0).toVar(), edge = float(9).toVar(), hot = float(0).toVar(), warm = float(0).toVar();
    const spot = (g) => { const h = hash2(c.add(g)); return g.add(0.5).add(sin(h.mul(6.2831).add(time.mul(h.yx.add(0.4)).mul(rate))).mul(0.4)).sub(f); };
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const o = spot(vec2(i, j)).toVar(), d = dot(o, o).toVar(), is = d.lessThan(near); way.assign(select(is, o, way)); mine.assign(select(is, vec2(i, j), mine)); near.assign(min(near, d)); }
    // (its neighbours are looked for round the nearest one: round the cell one stands in a few would be missed, and a seam cut off)
    const id = c.add(mine).toVar();
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const g = mine.add(vec2(i, j)).toVar(), o = spot(g).toVar(), a = o.sub(way).toVar(), l = dot(a, a).toVar(), d = select(l.greaterThan(1e-5), dot(o.add(way).mul(0.5), a.div(l.max(1e-5).sqrt())), 9).toVar();
        edge.assign(min(edge, d));
        const m = d.max(0).mul(CELL).toVar();
        // (a seam shines a few strides and no further: of the far ones nothing needs to be known)
        If(m.lessThan(4.5), () => {
            const pair = hash2(id.add(c).add(g)).x, open = smoothstep(0, 0.45, pair.sub(mix(0.8, 0.02, torn)).add(slack)).toVar();
            hot.assign(max(hot, exp(m.div(mix(0.05, 0.6, open.mul(open)).mul(thin)).mul(-1.15)).mul(mix(0.47, 1.0, smoothstep(0.0, 0.6, open)))));
            warm.assign(max(warm, exp(m.mul(-0.95)).sub(0.014).mul(open)));
        });
    }
    const u = way.x.mul(LONG), v = way.y.mul(BROAD), home = id.add(0.5).mul(vec2(LONG, BROAD));
    const back = (x, y) => vec2(x.mul(FLOW[0]).sub(y.mul(FLOW[1])), x.mul(FLOW[1]).add(y.mul(FLOW[0])));
    return { id, edge, way: back(u, v).div(CELL), home: back(home.x, home.y), hot, warm };
};

// where the melt comes up: x, z from the middle of the lake, how wide, how strong
export const WELLS = [[15, 9, 4.4, 1], [-14, -11, 3.4, 0.8], [-4, 21, 3.0, 0.68]];

export function createLava({ island, terrain, quality, surf, noiseTex, uActivity, skyLights, sunDir }) {
    const group = new THREE.Group(); group.name = 'lava';
    const ground = (x, z) => island.heightAt(x, z), rnd = mulberry32(1669), X = VOLCANO.x, Z = VOLCANO.z, fine = quality.post > 0;
    let y = -1e9; for (let a = 0; a < 6.283; a += 0.3) for (const r of [0, 10, 20, 30, 36]) y = Math.max(y, ground(X + Math.cos(a) * r, Z + Math.sin(a) * r));
    y += 1.7;                                            // over the highest point of the floor: the lake covers it all and meets the walls

    const m = new THREE.MeshStandardNodeMaterial(); m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -4;
    const q = positionWorld.xz.sub(vec2(X, Z)), chip = texture(noiseTex, positionWorld.xz.mul(0.19)).rg.sub(0.5).toVar();
    const cover = positionWorld.y.sub(terrain.gridHeight(positionWorld.xz)).toVar();              // how deep it stands over the rock here
    // (it thins away to nothing at its shore: the ground far off is drawn in big triangles, and a lake that
    // ended in a line would end along their edges)
    m.transparent = true; m.opacityNode = smoothstep(0.12, 0.5, cover.add(chip.x.mul(1.6))); m.maskNode = cover.greaterThan(0.05);

    // What has frozen fast to the wall stands over the melt as a ledge: spatter and rafts piled on each other, a stride wide
    // here and five there, with a broken face toward the lake. x: metres out from the foot of that face (less than
    // nothing: on it), y: how far up the face, z: how open the melt runs along it
    const shore = attribute('shore', 'vec3');
    const leaning = property('vec3', 'lavaLean'), hidden = property('vec3', 'lavaHidden');
    const sunFlat = sunDir ? new THREE.Vector2(sunDir.x, sunDir.z).normalize() : new THREE.Vector2(1, 0);
    const lake = Fn(() => {
        // the whole skin drifts to the south-east, and swirls slowly as it goes
        const at = q.sub(vec2(0.11, 0.07).mul(time)), sw = texture(noiseTex, q.mul(0.0052).add(vec2(time.mul(0.0011), time.mul(-0.0008)))).level(3).rg.sub(0.5);
        const base = at.add(sw.mul(9.0)).toVar();
        // a tear does not run straight: it winds, in big steps and small (and each of them smooth: pushed about by the noise's own
        // finest grain as far as this it would fold over itself, and run in hairpins)
        const z1 = texture(noiseTex, base.mul(0.031)).level(3.2).rg.sub(0.5).mul(1.25), z2 = texture(noiseTex, base.mul(0.117)).level(2.6).gr.sub(0.5).mul(1.2), z3 = texture(noiseTex, base.mul(0.46)).gr.sub(0.5);
        const torn = base.add(z1.mul(4.4)).add(z2.mul(1.1)).add(z3.mul(0.42)).toVar();
        const well = float(0).toVar(); for (const [wx, wz, r, k] of WELLS) well.assign(max(well, smoothstep(r * 2.6, r * 0.25, length(q.sub(vec2(wx, wz)).add(sw.mul(7.0)))).mul(k)));
        // where the skin is torn and where it lies quiet: streams of broken skin run between fields of it that hold together
        const life = texture(noiseTex, vec2(at.x.mul(FLOW[0]).add(at.y.mul(FLOW[1])).mul(0.011), at.y.mul(FLOW[0]).sub(at.x.mul(FLOW[1])).mul(0.021)).add(vec2(time.mul(0.0011), 0.31))).level(1.5).r, rent = smoothstep(0.43, 0.62, life.add(well.mul(0.3))).toVar();
        const A = plates(torn, 0.055, rent, mix(0.5, 1.5, z3.x.add(0.5)), z2.x.mul(1.1).add(z1.y.mul(0.7)).sub(0.06)), dA = A.edge.mul(CELL).max(0).toVar(), open = mix(float(0.25), float(1), rent).toVar();
        const h = hash2(A.id).toVar(), h2 = hash2(A.id.add(17.3)).toVar();
        // near a well the skin is young and breaks small
        let dB = float(9), tile = h2.x, tip = vec2(0);
        if (fine) { const B = rafts(torn.add(z2.mul(1.2)).div(2.7), 0.16); dB = B.edge.mul(2.7).max(0); tile = hash2(B.id.add(5.1)).x; tip = vec2(sin(tile.mul(90)), cos(tile.mul(70))); }
        const young = saturate(well.mul(1.05).add(A.warm.mul(0.42)).add(smoothstep(0.6, 1.0, rent).mul(0.62))).toVar();
        // On the ledge and where the lake has frozen on to its foot nothing drifts
        const bay = texture(noiseTex, positionWorld.xz.mul(0.043)).level(2.5).rg.sub(0.5).toVar();
        // (it winds in bays, and only so much that it never runs back on itself: more, and the line along it breaks up into loops)
        const foot = shore.x.add(bay.x.mul(3.6)).add(bay.y.mul(1.4)).add(chip.x.mul(0.55)).toVar(), fast = max(smoothstep(0.1, -0.1, foot), smoothstep(0.0, 0.06, shore.y)).toVar();

        // The skin: each raft carries its own piece of it, turned its own way. Its ropes are as thick as a man's leg or
        // thicker; finer ones are there too, but from the rim they would run together into a grey nap
        const a = h.x.mul(6.2831).add(sin(time.mul(0.013).add(h.y.mul(40))).mul(0.14)), cs = cos(a), sn = sin(a), turn = (v) => vec2(v.x.mul(cs).sub(v.y.mul(sn)), v.x.mul(sn).add(v.y.mul(cs)));
        const S = mix(float(0.058), float(0.1), h2.y), rel = base.sub(A.home), uvA = turn(rel).mul(S).add(h2.mul(7));
        let skin = vec4(0.5, 0, 0.4, 0.5), lean = vec2(0, 0), cast = float(0);
        if (surf.kit) {
            const gx = turn(dFdx(base)).mul(S.mul(0.6)), gy = turn(dFdy(base)).mul(S.mul(0.6)), K = surf.kit;
            skin = texture(K.tilesC, uvA).depth(int(CRUST)).grad(gx, gy).toVar();
            const b = texture(K.tilesN, uvA).depth(int(CRUST)).grad(gx, gy).rg.mul(2).sub(1); lean = vec2(b.x.mul(cs).add(b.y.mul(sn)), b.y.mul(cs).sub(b.x.mul(sn)));
            // (and the shadow one rope throws on the next: how much higher the skin stands a foot nearer the sun)
            if (fine) cast = texture(K.tilesC, uvA.add(turn(vec2(sunFlat.x, sunFlat.y).mul(0.4)).mul(S))).depth(int(CRUST)).grad(gx, gy).a.sub(skin.a);
        } else { const r = texture(noiseTex, uvA.mul(2.0)); skin = vec4(r.g, smoothstep(0.12, 0.04, r.a), r.r, r.g); }

        // The skin is thrown into ropes where it was pushed, along the edges and in streams across; between them lie plates
        // that set flat, each tipped a little its own way and parted from the next by a dark joint
        const ropy = smoothstep(0.55, 0.66, h.y.mul(0.35).add(z1.x.add(0.5).mul(0.4)).add(z2.x.add(0.5).mul(0.3)).add(exp(dA.mul(-1.4)).mul(0.16)).sub(well.mul(0.1))).toVar();
        const joint = max(smoothstep(0.16, 0.03, dB).mul(max(ropy.oneMinus(), fast)), smoothstep(0.2, 0.05, dA).mul(fast.oneMinus())).toVar();

        // ---- how hot. The melt itself is at 1420 K; skin over it loses heat by the minute
        const small = smoothstep(0.2, 0.0, dB).mul(smoothstep(0.35, 0.95, young.add(z2.y.mul(0.8)))).toVar();
        // (cracks of the skin itself: they glow where it is thin)
        const tear = skin.y.mul(saturate(young.mul(1.4).sub(0.12)));
        const heat = max(max(A.hot, small.mul(0.8)), max(tear.mul(0.5), A.warm.mul(0.42).mul(mix(0.7, 1.2, skin.x)))).toVar();
        // Along the wall the skin grinds against the rock and breaks: a line of melt, white hot and a stride wide where it is at
        // work, a thread or nothing where the plates have closed over it, and the joints of the broken plates beside it open too. The
        // face over it is lit and does not burn: what is hot there is its foot
        const lick = texture(noiseTex, positionWorld.xz.mul(0.057).add(vec2(time.mul(0.012), time.mul(0.008)))).level(1).g, work = smoothstep(0.42, 0.66, lick.mul(0.78).add(shore.z.mul(0.3)).add(chip.y.mul(0.3))).mul(smoothstep(0.4, 0.56, texture(noiseTex, positionWorld.xz.mul(0.021).add(0.37)).level(2).r)).toVar();
        const line = exp(abs(foot.sub(0.25)).div(mix(0.05, 0.5, work.mul(work))).negate()).mul(smoothstep(0.03, 0.35, work)).mul(smoothstep(0.02, 0.12, shore.y).oneMinus());
        const ground2 = smoothstep(0.16, 0.0, dB).mul(smoothstep(4.2, 0.6, foot)).mul(smoothstep(-0.1, 0.2, foot)).mul(work), lip = exp(shore.y.mul(-5.0)).mul(smoothstep(0.0, 0.06, shore.y)).mul(work).mul(0.6);
        heat.assign(max(heat.mul(fast.oneMinus()), max(max(line.mul(mix(0.7, 1.02, work)), ground2.mul(0.84)), max(lip, smoothstep(0.1, 0.0, dB).mul(fast).mul(smoothstep(-1.8, -0.1, foot)).mul(work).mul(0.58)))));

        // the way it leans: ropes; plates each their own way, broken ones on the ledge far more; the long swell under it all
        const plate = max(ropy.oneMinus(), fast), broken = mix(smoothstep(0.55, 0.75, z1.y.add(0.5)).mul(0.2).add(0.1), float(0.42), fast);
        leaning.assign(vec3(lean.x, 0, lean.y).mul(mix(0.3, 1.15, ropy)).mul(mix(1.0, 0.5, fast)).add(vec3(tip.x, 0, tip.y).mul(plate).mul(broken)).add(vec3(z3.x, 0, z3.y).mul(mix(0.25, 0.9, fast))).add(vec3(A.way.x, 0, A.way.y).mul(-0.3).mul(smoothstep(1.6, 0.0, dA)).mul(fast.oneMinus())));
        const height = mix(skin.a.mul(0.5).add(0.5), skin.a, ropy).mul(joint.mul(-0.9).add(1));
        // (x: what of the sun a rope lets by to the next, y: what of the sky reaches down between them. The skin is full of
        // small bubbles and takes the sun's glare badly: only the crowns of the ropes and a plate here and there are glazed)
        const glaze = mix(smoothstep(0.62, 0.95, tile).mul(0.35).add(0.2), smoothstep(0.5, 0.95, skin.a).mul(0.55).add(0.08), ropy).mul(mix(1.0, 0.5, fast));
        // (z: the light of the nearest open melt on whatever of it leans that way)
        const inward = normalize(q).negate(), toward = mix(A.way.negate().div(length(A.way).max(0.1)), inward, fast), facing = saturate(dot(leaning.xz, toward).mul(1.3).add(0.3));
        const shone = facing.mul(mix(A.warm.mul(0.6), exp(foot.mul(0.42).min(0)).mul(work.mul(0.85).add(0.15)), fast)).mul(joint.mul(-0.8).add(1)).toVar();
        // (and that of the vents: they stand a little over the plates round them, and rake across every rope that faces them)
        for (const [wx, wz, r, k] of WELLS) { const to = vec2(wx, wz).sub(q).toVar(), d = length(to).toVar(); shone.addAssign(saturate(dot(leaning.xz, to.div(d.max(0.1))).mul(2.2).add(0.32)).mul(k * 7 * r * r).div(d.mul(d).add(r * r * 1.2)).mul(smoothstep(r * 9, r * 2, d)).mul(joint.mul(-0.7).add(1)).mul(skin.a.mul(0.8).add(0.3))); }
        hidden.assign(vec3(glaze.mul(smoothstep(0.07, 0.24, cast).mul(max(ropy, 0.4)).oneMinus().mul(joint.mul(-0.8).add(1))), mix(0.22, 1.0, smoothstep(0.1, 0.62, height)).mul(mix(1.0, 0.45, fast)), shone));
        const T = mix(float(640), float(1420), heat.pow(0.8));
        return vec4(T, dA.add(fast.mul(9)), mix(mix(float(0.4), skin.x, 0.5).mul(tile.mul(1.3).add(0.3)), skin.x, ropy), mix(h.y, tile.mul(0.7), fast)).toVar();
    });
    // (the picture is needed for the colour, the lean and the glow: all three are read out of one pass)
    const L = lake().toVar();
    const old = L.z.mul(mix(0.3, 1.3, L.w)).mul(mix(1.0, 0.4, smoothstep(1.6, 0.15, L.y)));
    // fresh skin is black glass; what has lain a while is dull, and hardly less black
    m.colorNode = mix(vec3(0.0066, 0.0037, 0.0022), vec3(0.042, 0.0225, 0.0125), old);
    // (it is glass full of iron: what it mirrors it dims and warms. A true dielectric would give back the blue of the sky and
    // nothing of its own, and its shade would be navy and its sunlit part grey, like two kinds of stone)
    m.metalnessNode = float(0.72);
    m.roughnessNode = mix(float(0.44), float(0.8), saturate(old.mul(1.2))).add(L.y.greaterThan(9).select(float(0.2), float(0)));
    const riser = smoothstep(0.0, 0.08, shore.y).mul(smoothstep(1.0, 0.92, shore.y)), face = normalize(vec3(q.x, 0, q.y)).mul(-1.5).add(vec3(0, 1, 0));
    m.normalNode = toView(bent(normalize(mix(vec3(0, 1, 0), face, riser)), leaning.add(L.x.mul(0)), 1.0));
    m.aoNode = hidden.y.add(L.x.mul(0)); m.receivedShadowNode = Fn(([lit]) => lit.mul(hidden.x.add(L.x.mul(0))).mul(0.36));
    if (skyLights) m.lightsNode = lights(skyLights);                                       // (not by the lamp that reddens the walls: it hangs right over it)
    m.emissiveNode = glowOf(L.x).add(vec3(0.2, 0.032, 0.0045).mul(hidden.z)).mul(uActivity.mul(0.45).add(0.84));
    let shoreAt = () => 40;
    const NA = quality.post > 1 ? 120 : fine ? 84 : 36, g = new THREE.BufferGeometry();
    {
        const R = [], W = []; let mean = 0;
        for (let i = 0; i < NA; i++) {
            const a = (i / NA) * 6.28318, c = Math.cos(a), e = Math.sin(a); let r = 12; while (r < 62 && ground(X + c * r, Z + e * r) < y) r += 0.25;
            R.push(r - 0.9); shoreAt = (at) => R[Math.round((((at / 6.28318) % 1) + 1) * NA) % NA]; mean += r / NA;                                                // (the carved rock stands a stride in front of the land's own slope)
            W.push(Math.max(0, 1.9 + 1.5 * Math.sin(a * 3 + 0.8) + 1.2 * Math.sin(a * 7 + 2.1) + 0.8 * Math.sin(a * 13) + 1.3 * (rnd() - 0.5)));
        }
        // (the rock runs in and out by leaps where a boulder lies at the shore; the melt goes round it in one line, or the line would be a scribble)
        const rock = R.slice(), most = 190 / NA; for (let k = 0; k < NA; k++) for (let i = 0; i < NA; i++) R[i] = Math.min(R[i], R[(i + 1) % NA] + most, R[(i + NA - 1) % NA] + most);
        for (const L of [R, W]) { const o = L.slice(); for (let i = 0; i < NA; i++) L[i] = (o[(i + 1) % NA] + 2 * o[i] + o[(i + NA - 1) % NA]) / 4; }
        const p = new Float32Array((NA * 3 + 1) * 3), sh = new Float32Array((NA * 3 + 1) * 3), ix = []; sh[0] = mean;
        for (let i = 0; i < NA; i++) {
            const a = (i / NA) * 6.28318, c = Math.cos(a), e = Math.sin(a), w = W[i], h = Math.min(1, w / 1.3) * lerp(0.35, 1.15, rnd()), run = 0.5 + 0.5 * Math.sin(a * 5 + 1.3) * Math.cos(a * 2 + 0.4);
            const put = (k, r, up, foot, on) => { const j = (1 + i * 3 + k) * 3; p[j] = c * r; p[j + 1] = up; p[j + 2] = e * r; sh[j] = foot; sh[j + 1] = on; sh[j + 2] = run; };
            put(0, R[i] - w, 0, 0, 0); put(1, R[i] - w + 0.25 + 0.3 * h * rnd(), h, -0.4, 1); put(2, Math.max(R[i], rock[i]) + 3.6, h + 0.5 + 0.8 * rnd(), -w - 3.6, 1);
            const n = (i + 1) % NA, A = 1 + i * 3, B = 1 + n * 3;
            ix.push(0, B, A, A, B, A + 1, A + 1, B, B + 1, A + 1, B + 1, A + 2, A + 2, B + 1, B + 2);
        }
        const nn = new Float32Array(p.length); for (let i = 1; i < nn.length; i += 3) nn[i] = 1;
        g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nn, 3)); g.setAttribute('shore', new THREE.BufferAttribute(sh, 3)); g.setIndex(ix);
    }
    const mesh = new THREE.Mesh(g, m); mesh.position.set(X, y, Z); mesh.name = 'lake'; mesh.receiveShadow = true; group.add(mesh);

    // ---- The vents. Where the melt comes up it has built itself a rim out of its own spatter, clot frozen on clot, a stride high and
    // broken down here and there; in it the melt stands in a dome, domed the more the harder it comes. It is all but white where it
    // comes up and skins over as it spreads: the skin is dark, thin, and rides outward on it in pieces with the melt between them
    {
        const NV = quality.post > 1 ? 56 : fine ? 40 : 24, IN = [0, 0.16, 0.32, 0.48, 0.64, 0.78, 0.9], OUT = [[0.95, -0.1], [1.0, 0.55], [1.08, 1.0], [1.17, 0.8], [1.3, 0.42], [1.48, 0.12], [1.72, -0.3]], NR = IN.length + OUT.length, p = [], at = [], ix = [];
        WELLS.forEach(([wx, wz, r, k], w) => {
            const o = p.length / 3, lip = (a) => (0.5 + 0.28 * Math.sin(a * 3 + w * 2.1) + 0.24 * Math.sin(a * 5 + w * 4.7 + 1)) * (0.75 + 0.5 * k) + 0.18;
            for (let j = 0; j < NR; j++) for (let i = 0; i < NV; i++) {
                const a = (i / NV) * 6.28318, side = r * 1.12 * (1 + 0.15 * Math.sin(a * 2 + w * 1.7) + 0.09 * Math.sin(a * 3 + w * 3.1) + 0.05 * Math.sin(a * 7 + w)), inner = j < IN.length, [q, h] = inner ? [IN[j], 0] : OUT[j - IN.length];
                const rough = inner ? 0 : 0.5 * (rnd() - 0.5) * Math.max(0, Math.min(1, h * 2)), l = q * side + (inner ? 0 : 0.35 * (rnd() - 0.5) * Math.min(1, Math.abs(h) * 3)) + (j === NR - 1 ? 0.3 * r * (rnd() - 0.6) : 0);
                p.push(wx + Math.cos(a) * l, inner ? 0.12 : 0.1 + h * lip(a) + rough * lip(a), wz + Math.sin(a) * l); at.push(q, side, w, k);
            }
            for (let j = 0; j + 1 < NR; j++) for (let i = 0; i < NV; i++) { const n = (i + 1) % NV, A = o + j * NV + i, B = o + j * NV + n, C = A + NV, D = B + NV; ix.push(A, B, C, B, D, C); }
        });
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3)); g.setAttribute('vent', new THREE.BufferAttribute(new Float32Array(at), 4)); g.setIndex(ix); g.computeVertexNormals();
        const v = new THREE.MeshStandardNodeMaterial(), vent = attribute('vent', 'vec4'), rho = vent.x, side = vent.y, who = vent.z, inside = smoothstep(0.95, 0.9, rho);
        const mids = WELLS.map(([x, z]) => vec2(x, z)), mid = select(who.lessThan(0.5), mids[0], select(who.lessThan(1.5), mids[1], mids[2])), out = positionGeometry.xz.sub(varying(mid)), far = length(out), dir = out.div(far.max(0.01));
        // how hard it comes: it heaves, each vent in its own time, and never the whole of the dome at once
        const push = sin(time.mul(1.1).add(vent.z.mul(2.3))).mul(0.2).add(sin(time.mul(2.7).add(vent.z.mul(4.1)).add(positionGeometry.x.mul(0.6))).mul(0.12)).add(0.85);
        v.positionNode = positionGeometry.add(vec3(0, vent.x.mul(vent.x).oneMinus().max(0).pow(1.3).mul(vent.y.mul(0.27)).mul(push).mul(vent.w.mul(0.6).add(0.4)), 0));
        // carried outward: the pattern is taken along for a while and then taken up again further in, twice over and half a beat apart
        const ride = (beat) => { const f = fract(time.mul(0.075).add(beat).add(who.mul(0.31))), P = dir.mul(far.sub(f.mul(1.5))).mul(0.21).add(vec2(who.mul(3.7).add(beat * 5.3), who.mul(1.9))); return [texture(noiseTex, P).level(1).rg, texture(noiseTex, P.mul(2.9)).level(0.5).g]; };
        const f0 = fract(time.mul(0.075).add(who.mul(0.31))), [n0, d0] = ride(0), [n1, d1] = ride(0.5), turn = abs(f0.mul(2).sub(1)), n = mix(n0, n1, turn), d = mix(d0, d1, turn);
        const skinned = smoothstep(0.49, 0.58, n.r.mul(0.62).add(d.mul(0.3)).add(rho.mul(rho).mul(0.36)).sub(0.03)).mul(smoothstep(0.2, 0.55, rho)).mul(smoothstep(0.93, 0.86, rho)).toVar();
        const bare = mix(float(1.02), float(0.66), smoothstep(0.05, 0.95, rho.add(n.g.sub(0.5).mul(0.7)))), lap = exp(abs(rho.sub(0.915)).mul(-34)).mul(0.9);
        // the rim: hot at its foot and in the joints between its clots, and here and there the melt has run over it and down
        const s = surf.kit ? surf.above(CRUST, positionWorld.xz, 0.32) : null, lump = texture(noiseTex, positionWorld.xz.mul(0.33).add(vec2(0.41, -0.35).mul(positionWorld.y))).toVar(), clot = smoothstep(0.31, 0.24, lump.a).mul(smoothstep(1.5, 1.0, rho));
        const run = smoothstep(0.63, 0.7, texture(noiseTex, vec2(dir.x.mul(0.35).add(who.mul(0.4)), dir.y.mul(0.35).add(far.mul(0.02)))).level(1).g).mul(smoothstep(1.9, 1.1, rho.add(lump.g.sub(0.4).mul(1.2))));
        const hot = max(max(exp(rho.sub(0.94).max(0).mul(-30)).mul(0.76), clot.mul(0.5)), run.mul(smoothstep(0.98, 1.1, rho)).mul(mix(0.74, 0.5, saturate(rho.sub(1).mul(1.6))))).toVar();
        const heat = mix(hot, max(mix(bare, float(0.5).sub(rho.mul(0.12)).add(d.sub(0.5).mul(0.2)), skinned), lap), inside).clamp(0, 1);
        // (its inner side stands over the melt and is lit by it, and its crest a little)
        const N = normalWorld, faces = saturate(dot(N.xz, dir).negate().mul(1.1).add(0.25)).mul(exp(rho.sub(1).max(0).mul(-3.2))).mul(inside.oneMinus());
        v.colorNode = mix(vec3(0.0075, 0.0045, 0.003), vec3(0.036, 0.021, 0.0135), lump.g); v.roughnessNode = mix(float(0.85), float(0.5), skinned.mul(inside)); v.metalnessNode = float(0.5);
        v.normalNode = toView(bent(normalWorld, (s ? s.bend : vec3(0)).add(vec3(lump.r.sub(0.5), 0, lump.b.sub(0.5)).mul(1.3)).mul(inside.mul(0.8).oneMinus()), 1.0));
        v.emissiveNode = glowOf(mix(float(640), float(1420), heat.pow(0.8))).add(vec3(0.2, 0.034, 0.004).mul(faces).mul(smoothstep(0.25, 0.7, lump.g).mul(1.2).add(0.12))).mul(uActivity.mul(0.45).add(0.84));
        v.receivedShadowNode = Fn(([lit]) => lit.mul(mix(float(0.36), float(0.06), inside))); v.envMapIntensity = 0.6;
        if (skyLights) v.lightsNode = lights(skyLights);
        const vents = new THREE.Mesh(g, v); vents.position.set(X, y, Z); vents.name = 'vents'; vents.receiveShadow = true; group.add(vents);
    }

    // ---- What is thrown up where it wells. Melt does not fly in drops: a gout of it is drawn out into a string as it goes, and the
    // string tears into beads. So a dozen follow each other on one path, close together, each a streak along it; they go from
    // yellow to a dull red as they fall, the thin ones first
    if (fine) {
        const LINK = 11, N = quality.post > 1 ? 440 : 176, quad = new THREE.PlaneGeometry(2, 2), geo = new THREE.InstancedBufferGeometry(); geo.index = quad.index; geo.setAttribute('position', quad.attributes.position); geo.setAttribute('uv', quad.attributes.uv);
        const sd = new Float32Array(N * 4), wl = new Float32Array(N * 4);
        for (let i = 0; i < N; i++) { const g = Math.floor(i / LINK), k = WELLS[g % 9 < 5 ? 0 : g % 9 < 7 ? 1 : 2]; for (let j = 0; j < 4; j++) sd[i * 4 + j] = rnd(); if (i % LINK) { sd[i * 4] = sd[(i - 1) * 4]; sd[i * 4 + 1] = sd[(i - 1) * 4 + 1]; } sd[i * 4 + 3] = (i % LINK + 0.6 * rnd()) / LINK; wl.set([k[0], k[1], k[2], k[3]], i * 4); if (g % 9 === 8) { const a = (Math.floor(g / 9) % 4) * 1.71 + 0.4, l = shoreAt(a) - 0.4; wl.set([Math.cos(a) * l, Math.sin(a) * l, 1.4, -0.35], i * 4); } }
        geo.setAttribute('sd', new THREE.InstancedBufferAttribute(sd, 4)); geo.setAttribute('wl', new THREE.InstancedBufferAttribute(wl, 4)); geo.instanceCount = N; geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(X, y, Z), 60);
        const s = attribute('sd', 'vec4'), k = attribute('wl', 'vec4'), burst = floor(s.x.mul(6)), life = burst.mul(0.19).add(1.35), turn = time.div(life).add(burst.mul(0.37)).sub(s.w.mul(mix(0.07, 0.2, s.y))).add(k.x.mul(0.13)), n = floor(turn), t = fract(turn).mul(life);
        const r = hash2(vec2(n, s.y.mul(91.7))), r2 = hash2(vec2(n.add(0.5), s.y.mul(57.3)));
        // (they come in bursts, half a hundred at a time: one clot alone in the air hangs there like a thing) and each well
        // breathes: now it only spits, now it stands up
        const seldom = select(k.w.lessThan(0), step(0.7, hash2(vec2(n, k.x)).x), 1), strong = abs(k.w), breath = sin(time.mul(0.9).add(k.x)).mul(0.35).add(sin(time.mul(2.3).add(k.y)).mul(0.25)).add(0.6).max(0.12), up = mix(5.2, 13.0, r.x.mul(r.x)).mul(strong.mul(0.45).add(0.6)).mul(breath.mul(0.5).add(0.62));
        const ang = r.y.mul(6.2831), side = mix(0.3, 3.4, r2.x.mul(r2.x)), v0 = vec3(cos(ang).mul(side), up, sin(ang).mul(side)), from = vec3(k.x.add(X), k.z.mul(0.2).add(y), k.y.add(Z)).add(vec3(cos(ang), 0, sin(ang)).mul(r2.y.mul(k.z).mul(0.3)));
        const vel = v0.sub(vec3(0, 9.8, 0).mul(t)), p = from.add(v0.mul(t)).sub(vec3(0, 4.9, 0).mul(t.mul(t)));
        const toEye = normalize(cameraPosition.sub(p)), alongV = normalize(vel.sub(toEye.mul(dot(vel, toEye))).add(vec3(0, 1e-4, 0))), across = normalize(cross(alongV, toEye));
        const size = mix(0.07, 0.26, s.z.mul(s.z).mul(s.w.oneMinus().mul(0.6).add(0.4))).mul(smoothstep(0.0, 0.9, t.div(life)).mul(-0.6).add(1)).mul(r.x.mul(-0.6).add(1)).mul(strong.mul(0.5).add(0.5)), alive = step(float(y).sub(0.15), p.y).mul(seldom);
        const cm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true }); cm.fog = false;
        cm.positionNode = p.add(across.mul(positionGeometry.x.mul(size))).add(alongV.mul(positionGeometry.y.mul(size).mul(length(vel).mul(0.42).add(1.0)))).mul(alive);
        const T = varying(float(1400).sub(t.mul(mix(100.0, 210.0, r.x)).mul(mix(1.7, 0.8, s.z))).sub(s.w.mul(60))), ragged = texture(noiseTex, uv().mul(vec2(0.5, 0.8)).add(s.xy.mul(7)).add(t.mul(0.3))).g.sub(0.5), d = length(uv().sub(0.5).mul(vec2(2, 2).mul(mix(1.0, 1.7, uv().y)))).add(ragged.mul(2.1));
        cm.colorNode = glowOf(T).mul(smoothstep(1.0, 0.55, d)).mul(uActivity.mul(0.5).add(0.9)); cm.opacityNode = float(1);
        const clots = new THREE.Mesh(geo, cm); clots.renderOrder = 21; clots.name = 'clots'; group.add(clots);
    }
    // the air over it glows: a few soft sheets of light stacked above the lake, thinning as they rise
    {
        // (a sheet has no back to be drawn before its front: one pass will do)
        const gm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true });
        const r = length(uv().sub(0.5).mul(2.0)), lift = positionWorld.y.sub(y);
        const wisp = texture(noiseTex, positionWorld.xz.mul(0.011).add(vec2(time.mul(0.006), lift.mul(0.02)))).r;
        // (seen edge-on a sheet would show as a line: it fades as the eye comes level with it)
        const edgeOn = smoothstep(0.03, 0.2, abs(normalize(cameraPosition.sub(positionWorld)).y));
        gm.colorNode = vec3(1.0, 0.145, 0.013).mul(smoothstep(1.0, 0.1, r).pow(1.6)).mul(wisp.mul(1.1).add(0.3)).mul(exp(lift.mul(-0.07))).mul(edgeOn).mul(uActivity.mul(0.3).add(0.55)).mul(0.015);
        gm.fog = false;
        const sheet = new THREE.CircleGeometry(74, 20); sheet.rotateX(-Math.PI / 2);
        for (const h of [1.5, 4, 7.5, 12, 18]) { const s = new THREE.Mesh(sheet, gm); s.position.set(X, y + h, Z); s.renderOrder = 19; s.frustumCulled = false; group.add(s); }
    }
    if (fine) group.add(createSparks({ count: quality.post >= 2 ? 560 : 180, origin: [X, y + 0.4, Z], radius: 44, height: 58, life: 8, size: 0.13, spread: 5.5, drift: [9, 3.5], gain: 7, amount: uActivity.mul(0.8).add(0.2), seed: 11 }));
    // it reddens the walls for a good many metres up, less the higher
    const lamp = new THREE.PointLight(0xff6a1e, 0, 78, 2); lamp.position.set(X, y + 3, Z); group.add(lamp);
    const update = (t) => { lamp.intensity = (8800 + 900 * Math.sin(t * 0.6)) * (0.6 + 0.4 * uActivity.value); };
    return { group, update, at: { x: X, y, z: Z } };
}
