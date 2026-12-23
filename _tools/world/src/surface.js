// What the ground looks like: which of the scanned materials (ground.js) lies where, how they meet, and what
// water, distance and the lava do to them. One description, worn by the terrain's rings and by the cliffs
// that are carved out of them, so the two can meet anywhere without a line.
//
// Readings are the cost of a ground shader, so each pixel makes few: the two materials that matter most
// there, one side of a rock face, one of the three ways a square can be laid. Which ones is decided by
// grain, and the frames gathered over time turn that into the blend of all of them.
import * as THREE from 'three/webgpu';
import {
    Fn, If, uniformArray, texture, vec2, vec3, vec4, mat4, float, int, floor, fract, mix, max, min, abs, clamp, normalize, dot, pow, sqrt, exp, sin, cos, atan, sign,
    positionWorld, cameraPosition, cameraViewMatrix, frontFacing, saturate, length, log2, exp2, step, dFdx, dFdy, select, renderGroup,
} from 'three/tsl';
import { smoothstep } from './tsl.js';
import { VOLCANO, SITES } from './island.js';
import { LAYER, patch, turn, readLayer, grainAt, matte } from './ground.js';
import { createTracks } from './tracks.js';
import { sward } from './sward.js';
import { standing } from './tufts.js';
import { SEDIMENT, LAVA, BEND } from './beds.js';
import { shared, bedArray, bedOf } from './bedsN.js';
import { blockN, blockSmallN, layerN, blockSizeN, slabSizeN, swellN, thrownN, jogN, unjogN, leanN, wanderN, hash2N, SLAB, HUGE, BROAD, MASS, LEAN, SWAY } from './joints.js';
import { tongueN, lavaBedN, columnN, dykeN } from './volcanoN.js';

// how many metres one square of each material covers
const TILE = [2.1, 3.1, 2.7, 2.9, 3.0, 2.8, 1.25];
// and how many metres lie between its lowest and its highest point
const DEEP = [0.035, 0.036, 0.04, 0.05, 0.05, 0.024, 0.035];
// average reflectance of the rock layers, as written in assets/ground.py
const MEAN = { rock: [0.195, 0.168, 0.140], strata: [0.290, 0.205, 0.132], basalt: [0.078, 0.071, 0.067] };

