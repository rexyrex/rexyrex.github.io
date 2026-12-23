// Ground cover: the low green that grows on everything not trodden bare. Young
// fern fronds and the narrow blades of rushes and horsetails (grass had barely
// appeared), by the hundred thousand.
//
// None of it is placed. One square of blades and fronds is kept wrapped round
// the camera, like a tablecloth that follows it, and each plant finds out in the
// vertex shader where it has landed: how high the ground is there, whether it
// is soil or sand or rock or a path, whether a stone stands on it (footprint.js). So the whole
// island is covered and only the part in front of the lens is ever drawn.
//
// The way of making a plant from nothing but its index (a ribbon bent along an
// arc, its outline cut analytically, no texture) and of thinning a field with
// distance by drawing fewer, wider plants is Noniv's Abyssal Garden kelp (MIT).
//
// Where the scanned plants have been loaded (plants.js) the same cloth is laid with real clumps instead: three
// cloths, a small one of whole clumps round the lens, a wider one of light ones beyond it, and a wide thin one of
// broad tufts that carries the green on to where a tuft is a pixel or two. Where it is thick is sward.js's to say.
import * as THREE from 'three/webgpu';
import {
    Fn, attribute, uniform, texture, vec2, vec3, vec4, float, int, mix, max, min, abs, clamp, normalize, dot, pow, sin, cos, length, fract, floor, step, saturate,
    positionGeometry, cameraViewMatrix, varying, fwidth, screenCoordinate,
} from 'three/tsl';
import { smoothstep, time, grain } from './tsl.js';
import { timeWas, tellStep } from './breeze.js';
import { mulberry32 } from './noise.js';
import { LeafMaterial, qrot } from './grove.js';
import { sward, WIDE, SMALL } from './sward.js';
import { trodden } from './tread.js';

