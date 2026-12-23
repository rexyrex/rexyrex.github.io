// The animals as they come from the sculptor's bench (assets/animals/, made by make.mjs): a skin of quantised points
// and triangles in three finenesses, hung on bones, and the pictures painted for it. One half of the animal is stored;
// the other is its mirror image, made here. A file that is missing, slow or undecodable leaves that kind of animal the
// way fauna.js can build it by itself.
import * as THREE from 'three/webgpu';
import { texture, uv, uniform, vec2, vec3, float, normalize, sqrt, max, mix, length, cross, normalView, normalWorld, normalWorldGeometry, normalViewGeometry, normalGeometry, positionWorld, positionView, positionViewDirection, cameraViewMatrix, diffuseColor, tangentView, bitangentView, clamp, dFdx, dFdy, dot, min, pow } from 'three/tsl';
import { smoothstep } from './tsl.js';
import { movesOnBones } from './motion.js';
import { getFile } from './fetch.js';

const VERSION = 8;
const KINDS = ['rex', 'hadro', 'trike', 'sauropod'];

const inTime = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('late')), ms))]);
const bytes = async (url) => { const r = await getFile(url); if (!r.ok) throw new Error(r.status); return new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); };
const picture = async (url) => { const r = await getFile(url); if (!r.ok) throw new Error(r.status); return createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); };

// base: where the files are; fine: whole size, or half (phones). Resolves to { rex: { head, data, maps }, … }, without the ones that failed.
export async function loadBodies({ base, fine = true, ms = 25000 } = {}) {
    const out = {}; if (!base || typeof document === 'undefined' || typeof DecompressionStream === 'undefined' || typeof createImageBitmap === 'undefined') return out;
    const t = fine ? '' : '-half', q = '?v=' + VERSION;
    await Promise.all(KINDS.map(async (k) => {
        try {
            const [raw, colour, relief, surface] = await inTime(Promise.all([bytes(`${base}${k}${t}.body${q}`), ...['colour', 'relief', 'surface'].map((n) => picture(`${base}${k}-${n}${t}.webp${q}`))]), ms);
            const len = new DataView(raw.buffer).getUint32(0, true); out[k] = { head: JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + len))), data: raw.subarray(4 + len), maps: { colour, relief, surface } };
        } catch (e) { /* that animal is made the other way */ }
    }));
    return out;
}

