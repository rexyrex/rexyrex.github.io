// The rock in the lagoon that the speakers stand on. Where the scans are at hand it is a real one (a sea rock,
// its top worn level for the stack), with blocks that have broken off it lying against its foot and two more by themselves; without them it is a
// boulder worked out as a dome over an outline that wanders. Either way it is dry and pale on top, dark and
// smooth as far up as the rings wash it, green where the water always stands, and it keeps the light off itself
// under the stack.
//
// Everything is in the stack's own space: the origin in the middle under it, on the water's surface (y = 0).
import * as THREE from 'three/webgpu';
import { texture, attribute, uv, vec2, vec3, mix, abs, max, min, length, pow, saturate, positionGeometry, normalGeometry, transformNormalToView, normalize, float, cross } from 'three/tsl';
import { smoothstep } from './tsl.js';
import { MOSS, ROCK, LICHEN, over, pattern } from './kit.js';
import { block } from './stone.js';

import { mulberry32 } from './noise.js';
const lerp = (a, b, t) => a + (b - a) * t;
const ss = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const TAU = Math.PI * 2;

// swing: how far the stack is turned out of the way its two or three small stones were laid out for (they lie where they
// look best from the shore, whichever way the music plays); top: how high the seat is; seat: half its width and depth; bed(x, z): the lagoon's floor; fine: 2, 1, 0
export function createSkerry({ kit, surf, rockTex, noiseTex, swing = 0, top: TOP, seat: [SW, SD], bed, fine }) {
    const p = [], n = [], u = [], plain = [], turn = [], idx = [];
    const vert = (x, y, z, a = 0, b = 0, q = [0, 0, 0, 1]) => { p.push(x, y, z); n.push(0, 1, 0); u.push(a, b); turn.push(...q); return p.length / 3 - 1; };
    if (kit) {
        const g = kit.rock.geometry, gp = g.attributes.position, gu = g.attributes.uv, gn = g.attributes.normal, SEAT = 0.985;
        // the scan ends in a wall let down from its edge, along which its picture is drawn out into streaks: the corners
        // of such triangles (much rock, next to no picture) are marked, and get plain stone
        const gi = g.index, wall = new Float32Array(gp.count), A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
        for (let i = 0; i < gi.count; i += 3) {
            const a = gi.getX(i), b = gi.getX(i + 1), c = gi.getX(i + 2), area = B.fromBufferAttribute(gp, b).sub(A.fromBufferAttribute(gp, a)).cross(C.fromBufferAttribute(gp, c).sub(A)).length();
            const seen = Math.abs((gu.getX(b) - gu.getX(a)) * (gu.getY(c) - gu.getY(a)) - (gu.getX(c) - gu.getX(a)) * (gu.getY(b) - gu.getY(a)));
            if (seen < area * 0.008) wall[a] = wall[b] = wall[c] = 1;
        }
        const P = new THREE.Vector3(), N = new THREE.Vector3(), Q = new THREE.Quaternion(), E = new THREE.Euler();
        // [x, z, how high its seat stands, its size across and up, turned by]
        for (const [x, z, y, k, ky, ex, ey, ez] of [[0.3, -0.2, TOP, 3.1, 2.4, 0, 0.12, 0]]) {
            const at = p.length / 3, C0 = new THREE.Vector3(x, 0, z); Q.setFromEuler(E.set(ex, ey, ez));
            for (let i = 0; i < gp.count; i++) {
                P.set(gp.getX(i) * k, (gp.getY(i) - SEAT) * ky, gp.getZ(i) * k).applyQuaternion(Q); N.set(gn.getX(i) / k, gn.getY(i) / ky, gn.getZ(i) / k).normalize().applyQuaternion(Q);
                n[vert(P.x + C0.x, P.y + y, P.z + C0.z, gu.getX(i), gu.getY(i), Q.toArray()) * 3] = N.x; n[p.length - 2] = N.y; n[p.length - 1] = N.z; plain.push(wall[i]);
            }
            for (let i = 0; i < g.index.count; i++) idx.push(at + g.index.getX(i));
        }
        // What has broken off it: blocks with fresh, flat faces and sharp corners. They lie against its foot, where the scan has
        // nothing but a straight wall, and two or three by themselves further out. [x, z, how high it stands out, width, height,
        // depth, tipped by]; the ones at the foot are put where the wall meets the water, at the angle given
        const reach = (a) => { let r = 2; for (let i = 0; i < p.length; i += 3) { if (Math.abs(p[i + 1]) > 0.5) continue; const x = p[i], z = p[i + 2], l = Math.hypot(x, z); if (Math.abs(Math.atan2(Math.sin(Math.atan2(z, x) - a), Math.cos(Math.atan2(z, x) - a))) < 0.16 && l > r) r = l; } return r; };
        const rnd = mulberry32(4711), lies = [], W = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), swing);
        for (let i = 0, a = 0.2; i < 13; i++) { a += lerp(0.3, 0.66, rnd()); const s = lerp(0.55, 1.5, rnd() ** 1.4), r = reach(a) + lerp(-0.42, 0.12, rnd()) * s; lies.push([Math.cos(a) * r, Math.sin(a) * r, lerp(0.1, 0.62, rnd()) * Math.min(1, s), s * lerp(0.9, 1.5, rnd()), s * lerp(0.75, 1.1, rnd()), s, lerp(-0.35, 0.35, rnd()), 1.57 - a + lerp(-0.5, 0.5, rnd()), lerp(-0.3, 0.3, rnd()), 0]); }
        lies.push([-7.0, 1.6, 0.5, 3.0, 1.5, 1.9, 0.2, 2.2, 0.3, 1], [-5.9, 2.7, 0.2, 1.2, 0.9, 0.9, -0.2, 0.7, 0.24, 1], [7.0, -2.4, 0.56, 3.0, 1.5, 1.8, -0.2, 0.5, 0.3, 1], [8.6, -1.4, 0.24, 1.7, 1.1, 1.3, -0.25, 2.7, 0.34, 1], [-5.6, 4.6, 0.16, 1.1, 0.8, 0.9, 0.24, 0.9, -0.2, 1]);
        lies.forEach(([x, z, up, w, h, d, ex, ey, ez, far], i) => {
            const b = block({ w, h, d, seg: fine > 1 ? [12, 8, 10] : fine ? [8, 5, 6] : [6, 4, 5], seed: 900 + i * 13, round: 0.004, chips: 18, bite: 0.72, rough: 0.035 * Math.min(1, d), grain: 0.42 });
            Q.setFromEuler(E.set(ex, ey, ez)); const C0 = new THREE.Vector3(x, 0, z); if (far) { Q.premultiply(W); C0.applyQuaternion(W); }
            let top = -9; const V = []; for (let j = 0; j < b.count; j++) { P.fromArray(b.p, j * 3); P.y -= h / 2; P.applyQuaternion(Q); if (P.y > top) top = P.y; V.push(P.x, P.y, P.z); }
            // (a break has edges: a corner belongs to several faces, and has a normal of its own for each that turns away far enough)
            const F = [], of = Array.from({ length: b.count }, () => []), had = new Map();
            for (let f = 0; f < b.idx.length; f += 3) { const [a, c, e] = [b.idx[f] * 3, b.idx[f + 1] * 3, b.idx[f + 2] * 3]; A.fromArray(V, a); B.fromArray(V, c).sub(A); C.fromArray(V, e).sub(A); F.push(B.clone().cross(C)); for (let c2 = 0; c2 < 3; c2++) of[b.idx[f + c2]].push(f / 3); }
            for (let f = 0; f < b.idx.length; f++) {
                const j = b.idx[f], own = F[f / 3 | 0], l = own.length() || 1; N.set(0, 0, 0); for (const o of of[j]) if (F[o].dot(own) > 0.86 * l * F[o].length()) N.add(F[o]); if (N.lengthSq() < 1e-14) N.set(0, 1, 0); N.normalize();
                const key = j + '|' + N.toArray().map((v) => Math.round(v * 40)); let v = had.get(key);
                if (v === undefined) { v = vert(C0.x + V[j * 3], V[j * 3 + 1] - top + up, C0.z + V[j * 3 + 2]); had.set(key, v); n[v * 3] = N.x; n[v * 3 + 1] = N.y; n[v * 3 + 2] = N.z; plain.push(1 + b.wear[j * 2] * 0.9); }
                idx.push(v);
            }
        });
    } else {
        const h2 = (i, j) => { let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
        // weathered rock parts along its joints: the surface is a patchwork of nearly flat faces, each set and tilted
        // its own way, and the edges between them are worn round
        const facet = (x, z, cell, seed) => {
            const gx = x / cell, gz = z / cell, ix = Math.floor(gx), iz = Math.floor(gz);
            let d1 = 1e9, d2 = 1e9, v1 = 0, v2 = 0;
            for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
                const cx = ix + i, cz = iz + j, dx = gx - (cx + 0.15 + 0.7 * h2(cx + seed, cz)), dz = gz - (cz + 0.15 + 0.7 * h2(cx, cz + seed + 31)), d = Math.hypot(dx, dz);
                const v = h2(cx + seed + 7, cz - 13) - 0.5 + dx * (h2(cx - 5, cz + seed + 3) - 0.5) * 1.5 + dz * (h2(cx + 11, cz - seed - 9) - 0.5) * 1.5;
                if (d < d1) { d2 = d1; v2 = v1; d1 = d; v1 = v; } else if (d < d2) { d2 = d; v2 = v; }
            }
            return lerp((v1 + v2) / 2, v1, ss(0, 0.22, d2 - d1));
        };
        const boulder = (cx, cz, rx, rz, NR, NS, seed, top) => {
            const c0 = vert(cx, top(cx, cz), cz);
            for (let j = 1; j <= NR; j++) {
                const w = Math.pow(j / NR, 0.8), base = Math.pow(Math.max(0, 1 - Math.pow(w, 4.2)), 0.62);
                for (let i = 0; i < NS; i++) {
                    const a = (i / NS) * TAU, R = (1 + 0.1 * Math.sin(2 * a + seed) + 0.07 * Math.sin(3 * a + seed * 2.3) + 0.04 * Math.sin(5 * a + seed * 4.1)) / Math.hypot(Math.cos(a) / rx, Math.sin(a) / rz);
                    const x = cx + Math.cos(a) * R * w, z = cz + Math.sin(a) * R * w;
                    vert(x, lerp(bed(x, z) - 0.5, top(x, z), base), z);
                }
            }
            for (let i = 0; i < NS; i++) idx.push(c0, c0 + 1 + ((i + 1) % NS), c0 + 1 + i);
            for (let j = 1; j < NR; j++) for (let i = 0; i < NS; i++) { const a = c0 + 1 + (j - 1) * NS + i, e = c0 + 1 + (j - 1) * NS + ((i + 1) % NS); idx.push(a, e, a + NS, e, e + NS, a + NS); }
        };
        boulder(0, 0, 4.4, 4.0, fine ? 32 : 24, fine ? 80 : 56, 0.7, (x, z) => {
            const rough = 0.4 * facet(x, z, 1.9, 3) + 0.14 * facet(x + 40, z - 17, 0.8, 11), hump = 0.6 * Math.exp(-(((x + 3.0) / 1.3) ** 2 + ((z + 1.4) / 1.6) ** 2));
            const seat = 1 - ss(0, 1.3, Math.hypot(Math.max(0, Math.abs(x) - SW - 0.25), Math.max(0, Math.abs(z) - SD - 0.25)));
            return lerp(TOP + 0.05 + rough + hump, TOP, seat);
        });
        for (const [cx, cz, rx, rz, h, seed] of [[-6.0, 2.3, 1.7, 1.25, 0.5, 2], [5.6, -1.7, 1.4, 1.0, 0.56, 8]]) boulder(cx, cz, rx, rz, 10, fine ? 28 : 20, seed, (x, z) => h * (1 + 0.5 * facet(x, z, 1.0, seed * 5)));
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); geo.setAttribute('turn', new THREE.Float32BufferAttribute(turn, 4)); geo.setIndex(idx);
    if (kit) geo.setAttribute('plain', new THREE.Float32BufferAttribute(plain, 1)); else geo.computeVertexNormals();

    const m = new THREE.MeshStandardNodeMaterial(), pg = positionGeometry, slow = texture(noiseTex, pg.xz.mul(0.06)), fleck = texture(noiseTex, pg.xz.mul(0.9).add(pg.y.mul(0.5)));
    let bare, N;
    if (kit) {
        // the scan's own picture is as coarse as a finger: closer than that, the grain of the same kind of rock on top
        const t = attribute('turn', 'vec4'), o = texture(kit.rock.n, uv()).rgb.mul(2).sub(1), grain = surf.around(ROCK, pg, normalGeometry, 0.8);
        const raw = attribute('plain', 'float'), k = smoothstep(0.02, 0.5, raw), edge = saturate(raw.sub(1)), crack = surf.around(ROCK, pg.mul(vec3(1, 0.7, 1)).add(3.1), normalGeometry, 2.6);
        N = normalize(mix(o.add(cross(t.xyz, cross(t.xyz, o).add(o.mul(t.w))).mul(2)), normalGeometry, k).add(grain.bend.mul(k.mul(0.7).add(0.35))).add(crack.bend.mul(k.mul(0.75))));
        const rgb = texture(kit.rock.c, uv()).rgb, grey = rgb.dot(vec3(0.3, 0.55, 0.15)), g = pattern(grain.rgb, ROCK).dot(vec3(0.333));
        bare = { rgb: mix(mix(rgb, vec3(1.06, 1, 0.92).mul(grey), 0.6).mul(g.mul(0.4).add(0.6)).mul(1.15), vec3(0.125, 0.115, 0.1).mul(g.mul(0.6).add(pattern(crack.rgb, ROCK).dot(vec3(0.333)).mul(0.5))).mul(edge.mul(0.7).add(0.92)).mul(smoothstep(0.2, 0.42, crack.h).mul(0.5).add(0.5)), k), h: grain.h, bend: vec3(0) };
    } else {
        const w = pow(abs(normalGeometry), vec3(4.0)), ws = w.x.add(w.y).add(w.z);
        const three = (s) => { const y = texture(rockTex, pg.xz.mul(s)), x = texture(rockTex, pg.zy.mul(s)), z = texture(rockTex, pg.xy.mul(s)); return { h: y.b.mul(w.y).add(x.b.mul(w.x)).add(z.b.mul(w.z)).div(ws), n: vec3(y.r.sub(0.5), 0, y.g.sub(0.5)).mul(w.y).add(vec3(0, x.g.sub(0.5), x.r.sub(0.5)).mul(w.x)).add(vec3(z.r.sub(0.5), z.g.sub(0.5), 0).mul(w.z)).div(ws) }; };
        const wide = three(1 / 7.3), near = three(1 / 1.9);
        N = normalize(normalGeometry.add(wide.n.mul(0.4)).add(near.n.mul(0.4)));
        bare = { rgb: mix(vec3(0.12, 0.105, 0.085), vec3(0.32, 0.29, 0.235), wide.h.mul(0.55).add(near.h.mul(0.45))), h: near.h, bend: vec3(0) };
    }
    // the line the washing water keeps, uneven as the rock is
    const line = slow.b.sub(0.5).mul(0.22).add(fleck.r.sub(0.5).mul(0.1)).add(0.2), y = pg.y;
    const wet = smoothstep(line.add(0.045), line.add(0.01), y), under = smoothstep(line.sub(0.05), line.sub(0.25), y);
    // above it a band bleached with salt; lichen on what faces the sky and stays dry; weed below
    const salt = smoothstep(line.add(0.05), line.add(0.11), y).mul(smoothstep(line.add(0.34), line.add(0.14), y)).mul(fleck.b.mul(0.6).add(0.4));
    const crust = surf.above(LICHEN, pg.xz, 0.9), weed = surf.around(MOSS, pg, normalGeometry, 1.1);
    const dry = smoothstep(0.35, 0.62, y).mul(smoothstep(0.4, 0.75, N.y)).mul(smoothstep(0.44, 0.62, slow.g.mul(0.55).add(fleck.g.mul(0.45))));
    let s = over(bare, crust, dry.mul(0.75)); s = over(s, weed, under.mul(smoothstep(0.42, 0.62, fleck.g.mul(0.6).add(slow.r.mul(0.5)))).mul(0.7).mul(smoothstep(-0.75, -0.3, y)));
    const d = abs(pg.xz).sub(vec2(SW, SD)), sd = length(max(d, 0)).add(min(max(d.x, d.y), 0));       // (the stack keeps the sky, and the sun, off the rock under it)
    m.colorNode = s.rgb.mul(salt.mul(0.28).add(1)).mul(mix(1, 0.3, wet.mul(under.mul(-0.75).add(1)))).mul(smoothstep(-0.12, 0.3, sd).mul(0.6).add(0.4))
        // (under water it is silted over, as pale as the bed it runs out into: seen from the air it has no black outline)
        .mul(mix(vec3(1), vec3(1.25, 1.2, 1.0), under));
    // (it gleams only where it is wet and in the air: under water the water does the shining)
    m.roughnessNode = mix(mix(float(0.92), s.h.mul(-0.18).add(0.56), wet), 0.95, under);
    m.aoNode = smoothstep(-0.3, 1, sd).mul(0.8).add(0.2);
    m.normalNode = transformNormalToView(mix(N, normalGeometry, wet.mul(0.35)).normalize());
    return new THREE.Mesh(geo, m);
}