export function createCover({ grove = null, island, quality, atmosphere, terrain, noiseTex, footprints }) {
    const group = new THREE.Group(); group.name = 'cover';
    const amount = quality.blades;
    if (!amount) return { group, update() {}, stats: { blades: 0 } };
    if (grove) return clumps({ grove, group, amount, island, quality, terrain, noiseTex, footprints });

    const B = amount >= 0.6 ? 46 : 36;               // side of the square that follows the camera
    const COUNT = Math.round(250000 * amount * (B * B) / (46 * 46));
    const ROWS = amount >= 0.6 ? 4 : amount >= 0.25 ? 3 : 2;

    // ---- one ribbon: `ROWS` segments, x = which edge (-1, 1), y = how far up (0..1)
    const geo = new THREE.InstancedBufferGeometry();
    {
        const pos = [], idx = [];
        for (let r = 0; r <= ROWS; r++) { pos.push(-1, r / ROWS, 0, 1, r / ROWS, 0); }
        for (let r = 0; r < ROWS; r++) { const a = r * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
        geo.setIndex(idx);
        const rnd = mulberry32(60606), seed = new Float32Array(COUNT * 4);
        for (let i = 0; i < COUNT * 4; i++) seed[i] = rnd();
        geo.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 4));
        geo.instanceCount = COUNT;
        geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    }

    const uEye = uniform(new THREE.Vector3()), uMid = uniform(new THREE.Vector2());
    const windDir = vec2(0.92, 0.39);
    const s = attribute('seed', 'vec4');
    const side = positionGeometry.x, v = positionGeometry.y;

    // everything a plant learns about its spot, once per vertex
    const plant = () => {
        // where this plant has landed in the square round the camera
        const w = uMid.add(fract(s.xy.sub(uMid.div(B)).add(0.5)).sub(0.5).mul(B));
        const h = terrain.groundHeight(w);
        const A = texture(terrain.infoA, terrain.infoUV(w)).level(0), Bi = texture(terrain.infoB, terrain.infoUV(w)).level(0);
        const nx = A.r.mul(2).sub(1), nz = A.g.mul(2).sub(1), slope = float(1).sub(max(float(1).sub(nx.mul(nx)).sub(nz.mul(nz)), 0.0).sqrt());
        const veg = A.b, volcanic = Bi.r, strata = Bi.g, trail = Bi.b, wet = Bi.a;
        const patch = texture(noiseTex, w.mul(1 / 9.5)).level(0).r, fine = texture(noiseTex, w.mul(1 / 2.3)).level(0).g;
        // soil grows it; sand, ash, bare rock, a beaten path and a steep bank do not
        // (the beach is wherever the terrain paints sand: the same rule as its shader)
        const coast = smoothstep(540.0, 700.0, length(w.mul(vec2(0.93, 1.04))));
        const sand = float(1).sub(smoothstep(2.6, 5.8, h.add(texture(noiseTex, w.mul(1 / 190)).level(0).r.sub(0.5).mul(2.2)))).mul(float(1).sub(strata.mul(0.6))).mul(coast);
        const soil = smoothstep(0.02, 0.3, veg.add(patch.sub(0.5).mul(0.24))).mul(0.5).add(0.5)
            .mul(float(1).sub(trail.mul(0.97))).mul(float(1).sub(strata.mul(0.62))).mul(float(1).sub(smoothstep(0.25, 0.7, volcanic)))
            .mul(smoothstep(0.42, 0.2, slope)).mul(smoothstep(0.25, 0.9, h)).mul(float(1).sub(sand.mul(0.985)));
        // it comes in drifts, with bare earth between
        const drift = smoothstep(0.3, 0.56, patch.mul(0.7).add(fine.mul(0.3)));
        // nothing grows through a stone
        const taken = footprints.at(w, true).r;
        const grow = soil.mul(drift.mul(0.86).add(0.14)).mul(float(1).sub(smoothstep(0.15, 0.4, taken)));
        // further off there are fewer, and each is wider: the field keeps its weight and loses its cost
        const d = length(vec3(w.x, h, w.y).sub(uEye));
        const thin = smoothstep(B * 0.14, B * 0.8, d);
        const alive = step(s.z, grow);
        // The field ends in a circle round the middle of its square (so all of the square is used, and it
        // reaches twice as far ahead of the lens as behind it), and nothing in it changes size to come or go:
        // a plant dissolves, at the rim, right under the lens, and when it is one of those thinned away.
        // (and all of it, as the lens climbs away: the whole field has dissolved before it stops being drawn)
        const fade = smoothstep(B * 0.5, B * 0.41, length(w.sub(uMid))).mul(smoothstep(0.5, 1.6, d)).mul(saturate(s.w.sub(thin.mul(0.86)).mul(14.0))).mul(smoothstep(B * 0.5, B * 0.34, uEye.y.sub(h)));
        // by fresh water it stands tall (rushes); under trees and on dry ground it stays low
        const kind = step(0.62, fract(s.z.mul(31.7)));        // 0 blade, 1 frond
        const tall = mix(0.13, 0.5, pow(fract(s.w.mul(17.3)), 2.0)).mul(veg.mul(0.55).add(0.6)).mul(wet.mul(float(1).sub(kind)).mul(1.5).add(1.0)).mul(drift.mul(0.5).add(0.6)).mul(mix(1.0, 0.72, kind));
        return { w, h, grow, thin, alive, fade, kind, tall, wet, veg, patch, d, dry: strata };
    };

    const P = plant();
    const vAlive = varying(P.alive.mul(P.fade)), vKind = varying(P.kind), vPatch = varying(P.patch), vWet = varying(P.wet), vDry = varying(P.dry);
    const yaw = s.x.mul(40.0).add(s.y.mul(17.0));
    const dir = vec2(cos(yaw), sin(yaw));

    const mat = new THREE.MeshSSSNodeMaterial({ side: THREE.DoubleSide });
    mat.positionNode = Fn(() => {
        const H = P.tall.mul(P.alive).mul(step(0.004, P.fade));          // (gone entirely: folded to a point, no pixels)
        // a blade is a hand wide at most; a frond is a third as wide as it is long
        const wide = mix(mix(0.012, 0.022, fract(s.x.mul(91.0))), P.tall.mul(0.36), P.kind).mul(P.thin.mul(1.6).add(1.0));
        // the wind arrives in waves that cross the field, and every plant nods a little out of step
        const gust = texture(noiseTex, P.w.mul(1 / 120).add(windDir.mul(time.mul(0.025)))).level(0).r;
        const wave = sin(dot(P.w, windDir).mul(0.42).sub(time.mul(1.7)).add(s.y.mul(2.4))).mul(0.5).add(0.5);
        const blow = gust.mul(1.4).add(0.12).mul(wave.mul(0.75).add(0.25)).mul(0.5);
        const arch = mix(0.25, 0.85, fract(s.y.mul(53.0))).mul(mix(1.0, 1.25, P.kind));
        const out = dir.mul(arch).add(windDir.mul(blow)).mul(v.mul(v)).mul(H);
        const up = H.mul(v).mul(float(1).sub(arch.add(blow).mul(0.3).mul(v)));
        // the outline is cut in the fragment shader; a blade also tapers here, to save the pixels
        const taper = mix(pow(float(1).sub(v), 0.6).mul(0.85).add(0.15), 1.0, P.kind);
        const across = vec2(dir.y.negate(), dir.x).mul(side).mul(wide).mul(taper);
        return vec3(P.w.x.add(out.x).add(across.x), P.h.sub(0.04).add(up), P.w.y.add(out.y).add(across.y));
    })();

    // the outline: a blade runs to a point, a frond is a comb of pinnae, widest a third of the way up
    const outline = Fn(() => {
        const u = abs(side);
        const blade = float(1).sub(u);
        const prof = pow(max(sin(pow(v.mul(0.94).add(0.06), 0.62).mul(3.14159)), 0.0), 0.8);
        const pinna = abs(fract(v.mul(13.0).add(s.x.mul(7.0))).sub(0.5)).mul(2.0);
        const frond = prof.mul(mix(0.34, 1.0, pow(float(1).sub(pinna), 0.7))).sub(u);
        return mix(blade, frond, vKind);
    })();
    const edge = fwidth(outline).mul(0.75).add(1e-4);
    const alpha = saturate(outline.div(edge).add(0.5));
    mat.opacityNode = alpha;
    // (the same screen pattern the trees dissolve with)
    const grainN = grain();
    if (quality.taa) mat.maskNode = alpha.greaterThan(grainN).and(vAlive.greaterThan(grainN)); else if (quality.msaa > 1) { mat.alphaToCoverage = true; mat.maskNode = alpha.greaterThan(0.02).and(vAlive.greaterThan(grainN)); } else mat.maskNode = outline.greaterThan(0.0).and(vAlive.greaterThan(grainN));

    const tint = Fn(() => {
        const hue = fract(s.y.mul(7.0).add(s.z.mul(3.0)));
        // olive in the open and when dry, deep green in the damp and the shade
        const young = mix(vec3(0.085, 0.16, 0.022), vec3(0.2, 0.24, 0.045), hue.mul(0.6).add(vPatch.mul(0.4)));
        const deep = mix(vec3(0.03, 0.085, 0.022), vec3(0.06, 0.15, 0.03), hue);
        const c = mix(young, deep, saturate(vWet.mul(0.8).add(vKind.mul(0.55)))).toVar();
        // on the dry mesas it has gone to straw
        c.assign(mix(c, mix(vec3(0.3, 0.24, 0.085), vec3(0.42, 0.34, 0.13), hue), vDry.mul(0.85)));
        // a midrib on the frond, a paler keel on the blade, tips a little sere
        c.mulAssign(mix(1.0, 1.35, smoothstep(0.14, 0.0, abs(side)).mul(vKind)));
        c.assign(mix(c, vec3(0.26, 0.21, 0.07), smoothstep(0.7, 1.0, v).mul(hue).mul(0.35).mul(float(1).sub(vKind))));
        return c;
    })();
    // dark at the root where the others crowd it, bright where it stands clear
    const occl = mix(0.3, 1.0, smoothstep(0.0, 0.75, v));
    mat.colorNode = vec4(tint.mul(mix(occl, 1.0, 0.2)), 1);
    mat.aoNode = occl;
    mat.roughnessNode = mix(float(0.5), float(0.78), vKind);
    mat.specularIntensity = 0.5;
    mat.metalnessNode = float(0);
    // lit as a field, not as a hundred thousand facets: mostly the sky above it, a little its own lean
    mat.normalNode = normalize(vec3(dir.x.mul(0.22).add(dir.y.negate().mul(side).mul(0.28)), 1.0, dir.y.mul(0.22).add(dir.x.mul(side).mul(0.28)))).transformDirection(cameraViewMatrix);
    // held up against the sun it glows
    mat.thicknessColorNode = tint.mul(vec3(1.25, 1.35, 0.5)).mul(occl);
    mat.thicknessDistortionNode = float(0.4);
    mat.thicknessAmbientNode = float(0.0);
    mat.thicknessAttenuationNode = float(1.0);
    mat.thicknessPowerNode = float(3.0);
    mat.thicknessScaleNode = float(1.5);
    mat.envMapIntensity = 0.8;

    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
    mesh.name = 'cover';
    group.add(mesh);

    const fwd = new THREE.Vector3();
    const update = (camera) => {
        const e = camera.position;
        uEye.value.copy(e);
        // the square sits ahead of the lens, where it can be seen
        camera.getWorldDirection(fwd); const fl = Math.hypot(fwd.x, fwd.z) || 1;
        uMid.value.set(e.x + (fwd.x / fl) * B * 0.36, e.z + (fwd.z / fl) * B * 0.36);
        // from higher than its own reach there is nothing of it to see, and no reason to plant it
        mesh.visible = e.y - Math.max(0, island.heightAt(e.x, e.z)) < B * 0.8;
    };

    return { group, update, material: mat, stats: { blades: COUNT, tris: COUNT * ROWS * 2 } };
}