// ---- points and triangles
const other = (n) => (n.endsWith('L') ? n.slice(0, -1) + 'R' : n);
function unpack({ head, data }) {
    const n = head.n; let o = 0;
    const r16 = (c) => { const a = new Uint16Array(c); let v = 0; for (let i = 0; i < c; i++) { const z = data[o + i] | (data[o + c + i] << 8); v = (v + ((z >> 1) ^ -(z & 1))) & 65535; a[i] = v; } o += c * 2; return a; };
    const r8 = (c) => { const a = new Uint8Array(c); let v = 0; for (let i = 0; i < c; i++) { v = (v + data[o + i]) & 255; a[i] = v; } o += c; return a; };
    const X = r16(n), Y = r16(n), Z = r16(n), U = r16(n), V = r16(n), nx = r8(n), ny = r8(n), ta = r8(n), bi = [r8(n), r8(n), r8(n), r8(n)], bw = [r8(n), r8(n), r8(n), r8(n)];
    // the bones, and for each its fellow on the other side
    const bones = []; for (const b of head.bones) bones.push({ name: b[0], parent: b[1], x: b[2], y: b[3], z: b[4], tip: b[5] });
    const twin = bones.map((b, i) => i); for (let i = 0, k = bones.length; i < k; i++) { const b = bones[i]; if (!b.name.endsWith('L')) continue; twin[i] = bones.length; bones.push({ name: other(b.name), parent: b.parent && other(b.parent), x: b.x, y: b.y, z: -b.z, tip: [b.tip[0], b.tip[1], -b.tip[2]] }); }
    const P = new Float32Array(n * 6), N = new Int8Array(n * 8), T = new Int8Array(n * 8), W = new Uint8Array(n * 8), B = new Uint8Array(n * 8), Q = new Uint16Array(n * 4), [lx, ly] = head.lo, un = head.unit;
    const s8 = (v) => (v << 24) >> 24;
    for (let i = 0; i < n; i++) {
        const j = i + n, z = Z[i] * un; P[i * 3] = P[j * 3] = X[i] * un + lx; P[i * 3 + 1] = P[j * 3 + 1] = Y[i] * un + ly; P[i * 3 + 2] = z; P[j * 3 + 2] = -z;
        let a = s8(nx[i]) / 127, b = s8(ny[i]) / 127, c = 1 - Math.abs(a) - Math.abs(b); if (c < 0) { const p = (1 - Math.abs(b)) * (a >= 0 ? 1 : -1), q = (1 - Math.abs(a)) * (b >= 0 ? 1 : -1); a = p; b = q; }
        const l = Math.hypot(a, b, c); a /= l; b /= l; c /= l;
        N[i * 4] = N[j * 4] = Math.round(a * 127); N[i * 4 + 1] = N[j * 4 + 1] = Math.round(b * 127); N[i * 4 + 2] = Math.round(c * 127); N[j * 4 + 2] = -N[i * 4 + 2];
        // the direction the picture runs in, stored as an angle in the plane of the skin
        const s = c >= 0 ? 1 : -1, k = -1 / (s + c), m = a * b * k, an = s8(ta[i]) / 256 * 6.283185307, ca = Math.cos(an), sa = Math.sin(an);
        const tx = ca * (1 + s * a * a * k) + sa * m, ty = ca * s * m + sa * (s + b * b * k), tz = ca * -s * a + sa * -b;
        T[i * 4] = T[j * 4] = Math.round(tx * 127); T[i * 4 + 1] = T[j * 4 + 1] = Math.round(ty * 127); T[i * 4 + 2] = Math.round(tz * 127); T[j * 4 + 2] = -T[i * 4 + 2]; T[i * 4 + 3] = 127; T[j * 4 + 3] = -127;
        Q[i * 2] = Q[j * 2] = U[i]; Q[i * 2 + 1] = Q[j * 2 + 1] = V[i];
        for (let q = 0; q < 4; q++) { const g = bi[q][i], w = bw[q][i]; B[i * 4 + q] = g; B[j * 4 + q] = twin[g]; W[i * 4 + q] = W[j * 4 + q] = w; }
    }
    // each fineness: the one half, then the other, turned round
    let total = 0; for (const c of head.tris) total += c; const I = n * 2 > 65535 ? new Uint32Array(total * 6) : new Uint16Array(total * 6), range = []; let at = 0;
    for (const c of head.tris) { const a = r16(c), b = r16(c), d = r16(c); range.push([at, c * 6]); for (let i = 0; i < c; i++) { I[at++] = a[i]; I[at++] = b[i]; I[at++] = d[i]; } for (let i = 0; i < c; i++) { I[at++] = a[i] + n; I[at++] = d[i] + n; I[at++] = b[i] + n; } }
    const at4 = (a, k, norm = false) => new THREE.BufferAttribute(a, k, norm);
    return { bones, range, attrs: { position: at4(P, 3), normal: at4(N, 4, true), tangent: at4(T, 4, true), uv: at4(Q, 2, true), skinIndex: at4(B, 4), skinWeight: at4(W, 4, true) }, index: new THREE.BufferAttribute(I, 1) };
}

