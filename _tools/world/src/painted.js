// The ground without photographs: colour, roughness and relief worked out from the island's own maps and a
// few textures of noise. The smallest tier draws it, and so does any other when the scans in ground.js did
// not arrive.
import {
    Fn, If, texture, vec2, vec3, vec4, float, floor, fract, mix, max, abs, normalize, pow, sqrt, positionWorld, cameraPosition, cameraViewMatrix, length, sin, atan, exp, dot, clamp,
} from 'three/tsl';
import * as THREE from 'three/webgpu';
import { smoothstep } from './tsl.js';
import { VOLCANO } from './island.js';
import { sward } from './sward.js';
import { matte } from './ground.js';
import { SEDIMENT, LAVA, BEND } from './beds.js';
import { bedArray, bedOf } from './bedsN.js';
import { lavaBedN } from './volcanoN.js';

const C = (hex) => { const c = new THREE.Color(hex); return vec3(c.r, c.g, c.b); };

const SEDIMENTS = bedArray(SEDIMENT), LAVAS = bedArray(LAVA);

export function paintedSurface({ mat, rockTex, groundTex, noiseTex, infoA, infoB, infoUV, quality, footprints, uLava, normal = null }) {
    // ---- surface
    const P = positionWorld;
    const xz = P.xz;
    const A = texture(infoA, infoUV(xz));
    const B = texture(infoB, infoUV(xz));
    const n0 = normal || Fn(() => {
        const nx = A.r.mul(2).sub(1), nz = A.g.mul(2).sub(1);
        return normalize(vec3(nx, sqrt(max(float(0.02), float(1).sub(nx.mul(nx)).sub(nz.mul(nz)))), nz));
    })().toVar('n0');
    const veg = A.b, aoMacro = A.a;
    const volcanic = B.r, strata = B.g, trail = B.b, wet = B.a;
    const h = P.y;
    const dist = length(P.sub(cameraPosition));

    // (a close-up nicety: gone by the time a place is far enough off for another stop's square to take over)
    const contact = footprints ? footprints.at(xz).g.mul(smoothstep(120.0, 60.0, dist)) : null;
    const nBroadAll = texture(noiseTex, xz.mul(1 / 190));
    const nBroad = nBroadAll.r;
    const nMidAll = texture(noiseTex, xz.mul(1 / 31)), nMid = nMidAll.g;
    const nSmall = texture(noiseTex, xz.mul(1 / 7.7));

    // triplanar weights from the large-scale normal
    const tw = Fn(() => { const w = pow(abs(n0), vec3(5.0)); return w.div(w.x.add(w.y).add(w.z)); })().toVar('tw');
    const RS = 1 / 8.5;
    const rkY = texture(rockTex, xz.mul(RS));
    const rkX = texture(rockTex, P.zy.mul(RS));
    const rkZ = texture(rockTex, P.xy.mul(RS));
    const rockH = rkY.b.mul(tw.y).add(rkX.b.mul(tw.x)).add(rkZ.b.mul(tw.z));
    const rkFar = texture(rockTex, xz.mul(1 / 47));
    // and read large, on the faces: the blocks, buttresses and joints a cliff is built of, which is what gives
    // it a shape from across a valley. Taller than wide, as rock is that splits along joints running down it;
    // pushed about a little by the broadest noise so the eye cannot find where the pattern comes round again
    // (only a little, and only by noise much broader than the stone: bent harder, a joint is drawn running one
    // way and lit as if it ran another).
    const MACRO = quality.post >= 1, MS = 1 / 71, MY = 0.7;
    const mWarp = MACRO ? vec2(nBroadAll.r, nBroadAll.b).mul(0.16) : null;
    // (read a little soft: the stone's cracks are a texel wide, and tilted by a slope that sharp a sunlit face
    // breaks into flecks with a hard edge)
    const mkX = MACRO ? texture(rockTex, vec2(P.z, P.y.mul(MY)).mul(MS).add(mWarp)).bias(1.3) : null;
    const mkZ = MACRO ? texture(rockTex, vec2(P.x, P.y.mul(MY)).mul(MS).sub(mWarp)).bias(1.3) : null;
    const macroH = MACRO ? rkFar.b.mul(tw.y).add(mkX.b.mul(tw.x)).add(mkZ.b.mul(tw.z)) : rkFar.b;
    // the same stone read small, for what the lens is close to: the grain a cliff face has at arm's length
    const FINE = quality.post >= 2, FS = 1 / 1.9;
    const fine = FINE ? texture(rockTex, xz.mul(FS)).mul(tw.y).add(texture(rockTex, P.zy.mul(FS)).mul(tw.x)).add(texture(rockTex, P.xy.mul(FS)).mul(tw.z)) : null;
    const fineK = FINE ? smoothstep(110.0, 12.0, dist) : null;
    const gr = texture(groundTex, xz.mul(1 / 2.6));
    const grFar = texture(groundTex, xz.mul(1 / 13));

    const slope = float(1).sub(n0.y);
    const rockW = smoothstep(0.17, 0.36, slope.add(rockH.sub(0.5).mul(0.16)).add(strata.mul(0.05))).toVar('rockW');
    const coast = smoothstep(540.0, 700.0, length(xz.mul(vec2(0.93, 1.04))));
    const beachW = float(1).sub(smoothstep(2.4, 5.2, h.add(nBroad.sub(0.5).mul(2.2)))).mul(float(1).sub(strata.mul(0.6))).mul(coast);
    const forest = smoothstep(0.34, 0.7, veg.add(nMid.sub(0.5).mul(0.18)));
    const cover = smoothstep(0.03, 0.22, veg.add(nMid.sub(0.5).mul(0.2))).mul(float(1).sub(strata.mul(0.75).mul(smoothstep(0.35, 0.6, nBroad).oneMinus().mul(0.6).add(0.4))));

    const vOff = xz.sub(vec2(VOLCANO.x, VOLCANO.z)), vDist = length(vOff);
    // the crater inside its rim: lava in beds, where the mountain's outside is what ran down it
    const pit = smoothstep(86.0, 76.0, vDist).mul(smoothstep(0.25, 0.5, volcanic));

    // The beds the bare rock is built of, the same ones the cliffs are carved from and painted with elsewhere. Each has a
    // tone of its own and is dark at its foot, where the one below has weathered back under it.
    // -> its colour, and how its edge is turned: up to the light along its top, away from it at its foot
    const beds = Fn(() => {
        const out = vec4(0).toVar();
        If(max(strata, pit).greaterThan(0.02), () => {
            const wave = rockH.sub(0.5).mul(0.7), bent = h.add(nBroad.sub(0.5).mul(BEND)).toConst(), at = vec3(0).toVar(), rgb = vec3(0).toVar();
            If(pit.greaterThan(0.5), () => { const y = lavaBedN(vOff, bent).add(wave).toConst(), b = bedOf(LAVAS, y); at.assign(vec3(y.sub(b.a.x), b.a.y.sub(y), b.a.z)); rgb.assign(b.rgb); })
                .Else(() => { const y = bent.add(wave).toConst(), b = bedOf(SEDIMENTS, y); at.assign(vec3(y.sub(b.a.x), b.a.y.sub(y), b.a.z)); rgb.assign(b.rgb); });
            // (a soft bed lies back in the shade of the hard one over it)
            const shade = mix(0.62, 1.0, smoothstep(0.0, 0.55, at.x)).mul(mix(0.74, 1.06, at.z)).mul(mix(0.86, 1.08, rockH));
            out.assign(vec4(rgb.mul(shade), smoothstep(0.7, 0.0, at.y).sub(smoothstep(0.5, 0.0, at.x)).mul(at.z)));
        });
        return out;
    })().toVar('beds');
    const strataColor = () => beds.rgb.mul(mix(0.84, 1.1, nMid)).mul(mix(0.9, 1.06, sin(h.add(rockH).mul(9.1)).mul(0.5).add(0.5)));

    // the volcano's skin: old flows run down it as dark channels between paler ash, and the
    // rock near the rim has baked red
    const vAng = atan(P.z.sub(VOLCANO.z), P.x.sub(VOLCANO.x)).div(6.2832);
    const flows = texture(noiseTex, vec2(vAng.mul(7.0), vDist.mul(0.0011))).b;            // long down the slope, narrow across it
    const flows2 = texture(noiseTex, vec2(vAng.mul(19.0).add(0.3), vDist.mul(0.0032))).r;
    const volcanoRock = Fn(() => {
        const ashC = mix(C('#5d5650'), C('#7c7268'), nMid);
        const flowC = mix(C('#17161a'), C('#2c2a2c'), rockH);
        const outside = smoothstep(62.0, 100.0, vDist).mul(smoothstep(0.5, 0.25, slope));
        const k = mix(smoothstep(0.35, 0.7, rockH), smoothstep(0.3, 0.62, flows.mul(0.7).add(flows2.mul(0.3))), outside);
        const c = mix(ashC, flowC, k).toVar();
        c.assign(mix(c, C('#5a3428'), smoothstep(150.0, 60.0, vDist).mul(smoothstep(0.35, 0.7, flows2)).mul(0.7)));
        c.mulAssign(mix(0.78, 1.1, grFar.b));
        // in the pit: its walls in their beds, split by joints that run down them, and on every shelf red and grey grit
        const down = texture(noiseTex, vec2(vAng.mul(23.0), h.mul(0.006))).r;
        const wall = beds.rgb.mul(mix(0.5, 1.2, smoothstep(0.3, 0.52, down))).mul(0.95);
        // (black sand and cinders on the shelves further down)
        const grit = mix(C('#4a4340'), C('#664a3d'), smoothstep(0.3, 0.7, nMid)).mul(mix(0.5, 1.0, smoothstep(45.0, 52.0, vDist))).mul(mix(0.72, 1.25, gr.b)).mul(mix(0.85, 1.12, rockH));
        return mix(c, mix(grit, wall, smoothstep(0.24, 0.4, slope)), pit);
    });

    const albedo = Fn(() => {
        const soil = mix(C('#43352a'), C('#62503a'), nMid);
        const dust = mix(C('#9c8669'), C('#b7a283'), nMid);
        const bare = mix(mix(soil, volcanoRock(), smoothstep(0.25, 0.7, volcanic)), dust, strata).toVar();
        // under the trees: leaf mould, darker where it stays damp, mossy in patches
        const under = mix(mix(C('#2b2a1c'), C('#4a3d27'), nMid), C('#2f4220'), smoothstep(0.45, 0.75, nBroad).mul(0.6));
        const col = bare.toVar();
        col.assign(mix(col, mix(C('#5a4d2c'), C('#6b6534'), nBroad), cover.mul(float(1).sub(volcanic.mul(0.7))).mul(0.75)));
        col.assign(mix(col, under, forest.mul(0.92)));
        // patches of drier and damper ground, wide enough to see from the air
        col.mulAssign(mix(0.8, 1.12, nBroad.mul(0.6).add(grFar.b.mul(0.4))));
        col.mulAssign(mix(0.92, 1.05, gr.b));
        // grain: soil is crumbs, not clay
        col.mulAssign(mix(1.0, mix(0.8, 1.12, texture(groundTex, xz.mul(1 / 0.47)).b), smoothstep(40.0, 6.0, dist)));
        // mud by fresh water, sand by the sea
        col.assign(mix(col, C('#4a4030'), wet.mul(smoothstep(1.5, 0.3, h.add(nMid.sub(0.5).mul(1.2)))).mul(0.75).mul(float(1).sub(forest.mul(0.6)))));
        const sand = mix(C('#a8956f'), C('#c6b48e'), nMid.mul(0.5).add(grFar.b.mul(0.5))).mul(mix(0.9, 1.06, nBroad));
        col.assign(mix(col, sand, beachW));
        // the line the last tide left: darker, with weed
        col.assign(mix(col, C('#5d5440'), beachW.mul(smoothstep(0.12, 0.0, abs(h.sub(1.15).add(nMid.sub(0.5).mul(0.5))))).mul(0.55)));
        col.assign(mix(col, C('#77654a'), trail.mul(0.85)));
        // Few plants are planted where this ground is drawn: where turf grows it has to be the turf. So it is as green as
        // grass seen from a little way off: yellower where it is dry, dark where the ground dips and between the tufts, and close
        // by in strokes, read along and across.
        const g = sward({ veg, strata, volcanic, trail, slope, h, sand: beachW, wide: nMidAll, small: nSmall, blur: mix(0.1, 0.24, smoothstep(30.0, 160.0, dist)) });
        const blades = max(texture(noiseTex, xz.mul(vec2(1 / 0.27, 1 / 0.75))).r, texture(noiseTex, xz.mul(vec2(1 / 0.83, 1 / 0.31))).g);
        const tufts = nSmall.g.mul(0.5).add(texture(noiseTex, xz.mul(1 / 2.7)).b.mul(0.5));
        const turf = mix(mix(C('#3f5c1b'), C('#5f7d29'), nMidAll.r), C('#8a8f45'), smoothstep(0.5, 0.75, nBroadAll.g).mul(0.5))
            .mul(mix(0.55, 1.25, smoothstep(0.32, 0.66, tufts))).mul(mix(float(1), mix(0.55, 1.28, smoothstep(0.42, 0.74, blades)), smoothstep(45.0, 6.0, dist))).mul(mix(0.6, 1.0, aoMacro));
        col.assign(mix(col, C('#7d7042'), g.fringe.mul(g.soil).mul(0.55)));
        col.assign(mix(col, turf, g.patch.mul(g.soil).mul(g.lush.mul(0.25).add(0.75)).mul(float(1).sub(forest.mul(0.55)))));
        // rock
        const stone = mix(C('#3d3935'), C('#77706a'), rockH.mul(0.75).add(rkFar.b.mul(0.25)));
        const rock = mix(mix(stone, volcanoRock(), smoothstep(0.2, 0.7, volcanic)), strataColor(), strata).toVar();
        rock.mulAssign(mix(0.74, 1.12, nBroad));
        // a cliff is built of beds: a shaded ledge under each, every bed its own tone; cut by joints
        // that run down the face, and stained where water follows them
        const face = float(1).sub(tw.y);
        const along = P.x.mul(tw.z).add(P.z.mul(tw.x));
        // (uneven in thickness, present only in patches, and never on the volcano: laid like courses of
        // brick they read as masonry)
        const bedU = h.div(5.2).add(nBroad.mul(5.5)).add(nMid.mul(1.6)).add(rockH.mul(0.5));
        const bedHere = smoothstep(0.38, 0.62, texture(noiseTex, xz.mul(1 / 83)).g).mul(float(1).sub(smoothstep(0.1, 0.4, volcanic)));
        const bedF = fract(bedU), bedTone = fract(sin(floor(bedU).mul(12.9898)).mul(43758.5453));
        const ledge = mix(0.7, 1.0, smoothstep(0.0, 0.16, bedF));
        const joints = texture(noiseTex, vec2(along.mul(0.013), h.mul(0.004))).b;
        const stain = texture(noiseTex, vec2(along.mul(0.023), h.mul(0.0018))).r;
        const structure = mix(float(1.0), ledge.mul(mix(0.88, 1.1, bedTone)), bedHere).mul(mix(1.0, 0.7, smoothstep(0.8, 0.95, joints))).mul(mix(0.72, 1.1, stain));
        rock.mulAssign(mix(float(1.0), structure, face.mul(float(1).sub(strata.mul(0.5)))));
        rock.assign(mix(rock, rock.mul(C('#7f8a5a')).mul(2.2), smoothstep(0.55, 0.9, nMid).mul(0.25).mul(float(1).sub(strata)).mul(float(1).sub(volcanic))));
        // sea cliffs and stacks are darker and wet where the swell reaches
        rock.mulAssign(mix(1.0, 0.5, smoothstep(3.5, 0.2, h).mul(coast)));
        col.assign(mix(col, rock, rockW));
        // seabed
        const bed = mix(C('#b3a27c'), C('#5f6a5e'), smoothstep(-1.0, -14.0, h));
        col.assign(mix(col, mix(bed, rock.mul(0.8), rockW), smoothstep(0.2, -0.6, h)));
        // the strip the water keeps wet
        const damp = smoothstep(0.75, 0.05, h).mul(smoothstep(-0.6, 0.0, h));
        col.mulAssign(mix(1.0, 0.58, damp));
        // crevices
        col.mulAssign(mix(0.86, 1.0, smoothstep(0.1, 0.6, mix(gr.b, rockH, rockW))));
        // and the shade that gathers round the foot of whatever has been stood on the ground
        if (footprints) col.mulAssign(float(1).sub(contact.mul(0.42)));
        if (FINE) col.mulAssign(mix(1.0, mix(0.66, 1.16, smoothstep(0.2, 0.75, fine.b)), fineK.mul(rockW)));
        // the big joints hold shade and damp, the faces between them weather pale
        col.mulAssign(mix(1.0, mix(0.7, 1.1, smoothstep(0.1, 0.56, macroH)), rockW.mul(0.9).mul(float(1).sub(strata.mul(0.75)))));
        return col;
    })();

    const roughness = Fn(() => {
        const damp = smoothstep(0.75, 0.0, h);
        return mix(mix(mix(float(0.93), float(0.8), rockW), 1.0, pit), 0.32, damp.mul(0.8));
    })();

    // detail normals fade with distance (they would only shimmer out there)
    const normalWorld = Fn(() => {
        const fade = smoothstep(420.0, 60.0, dist);
        const g1 = gr.rg.mul(2).sub(1), g2 = grFar.rg.mul(2).sub(1), r0 = rkFar.rg.mul(2).sub(1);
        // (its grit is half pebbles: on a beach they would stand in the sand like blisters)
        const flat = g1.mul(0.16).mul(fade).mul(float(1).sub(beachW.mul(smoothstep(12.0, 4.0, dist).mul(-0.35).add(1)))).add(g2.mul(0.16)).add(r0.mul(0.22)).mul(float(1).sub(rockW.mul(0.6)));
        const ry = rkY.rg.mul(2).sub(1), rx = rkX.rg.mul(2).sub(1), rz = rkZ.rg.mul(2).sub(1);
        const s = rockW.mul(1.5).mul(mix(0.45, 1.0, fade));
        const n = vec3(n0).toVar();
        n.x.addAssign(flat.x.mul(tw.y)); n.z.addAssign(flat.y.mul(tw.y));
        n.x.addAssign(ry.x.mul(tw.y).mul(s)); n.z.addAssign(ry.y.mul(tw.y).mul(s));
        n.z.addAssign(rx.x.mul(tw.x).mul(s)); n.y.addAssign(rx.y.mul(tw.x).mul(s));
        n.x.addAssign(rz.x.mul(tw.z).mul(s)); n.y.addAssign(rz.y.mul(tw.z).mul(s));
        {
            // the big blocks: each face of the hill leans by the slope of the stone drawn large on it
            // (lava rock is rubble and ash, not jointed cliff; and the mesas are laid in beds, which joints running every
            // way across them were painted over like charcoal)
            const sM = rockW.mul(1.9).mul(mix(1.0, 0.5, volcanic)).mul(mix(1.0, 0.22, strata)), m0 = r0.mul(tw.y).mul(sM);
            n.x.addAssign(m0.x); n.z.addAssign(m0.y);
            if (MACRO) {
                const mx = mkX.rg.mul(2).sub(1).mul(tw.x).mul(sM), mz = mkZ.rg.mul(2).sub(1).mul(tw.z).mul(sM);
                n.z.addAssign(mx.x); n.y.addAssign(mx.y.mul(MY));
                n.x.addAssign(mz.x); n.y.addAssign(mz.y.mul(MY));
            }
        }
        if (FINE) {
            // (each face tilts by the fine stone's own slope: across it, and up or along it)
            const f = fine.rg.mul(2).sub(1).mul(fineK).mul(rockW).mul(1.1);
            n.x.addAssign(f.x.mul(tw.y.add(tw.z))); n.z.addAssign(f.y.mul(tw.y).add(f.x.mul(tw.x))); n.y.addAssign(f.y.mul(tw.x.add(tw.z)));
        }
        // beds stand out as ledges: lit on top, shaded underneath
        const bu = h.div(5.2).add(nBroad.mul(5.5)).add(nMid.mul(1.6)).add(rockH.mul(0.5)), bf = fract(bu);
        const lip = smoothstep(0.16, 0.0, bf).sub(smoothstep(0.84, 1.0, bf));
        const bedsHere = smoothstep(0.38, 0.62, texture(noiseTex, xz.mul(1 / 83)).g).mul(float(1).sub(smoothstep(0.1, 0.4, volcanic)));
        n.y.addAssign(lip.mul(0.8).mul(bedsHere).mul(rockW).mul(float(1).sub(tw.y)).mul(mix(0.5, 1.0, fade)));
        // the coloured beds weather back at different rates: each is a step, lit on its tread and shaded under its lip
        n.y.addAssign(beds.a.mul(0.85).mul(max(strata, pit)).mul(rockW).mul(float(1).sub(tw.y)));
        return normalize(n);
    })();

    mat.roughnessNode = roughness; matte(mat, roughness);
    mat.metalnessNode = float(0);
    mat.normalNode = normalWorld.transformDirection(cameraViewMatrix);
    mat.aoNode = footprints ? aoMacro.mul(float(1).sub(contact.mul(0.5))) : aoMacro;
    mat.envMapIntensity = 1;
    // Where a lake of lava stands against the crater's wall the rock is black with what has splashed on it, and lit close
    // over the melt, where it looks at it (x: the lake's level, y: how hot; set by whoever owns the lake).
    {
        const over = h.sub(uLava.x), pitted = smoothstep(74.0, 66.0, vDist).mul(volcanic), away = vec2(VOLCANO.x, VOLCANO.z).sub(xz);
        const looks = clamp(dot(normalWorld.xz, normalize(away)).mul(0.75).sub(normalWorld.y.mul(0.55)).add(0.25), 0.0, 1.0);
        mat.colorNode = albedo.mul(mix(vec3(1.0), vec3(0.34, 0.33, 0.35), smoothstep(11.0, 2.0, over.add(rockH.sub(0.5).mul(6.0))).mul(pitted)));
        mat.emissiveNode = vec3(1.0, 0.2, 0.03).mul(exp(max(over, 0.0).div(-1.8))).mul(smoothstep(-1.5, 0.4, over)).mul(looks).mul(pitted).mul(mix(1.0, 0.2, smoothstep(0.2, 0.6, rockH))).mul(uLava.y).mul(0.8);
    }
}