// ---- the scanned cover -----------------------------------------------------------
// each cloth: its side in metres, and what grows in it: which weight of the plant, how many to the square metre,
// smallest and largest, how much it wants shade, and how much broader than it is tall it is made
const CLOTHS = {
    ultra: [
        [18, [['grass1', 1, 2.3, 0.75, 1.7, 0, 1.1], ['grass2', 1, 1.3, 0.7, 1.5, 0, 1.1], ['grass3', 1, 7, 0.45, 1.05, 0], ['grass4', 1, 18, 0.75, 1.6, 0, 1.25], ['tuft0', 0, 3.9, 0.35, 0.95, 0], ['dock1', 1, 1.6, 0.6, 1.3, 0.35], ['sword0', 1, 1.1, 0.5, 1.1, 0.8], ['herb1', 1, 0.7, 0.35, 0.8, 0.5], ['moss', 1, 3.4, 0.14, 0.62, 1], ['litter0', 0, 0.9, 0.4, 1.2, 1], ['litter1', 0, 0.9, 0.4, 1.2, 1]]],
        [54, [['tuft0', 1, 5, 0.5, 1.25, 0], ['tuft1', 1, 1.6, 0.5, 1.2, 0], ['grass3', 2, 5, 0.7, 1.35, 0, 1.1], ['grass4', 2, 9, 0.9, 1.8, 0, 1.2], ['dock1', 2, 0.8, 0.8, 1.6, 0.35], ['sword0', 2, 0.9, 0.6, 1.3, 0.8], ['litter0', 1, 0.4, 0.7, 1.5, 1]]],
        [150, [['tuft0', 1, 3.6, 0.8, 1.7, 0, 1.15]]],
    ],
    // (a phone's picture is small: a blade as slender as it should be would be thinner than one of its pixels. And of the
    // clumps with the fewest blades each blade is a broad stroke of paint: what stands close is pictures of tufts, cut into
    // blades, and between them a few clumps that have all of theirs)
    // (no single broad leaves between the blades here, and no fronds but close by: on a phone they are smudges)
    medium: [
        [16, [['tuft0', 0, 10.5, 0.45, 1.2, 0, 0.9], ['tuft1', 0, 3.4, 0.5, 1.15, 0, 0.9], ['grass3', 1, 3.2, 0.55, 1.1, 0, 1.0], ['grass4', 1, 5, 0.8, 1.6, 0, 1.0], ['sword0', 1, 1.2, 0.6, 1.3, 0.8], ['litter0', 1, 0.6, 0.5, 1.2, 1]]],
        [44, [['tuft0', 1, 10, 0.5, 1.0, 0, 0.8], ['tuft1', 1, 2.6, 0.5, 1.0, 0, 0.8], ['grass4', 2, 6.5, 1.1, 2.0, 0, 1.15]]],
        [120, [['tuft0', 1, 3.4, 0.8, 1.6, 0], ['tuft1', 1, 0.9, 0.8, 1.4, 0]]],
    ],
};
const SIDE = 8;                 // every cloth is cut into so many squares a side, and only those in view are drawn