// ---- the painted skin
// The light of the open air, as main.js sets it up: what the sky sheds on level ground, and what its sky light takes the
// land to send back up (fauna.js reads both off the scene once it stands).
export const air = { sky: uniform(new THREE.Color(0.3, 0.42, 0.62)), land: uniform(new THREE.Color(0.2, 0.19, 0.12)) };
const map = (img, srgb, aniso) => { const t = new THREE.Texture(img); t.format = srgb ? THREE.RGBAFormat : THREE.RedFormat; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = aniso; t.needsUpdate = true; return t; };
function skin(maps, quality, shadowBias, tone = 1, iris = [1, 1, 1]) {
    const aniso = quality.light ? quality.light.aniso : 4, colour = map(maps.colour, true, aniso), relief = map(maps.relief, false, aniso), surface = map(maps.surface, false, aniso);
    const mat = new THREE.MeshStandardNodeMaterial(), st = uv(), bias = quality.taa ? -0.7 : -0.25;
    // (two pictures one above the other in each of the grey files: the relief's two slopes; roughness, and how much sky a spot sees)
    const two = (tex) => { const s = vec2(st.x, st.y.mul(0.5)); return [texture(tex, s).bias(bias).r, texture(tex, s.add(vec2(0, 0.5))).bias(bias).r]; };
    const [sx, sy] = two(relief), [rough, open] = two(surface);
    // whatever stands in the water is wet to a hand's breadth or two above it: darker, and shining (the sea and the lagoon both lie at 0)
    const wet = smoothstep(1.15, 0.30, positionWorld.y.add(rough.mul(0.55)));
    const eye0 = smoothstep(0.115, 0.065, rough);
    // (the lid's shadow lies over the upper third of the eye, and the brow keeps the sky off all of it: lit like the hide round it, the
    // ball is a bead, and an amber one a lamp. `iris`: how much of its painted colour is left in that shade)
    const lidded = mix(vec3(1), vec3(...iris).mul(smoothstep(0.40, 0.06, normalWorldGeometry.y).mul(0.60).add(0.40)), eye0);
    // (out where no shadow map reaches, the land wears the shade of its trees in its own colour. An animal among them has none, and stood
    // out as a pale ghost: it is given as much as it would have on the whole)
    const far = smoothstep(quality.shadowFar * 0.8, quality.shadowFar * 1.3, length(positionView)).mul(-0.52).add(1);
    const paint = texture(colour, st).bias(bias).rgb;
    // (folds that are too fine for the slopes to be seen from twenty metres off are there as shade all the same: out there it is all that
    // tells hide from cloth. So the further off, the more of it lies in the colour)
    const worn = mix(1, clamp(open.mul(1.16), 0, 1).pow(2.4), smoothstep(6, 18, length(positionView)).mul(eye0.oneMinus()).mul(0.72));
    mat.colorNode = paint.mul(worn).mul(wet.mul(-0.66).add(1)).mul(lidded.mul(tone)).mul(far);
    mat.metalnessNode = float(0);
    // the one thing on the animal that is as smooth as this is the ball of the eye
    const eye = smoothstep(0.115, 0.065, rough).toVar();
    // (a groove between two scales is narrower than the picture of what sees the sky can show: a little darker than it says)
    mat.aoNode = mix(open.pow(1.2), max(open, 0.6), eye);
    const a = sx.mul(2).sub(1), b = sy.mul(2).sub(1);
    const n = normalize(tangentView.mul(a).add(bitangentView.mul(b)).add(normalView.mul(sqrt(max(a.mul(a).add(b.mul(b)).oneMinus(), 0.04))))).toVar();
    mat.normalNode = n;
    // An eye is wet, and somewhere in it there is the brightest piece of the sky, in the shade as well: one small light, and what else
    // the ball mirrors is held down below, or it lies over the pupil like milk and bleaches the iris. It sits on the ball itself, at the
    // upper hind edge of the pupil: held to where the viewer stands, it hides under the lid as soon as the eye is seen from behind. It
    // never grows with the distance. Where it is smaller than a pixel it only lifts that pixel by its share, so that from far off the
    // eye is a dark wet spot and not a lamp.
    const V = positionViewDirection, ball = normalize(normalGeometry), off = length(vec3(ball.x, ball.y, ball.z.abs()).sub(vec3(0.317, 0.157, 0.935))), px = length(dFdx(normalViewGeometry)).add(length(dFdy(normalViewGeometry))).mul(0.5);
    const spark = eye.pow(4).mul(smoothstep(px.mul(0.5).add(0.094), max(px.mul(-0.5).add(0.080), 0.0), off)).mul(min(float(0.14).div(max(px, 0.001)), 1).pow(2)).toVar();
    // (seen from behind, all the lids leave of the ball is its round edge, and that mirrors the sky: without it there is a hole in the head)
    const rimlit = eye.pow(4).mul(smoothstep(0.45, 0.95, dot(normalViewGeometry, V).oneMinus())).mul(smoothstep(-0.35, 0.45, normalWorldGeometry.y)).mul(0.55).toVar();
    // Scales smaller than a pixel each catch the sun by chance, and sparkle. What the pixel would see of them all together
    // is a rougher surface, by as much as the slope changes from this pixel to the next. (Not the eye: it is wet and
    // smooth, and its one highlight is what makes it alive. And further off the picture of the scales has itself been evened out,
    // so that no slope is left to measure: there the distance says how much was lost. Without it the hide went smooth as it went
    // away, and wore one pale film of sun over all its colours.)
    const nx = dFdx(n), ny = dFdy(n), spread = min(dot(nx, nx).add(dot(ny, ny)).mul(0.5), 0.2).add(smoothstep(6, 30, length(positionView)).mul(0.18)).mul(smoothstep(0.06, 0.14, rough)), r2 = clamp(rough, 0.04, 1).pow(2);
    mat.roughnessNode = min(r2.mul(r2).add(spread), 1).pow(0.25).mul(wet.mul(-0.5).add(1));
    // The sun's shadow is looked up a little way out along the normal, and three takes the normal the light sees: the one
    // with every scale on it. Each scale then read the shadow somewhere else, and a shadow's edge came out hatched. Step
    // back along the scaled normal and out along the smooth one instead.
    mat.receivedShadowPositionNode = positionWorld.add(normalWorldGeometry.sub(normalWorld).mul(shadowBias));
    // The floor of a fold is out of the sun, but a fold is narrower than the shadow's own pixels: it lit up like a slit with a
    // lamp behind it. How much sky a spot sees is known, so light that comes in at a slant is kept out of what sees little.
    // (And where the body itself is turning away from the sun, single scales no longer catch it: that looked like a frayed patch.)
    // The ground sends its own colour up: green under a jaw over grass, warm and strong over sand. The scene's sky light knows
    // one land for the whole island; for the animal the visitor stands before, the ground it stands on is put in its place.
    const ground = uniform(new THREE.Color(-1, 0, 0)); mat.ground = ground;
    // (`walls`: how much of the sky is taken up by sunlit rock where it stands. In the canyon what is in shade is lit by that,
    // and only a little cooler than what is in the sun; under the bare sky it would be blue)
    const walls = uniform(0); mat.walls = walls;
    // Dry hide is dusty and scuffed, and most of it throws back no sheen at all. With the full mirror of clean horn on every
    // scale the black bars went the grey of the sky wherever the sun or the open sky stood before them. What is smooth or
    // wet (eye, teeth, gums, a leg out of the water) keeps its shine.
    // (Close by the sun on single scales is what shows their shape. Further off all those lights run together into one pale film
    // that hides the colours: a clay model. So the sun's share goes as the scales do, the sky's stays: in the shade there is little else)
    const smooth = max(smoothstep(0.30, 0.20, rough), wet), sheen = mix(0.46, 1, smooth).toVar(), glint = mix(mix(0.40, 0.12, smoothstep(4, 13, length(positionView))), 1, smooth);
    // (skimmed at a flat angle any hide mirrors the sun, dust or no dust: that is the bright edge along the back of an animal
    // that stands against the light)
    const graze = pow(clamp(dot(normalViewGeometry, V), 0, 1).oneMinus(), 2.5);
    const model = mat.setupLightingModel.bind(mat);
    mat.setupLightingModel = (builder) => {
        const lm = model(builder), direct = lm.direct.bind(lm);
        // (and against the light the dust along the outline passes the sun on toward the viewer: scale by scale, those that stand up
        // and are turned to it, with the folds between them dark. The same all along, it is a line drawn round the animal)
        const stands = open.mul(open), passed = graze.mul(graze).mul(eye.oneMinus()).mul(stands).mul(0.42);
        lm.direct = (input, b) => { input.reflectedLight.directDiffuse.addAssign(input.lightColor.mul(vec3(1, 0.86, 0.68)).mul(passed.mul(smoothstep(0.05, 0.75, dot(n, input.lightDirection))).mul(smoothstep(-0.15, 0.45, dot(normalViewGeometry, input.lightDirection)).mul(smoothstep(0.25, -0.55, dot(V, input.lightDirection)))))); return direct({ ...input, lightColor: input.lightColor.mul(clamp(dot(n, input.lightDirection).add(open.mul(open).mul(2.2)).sub(0.62), 0, 1)).mul(smoothstep(-0.04, 0.2, dot(normalViewGeometry, input.lightDirection))) }, b); };
        const indirect = lm.indirect.bind(lm);
        lm.indirect = (b) => {
            indirect(b); const r = b.context.reflectedLight, down = normalWorld.y.mul(-0.5).add(0.5);
            r.indirectDiffuse.addAssign(diffuseColor.rgb.mul(ground.sub(air.land)).mul(down.mul(open).mul(ground.r.greaterThanEqual(0).select(1, 0)).mul(1 / Math.PI)));
            // (whatever stands about it in the sun lights its shaded side as well, bushes, grass and water, and the scene's sky light knows
            // nothing of what is that near)
            // (from the sides, that is. What looks at the ground under the animal looks into its shade: lit like the flank, a belly is flat)
            const star = ground.r.greaterThanEqual(0).select(1, 0).toVar();
            r.indirectDiffuse.mulAssign(smoothstep(0.52, 0.94, down).mul(-1.05).add(star.mul(0.45).add(1.55)));
            // Straight under the animal the ground lies in its own shadow: the belly is darkest along its middle.
            const above = down.oneMinus().mul(walls).mul(star).toVar();
            r.indirectDiffuse.mulAssign(smoothstep(0.62, 1.0, down).mul(star).mul(-0.32).add(1).mul(above.mul(-0.7).add(1))); r.indirectDiffuse.addAssign(diffuseColor.rgb.mul(ground).mul(above.mul(open).mul(1 / Math.PI)));
            // (what looks down or into a groove mirrors the ground and the next scale, not the sky: without this a pale film lies over the shaded side)
            r.indirectSpecular.mulAssign(open.mul(smoothstep(-0.9, 0.35, normalWorld.y)).mul(0.85).add(0.15).mul(mix(max(sheen, graze.mul(0.8)), 0.05, eye))); r.indirectSpecular.addAssign(air.sky.mul(spark.mul(2.6).add(rimlit))); r.directSpecular.mulAssign(mix(mix(glint, 0.7, graze.mul(stands)), 0.10, eye));
        };
        return lm;
    };
    if (quality.taa) movesOnBones(mat);
    return mat;
}

