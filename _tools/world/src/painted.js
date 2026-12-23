// The ground without photographs: colour, roughness and relief worked out from the island's own maps and a
// few textures of noise. The smallest tier draws it, and so does any other when the scans in ground.js did
// not arrive.
import {
    Fn, texture, vec2, vec3, float, floor, fract, mix, max, abs, normalize, pow, sqrt, positionWorld, cameraPosition, cameraViewMatrix, length, sin, atan,
} from 'three/tsl';
import * as THREE from 'three/webgpu';
import { smoothstep } from './tsl.js';
import { VOLCANO } from './island.js';

const C = (hex) => { const c = new THREE.Color(hex); return vec3(c.r, c.g, c.b); };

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
    const nMid = texture(noiseTex, xz.mul(1 / 31)).g;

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

    // strata: beds of uneven thickness that follow height and bend a little; each bed's lower
    // edge is shaded like the ledge it weathers into
    const strataColor = Fn(() => {
        const y = h.add(nBroad.mul(6.0)).add(rockH.mul(1.2));
        const u = y.div(11.0).add(sin(y.div(31.0)).mul(0.55));
        const band = fract(u);
        const beds = mix(mix(C('#a08a70'), C('#8a7260'), smoothstep(0.14, 0.32, band)), mix(C('#ae9d86'), C('#7e6b5c'), smoothstep(0.62, 0.84, band)), smoothstep(0.38, 0.56, band));
        const lam = sin(y.mul(3.7)).mul(0.5).add(0.5).mul(sin(y.mul(9.1).add(1.7)).mul(0.5).add(0.5));
        const ledge = smoothstep(0.0, 0.05, band).mul(smoothstep(0.26, 0.2, band).mul(0.25).add(0.75));
        return beds.mul(mix(0.82, 1.06, lam)).mul(mix(0.55, 1.0, ledge)).mul(mix(0.8, 1.1, nMid));
    });

    // the volcano's skin: old flows run down it as dark channels between paler ash, and the
    // rock near the rim has baked red
    const vAng = atan(P.z.sub(VOLCANO.z), P.x.sub(VOLCANO.x)).div(6.2832);
    const vDist = length(xz.sub(vec2(VOLCANO.x, VOLCANO.z)));
    const flows = texture(noiseTex, vec2(vAng.mul(7.0), vDist.mul(0.0011))).b;            // long down the slope, narrow across it
    const flows2 = texture(noiseTex, vec2(vAng.mul(19.0).add(0.3), vDist.mul(0.0032))).r;
    const volcanoRock = Fn(() => {
        const ashC = mix(C('#5d5650'), C('#7c7268'), nMid);
        const flowC = mix(C('#17161a'), C('#2c2a2c'), rockH);
        const outside = smoothstep(62.0, 100.0, vDist).mul(smoothstep(0.5, 0.25, slope));
        const k = mix(smoothstep(0.35, 0.7, rockH), smoothstep(0.3, 0.62, flows.mul(0.7).add(flows2.mul(0.3))), outside);
        const c = mix(ashC, flowC, k).toVar();
        c.assign(mix(c, C('#5a3428'), smoothstep(150.0, 60.0, vDist).mul(smoothstep(0.35, 0.7, flows2)).mul(0.7)));
        return c.mul(mix(0.78, 1.1, grFar.b));
    });

    const albedo = Fn(() => {
        const soil = mix(C('#43352a'), C('#62503a'), nMid);
        const dust = mix(C('#9c8669'), C('#b7a283'), nMid);
        const bare = mix(mix(soil, volcanoRock(), smoothstep(0.25, 0.7, volcanic)), dust, strata).toVar();
        const prairie = mix(C('#4c5527'), C('#7b733c'), nBroad.mul(0.55).add(nMid.mul(0.45)));
        // under the trees: leaf mould, darker where it stays damp, mossy in patches
        const under = mix(mix(C('#2b2a1c'), C('#4a3d27'), nMid), C('#2f4220'), smoothstep(0.45, 0.75, nBroad).mul(0.6));
        const col = mix(bare, prairie, cover.mul(float(1).sub(volcanic.mul(0.7)))).toVar();
        col.assign(mix(col, under, forest.mul(0.92)));
        // patches of drier and damper ground, wide enough to see from the air
        col.mulAssign(mix(0.8, 1.12, nBroad.mul(0.6).add(grFar.b.mul(0.4))));
        col.mulAssign(mix(0.92, 1.05, gr.b));
        // grain: soil is crumbs, not clay
        col.mulAssign(mix(1.0, mix(0.8, 1.12, texture(groundTex, xz.mul(1 / 0.47)).b), smoothstep(40.0, 6.0, dist)));
        // mud by fresh water, sand by the sea
        col.assign(mix(col, C('#4a4030'), wet.mul(smoothstep(4.0, 0.6, h)).mul(0.75).mul(float(1).sub(forest.mul(0.6)))));
        const sand = mix(C('#a8956f'), C('#c6b48e'), nMid.mul(0.5).add(grFar.b.mul(0.5))).mul(mix(0.9, 1.06, nBroad));
        col.assign(mix(col, sand, beachW));
        // the line the last tide left: darker, with weed
        col.assign(mix(col, C('#5d5440'), beachW.mul(smoothstep(0.12, 0.0, abs(h.sub(1.15).add(nMid.sub(0.5).mul(0.5))))).mul(0.55)));
        col.assign(mix(col, C('#8f7f61'), trail.mul(0.85)));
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
        return mix(mix(float(0.93), float(0.8), rockW), 0.32, damp.mul(0.8));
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
        // the mesas' coloured beds weather back at different rates: each is a step, lit on its tread and
        // shaded under its lip (the same bands the colour is painted in)
        const sy = h.add(nBroad.mul(6.0)).add(rockH.mul(1.2)), sb = fract(sy.div(11.0).add(sin(sy.div(31.0)).mul(0.55)));
        n.y.addAssign(smoothstep(0.12, 0.0, sb).sub(smoothstep(0.88, 1.0, sb)).mul(0.85).mul(strata).mul(rockW).mul(float(1).sub(tw.y)));
        return normalize(n);
    })();

    mat.colorNode = albedo;
    mat.roughnessNode = roughness;
    mat.metalnessNode = float(0);
    mat.normalNode = normalWorld.transformDirection(cameraViewMatrix);
    mat.aoNode = footprints ? aoMacro.mul(float(1).sub(contact.mul(0.5))) : aoMacro;
    mat.envMapIntensity = 1;
    // where a lake of lava stands against the crater's wall the rock is hot: a band of dull red just above the
    // surface, brightest in its cracks (x: the lake's level, y: how hot; set by whoever owns the lake)
    {
        const over = h.sub(uLava.x);
        const hot = smoothstep(5.5, 0.0, over).mul(smoothstep(-1.5, 0.4, over)).mul(smoothstep(66.0, 52.0, vDist)).mul(volcanic);
        mat.emissiveNode = vec3(1.0, 0.17, 0.02).mul(hot.mul(hot)).mul(mix(1.0, 0.2, smoothstep(0.2, 0.6, rockH))).mul(uLava.y);
    }
}
