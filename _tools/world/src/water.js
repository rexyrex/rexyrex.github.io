// One sheet of water at sea level serves the ocean, the lake and the river.
//
// Its shape comes from the wave sheets (waves.js). Whatever of it is large enough on screen is drawn as shape;
// whatever is smaller than a pixel is not thrown away but kept as a number, how much the slopes still vary in
// there, and everything the surface does is worked out for that spread of slopes: how far the sun's glitter is
// smeared, which part of the sky a rough sea mirrors, how much it mirrors at all. That one number is why the
// same water is a mess of sparks at your feet and a sheet of dull silver at the horizon.
//
// Below the surface is the real seabed, bent by the ripples and dimmed by the water the light has crossed;
// where it is too deep to see, what comes back is what clean water scatters: very little, and blue. The lake
// and the river are fresh water off a forest: stained like weak tea, so they go gold, olive, then dark.
import * as THREE from 'three/webgpu';
import {
    Fn, uniform, texture, vec2, vec3, vec4, float, mix, max, min, abs, clamp, normalize, dot, pow, sqrt, exp, log2, reflect, length, sin, cos, floor, fract, select,
    positionLocal, positionWorld, positionView, cameraPosition, cameraViewMatrix, cameraProjectionMatrix, cameraNear, cameraFar, modelViewProjection, screenUV, screenSize, viewportTexture, viewportDepthTexture,
    saturate, step, perspectiveDepthToViewZ, Loop, If, Break, dFdx, dFdy, uniformArray, atan, int,
} from 'three/tsl';
import { smoothstep, time, grain } from './tsl.js';
import { createWaves, SIZES, PER_OCTAVE } from './waves.js';
import { createFoam } from './foam.js';
import { LAKE, STACKS, shapeHeight } from './island.js';

const PI = Math.PI, WIND = [0.93, 0.367];
const SURF = { period: 6.8, length: 17, run: 0.3 };              // seconds between breakers, metres between them over the shallows
// the rings round the speaker: how close together and how fast (scenes.js keeps its beat to these two), and the stones
// they break on: where each lies in the stack's own space, how much of the ring it throws back, how wide it is
const RING = { k: 2.1, w: 5.6, stones: [[-7, 1.6, 0.6, 1.6], [7, -2.4, 0.55, 1.35], [-5.6, 4.6, 0.4, 0.8]] };
// the rings round whatever stands in the lake or drinks from it: waves to a metre and how fast, how many animals, and how
// many places of each (four feet and a muzzle)
const WADE = { k: 11.5, w: 6.6, animals: 6, points: 5 };
const EDGE = 60000;                                    // how far out the sea is drawn

// What stands round the lake, for the reflections that find nothing on the screen: in each direction from its middle the
// trees behind the shore (how far off, how high) and the hill behind those (the same). Without it such a reflection would be
// open sky, and next to one that did find the dark trees it shows as grain.
const LINE = 96;
const skylineOf = () => {
    const L = Array.from({ length: LINE }, (_, i) => {
    const a = (i / LINE) * 2 * PI, cx = Math.cos(a), cz = Math.sin(a); let shore = 0, near = [LAKE.r, 8], far = [900, 5];
    for (let d = 40; d < 1000; d += 6) {
        const h = shapeHeight(LAKE.x + cx * d, LAKE.z + cz * d); if (!shore) { if (h > 0.6) shore = d; else continue; }
        // (no tree has the height of the next, and none stands on the beach)
        const top = h + (h > 1.5 && h < 90 ? 26 + 5 * Math.sin(i * 2.4) * Math.sin(i * 1.1 + 1) : 0), o = d < shore + 90 ? near : far;
        if (top / d > o[1] / o[0]) { o[0] = d; o[1] = top; }
    }
    return [near[0], near[1], far[0], far[1]];
    });
    // (what stands out in a single direction would be a spike: each takes something of the ones beside it)
    return L.map((_, i) => new THREE.Vector4(...[0, 1, 2, 3].map((q) => [1, 2, 3, 2, 1].reduce((a, w, k) => a + (w / 9) * L[(i + k - 2 + LINE) % LINE][q], 0))));
};