// `def`: what fauna.js keeps for the kind (its length, the height of its hip…)
export function buildBody(body, def, key, quality, shadowBias) {
    const t0 = performance.now(), u = unpack(body), index = new Map(u.bones.map((b, i) => [b.name, i]));
    return { def, key, sculpted: true, bones: u.bones, index, attrs: u.attrs, indices: u.index, range: u.range, material: skin(body.maps, quality, shadowBias, key === 'sauropod' ? 0.72 : key === 'hadro' ? 0.80 : key === 'rex' ? 1.07 : 1, key === 'rex' ? [0.22, 0.195, 0.17] : undefined), shade: new THREE.MeshBasicNodeMaterial(), tris: u.range[0][1] / 3, verts: u.attrs.position.count, ms: Math.round(performance.now() - t0) };
}
// one animal's own view of the shared points: which fineness is drawn is its own affair
export function geometryOf(sp, lod) {
    const g = new THREE.BufferGeometry(); for (const k in sp.attrs) g.setAttribute(k, sp.attrs[k]); g.setIndex(sp.indices); const r = sp.range[Math.min(lod, sp.range.length - 1)]; g.setDrawRange(r[0], r[1]);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, sp.def.hip, 0), sp.def.len); g.boundingBox = new THREE.Box3(new THREE.Vector3(-sp.def.len, -1, -sp.def.len), new THREE.Vector3(sp.def.len, sp.def.len, sp.def.len)); return g;
}
export const setFineness = (g, sp, lod) => { const r = sp.range[Math.min(lod, sp.range.length - 1)]; g.setDrawRange(r[0], r[1]); };
