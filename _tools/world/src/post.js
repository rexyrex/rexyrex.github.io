// The picture after the scene is drawn.
//
//   scene (HDR, multisampled)
//     x  ambient occlusion          contact shade where things meet (half size)
//     +  sunbeams                   sunlight scattered by the haze, marched through the same
//                                   shadows and flecks the ground is lit by (half size, then
//                                   blurred and enlarged without crossing depth edges)
//     ~  depth of field             a lens that is focused on what the stop is about, and hot air over the lava
//                                   that bends what is seen through it
//     +  glare                      a little of the blurred picture laid over itself: no threshold,
//                                   so the sun, the lava and a glint glow and the rest only softens
//     grade, film curve, and in display space a vignette, an S-curve and dither
//
// Sunbeams, the unthresholded glare and the order of the grade follow Noniv's Abyssal
// Garden (MIT); the rest of the chain is three's own nodes.
import * as THREE from 'three/webgpu';
import {
    textureSize,     Fn, pass, uniform, vec2, vec3, vec4, float, mix, max, min, clamp, dot, pow, length, normalize, abs, exp, sqrt, sin, cos, floor, fract, saturate,
    screenUV, screenCoordinate, renderOutput, Loop, If, texture, rtt, perspectiveDepthToViewZ, interleavedGradientNoise,
} from 'three/tsl';
import { smoothstep, time, grain, grainSeed } from './tsl.js';
import { Temporal } from './temporal.js';
import { twoPictures, lensStep, besides } from './motion.js';
import { film } from './film.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { ssgi } from 'three/addons/tsl/display/SSGINode.js';

const LUMA = vec3(0.2126, 0.7152, 0.0722);

