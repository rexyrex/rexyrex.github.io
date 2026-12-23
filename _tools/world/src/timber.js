// Carpentry: beams, boards, poles, and the iron and rope that go with them, however many there are drawn as one.
// Each piece of wood is its own piece: cut from another part of the plank, a little lighter or darker than its
// neighbour, silver where the weather gets at it, dark at the sawn ends where it drinks; and one that has been in the
// fire is black, split into scales, with the glow in the splits.
import * as THREE from 'three/webgpu';
import { attribute, texture, uniform, vec2, vec3, float, mix, max, abs, saturate, sin, fract, fwidth, positionWorld, normalWorld } from 'three/tsl';
import { smoothstep, time } from './tsl.js';
import { reliefNormal } from './fx.js';
import { bundle } from './stone.js';
import { box, rod, place } from './shapes.js';
import { WOOD, BARK, CRUST, MOSS, pattern } from './kit.js';
import { lerp } from './noise.js';

const lin = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };

export function createTimber({ surf, noiseTex, rnd, heat = uniform(0), moss = 0.4 }) {
    // at: across and along the grain, in metres. tint: colour. kind: what it is (1 wood, 2 bark, 0 anything
    // plain), roughness, metalness, a number of its own. more: how charred, and how near an end
    const b = bundle({ at: 2, tint: 3, kind: 4, more: 2 });
    const api = {
        // a sawn piece w by h by d, its grain along the longest side
        beam(w, h, d, m, colour, { bevel = 0.008, tone = 0.16, rough = 0.85 } = {}) {
            const p = box(w, h, d, bevel), n = p.p.length / 3, L = Math.max(w, h, d), ax = L === w ? 0 : L === h ? 1 : 2, at = [], more = [], c = lin(colour), k = lerp(1 - tone, 1 + tone, rnd()), id = rnd();
            for (let i = 0; i < n; i++) { const q = [p.p[i * 3], p.p[i * 3 + 1], p.p[i * 3 + 2]], a = [Math.abs(p.n[i * 3]), Math.abs(p.n[i * 3 + 1]), Math.abs(p.n[i * 3 + 2])], o = [0, 1, 2].filter((x) => x !== ax), end = a[ax] > 0.8; at.push(end ? q[o[0]] : a[o[0]] > a[o[1]] ? q[o[1]] : q[o[0]], end ? q[o[1]] * 0.2 : q[ax]); more.push(0, end ? 1 : 0); }
            b.add(p, m, { at, tint: c.map((v) => v * k), kind: [1, rough, 0, id], more }); return api;
        },
        // a round piece along a path; `char(t)`: how burnt it is along its length; bark: still in its bark
        pole(path, r, colour, m = null, { round = 9, steps = 8, char = null, bark = false, rough = 0.88, straight = false, wood = true, metal = 0, r2 = r } = {}) {
            const p = rod(path, r, r2, { round, steps, straight }), n = p.p.length / 3, at = [], more = [], R = typeof r === 'function' ? r(0.5) : r, body = ((straight ? path.length - 1 : steps) + 1) * (round + 1); let len = 0.001; for (let i = 0; i < n; i++) len = Math.max(len, p.uv[i * 2 + 1]);
            for (let i = 0; i < n; i++) { if (i < body) at.push(p.uv[i * 2] * 6.283 * R, p.uv[i * 2 + 1]); else at.push(p.p[i * 3] + p.p[i * 3 + 2] * 0.7, p.p[i * 3 + 1]); more.push(char ? char(p.uv[i * 2 + 1] / len) : 0, i >= body ? 1 : 0); }
            b.add(p, m, { at, tint: lin(colour), kind: [wood ? (bark ? 2 : 1) : 0, rough, metal, rnd()], more }); return api;
        },
        // anything else, in one plain stuff
        thing(p, m, colour, { rough = 0.6, metal = 0, kind = 0 } = {}) { const at = []; for (let i = 0; i < p.p.length / 3; i++) at.push(p.p[i * 3] + p.p[i * 3 + 2], p.p[i * 3 + 1]); b.add(p, m, { at, tint: lin(colour), kind: [kind, rough, metal, rnd()] }); return api; },
        mesh(name) {
            const at = attribute('at', 'vec2'), tint = attribute('tint', 'vec3'), kind = attribute('kind', 'vec4'), more = attribute('more', 'vec2'), P = positionWorld, N = normalWorld;
            const id = kind.w, wood = saturate(kind.x), bark = saturate(kind.x.sub(1)), char = more.x, off = vec2(id.mul(7.3), id.mul(3.1));
            const Z = vec3(0), g = surf.along(WOOD, vec2(at.x.mul(0.95), at.y.mul(0.42)).add(off), Z, Z), bk = surf.along(BARK, at.mul(1.1).add(off), Z, Z), cr = surf.along(CRUST, vec2(at.x.mul(1.6), at.y.mul(1.1)).add(off), Z, Z);
            // the grain: long fibres, finer than the picture has them, and the checks that open along them
            const fib = texture(noiseTex, vec2(at.x.mul(4.7), at.y.mul(0.21)).add(off)), fine = texture(noiseTex, vec2(at.x.mul(17), at.y.mul(0.6)).add(off)).g, close = smoothstep(0.02, 0.004, fwidth(at.x).add(fwidth(at.y).mul(0.2)));
            const check = smoothstep(0.1, 0.0, abs(fib.b.sub(0.5))).mul(smoothstep(0.5, 0.75, fib.r)).mul(close);
            const old = texture(noiseTex, vec2(P.x.add(P.z).mul(0.21), P.y.mul(0.13))), out = smoothstep(0.3, 0.9, N.y).mul(0.55).add(old.r.mul(0.7));
            let c = tint.mul(mix(vec3(1), pattern(g.rgb, WOOD).mul(0.55).add(0.45), 0.75)).mul(mix(1, fine.mul(0.8).add(0.6), close.mul(0.8).add(0.2)));
            const grey = c.dot(vec3(0.33)); c = mix(c, vec3(1.12, 1.08, 1.0).mul(grey.mul(1.25).add(0.018)), smoothstep(0.35, 0.95, out).mul(0.75));
            c = c.mul(check.mul(0.75).oneMinus()).mul(more.y.mul(0.45).oneMinus());
            const ms = surf.above(MOSS, P.xz, 1.6), green = smoothstep(0.62, 0.8, old.g.mul(0.6).add(N.y.mul(0.35)).add(old.b.mul(0.15))).mul(moss);
            c = mix(c, ms.rgb.mul(vec3(0.6, 0.68, 1.5)), green);
            c = mix(c, bk.rgb.mul(1.1).mul(bk.h.mul(0.8).add(0.35)), bark.mul(more.y.oneMinus()));
            // burnt: scales, each a pillow with a split round it; ash on what is most burnt, and the heat in the splits
            const sq = vec2(at.x.mul(13), at.y.mul(9).add(id.mul(3))).add(texture(noiseTex, at.mul(0.9)).rg.mul(1.6)), f = abs(fract(sq).sub(0.5)), split = smoothstep(0.36, 0.49, max(f.x, f.y)), burnt = smoothstep(0.15, 0.6, char.add(fib.g.sub(0.5).mul(0.5)));
            const ash = smoothstep(0.58, 0.84, char.mul(0.55).add(cr.h.mul(0.3)).add(N.y.mul(0.2)).add(fib.r.sub(0.5).mul(0.5)));
            c = mix(c, mix(vec3(0.011, 0.01, 0.01), vec3(0.62, 0.56, 0.48), ash.mul(0.85)).mul(split.mul(0.55).oneMinus()), burnt);
            const plain = tint.mul(old.g.mul(0.35).add(0.82)), m = new THREE.MeshStandardNodeMaterial();
            m.colorNode = mix(plain, c, wood);
            m.roughnessNode = mix(kind.y.add(old.g.sub(0.5).mul(0.2)), mix(float(0.88), float(0.6), burnt.mul(ash.oneMinus())), wood);
            m.metalnessNode = kind.z;
            const breath = sin(time.mul(1.7).add(id.mul(40)).add(at.y.mul(7))).mul(0.2).add(0.8);
            // (in daylight only the hottest of it shows, as a dull red here and there low down and between the scales)
            const live = smoothstep(0.62, 0.8, texture(noiseTex, at.mul(vec2(1.3, 2.1)).add(off)).g.mul(0.75).add(char.mul(0.25))).mul(smoothstep(0.35, -0.3, N.y));
            m.emissiveNode = vec3(1.0, 0.11, 0.012).mul(split.mul(0.8).add(0.2)).mul(smoothstep(0.7, 1, char)).mul(live).mul(heat).mul(breath).mul(wood).mul(1.3);
            m.normalNode = reliefNormal(mix(g.h.mul(0.006).add(fine.mul(0.0012)).sub(check.mul(0.005)), bk.h.mul(0.03), bark).sub(split.mul(burnt).mul(0.01)).mul(wood), close.mul(0.75).add(0.25));
            const mesh = new THREE.Mesh(b.geometry(), m); mesh.name = name; mesh.castShadow = mesh.receiveShadow = true; return mesh;
        },
    };
    return api;
}
export { place };