export function createWater({ terrain, atmosphere, noiseTex, quality }) {
    const Q = quality.sea, fine = quality.post >= 2, grained = quality.post >= 1;
    const waves = createWaves({ quality, wind: WIND }), foam = createFoam(quality.texSize);
    // What is already drawn, and how far away it is, as the water finds them. One capture of each, read as
    // often as needed: asked for afresh at every use, each use would copy the whole frame again.
    const drawn = new THREE.FramebufferTexture(); drawn.minFilter = drawn.magFilter = THREE.LinearFilter;
    const pictureNode = viewportTexture(screenUV, null, drawn), depthNode = viewportDepthTexture();
    const picture = (at) => pictureNode.sample(at);
    const viewZ = (at) => perspectiveDepthToViewZ(depthNode.sample(at).r, cameraNear, cameraFar);
    const { uSunDir, uSunColor, skyLookup, skyMirror } = atmosphere;
    const wind = vec2(...WIND), t = time;

    // open sea or sheltered water: the lake and river lie well inside the coast
    const openAt = (xz) => smoothstep(600.0, 790.0, length(xz.mul(vec2(0.93, 1.04))));

    // ---- the waves: each sheet read once or twice, the second time turned and stretched, so that its
    // repeats never line up. Returns slope (xy), height (z), bunching (w).
    const read = (c, xz, deg, stretch, lod) => {
        const co = Math.cos((deg * PI) / 180), sn = Math.sin((deg * PI) / 180);
        const at = vec2(xz.x.mul(co).sub(xz.y.mul(sn)), xz.x.mul(sn).add(xz.y.mul(co))).div(SIZES[c] * stretch).add(deg * 0.013), s = lod ? texture(waves.tex[c], at).level(lod) : texture(waves.tex[c], at);
        return vec4(s.x.mul(co).add(s.y.mul(sn)), s.y.mul(co).sub(s.x.mul(sn)), s.z.mul(stretch), s.w);
    };
    const pair = (c, xz, deg, stretch, lod) => (Q.twice ? read(c, xz, 0, 1, lod).mul(0.8).add(read(c, xz, deg, stretch, lod).mul(0.6)) : read(c, xz, 0, 1, lod));
    // The sea has waves of every length, and out to the horizon one sees those that are just long enough to be told apart: a fine grain, the
    // same at every distance. A sheet has its few lengths and beyond some hundred metres is a smooth nothing. So as they shrink it is
    // laid out larger, turn by turn: `far` says by how many turns, and between two of them the one goes over into the other.
    const farther = (c, xz, deg, stretch, far, dx, dy) => {
        const k = far.add(Q.twice ? 0.4097 : 0).toConst(), n = floor(k).toConst(), f = k.sub(n).mul(PI / 2).toConst();
        const turn = (n) => {
            const a = n.mul((deg * PI) / 180).toConst(), co = cos(a).toConst(), sn = sin(a).toConst(), size = pow(stretch, n).mul(SIZES[c]).toConst(), on = (v) => vec2(v.x.mul(co).sub(v.y.mul(sn)), v.x.mul(sn).add(v.y.mul(co))).div(size);
            const s = texture(waves.tex[c], on(xz).add(n.mul(deg * 0.013))).grad(on(dx), on(dy)).toConst();
            return vec4(s.x.mul(co).add(s.y.mul(sn)), s.y.mul(co).sub(s.x.mul(sn)), s.z, s.w);
        };
        return turn(n).mul(cos(f)).add(turn(n.add(1)).mul(sin(f)));
    };

    // ---- the surf. Every wave that comes ashore slows as the bed rises, so its crest swings round to lie along the
    // beach; how deep the water is stands in for how far off the beach is. A crest is a whole number of `phase`.
    // (It is the bed as a wave feels it, broadly: were every head of a reef asked for, crests would close into rings round them.)
    const brokenAt = (off, strong) => smoothstep(strong.mul(32).add(24), strong.mul(18).add(10), off);
    // White at the lip is one thing, and the wave fallen in is another: with a white edge along its top it still runs a long way, clear and
    // green in front, and only in the last few metres is it a step of foam and nothing else.
    const spentAt = (off) => smoothstep(13.0, 3.0, off);
    // how much of a wave, as a part of the way to the next one, is its front
    const frontOf = (spent) => mix(0.16, 0.06, spent);
    const surfAt = (xz, torn = null) => {
        const deep = terrain.broadHeight(xz).negate().toConst(), off = select(deep.lessThan(3), deep.div(0.05), deep.sub(3).div(0.11).add(60)).toConst();         // metres from the waterline
        const slow = texture(foam.tex, xz.div(610)).level(0).b.toConst(), quick = texture(foam.tex, xz.div(171).add(0.37)).level(0).b.toConst();
        const lag = slow.mul(1.5).add(quick.mul(0.3)).toConst(), beat = t.div(SURF.period);
        const phase = (torn ? off.div(SURF.length).add(beat).add(lag).add(torn) : off.div(SURF.length).add(beat).add(lag)).toConst(), id = floor(phase).toConst(), f = fract(phase).toConst();
        // no breaker runs the whole length of a beach: each is strong here and weak there
        const strongOf = (n) => smoothstep(0.16, 0.52, texture(foam.tex, xz.div(233).add(vec2(n.mul(0.377), n.mul(0.193)))).level(0).b), strong = strongOf(id).toConst();
        const where = brokenAt(off, strong).mul(smoothstep(-4.0, 3.0, off)).toConst();
        // the last of it runs up the sand and slides back
        const g = fract(beat.add(lag)).toConst(), run = smoothstep(0.0, 0.2, g).mul(smoothstep(0.98, 0.3, g));
        return { off, f, strong, where, run, lag, id, g, strongOf };
    };
    const boreAt = (s, f) => exp(f.mul(-6.5)).mul(smoothstep(0.0, 0.05, f)).mul(s.where).mul(s.strong.mul(0.62).add(0.12));
    // One wave on its way in, as a height over the still water, `off` metres out and `f` of the way from its foot to the next one's.
    // Far out it is a low swell. Where the bed rises it grows narrow and stands up; then it goes over, each at its own distance,
    // and what is left of it runs in as a step of white water that sinks as it comes.
    const waveAt = (off, f, strong) => {
        const spent = spentAt(off).toConst(), front = frontOf(spent).toConst();
        const tall = mix(smoothstep(125.0, 48.0, off).mul(0.85).add(0.15), smoothstep(-3.0, 26.0, off).mul(0.6).add(0.12), spent).mul(strong.mul(1.25).add(0.22));
        return smoothstep(0.0, 1.0, f.div(front)).mul(exp(max(f.sub(front), 0).mul(-4.6))).mul(smoothstep(1.0, 0.8, f)).mul(tall);
    };

    // how high the last of a wave stands on the beach
    const lapAt = (s) => s.run.mul(SURF.run).mul(smoothstep(16.0, 2.0, s.off));
    // how high the water stands at a place. `cell`: how far apart the points are that ask
    const heightAt = (xz, bed, cell) => {
        const open = openAt(xz).toConst(), deep = bed.negate();
        const lod = (c) => max(log2(cell.mul(2.2).div(SIZES[c] / waves.S)), 0);
        const swell = pair(0, xz, 37, 1.7, lod(0)).z.mul(smoothstep(0.8, 9.0, deep).mul(0.92).add(0.08)), chop = read(1, xz, 0, 1, lod(1)).z.mul(smoothstep(0.3, 3.0, deep));
        // (the breakers are no part of this: the points stand metres apart, and a wave's face is steeper than that. See `ride`.)
        const y = swell.add(chop).add(lapAt(surfAt(xz))).mul(open).toConst();
        // (Where a wave has run up and gone back the sheet stays on the sand, a finger above it: it has no water to show there, but
        // the lace that was left; farther up it goes under. Only as near as its points are close enough together to follow the beach.)
        return select(bed.greaterThan(y).and(bed.lessThan(1.4)).and(cell.lessThan(6)).and(open.greaterThan(0.5)), bed.add(mix(0.035, -0.12, smoothstep(SURF.run * 1.15, SURF.run * 1.8, bed))), y);
    };

    // ---- what is drawn: rings round the eye, close together near it, all the way out past the horizon
    const geo = (() => {
        const rings = [0];
        if (Q.grid) for (let r = 0.7; r < 2600; r *= Q.grid[0]) rings.push(r); else rings.push(300, 2600);
        for (let r = 3200; r < EDGE; r *= 1.5) rings.push(r); rings.push(EDGE);
        const M = Q.grid ? Q.grid[1] : 40, pos = [], idx = [];
        rings.forEach((r, i) => { for (let j = 0; j < M; j++) { const a = ((j + (i & 1) * 0.5) / M) * PI * 2; pos.push(Math.cos(a) * r, 0, Math.sin(a) * r); } });
        for (let i = 0; i + 1 < rings.length; i++) for (let j = 0; j < M; j++) {
            const a = i * M + j, b = i * M + ((j + 1) % M), c = a + M, d = b + M;
            if (i & 1) { if (i) idx.push(a, b, d); idx.push(a, d, c); } else { if (i) idx.push(a, b, c); idx.push(b, d, c); }
        }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
        g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
        return g;
    })();
    const uMid = uniform(new THREE.Vector2());
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: true, ...(quality.taa ? { blending: THREE.NoBlending } : {}) });
    if (Q.grid) mat.positionNode = Fn(() => {
        const p = positionLocal, xz = p.xz.add(uMid).toConst(), bed = terrain.gridHeight(xz).toConst(), cell = max(length(p.xz).mul(Math.max(Q.grid[0] - 1, (2 * PI) / Q.grid[1])), 0.3).toConst();
        // (inland there is nothing to work out)
        const y = float(0).toVar();
        If(bed.lessThan(1.5).and(cell.lessThan(60)), () => { y.assign(heightAt(xz, bed, cell)); });
        return vec3(p.x, y, p.z);
    })();
    // (what lies beyond the far plane is squeezed onto it, not cut off: from the clouds the sea goes on to the haze)
    // (and from high up, where depth is kept too coarsely to tell the water from its own shallows, it is brought a hair
    // nearer. Where that lays it over dry ground nothing shows: the shading below leaves dry ground as it finds it)
    mat.vertexNode = Fn(() => { const p = modelViewProjection.toVar(); p.z.assign(min(p.z.sub(p.w.mul(smoothstep(500.0, 1500.0, cameraPosition.y)).mul(2.4e-7)), p.w.mul(0.999999))); return p; })();

    // ---- shading
    const P = positionWorld, xz = P.xz;
    const toEye = cameraPosition.sub(P), dist = length(toEye), V = normalize(toEye);

    // rings spreading from the speaker in the lagoon: where it is (x, z), how hard it plays, which way it is turned
    const uRipple = uniform(new THREE.Vector4(0, 0, 0, 0));
    // who stands in the water: for each animal where it is (x, z), how far its rings go and a number of its own; then for each
    // foot and its muzzle where it is, how strong its rings are, how thick it is
    const uWade = uniformArray(Array.from({ length: WADE.animals * (WADE.points + 1) }, () => new THREE.Vector4()), 'vec4'), uWading = uniform(0, 'int'), who = [], nose = new THREE.Vector3();
    const uPixel = uniform(0.0006);                    // how wide one pixel is at a metre
    const irrSky = vec3(...atmosphere.env.skyIrradiance);

    // How much of a ray that leaves the lake at `from` is stopped by what stands round it (x), and whether that is the hill (y)
    const uLine = uniformArray(skylineOf(), 'vec4');
    const skyline = (from, dir, soft) => {
        const c = from.sub(vec2(LAKE.x, LAKE.z)).toConst(), flat = max(length(dir.xz), 1e-3).toConst(), h = dir.xz.div(flat).toConst(), rise = dir.y.div(flat).toConst(), along = dot(c, h).toConst(), room = along.mul(along).sub(dot(c, c)).toConst();
        const to = (R) => sqrt(max(room.add(R.mul(R)), 1)).sub(along).max(4), q = c.add(h.mul(to(float(LAKE.r)))), at = atan(q.y, q.x).div(2 * PI).add(1).mul(LINE).toConst();
        const i = int(floor(at)).toConst(), L = mix(uLine.element(i.mod(LINE)), uLine.element(i.add(1).mod(LINE)), smoothstep(0.0, 1.0, fract(at))).toConst();
        // (a wood ends in crowns, one higher than the next, and not in a line)
        const crown = texture(foam.tex, vec2(at.mul(0.083), 0.37)).level(0).b.sub(0.5).mul(0.42).add(texture(foam.tex, vec2(at.mul(0.31), 0.71)).level(0).b.sub(0.5).mul(0.3)).add(1);
        const trees = L.y.mul(crown).div(to(L.x)).toConst(), hill = L.w.div(to(L.z)).toConst(), behindTrees = smoothstep(trees.add(soft), trees.sub(soft), rise).toConst(), behindHill = smoothstep(hill.add(soft), hill.sub(soft), rise);
        // That ring is round and the lake is not. In its bays and on the river, and wherever one looks down on it from a hill and sees the image beside the
        // thing, the ground itself is asked, at a few places along the ray, and wood stands on it from a few steps behind the shore.
        const own = max(smoothstep(0.94, 0.72, length(c).div(L.x)).oneMinus(), smoothstep(14.0, 45.0, cameraPosition.y)).toConst(), any = float(max(behindTrees, behindHill)).toVar(), over = float(behindTrees.oneMinus()).toVar();
        If(own.greaterThan(0.002), () => {
            const met = float(0).toVar(), leaf = float(0).toVar();
            // (Nothing on the shore is higher than some thirty metres. What stands farther off than that is seen under this angle is no part of the image, and
            // all the looks are spent on what may be; each frame they fall a little differently, so that no trunk stands between two of them for good.)
            // (Where frames are not gathered the few looks stay where they are, and would leave loose scraps of wood on the water: there each is wide and soft.)
            const edge = float(soft).add(quality.taa ? 0.02 : 0.2).toConst(), LOOKS = fine ? 9 : 5, reach = min(float(30).div(max(rise, 0.02)), 280).toConst(), start = quality.taa ? fract(grain().mul(3.71).add(0.19)).toConst() : float(0.5);
            for (let k = 0; k < LOOKS; k++) {
                const d = reach.mul(start.add(k).div(LOOKS)).add(2).toConst(), p = from.add(h.mul(d)).toConst(), g = terrain.gridHeight(p).toConst(), n = texture(foam.tex, p.div(61)).level(1).toConst();
                const stands = smoothstep(0.9, 2.0, g).mul(smoothstep(110.0, 70.0, g)).mul(smoothstep(0.2, 0.62, n.b).mul(13).add(n.r.mul(6)).add(6));
                const hit = smoothstep(edge, edge.negate(), rise.sub(g.max(0).add(stands).div(d))).toConst();
                leaf.assign(mix(leaf, n.r.mul(0.7).add(n.b.mul(0.5)), hit)); met.assign(max(met, hit));
            }
            any.assign(mix(any, met, own)); over.assign(mix(over, leaf.mul(0.9), own));
        });
        return vec2(any, over);
    };

    // Reflections of what is on screen: the mirrored ray is laid across the picture and followed in even steps until
    // it passes behind something. Each frame starts it a little differently, so the steps never show.
    // Returns where it struck (xy), how sure that is (z), and how sure it is that it struck nothing (w).
    const mirror = (N, shake) => {
        const Nv = normalize(N.transformDirection(cameraViewMatrix)).toConst(), p0 = positionView.toConst(), Rv = reflect(normalize(p0), Nv).toConst();
        const reach = min(select(Rv.z.greaterThan(1e-4), p0.z.negate().sub(0.6).div(max(Rv.z, 1e-4)), 1e6), dist.mul(3).add(260)).toConst(), p1 = p0.add(Rv.mul(reach)).toConst();
        const a = cameraProjectionMatrix.mul(vec4(p0, 1)).toConst(), b = cameraProjectionMatrix.mul(vec4(p1, 1)).toConst();
        const flat = (q) => { const c = q.xy.div(q.w).mul(0.5).add(0.5); return vec2(c.x, c.y.oneMinus()); };
        const s0 = flat(a).toConst(), s1 = flat(b).toConst(), d = s1.sub(s0).toConst(), i0 = float(1).div(p0.z).toConst(), i1 = float(1).div(p1.z).toConst();
        // no further than the edge of the picture
        const wall = (o, v) => select(abs(v).lessThan(1e-6), 1e6, select(v.greaterThan(0), float(1).sub(o), o.negate()).div(v)), last = min(min(wall(s0.x, d.x), wall(s0.y, d.y)), 1).toConst();
        const zOn = (u) => float(1).div(mix(i0, i1, u));
        // How high the thing drawn at a place of the picture stands over the water. The picture is from before there was any water in
        // it: beside a leg it shows the bottom, bare and bright in the sun, and that is no part of what the surface mirrors.
        const upV = cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz.toConst(), P0 = cameraProjectionMatrix.element(0).x, P1 = cameraProjectionMatrix.element(1).y, P2 = cameraProjectionMatrix.element(2);
        const heightOf = (at, z) => cameraPosition.y.sub(dot(upV, vec3(at.x.mul(2).sub(1).add(P2.x).div(P0), at.y.mul(-2).add(1).add(P2.y).div(P1), -1)).mul(z));
        // (found with fewer steps it is found less exactly, and is believed all the same)
        const slack = fine ? 1 : 2.5, lo = float(0).toVar(), zl = float(p0.z).toVar(), had = float(1).toVar(), out = vec4(0).toVar(), went = float(0).toVar();
        Loop(Q.mirror, ({ i }) => {
            // (The last step always stands on the ray's very end. A ray that climbs out over the far wood has most of its way in its
            // last few pixels: whether it still met a tree there must not hang on where a step happened to fall.)
            const u = last.mul(pow(min(float(i).add(shake).add(0.15).div(Q.mirror - 0.85), 1), 1.4)).toConst(), z = zOn(u).toConst(), sz = viewZ(s0.add(d.mul(u))).toConst(), behind = sz.sub(z).toConst();
            // (behind something, but not so far behind that the ray has simply passed beyond it)
            // (nor is it looked at again at every step on its way along behind the same thing: `had` is how far off that was)
            If(behind.greaterThan(0).and(behind.lessThan(abs(z.sub(zl)).mul(1.4).add(z.mul(-0.012)).add(0.5))).and(abs(sz.sub(had)).greaterThan(sz.mul(-0.03).add(0.4))), () => {
                const a0 = float(lo).toVar(), a1 = float(u).toVar();
                Loop(fine ? 5 : 4, () => { const m = a0.add(a1).mul(0.5).toConst(); If(viewZ(s0.add(d.mul(m))).greaterThan(zOn(m)), () => { a1.assign(m); }).Else(() => { a0.assign(m); }); });
                // Where the two do not meet, the ray went in behind the edge of a thing and struck nothing: it goes on. Given up
                // there, one frame would find what lies beyond and the next would not, and that shows as grain.
                const at = s0.add(d.mul(a1)).toConst(), hz = viewZ(at).toConst(), rz = zOn(a1).toConst(), near = smoothstep(rz.mul(-0.03 * slack).add(1.2 * slack), rz.mul(-0.012 * slack).add(0.3 * slack), abs(hz.sub(rz))).mul(smoothstep(-0.03, 0.05, heightOf(at, hz))).toConst();
                If(near.greaterThan(out.z), () => { went.assign(a1); out.assign(vec4(at, near.mul(select(hz.greaterThan(cameraFar.mul(-0.9)), 1, 0)), 0)); });
                If(near.greaterThan(0.5), () => { Break(); });
            });
            had.assign(select(behind.greaterThan(0), sz, 1)); lo.assign(u); zl.assign(z);
        });
        // A ray that slips in under a belly is stopped at its very outline, where the picture is half skin and half whatever lies behind,
        // sand in the sun more often than not; and all the water beneath would take that one colour. So it is read a step further in.
        const inside = out.xy.add(normalize(d.mul(screenSize).add(vec2(0, 1e-5))).mul(2.5).div(screenSize)).toConst(), struck = viewZ(out.xy).toConst();
        out.xy.assign(select(abs(viewZ(inside).sub(struck)).lessThan(struck.mul(-0.02).add(0.3)), inside, out.xy));
        // how well the picture's edge is kept clear of: nothing may end there in a line
        const within = (at) => smoothstep(0.0, 0.07, at.x).mul(smoothstep(1.0, 0.93, at.x)).mul(smoothstep(0.0, 0.07, at.y));
        // A ray that struck nothing leaves with the picture's own answer: what is seen where it ends. That is the open sky, or the
        // crown of a tree it slipped past behind, and either way it is what the rays beside it have found. (Not where something
        // stands there that is nearer than the water's far side: a leg, a rock.)
        const z1 = viewZ(s1).toConst(), hit = step(0.5, out.z).toConst();
        out.w.assign(within(s1).mul(select(last.greaterThan(0.999), 1, 0)).mul(smoothstep(1.2, 2.0, z1.div(p0.z))).mul(hit.oneMinus()));
        // how long the ray was, in metres
        const long = select(hit.greaterThan(0), went.mul(i1).div(mix(i0, i1, went)).mul(reach), reach.mul(8)).toConst();
        out.xy.assign(mix(s1, out.xy, hit));
        out.z.assign(hit.mul(within(out.xy)));
        return { at: out, long };
    };

    const color = Fn(() => {
        const open = openAt(xz).toConst(), bed = terrain.gridHeight(xz).toConst(), depth = max(P.y.sub(bed), 0).toConst();
        const bare = atmosphere.airTaken(cameraPosition, P);
        const across = dist.mul(uPixel).toConst(), foot = max(across, across.div(max(V.y, 0.02)).div(quality.light.aniso)).toConst();   // metres a pixel covers

        // How much of the sea one pixel covers away from the eye: low across the water a great deal. Whatever is not many times longer
        // than that is squeezed into a line there. So before it comes to that a wave stops being a slope and becomes roughness,
        // a patch of wind becomes the average of all patches, and the far sea is a sheen with nothing in it but what is really broad.
        const span = across.div(max(V.y, 0.004)).toConst(), blurA = smoothstep(1.5, 9.0, span).mul(open).toConst(), blurB = smoothstep(0.6, 3.0, span).mul(open).toConst();
        const broad = (v, size) => mix(v, 0.5, smoothstep(size / 26, size / 8, span).mul(open));

        const foamAt = (size, off = null) => texture(foam.tex, off ? xz.div(size).add(off) : xz.div(size));

        // wind does not lie evenly on water: it comes down in patches that ruffle it and leave slicks between
        const gustA = texture(foam.tex, xz.div(1730).sub(wind.mul(t.mul(0.0011)))).b, gustB = texture(foam.tex, xz.div(390).sub(wind.mul(t.mul(0.004))).add(0.31)).b;
        const gust = broad(gustA, 500).mul(0.62).add(broad(gustB, 120).mul(0.38)).toConst(), blow = mix(smoothstep(0.4, 0.72, gust).mul(0.5).add(0.07), smoothstep(0.2, 0.72, gust).mul(0.85).add(0.42), open).toVar();
        // Out toward the horizon the patches are what one sees of the sea: lanes where the wind is down on it, dark, and between them
        // slicks that shine. They are drawn out along the wind, and the farther off the larger they have to be to be told apart.
        If(open.greaterThan(0.003).and(dist.greaterThan(250)).and(V.y.lessThan(0.6)), () => {
            const turned = vec2(dot(xz, wind), dot(xz, vec2(-WIND[1], WIND[0]))).toConst(), way = t.mul(0.0011);
            const lane = broad(texture(foam.tex, turned.div(vec2(9800, 3100)).sub(vec2(way.mul(0.4), 0.2))).b, 1100).mul(0.5).add(broad(texture(foam.tex, turned.div(vec2(2900, 760)).sub(vec2(way.mul(1.3), 0.6))).b, 260).mul(0.5));
            blow.assign(mix(blow, smoothstep(0.4, 0.57, lane).mul(1.1).add(0.18), smoothstep(250.0, 1200.0, dist).mul(smoothstep(0.6, 0.35, V.y)).mul(blurB.mul(0.4).add(0.5)).mul(open)));
        });
        // On the lake it is smaller than that, and the wood lets it down here and there: cat's paws, that run over the still
        // water and go out. (Down by the shore they are too far off and too flat to be told from the ripples.)
        const paw = float(0).toVar();
        If(open.lessThan(0.997).and(cameraPosition.y.greaterThan(14)), () => {
            const turned = vec2(dot(xz, wind), dot(xz, vec2(-WIND[1], WIND[0])));
            const lie = texture(foam.tex, turned.div(vec2(310, 120)).sub(vec2(t.mul(0.015), 0))).b.mul(0.62).add(texture(foam.tex, turned.div(vec2(83, 37)).add(vec2(0.4, t.mul(-0.03)))).b.mul(0.38));
            const high = open.oneMinus().mul(smoothstep(14.0, 70.0, cameraPosition.y)).toConst();
            paw.assign(smoothstep(0.36, 0.6, lie).mul(high));
            // (and between them the wood keeps the wind off: there it is a mirror)
            blow.assign(blow.mul(high.mul(-0.7).add(1)).add(paw.mul(0.7)));
        });
        const kA = open.mul(smoothstep(0.6, 9.0, depth).mul(0.9).add(0.1)).toConst(), kB = mix(blow.mul(0.26).add(paw.mul(0.3)), blow.mul(0.35).add(0.68), open).mul(smoothstep(0.05, 2.0, depth).mul(0.65).add(0.35)).toConst(), kC = blow.mul(mix(0.8, 1.0, open)).add(open.oneMinus().mul(0.06)).toConst();
        // From high up the long waves are still wider than a pixel, but the light they send back is that of the thousands of
        // small ones riding on them: they hardly show as slopes of their own, and what they were counts as roughness instead.
        // (Not low across the water: there one sees their flanks, one behind the other, as far as the eye can tell them apart.)
        const down = smoothstep(0.14, 0.5, V.y).toConst(), aloft = smoothstep(0.25, 1.0, across).mul(0.78).mul(down).toConst();
        // (still more so the ones a tree long: each would show as a wave of its own, and make the island a model on a table)
        // (and from the air also out toward the horizon, where each would be a grey lens as long as a wood)
        const calm = smoothstep(0.16, 0.62, across).mul(0.8).mul(max(down, smoothstep(50.0, 130.0, cameraPosition.y).mul(smoothstep(0.02, 0.1, V.y)).mul(grained ? 0.5 : 1))).toVar();
        // (On small machines the waves as long as a tree come from a coarse picture read once. From a cliff they would lie on the sea as pale
        // and green blots: so there more of them counts as roughness.)
        if (!Q.twice && !grained) calm.assign(max(calm, smoothstep(35.0, 120.0, dist).mul(0.5)));
        const A = vec4(0).toVar();
        const B = vec4(0).toVar(), D = vec4(0).toVar(), turnsA = float(0).toVar(), turnsB = float(0).toVar();
        If(open.greaterThan(0.003), () => {
            if (grained) {
                const dx = dFdx(xz).toConst(), dy = dFdy(xz).toConst();
                // (From a height the same grain is the finer the higher: a sea with waves as long as the beach is wide makes the island a toy.)
                const fly = smoothstep(75.0, 150.0, cameraPosition.y).mul(1.2).add(1).toConst();
                turnsA.assign(log2(max(span.div(fly.mul(4.5)), 1)).div(Math.log2(1.7))); turnsB.assign(clamp(log2(max(span.div(fly.mul(1.7)), 1)).div(Math.log2(1.6)), 0, 6));
                const turnsD = clamp(log2(max(span.div(0.3), 1)).div(Math.log2(1.6)), 0, 5).toConst();
                const lay = () => { A.assign(farther(0, xz, 37, 1.7, turnsA, dx, dy)); B.assign(farther(1, xz, -51, 1.6, turnsB, dx, dy)); };
                // (Small machines read each sheet once where one look is enough: close by, where nothing is laid out larger yet, and from high
                // above, where these waves count as roughness and hardly show.)
                if (fine) { lay(); D.assign(farther(2, xz, 23, 1.6, turnsD, dx, dy).mul(exp(turnsD.mul(-0.07)))); }
                else {
                    If(max(turnsA, turnsB).greaterThan(0).and(V.y.lessThan(0.5)), lay).Else(() => { A.assign(pair(0, xz, 37, 1.7)); B.assign(pair(1, xz, -51, 1.31)); });
                    D.assign(pair(2, xz, 23, 1.6));
                }
            } else { A.assign(pair(0, xz, 37, 1.7)); B.assign(pair(1, xz, -51, 1.31)); D.assign(pair(2, xz, 23, 1.6)); }
        }).Else(() => { B.assign(pair(1, xz, -51, 1.31)); D.assign(pair(2, xz, 23, 1.6)); });
        // (what is left of each as shape)
        // (the longer the waves that stand for it, the flatter they are)
        const leftA = grained ? exp(turnsA.mul(-0.22)).toConst() : blurA.oneMinus(), leftB = grained ? exp(turnsB.mul(-0.14)).mul(smoothstep(14.0, 40.0, span).oneMinus()).toConst() : blurB.oneMinus();
        const asA = aloft.oneMinus().mul(leftA).mul(smoothstep(75.0, 150.0, cameraPosition.y).mul(-0.6).add(1)).toConst(), asB = calm.oneMinus().mul(leftB).toConst();
        // From a cliff the waves as long as a tree lie flat before the eye, each a soft streak many times wider than high, and the sea looks smeared. What
        // makes water crisp there are the short ones: so they carry more of the slope, and the long ones less, until one looks along the surface.
        const crisp = grained ? smoothstep(0.03, 0.12, across).mul(smoothstep(0.06, 0.16, V.y)).mul(open).toConst() : float(0);
        const bunch = A.w.mul(kA).mul(blurA.oneMinus()).add(B.w.mul(kB).mul(blurB.oneMinus())).toConst();
        // (a crest is narrower than a trough: where the surface is bunched up it is also steeper)
        const slope = A.xy.mul(kA).mul(asA).add(B.xy.mul(kB).mul(asB).mul(crisp.mul(-0.45).add(1))).add(D.xy.mul(kC).mul(crisp.mul(0.7).add(1))).mul(clamp(bunch.mul(0.9), -0.3, 0.5).add(1)).toVar();

        // how steeply the bed goes down here, off the pixels next door
        const steep = max(abs(dFdx(bed)).div(max(length(dFdx(xz)), 1e-3)), abs(dFdy(bed)).div(max(length(dFdy(xz)), 1e-3))).toConst();
        // ---- the surf, for the sea alone (the lake is spared the work of it, and so is the deep)
        const s = { off: float(1e3).toVar(), f: float(0.5).toVar(), strong: float(0).toVar(), where: float(0).toVar(), lag: float(0).toVar(), run: float(0).toVar(), g: float(0).toVar() }, bore = float(0).toVar(), web = vec4(0).toVar();
        // how far toward the eye from the flat sheet a breaker stops the look, how high above it, how steeply its face stands to the eye, and how much
        // of what is mirrored there is the next breaker
        const ride = float(0).toVar(), lift = float(0).toVar(), tipped = float(0).toVar(), faced = float(0).toVar();
        If(open.greaterThan(0.003), () => {
            web.assign(foamAt(11.5, wind.mul(t.mul(-0.006))));
        });
        If(open.greaterThan(0.003).and(depth.lessThan(8)), () => {
            // (the front of a breaker is torn, not drawn with a ruler)
            const S = surfAt(xz, web.b.sub(0.5).mul(0.075).add(foamAt(3.1).r.sub(0.5).mul(0.05)).add(foamAt(47).b.sub(0.5).mul(0.2)));
            for (const k in s) s[k].assign(S[k]);
            // (under a cliff the bed falls away too fast for a wave to stand up on it: no breakers there, only wash)
            s.where.mulAssign(smoothstep(0.5, 0.2, steep)); S.where = s.where; bore.assign(boreAt(S, S.f));
            // Low across the water a breaker hides what lies behind it, and what one sees of the surf is mostly faces. So the look is not
            // ended on the flat sheet but followed back toward the eye, over the shape of the waves: where it first dips under a
            // crest, there it ends. (From above a face is a thin line and nothing more: there the foam alone tells where the waves are.) Along so short a way a wave is the same all along its length, and nothing has to be looked up.
            if (quality.post >= 1) If(S.off.lessThan(125).and(open.greaterThan(0.5)).and(dist.lessThan(700)).and(V.y.lessThan(0.22)), () => {
                // which way `off` grows, and how fast, from the pixels next door. (Round a reef it grows many times faster than off a beach,
                // and all ways at once: a wave with a shape would close into a ring there.)
                const ax = dFdx(xz).toConst(), ay = dFdy(xz).toConst(), ox = dFdx(S.off), oy = dFdy(S.off), det = ax.x.mul(ay.y).sub(ax.y.mul(ay.x)).toConst();
                const out = vec2(ox.mul(ay.y).sub(oy.mul(ax.y)), oy.mul(ax.x).sub(ox.mul(ay.x))).div(select(abs(det).lessThan(1e-9), 1e-9, det)).toVar(); const fall = length(out).toConst(); out.mulAssign(min(float(1.6).div(max(fall, 1e-3)), 1));
                const flat = max(length(V.xz), 1e-3).toConst(), rise = V.y.div(flat).toConst(), back = V.xz.div(flat).toConst(), per = dot(back, out).toConst();
                const before = S.strongOf(S.id.sub(1)).toConst(), after = S.strongOf(S.id.add(1)).toConst(), good = smoothstep(3.0, 1.8, fall).mul(smoothstep(0.08, 0.3, fall)).mul(smoothstep(0.5, 0.2, steep)).mul(smoothstep(700.0, 400.0, dist)).mul(smoothstep(0.22, 0.12, rise)).mul(open).toConst();
                // (a crest is no ruler: it is higher here, lower there, and where it has gone over its top is torn. Asked at the foot of the
                // wave, so that the whole of it from front to back is one height.)
                const foot = xz.sub(out.mul(S.f.mul(SURF.length))).toConst(), torn = texture(foam.tex, foot.div(26).add(S.id.mul(0.31))).level(0).toConst(), heap = torn.b.mul(0.9).add(torn.r.mul(0.35)).add(0.38).toConst();
                const tall = (way) => { const p = S.f.add(way.div(SURF.length)).toConst(), f = fract(p).toConst(); return waveAt(S.off.add(way), f, select(p.lessThan(0), before, select(p.lessThan(1), S.strong, after))).mul(heap).mul(good); };
                const most = min(float(1.05).div(max(rise, 1e-3)), float(SURF.length * 0.95).div(max(abs(per), 0.02))).toConst(), STEPS = fine ? 9 : 6;
                const shake = quality.taa ? grain().toConst() : float(0.5), over = float(most).toVar(), at = float(0).toVar();
                Loop(STEPS, ({ i }) => {
                    const u = most.mul(float(STEPS).sub(float(i)).sub(shake).div(STEPS)).toConst();
                    If(tall(u.mul(per)).greaterThan(u.mul(rise)), () => { at.assign(u); Break(); });
                    over.assign(u);
                });
                for (let k = 0; k < (fine ? 4 : 3); k++) { const m = over.add(at).mul(0.5).toConst(), under_ = tall(m.mul(per)).greaterThan(m.mul(rise)).toConst(); at.assign(select(under_, m, at)); over.assign(select(under_, over, m)); }
                const way = at.mul(per).toConst(), h = tall(way).toConst(), e = 0.22;
                ride.assign(at); lift.assign(h);
                const tip = clamp(tall(way.add(e)).sub(tall(way.sub(e))).div(2 * e), -1.3, 1.3).toConst();
                slope.addAssign(out.mul(tip)); tipped.assign(saturate(tip.mul(per).negate()));
                // what the water between two waves mirrors is, low down, the face of the next one
                const Rf = reflect(V.negate(), normalize(vec3(slope.x.mul(-0.5), 1, slope.y.mul(-0.5)))).toConst(), climb = max(Rf.y, 0.02).div(max(length(Rf.xz), 1e-3)).toConst(), go = dot(Rf.xz.div(max(length(Rf.xz), 1e-3)), out).toConst();
                for (const m of fine ? [1.2, 3, 6, 10] : [2, 6]) faced.assign(max(faced, smoothstep(-0.05, 0.12, tall(way.add(go.mul(m))).sub(h).sub(climb.mul(m)))));
                const p = S.f.add(way.div(SURF.length)).toConst();
                s.off.assign(S.off.add(way)); s.f.assign(fract(p)); s.strong.assign(select(p.lessThan(0), before, select(p.lessThan(1), S.strong, after)));
                s.where.assign(brokenAt(s.off, s.strong).mul(smoothstep(-4.0, 3.0, s.off)).mul(smoothstep(0.5, 0.2, steep)));
                bore.assign(h.mul(0.8));
                web.assign(texture(foam.tex, xz.add(back.mul(at)).div(11.5).add(wind.mul(t.mul(-0.006)))));
            });
        });
        const surf = s.where.mul(open).toConst();

        const rv = xz.sub(uRipple.xy), rr = length(rv).add(1e-3).toConst();
        If(rr.lessThan(64).and(uRipple.z.greaterThan(0)).and(open.lessThan(0.5)), () => {
            // No ring stays a circle for long: the breeze and the shallows hold one side of it back and hurry the other,
            // it is strong here and gone there, and every stone it meets sends out a smaller ring of its own.
            const n1 = texture(foam.tex, xz.div(37).add(vec2(t.mul(0.004), 0.3))).level(0).b.toConst(), n2 = texture(foam.tex, xz.div(16.5).sub(vec2(0.2, t.mul(0.006)))).level(0).b.toConst();
            const late = n1.sub(0.5).mul(rr.mul(0.16).min(3.2)).add(n2.sub(0.5).mul(rr.mul(0.07).min(1.3))).toConst(), beat = t.mul(RING.w).toConst();
            const wave = (from, far, w0) => {
                const v = xz.sub(from), l = length(v).add(1e-3).toConst(), ph = l.add(far).mul(RING.k).sub(beat).add(late).toConst();
                // (a tall ring runs ahead of the fine ones it drags along: on its back they show as a finer comb)
                return v.div(l).mul((fine ? sin(ph).mul(0.8).add(sin(ph.mul(2.7).add(n2.mul(5))).mul(0.13)) : sin(ph).mul(0.85)).mul(w0(l)));
            };
            const sum = wave(uRipple.xy, 0, (l) => smoothstep(2.6, 5.0, l).mul(exp(l.mul(-1 / 17)))).toVar();
            const co = uRipple.w.cos().toConst(), si = uRipple.w.sin().toConst();
            for (const [x, z, much, r0] of fine ? RING.stones : RING.stones.slice(0, 2)) {
                const at = uRipple.xy.add(vec2(co.mul(x).add(si.mul(z)), co.mul(z).sub(si.mul(x))));
                sum.addAssign(wave(at, Math.hypot(x, z), (l) => smoothstep(r0 * 0.6, r0 * 1.5, l).mul(exp(l.mul(-1 / 5))).mul(much)));
            }
            slope.subAssign(sum.mul(uRipple.z).mul(0.46).mul(smoothstep(0.28, 0.62, n1.mul(0.55).add(n2.mul(0.45))).mul(0.85).add(0.25))
                // (rings closer together than the picture can show would only shimmer)
                .mul(smoothstep(1.7, 0.4, across.div(max(V.y, 0.02)))));
        });

        // Rings spread from every leg that stands in the lake and from a muzzle that drinks: narrow waves that bend what the
        // water mirrors, and nothing more. They come in bursts, as the weight shifts, and are gone within a few steps.
        If(open.lessThan(0.5).and(depth.lessThan(2.6)).and(uWading.greaterThan(0)), () => {
            const fine_ = smoothstep(0.2, 0.07, across.div(max(V.y, 0.02))).toConst();             // (finer than the picture can show they would only shimmer)
            If(fine_.greaterThan(0), () => {
                const uneven = texture(foam.tex, xz.div(5.3).add(vec2(t.mul(0.01), 0))).level(0).b.toConst(), sum = vec2(0).toVar();
                Loop({ start: 0, end: uWading, type: 'int', name: 'who' }, ({ who }) => {
                    const c = uWade.element(who.mul(WADE.points + 1)).toConst();
                    If(length(xz.sub(c.xy)).lessThan(c.z), () => {
                        Loop({ start: 1, end: WADE.points + 1, type: 'int', name: 'leg' }, ({ leg }) => {
                            const q = uWade.element(who.mul(WADE.points + 1).add(leg)).toConst(), v = xz.sub(q.xy).toConst(), r = length(v).add(1e-3).toConst(), own = float(leg).mul(2.3).add(c.w).toConst();
                            const burst = sin(r.mul(1.9).sub(t.mul(1.9 * WADE.w / WADE.k)).add(own.mul(1.7))).mul(0.45).add(0.55);
                            sum.addAssign(v.div(r).mul(sin(r.add(uneven.mul(0.22)).mul(WADE.k).sub(t.mul(WADE.w)).add(own)).mul(q.z).mul(burst).mul(smoothstep(q.w.mul(0.7), q.w.mul(1.5), r)).mul(exp(r.mul(-0.42)))));
                            // (and close about the leg it stands up in a collar, a hand's breadth wide, that catches another part of the sky)
                            sum.addAssign(v.div(r).mul(q.z).mul(exp(r.sub(q.w).max(0).mul(-5))).mul(1.8));
                        });
                    });
                });
                slope.subAssign(sum.mul(fine_).mul(uneven.mul(0.9).add(0.35)));
            });
        });

        // what is too small to see as shape: so much for each doubling from a finger's width up to a pixel
        const lost = clamp(log2(foot.mul(2.4).div(0.017)), 0.35, 10.5).mul(PER_OCTAVE).mul(mix(blow.mul(blow).mul(0.5), blow.mul(blow).mul(0.72).add(0.24), open)).add(asA.mul(asA).oneMinus().mul(kA).mul(kA).mul(PER_OCTAVE * 2.6)).add(asB.mul(asB).oneMinus().mul(kB).mul(kB).mul(PER_OCTAVE * 2.6)).toConst();
        const rough = sqrt(lost).toConst();
        const N = normalize(vec3(slope.x.negate(), 1, slope.y.negate())).toConst();

        const shade = mix(terrain.sunVisAt(xz).mul(atmosphere.cloudShadow(P)), 1.0, aloft.mul(open).mul(0.42)).toConst();
        const daylight = irrSky.add(uSunColor.mul(uSunDir.y).mul(shade)).toConst();

        // ---- what the surface mirrors. Seen low across the water only the faces turned toward the eye are seen at all,
        // so on the average the mirror leans this way, and shows sky from well above the horizon
        const low = float(1).div(max(V.y, 0.01)).mul(length(V.xz)).toConst(), x = rough.mul(low).toConst(), lean = rough.mul(x).div(sqrt(x.mul(x).div(1.57).add(1))).toConst();
        const toward = V.xz.div(max(length(V.xz), 1e-4)).toConst();
        const face0 = normalize(vec3(slope.negate().add(toward.mul(lean)), 1).xzy).toConst(), d0 = dot(face0, V).toConst();
        // (the back of a wave, turned away from the eye, is not seen: the crest in front of it hides it. So a face never quite
        // turns its back but levels off edge-on; cut off there it would show as flat grey flakes)
        const level = (give) => min(d0.add(sqrt(d0.mul(d0).add(give))).mul(0.5), 1.0), ndv = level(0.022).toConst();
        // (the lake has no waves to hide behind one another, and its mirror is not tipped up for them: the trees stay in it)
        const face = normalize(face0.add(V.mul(level(mix(0.0012, 0.022, open)).sub(d0)))).toConst();
        const fres = pow(ndv.oneMinus(), exp(rough.mul(-2.69)).mul(5)).div(pow(rough, 1.5).mul(22.7).add(1)).mul(0.98).add(0.02).toVar();
        // (a ruffled patch turns half of its facets away from the eye, and those mirror several times as much)
        fres.assign(fres.mul(paw.mul(-0.7).add(1).mul(open.oneMinus()).mul(smoothstep(14.0, 70.0, cameraPosition.y)).mul(1.5).add(1)).add(paw.mul(0.13)));
        const R = reflect(V.negate(), face).toConst(), up = normalize(vec3(R.x, abs(R.y).add(0.01), R.z)).toConst();
        // (a swell mirrors no single cloud: its facets look at half the sky at once, and what they send back is the middle of the grey and the blue)
        const heaven = skyMirror(up, log2(rough.mul(open.mul(2).add(1)).mul(quality.clouds.mapW / 5).add(1))).toConst(), sky = vec3(heaven).toVar();
        // (round the lake the horizon is trees, on screen or off it)
        const banks = vec3(0.030, 0.042, 0.018).mul(irrSky.add(uSunColor.mul(0.25))).mul(0.32);
        If(open.lessThan(0.997), () => {
            const stop = skyline(xz, up, rough.mul(0.8).add(0.012)).toConst();
            sky.assign(mix(sky, mix(banks, banks.mul(1.7).add(irrSky.mul(0.012)), stop.y), open.oneMinus().mul(stop.x).mul(0.96)));
        });
        // (between two breakers it is the face of the next one: green water, not sky. That is the dark trough before a wave)
        sky.assign(mix(sky, daylight.mul(vec3(0.030, 0.082, 0.074)).div(PI), faced.mul(0.8)));
        // (small machines do it for the lake alone, which is small and still, and seen from close by)
        if (Q.mirror) If(cameraPosition.y.lessThan(fine ? 420 : 120).and(dist.lessThan(fine ? 1400 : 260)).and(fres.greaterThan(fine ? 0.025 : 0.1)).and(open.lessThan(fine ? 2 : 0.5)), () => {
            // (what is left of the roughness is dealt out one facet a frame: over a few frames the image is drawn out
            // toward the eye, as reflections in ruffled water are)
            const g = quality.taa ? grain().toConst() : float(0.5), g2 = fract(g.mul(17.31).add(0.27));
            // Low over a lake the rings come straight at the eye and only draw an image out in height: its sides would stay as straight as
            // the thing's own. It is the small ripples crossing them that shake those to and fro, the more the farther from its foot.
            const beside = vec2(toward.y.negate(), toward.x).toConst(), shaken = dot(D.xy.add(B.xy), beside).mul(0.3).add(quality.taa ? g2.sub(0.5).mul(rough).mul(1.2) : 0).mul(open.oneMinus());
            const one = normalize(vec3(slope.negate().add(toward.mul(lean.add(g.add(g2).sub(1).mul(rough).mul(1.35)))).add(beside.mul(shaken)), 1).xzy);
            const found = mirror(one, fract(g.mul(7.7))), m = found.at.toConst();
            const low = smoothstep(fine ? 420.0 : 120.0, fine ? 260.0 : 60.0, cameraPosition.y).toConst();
            // Ripples draw a mirrored thing out toward the eye, the farther it stands from the water that mirrors it the more:
            // what touches the water is sharp there, a tree across the lake a long soft streak. One look at the picture for each
            // ray would tear it into leaves and gaps instead; so each looks at several places, one above the other.
            // (No look goes below the foot of what is mirrored; and close to a thing they only go up it: under a belly the picture
            // shows the bed, and that is no part of the image.)
            // (Where a ray ends counts for the lake alone: at sea a pixel holds facets turned every way, and what they all see together is
            // the blurred sky. So out there most rays have nothing to show, and need no look at all.)
            // (Small machines give it up on the river some way off: a strip of water between banks, where every other ray slips past a trunk, and
            // what was found and what was not would lie side by side as speckles.)
            const strip = fine ? float(1) : mix(1.0, smoothstep(95.0, 45.0, dist), smoothstep(LAKE.r * 1.05, LAKE.r * 1.3, length(xz.sub(vec2(LAKE.x, LAKE.z)))));
            const much = m.z.add(m.w.mul(open.oneMinus())).mul(low).mul(strip).toConst();
            If(much.greaterThan(0.002), () => {
                const spread = min(rough.add(0.006).mul(mix(3.6, 2.0, open)), up.y.mul(0.8)).mul(found.long.div(found.long.add(dist))).div(uPixel.mul(screenSize.y)).toConst(), seen = vec3(0).toVar(), TAPS = fine ? 5 : 3;
                const down = smoothstep(4.0, 25.0, found.long).toConst();
                for (let k = 0; k < TAPS; k++) seen.addAssign(min(picture(m.xy.add(vec2(0, spread.mul(mix(down, -1, g.add(k).div(TAPS)))))).rgb, vec3(12)));
                sky.assign(mix(sky, bare(seen.div(TAPS)), much));
            });
        });

        // ---- the sun in it: how many facets are turned just so
        // (from high up a cloud's shadow on the sea is no black hole: light comes in under it from the bright water all round)
        // (The sun's road on the sea is the one place where the far waves are still seen, as flanks that flash and flanks that do not: for it
        // they keep their slopes. And what is left as mere roughness is less than for the sky's light: else the road is a sheet of white
        // from one side of the picture to the other, and has no edge to thin out toward.)
        const H = normalize(V.add(uSunDir)).toConst(), want = H.xz.negate().div(H.y).sub(slope).sub(A.xy.mul(kA).mul(asA.oneMinus()).mul(0.9).add(B.xy.mul(kB).mul(asB.oneMinus()).mul(0.7)).mul(open).mul(aloft.oneMinus())).toConst();
        const ahead = dot(want, wind), side = dot(want, vec2(-WIND[1], WIND[0])), calmer = mix(1.0, 0.5, open).toConst(), vd = lost.mul(1.16).mul(calmer).add(0.0006), vs = lost.mul(0.84).mul(calmer).add(0.0006);
        const facets = exp(ahead.mul(ahead).div(vd).add(side.mul(side).div(vs)).mul(-0.5)).div(sqrt(vd.mul(vs)).mul(2 * PI));
        const fh = pow(float(1).sub(saturate(dot(V, H))), 5).mul(0.98).add(0.02);
        // From high up the sea is not smooth. Its long waves show as faint lines, lighter on the side of the sun; and the sun in it is
        // no sheen but thousands of sparks, each a few waves that happen to stand right for a moment. So the light is dealt
        // out among cells about as large as a pixel, on the water and not on the glass: most get next to nothing, a few very much.
        const grit = float(1).toVar(), sparks = float(1).toVar();
        If(aloft.greaterThan(0.01).and(open.greaterThan(0.003)), () => {
            const line = clamp(dot(A.xy.mul(kA).add(B.xy.mul(kB).mul(0.55)), uSunDir.xz).mul(-11), -2.2, 2.2).toConst();
            grit.addAssign(line.mul(aloft).mul(0.09).mul(open));
            const k = log2(across.mul(1.5)).toConst(), k0 = floor(k).toConst(), turned = vec2(dot(xz, wind), dot(xz, vec2(-WIND[1], WIND[0]))).toConst();
            const at = (e) => { const c = floor(turned.div(pow(2, e))).mod(289).toConst(), h = fract(sin(vec2(dot(c, vec2(12.99, 78.23)), dot(c, vec2(39.35, 11.14)))).mul(43758.5)).toConst(); return pow(abs(sin(h.x.add(t.mul(h.y.mul(0.16).add(0.1))).mul(PI))), 5.0).mul(2.95); };
            sparks.assign(mix(1.0, mix(at(k0), at(k0.add(1)), fract(k)).mul(exp(line.mul(0.5).sub(0.12))), aloft.mul(open).mul(0.62)));
        });
        const glint = uSunColor.mul(sparks).mul(min(facets.mul(fh).div(pow(H.y, 4).mul(4).mul(max(V.y, x.mul(0).add(rough.mul(0.8)).add(0.02)))), 9)).mul(shade);

        // ---- what lies under it: the seabed as drawn, displaced by the ripples
        const bend0 = N.xz.mul(0.045).mul(smoothstep(0.0, 1.5, depth)).div(max(dist.mul(0.06), 1.0));
        // (a ripple may only bend in what lies under the water: if the bent ray lands on something standing in
        // front of the surface, a leg or a rock, it is not bent at all)
        const bend = bend0.mul(select(viewZ(screenUV.add(bend0)).lessThan(positionView.z), 1.0, 0.0)).toConst();
        const asSeen = bare(picture(screenUV.add(bend)).rgb).toConst(), under = asSeen.toVar();
        // How much water the light crossed, measured: from the surface to whatever is drawn behind it at the
        // pixel the colour came from, and down to it from above. An animal's leg a hand under the surface is
        // seen through a hand of water, however deep the lake is there. (Far out there is nothing drawn, and
        // from high up the depth buffer is too coarse to measure a metre of water; there the map of the bed is asked.)
        const sight = max(positionView.z.sub(viewZ(screenUV.add(bend))), 0.0).mul(dist.div(max(positionView.z.negate(), 0.01))).toConst(), gap = sight.mul(V.y).toConst();
        // But the picture was taken without water, and looks straight on where water would bend the look down, to forty degrees and
        // more. Flat across the sea it sees the hills of the bed one behind the other, each with an outline, and through the
        // surface those would stand like sheets of coloured glass. So there the bed is not looked at but worked out, from the map: how
        // deep it lies below this very spot, and what grows on it. Only what is no part of the bed and comes near the surface, a leg, a rock, is still seen.
        const known = float(0).toVar();
        // (And from the clouds most of it: a shadow on the bed, that has an edge in the picture, has none under some metres of water.)
        If(open.greaterThan(0.003).and(V.y.lessThan(0.8).or(dist.greaterThan(500))), () => {
            known.assign(open.mul(max(smoothstep(0.8, 0.55, V.y), smoothstep(500.0, 900.0, dist).mul(0.75))).mul(max(smoothstep(0.25, 1.1, depth), smoothstep(25.0, 80.0, dist).mul(smoothstep(0.03, 0.4, depth)))));
            If(dist.lessThan(400), () => { const at = P.sub(V.mul(sight)); known.mulAssign(max(smoothstep(0.5, 1.1, at.y.sub(terrain.gridHeight(at.xz))).mul(smoothstep(-2.2, -0.8, at.y)).oneMinus(), smoothstep(250.0, 400.0, dist))); });
            If(known.greaterThan(0).and(depth.lessThan(30)), () => {
                const sn = V.xz.mul(1 / 1.33).toConst(), on = xz.sub(sn.div(sqrt(float(1).sub(dot(sn, sn)))).mul(min(depth, 12))).toConst();
                const lod = (size) => clamp(log2(max(dist.mul(0.15), span.mul(24)).div(size)), 0.0, 7.0), look = (at, size) => texture(noiseTex, at.div(size)).level(lod(size));
                const nb = look(on, 190.0).r, nm = look(on, 31.0).toConst(), ns = look(vec2(on.x.mul(0.8).sub(on.y.mul(0.6)), on.x.mul(0.6).add(on.y.mul(0.8))), 53.0).r;
                // (the same sand and the same meadows as the land's own shader lays there, see surface.js)
                const sand = vec3(0.50, 0.42, 0.29).mul(mix(1.0, 0.45, smoothstep(1.0, 14.0, depth))), meadow = smoothstep(0.50, 0.64, nb.mul(0.45).add(nm.r.mul(0.35)).add(ns.mul(0.2)).add(0.03)).mul(smoothstep(1.1, 2.2, depth.sub(nm.g.sub(0.5)))).mul(smoothstep(19.0, 9.0, depth));
                under.assign(mix(under, daylight.mul(mix(sand, mix(vec3(0.045, 0.068, 0.033), vec3(0.105, 0.083, 0.045), nm.b), meadow.mul(0.8))).div(PI), known));
            });
        });
        const film = mix(gap, depth, max(known, max(smoothstep(250.0, 600.0, dist), smoothstep(14.0, 24.0, depth)))).toConst();
        // (into the face of a breaker one looks level: through all the water of the wave, some metres of it, before there is any sand)
        const path = film.add(lift).mul(float(1).div(sqrt(float(1).sub(V.y.mul(V.y).oneMinus().div(1.77)))).add(1.13)).add(tipped.mul(lift).mul(10)).toConst();
        // Ground with water on it is dark: its grain is filled, and the light that would have left it goes round again. And
        // nothing shines down there: what the picture shows as a wet gleam on a rock is only a gleam in the open air.
        // (and deep down the light comes from all sides: no slope of the bed stands out there for facing the sun)
        // (it is dimmed as a whole: held down one colour at a time, sand would turn all the colours of the rainbow at the edge)
        under.mulAssign(mix(1.0, mix(0.6, 0.82, open), smoothstep(0.0, 0.05, film)));
        const grey = vec3(0.3, 0.55, 0.15); under.mulAssign(mix(1.0, min(dot(daylight, grey).mul(mix(0.07, mix(0.17, 0.088, smoothstep(4.0, 12.0, film)), open)).div(max(dot(under, grey), 1e-4)), 1.0), smoothstep(0.0, 0.12, film)));
        // The bed of a lake in a forest is not clean sand: silt and rotted leaves lie on it from a hand's depth down, soft and
        // dark. That is what makes such water a mirror; over a pale bed every shadow on the sand would cut the image in two.
        // (Looked down on from above it is another water: tan where one could stand, and a few steps farther out dark, with the wood and the sky in it. And the
        // silt lies in a haze of its own, that takes no shadow of a tree with an edge.)
        If(open.lessThan(0.997), () => {
            const above = smoothstep(0.22, 0.6, V.y).toConst(), silt = daylight.mul(vec3(0.185, 0.160, 0.088)).mul(texture(foam.tex, xz.div(41)).b.sub(0.5).mul(mix(0.9, 0.35, above)).add(1)).div(PI);
            // (and beds of weed grow up in it, here thick and there thin)
            const weed = smoothstep(0.3, 0.62, texture(foam.tex, xz.div(97).add(0.21)).b.mul(0.65).add(texture(foam.tex, xz.div(29)).b.mul(0.35))).toConst();
            // (nor is any shadow in it black: the light in the water beside it fills it)
            const lies = max(under.mul(mix(1.0, mix(0.24, 0.62, above), smoothstep(0.04, 0.55, film))), silt.mul(smoothstep(0.03, 0.3, film).mul(mix(0.42, 0.5, above))));
            under.assign(mix(mix(lies, silt.mul(mix(vec3(0.5), mix(vec3(0.17, 0.24, 0.15), vec3(0.38, 0.40, 0.24), weed), above)), smoothstep(mix(0.3, 0.05, above), mix(float(1.0), mix(0.5, 3.4, weed), above), min(film, depth))), under, open));
        });
        const over = smoothstep(0.2, 0.45, V.y).toConst(), soak = mix(mix(vec3(0.36, 0.29, 0.52), vec3(0.34, 0.20, 0.36), over), vec3(0.33, 0.066, 0.042), open), scatter = mix(mix(vec3(0.0150, 0.0245, 0.0165), vec3(0.0095, 0.0225, 0.0135), over), vec3(0.0058, 0.0200, 0.0345), open).toVar();
        // (the surf keeps sand and air in the water over the shallows: there it is pale)
        const stir = smoothstep(90.0, 6.0, s.off).mul(open).toConst();
        scatter.addAssign(vec3(0.030, 0.040, 0.032).mul(stir));
        const clear = exp(soak.mul(path).negate()).mul(exp(path.mul(stir).mul(-0.12))).toConst();
        // (the side of a wave that is turned to the sun lets more of it in, and a gust combs the water darker)
        const inner = daylight.mul(scatter).div(PI).mul(clamp(dot(A.xy.mul(kA).mul(blurA.oneMinus()).add(slope.mul(0.5)), uSunDir.xz).mul(-2.6).add(1.02), 0.55, 1.6).mul(mix(1.12, 0.9, blow)).mul(grit).mul(1.35));
        const below = under.mul(clear).add(inner.mul(clear.oneMinus())).toVar();
        // a crest with the sun behind it lets some of it through: the green of a wave's shoulder
        const behind = pow(saturate(dot(V, normalize(vec3(uSunDir.x.negate(), 0.18, uSunDir.z.negate())))), 3).mul(saturate(bunch.mul(1.7).add(0.18).add(bore.mul(1.6))));
        below.addAssign(uSunColor.mul(shade).mul(mix(vec3(0.010, 0.016, 0.004), vec3(0.006, 0.050, 0.040), open)).mul(behind).mul(open.mul(0.8).add(0.2)));

        // (a skin of water over pebbles is not a mirror: every one of them breaks it)
        // (nor does it show the blue of the sky to who looks down on it from a hill: along the shore one sees the ground, a little darker with every step)
        fres.mulAssign(mix(1.0, mix(smoothstep(0.0, 0.16, film).mul(0.4).add(0.6), smoothstep(0.0, 0.22, film).mul(0.75).add(0.25), over), open.oneMinus()));
        const col = mix(below, sky.mul(grit), fres).add(glint).toVar();
        // From high above one sees into still water, and where a breath of wind lies on it one sees the sky instead: thousands of ripples, each with
        // a bit of it. That is what tells a lake from a dark hole in the wood.
        If(open.lessThan(0.997).and(V.y.greaterThan(0.45)), () => { col.addAssign(daylight.mul(vec3(0.62, 0.86, 1.12)).mul(paw.mul(0.019).add(0.003)).mul(smoothstep(0.45, 0.85, V.y)).mul(open.oneMinus()).div(PI)); });

        // ---- foam
        If(open.greaterThan(0.003), () => {
            const wide = foamAt(83, vec2(0.21, 0.4)).toConst();
            const along = vec2(dot(xz, wind), dot(xz, vec2(-WIND[1], WIND[0])));
            const streak = texture(foam.tex, along.div(vec2(190, 64)).sub(vec2(t.mul(0.0016), 0))).a.mul(smoothstep(4.0, 1.0, span)).toConst();
            const lace = mix(web.r.mul(0.72).add(web.g.mul(0.12)).add(wide.r.mul(0.16)), wide.r.mul(0.6).add(web.r.mul(0.4)), smoothstep(0.25, 1.4, foot)).toConst();
            // (From the clouds the web is finer than the eye can tell, and what is left of a breaker is a white line that thins out to both
            // sides: torn there as it is close by, it would be crumbs of chalk.)
            const whole = smoothstep(0.35, 1.3, foot).mul(down).toConst(), frayed = whole.mul(0.29).add(0.075).toConst();
            const fill = (much) => smoothstep(much.oneMinus().sub(frayed), much.oneMinus().add(frayed), mix(lace, 0.5, whole.mul(0.55)));
            // breakers: solid white where the crest has just gone over, a web torn wider and wider behind it
            // (how far behind the crest a place lies is told by the depth: over a flat, where that hardly changes, the white of one
            // breaker would cover half a beach. There it is kept to the few metres it has elsewhere.)
            const level = clamp(steep.mul(22), 0.16, 1).toConst(), back = s.f.div(level).toConst();
            // (A wave goes white from its lip down: while it is going over, its face is still clear green water under a torn white edge.
            // Only what runs in after that is white to the foot.)
            const lip = quality.post >= 1 ? frontOf(spentAt(s.off)).mul(spentAt(s.off).oneMinus()).mul(web.b.sub(0.5).mul(0.9).add(0.78)).toConst() : float(0);
            // (From high up one sees how unequal they are along their length: a hair where the wave has only just gone over, broad where it
            // comes down hard, and there it leaves a pale wash behind that fades before the next.)
            const fresh = exp(max(back.sub(lip.div(level)), 0).mul(mix(6.2, mix(13.0, 3.0, s.strong), whole).negate())).mul(smoothstep(lip, lip.add(0.03), s.f)).mul(quality.post >= 1 ? 1.12 : 1.3), old = exp(back.mul(mix(2.1, mix(3.4, 1.5, s.strong), whole).negate())).mul(quality.post >= 1 ? smoothstep(lip.mul(0.8), lip.add(0.01), s.f) : 1).mul(0.55);
            const breakers = surf.mul(mix(s.strong.mul(0.72).add(0.28), s.strong.mul(1.05).add(0.25), whole)).mul(max(fresh, old));
            // The thin edge that runs up the sand, and the wash round anything that stands in the sea. From far off that edge
            // is narrower than the map of the ground can draw it: there the ground is asked a few metres to one side or the
            // other, as the foam happens to lie, and the band is made as wide as the eye can still tell.
            const wash = float(0).toVar(), hem = float(0).toVar();
            If(min(film, depth).lessThan(9), () => {
                const far = smoothstep(60.0, 220.0, dist).toConst(), brim = float(film).toVar(), more = float(1).toVar(), alive = float(1).toVar();
                If(far.greaterThan(0), () => {
                    const rag = vec2(web.b.add(web.r).sub(1.0), wide.r.add(wide.b).sub(1.0)).mul(far).mul(across.mul(5).add(11));
                    // (and no shore is white all along: here it breaks, there it only laps, and which is which moves with the sets)
                    alive.assign(smoothstep(0.3, 0.66, texture(foam.tex, xz.div(290).add(vec2(t.mul(0.004), 0.13))).level(0).b).mul(0.65).add(0.35));
                    brim.assign(mix(film, max(P.y.sub(terrain.gridHeight(xz.add(rag))), 0).add(film.mul(0.25)), far));
                    more.addAssign(min(far.mul(across.mul(1.5).add(0.8).add(min(steep, 2.0).mul(1.6))).mul(alive), 2.7));
                });
                // (Where rock goes straight down into the sea the swell has no beach to die on: it climbs the wall and falls back white, all along its foot.)
                const wall = smoothstep(0.35, 1.1, steep).mul(smoothstep(20.0, 60.0, dist)).toConst();
                more.addAssign(wall.mul(alive).mul(sin(t.mul(0.7).add(s.lag.mul(9))).mul(0.5).add(1.6)));
                wash.assign(smoothstep(more.mul(0.7), 0.03, brim).mul(0.34).add(smoothstep(more.mul(2.4), 0.2, brim).mul(0.17).mul(far.mul(0.7).add(1))).mul(mix(1.0, alive, far)).mul(open).mul(smoothstep(18.0, 3.0, s.off).mul(0.2).add(1)).mul(sin(t.mul(0.92).add(s.lag.mul(6.3))).mul(0.16).add(0.84)).mul(level.mul(0.5).add(0.5)).mul(wall.mul(0.5).add(1)));
            });
            // Every swell that meets a sea stack is thrown back white, and the foam drifts off in rags: a skirt round the rock some ten
            // metres wide, torn, with green water showing through, wider down the wind. It is thick and white at the foot of the rock and thins
            // outward till it is only a milky place in the water, and nowhere has it an edge like cut paper.
            const skirt = float(0).toVar(), milky = float(0).toVar(), heaped = float(1).toVar();
            If(length(xz.sub(vec2(-750, -395))).lessThan(210), () => {
                const near = float(1e3).toVar();
                for (const [sx, sz, r] of STACKS) { const v = xz.sub(vec2(sx, sz)).toConst(), l = length(v).toConst(); near.assign(min(near, l.sub(r).sub(max(dot(v, wind).div(max(l, 1)), 0).mul(5)))); }
                const rag = wide.b.sub(0.42).mul(34).add(web.b.sub(0.5).mul(9)).toConst(), pulse = sin(t.mul(0.75).add(wide.b.mul(9))).mul(2.5);
                const out_ = near.add(rag).sub(pulse).toConst();
                const much = smoothstep(14.0, -5.0, out_).mul(0.62).mul(whole.mul(-0.3).add(1)).toConst(), body = mix(lace.mul(0.6).add(web.a.mul(0.18)).add(wide.g.mul(0.22)), 0.5, whole.mul(0.55));
                skirt.assign(smoothstep(much.oneMinus().sub(0.2), much.oneMinus().add(0.24), body).mul(smoothstep(12.0, -3.0, out_).mul(0.55).add(0.42)).mul(web.b.mul(0.3).add(0.84)));
                // It is a thick thing there, thrown up in heaps with hollows between them: each heap is lit on the side of the sun, and the hollow behind it lies in
                // its shade, where the light comes through water and air and is a cold green grey.
                const pile = (at) => { const big = texture(foam.tex, at.div(23)).b.mul(0.5), mid = texture(foam.tex, at.div(8.3).add(0.37)).r.mul(fine ? 0.32 : 0.5); return fine ? big.add(mid).add(texture(foam.tex, at.div(3.7).add(0.11)).g.mul(0.18)) : big.add(mid); }, sunward = normalize(uSunDir.xz);
                const high = pile(xz).toConst(), lee = (fine ? high.sub(pile(xz.add(sunward.mul(0.9)))).mul(3.2).add(high.sub(pile(xz.add(sunward.mul(2.6)))).mul(1.7)) : high.sub(pile(xz.add(sunward.mul(1.5)))).mul(4)).toConst();
                heaped.assign(clamp(lee.add(high.sub(0.42).mul(0.9)).add(0.86), 0.34, 1.3));
                milky.assign(smoothstep(19.0, -2.0, out_).mul(wide.b.mul(0.6).add(0.55)).mul(0.5));
            });
            // the front of the sheet that runs up the sand pushes a thin line of froth before it, and leaves it there as it slides back
            // (seen from close by only: farther off it would draw an outline round every reef that comes near the surface)
            hem.assign(smoothstep(0.075, 0.03, film.add(web.b.sub(0.5).mul(0.04))).mul(smoothstep(0.004, 0.02, film)).mul(smoothstep(30.0, 8.0, s.off)).mul(smoothstep(100.0, 50.0, dist)).mul(open).mul(0.85));
            // whitecaps: where a crest bunches up past what water will bear, in the windier patches, and the streaks they leave
            const cap = smoothstep(0.3, 0.62, bunch.add(blow.mul(0.12))).mul(0.95).add(smoothstep(0.62, 0.86, streak).mul(0.2).mul(blow)).mul(open).mul(smoothstep(2.0, 7.0, depth));
            // From higher up a whitecap is a fleck a few metres long, lying across the wind, gone in seconds. Each patch of sea has room for
            // one. Its edge is as wide as a pixel is there, so that far off they do not sparkle but thin out into a paler sea.
            // (Seen from straight above they would lie strewn on the sea like beads: there the crests themselves have to do.)
            // They are rare, and come in flocks where a gust is down on the water; most are small, and only here and there is one long.
            const flecks = float(0).toVar();
            If(dist.greaterThan(90).and(across.lessThan(0.5)).and(V.y.lessThan(0.62)), () => {
                const u = vec2(dot(xz, wind), dot(xz, vec2(-WIND[1], WIND[0]))).toConst(), size = vec2(15, 23), c = floor(u.div(size)).toConst(), q = u.sub(c.add(0.5).mul(size)).toConst();
                const h = fract(sin(vec3(dot(c, vec2(12.99, 78.23)), dot(c, vec2(39.35, 11.14)), dot(c, vec2(73.16, 52.24)))).mul(43758.5)).toConst();
                const age = fract(t.mul(0.16).add(h.x)).toConst(), alive = smoothstep(0.0, 0.08, age).mul(smoothstep(1.0, 0.25, age)), half = vec2(mix(0.35, 1.2, h.z.mul(h.z)), mix(0.8, 5.5, h.y.mul(h.y).mul(h.y))).mul(age.mul(0.8).add(0.6)).toConst();
                const at = q.sub(h.yz.sub(0.5).mul(vec2(8, 12))).toConst(), bent = vec2(at.x.add(at.y.mul(at.y).mul(0.09)), at.y);
                const wx = dFdx(u).toConst(), wy = dFdy(u).toConst(), soft = abs(wx).add(abs(wy)).mul(0.6).div(half).toConst(), r = length(bent.div(half.mul(soft.add(1))));
                const ragged = web.r.sub(0.5).mul(0.9).mul(saturate(float(1).sub(max(soft.x, soft.y))));
                flecks.assign(smoothstep(1.0, 0.35, r.add(ragged)).mul(alive).mul(select(h.x.add(h.z).mul(0.5).lessThan(smoothstep(0.5, 0.7, gustB.mul(0.6).add(gustA.mul(0.4))).mul(0.3)), 1, 0)).div(soft.x.add(1).mul(soft.y.add(1))).mul(smoothstep(90.0, 220.0, dist)).mul(smoothstep(0.5, 0.2, across)).mul(smoothstep(0.62, 0.36, V.y)).mul(smoothstep(9.0, 14.0, depth)).mul(open));
            });
            const white = max(saturate(fill(saturate(max(max(breakers, wash), cap)))), max(max(hem.mul(web.g.mul(0.5).add(0.5)), flecks.mul(0.9)), skirt)).toConst();
            // Foam is a white thing with a shape: the side of a wave that is turned from the sun is grey, and so is the hollow
            // between two heaps of it.
            const lit = clamp(dot(normalize(vec3(slope.x.negate(), 1, slope.y.negate()).add(vec3(web.r.sub(0.5), 0, web.g.sub(0.5)).mul(surf.mul(0.7)))), uSunDir).div(uSunDir.y), 0.3, 1.25);
            const milk = irrSky.add(uSunColor.mul(uSunDir.y).mul(shade).mul(mix(1.0, lit, smoothstep(300.0, 120.0, dist)))).mul(vec3(0.70, 0.72, 0.72)).div(PI).mul(web.g.mul(0.42).add(web.r.mul(0.3)).add(0.52))
                // (what has just gone over is no sheet but heaps and hollows, and the hollows are grey)
                .mul(mix(1.0, smoothstep(0.2, 0.75, web.r.mul(0.6).add(web.g.mul(0.4))).mul(0.62).add(0.46), surf.mul(smoothstep(1.2, 0.3, foot))))
                // (the foot of a breaker lies in its own shade)
                .mul(mix(1.0, smoothstep(0.0, 0.13, s.f).mul(0.58).add(0.46), saturate(lift.mul(3)).mul(surf))).toVar();
            // Seen from the beach a breaker is a wall, and the picture of foam on the water is squeezed into lines on it. What gives it
            // body is laid on it upright: heaps tumbling over one another, bright on top, blue grey in the hollows and down at the foot.
            if (fine) If(lift.greaterThan(0.04).and(surf.greaterThan(0.01)), () => {
                const up = vec2(dot(xz, vec2(toward.y.negate(), toward.x)).div(7.5), lift.div(3.4).sub(t.mul(0.05)).add(s.lag)).toConst(), heaps = texture(foam.tex, up).r.mul(0.6).add(texture(foam.tex, up.mul(2.7).add(0.4)).r.mul(0.4));
                const deepIn = smoothstep(0.62, 0.3, heaps).max(smoothstep(0.42, 0.05, lift).mul(0.7)).mul(smoothstep(0.04, 0.3, lift)).mul(saturate(surf.mul(2))).toConst();
                milk.assign(milk.mul(mix(vec3(1.04), vec3(0.46, 0.54, 0.6), deepIn)));
            });
            milk.assign(milk.mul(mix(vec3(1), mix(vec3(0.72, 0.95, 0.98), vec3(1), smoothstep(0.3, 0.9, heaped)).mul(heaped), smoothstep(0.05, 0.4, skirt))));
            // (foam a moment old lies under a skin of water: a pale cloud round the white)
            col.assign(mix(col, milk.mul(vec3(0.42, 0.62, 0.62)), max(saturate(breakers).mul(0.2), milky)));
            col.assign(mix(col, milk, white.mul(0.94)));
        });

        // Low over the sea the air is full of its spray, and from the beach the last mile of water is squeezed into a hair's
        // breadth: there it goes over into the sky it ends against, not along a ruled line.
        If(V.y.lessThan(0.06), () => {
            const brink = exp(max(V.y, 0).mul(-1 / 0.011)).mul(smoothstep(120.0, 1100.0, dist)).mul(open).mul(0.52);
            col.assign(mix(col, skyLookup(normalize(vec3(V.x.negate(), 0.012, V.z.negate()))), brink));
        });

        // no hard line where water meets land
        const wetted = smoothstep(0.0, 0.07, film.add(depth.mul(0.12))).toVar();
        // What a wave leaves on the sand as it slides back: lace, that stays where it is and thins out until the next one comes.
        if (Q.grid) If(open.greaterThan(0.5).and(bed.greaterThan(-0.02)).and(dist.lessThan(170)), () => {
            const bare_ = smoothstep(0.0, 0.05, bed.sub(lapAt(s))).toConst(), since = fract(s.g.sub(0.2)).toConst();
            const left = since.oneMinus().mul(since.oneMinus()).mul(0.42).add(0.1).mul(smoothstep(0.02, 0.12, since)).mul(smoothstep(SURF.run * 1.12, SURF.run * 0.8, bed.add(web.b.sub(0.5).mul(0.14)))).toConst();
            const lace = web.r.mul(0.8).add(web.g.mul(0.2));
            wetted.mulAssign(bare_.oneMinus()); under.assign(mix(under, asSeen, bare_));
            col.assign(mix(col, daylight.mul(0.66).div(PI), bare_)); wetted.assign(max(wetted, bare_.mul(smoothstep(left.oneMinus().sub(0.1), left.oneMinus().add(0.12), lace)).mul(0.8).mul(smoothstep(170.0, 110.0, dist))));
        });
        // (Its alpha covers nothing, it is a mark: see temporal.js. Water never lies still, and gathered over as many frames as a rock the
        // short waves would run into one another and leave soft streaks. Farther off than a kilometre nothing is seen to move; there clouds may lie before it, that need every frame.)
        return vec4(mix(under, col, wetted), quality.taa ? select(open.greaterThan(0.5).and(dist.lessThan(1000)), 0.9, 1.0) : 1.0);
    })();

    // (it is drawn last and covers what is under it completely, so it can leave its depth behind: the lens
    // and the haze then see the surface, not the seabed)
    mat.colorNode = color;
    mat.fog = true;

    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 10;
    mesh.name = 'water';
    const size = new THREE.Vector2();
    const wade = () => {
        let n = 0; const at = uWade.array;
        for (const a of who) {
            if (n === WADE.animals || !a.feet || !a.mesh.visible) continue;
            const o = n * (WADE.points + 1); let wet = false;
            for (let i = 0; i < WADE.points; i++) at[o + 1 + i].set(a.x, a.z, 0, 0.1);
            a.feet.f.forEach((f, i) => { const deep = THREE.MathUtils.smoothstep(-f.y, 0.0, 0.14); if (deep > 0) { wet = true; at[o + 1 + i].set(f.x, f.z, (0.3 + 0.2 * deep) * Math.min(0.75 + 0.3 * a.scale, 1.7), 0.17 * a.scale); } });
            if (!wet) continue;
            // (the muzzle, a little ahead of the joint its head turns on; it stirs the water as it comes down to it)
            if (a.feet.f.length < WADE.points && a.bone.head) { nose.set(0.62, -0.12, 0).applyMatrix4(a.bone.head.matrixWorld); at[o + WADE.points].set(nose.x, nose.z, 0.32 * THREE.MathUtils.smoothstep(-nose.y, -0.5, -0.12), 0.1); }
            at[o].set(a.x, a.z, 9, (a.seed || 0) * 40); n++;
        }
        uWading.value = n;
    };
    const update = (camera, renderer) => {
        mesh.position.set(camera.position.x, 0, camera.position.z); uMid.value.set(camera.position.x, camera.position.z);
        if (!renderer) return;
        renderer.getDrawingBufferSize(size); uPixel.value = (2 * Math.tan((camera.fov * PI) / 360)) / Math.max(1, size.y);
        foam.bake(renderer); waves.update(renderer); wade();
    };
    return { mesh, wading: who, update, material: mat, uRipple };
}