export function createPost({ renderer, scene, camera, quality, atmosphere, sunlight, director = null, heat = null, plumes = [] }) {
    const pipeline = new THREE.RenderPipeline(renderer);
    // (gathered over time, the scene is drawn once a pixel, or less: `scale` of the finished picture's size)
    let scale = quality.taa ? quality.taa : 1;
    const scenePass = pass(scene, camera, { samples: !quality.taa && quality.msaa > 1 ? quality.msaa : 0 });
    scenePass.setResolutionScale(scale);
    if (quality.taa) { scenePass.setMRT(twoPictures()); }
    const color = scenePass.getTextureNode('output');
    const depth = scenePass.getTextureNode('depth');

    const uExposure = uniform(1.0);
    const uWarm = uniform(new THREE.Vector3(1.035, 1.0, 0.95));

    // ---- the lens, for passes that rebuild where a pixel is in the world
    const uEye = uniform(new THREE.Vector3()), uFwd = uniform(new THREE.Vector3(0, 0, -1)), uRight = uniform(new THREE.Vector3(1, 0, 0)), uUp = uniform(new THREE.Vector3(0, 1, 0));
    const uTan = uniform(new THREE.Vector2(1, 1));               // tan(half the field of view): across, up
    const uNear = uniform(camera.near), uFar = uniform(camera.far);
    const uHalf = uniform(new THREE.Vector2(1, 1));              // size of the sunbeams' own, smaller targets, in pixels
    const SR = quality.shaftRes || 0.5;
    const rayOf = (suv) => normalize(uFwd.add(uRight.mul(suv.x.mul(2).sub(1).mul(uTan.x))).add(uUp.mul(float(1).sub(suv.y.mul(2)).mul(uTan.y))));
    // how far along its ray the thing drawn at a pixel is
    const reach = (suv, dir) => perspectiveDepthToViewZ(texture(depth, suv).r, uNear, uFar).negate().div(max(dot(dir, uFwd), 0.05));

    let lit = color.rgb;

    // ---- ambient occlusion: creases and contact, at half size
    if (quality.gi && quality.taa) {
        // On the largest machines the same search also gathers the light of what it meets: sunlit ground lights
        // the belly above it, leaves pass their green on, the lava its glow. The scene keeps no picture of its
        // bare colours, so what a surface does with that light is judged from the colour it already shows.
        const g = ssgi(color, depth, null, camera);
        g.sliceCount.value = 1; g.stepCount.value = quality.gi; g.radius.value = 9; g.expFactor.value = 2; g.thickness.value = 1.2; g.aoIntensity.value = 0.8; g.giIntensity.value = 1; g.useScreenSpaceSampling.value = false; g.useTemporalFiltering = true;
        const occ = g.getAONode().r;
        // (One pixel looks along one line, so beside a white mug in the sun most pixels miss it and a few are struck
        // by all of it. Each takes the mean of five that lie at its own depth, a blaze counting for less than a glow,
        // and what is left of the grain is gathered away over time.)
        const giTex = g.getGINode(), soft = (c) => c.div(dot(c, LUMA).mul(0.35).add(1.0));
        const bounce = Fn(() => {
            const px = vec2(1).div(vec2(textureSize(giTex))), z = (suv) => perspectiveDepthToViewZ(texture(depth, suv).r, uNear, uFar).negate(), z0 = z(screenUV).toConst();
            const sum = vec3(soft(giTex.sample(screenUV).rgb)).toVar(), ws = float(1).toVar();
            for (const [dx, dy] of [[1.5, 3], [-3, 1.5], [-1.5, -3], [3, -1.5]]) {
                const q = screenUV.add(px.mul(vec2(dx, dy))), w = float(1).div(abs(z(q).sub(z0)).div(z0).mul(120.0).add(1.0));
                sum.addAssign(soft(giTex.sample(q).rgb).mul(w)); ws.addAssign(w);
            }
            return sum.div(ws);
        })();
        const l = dot(color.rgb, LUMA), sunlit = smoothstep(1.2, 6.0, l);
        const away = smoothstep(70.0, 260.0, perspectiveDepthToViewZ(texture(depth, screenUV).r, uNear, uFar).negate());
        const own = color.rgb.div(max(max(color.r, max(color.g, color.b)), 1e-3)).mul(0.3);
        // (the search looks nine metres out and so finds something above every blade of grass: its shade is
        // taken lightly, the plants already carry the dark of their own leaves)
        // (and a second, short search finds where a thing stands on the ground: the dark line under a stone or a foot)
        const near = ao(depth, null, camera);
        near.resolutionScale = quality.aoRes || 0.75; near.samples.value = quality.ao; near.useTemporalFiltering = true;
        near.radius.value = 0.8; near.thickness.value = 0.9; near.distanceExponent.value = 1.3; near.distanceFallOff.value = 0.7; near.scale.value = quality.touch || 1.0;
        const touch = mix(near.getTextureNode().r, 1.0, max(smoothstep(0.5, 3.0, l).mul(0.7), smoothstep(45.0, 150.0, perspectiveDepthToViewZ(texture(depth, screenUV).r, uNear, uFar).negate())));
        lit = lit.mul(touch).mul(mix(occ.pow(float(quality.giShade || 0.4)), 1.0, max(sunlit.mul(0.6), away))).add(bounce.mul(own).mul(float(quality.giGain || 9)).mul(float(1).sub(away)));
    } else if (quality.ao) {
        const aoPass = ao(depth, null, camera);
        aoPass.resolutionScale = quality.aoRes || 0.5; aoPass.samples.value = quality.ao; if (quality.taa) aoPass.useTemporalFiltering = true;
        aoPass.radius.value = 1.1; aoPass.thickness.value = 1.4; aoPass.distanceExponent.value = 1.4; aoPass.distanceFallOff.value = 0.6; aoPass.scale.value = 1.15;
        const occ = aoPass.getTextureNode().r;
        // (shade takes more from dim surfaces than from sunlit ones: it is skylight that a crease loses)
        const sunlit = smoothstep(1.2, 6.0, dot(color.rgb, LUMA));
        // (and it is a near thing: a crease a metre deep, a furlong off, is a pixel or two of noise, and on a far
        // wood seen through haze that noise is a scatter of dark specks)
        const away = smoothstep(55.0, 190.0, perspectiveDepthToViewZ(texture(depth, screenUV).r, uNear, uFar).negate());
        lit = lit.mul(mix(occ, 1.0, max(sunlit.mul(0.55), away)));
    }

    // ---- the last hand's breadth of a shadow. The shadow maps are read a little off the surface (see spreadShadows),
    // so the shade of a toe, a pebble or a blade begins a step away from it. From each point near the lens a few
    // steps are taken toward the sun through the picture itself: whatever stands in the way there throws the rest.
    // (Only what still looks sunlit is darkened: a place already in the shade loses nothing twice.)
    if (quality.touchSun) {
        const N = quality.touchSun, { uSunDir } = atmosphere;
        const thrown = Fn(() => {
            const dir = rayOf(screenUV), t = reach(screenUV, dir).toConst(), near = smoothstep(75.0, 40.0, t).toConst(), hit = float(0).toVar();
            If(near.greaterThan(0.0), () => {
                const P = uEye.add(dir.mul(t.mul(0.9985))).toConst(), span = clamp(t.mul(0.035), 0.3, 1.1).toConst(), turn = grain().toConst();
                for (let k = 0; k < N; k++) {
                    const s = turn.add(k).div(N).pow(1.4), v = P.add(uSunDir.mul(s.mul(span))).sub(uEye).toConst(), z = dot(v, uFwd).toConst();
                    const at = vec2(dot(v, uRight).div(z.mul(uTan.x)).mul(0.5).add(0.5), float(0.5).sub(dot(v, uUp).div(z.mul(uTan.y)).mul(0.5)));
                    const gap = z.add(perspectiveDepthToViewZ(texture(depth, at).level(0).r, uNear, uFar)).toConst();
                    hit.assign(max(hit, smoothstep(0.0, 0.03, gap.sub(t.mul(0.0012))).mul(smoothstep(0.55, 0.35, gap)).mul(smoothstep(1.0, 0.7, s))));
                }
            });
            return hit.mul(near);
        })();
        lit = lit.mul(mix(1.0, quality.touchSunDeep || 0.42, thrown.mul(smoothstep(0.7, 2.6, dot(color.rgb, LUMA)))));
    }

    // ---- sunbeams
    if (quality.shafts) {
        const N = quality.shafts, REACH = 1400;
        const { uSunDir, uSunColor, uFogBase, uFogLow, uFogHeight, uHaze, hg } = atmosphere;
        const TOP = 300;                                         // above this the air is too thin to show a beam
        const march = Fn(() => {
            const dir = rayOf(screenUV);
            const far = reach(screenUV, dir);
            // The march covers only the part of the ray that lies in the low air, between the sea and TOP: from
            // high up it begins where the ray comes down into it, from below it ends where the ray climbs out,
            // and a ray that never enters it is not marched at all.
            const over = uEye.y.sub(TOP);
            const start = max(over, 0.0).div(max(dir.y.negate(), 1e-4));
            const end = min(far, start.add(REACH)).toVar();
            If(dir.y.lessThan(-1e-4), () => { end.assign(min(end, uEye.y.div(dir.y.negate()))); });       // nothing to light under the sea
            If(dir.y.greaterThan(1e-4), () => { end.assign(min(end, over.negate().div(dir.y))); });         // (negative from above TOP: the ray is empty)
            const len = max(end.sub(start), 0.0).mul(over.lessThanEqual(0.0).or(dir.y.lessThan(-1e-4)).select(1.0, 0.0));
            const jitter = grain();
            // (the thin air crossed on the way down to the layer has already dimmed what comes back through it)
            const acc = float(0).toVar(), tau = float(start.mul(uFogBase).mul(uHaze)).toVar();
            Loop(N, ({ i }) => {
                // steps grow with distance: the flecks under the trees are near, the hills' shadows far. Each step
                // owns a fixed stretch of the ray and is sampled at an even chance anywhere inside it, so every ray
                // adds up to its own length whatever its jitter.
                const k = float(i), a = k.div(N).pow(2.0), b = k.add(1).div(N).pow(2.0);
                const t = start.add(len.mul(mix(a, b, jitter))), dt = len.mul(b.sub(a));
                const P = uEye.add(dir.mul(t));
                // (it is the low, damp air that shows a beam; the thin haze higher up is already in the fog's own colour)
                const low = uFogLow.mul(exp(max(P.y, 0.0).div(uFogHeight).negate()));
                // (and it takes a stretch of it: over the first steps of a clearing nothing may lie between the eye and a dark trunk)
                acc.addAssign(sunlight.inAir(P).x.mul(low.add(uFogBase.mul(0.2))).mul(t.div(t.add(40))).mul(uHaze).mul(exp(tau.negate())).mul(dt));
                tau.addAssign(low.add(uFogBase).mul(uHaze).mul(dt));
            });
            // Haze throws most of what it scatters forward, so beams blaze looking toward the sun. (What it throws to the sides is in
            // the fog's colour already: added here as well it would lie as a brown veil over every hill. And fine haze sends
            // back more of the blue than of the red.)
            const mu = dot(dir, uSunDir);
            // (From above the wood no single beam is told from the next: they run together, and all of it would lie over the trees like milk.)
            const phase = hg(mu, float(0.76)).mul(0.66).add(hg(mu, float(0.3)).mul(0.05)).mul(mix(1.0, 0.3, smoothstep(35.0, 110.0, uEye.y)));
            return vec4(uSunColor.mul(vec3(0.92, 1.0, 1.12)).mul(acc).mul(phase).mul(1.1), min(far, 4000.0));
        });
        const raw = rtt(march(), null, null, { resolutionScale: SR, depthBuffer: false });
        // soften the grain of the march without letting a beam bleed over an edge in depth
        const soft = rtt(Fn(() => {
            const c = raw.sample(screenUV);
            const sum = vec3(c.rgb).mul(1 / 0.03).toVar(), ws = float(1 / 0.03).toVar();
            for (const [dx, dy] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]) {
                const s = raw.sample(screenUV.add(vec2(dx, dy).div(uHalf)));
                const w = float(1).div(abs(s.a.sub(c.a)).div(max(c.a, 1.0)).add(0.03));
                sum.addAssign(s.rgb.mul(w)); ws.addAssign(w);
            }
            return vec4(sum.div(ws), c.a);
        })(), null, null, { resolutionScale: SR, depthBuffer: false });
        // enlarge to full size the same way
        const beams = Fn(() => {
            const dir = rayOf(screenUV), z = min(reach(screenUV, dir), 4000.0);
            const p = screenUV.mul(uHalf).sub(0.5), f = fract(p), base = floor(p).add(0.5).div(uHalf);
            const sum = vec3(0).toVar(), ws = float(0).toVar();
            for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
                const s = soft.sample(base.add(vec2(dx, dy).div(uHalf)));
                const bl = (dx ? f.x : float(1).sub(f.x)).mul(dy ? f.y : float(1).sub(f.y));
                const w = bl.add(0.02).div(abs(s.a.sub(z)).div(max(z, 1.0)).add(0.02));
                // (a twig in front of open sky finds no neighbour at its own depth: it takes a neighbour's beam
                // cut down to the short way the light has to come to reach it, not the whole sky's; and a gap in the
                // leaves, which shows what is further off, takes more. Both lengths counted only as far as the march goes)
                sum.addAssign(s.rgb.mul(clamp(min(z, REACH).div(max(min(s.a, REACH), 1.0)), 0.0, 2.5)).mul(w)); ws.addAssign(w);
            }
            return sum.div(ws);
        });
        lit = lit.add(beams());
    }

    // ---- gathered over time
    let temporal = null, small = null;
    if (quality.taa) {
        small = rtt(vec4(lit, color.a), null, null, { resolutionScale: scale, depthBuffer: false });
        temporal = new Temporal(small, depth, camera, float(0.35), scenePass.getTextureNode('velocity'));
        const gathered = temporal.getTextureNode();
        lit = Fn(() => temporal.resolved(quality.sharp ?? 0.35))();
        lit.gathered = gathered;
    }

    // ---- depth of field
    const uHeat = uniform(new THREE.Vector4(0, 0, 0, 0));       // the middle of the lava, and how hot the air over it is
    const uPlume = uniform(new THREE.Vector4()), uRise = uniform(new THREE.Vector4(0, 1, 0, 1));      // a column of hot air: its foot and strength; where it goes and how wide it is
    const uFocus = uniform(new THREE.Vector2(1 / 400, 0.0));     // 1 / distance in focus, aperture
    let image = lit, dofBlur = null;
    if (quality.dof) {
        const TAPS = quality.post >= 3 ? 22 : 12, MAXC = quality.farBlur || 0.0016, NEARC = 0.0011;
        // radius of the blur disc, as a fraction of the picture's height. What is nearer than the subject is
        // left all but sharp: a foreground blurred to blobs is a third of the picture thrown away. What is further
        // off is only softened: a landscape seen through a wide-open lens looks like a model of one.
        const cocOf = (d) => { const k = float(1).div(max(d, 0.3)).sub(uFocus.x).mul(uFocus.y); return max(min(k, NEARC), min(k.negate(), MAXC)); };
        // (a lens is focused on a plane, not on a sphere: depth along its axis, not distance along the ray)
        const base = rtt(Fn(() => vec4(lit, cocOf(perspectiveDepthToViewZ(texture(depth, screenUV).r, uNear, uFar).negate())))(), null, null, { depthBuffer: false });
        const aspect = uTan.x.div(uTan.y);
        const blurred = rtt(Fn(() => {
            const c = base.sample(screenUV);
            const sum = vec3(c.rgb).toVar(), ws = float(1).toVar();
            const turn = grain().mul(6.2831853);
            Loop(TAPS, ({ i }) => {
                const k = float(i).add(0.5).div(TAPS), r = sqrt(k), a = float(i).mul(2.39996323).add(turn);
                const s = base.sample(screenUV.add(vec2(cos(a).div(aspect), sin(a)).mul(r).mul(c.a)));
                // a neighbour only spills here if its own disc is wide enough to reach
                const w = saturate(s.a.sub(r.mul(c.a)).div(0.0009).add(1.0));
                sum.addAssign(s.rgb.mul(w)); ws.addAssign(w);
            });
            return vec4(sum.div(ws), c.a);
        })(), null, null, { resolutionScale: 0.5, depthBuffer: false });
        dofBlur = blurred;
        image = Fn(() => {
            const at = screenUV.toVar();
            // hot air: how much of it lies between the lens and what is seen, from three looks along the way, and
            // a slow boil anchored to the place the light crosses it. Away from the crater nothing of this is run.
            If(uHeat.w.greaterThan(0.001), () => {
                const dir = rayOf(screenUV).toConst(), far = min(reach(screenUV, dir), 260.0).toConst(), hot = float(0).toVar();
                for (const k of [0.3, 0.55, 0.8]) {
                    const p = uEye.add(dir.mul(far.mul(k))).toConst(), d = p.sub(uHeat.xyz).toConst();
                    hot.addAssign(smoothstep(62.0, 30.0, length(d.xz)).mul(exp(max(d.y, 0).mul(-0.045))));
                }
                const p = uEye.add(dir.mul(far.mul(0.6))).toConst(), u = p.y.mul(0.62).sub(time.mul(3.1)).toConst(), v = p.x.add(p.z).mul(0.5).toConst();
                const bend = vec2(sin(v.mul(1.3).add(sin(u.mul(0.9)).mul(1.7))).mul(sin(u.add(sin(v.mul(0.7)).mul(1.9)))), sin(u.mul(1.6).add(sin(v.mul(1.1)).mul(1.4))).mul(0.6));
                at.addAssign(bend.mul(hot).mul(uHeat.w).mul(vec2(0.00042, 0.0005)).mul(smoothstep(25.0, 90.0, far)));
            });
            // and the air over a fire or behind a jet: a thin column that shivers, seen where the way passes close by it
            // and what is looked at lies further off
            If(uPlume.w.greaterThan(0.001), () => {
                const dir = rayOf(screenUV).toConst(), w = uEye.sub(uPlume.xyz).toConst(), b = dot(dir, uRise.xyz).toConst(), d = dot(dir, w).toConst();
                const s = clamp(dot(uRise.xyz, w).sub(b.mul(d)).div(max(dot(uRise.xyz, uRise.xyz).sub(b.mul(b)), 1e-3)), 0, 1).toConst(), t = max(b.mul(s).sub(d), 0.5).toConst();
                const gap = length(w.add(dir.mul(t)).sub(uRise.xyz.mul(s))).div(uRise.w.mul(s.mul(1.1).add(0.55))).toConst();
                const near = exp(gap.mul(gap).negate()).mul(s.oneMinus()).mul(smoothstep(0.3, 1.5, reach(screenUV, dir).sub(t))).toConst();
                const u = s.mul(length(uRise.xyz)).mul(5.5).sub(time.mul(17.0)).toConst(), v = gap.mul(2.6).add(sin(u.mul(0.61).add(1.3)).mul(1.4)).toConst();
                at.addAssign(vec2(sin(u.add(sin(v).mul(1.2))), sin(u.mul(1.37).add(v)).mul(0.7)).mul(near).mul(uPlume.w).mul(0.02).div(t));
            });
            const c = base.sample(at);
            return mix(c.rgb, blurred.sample(at).rgb, smoothstep(0.0007, 0.0026, c.a));
        })();
    }

    // ---- glare
    let hdr = image;
    if (quality.post >= 1) {
        const glow = bloom(vec4(min(image, vec3(170.0)), 1), 1, quality.post >= 2 ? 0.86 : 0.7, 0);
        hdr = image.add(glow.rgb.mul(quality.post >= 2 ? 0.025 : 0.022));
    }

    // ---- grade and film
    const look = quality.look || [2.0, 1.29, 1.18];          // exposure, contrast, colour
    const final = Fn(() => {
        const c = vec3(hdr).mul(uWarm).toVar();
        c.assign(film(c, uExposure.mul(look[0]), float(look[1]), float(look[2])));
        // the lens gathers a little less light in its corners
        const q = screenUV.sub(0.5).mul(vec2(1.0, 0.82));
        c.mulAssign(float(1).sub(smoothstep(0.4, 1.0, length(q)).mul(0.24)));
        c.assign(vec3(renderOutput(vec4(c, 1), THREE.NoToneMapping, renderer.outputColorSpace).rgb));
        // triangular dither: no bands in the sky or the haze
        const n = interleavedGradientNoise(screenCoordinate.xy.add(fract(time.mul(13.0)).mul(97.0))).add(interleavedGradientNoise(screenCoordinate.xy.add(37.0))).sub(1.0);
        c.addAssign(n.mul(1.6 / 255));
        return vec4(saturate(c), 1);
    })();
    pipeline.outputColorTransform = false;
    pipeline.outputNode = final;

    const f = new THREE.Vector3(), size = new THREE.Vector2();
    // what each stop's lens is set to: [distance in focus, aperture]
    const lens = (i) => (director && director.lensOf ? director.lensOf(i) : [400, 0.0, 0]);
    let focusNow = 1 / 400, apertureNow = 0;
    const update = (sunDir, shade = 1, dt = 0.016, manual = false) => {
        camera.matrixWorld.extractBasis(uRight.value, uUp.value, f);
        uFwd.value.copy(f).negate(); uEye.value.copy(camera.position);
        const ty = Math.tan((camera.fov * Math.PI) / 360);
        uTan.value.set(ty * camera.aspect, ty);
        uNear.value = camera.near; uFar.value = camera.far;
        renderer.getDrawingBufferSize(size);
        uHalf.value.set(Math.max(1, Math.floor(size.x * SR)), Math.max(1, Math.floor(size.y * SR)));
        // where the sun is on screen, and whether it is in front of the lens at all
        const facing = uFwd.value.dot(sunDir);
        f.copy(camera.position).addScaledVector(sunDir, 1e5).project(camera);
        const onScreen = Math.max(0, 1 - Math.max(0, Math.max(Math.abs(f.x), Math.abs(f.y)) - 1) / 0.8);
        // looking into the sun, the eye (and the camera) stops down
        // (and each stop is exposed for what it is about: a clearing in a forest wants more than an open ridge)
        // (`manual`: the camera has been put somewhere by hand, and no stop's lens applies)
        const settled = !manual && !!director && !director.flying && Math.abs(director.progress - Math.round(director.progress)) < 0.04;
        const stopEv = settled ? lens(director.stop)[2] || 0 : 0;
        // (where the light is not the sun's, or the sun is right at the picture's edge, the stop says what the
        // exposure is: the same crater must not turn pale because a phone tips the sun out of the frame)
        const want = (settled && lens(director.stop)[3]) || (1 - 0.5 * Math.min(1, Math.max(0, (facing - 0.35) / 0.55)) * onScreen) * (1 + 1.0 * (1 - shade)) * Math.pow(2, stopEv);
        if (heat) uHeat.value.set(heat.x, heat.y, heat.z, Math.max(0, 1 - Math.max(0, Math.hypot(camera.position.x - heat.x, camera.position.z - heat.z) - 90) / 60));
        // (one column at a time: the nearest)
        uPlume.value.w = 0; for (const p of plumes) { const k = Math.min(1, Math.max(0, (70 - camera.position.distanceTo(p.at)) / 30)); if (k > uPlume.value.w) { uPlume.value.set(p.at.x, p.at.y, p.at.z, k); uRise.value.set(p.along.x, p.along.y, p.along.z, p.wide); } }
        uExposure.value += (want - uExposure.value) * 0.06;
        // the lens pulls focus to the stop it has arrived at, and opens up; in flight it sees everything sharp
        if (quality.dof && director) {
            let [dist, ap] = settled ? lens(director.stop) : [400, 0];
            // (focused on a thing, not on a range: how far along the lens's own axis that thing is now)
            const at = settled && director.focusOf ? director.focusOf(director.stop) : null;
            if (at) dist = Math.max(1, (at[0] - camera.position.x) * uFwd.value.x + (at[1] - camera.position.y) * uFwd.value.y + (at[2] - camera.position.z) * uFwd.value.z);
            // a camera put somewhere by hand is a cut, not a move: nothing of the last stop's lens comes with it
            if (manual) apertureNow = 0;
            const k = dt > 0 ? 1 - Math.exp(-dt * 2.2) : 1;
            focusNow += (1 / dist - focusNow) * k; apertureNow += (ap - apertureNow) * k;
            uFocus.value.set(focusNow, apertureNow);
            // with the lens shut there is nothing to blur: the gather is not run at all
            dofBlur.autoUpdate = apertureNow > 0.0004;
        }
    };
    // compiles the scene's pipelines for this pass without blocking the thread
    if (quality.taa) besides(scene);
    const compile = () => scenePass.compileAsync(renderer);
    let seed = 0;
    const render = () => {
        if (!temporal) { pipeline.render(); return; }
        seed = (seed + 1) % 64; grainSeed.value = seed;
        lensStep(camera); temporal.begin(renderer, scale); pipeline.render(); temporal.end();
    };
    // draws the scene smaller (or larger again) inside the same finished picture
    const setScale = (k) => { if (!temporal || Math.abs(k - scale) < 1e-3) return; scale = k; scenePass.setResolutionScale(k); small.setResolutionScale(k); };
    return { pipeline, update, uExposure, uWarm, uFocus, compile, temporal, setScale, render };
}