// `cliff`: null for the terrain, which finds its lie in the island's maps; for a carved cliff
// { normal, out, cavity, carved }: the stone's own normal, the way the whole face looks out (x, z), how open the spot
// is, and how much of a cliff it is. (At its hem it is none: it lies on the slope, and has to look as the slope does.)
export function scannedSurface({ mat, ground, noiseTex, infoA, infoB, infoUV, quality, footprints, uLava, sunDir = null, shadowTex = null, cliff = null }) {
    const FULL = quality.post >= 2, BIAS = quality.taa ? 0.62 : 1, tracks = cliff ? null : createTracks();
    // close by, the loose ground has depth: what lies lower is seen past what stands higher, and stones throw shade
    const RELIEF = quality.post >= 2 && !!sunDir, deep = shared(DEEP);
    const sed = bedArray(SEDIMENT), lav = bedArray(LAVA);

    const core = Fn(() => {
        const P = positionWorld.toConst('gP'), xz = P.xz, h = P.y;
        // (every reading below gives its own derivatives: they are taken once, here, before anything branches)
        const Dx = dFdx(P).mul(BIAS).toConst(), Dy = dFdy(P).mul(BIAS).toConst();
        const dist = length(P.sub(cameraPosition)).toConst();
        const A = texture(infoA, infoUV(xz)).level(0).toConst(), B = texture(infoB, infoUV(xz)).level(0).toConst();
        const nx = A.r.mul(2).sub(1), nz = A.g.mul(2).sub(1);
        const lie = normalize(vec3(nx, sqrt(max(float(0.02), float(1).sub(nx.mul(nx)).sub(nz.mul(nz)))), nz)).toConst();
        // (a carved face is drawn with cubes a metre across and its skin comes out rounded: stone breaks flat, so
        // each of its triangles keeps something of its own lie)
        const carved = cliff ? smoothstep(0.03, 0.35, cliff.carved).toConst() : float(0), out = cliff ? smoothstep(0.12, 0.5, cliff.carved).toConst() : float(0);
        // (`calm`: how level the place is, told further off by the skin's rounded lie. By that of its triangles the
        // edge of every ledge, where one is steep and the next is not, would be painted as a row of teeth)
        const calm = float(lie.y).toVar(), whole = cliff ? step(cliff.fold, 1e-3).toConst() : float(1);
        const n0 = (cliff ? Fn(() => {
            const s = normalize(cliff.normal).toConst(), f = Dx.cross(Dy).toConst();
            const flat = f.mul(sign(dot(f, s))).div(max(length(f), 1e-9)).toConst();
            // (what stands upright does not lie as the map says, however little of a cliff it is: lit as if it did it would shine)
            // (but where two chunks lap over each other the end of the upper one is to pass for the ground it ends on)
            const own = max(carved, smoothstep(0.7, 0.5, flat.y.abs()).mul(whole)).toConst();
            const n = normalize(mix(lie, normalize(s.add(flat.mul(mix(mix(0.42, 0.8, smoothstep(9.0, 32.0, dist)), 0.12, smoothstep(0.7, 0.9, s.y).mul(smoothstep(0.5, 0.8, flat.y.abs()))).mul(whole).add(smoothstep(0.5, 0.15, dot(s, flat)).mul(whole).mul(4.0))))), own)).toConst();   // (but what lies on a ledge lies softly; and a triangle that has been given a lie quite unlike its own keeps its own)
            calm.assign(mix(n.y, normalize(mix(lie, normalize(s.add(flat.mul(0.2))), carved)).y, smoothstep(45.0, 90.0, dist).mul(smoothstep(0.1, 0.4, flat.y.abs()))));
            return n;
        })() : lie).toConst();
        const strata = B.g, trail = B.b, wet = B.a, core = B.r;

        // four unrelated noises at three sizes
        // (Seen from low down everything that is only painted on the ground is foreshortened: a patch as wide as it is long is a
        // streak there, like wet paint drawn out sideways. So beyond the first few metres a noise is read only as finely as the long
        // side of a pixel's footprint allows, and what would be no taller than a few pixels is not there at all.)
        const long = max(length(Dx), length(Dy)).toConst(), across = min(length(Dx), length(Dy)).toConst(), span = max(dist.mul(0.15), long.mul(420.0).mul(smoothstep(10.0, 34.0, dist))).toConst();
        const noise = (at, size) => texture(noiseTex, at.div(size)).level(clamp(log2(span.div(size)), 0.0, 7.0));
        const nb = noise(xz, 190.0).toConst(), nm = noise(xz, 31.0).toConst();
        // (seen from the air the smallest would show how often it repeats: there it is read larger, and turned)
        const aloft = step(80.0, dist.sub(grainAt(9).mul(160.0))).toConst(), size = mix(7.7, 23.0, aloft);
        const ns = texture(noiseTex, mix(xz, vec2(xz.x.mul(0.8).sub(xz.y.mul(0.6)), xz.x.mul(0.6).add(xz.y.mul(0.8))), aloft).div(size)).level(clamp(log2(span.div(size)), 0.0, 7.0)).toConst();

        const nf = noise(xz, 1.9).toConst();

        const slope = float(1).sub(n0.y).toConst();
        const coast = smoothstep(540.0, 700.0, length(xz.mul(vec2(0.93, 1.04)))).toConst();
        const vOff = xz.sub(vec2(VOLCANO.x, VOLCANO.z)).toConst(), vDist = length(vOff).toConst();

        // Where rubble meets turf neither ends in a line: grass has crept in among the stones, and stones have rolled out over
        // the grass. The map knows the border to a few metres only, so there it is read at a place that wanders.
        const life = vec2(A.b, core).toVar();
        If(vDist.greaterThan(105.0).and(vDist.lessThan(410.0)), () => {
            const at = infoUV(xz.add(ns.rg.sub(0.5).mul(24.0)).add(nf.rg.sub(0.5).mul(9.0)).add(nm.rg.sub(0.5).mul(16.0))).toConst(), k = smoothstep(105.0, 135.0, vDist).toConst();
            life.assign(mix(life, vec2(texture(infoA, at).level(0).b, texture(infoB, at).level(0).r), k));
        });
        const veg = life.x.toVar(), volcanic = life.y.toVar();

        // The mountain's sides are streaked from the top down: what it threw out fell in one colour one time and another
        // the next, and everything that has moved since has moved downhill. (red: rusted cinder, buff: fine ash)
        const veins = vec2(0).toVar(), tongue = vec3(0).toVar(), rim = float(0).toVar();
        If(volcanic.greaterThan(0.2).and(vDist.greaterThan(60.0)).and(vDist.lessThan(400.0)), () => {
            const way = atan(vOff.y, vOff.x).div(6.2831853).toConst(), lod = clamp(log2(dist.mul(0.0032)), 0.0, 6.0);
            const wide = texture(noiseTex, vec2(way.mul(7.0), vDist.div(330.0))).level(lod).toConst(), fine = texture(noiseTex, vec2(way.mul(19.0), vDist.div(170.0).add(0.3))).level(lod).toConst();
            veins.assign(vec2(smoothstep(0.47, 0.62, wide.r.mul(0.55).add(fine.g.mul(0.3)).add(ns.r.mul(0.15))).mul(smoothstep(260.0, 90.0, vDist).mul(0.75).add(0.25)), smoothstep(0.5, 0.64, wide.b.mul(0.5).add(fine.r.mul(0.35)).add(ns.g.mul(0.15)))));
            tongue.assign(tongueN(vOff, vDist)); tongue.x.mulAssign(smoothstep(0.42, 0.7, volcanic));
            // (Down where lava or scree stopped, soil has gathered in it first and the wood has come back: its end is not an edge but islands of
            // green that close up. Cut off clean it would be a grey tongue put out into the trees.)
            const lost = smoothstep(-0.05, 0.05, mix(smoothstep(225.0, 330.0, vDist), smoothstep(0.58, 0.98, tongue.z), step(0.01, tongue.x)).mul(0.95).sub(ns.r.mul(0.4).add(nm.b.mul(0.35)).add(nf.g.mul(0.25))).add(0.06)).toConst();
            volcanic.mulAssign(float(1).sub(lost.mul(0.9))); veg.assign(mix(veg, max(veg, 0.5), lost)); tongue.x.mulAssign(float(1).sub(lost)); rim.assign(lost.mul(float(1).sub(lost)).mul(4.0));
        });

        // ---- the loose ground: how much of each material -------------------------------------------------
        // (each lies over the ones before it, and takes its share of what they had)
        const forest = smoothstep(0.34, 0.66, veg.add(nm.g.sub(0.5).mul(0.3)).add(ns.r.sub(0.5).mul(0.2)));
        const cover = smoothstep(0.06, 0.3, veg.add(nm.g.sub(0.5).mul(0.3)).add(ns.r.sub(0.5).mul(0.26))).mul(float(1).sub(volcanic.mul(0.8))).mul(float(1).sub(strata.mul(0.85)));
        // (earth shows only where the sand runs out, up the beach: a patch of it down on the open sand would be a stain)
        const beach = float(1).sub(smoothstep(2.7, 5.6, h.add(nb.r.sub(0.5).mul(2.2).add(ns.r.sub(0.5).mul(mix(1.3, 0.5, smoothstep(10.0, 30.0, dist)))).add(nf.g.sub(0.5).mul(mix(1.1, 0.4, smoothstep(10.0, 30.0, dist)))).mul(smoothstep(2.6, 4.6, h))))).mul(float(1).sub(strata.mul(0.6))).mul(coast).toConst();
        // (mud as far as the water comes and goes: a wide strip where the bank is a flat, and in the next bay hardly any,
        // where the grass comes down to it. The shore somebody stands at is the same all along)
        const strip = mix(mix(-0.1, 0.7, smoothstep(170.0, 95.0, length(xz.sub(vec2(384, 256))))), 1.35, smoothstep(0.44, 0.62, nb.g.mul(0.5).add(nm.r.mul(0.5)))).toConst();
        const bank = wet.mul(smoothstep(strip, min(strip.sub(0.45), 0.25), h.add(nm.r.sub(0.5).mul(1.1)).add(ns.g.sub(0.5).mul(0.5)))).mul(float(1).sub(coast)).toConst();
        const dry = max(strata, smoothstep(0.25, 0.6, volcanic)).toConst();
        const stony = max(dry, max(smoothstep(0.58, 0.86, nm.b.mul(0.8).add(ns.a.mul(0.2)).add(ns.r.sub(0.5).mul(0.24))).mul(0.62), smoothstep(0.07, 0.2, slope).mul(smoothstep(0.35, 0.6, ns.r)))).toConst();
        const w = [];
        for (let i = 0; i < 7; i++) w.push(float(0).toVar());
        w[LAYER.soil].assign(1.0);
        const over = (k, layer) => { const q = saturate(k).toConst(); for (const v of w) v.mulAssign(float(1).sub(q)); w[layer].addAssign(q); };
        over(cover, LAYER.grass);
        over(stony, LAYER.gravel);
        over(forest.mul(float(1).sub(trail)).mul(0.96), LAYER.litter);
        // (a trail is trodden down to bare earth, fine as flour, with what stones there were pushed to its sides)
        over(smoothstep(0.25, 0.75, trail.add(ns.g.sub(0.5).mul(0.4))).mul(float(1).sub(strata)).mul(0.92), LAYER.mud);
        over(bank.mul(0.95), LAYER.mud);
        over(bank.mul(smoothstep(0.5, 0.66, nm.a.mul(0.5).add(ns.r.mul(0.5)))).mul(smoothstep(1.0, 0.3, h)).mul(mix(0.8, 0.15, smoothstep(60.0, 150.0, dist))), LAYER.pebbles);
        over(beach, LAYER.sand);
        // (what the swell sorts out of a beach lies in long patches near the water)
        over(beach.mul(smoothstep(0.58, 0.72, nm.r.mul(0.6).add(ns.a.mul(0.4)))).mul(smoothstep(1.7, 0.7, h)).mul(0.6), LAYER.pebbles);
        // sand lies on the floor of the gorge, all of it, for it is the bed of a river that seldom runs; and it drifts over the mesas
        // (where the water last ran it left bars of gravel, with an edge: the sand lies between them)
        const gorge = strata.mul(smoothstep(6.6, 4.4, h.add(ns.g.sub(0.5).mul(1.6)).add(nf.g.sub(0.5).mul(2.2)).add(slope.mul(12.0)))).mul(smoothstep(0.6, 0.47, nm.b.mul(0.48).add(ns.b.mul(0.32)).add(nf.r.mul(0.2))).mul(0.85).add(0.15)).toConst();
        over(strata.mul(smoothstep(0.55, 0.85, nm.g.mul(0.5).add(nb.a.mul(0.25)).add(smoothstep(8.0, 4.0, h).mul(0.41)).add(ns.g.sub(0.5).mul(0.12)))).mul(0.8).max(gorge), LAYER.sand);
        // (down the middle of it the flood has carried the sand away, and what was too heavy for it lies there)
        const swept = gorge.mul(smoothstep(3.0, 2.3, h.add(ns.g.sub(0.5).mul(0.5)))).toConst(); over(swept.mul(0.85), LAYER.gravel);
        // a tread on a cliff that is neither bare sediment nor lava grows green
        if (cliff) over(smoothstep(0.35, 0.18, slope).mul(float(1).sub(strata)).mul(float(1).sub(volcanic)).mul(smoothstep(7.0, 14.0, h)).mul(smoothstep(0.3, 0.5, ns.r)).mul(carved), LAYER.grass);

        // the two that count most here
        const l1 = int(0).toVar(), l2 = int(0).toVar(), w1 = float(-1).toVar(), w2 = float(-1).toVar(), t1 = float(1).toVar(), t2 = float(1).toVar();
        w.forEach((v, i) => {
            If(v.greaterThan(w1), () => { w2.assign(w1); l2.assign(l1); t2.assign(t1); w1.assign(v); l1.assign(i); t1.assign(TILE[i]); })
                .ElseIf(v.greaterThan(w2), () => { w2.assign(v); l2.assign(i); t2.assign(TILE[i]); });
        });

        // Further off bare rubble is read at four times the size, and further still at sixteen: its stones are smaller than
        // a pixel by then, and what is wanted is that it goes on having patches. (Scree is scree at any size, but a leaf
        // or a straw the size of a cow is not: where anything grows, what stands on the ground carries on from here.)
        const zoom = floor(clamp(log2(dist.div(42.0)).mul(0.5), 0.0, 2.0).mul(dry).add(grainAt(1))).toConst(), grow = pow(4.0, zoom).toConst();
        // (On a bank the same stones are read from over against it, or they would be drawn out down it: from above, from
        // half way up or from the side, and from whichever of eight ways comes nearest to the way it faces. It is the triangle that is
        // asked, not the map: where the skin of a cliff begins, the ground drops away behind it more steeply than the map knows.)
        const face = Dx.cross(Dy).toConst(), triangle = face, up = face.mul(sign(face.y.add(1e-12))).div(max(length(face), 1e-9)).toConst();
        const tip = floor(atan(length(up.xz), up.y).div(Math.PI / 4).add(grainAt(7).sub(0.5).mul(0.22)).add(0.5)).mul(Math.PI / 4).toConst();
        const facing = floor(atan(up.z, up.x.add(1e-9)).div(Math.PI / 4).add(grainAt(8).sub(0.5).mul(0.22)).add(0.5)).mul(Math.PI / 4).toConst();
        const aside = step(0.1, tip).toConst(), ox = mix(vec2(0, -1), vec2(cos(facing), sin(facing)), aside).toConst(), cu = cos(tip).toConst(), su = sin(tip).toConst();
        const onto = (v) => vec2(ox.x.mul(v.z).sub(ox.y.mul(v.x)), v.y.mul(su).sub(dot(v.xz, ox).mul(cu))), off = (v) => dot(v.xz, ox).mul(su).add(v.y.mul(cu));
        const O = onto(P).toConst(), Ox = onto(Dx).toConst(), Oy = onto(Dy).toConst();
        const close = smoothstep(17.0, 9.0, dist).mul(float(1).sub(min(zoom, 1.0))).toConst();
        const lay = (layer, tile, k) => {
            const size = tile.mul(grow).toConst(), p = patch(O.div(size).add(zoom.mul(0.37)), grainAt(k), 1.0).toVar(), dx = Ox.div(size).toConst(), dy = Oy.div(size).toConst();
            if (RELIEF) If(close.greaterThan(0.01), () => {
                const v = cameraPosition.sub(P).toConst(), low = float(0.62).sub(readLayer(ground.color, layer, p, dx, dy).a);
                p.xy.subAssign(turn(onto(v).div(max(off(v), dist.mul(0.3))).mul(low).mul(deep.element(layer)).mul(close).div(size), p));
            });
            const c = readLayer(ground.color, layer, p, dx, dy).toConst(), d = readLayer(ground.data, layer, p, dx, dy).toConst();
            const t = d.xy.mul(2).sub(1).toConst(), k2 = float(1).div(sqrt(max(float(0.1), float(1).sub(dot(t, t))))).toConst();
            // (the picture's up is north, and it has been turned: turned back, its slope is a slope of the island)
            const e = vec2(t.x, t.y.negate()).toConst();
            const leaning = vec2(e.x.mul(p.z).add(e.y.mul(p.w)), e.y.mul(p.z).sub(e.x.mul(p.w))).mul(k2).toConst();
            return { p, size, c, r: d.z, ao: d.w, s: vec2(ox.y.negate(), ox.x).mul(leaning.x).sub(ox.mul(leaning.y).mul(cu.add(su))) };
        };
        const a1 = lay(l1, t1, 2), sP = a1.p.toVar(), sL = l1.toVar(), sSize = a1.size.toVar();
        const col = a1.c.rgb.toVar(), hgt = a1.c.a.toVar(), rough = a1.r.toVar(), ao = a1.ao.toVar(), s = a1.s.toVar(), second = float(0).toVar();
        If(w2.greaterThan(0.03), () => {
            // where two meet, whichever stands higher shows: stones stick out of soil, sand fills the gaps between them
            const a2 = lay(l2, t2, 3);
            
            // (and gravel in a meadow is not a sheet of it with an edge: stone by stone it thins out, the last ones half sunk in the soil)
            const strewn = step(abs(float(l1.sub(LAYER.gravel)).mul(float(l2.sub(LAYER.gravel)))), 0.5).mul(float(1).sub(dry)).toConst(), rise = mix(0.9, 1.9, strewn), share = mix(2.0, 0.8, strewn);
            const e1 = a1.c.a.mul(rise).add(w1.mul(share)), e2 = a2.c.a.mul(rise).add(w2.mul(share)), wide = smoothstep(40.0, 130.0, dist).mul(float(1).sub(dry)).toConst();
            // (sand is blown in among whatever it borders on: there the two run into each other. And from too far off to see
            // a stone stick out of the soil they are strewn over each other, or a hill is painted like an army's lorry)
            const soft = mix(0.16, 0.55, max(step(abs(float(l1.sub(LAYER.sand)).mul(float(l2.sub(LAYER.sand)))), 0.5), wide)).toConst();
            second.assign(smoothstep(soft.negate(), soft, e2.sub(e1).add(nf.r.mul(0.5).add(nf.g.mul(0.5)).sub(0.5).mul(wide).mul(4.0))));
            col.assign(mix(col, a2.c.rgb, second)); hgt.assign(mix(hgt, a2.c.a, second)); rough.assign(mix(rough, a2.r, second)); ao.assign(mix(ao, a2.ao, second)); s.assign(mix(s, a2.s, second));
            If(second.greaterThan(0.5), () => { sP.assign(a2.p); sL.assign(l2); sSize.assign(a2.size); });
        });
        // The hollows trodden in sand are no deeper in one place than in another, in the picture: here they are, and they are
        // let go within a dozen metres. Further off so many alike would only show how often the picture repeats.
        const sandy = select(l1.equal(LAYER.sand), float(1).sub(second), float(0)).add(select(l2.equal(LAYER.sand), second, float(0))).toConst();
        const flat = float(1).sub(sandy.mul(float(1).sub(mix(0.26, 1.0, smoothstep(32.0, 4.0, dist)).mul(mix(0.45, 1.05, smoothstep(0.36, 0.62, nm.a.mul(0.6).add(ns.b.mul(0.4)))))))).toConst();
        s.mulAssign(flat); hgt.assign(mix(0.5, hgt, flat)); ao.assign(mix(1.0, ao, flat));
        // the shade a stone or a leaf throws on what lies beside it: three steps toward the sun over the same square
        const shade0 = float(1).toVar(), stands = vec4(0, 1, 0, 0).toVar();
        if (RELIEF) If(close.greaterThan(0.01), () => {
            const S = vec3(sunDir.x, sunDir.y, sunDir.z), D = deep.element(sL).toConst(), top = float(-1).toVar();
            const way = turn(onto(S).mul(D.mul(0.8)).div(max(off(S), 0.3)).div(sSize), sP).toConst();
            const here = texture(ground.color, sP.xy).depth(sL).level(0).a.toConst();
            for (const k of [0.16, 0.45, 1.0]) top.assign(max(top, texture(ground.color, sP.xy.add(way.mul(k))).depth(sL).level(0).a.sub(here).sub(0.8 * k)));
            shade0.assign(float(1).sub(smoothstep(0.0, 0.13, top).mul(close).mul(0.85)));
        });

        // what has walked along the trail
        const print = float(0).toVar();
        // (not round the stone keys: the herd does not pass there)
        if (tracks) If(trail.greaterThan(0.03).and(dist.lessThan(150.0)).and(length(xz.sub(vec2(SITES.typing.x, SITES.typing.z))).greaterThan(60.0)), () => {
            const t = tracks(xz, Dx.xz, Dy.xz).toConst(), k = smoothstep(0.1, 0.6, trail).mul(smoothstep(150.0, 90.0, dist)).toConst();
            s.assign(s.mul(k.mul(-0.35).add(1.0)).add(t.xy.mul(k).mul(1.15))); print.assign(t.z.mul(k));
            col.mulAssign(float(1).sub(print.mul(0.42))); rough.assign(mix(rough, 0.62, print.mul(0.6))); ao.mulAssign(float(1).sub(print.mul(0.35)));
        });

        // the same gravel is ochre in the gorge and black on the volcano (and on a green hill as brown as the earth it lies in)
        const ashen = smoothstep(0.25, 0.65, volcanic).mul(float(1).sub(cover)).toConst();
        const tint = mix(vec3(1.0), mix(vec3(1.26, 1.0, 0.74), vec3(0.94, 0.755, 0.595), w[LAYER.sand]), strata).toVar();
        // (the pebbles come from a river of dark slate; on a beach they are paler and warmer)
        tint.mulAssign(mix(vec3(1.0), vec3(1.5, 1.32, 1.08), w[LAYER.pebbles].mul(coast)));
        // (mud that never quite dries is grey and green with slime)
        tint.mulAssign(mix(vec3(1.0), vec3(0.66, 0.72, 0.55), bank.mul(w[LAYER.mud])));
        // (it is darkest where the water has only just left, and in long lines along the shore where it stood last)
        tint.mulAssign(mix(1.0, mix(0.5, 1.12, smoothstep(0.1, 0.95, h.add(ns.r.sub(0.5).mul(0.5)).add(fract(h.mul(4.3).add(nm.g.mul(2.0))).sub(0.5).abs().mul(0.5)))), bank));
        // (in the crater red and grey; outside in streaks, and black where lava has run, browner along its banks)
        // (and what has come all the way down is of every colour, and so of none)
        const spent = smoothstep(170.0, 270.0, vDist).toConst();
        const cinder = mix(mix(vec3(0.42, 0.385, 0.38), vec3(0.8, 0.47, 0.34), max(veins.x, smoothstep(76.0, 60.0, vDist).mul(smoothstep(0.35, 0.7, nm.r)))), vec3(1.02, 0.88, 0.72), veins.y.mul(0.8)).mul(mix(vec3(1.0), vec3(0.62, 0.66, 0.68), spent)).toConst();
        tint.assign(mix(tint, mix(cinder, mix(vec3(0.17, 0.162, 0.165), vec3(0.32, 0.24, 0.2), smoothstep(0.6, 1.0, abs(tongue.y)).mul(0.6)), tongue.x), ashen));
        tint.assign(mix(tint, vec3(0.92, 0.74, 0.54), trail.mul(float(1).sub(strata))));
        // (half scree and half soil is damp earth between stones. Left as pale as dry gravel it would draw a line round every island.)
        tint.mulAssign(mix(vec3(1.0), vec3(0.5, 0.47, 0.38), rim));
        // drier and damper, greener and browner, in patches wide enough to see from the air
        tint.mulAssign(mix(0.78, 1.2, nb.r.mul(0.6).add(nm.r.mul(0.4))));
        tint.mulAssign(mix(vec3(1.06, 1.0, 0.9), vec3(0.94, 1.02, 0.96), nm.r));
        tint.mulAssign(mix(vec3(1.0), vec3(0.74, 0.67, 0.55), w[LAYER.gravel].mul(float(1).sub(dry)).mul(1.4).min(1.0)));
        // (what the river last left on its bed lies in long bars, down the way the water went)
        If(gorge.greaterThan(0.01), () => { tint.mulAssign(mix(vec3(1.0), vec3(0.7, 0.68, 0.68), gorge.mul(smoothstep(0.46, 0.66, texture(noiseTex, vec2(xz.x.add(xz.y.mul(0.35)).div(210.0), xz.y.sub(xz.x.mul(0.35)).add(nm.r.mul(9.0)).div(46.0))).level(clamp(log2(dist.mul(0.004)), 0.0, 6.0)).r.mul(0.8).add(ns.b.mul(0.2)))).mul(0.6)));
            // (and gravel in it, and slabs of dried mud, that a flood has sorted by size: without them it is a stretch of yellow)
            const sorted = nf.r.mul(0.25).add(ns.r.mul(0.3)).add(nm.r.mul(0.45)).toConst();
            tint.mulAssign(mix(vec3(1.0), mix(vec3(0.68, 0.66, 0.68), vec3(1.0, 0.98, 1.0), smoothstep(0.4, 0.58, sorted)).mul(mix(0.84, 1.1, smoothstep(0.35, 0.65, nf.g))), gorge.mul(smoothstep(9.0, 40.0, dist)).mul(0.7)));
            tint.mulAssign(mix(vec3(1.0), vec3(0.66, 0.68, 0.74), swept));
        });
        col.mulAssign(tint);
        // Where the low green grows the ground between its stems is green too, with moss and seedlings and their
        // litter, and further off, where the plants themselves are no longer drawn, it stands in for them.
        {
            const bare = float(1).sub(carved.mul(float(1).sub(smoothstep(0.76, 0.88, calm)))).toConst();             // (a ledge or a cliff's cap grows what the slope beside it grows)
            // From the air one looks down between the crowns at a floor the sun does not reach: needles, rotten wood and
            // moss, dark and warm. (Left to the sky, which is all that lights it, it would be slate.)
            const under = smoothstep(0.22, 0.6, veg).mul(smoothstep(24.0, 90.0, dist)).mul(bare).mul(float(1).sub(trail)).mul(float(1).sub(strata)).mul(float(1).sub(max(beach, bank))).toConst();
            col.assign(mix(col, mix(vec3(1.5, 0.98, 0.4), vec3(0.72, 1.12, 0.2), smoothstep(0.4, 0.6, ns.r.mul(0.5).add(nf.r.mul(0.25)).add(nm.b.mul(0.25)))).mul(dot(col, vec3(0.3, 0.59, 0.11))).mul(0.8), under.mul(0.88)));
            // (on the dry slopes round the mesas stones stay the colour of stone; what earth lies between them grows a little, half straw)
            const arid = smoothstep(0.02, 0.28, strata).toConst(), stones = saturate(w[LAYER.gravel].add(w[LAYER.pebbles]).add(w[LAYER.sand]));
            const g = sward({ veg, strata, volcanic, trail, slope, h, sand: max(beach, bank), wide: nm, small: ns, blur: mix(0.05, 0.12, smoothstep(40.0, 300.0, dist)) });
            // (near by it is what one sees down between the stems, where little light gets to)
            const lum = dot(col, vec3(0.3, 0.59, 0.11)).toConst(), green = mix(vec3(0.53, 1.0, 0.17), vec3(0.95, 0.94, 0.3), max(smoothstep(0.3, 0.7, nm.a.mul(0.6).add(ns.b.mul(0.4))).mul(0.75).mul(float(1).sub(g.lush.mul(0.6))), arid.mul(0.8))).mul(lum.mul(0.75).add(0.016)).mul(mix(0.68, 1.0, smoothstep(8.0, 55.0, dist)));
            col.assign(mix(col, vec3(1.28, 1.0, 0.56).mul(lum).mul(0.82), g.fringe.mul(g.soil).mul(smoothstep(0.3, 0.65, ns.g)).mul(bare).mul(0.5)));
            col.assign(mix(col, green, g.patch.mul(g.soil).mul(mix(0.55, 0.86, smoothstep(14.0, 85.0, dist))).mul(g.lush.mul(0.3).add(0.7)).mul(bare).mul(float(1).sub(under.mul(0.72))).mul(float(1).sub(arid.mul(stones.mul(0.6).add(0.35))))
                // (on a slope it holds on where there is some earth, between the stones, and not as a coat of paint)
                .mul(mix(1.0, smoothstep(0.38, 0.6, ns.b.mul(0.5).add(nf.r.mul(0.5))), smoothstep(0.05, 0.2, slope).mul(0.5)))));

            // Open ground is no lawn: from across the island one sees the heath that has settled on it, in dark patches with ragged
            // edges, thickest where the ground begins to fall away.
            const heath = smoothstep(140.0, 420.0, dist).mul(g.soil).mul(bare).mul(float(1).sub(trail)).mul(float(1).sub(arid)).mul(float(1).sub(max(beach, bank))).mul(smoothstep(0.5, 0.6, nb.g.mul(0.45).add(nm.r.mul(0.35)).add(nb.b.mul(0.2)).add(smoothstep(0.02, 0.16, float(1).sub(lie.y)).mul(0.1)))).toConst();
            col.assign(mix(col, mix(vec3(0.03, 0.044, 0.011), vec3(0.06, 0.056, 0.02), smoothstep(0.35, 0.65, nf.b.mul(0.5).add(ns.g.mul(0.5)))), heath.mul(0.6)));

            // From where the plants themselves are no longer drawn, or are seen from above, tussocks stand in for them,
            // ferns under the trees, and among them a loose stone (tufts.js).
            if (sunDir) If(dist.greaterThan(18.0).and(slope.lessThan(0.45)).and(h.greaterThan(0.12)).and(volcanic.lessThan(0.7)).and(strata.lessThan(0.8)).and(bare.greaterThan(0.3)), () => {
                const wood = smoothstep(0.3, 0.6, veg).mul(float(1).sub(trail)).mul(float(1).sub(bank)).toConst(), sedge = bank.mul(smoothstep(0.42, 0.6, nm.a.mul(0.45).add(ns.b.mul(0.35)).add(nf.g.mul(0.2)))).mul(float(1).sub(trail)).toConst(), open = g.soil.mul(float(1).sub(arid.mul(0.6))).toConst();
                // (and where the sand is no longer blown about, coarse grass holds it, one stiff tuft here and three there)
                const dune = beach.mul(smoothstep(2.3, 3.4, h.add(nb.g.sub(0.5).mul(2.0)))).mul(smoothstep(0.4, 0.62, nm.r.mul(0.6).add(nb.g.mul(0.4)))).mul(float(1).sub(trail)).toConst();
                const turf = max(g.patch.mul(0.95), g.fringe.mul(0.45)).max(wood.mul(0.55)).mul(open).max(sedge.mul(0.85)).toConst(), px = across;
                const eye = P.sub(cameraPosition).div(dist).toConst(), tilt = vec2(n0.x, n0.z).div(max(n0.y, 0.2)).negate().toConst();
                // Turf itself is calm. It has no middle-sized patches, or it is the cloth of an army's tent: its tone shifts over tens of
                // metres, drier on the swells and darker where the wet runs together, and between that and the single tussock
                // there is nothing, except where something walks every day. (A phone goes without the paths and reads the grain once, the finer
                // half of it and faintly: the coarser alone would be blotches.)
                const swell = nb.r.mul(0.5).add(nb.g.mul(0.3)).add(nm.r.mul(0.2)).toConst(), line = FULL ? texture(noiseTex, xz.div(190.0).add(vec2(0.37, 0.11))).level(3.0).r.toConst() : null;
                const walked = FULL ? smoothstep(0.014, 0.005, abs(line.sub(0.5).add(nm.g.sub(0.5).mul(0.006)))).mul(float(1).sub(wood)).mul(open).toConst() : float(0);
                // (A thin sward is not a pale green one: it is tufts with the soil showing between them, and it thins out by breaking up.)
                const thin = max(turf, open.mul(mix(0.5, 0.94, max(g.lush, wood)))).mul(float(1).sub(walked.mul(0.8))).toConst();
                const covers = thin.mul(mix(1.0, smoothstep(0.34, 0.6, thin.mul(0.62).add(ns.a.sub(0.5).mul(0.75)).add(nf.r.sub(0.5).mul(0.7)).add(nm.b.sub(0.5).mul(0.3)).add(0.06)), 0.85)).toConst();
                // (The grain of it is as fine as can still be seen, from however far: single tufts near by, whole clumps from the air. It is
                // painted, so it goes where the eye is low; there the tufts themselves stand up.)
                const tile = exp2(floor(log2(max(long.mul(90.0), 1.9)).add(grainAt(11)))).toConst(), level = clamp(log2(across.mul(330.0).div(tile)), 0.0, 5.0).toConst();
                const combed = vec2(xz.x.mul(0.829).sub(xz.y.mul(0.559)), xz.x.mul(0.559).add(xz.y.mul(0.829))).toConst(), speck = texture(noiseTex, combed.div(FULL ? tile : tile.mul(0.27))).level(FULL ? level : level.add(1.2)).toConst(), fleck = FULL ? texture(noiseTex, combed.yx.div(tile.mul(0.39))).level(level.add(1.0)).toConst() : speck.a;
                const seen = smoothstep(5.0, 2.2, long.div(max(across, 1e-5))).toConst(), grit = speck.g.mul(0.45).add((FULL ? fleck.g : fleck).mul(0.55)).sub(0.5).mul(FULL ? seen : seen.mul(0.6)).toConst();
                // (how low the eye is over this ground: the lower, the more one sees of what stands and the less of what lies between)
                const low = smoothstep(0.34, 0.12, eye.y.sub(dot(tilt, eye.xz)).abs()).toConst();
                const T = standing({ at: xz, way: eye, lean: tilt, sun: sunDir, px, rag: nf.rg.sub(0.5).mul(2.6).toConst(), layers: [
                    { side: 4.3, r: [0.06, 0.24], tall: 0.7, turned: 2.3, many: open.mul(smoothstep(0.48, 0.66, nb.g.mul(0.5).add(nm.r.mul(0.5))).mul(0.36).add(0.025).add(wood.mul(0.4))).max(sedge.mul(0.4)).max(dune.mul(0.2)), ragged: 0.9, blades: 13, as: 2 },
                    { side: 0.9, r: [0.16, 0.4], tall: 0.8, turned: 1.1, many: mix(smoothstep(0.36, 0.62, nm.g.mul(0.5).add(nm.r.mul(0.5))).mul(0.6), 1.0, smoothstep(0.08, 0.2, slope)).mul(float(1).sub(low)).mul(covers).mul(float(1).sub(wood)).mul(0.85).max(dune.mul(0.3)), ragged: 0.9, blades: 9, as: 4 },
                    ...(FULL ? [{ side: 3.1, r: [0.03, 0.12], tall: 0.55, turned: 0.9, many: stony.mul(0.22).add(0.012).add(bank.mul(0.12)).mul(float(1).sub(trail)).mul(float(1).sub(beach)), ragged: 0.25, as: 3 }] : []),
                ] });
                const begun = smoothstep(18.0, 46.0, dist).mul(bare).toConst(), is = (k) => step(abs(T.kind.sub(k)), 0.5), rock = is(3).toConst(), tuft = is(4).toConst();
                const shift = fract(T.id.mul(7.13)).toConst(), leaf = mix(vec3(0.036, 0.06, 0.012), vec3(0.064, 0.086, 0.018), shift).toVar();
                leaf.assign(mix(leaf, mix(vec3(0.046, 0.08, 0.014), vec3(0.074, 0.062, 0.028), smoothstep(0.55, 1.0, shift)), wood));
                leaf.assign(mix(leaf, mix(vec3(0.04, 0.062, 0.02), vec3(0.092, 0.088, 0.036), shift), sedge.mul(3.0).min(1.0)));
                const dry = saturate(smoothstep(0.42, 0.6, nb.g.mul(0.45).add(nb.r.mul(0.25)).add(nm.r.mul(0.3))).mul(0.8).add(arid.mul(0.5))).mul(float(1).sub(max(wood, sedge))).toConst();
                const blades = mix(mix(vec3(0.044, 0.074, 0.014), vec3(0.07, 0.1, 0.021), smoothstep(0.36, 0.62, swell)), vec3(0.128, 0.115, 0.044), dry.mul(mix(0.55, 0.32, low))).toVar();
                blades.assign(mix(blades, mix(vec3(0.036, 0.045, 0.014), vec3(0.056, 0.06, 0.021), smoothstep(0.36, 0.62, swell)), max(wood, sedge)));
                leaf.assign(mix(leaf, blades.mul(mix(vec3(0.88, 0.95, 0.9), vec3(1.4, 1.24, 1.16), shift)), tuft));
                leaf.assign(mix(leaf, mix(vec3(0.1, 0.098, 0.036), vec3(0.2, 0.172, 0.082), shift), dune));
                leaf.assign(mix(leaf, mix(vec3(0.085, 0.082, 0.07), vec3(0.15, 0.138, 0.118), shift), rock));
                const k = T.on.mul(begun).toConst();
                blades.mulAssign(grit.mul(3.0).add(1.0).clamp(0.45, 1.7)); blades.assign(mix(blades, vec3(1.45, 1.12, 0.6).mul(dot(blades, vec3(0.3, 0.59, 0.11))), smoothstep(0.06, 0.2, speck.b.sub(0.5).mul(seen)).mul(0.35)));
                // Low down one looks through the grass and not at the ground: the line of sight is followed back from where it ends through
                // the height of the blades, and the first clump tall enough to stand in its way is what is seen, its tips in the light and
                // its foot in the shade of the others. So a meadow that runs away from the eye is upright to its far edge.
                const deepIn = low.mul(begun).mul(covers).toConst();
                If(deepIn.greaterThan(0.04), () => {
                    // (Further off it is the tussocks one sees and no longer the blades: they are read larger, and stand higher.)
                    const big = step(smoothstep(45.0, 130.0, dist), grainAt(13)).oneMinus().toConst(), tall = mix(0.5, 1.05, big).mul(smoothstep(0.3, 0.7, nm.b.mul(0.5).add(ns.r.mul(0.5))).mul(0.9).add(0.55)).toConst(), sheet = mix(3.7, 8.3, big).toConst(), N = FULL ? 7 : 3, back = eye.xz.div(max(dot(tilt, eye.xz).sub(eye.y), 0.035)).toConst(), fine = clamp(log2(across.mul(260.0).div(sheet)), 0.0, 4.0).toConst(), from = grainAt(12).toConst();
                    const at = xz.add(nm.rg.sub(0.5).mul(11.0)).add(nb.rg.sub(0.5).mul(17.0)).toConst();   // (pushed about by the slow noises, or the sheet's repeat stands in rows across a level bank)
                    const met = float(0).toVar(), tone = float(0.5).toVar();
                    for (let j = 0; j < N; j++) {
                        const y = float(1).sub(from.add(j).div(N)).toConst(), c = texture(noiseTex, at.sub(back.mul(y.mul(tall))).div(sheet)).level(fine).toConst();
                        const hit = step(y, smoothstep(0.34, 0.66, c.g).mul(c.r.mul(1.1).add(0.25))).mul(step(met, 0.0)).toConst();
                        met.assign(mix(met, y, hit)); tone.assign(mix(tone, c.a, hit));
                    }
                    blades.mulAssign(mix(vec3(1.0), mix(vec3(0.36, 0.42, 0.36), vec3(1.75, 1.6, 1.4), smoothstep(0.0, 0.85, met)).mul(tone.mul(0.5).add(0.75)), smoothstep(0.0, 0.5, deepIn)));
                });
                col.assign(mix(col, blades, covers.mul(begun).mul(0.94))); rough.assign(mix(rough, 0.95, covers.mul(begun))); hgt.assign(mix(hgt, 0.5, covers.mul(begun).mul(0.8))); ao.assign(mix(ao, 1.0, covers.mul(begun).mul(0.8)));
                s.mulAssign(float(1).sub(covers.mul(begun).mul(0.8)));
                col.assign(mix(col, leaf.mul(mix(mix(0.55, 0.72, tuft), 1.12, smoothstep(0.0, 0.7, T.top))).mul(nf.g.mul(0.6).add(0.35).add(T.blade.mul(0.7))), k)); ao.assign(mix(ao, mix(0.6, 1.0, T.top), k)); rough.assign(mix(rough, 0.95, k)); hgt.assign(mix(hgt, 0.6, k));
                // (blades let light through and lean every way: a tuft is rounder in the light than a stone)
                stands.assign(vec4(T.n, k.mul(mix(0.5, 0.95, rock))));
                shade0.mulAssign(mix(1.0, T.shade, begun.mul(0.75)));
            });
            // (In the gorge it is what has fallen from the walls, thick here and thin there, and now and then a grey bush.)
            if (sunDir) If(dist.greaterThan(18.0).and(slope.lessThan(0.5)).and(strata.greaterThan(0.5)).and(h.greaterThan(1.5)).and(bare.greaterThan(0.3)), () => {
                const px = min(length(Dx), length(Dy)).toConst(), strewn = smoothstep(0.4, 0.66, nm.g.mul(0.45).add(ns.a.mul(0.35)).add(slope.mul(0.5)).add(nf.r.mul(0.1))).mul(float(1).sub(w[LAYER.sand].mul(0.45))).max(swept.mul(0.8))
                    // (and along the edge of the sand the stones it has not covered yet look out of it, fewer the further in)
                    .max(gorge.mul(float(1).sub(gorge)).mul(2.6)).mul(float(1).sub(trail)).toConst();
                const T = standing({ at: xz, way: P.sub(cameraPosition).div(dist).toConst(), lean: vec2(n0.x, n0.z).div(max(n0.y, 0.2)).negate().toConst(), sun: sunDir, px, rag: nf.rg.sub(0.5).mul(2.6).toConst(), layers: [
                    { side: 1.7, r: [0.05, 0.2], tall: 0.75, turned: 0.7, many: strewn.mul(0.6).add(0.05), ragged: 0.3, blades: 5 },
                    ...(FULL ? [{ side: 3.9, r: [0.05, 0.22], tall: 0.8, turned: 1.9, many: strewn.mul(0.45).add(gorge.mul(0.16)), ragged: 0.25, blades: 5 }] : []),
                    { side: 5.3, r: [0.05, 0.13], tall: 0.9, turned: 2.6, many: smoothstep(0.42, 0.6, nb.a.mul(0.5).add(nm.b.mul(0.5))).mul(0.4), ragged: 0.7, blades: 11, as: 2 },
                ] });
                const begun = smoothstep(18.0, 40.0, dist).mul(bare).toConst(), bush = step(1.5, T.kind).toConst(), k = T.on.mul(begun).toConst(), shift = fract(T.id.mul(7.13)).toConst();
                const own = mix(mix(vec3(0.27, 0.185, 0.115), vec3(0.2, 0.115, 0.07), smoothstep(0.55, 0.75, shift)), mix(vec3(0.075, 0.08, 0.035), vec3(0.13, 0.11, 0.055), shift), bush).toConst();
                col.assign(mix(col, own.mul(mix(0.6, 1.1, smoothstep(0.0, 0.7, T.top))).mul(T.blade.mul(0.5).add(0.75)), k)); ao.assign(mix(ao, mix(0.6, 1.0, T.top), k)); rough.assign(mix(rough, 0.95, k)); hgt.assign(mix(hgt, 0.6, k));
                stands.assign(vec4(T.n, k.mul(mix(0.9, 0.5, bush)))); shade0.mulAssign(mix(1.0, T.shade, begun.mul(0.85)));
            });
            // (and what weathers out of one bed and the next colours the rubble under it: rust, dun and grey in long smears down the slope)
            col.mulAssign(mix(vec3(1.0), mix(vec3(0.72, 0.6, 0.52), vec3(1.06, 1.02, 0.98), smoothstep(0.34, 0.6, nm.r.mul(0.5).add(ns.r.mul(0.3)).add(nf.g.mul(0.2)))), strata.mul(float(1).sub(w[LAYER.sand])).mul(smoothstep(6.0, 40.0, dist).mul(0.6).add(0.4))));
        }

        // ---- the rock ------------------------------------------------------------------------------------
        const n = normalize(vec3(n0.x.div(max(n0.y, 0.05)).add(s.x), 1.0, n0.z.div(max(n0.y, 0.05)).add(s.y))).toVar();
        n.assign(normalize(mix(n, stands.xyz, stands.w)));
        // (whatever lies in the pit is lit by the lake, its floor as well as its walls)
        const hot = step(vDist, 74.0).mul(step(0.4, volcanic)).toVar(), stone = float(0).toVar(), apron = float(0).toVar();
        // (how steep the hillside is as a whole, whatever this ledge or that does)
        const hill = float(1).sub(lie.y).toConst();
        // (A triangle can be far steeper than the map says the ground is, at an edge that falls away within a cell. It is a
        // wall then, and read as one: looked at from above its picture would run down it in streaks.)
        const sheer = smoothstep(0.42, 0.55, float(1).sub(abs(normalize(Dx.cross(Dy).add(vec3(0, 1e-12, 0))).y))).mul(float(1).sub(carved)).mul(whole).toConst();
        If((cliff ? slope.greaterThan(0.1).or(hill.greaterThan(0.33)) : slope.greaterThan(0.3)).or(sheer.greaterThan(0.0)), () => {
            // What it is, and how it is built: the beds and the blocks the cliffs were carved from (joints.js, beds.js).
            const isLava = step(grainAt(5).mul(0.24).add(0.3), volcanic).toConst(), isSed = step(grainAt(5).mul(0.2).add(0.3), strata).mul(float(1).sub(isLava)).toConst();
            // (where the crater's flows end and the mountain's own rock begins is as uneven as everything else: at one distance all the way up it is a seam)
            const flows = isLava.mul(step(vDist.add(texture(noiseTex, vec2(xz.x.add(xz.y).div(37.0), h.div(29.0))).level(1.5).g.sub(0.5).mul(16.0)), 78.0)).toConst(), slab = float(1).sub(isSed).sub(flows).toConst();
            const bent = h.add(nb.r.sub(0.5).mul(BEND)).toConst(), heaved = dot(xz.mul(xz), vec2(0.8649, 1.0816)).lessThan(540 * 540).or(core.greaterThan(0.42)).toConst();
            // (the mountain's beds are thrown up and down along its faults: x: by how much, y: how far off the nearest one is)
            const fault = vec2(0, 99).toVar(); If(heaved.and(slab.greaterThan(0.5)), () => { fault.assign(thrownN(vOff)); });
            const leant = h.add(dot(xz, vec2(...LEAN))).add(nb.r.sub(0.5).mul(SWAY)).add(fault.x).toConst();
            // (in the crater the beds are looked up where they were laid down, before the mountain bent and broke them)
            const laid = bent.toVar(), dyke = float(0).toVar(), flowSize = float(1.7).toVar(), flowTop = float(0).toVar();
            If(flows.greaterThan(0.5), () => { laid.assign(lavaBedN(vOff, bent)); dyke.assign(smoothstep(-0.05, 0.1, dykeN(vOff, h))); });
            const bs = bedOf(sed, bent), bl = bedOf(lav, laid), huge = mix(1.0, mix(select(dot(xz.mul(xz), vec2(0.8649, 1.0816)).lessThan(540 * 540), float(BROAD), float(1)), HUGE, step(0.42, core)), slab).toConst(), layer1 = huge.mul(SLAB).toConst();
            const place = xz.div(huge).toConst(), crowd = swellN(leant.div(layer1), place).toConst(), ly = layerN(crowd).toConst();
            const up = mix(mix(bent, laid, flows), crowd.mul(layer1), slab).toConst(), bedAt = mix(mix(bs.a, bl.a, flows), vec4(ly.y.mul(layer1), ly.z.mul(layer1), 0.9, 0), slab).toConst();
            const above = up.sub(bedAt.x).toConst(), under1 = bedAt.y.sub(up).toConst(), thick = bedAt.y.sub(bedAt.x).toConst(), firm = smoothstep(0.35, 0.6, bedAt.z).toConst();
            const which = mix(mix(bs.i, ly.x.sub(floor(ly.x.div(64.0)).mul(64.0)), slab), bl.i, flows).toConst();
            // the lower part of a lava flow may be split into upright columns: there the basalt's long joints are stood on end
            If(flows.greaterThan(0.5), () => { const c = columnN(which).toConst(); flowTop.assign(c.y.mul(firm)); flowSize.assign(select(above.div(thick).greaterThan(c.y).and(c.y.mul(firm).greaterThan(0.1)), 2.2, c.x)); });
            const upright = step(above.div(thick), flowTop).mul(step(0.1, flowTop)).toConst();
            // (where the rock stands in one piece there is little to be seen of its joints)
            const whole = smoothstep(MASS[2], MASS[3], texture(noiseTex, xz.div(MASS[0]).add(vec2(which.mul(MASS[1]), 0.0))).level(0).r).mul(float(1).sub(flows)).mul(0.85).toConst(), loosely = float(1).sub(whole).toConst();
            const size = mix(mix(blockSizeN(min(thick, 12.0), which), slabSizeN(thick.div(huge), which).mul(huge), slab), flowSize, flows).toConst();
            const shift = which.mul(mix(mix(5.1, 3.3, slab), 2.3, flows)), seed = which.add(mix(mix(40.0, 80.0, slab), 60.0, flows));
            // (the slabs' joints lean and crowd: their blocks are looked up at another place, and the way to a block's middle
            // is found by going back from there)
            const tilt = leanN(which).mul(slab).toConst(), stood = place.add(tilt.mul(leant.div(huge))).toConst(), jogged = jogN(stood, which).toConst();
            const q = (FULL ? blockN : blockSmallN)(mix(select(isSed.greaterThan(0.5), wanderN(xz, h), xz), jogged.mul(huge), slab).div(size).add(vec2(shift, 0.0)), seed).toConst(), id = q.y;
            const to = mix(q.zw.mul(size), unjogN(jogged.add(q.zw.mul(size).div(huge)).toConst(), which).sub(stood).mul(huge), slab).toConst();

            // It is looked at square on: along the wall and up, measured from the middle of the block, so that where a
            // wall bends its picture bends with it. The cheek of a block, which faces along the wall, is read the
            // other way, and what lies flat from above.
            // (which way that is, the triangle itself says and not its rounded lie: a picture laid on it any other way is drawn out)
            const g = cliff ? triangle.mul(sign(dot(triangle, n0))).div(max(length(triangle), 1e-9)).toConst() : n0, nl = length(g.xz).toConst();
            // (Turned to the nearest of eight ways. On the mountain, whose blocks are larger than a triangle many times over, it is
            // the way the whole face looks, and the cheek of a block is read along it. The walls that look into the crater are not the mountain's.)
            const vast = (cliff ? step(0.42, core).mul(step(80.0, vDist)).mul(float(1).sub(step(vDist, 130.0).mul(step(dot(g.xz, vOff), 0.0)))) : float(1)).toConst(), eighth = floor(atan(g.z, g.x.add(1e-9)).div(Math.PI / 4).add(grainAt(7).sub(0.5).mul(0.16)).add(0.5)).mul(Math.PI / 4).toConst();
            const o = mix(vec2(cos(eighth), sin(eighth)), normalize((cliff ? cliff.out : lie.xz).add(1e-5)), vast).toConst();
            const cheek = vast.mul(step(abs(dot(g.xz, o)), nl.mul(0.6))).mul(step(0.45, nl)).toConst(), tread = step(0.8, g.y).mul(step(sheer, 0.5)).toConst();
            const T = mix(vec2(o.y, o.x.negate()), o, cheek).toConst();
            const some = hash2N(which, 13.0, 4.0).toConst(), thin = isSed.mul(float(1).sub(firm.mul(step(2.6, thick)).mul(step(0.4, some)))).toConst();
            // (a flow that cooled without columns, and the crust between two, has broken every way and is no bundle of posts laid down)
            const posts = isLava.mul(max(upright, float(1).sub(flows))).toConst();
            const layer = select(posts.greaterThan(0.5), int(LAYER.basalt), select(thin.greaterThan(0.5), int(LAYER.strata), int(LAYER.rock))).toConst();
            const mean = select(posts.greaterThan(0.5), vec3(...MEAN.basalt), select(thin.greaterThan(0.5), vec3(...MEAN.strata), vec3(...MEAN.rock))).toConst();
            const stand = (v) => mix(v, vec2(v.y, v.x.negate()), upright);
            // (a face that leans is measured along itself, not up and down, or its picture would be drawn out on it)
            const leans = step(0.42, g.y.add(grainAt(8).sub(0.5).mul(0.1))).mul(float(1).sub(tread)).mul(float(1).sub(cheek)).toConst();
            const lay2 = (xzv, y) => mix(stand(vec2(dot(xzv, T), mix(y.negate(), dot(xzv, o).sub(y).mul(0.7071), leans))), xzv, tread);
            const risen = (D) => D.y.add(dot(D.xz, vec2(...LEAN)).mul(slab)).toConst(), rx = risen(Dx), ry = risen(Dy);
            const at = lay2(to.negate(), mix(mix(bent, laid, flows), leant, slab)).toConst(), ax = lay2(Dx.xz.add(tilt.mul(rx)), rx).toConst(), ay = lay2(Dy.xz.add(tilt.mul(ry)), ry).toConst();
            // (each block is cut from another part of the scan; the beds in it stay level)
            const cut = vec2(id.mul(7.31), fract(id.mul(53.7)).mul(float(1).sub(thin))).toConst();
            const face = (tile) => {
                const p = vec4(at.div(tile).add(cut), 1.0, 0.0).toConst(), dx = ax.div(tile).toConst(), dy = ay.div(tile).toConst();
                const c = readLayer(ground.color, layer, p, dx, dy).toConst(), d = readLayer(ground.data, layer, p, dx, dy).toConst();
                const t = d.xy.mul(2).sub(1).toConst();
                // (picture right and up; stood on end, its right is the wall's down)
                return { c, d, s: mix(t, vec2(t.y, t.x.negate()), upright).div(sqrt(max(float(0.1), float(1).sub(dot(t, t))))) };
            };
            // rock is built alike at every size, so it is read as large as the distance asks: near, a square is seven
            // metres; across a valley twenty, a mountain sixty. (One size at a time, but for a short stretch where the two change over:
            // two laid over each other all the way are neither.)
            const far = floor(clamp(log2(dist.div(50.0)).div(1.585).add(0.5), 0.0, 3.0).add(grainAt(6).sub(0.5).mul(0.4)).max(0.0)).toConst(), tile = pow(3.0, far).mul(6.6).toConst();
            const big = face(tile);
            const rc = big.c.rgb.toVar(), rs = big.s.mul(1.15).toVar(), rr = mix(big.d.z, 0.92, max(isLava.mul(0.7), smoothstep(30.0, 140.0, dist))).toVar(), ra = big.d.w.toVar(), rh = big.c.a.toVar();
            if (FULL) {
                // and once more, small: the grain a face has at arm's length
                const f = face(tile.mul(0.23));
                rc.mulAssign(mix(vec3(1.0), f.c.rgb.div(mean), 0.6)); rs.addAssign(f.s.mul(0.75)); ra.mulAssign(f.d.w); rh.addAssign(f.c.a.sub(0.5).mul(0.3));
            }
            // what the beds are made of, and no two blocks quite the same
            const pale = mix(vec3(0.17, 0.158, 0.142), vec3(0.235, 0.215, 0.185), nm.r).mul(mix(0.86, 1.1, fract(ly.x.mul(0.618))));
            // (a rock out in the sea is washed and bleached, and crusted with salt)
            const bedC = mix(mix(pale.mul(mix(vec3(1.0), vec3(1.36, 1.32, 1.24), coast)), bs.rgb, isSed), mix(mix(mix(vec3(dot(bl.rgb, vec3(0.3, 0.6, 0.1))).mul(vec3(1.2, 0.97, 0.85)), bl.rgb, 0.45), vec3(0.062, 0.055, 0.05), dyke), mix(mix(mix(vec3(0.07, 0.064, 0.062), vec3(0.135, 0.082, 0.056), veins.x), vec3(0.165, 0.142, 0.118), veins.y.mul(0.7)), vec3(0.04, 0.037, 0.037), tongue.x), smoothstep(70.0, 90.0, vDist)), isLava).toConst();
            // (The scan of the thin beds has a slate blue and a brick red of its own. Which colour a bed is, is said by the list of beds: from
            // the scan come the light and the dark, or a pillar of blue slate stands on a mesa of pink sandstone.)
            rc.assign(mix(rc, mean.mul(dot(rc, vec3(0.34)).div(dot(mean, vec3(0.34)))), isSed.mul(0.72)));
            // (Far off a block is smaller than the scan's stains, and one cut from a stain would be a dark tile in a pale
            // wall: there the pale and the dark of the scan are brought nearer to each other.)
            rc.mulAssign(pow(max(dot(rc, vec3(0.34)).div(dot(mean, vec3(0.34))), 0.05), isSed.mul(smoothstep(60.0, 200.0, dist)).mul(-0.4)));
            rc.assign(rc.div(mean).mul(bedC).mul(id.sub(0.5).mul(firm.mul(0.26).add(0.04)).mul(loosely).mul(smoothstep(520.0, 140.0, dist).mul(0.75).add(0.25)).add(1.0)));
            // (the noises that hang on the map run down a wall in stripes: what grows on one is told by a noise laid on the
            // wall itself, from a place of its own for each block)
            const wn = noise(at.add(cut.mul(23.0)), 7.7).toConst();
            // The joint between two blocks is open here and shut there, and dark where it is open. Seen from so far
            // that it is finer than a pixel it is only a little of its dark.
            const px = dist.mul(0.0011).toConst(), joint = q.x.mul(size).mul(0.5).add(rh.sub(0.5).mul(0.14)).toConst(), gape = smoothstep(0.36, 0.7, ns.g.mul(0.5).add(fract(id.mul(91.7)).mul(0.5))).mul(0.075).add(0.004).toConst();
            const crack = float(1).sub(smoothstep(gape.mul(0.4), gape.add(px), joint)).mul(clamp(gape.mul(2.4).div(px), 0.0, 1.0)).mul(float(1).sub(tread)).mul(firm.mul(0.75).add(0.25)).mul(float(1).sub(dyke)).mul(float(1).sub(isLava.mul(float(1).sub(flows)).mul(0.6))).mul(loosely)
                .mul(smoothstep(0.34, 0.6, wn.r)).mul(mix(1.0, 0.8, isSed.mul(smoothstep(40.0, 140.0, dist)))).toConst();
            rc.mulAssign(float(1).sub(crack.mul(0.72))); ra.mulAssign(float(1).sub(crack.mul(0.6)));
            // (along a fault the rock is crushed, and holds shade and damp)
            { const f = smoothstep(1.7, 0.2, fault.y.add(wn.r.sub(0.5).mul(1.6))).mul(float(1).sub(tread)).toConst(); rc.mulAssign(float(1).sub(f.mul(0.5))); ra.mulAssign(float(1).sub(f.mul(0.4))); }
            // And inside a block, where it has been in the weather long enough, the stone itself is cracked: thin lines that
            // part it into pieces of a hand's or an arm's length, close together here and missing there.
            if (FULL && cliff) If(slab.greaterThan(0.5).and(dist.lessThan(170.0)).and(tread.lessThan(0.5)), () => {
                const cr = blockSmallN(at.div(vec2(1.3, 1.9)).add(cut.mul(5.0)).add(vec2(rh, wn.g).sub(0.5).mul(0.7)), float(7)).toConst(), thinly = px.mul(0.8).add(0.012).toConst();
                const line = float(1).sub(smoothstep(thinly.mul(0.4), thinly.mul(1.6), cr.x)).mul(smoothstep(0.4, 0.62, wn.b.mul(0.6).add(fract(cr.y.mul(7.7)).mul(0.4)))).mul(smoothstep(170.0, 90.0, dist)).toConst();
                rc.mulAssign(float(1).sub(line.mul(0.6)).mul(mix(1.0, fract(cr.y.mul(3.3)).mul(0.3).add(0.85), 0.8))); ra.mulAssign(float(1).sub(line.mul(0.5)));
            });
            // Under the lip of a bed, where no light but the sky's comes in, and along the lip itself, worn and bright.
            const ragged = rh.sub(0.5).mul(0.2).toConst(), sharp = clamp(dist.mul(0.003), 0.05, 1.0).toConst(), banded = float(1).sub(tread).mul(float(1).sub(dyke)).mul(loosely).toConst();
            const shade = exp(max(under1.add(ragged), 0.0).div(sharp.add(0.28)).negate()).mul(float(1).sub(firm)).add(exp(max(above.add(ragged), 0.0).div(sharp.add(0.08)).negate()).mul(firm).mul(0.6)).mul(banded).toConst();
            rc.mulAssign(float(1).sub(shade.mul(mix(0.5, 0.72, isSed)))); ra.mulAssign(float(1).sub(shade.mul(0.5)));
            // The corners along the joints are worn round: near one the face turns away from the middle of its block. And
            // some blocks did not part along a plane but broke, and are rough all over.
            const worn = exp(joint.max(0.0).div(sharp.add(0.16)).negate()).mul(slab).mul(banded).mul(sign(dot(to, T))).toConst();
            rs.assign(rs.mul(step(hash2N(floor(id.mul(4096.0)), 6.0, 1.0), 0.42).mul(slab).mul(0.7).add(1.0)));
            rs.x.subAssign(worn.mul(0.75));
            const lip = exp(max(under1.add(ragged), 0.0).div(sharp.add(0.06)).negate()).mul(firm).mul(banded).toConst();
            rs.y.addAssign(lip.mul(0.7)); rc.mulAssign(lip.mul(0.2).add(1.0));
            // water running down a face leaves dark streaks, long and narrow
            const streak = noise(xz.add(h.mul(0.045)), 9.0).r.toConst(), run = float(1).sub(tread).toConst();
            rc.mulAssign(mix(1.0, mix(0.72, 1.08, smoothstep(0.28, 0.6, streak)), run));
            rc.mulAssign(mix(0.84, 1.12, nm.g));
            // (and in the desert what runs down leaves a dark skin behind, brown as rust, that takes a thousand years: in broad
            // bands on the great faces, none where a piece has lately come away)
            If(isSed.mul(run).greaterThan(0.0), () => {
                const skin = noise(xz.add(h.mul(0.03)), 15.0).toConst();
                rc.mulAssign(mix(vec3(1.0), vec3(0.47, 0.36, 0.31), isSed.mul(run).mul(smoothstep(0.46, 0.66, skin.g.mul(0.5).add(skin.r.mul(0.25)).add(wn.r.mul(0.25)))).mul(step(0.3, fract(id.mul(17.3))).mul(0.5).add(0.5)).mul(0.75)));
            });
            // near the vent the stone has baked red
            rc.assign(mix(rc, rc.mul(vec3(1.7, 0.9, 0.66)), isLava.mul(smoothstep(170.0, 60.0, vDist)).mul(smoothstep(0.52, 0.7, nm.r.mul(0.5).add(ns.r.mul(0.5)))).mul(0.3)));
            // lichen and moss where it is neither desert nor lava; by the sea a crust of grey and orange as well, and
            // where birds sit, white down the face below their ledges
            const green = float(1).sub(isSed).mul(float(1).sub(isLava)).toConst(), fleck = wn.r.mul(0.45).add(nm.b.mul(0.3)).toConst();
            rc.assign(mix(rc, vec3(0.105, 0.11, 0.045).mul(rh.add(0.5)), green.mul(smoothstep(0.56, 0.7, fleck.add(n0.y.mul(0.35)))).mul(smoothstep(4.0, 9.0, h)).mul(0.75)));
            const salt = green.mul(coast).toConst();
            rc.assign(mix(rc, mix(vec3(0.3, 0.3, 0.25), vec3(0.3, 0.19, 0.06), smoothstep(0.6, 0.7, wn.a)).mul(rh.mul(0.5).add(0.75)), salt.mul(smoothstep(0.55, 0.68, wn.g.mul(0.6).add(rh.mul(0.4)))).mul(smoothstep(5.0, 11.0, h)).mul(0.42)));
            const perch = smoothstep(0.42, 0.6, nm.a.mul(0.5).add(nb.b.mul(0.5))).mul(smoothstep(9.0, 20.0, h)).mul(salt).toConst();
            If(perch.greaterThan(0.01), () => {
                const drip = noise(vec2(at.x.div(1.0), h.mul(0.05)).add(cut.mul(11.0)), 6.1).toConst();
                rc.assign(mix(rc, vec3(0.52, 0.5, 0.45), perch.mul(max(smoothstep(0.5, 0.62, drip.g.mul(0.6).add(drip.r.mul(0.4)).add(exp(above.div(thick).oneMinus().mul(-3.0)).mul(0.3)).sub(0.12)).mul(run).mul(exp(under1.mul(-0.7))), tread.mul(smoothstep(0.52, 0.62, wn.g.mul(0.35).add(nf.r.mul(0.65)))).mul(0.8))).mul(0.8)));
            });
            // Turf does not end where its ledge does: it hangs over the edge, a mat of roots and old blades, further here than there. (It is
            // the ledges that are green, by the same noise that says so of them.)
            const hangs = green.mul(run).mul(smoothstep(7.0, 14.0, h)).mul(smoothstep(0.3, 0.5, ns.r)).mul(smoothstep(0.12, -0.1, under1.sub(wn.g.mul(2.0)).sub(0.1).add(noise(vec2(at.x, h.mul(0.12)), 1.9).g.sub(0.5).mul(0.9)))).toConst();
            rc.assign(mix(rc, mix(vec3(0.06, 0.07, 0.022), vec3(0.15, 0.132, 0.058), smoothstep(0.35, 0.65, nf.g)).mul(rh.mul(0.8).add(0.6)), hangs.mul(0.62))); rr.assign(mix(rr, 0.95, hangs));
            // where the swell reaches the rock is dark, and darkest where weed grows on it
            const splash = smoothstep(8.5, 2.5, h.add(ns.r.sub(0.5).mul(5.0))).mul(coast).toConst();
            rc.mulAssign(mix(1.0, 0.42, splash)); rr.assign(mix(rr, 0.42, splash.mul(0.8)));
            rc.assign(mix(rc, vec3(0.028, 0.032, 0.018), smoothstep(1.5, 0.7, h.add(ns.g.sub(0.5))).mul(coast).mul(0.7)));
            // it shows where the slope is too steep for anything to lie, its high parts first
            // (In the crater the edge of a shelf that was not carved is gravel to where it breaks off.)
            // (A ledge on a wall is swept half clean. Where no wall was carved a bank leans at most as rubble lies, and is
            // rubble: a picture of rock laid down such a slope is a picture of rock laid down a slope.)
            const outside = isLava.mul(smoothstep(80.0, 100.0, vDist)).toConst();
            const line = (cliff ? mix(0.44, 0.24, smoothstep(0.31, 0.44, hill)).sub(smoothstep(0.36, 0.5, hill).mul(mix(0.16, 0.24, slab))).add(wn.b.sub(0.5).mul(0.3).mul(tread)).mul(out).add(float(1).sub(out).mul(0.44)) : float(0.44)).sub(sheer.mul(0.6)).add(float(1).sub(carved).mul(flows).mul(0.75)).sub(float(1).sub(carved).mul(outside).mul(ns.b.sub(0.5).mul(0.3).add(0.08)));
            // (Turf does not stop at a line: it hangs over the edge here and has fallen from it there, and the stone under it is
            // in its shade and stained by what runs out of it.)
            const turfy = green.mul(float(1).sub(tread.mul(0.5))).mul(smoothstep(6.0, 10.0, h)).toConst();
            const brink = float(1).sub(calm).sub(line).add(rh.sub(0.5).mul(0.2)).sub(hgt.sub(0.5).mul(0.1)).add(strata.mul(0.03)).add(nm.g.sub(0.5).mul(0.08)).sub(nf.r.mul(0.6).add(nf.g.mul(0.4)).sub(0.42).mul(0.42).mul(turfy)).toConst();
            // (stone and earth do not run into one another: the edge is ragged, and it is an edge)
            const torn = brink.add(rh.sub(0.5).mul(0.22)).sub(hgt.sub(0.5).mul(0.16)).add(nf.a.sub(0.5).mul(0.16)).add(ns.a.sub(0.5).mul(smoothstep(60.0, 240.0, dist)).mul(0.3)).toConst(), keen = smoothstep(60.0, 400.0, dist).mul(0.02).add(0.022).toConst();
            stone.assign(smoothstep(keen.negate(), keen, torn));
            apron.assign(smoothstep(-0.32, -0.04, torn.add(nf.g.sub(0.5).mul(0.2))).mul(isSed));
            rc.mulAssign(mix(vec3(1.0), vec3(0.4, 0.37, 0.31), smoothstep(0.2, 0.04, brink).mul(turfy).mul(0.8)));
            const T3 = mix(vec3(T.x, 0.0, T.y), vec3(1.0, 0.0, 0.0), tread), U3 = mix(vec3(0.0, 1.0, 0.0), vec3(0.0, 0.0, -1.0), tread).sub(n0.mul(n0.y.mul(float(1).sub(tread))));
            const rn = normalize(n0.add(T3.mul(rs.x)).add(U3.mul(rs.y)));
            col.assign(mix(col, rc, stone)); rough.assign(mix(rough, rr, stone)); ao.assign(mix(ao, ra, stone)); hgt.assign(mix(hgt, rh, stone));
            n.assign(normalize(mix(n, rn, stone)));
        });
        // As high as the lake has ever thrown its melt the pit is coated with it: black, lumpy where it ran down and set, and
        // here and there still as smooth as glass. (This, not the stone's own colour, is what the glow falls on.)
        If(hot.greaterThan(0.5), () => {
            const over = h.sub(uLava.x).toConst(), wall = O.mul(0.8).toConst(), drop = noise(wall, 3.7).toConst();   // (laid on each face as that face lies: on one that runs in toward the lake a pattern wound round the lake would be drawn out slantwise)
            const coat = smoothstep(11.0, 2.0, over.add(nm.g.sub(0.5).mul(9.0)).add(drop.g.sub(0.5).mul(7.0))).toConst();
            col.assign(mix(col, vec3(0.03, 0.028, 0.029).mul(drop.r.add(hgt).mul(0.7).add(0.4)), coat.mul(0.86)));
            rough.assign(mix(rough, mix(0.42, 0.85, smoothstep(0.35, 0.6, drop.a)), coat.mul(0.8)));
            const lump = noise(wall.yx, 1.85).toConst();
            n.assign(normalize(n.add(vec3(lump.r.add(drop.r), lump.g.add(drop.g), lump.a.add(drop.b)).sub(vec3(1.0, 0.95, 0.9)).mul(coat).mul(1.5)))); hgt.assign(mix(hgt, lump.g.mul(0.6).add(hgt.mul(0.4)), coat));
        });
        if (cliff) { const open = mix(1.0, cliff.cavity, carved).toConst(); ao.mulAssign(open); col.mulAssign(mix(0.6, 1.0, open)); }

        // Dry sand is never smooth: the wind has drawn it up in ripples a hand apart, in fields that run out into one another,
        // and left the coarse dark grains between them; and on it lie bits of shell.
        If(beach.mul(sandy).greaterThan(0.1).and(dist.lessThan(70.0)), () => {
            const pace = length(Dx).max(length(Dy)).toConst(), wide = 0.125, blown = xz.add(texture(noiseTex, xz.div(11.0)).level(4.0).rg.sub(0.5).mul(0.9)).add(texture(noiseTex, xz.div(3.1)).level(3.0).rg.sub(0.5).mul(0.17)).toConst();
            const u = dot(blown, vec2(0.86, 0.51)).mul(6.2832).div(wide).toConst(), lies = u.add(sin(u).mul(0.45)).toConst();
            const field = smoothstep(0.42, 0.66, ns.a.mul(0.45).add(nm.g.mul(0.35)).add(nf.b.mul(0.2))).mul(smoothstep(1.7, 2.4, h.add(ns.r.sub(0.5)))).mul(beach.mul(sandy)).mul(float(1).sub(trail)).mul(smoothstep(0.42, 0.16, pace.div(wide))).toConst();
            // (no crest runs far before it dies out or meets the next)
            const runs = smoothstep(0.34, 0.6, texture(noiseTex, vec2(floor(u.div(6.2832).add(0.25)).mul(0.137), dot(xz, vec2(-0.51, 0.86)).div(4.3))).level(2.0).g).mul(0.75).add(0.25).toConst();
            const slant = cos(lies).mul(cos(u).mul(0.45).add(1.0)).mul(runs).mul(0.13).toConst();
            n.assign(normalize(n.sub(vec3(0.86, 0.0, 0.51).mul(slant.mul(field)))));
            col.mulAssign(mix(vec3(1.0), mix(vec3(0.78, 0.76, 0.74), vec3(1.06), smoothstep(-0.9, 0.3, sin(lies))), field.mul(runs).mul(0.55)));
            if (sunDir) {
                const T = standing({ at: xz, way: P.sub(cameraPosition).div(dist).toConst(), lean: vec2(n0.x, n0.z).div(max(n0.y, 0.2)).negate().toConst(), sun: sunDir, px: pace.mul(0.6).toConst(), rag: nf.rg.sub(0.5).mul(2.0).toConst(), layers: [
                    { side: 0.31, r: [0.02, 0.055], tall: 0.5, turned: 0.6, many: smoothstep(0.4, 0.7, ns.b.mul(0.5).add(nm.r.mul(0.5))).mul(0.4).add(0.05), ragged: 0.5, blades: 5 },
                    ...(FULL ? [{ side: 0.83, r: [0.016, 0.045], tall: 0.55, turned: 1.9, many: smoothstep(0.35, 0.65, ns.b).mul(0.3).add(0.06), ragged: 0.4, blades: 6 }] : []),
                ] });
                const k = T.on.mul(beach.mul(sandy)).toConst(), shell = mix(mix(vec3(0.62, 0.57, 0.5), vec3(0.5, 0.36, 0.27), step(0.6, T.id)), vec3(0.09, 0.08, 0.075), step(0.8, T.id));
                col.assign(mix(col, shell, k)); n.assign(normalize(mix(n, T.n, k.mul(0.8)))); rough.assign(mix(rough, 0.55, k)); shade0.mulAssign(mix(1.0, T.shade, beach.mul(sandy).mul(0.8)));
            }
        });

        // ---- water ---------------------------------------------------------------------------------------
        const loose = float(1).sub(stone).toConst();
        const tide = h.add(nm.r.sub(0.5).mul(0.5)).add(ns.g.sub(0.5).mul(0.12)).sub(hgt.sub(0.5).mul(0.08)).toConst();
        // sheltered water creeps a hand up its bank; the sea wets as much of the beach as a wave can run up
        // (as far as the last waves came it is dark, and that ends in a line; above it the sand is still drying)
        const damp = max(max(smoothstep(1.5, 0.75, tide).mul(0.55), smoothstep(0.66, 0.5, mix(tide, h, 0.5))).mul(coast), smoothstep(mix(0.3, 0.75, bank), 0.05, tide).mul(float(1).sub(coast))).mul(smoothstep(-1.5, -0.3, h)).mul(loose).toConst();
        // (sand that a wave has just left shines like glass; the mud and rotted leaves on a lake's bank hold their water, and are only dark:
        // a bank that mirrored the sky would draw a blue line round the whole lake)
        // (only as far as the last wave: higher up the water has sunk in, and what is left is dark sand without any gleam)
        const film = max(smoothstep(0.42, 0.14, tide).mul(coast), smoothstep(0.24, 0.0, tide).mul(float(1).sub(coast)).mul(0.22)).mul(loose).toConst();
        // the line the last tide left: shreds of weed and bits of wood, not a stain
        const line = beach.mul(smoothstep(0.13, 0.02, abs(h.sub(1.85).add(nm.r.sub(0.5).mul(0.9)).add(ns.g.sub(0.5).mul(0.35))))).mul(smoothstep(0.42, 0.6, ns.r)).mul(loose).toConst();
        If(line.greaterThan(0.01), () => {
            // (it lies on the sand and is as thick as a finger: lit along one side, and the sand along the other is in its shade)
            const heap = (at) => noise(at.add(noise(at, 1.3).rg.mul(0.5)), 0.83).b.mul(0.55).add(noise(at.yx, 0.31).g.mul(0.45)).sub(mix(0.68, 0.47, line));
            const here = heap(xz).toConst(), sunward = sunDir ? heap(xz.add(vec2(sunDir.x, sunDir.z).mul(0.03))).toConst() : here;
            const shred = smoothstep(0.05, 0.1, here).toConst(), rise = clamp(here.sub(sunward).mul(7.0), -0.6, 1.0).toConst(), kelp = noise(xz, 0.47).r.toConst();
            col.mulAssign(float(1).sub(smoothstep(0.03, 0.1, sunward).mul(float(1).sub(shred)).mul(0.5)));
            col.assign(mix(col, mix(vec3(0.05, 0.034, 0.018), vec3(0.17, 0.125, 0.07), smoothstep(0.4, 0.62, kelp)).mul(rise.mul(0.9).add(1.0)), shred.mul(0.9))); rough.assign(mix(rough, 0.8, shred)); ao.assign(mix(ao, 0.75, shred));
        });
        col.assign(mix(col, col.mul(mix(vec3(0.46, 0.39, 0.31), vec3(0.33, 0.3, 0.265), coast)), damp));
        rough.assign(mix(rough, mix(0.85, 0.5, coast), damp.mul(0.7))); rough.assign(mix(rough, 0.14, film.mul(0.85)));
        n.assign(normalize(mix(n, n0, film.mul(0.8))));
        // the bed of the sea and the lagoon
        const under = smoothstep(0.1, -0.7, h).toConst();
        col.assign(mix(col, mix(col.mul(1.35), vec3(0.32, 0.27, 0.18), 0.6).mul(mix(1.0, 0.45, smoothstep(-1.0, -14.0, h))), under.mul(loose)));
        // (off the coast sea grass grows on the sand in dark meadows, and the reefs are brown with weed)
        const meadow = smoothstep(0.52, 0.62, nb.r.mul(0.45).add(nm.r.mul(0.35)).add(ns.r.mul(0.2)).add(smoothstep(0.02, 0.09, slope).mul(0.09))).mul(smoothstep(-1.1, -2.2, h.add(nm.g.sub(0.5)))).mul(smoothstep(-19.0, -9.0, h)).mul(coast).toConst();
        col.assign(mix(col, mix(vec3(0.03, 0.045, 0.022), vec3(0.07, 0.055, 0.03), nm.b), meadow.mul(0.86)));

        // ---- what stands on it ---------------------------------------------------------------------------
        if (footprints) {
            const contact = footprints.at(xz, true).g.mul(smoothstep(120.0, 60.0, dist)).mul(cliff ? max(float(1).sub(carved), smoothstep(0.6, 0.85, n0.y)) : 1.0);
            // (Pale open ground throws the light back up at whatever lies on it: there the shade is a thin line, not a stain.)
            const seat = contact.mul(mix(vec2(1.0), smoothstep(0.55, 1.0, contact.add(hgt.oneMinus().mul(0.3))).mul(vec2(0.45, 0.9)), smoothstep(0.5, 0.8, strata))).toConst();
            col.mulAssign(float(1).sub(seat.x.mul(0.42))); ao.mulAssign(float(1).sub(seat.y.mul(0.5)));
        }
        // (Along the foot of a desert wall the wind has laid dust, thickest against the stone. It has no edge: it fills the ground between
        // the pebbles first, and further out there is less and less of it.)
        const piled = smoothstep(0.0, 0.42, apron.mul(1.1).sub(hgt.mul(0.75)).add(nf.a.sub(0.5).mul(0.5)).add(ns.r.sub(0.5).mul(0.35)).sub(0.14)).mul(smoothstep(0.55, 0.75, n0.y)).mul(float(1).sub(stone)).mul(0.72).toConst();
        col.assign(mix(col, mix(vec3(0.255, 0.177, 0.108), vec3(0.32, 0.232, 0.147), ns.r).mul(nf.b.mul(0.16).add(0.92)), piled.mul(0.9)));
        n.assign(normalize(mix(n, n0, piled.mul(0.75)))); ao.assign(mix(ao, 1.0, piled.mul(0.7))); rough.assign(mix(rough, 0.95, piled));
        // Between the blades of a meadow lies what grew there last year: a thatch of dead stalks, in drifts, bleached where
        // the sun gets at it. (Whatever has turned green so far is turf.)
        If(dist.lessThan(46.0).and(veg.greaterThan(0.02)), () => {
            const turf = smoothstep(0.02, 0.3, float(1).sub(col.r.div(max(col.g, 0.001)))).mul(float(1).sub(max(carved, stone))).toConst(), lum = dot(col, vec3(0.3, 0.59, 0.11)).toConst();
            const thatch = smoothstep(0.36, 0.64, nm.g.mul(0.35).add(ns.a.mul(0.3)).add(noise(xz, 1.9).g.mul(0.35))).mul(turf).mul(smoothstep(46.0, 18.0, dist)).toConst();
            col.assign(mix(col, vec3(1.42, 1.08, 0.5).mul(lum).mul(mix(0.8, 1.25, noise(xz.yx, 0.9).r)), thatch.mul(0.72)));
        });
        // Seen from the air the floor of a wood is hardly ever bare: shrubs and ferns stand between the trunks, and from the
        // height of the map lower crowns fill whatever the crowns that are drawn leave open. So from some way off they are
        // painted there: domes the size of a bush, further off the size of a tree, light where they face the sun and dark
        // between, every stand in a green of its own.
        If(dist.greaterThan(60.0).and(veg.greaterThan(0.1)), () => {
            // (how high the shade of the trees stands here, from light.js: there is some wherever trees are, and none in a glade)
            const shaded = shadowTex ? texture(shadowTex, infoUV(xz)).level(0).a.toConst() : float(4);
            // (A tree by itself in a meadow has a shade too, and so have three together, and no wood round them. So one looks
            // sixteen metres to either side of the light as well: no clump is as wide as that.)
            const under = (at) => smoothstep(0.3, 3.5, at), beside = (k) => { const l = Math.hypot(sunDir.x, sunDir.z) / k; return under(texture(shadowTex, infoUV(xz.add(vec2(sunDir.z / l, -sunDir.x / l)))).level(0).a); };
            const stand = shadowTex && sunDir ? smoothstep(1.1, 2.0, under(shaded).add(beside(16)).add(beside(-16)).add(nm.g.sub(0.5).mul(0.9))) : under(shaded);
            const far = smoothstep(420.0, 1000.0, dist).toConst(), wood = max(stand, smoothstep(480.0, 900.0, dist).mul(0.85)).mul(smoothstep(0.18, mix(0.46, 0.8, far.mul(coast)), veg.add(nm.g.sub(0.5).mul(0.3)).add(nb.g.sub(0.5).mul(0.6).mul(far)).sub(far.mul(coast).mul(0.12)))).mul(smoothstep(60.0, 150.0, dist)).mul(float(1).sub(max(carved, stone))).mul(float(1).sub(smoothstep(0.1, 0.4, trail))).mul(float(1).sub(smoothstep(0.2, 0.5, strata))).mul(float(1).sub(max(beach, bank))).mul(float(1).sub(smoothstep(0.35, 0.7, volcanic))).toConst();
            // The shade in that map is thin near the foot of what throws it, and beyond the reach of the shadow maps there is no
            // other: a tree standing by itself would hover. So it is made up for here.
            if (sunDir) { const foot = smoothstep(0.1, 1.2, shaded).mul(smoothstep(9.0, 3.0, shaded)).mul(smoothstep(...(quality.treeShadows ? [quality.shadowFar * 0.66, quality.shadowFar * 0.82] : [60.0, 90.0]), dist)).mul(float(1).sub(carved)).toConst(); col.mulAssign(float(1).sub(foot.mul(mix(0.28, 0.12, stand)))); }
            // (Under a closed wood the light is even and dim and comes from every side: what makes it dark is the trees' own shade,
            // and painted dark as well its floor is a black hole between the crowns.)
            const leaf = mix(vec3(0.021, 0.05, 0.004), vec3(0.056, 0.074, 0.005), smoothstep(0.34, 0.66, nb.r.mul(0.5).add(nm.b.mul(0.5)))).mul(mix(0.6, 1.4, ns.b))
                // (where the trees stand apart, it is scrub in the sun: lighter than any crown, and yellower)
                .mul(mix(vec3(1.0), vec3(1.3, 1.42, 1.9), far.mul(float(1).sub(under(shaded))))).mul(mix(vec3(1.0), vec3(0.62, 0.8, 1.1), smoothstep(0.1, 0.5, wet))).toConst();
            // (a square of noise comes round again every few metres: it is laid with a slow shift, which bends the rows and leaves
            // each bush its shape. A shift that changes from one bush to the next would draw them out into worms: so only the broadest
            // part of the noise is read for it.)
            const pushed = xz.add(texture(noiseTex, xz.div(190.0)).level(4.5).rb.sub(0.5).mul(46.0)).toConst(), old = smoothstep(0.5, 0.7, nb.g.mul(0.5).add(nm.a.mul(0.5))).toConst();
            const roof = float(0).toVar(), paint = vec3(0).toVar(), open = float(1).toVar(), face = vec3(0, 1, 0).toVar();
            If(grainAt(9).lessThan(far), () => {
                // from the height of the map: crowns
                const round = (at, size) => texture(noiseTex, at.div(size)).level(clamp(log2(span.div(size)), 0.0, 7.0)).a;
                const own = pushed.add(vec2(nm.r, nm.b).sub(0.5).mul(9.0)).toConst(), dome = (off) => { const at = own.add(off).toConst(); return max(round(at, 29.0).mul(mix(0.95, 0.6, old)), round(vec2(at.x.mul(0.8).sub(at.y.mul(0.6)), at.x.mul(0.6).add(at.y.mul(0.8))), 67.0).mul(mix(0.72, 1.1, old))); };
                const top = dome(vec2(0.0)).toConst(), lean = vec2(dome(vec2(1.3, 0.0)), dome(vec2(0.0, 1.3))).sub(top).mul(-2.8).toConst(), up = normalize(vec3(lean.x, 1.0, lean.y)).toConst();
                const sunny = smoothstep(0.25, 1.0, sunDir ? dot(up, vec3(sunDir.x, sunDir.y, sunDir.z)) : up.y).mul(smoothstep(0.3, 0.75, top)).toConst(), sparse = float(1).sub(under(shaded)).toConst();
                paint.assign(leaf.mul(mix(mix(0.3, 0.75, sparse), mix(1.9, 1.35, sparse), sunny))); open.assign(mix(0.5, 1.0, smoothstep(0.2, 0.7, top))); face.assign(up); roof.assign(wood);
            }).Else(() => {
                // Nearer than that one looks across the slope and not down on it, and whatever is painted flat out here, however softly,
                // is drawn out into strokes. So the floor keeps the grain of its own litter, only greener where moss and
                // seedlings have it, and what is on it stands up: shrubs, and ferns between them, each with its light side and its shade.
                const lum = dot(col, vec3(0.3, 0.59, 0.11)).toConst(), thick = nm.r.mul(0.45).add(nb.a.mul(0.25)).add(ns.g.mul(0.3)).toConst(), lit = mix(1.0, 1.75, stand).toConst();
                // (the more level the eye is with them, the less of a bush a dome of paint can be: there they sink back into the floor)
                const above = smoothstep(0.08, 0.34, dot(P.sub(cameraPosition), lie).negate().div(dist)).toConst();
                const moss = smoothstep(0.32, 0.54, ns.b.mul(0.5).add(nf.r.mul(0.3)).add(nm.b.mul(0.2))).toConst(), grain = clamp(lum.div(0.045), 0.45, 1.9).toConst();
                paint.assign(mix(vec3(0.046, 0.039, 0.017), vec3(0.036, 0.054, 0.012), moss).mul(grain).mul(lit)); roof.assign(wood.mul(0.8));
                face.assign(n);
                if (sunDir && FULL) If(wood.greaterThan(0.04), () => {
                    const T = standing({ at: xz, way: P.sub(cameraPosition).div(dist).toConst(), lean: vec2(n0.x, n0.z).div(max(n0.y, 0.35)).negate().toConst(), sun: sunDir, px: across, rag: nf.rg.sub(0.5).mul(2.6).toConst(), layers: [
                        { side: 3.7, r: [0.13, 0.4], tall: 0.85, turned: 0.5, many: wood.mul(smoothstep(0.4, 0.6, thick).mul(0.7).add(0.25)), ragged: 0.8, blades: 13 },
                        { side: 1.6, r: [0.16, 0.42], tall: 0.75, turned: 2.0, many: wood.mul(smoothstep(0.34, 0.56, thick).mul(0.7).add(0.4)), ragged: 0.9, blades: 9 },
                    ] });
                    const own = fract(T.id.mul(7.13)).toConst(), k = T.on.mul(mix(0.45, 1.0, above)).toConst();
                    paint.assign(mix(paint, leaf.mul(mix(vec3(0.85, 0.8, 1.6), vec3(1.15, 1.02, 2.2), own)).mul(mix(0.5, 1.15, smoothstep(0.0, 0.75, T.top))).mul(T.blade.mul(0.6).add(0.7)).mul(lit), k));
                    roof.assign(max(roof, k)); open.assign(mix(1.0, mix(0.6, 1.0, T.top), k)); face.assign(normalize(mix(n, T.n, k.mul(0.6))));
                    shade0.mulAssign(mix(1.0, T.shade, wood.mul(0.8)));
                });
                // (a phone has no time to look for them one by one: there they are clumps in the litter, green where a noise is high and dark on the side
                // away from the light, small enough that they are not drawn out)
                else if (sunDir) {
                    const at = (o) => texture(noiseTex, xz.add(o).div(8.7)).level(clamp(log2(span.div(8.7)), 0.0, 3.0)).a, c = at(vec2(0.0)).toConst(), k = smoothstep(0.47, 0.56, c.add(thick.sub(0.5).mul(0.5)));
                    paint.assign(mix(paint, leaf.mul(vec3(1.0, 0.94, 1.8)).mul(clamp(c.sub(at(vec2(sunDir.x, sunDir.z).mul(0.45))).mul(5.0).add(0.95), 0.45, 1.45)).mul(nf.g.mul(0.7).add(0.65)).mul(lit), k.mul(0.72)));
                }
            });
            col.assign(mix(col, paint, roof)); ao.assign(mix(ao, open, roof)); rough.assign(mix(rough, 0.95, roof)); hgt.assign(mix(hgt, 0.5, roof));
            n.assign(normalize(mix(n, face, roof.mul(0.8))));
        });
        const cav = mix(0.72, 1.06, smoothstep(0.08, 0.6, hgt));
        col.mulAssign(cav);
        // (The sun's shadow is cast by the sides of things that look away from it, so in a notch of a wall that looks away
        // as a whole the light would come through the rock: there only what lies open to the sky is let have any.)
        const lee = cliff && sunDir ? mix(smoothstep(-0.32, -0.08, dot(lie, vec3(sunDir.x, sunDir.y, sunDir.z)))
            .mul(smoothstep(-0.65, -0.4, dot(normalize(cliff.out.add(1e-5)), vec2(sunDir.x, sunDir.z).normalize())).max(float(1).sub(carved))), 1.0, smoothstep(0.35, 0.7, n0.y)) : float(1);
        return mat4(vec4(col, rough), vec4(n, ao.mul(A.a)), vec4(hot, hgt, stone, mix(shade0, 1.0, stone).mul(lee)), vec4(0));
    })().toVar('gSurface');
    const c0 = core.element(0), c1 = core.element(1), c2 = core.element(2);

    mat.colorNode = c0.rgb;
    mat.roughnessNode = clamp(c0.a, 0.08, 1.0);
    mat.metalnessNode = float(0);
    // (the inside of a cliff's skin is only ever seen through a crack, and is as dark as one)
    // (but where it runs out over the slope it is the slope, from whichever side it is seen: over a brow one looks at
    // the back of what lies beyond it)
    const inner = cliff ? select(frontFacing, float(0), step(0.5, cliff.carved)) : null;
    mat.normalNode = cliff ? c1.xyz.transformDirection(cameraViewMatrix).mul(float(1).sub(inner.mul(2.0))) : c1.xyz.transformDirection(cameraViewMatrix);
    mat.aoNode = cliff ? c1.w.mul(mix(1.0, 0.25, inner)) : c1.w;
    if (sunDir) mat.receivedShadowNode = Fn(([lit]) => lit.mul(c2.w));
    mat.envMapIntensity = 1;
    matte(mat, c0.a);
    // A lake of lava lights the wall it stands against, and where the two touch the stone itself is hot, in its
    // cracks first (uLava.x: the lake's level, .y: how fiercely it burns; set by whoever owns the lake).
    {
        const away = vec2(VOLCANO.x, VOLCANO.z).sub(positionWorld.xz), over = positionWorld.y.sub(uLava.x), inside = smoothstep(72.0, 60.0, length(away));
        // (Fiercely a stride above it, and hardly at all a few strides higher: most of the lake wears a skin, and what shines is
        // the seam along the wall. It shines on what looks at it: a wall that faces the lake, the underside of a ledge, never its top.)
        // (unevenly: there is more open melt under one stretch of the wall than under the next)
        const lit = texture(noiseTex, positionWorld.xz.mul(0.0173)).g, open = smoothstep(0.62, 0.36, lit), high = texture(noiseTex, positionWorld.xz.mul(0.083)).g.mul(1.3).add(0.1);
        const looks = clamp(dot(c1.xz, normalize(away)).mul(0.75).sub(c1.y.mul(0.55)).add(0.25), 0.0, 1.0);
        const glow = exp(max(over, 0.0).div(-1.8)).mul(open.mul(0.85).add(0.15)).add(exp(max(over, 0.0).div(-8.0)).mul(open.mul(0.22).add(0.03))).mul(looks).mul(inside), touch = smoothstep(high, 0.0, over).mul(inside).mul(smoothstep(0.62, 0.1, c2.y)).mul(open).mul(0.6);
        mat.emissiveNode = vec3(1.0, 0.24, 0.04).mul(c0.rgb.add(0.006).mul(glow).mul(smoothstep(0.75, 0.25, c2.y).mul(1.3).add(0.35)).mul(6.5).add(touch.mul(touch).mul(0.35)).add(exp(max(over, 0.0).div(-4.5)).mul(inside).mul(c1.y.mul(-0.5).add(0.7)).mul(open.mul(1.5).add(0.25)).mul(0.036))).mul(c2.x).mul(uLava.y);
    }
}