function clumps({ grove, group, amount, island, quality, terrain, noiseTex, footprints }) {
    const uEye = uniform(new THREE.Vector3()), windDir = vec2(0.92, 0.39), many = amount >= 0.9 ? 1 : amount >= 0.6 ? 0.8 : 1;
    const s = attribute('seed', 'vec4'), aux = attribute('aux', 'vec4'), frame = attribute('frame', 'vec4');
    const stats = { blades: 0, tris: 0 }, cloths = [];
    // Beside a stone it is a little taller; but what is cut into the stones has to stay readable, so where every
    // tuft is drawn larger than life (the phones) it is shorter there instead.
    const LEE = amount >= 0.6 ? 0.1 : -0.42;
    // (How steeply one may look down on a tuft that is a picture before it gives way. On the phones most of the turf
    // is such pictures, at half the size: they stay longer, and are read a size sharper, or the blades run into lumps.)
    const LOOK = amount >= 0.6 ? 0.46 : 0.64, FINER = amount >= 0.6 ? 0 : 1.3;
    // (a cloth is taken up as the lens climbs away from it: how much of it is still down, seen from this high. From
    // higher than the highest place anyone stands a tuft is a pixel, and the ground is painted with its own)
    const gone = (B) => Math.min(B * 0.62, 26), down = (B, h) => smoothstep(gone(B), gone(B) * 0.66, uEye.y.sub(h));

    const material = (B, uMid, inner, uKind, uWide, uDry, card, tallest) => {
        const m = new LeafMaterial({ side: THREE.DoubleSide });
        const lo = uKind.x, hi = uKind.y, shade = uKind.z, flat = uKind.w;
        const w = uMid.add(fract(s.xy.sub(uMid.div(B)).add(0.5)).sub(0.5).mul(B));
        const h = terrain.groundHeight(w), A = texture(terrain.infoA, terrain.infoUV(w)).level(0), Bi = texture(terrain.infoB, terrain.infoUV(w)).level(0);
        const nx = A.r.mul(2).sub(1), nz = A.g.mul(2).sub(1), ny = max(float(1).sub(nx.mul(nx)).sub(nz.mul(nz)), 0.05).sqrt(), slope = float(1).sub(ny);
        const veg = A.b, volcanic = Bi.r, strata = Bi.g, trail = Bi.b, wet = Bi.a;
        const wide = texture(noiseTex, w.div(WIDE)).level(0), small = texture(noiseTex, w.div(SMALL)).level(0), fine = texture(noiseTex, w.div(1.9)).level(0);
        // (the beach is wherever the terrain paints sand: the same rule as its shader)
        const coast = smoothstep(540.0, 700.0, length(w.mul(vec2(0.93, 1.04))));
        const sand = float(1).sub(smoothstep(2.6, 5.8, h.add(texture(noiseTex, w.mul(1 / 190)).level(0).r.sub(0.5).mul(2.2)))).mul(float(1).sub(strata.mul(0.6))).mul(coast);
        // (out on the stacks the salt wind keeps it as short and dry as on sand: no fern hangs over an edge there)
        const salt = smoothstep(722.0, 752.0, length(w.mul(vec2(0.93, 1.04)))).mul(smoothstep(8.0, 12.0, h)), arid = max(max(strata, sand), salt);
        // (a patch thins out over a metre or more, blade by blade: the ground under it has its edge further in)
        const g = sward({ veg, strata, volcanic, trail, slope, h, sand, wide, small, blur: float(0.072) }), foot = footprints.at(w, true);
        // it grows long beside a stone, where nothing treads and the rain runs off
        const lee = smoothstep(0.12, 0.6, foot.g).mul(float(1).sub(g.lush.mul(0.6)));
        // thick within a patch, thinning over its last half metre; between the patches a tuft here and there
        // and where it has died back, dry ones, wide apart
        const thick = max(max(g.patch.mul(smoothstep(0.3, 0.5, fine.g).mul(0.6).add(0.4)), lee.mul(0.75)), g.fringe.mul(smoothstep(0.42, 0.6, fine.r)).mul(0.3));
        // on the bare beds of the mesas it stands along the cracks, where the rain leaves a little earth, and nowhere else
        const crack = mix(1.0, max(smoothstep(0.6, 0.78, small.b.mul(0.6).add(wide.b.mul(0.4))).mul(1.5), lee), smoothstep(0.1, 0.5, strata));
        const under = smoothstep(0.4, 0.6, small.b.mul(0.65).add(fine.g.mul(0.35))).mul(g.lush.mul(0.75).add(0.25));
        // (moss and fallen leaves keep to the shade and the lee of stones: on open trodden earth they dry up and blow away)
        const want = mix(thick.mul(0.975).add(0.025), under, shade).mul(mix(1.0, max(g.lush, lee).mul(smoothstep(0.35, 0.05, arid)), flat)).mul(mix(1.0, smoothstep(0.5, 0.1, arid), step(0.3, shade))), grow = g.soil.mul(want).mul(crack).mul(float(1).sub(smoothstep(0.15, 0.4, foot.r)));
        const d = length(vec3(w.x, h, w.y).sub(uEye)), r = length(w.sub(uMid));
        let on = smoothstep(B * 0.5, B * 0.4, r).mul(smoothstep(0.55, 1.5, d)).mul(down(B, h));
        // (a picture of grass from the side is no use to who looks down on it, or where it stands alone on bare rock)
        if (card) on = on.mul(smoothstep(LOOK, LOOK - 0.18, uEye.y.sub(h).div(d))).mul(smoothstep(0.3, 0.08, strata)).mul(smoothstep(0.3, 0.05, max(sand, salt))).mul(smoothstep(0.0, 0.25, g.patch));
        // (a wider cloth has a hole where the one inside it lies, for as long as that one lies there)
        if (inner) { const [im, ib] = inner; on = on.mul(float(1).sub(smoothstep(ib * 0.46, ib * 0.36, length(w.sub(im))).mul(down(ib, h)))); }
        // (Each goes at a moment of its own, and quickly. Where one cloth takes over from the next a visitor may stand for
        // minutes, and if all that grows there were half gone, it would be a ring of ghosts: a leaf one sees the stone through.)
        const turn = fract(s.w.mul(53.1)).mul(0.8).toConst(); on = smoothstep(turn, turn.add(0.2), on);
        const alive = step(s.z, grow).mul(step(0.004, on)), at = varying(vec4(on, dot(positionGeometry, qrot(frame, vec3(1, 0, 0))), positionGeometry.y.div(tallest), s.w)), vOn = at.x;
        // a clump at the edge of its patch is a small one
        const size = mix(lo, hi, fract(s.w.mul(17.3)).mul(0.55).add(saturate(grow.sub(s.z).mul(1.6)).mul(0.45))).mul(wet.mul(0.5).add(lee.mul(LEE)).mul(float(1).sub(flat)).add(1)).mul(mix(1.0, 0.62, salt)), step1 = trodden(w, fract(s.w.mul(53.7)));
        // No meadow is of one height or one green. It stands knee-high here and is grazed short there; and in drifts, and
        // here and there on its own, a clump has gone to seed and dried, from the tips down.
        const hue = fract(s.y.mul(37).add(s.z.mul(3))), drift = smoothstep(0.38, 0.62, wide.g.mul(0.55).add(small.a.mul(0.45))), many = mix(0.1, 0.5, drift);
        const sere = max(smoothstep(many, many.mul(0.55), fract(hue.mul(7.3).add(s.x.mul(3.1)))), max(smoothstep(0.05, 0.6, strata).mul(0.85), g.fringe.mul(0.75))).mul(uDry);
        const rise = mix(1.0, mix(0.6, 1.3, smoothstep(0.34, 0.66, fine.r.mul(0.45).add(small.g.mul(0.55)))).mul(sere.mul(0.22).add(1.0)), uDry);
        const yaw = s.w.mul(61.7).add(s.z.mul(23)), c = cos(yaw), n = sin(yaw), rot = (v) => vec3(v.x.mul(c).add(v.z.mul(n)), v.y, v.z.mul(c).sub(v.x.mul(n)));
        const stand = (when) => Fn(() => {
            const p = rot(positionGeometry.mul(vec3(uWide, mix(float(rise).mul(step1.keep), rise, flat), uWide)).mul(size)), gust = texture(noiseTex, w.mul(1 / 120).add(windDir.mul(time.mul(0.025)))).level(0).r;
            const wave = sin(dot(w, windDir).mul(0.42).sub(when.mul(1.5)).add(s.y.mul(2.4))).mul(0.5).add(0.5), blow = gust.mul(1.3).add(0.1).mul(wave.mul(0.75).add(0.25)).mul(p.y.max(0)).mul(p.y.max(0)).mul(0.55).mul(float(1).sub(flat));
            // (it stands upright, on ground that slopes)
            const lift = nx.mul(p.x).add(nz.mul(p.z)).div(ny).negate();
            const lean = step1.push.mul(p.y.max(0)).mul(1.3);            // (trodden down beside a foot it lies away from it)
            return vec3(w.x.add(p.x).add(windDir.x.mul(blow)).add(lean.x), h.add(p.y).add(lift).sub(mix(0.025, -0.012, flat)), w.y.add(p.z).add(windDir.y.mul(blow)).add(lean.y)).mul(alive).add(vec3(w.x, h, w.y).mul(float(1).sub(alive)));
        })();
        m.positionNode = stand(time); if (quality.taa) tellStep(m, stand(timeWas), m.positionNode);
        // (each kind of grass keeps to a few square metres of its own: a cold blue-green one here, next to it one like hay)
        const fresh = mix(vec3(0.86, 0.9, 1.12), vec3(1.34, 1.07, 0.84), smoothstep(0.16, 0.84, hue.mul(0.35).add(small.g.mul(0.5)).add(wide.b.sub(0.5).mul(1.1)).add(0.08).sub(wet.mul(0.4)))), tip = positionGeometry.y.div(tallest).max(0).mul(0.45).add(sere.mul(0.75)).min(1);
        const tint = varying(mix(fresh, vec3(2.0, 1.22, 1.75), tip.mul(max(sere, 0.3)).mul(uDry)).mul(fract(s.x.mul(91)).mul(0.5).add(0.76)).mul(step1.light));
        // Lit as a field and not as a hundred thousand facets: mostly the sky above it, a little its own lean. (Between the
        // clumps, down where they root, next to nothing arrives; their ends stand in the light, and it comes through them.)
        const seen = grove.dress(m, { N: varying(rot(qrot(frame, vec3(0, 0, 1)))), T: varying(rot(qrot(frame, vec3(1, 0, 0)))), C: varying(vec3(nx, ny, nz).add(rot(attribute('crown', 'vec4').xyz).mul(0.35))), a: varying(vec4(card ? aux.x.mul(0.68).add(0.3) : aux.x.mul(0.84).add(0.15), aux.yzw)), depth: [0.3, 0.6, 0.6, 1.7], tint, dust: varying(max(smoothstep(0.05, 0.45, strata).mul(0.8), smoothstep(0.1, 0.7, max(sand, salt)).mul(0.62))), round: card ? 0.85 : 0.55, gloss: 0.5, finer: card ? FINER : 0, wash: mix(vec3(1), vec3(0.6, 0.64, 0.66), flat).mul(card ? vec3(0.8, 0.92, 0.95) : vec3(1)) });
        // Some way off the blades in a picture of a tuft run together, and what is left is a lump with one light on it.
        // So the picture is cut into blades again, each of its own height and coming to a point, some in the light and some
        // behind others. (Right under the lens, a centimetre wide; where that is less than a pixel, broader.)
        const near = B < 20, u = at.y.mul(near ? 98 : 46).add(at.z.mul(sin(at.w.mul(91)).mul(near ? 3.4 : 1.6))), lot = fract(sin(floor(u).mul(12.9898).add(at.w.mul(78.233))).mul(437.58));
        const blade = () => abs(fract(u).sub(0.5)).lessThan(float(1).sub(at.z.div(lot.mul(0.75).add(0.3))).mul(0.62));
        if (card) { const own = fract(lot.mul(7.13)).mul(near ? 0.95 : 0.7).add(near ? 0.5 : 0.65); m.colorNode = vec4(m.colorNode.rgb.mul(own), 1); m.through = m.through.mul(own); }
        m.maskNode = card ? seen.and(blade()).and(vOn.greaterThan(grain())) : seen.and(vOn.greaterThan(grain()));
        return m;
    };

    // The seeds are kept square by square. What is drawn is a copy of those whose square is in view.
    const rnd = mulberry32(60606), Q = SIDE * SIDE;
    const cloth = (B, kinds, inner) => {
        const uMid = uniform(new THREE.Vector2()), list = [];
        for (const [name, lod, per, lo, hi, shade, wide = 1] of kinds) {
            const plant = grove.plants[name]; if (!plant) continue; const src = plant.lods[lod].leaf || plant.lods[0].leaf; if (!src) continue;
            const each = Math.ceil(per * many * B * B / Q), n = each * Q, g = new THREE.InstancedBufferGeometry(), all = new Uint16Array(n * 4);
            for (let q = 0, o = 0; q < Q; q++) for (let i = 0; i < each; i++) { all[o++] = ((q % SIDE) + rnd()) / SIDE * 65535; all[o++] = (Math.floor(q / SIDE) + rnd()) / SIDE * 65535; all[o++] = rnd() * 65535; all[o++] = rnd() * 65535; }
            const seed = new THREE.InstancedBufferAttribute(all.slice(), 4, true);
            g.index = src.index; for (const k of Object.keys(src.attributes)) g.setAttribute(k, src.attributes[k]); g.setAttribute('seed', seed); g.instanceCount = n;
            const mesh = new THREE.Mesh(g, material(B, uMid, inner, uniform(new THREE.Vector4(lo, hi, shade, /moss|litter/.test(name) ? 1 : 0)), uniform(wide), float(/grass|sedge|tuft/.test(name) ? 1 : 0), /tuft/.test(name), plant.h)); mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.name = 'cover ' + name; group.add(mesh); list.push({ mesh, all, each, seed });
            stats.blades += n; stats.tris += n * src.index.count / 3;
        }
        cloths.push({ B, uMid, list, seen: new Uint8Array(Q).fill(1), now: new Uint8Array(Q) }); return [uMid, B];
    };
    let inner = null; for (const [B, kinds] of CLOTHS[amount >= 0.6 ? 'ultra' : 'medium']) inner = cloth(B, kinds, inner);

    const fwd = new THREE.Vector3(), pm = new THREE.Matrix4(), fr = new THREE.Frustum(), ball = new THREE.Sphere(), wrap = (v) => v - Math.floor(v);
    const update = (camera) => {
        const e = camera.position, up = e.y - Math.max(0, island.heightAt(e.x, e.z)); uEye.value.copy(e); camera.getWorldDirection(fwd); const fl = Math.hypot(fwd.x, fwd.z) || 1;
        pm.copy(camera.matrixWorld).invert().premultiply(camera.projectionMatrix); fr.setFromProjectionMatrix(pm, camera.coordinateSystem);
        for (const c of cloths) {
            const B = c.B, mx = e.x + (fwd.x / fl) * B * 0.34, mz = e.z + (fwd.z / fl) * B * 0.34, on = up < gone(B); c.uMid.value.set(mx, mz);
            if (!on) { for (const k of c.list) k.mesh.visible = false; continue; }
            // (a square that the cloth's edge runs through lies partly at one side of it and partly at the other)
            const half = B / SIDE / 2; let same = true, some = 0;
            for (let q = 0; q < Q; q++) {
                const ox = (wrap(((q % SIDE) + 0.5) / SIDE - mx / B + 0.5) - 0.5) * B, oz = (wrap((Math.floor(q / SIDE) + 0.5) / SIDE - mz / B + 0.5) - 0.5) * B; let v = 0;
                for (let a = 0; a < 2 && !v; a++) for (let b = 0; b < 2 && !v; b++) {
                    if ((a && Math.abs(ox) < B / 2 - half) || (b && Math.abs(oz) < B / 2 - half)) continue;
                    const x = a ? ox - Math.sign(ox) * B : ox, z = b ? oz - Math.sign(oz) * B : oz; if (Math.hypot(x, z) > B / 2 + half * 1.42) continue;
                    ball.center.set(mx + x, island.heightAt(mx + x, mz + z) + 0.3, mz + z); ball.radius = half * 1.7 + 1; if (fr.intersectsSphere(ball)) v = 1;
                }
                c.now[q] = v; some += v; if (v !== c.seen[q]) same = false;
            }
            for (const k of c.list) k.mesh.visible = some > 0;
            if (same || !some) continue;
            c.seen.set(c.now);
            for (const { mesh, all, each, seed } of c.list) {
                let o = 0; const run = each * 4; for (let q = 0; q < Q; q++) if (c.now[q]) { seed.array.set(all.subarray(q * run, (q + 1) * run), o); o += run; }
                mesh.geometry.instanceCount = o / 4; seed.clearUpdateRanges(); seed.addUpdateRange(0, o); seed.needsUpdate = true;
            }
        }
    };
    return { group, update, stats };
}
