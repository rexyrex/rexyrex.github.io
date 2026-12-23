// The camp behind the beach: two tents of waxed canvas on their poles and pegs, a fire in a ring of stones, and
// what people leave standing round one: logs to sit on, crates, split wood, an axe in its block, a kettle.
import * as THREE from 'three/webgpu';
import { Fn, Discard, attribute, step, atan, floor, frontFacing, select, texture, uv, vec2, vec3, vec4, float, mix, max, min, abs, sin, fract, exp, pow, cross, length, normalize, saturate, fwidth, positionGeometry, positionWorld, normalWorld, cameraPosition, transformNormalToView } from 'three/tsl';
import { smoothstep, time } from './tsl.js';
import { mulberry32, lerp } from './noise.js';
import { ember, reliefNormal, createSparks } from './fx.js';
import { bundle, block, part, perlin3 } from './stone.js';
import { turned, rod } from './shapes.js';
import { createTimber, place } from './timber.js';
import { createBanks, boxEdge } from './soil.js';
import { ROCK, over, bent, toView, pattern, LICHEN, FLAME } from './kit.js';

const at = place, P = Math.PI, ss = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---- the fire. In full sun a flame is thin: a skin of glowing soot that curls and tears, as bright as the sand behind it
// and hardly there against it, gold against anything dark. What shape it has comes from a film of one (see FLAME in
// kit.js), shown twice, the second time turned round, smaller and half a lap later, so that nobody sees it come round
// again. Between two moments of the film each is carried on by as far as the gas climbs in that time.
// Without the film it is drawn from noise: a handful of tongues, each with its own place in the hearth.
function createFire({ origin, radius: R, height: H, noiseTex, flame, amount, tongues, gathered }) {
    const g = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), m = new THREE.NodeMaterial(), o = vec3(...origin), rnd = mulberry32(77);
    m.transparent = true; m.depthWrite = false; m.fog = false; m.side = THREE.DoubleSide; m.forceSinglePass = true;
    m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor;
    // (where frames are gathered over time, the fourth channel says that what is here moves by itself: see temporal.js)
    if (gathered) { m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.ZeroFactor; }
    const tall = amount.mul(0.6).add(0.4).mul(H), to = cameraPosition.sub(o), right = normalize(vec3(to.z, 0, to.x.negate())), back = normalize(vec3(to.x, 0, to.z)).negate(), wide = tall.mul(FLAME.wide / FLAME.tall * 1.25);
    m.positionNode = o.add(right.mul(positionGeometry.x.mul(flame ? wide : float(R * 3.4)))).add(vec3(0, positionGeometry.y.mul(tall), 0));
    const alight = smoothstep(0, 0.2, amount);
    if (flame) {
        const N = FLAME.cols * FLAME.rows, cell = vec2(1 / FLAME.cols, 1 / FLAME.rows);
        // the soot at a place in the flame, x and y from 0 to 1, y upwards
        const soot = (x, y, clock) => {
            const at = clock.mul(30), i = floor(at), f = at.sub(i), climb = y.mul(0.011).add(0.022).mul(smoothstep(0.03, 0.25, y));
            const one = (k, yy) => { const q = fract(i.add(k).div(N)).mul(N).add(0.5).floor(), row = floor(q.div(FLAME.cols)), col = q.sub(row.mul(FLAME.cols)); return texture(flame, vec2(col.add(x.clamp(0.02, 0.98)), row.add(yy.clamp(0.01, 0.99).oneMinus())).mul(cell)).bias(-0.5).r; };
            return mix(one(0, y.sub(climb.mul(f))), one(1, y.add(climb.mul(f.oneMinus()))), f).mul(step(abs(x.sub(0.5)), 0.48)).mul(step(y, 0.99));
        };
        m.fragmentNode = Fn(() => {
            const x = uv().x.sub(0.5).mul(1.4), y = uv().y, gust = texture(noiseTex, vec2(time.mul(0.031), 0.61)).level(0).r.sub(0.5).mul(y.mul(y)).mul(0.5);
            const a = soot(x.sub(gust).add(0.5), y, time), b = soot(x.sub(gust).negate().div(0.72).add(0.62), y.div(0.7), time.mul(0.93).add(1.55)).mul(0.8), v = a.oneMinus().mul(b.oneMinus()).oneMinus().toVar();
            // A fire of a few logs burns in tongues, one to each gap between them: they leap by turns, sway more the higher they
            // reach, and end in a point. What the film has outside them is cut away, down to the bed, where they all run together
            const cut = float(0).toVar();
            for (const [cx, w, high, ph] of [[0.01, 0.15, 1.0, 0], [-0.19, 0.115, 0.7, 2.1], [0.2, 0.12, 0.8, 4.4], [-0.33, 0.085, 0.42, 5.2], [0.35, 0.085, 0.48, 1.2]]) {
                const leap = sin(time.mul(3.1 + ph * 0.37).add(ph * 3)).mul(0.14).add(sin(time.mul(6.7 - ph * 0.3).add(ph * 5)).mul(0.09)).add(0.8), h = y.div(leap.mul(high)), sway = sin(time.mul(2.3).add(ph).sub(h.mul(3.2))).mul(h.mul(h)).mul(0.075);
                cut.assign(max(cut, pow(h.oneMinus().max(0), 0.8).mul(smoothstep(-0.25, 0.25, h).mul(0.35).add(0.75)).sub(abs(x.sub(gust).sub(cx).sub(sway)).div(w))));
            }
            // (and the higher it gets the more it is torn: gaps open in it that climb with it, and what is above them flies off)
            const torn = texture(noiseTex, vec2(x.mul(0.52).add(0.3), y.mul(0.3).sub(time.mul(0.43)))).level(1.2).g.mul(0.65).add(texture(noiseTex, vec2(x.mul(1.3), y.mul(0.62).sub(time.mul(0.8)))).level(1.2).r.mul(0.35));
            cut.subAssign(smoothstep(0.62, 0.3, torn).mul(smoothstep(0.12, 0.7, y)).mul(0.72));
            v.mulAssign(max(smoothstep(-0.1, 0.34, cut), smoothstep(0.16, 0.03, y).mul(smoothstep(0.42, 0.3, abs(x)))));
            Discard(v.lessThan(0.012));
            // the thin edges and the torn-off tips are orange, the folds one behind another pale yellow, and down among the logs,
            // where it is fed, it is hottest
            // (in the sun it is thin, but soot it is all the same: against bright sand it shows by what it takes away as much as by what it gives)
            // (a flame is a skin and not a body: where it is folded one looks through it edge on, and there it is brightest)
            const core = smoothstep(0.52, 0.02, y.add(abs(x).mul(0.75))), fold = smoothstep(0.03, 0.42, abs(a.sub(b))), deep = smoothstep(0.12, 0.6, v.mul(fold.mul(0.6).add(0.6)).sub(y.mul(0.22)).add(core.mul(0.34)));
            const c = mix(mix(vec3(1.0, 0.2, 0.014), vec3(1.0, 0.4, 0.05), deep), vec3(1.0, 0.66, 0.22), core.mul(deep)), thick = v.mul(smoothstep(0.03, 0.45, v).mul(0.85).add(0.15)).mul(fold.mul(0.55).add(0.55)).mul(mix(1.0, 0.6, smoothstep(0.1, 0.85, y)));
            return vec4(c.mul(thick.mul(deep.mul(1.3).add(0.75))).mul(core.mul(4.2).add(1.35)).mul(alight), min(thick.mul(core.mul(0.9).add(1.05)), 0.95).mul(alight));
        })();
    } else m.fragmentNode = Fn(() => {
        const dir = normalize(positionWorld.sub(cameraPosition)), here = positionWorld.sub(o), sum = vec3(0).toVar(), veil = float(0).toVar(), t = time;
        for (let k = 0; k < tongues; k++) {
            // from the nearest to the farthest; the tall ones stand in the middle
            const deep = lerp(-0.55, 0.55, k / (tongues - 1)) * R, side = (k % 2 ? 1 : -1) * lerp(0.08, 0.7, rnd()) * R * (k === (tongues >> 1) ? 0.1 : 1), mid = 1 - Math.abs(side) / R, wide = R * lerp(0.27, 0.42, rnd()) * (0.8 + 0.5 * mid), high = lerp(0.34, 1, Math.pow(mid, 1.4)) * lerp(0.8, 1, rnd()), ph = rnd() * 9, sp = lerp(0.85, 1.2, rnd());
            const p = here.add(dir.mul(float(deep).div(dir.dot(back).max(0.2)))), leap = sin(t.mul(5.1 * sp).add(ph * 7)).mul(0.07).add(sin(t.mul(8.3 * sp).add(ph * 3)).mul(0.05)).add(0.88);
            const y = p.y.div(tall.mul(0.95 * high).mul(leap)), x = p.dot(right).sub(side), up = p.y.div(R);
            const n = texture(noiseTex, vec2(x.mul(0.42).add(ph), up.mul(0.16).sub(t.mul(0.6 * sp)))).level(1).rgb.sub(0.5), f = texture(noiseTex, vec2(x.mul(1.9).sub(ph), up.mul(0.4).sub(t.mul(1.3 * sp)))).level(1).rgb.sub(0.5);
            // the hot air drags it about, the more the higher; it narrows to a tip, and licks break out of its sides
            const h = y.clamp(0, 1), at = x.add(n.x.mul(h).mul(R * 1.9)).add(f.x.mul(h.mul(0.7).add(0.12)).mul(R * 0.62)).div(wide), shape = pow(h.oneMinus(), 0.72).mul(smoothstep(-0.18, 0.2, h)).add(0.001);
            const body = shape.sub(abs(at)).add(f.y.mul(h.mul(0.95).add(0.22))).add(n.y.mul(h.mul(0.8))).toVar(), foot = smoothstep(-0.03, 0.2, y.add(f.y.mul(0.22))), cut = smoothstep(0.0, 0.11, body).mul(foot).mul(smoothstep(1.0, 0.86, y));
            // (brightest along its skin: the middle of a flame is hollow)
            const heat = saturate(body.mul(0.7).sub(h.mul(0.3)).add(f.z.mul(1.9)).add(n.z.mul(0.7)).add(0.1)), skin = exp(body.mul(-4.5)).mul(0.65).add(0.35), c = mix(vec3(1.0, 0.25, 0.018), vec3(1.0, 0.6, 0.15), smoothstep(0.1, 0.6, heat));
            const a = cut.mul(skin).mul(0.62).toVar(); sum.addAssign(c.mul(a).mul(1.5).mul(veil.oneMinus())); veil.addAssign(a.mul(veil.oneMinus()));
        }
        const k = smoothstep(0.5, 0.44, abs(uv().x.sub(0.5))).mul(alight);
        Discard(veil.mul(k).lessThan(0.02));
        return vec4(sum.mul(k), veil.mul(k).mul(0.5));
    })();
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 22; mesh.name = 'fire'; return mesh;
}

// ---- its smoke: one ribbon that the wind leans over, widening as it climbs and torn into strands. It leaves the very tips of the
// flames, narrow as they are, thin and blue-grey, and whitens and spreads as it cools: from there on it is never broken off
function createSmoke({ origin, height: H, wind, noiseTex, atmosphere, amount }) {
    const g = new THREE.PlaneGeometry(1, 1, 1, 10).translate(0, 0.5, 0), m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }), o = vec3(...origin);
    const to = cameraPosition.sub(o), right = normalize(vec3(to.z, 0, to.x.negate())), h = positionGeometry.y, lean = vec3(wind[0], 0, wind[1]).mul(pow(h, 1.25));
    m.positionNode = o.add(lean).add(right.mul(positionGeometry.x.mul(h.mul(4.6).add(0.62)))).add(vec3(0, h.mul(H), 0));
    const x = uv().x.sub(0.5).mul(2), y = uv().y, up = pow(y, 0.7), t = time;
    const w = texture(noiseTex, vec2(up.mul(0.9).sub(t.mul(0.055)), 0.37)).rg.sub(0.5), at = x.add(w.x.mul(y.mul(0.9).add(0.35))), n = texture(noiseTex, vec2(at.mul(0.2).add(w.y.mul(0.2)), up.mul(0.95).sub(t.mul(0.085)))).g, f = texture(noiseTex, vec2(at.mul(0.52), up.mul(2.3).sub(t.mul(0.17)))).r;
    const strand = smoothstep(0.36, 0.78, n.mul(0.62).add(f.mul(0.38)).add(smoothstep(0.7, 0.0, abs(at)).mul(mix(0.42, 0.14, smoothstep(0.0, 0.3, y))))), body = smoothstep(0.85, 0.1, abs(at)).mul(smoothstep(1.0, 0.8, abs(x)));
    // (it begins in the flames themselves: nothing at their foot, a breath of it between their tips, and only over them is it smoke)
    m.opacityNode = mix(smoothstep(0.62, 0.0, abs(at)), strand, smoothstep(0.04, 0.2, y)).mul(body).mul(smoothstep(0.0, 0.08, y)).mul(pow(y.oneMinus(), 1.1)).mul(amount).mul(mix(0.85, 0.66, smoothstep(0.1, 0.3, y)));
    m.colorNode = vec3(1.0, 0.36, 0.08).mul(exp(y.mul(-48))).mul(atmosphere.uSunColor.r).mul(0.2).add(mix(vec3(0.1, 0.098, 0.1), vec3(0.66, 0.65, 0.63), smoothstep(0.12, 0.42, y)).mul(atmosphere.uSunColor.mul(f.mul(0.18).add(smoothstep(0.0, 0.4, y).mul(0.07)).add(0.1)).add(atmosphere.skyLookup(vec3(0, 1, 0)).mul(0.75))));
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 21; mesh.name = 'smoke'; return mesh;
}

export function createCamp({ x: X, z: Z, look, atmosphere, ground, surf, kit, flame, noiseTex, terrain, amount, quality }) {
    const group = new THREE.Group(); group.name = 'camp';
    const rnd = mulberry32(1931), HI = quality.post >= 2, MID = quality.post >= 1, clear = [], stands = [], drift = mulberry32(406), y = ground(X, Z);
    // places are given as so far beyond the fire and so far to its right, seen from the stop
    const Q = (f, r) => [X + look[0] * f - look[1] * r, Z + look[1] * f + look[0] * r], face = Math.atan2(-look[1], look[0]);      // (turned by this, a thing's x runs away from the lens)
    const T = createTimber({ surf, noiseTex, rnd, heat: amount, moss: 0.12 }), CLOTH = bundle({ cl: 2, edge: 1, home: 2 }), banks = createBanks({ terrain, surf, noiseTex, tone: 0.16, moss: -0.6 });

    // ---- canvas ----------------------------------------------------------------------------------------
    // The roof is one cloth over a ridge pole, pegged down tight: it dips a little between the poles and hollows between
    // ridge and hem; the hem lies on the ground, drawn in between the pegs, and folds run out of every one of them
    const tent = (x, z, ry, sc, id) => {
        const w = 1.4 * sc, l = 2.05 * sc, h = 1.62 * sc, c = Math.cos(ry), s = Math.sin(ry), W = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c], G = (lx, lz) => ground(...W(lx, lz)), y0 = G(0, 0);
        const M = at(x, 0, z, 0, ry, 0), sheet = (NU, NV, f, home, out) => {
            const p = [], cl = [], edge = [], idx = [];
            for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) { const r = f(i / NU, j / NV); p.push(r[0], r[1], r[2]); cl.push(r[3], r[4]); edge.push(r[5]); }
            for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) { const a = j * (NU + 1) + i, b = a + 1, d = a + NU + 1; idx.push(a, d, b, b, d, d + 1); }
            // (its front is the side the weather is on: the other one is lit by what comes through)
            { const v = (k) => new THREE.Vector3(p[k * 3], p[k * 3 + 1], p[k * 3 + 2]), q = ((NV >> 1) * (NU + 1) + (NU >> 1)), A = v(q), n = v(q + NU + 1).sub(A).cross(v(q + 1).sub(A)); if (n.dot(new THREE.Vector3(...out)) < 0) for (let i = 0; i < idx.length; i += 3) { const k = idx[i]; idx[i] = idx[i + 1]; idx[i + 1] = k; } }
            const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(idx); g.computeVertexNormals();
            CLOTH.add({ p, n: g.attributes.normal.array, idx }, M, { cl, edge, home });
        };
        const PEGS = [-1, -0.6, -0.2, 0.2, 0.6, 1], ridge = (u) => y0 + h - 0.13 * sc * (1 - u * u), LEN = Math.hypot(w, h);
        const roof = (sd, u, t) => {
            let near = 9, fold = 0;
            for (const k of PEGS) { const dx = (u - k) * l, dy = (1 - t) * LEN, r = Math.hypot(dx, dy); near = Math.min(near, Math.abs(u - k)); fold += 0.05 * Math.sin(Math.atan2(dx, dy + 0.02) * 8 + k * 5 + id) * Math.exp(-r * 1.25) * ss(0, 0.25, r) * ss(0, 0.08, dy); }
            const drawn = 1 - (1 - Math.min(1, near / 0.2)) ** 2, lx = sd * w * (0.02 + 0.98 * t) * (1 - 0.055 * drawn * t ** 5), lz = u * l * (1 + 0.03 * t), hem = G(lx, lz) - 0.03;
            const belly = 0.55 + 0.45 * Math.cos(P * u / 2) + 0.22 * perlin3(u * 1.7 + id * 2, t * 1.3, sd * 3 + 9), hang = 0.165 * sc * Math.sin(P * Math.pow(t, 0.72)) * belly, wr = (0.026 * perlin3(u * 3.1 + id * 3, t * 3 + sd * 5, id) + 0.013 * perlin3(u * 9, t * 3 + sd * 3, id + 4)) * ss(0, 0.12, 1 - t);
            const q = hang - fold - wr, nx = sd * h / LEN, ny = w / LEN;                                          // in along the cloth's own normal
            return [lx - nx * q, lerp(ridge(u), hem, t) - ny * q, lz, lz, t * LEN * sd, Math.min(1 - t, 1) * LEN];
        };
        const NU = HI ? 50 : 40, NV = HI ? 24 : 20;
        for (const sd of [1, -1]) sheet(NU, NV, (a, b) => { const u = (sd > 0 ? a : 1 - a) * 2 - 1, q = roof(sd, u, b); q[5] = Math.min(q[5], (1 - Math.abs(u)) * l); return q; }, [0, id], [sd, 1, 0]);
        // the back wall, and at the front two flaps tied back to the roof's edge: sewn to it, so they share its very points,
        // and let down to the ground wherever that is under them
        const low = (A, x, z, b) => A[1] + ss(0.45, 1, b) * (G(x, z) - 0.03 - G(A[0], A[2]) + 0.03);
        sheet(HI ? 20 : 12, NV, (a, b) => { const A = roof(1, -1, b), B = roof(-1, -1, b), k = a, q = 0.06 * Math.sin(P * a) * Math.sin(P * b * 0.8) + 0.02 * perlin3(a * 5, b * 4, id + 9) * Math.sin(P * a); const x0 = lerp(A[0], B[0], k), z0 = lerp(A[2], B[2], k) - q; return [x0, lerp(low(A, x0, z0, b), low(B, x0, z0, b), k), z0, x0, b * h + 7, (1 - b) * h]; }, [1, id], [0, 0, -1]);
        for (const sd of [1, -1]) sheet(HI ? 16 : 9, NV, (a, b) => {
            const A = roof(sd, 1, b), tie = 0.62, pin = Math.exp(-(((b - tie) / 0.1) ** 2)), wide = (0.08 + 0.34 * ss(0, 0.5, b) * (1 - 0.72 * pin)) * sc * (b < tie ? 1 : 0.85), k = sd > 0 ? a : 1 - a;
            const x0 = A[0] - sd * k * wide * Math.min(1, b * 3), z0 = A[2] + (0.045 * Math.sin(k * 15 + b * 2) * (1 - 0.6 * pin) * ss(0, 0.2, b) + 0.03) * ss(0, 0.3, k);
            return [x0, low(A, x0, z0, b), z0, k * wide * 2 + 3 * sd, b * LEN, Math.min(k * wide, (1 - b) * LEN)];
        }, [1, id], [0, 0, 1]);
        // poles, ridge, the ground sheet, a bedroll and a blanket inside
        T.pole([[0, ridge(1) - 0.05, l * 1.07], [0, ridge(0.5) - 0.085, l * 0.5], [0, ridge(0) - 0.085, 0], [0, ridge(0.5) - 0.085, -l * 0.5], [0, ridge(-1) - 0.05, -l * 1.07]], 0.028, '#6b5a43', M, { steps: 6 });
        for (const e of [1, -1]) T.pole([[0.02, G(0, e * l) - 0.1, e * l * 1.02], [0, ridge(e) + 0.16, e * l * 1.02]], (t) => lerp(0.036, 0.028, t), '#67563f', M, { straight: true, round: 9 });
        T.pole([[-0.5 * sc, G(-0.5 * sc, 0.4) + 0.1, l * 0.72], [0.12 * sc, G(0, 0.4) + 0.1, l * 0.7]], 0.1, '#5b5f4a', M, { wood: false, rough: 0.95, round: 14, steps: 6 });
        for (const q of [-0.36, -0.03]) T.pole([[q * sc - 0.02, G(q, 0.4) + 0.1, l * 0.71], [q * sc + 0.02, G(q, 0.4) + 0.1, l * 0.71]], 0.106, '#3d2f22', M, { wood: false, straight: true, round: 14, rough: 0.7 });
        // guys and pegs
        const ROPE = '#a3977c', guy = (a, b, r = 0.0075) => { const d = [(b[0] - a[0]), (b[1] - a[1]), (b[2] - a[2])], len = Math.hypot(...d), sagY = 0.02 * len; T.pole([a, [a[0] + d[0] * 0.5, a[1] + d[1] * 0.5 - sagY, a[2] + d[2] * 0.5], b], r, ROPE, M, { wood: false, rough: 0.95, round: 5, steps: 5 }); };
        const peg = (lx, lz, lean, turn) => { const g = G(lx, lz); T.beam(0.032, 0.3, 0.024, M.clone().multiply(at(lx, g + 0.05, lz, lean * Math.cos(turn), 0, -lean * Math.sin(turn))), '#75634a', { bevel: 0.006 }); return [lx, g + 0.12, lz]; };
        for (const e of [1, -1]) { const top = [0, ridge(e) + 0.1, e * l * 1.02]; guy(top, peg(0.2 * e, e * (l + (e > 0 && id === 0 ? 1.05 : 1.7) * sc), 0.35 * e, 0)); }
        for (const sd of [1, -1]) for (const k of PEGS) { const q = roof(sd, k, 1), far = Math.abs(k) === 1 ? 0.55 : 0.16; guy([q[0], q[1], q[2]], peg(q[0] + sd * far, q[2] + k * far * 0.7, 0.35, -sd * P / 2), 0.006); }
        clear.push([x, z, 3.5 * sc]);
        // earth kicked up against the hem, and nothing growing inside
        banks.ring(x, z, boxEdge(2 * w, 2 * l * 1.03, ry), { wide: 0.42, high: 0.05, n: 44, rnd: drift, inner: 0.1, open: (a) => Math.cos(a - Math.atan2(c, s)) > 0.74 });       // (none across the way in: there the ground is trodden)
        for (let i = 0; i < 3; i++) for (let j = 0; j < 6; j++) stands.push([...W((i - 1) * w * 0.68, (j / 2.5 - 1) * l * 0.84), 0.36]);
        for (const [d, k] of [[0.5, 0.75], [1.3, 0.6], [2.1, 0.5]]) stands.push([...W(0, l + d), k, false]);
    };
    tent(X - 5.2, Z - 2.6, 0.95, 1.1, 0); tent(X - 10.4, Z - 0.4, 0.55, 1.02, 1);
    {
        // duck canvas, waxed: sewn from widths, a doubled seam where they meet with a row of stitches down either side of
        // it, bleached along the ridge, dark where it has stood in the wet, and thin enough for the sun to come through
        const m = new THREE.MeshSSSNodeMaterial({ side: THREE.DoubleSide }), cl = attribute('cl', 'vec2'), edge = attribute('edge', 'float'), home = attribute('home', 'vec2');
        const p = cl.add(home.yx.mul(vec2(3.7, 1.9))), stain = texture(noiseTex, p.mul(0.13)), mould = texture(noiseTex, p.mul(0.6)), fine = smoothstep(0.004, 0.0012, fwidth(cl.x).add(fwidth(cl.y)).mul(0.5));
        const weave = sin(cl.x.mul(1900)).mul(sin(cl.y.mul(1900))).mul(fine), slub = texture(noiseTex, vec2(p.x.mul(0.7), p.y.mul(9))).g.add(texture(noiseTex, vec2(p.x.mul(9), p.y.mul(0.7))).g).mul(0.5);
        const sx = abs(fract(cl.x.div(0.92).add(0.5)).sub(0.5)).mul(0.92), lap = smoothstep(0.017, 0.013, sx), hem = smoothstep(0.05, 0.046, edge), step = max(lap, hem);
        const stitch = (d, run) => smoothstep(0.0024, 0.0012, abs(d)).mul(smoothstep(0.36, 0.3, abs(fract(run.mul(110)).sub(0.5)))).mul(smoothstep(0.004, 0.0015, fwidth(run))), thread = max(stitch(sx.sub(0.0105), cl.y), stitch(edge.sub(0.04), cl.x.add(cl.y)));
        const pucker = sin(cl.y.mul(75)).mul(exp(sx.mul(-28))).mul(0.5), foot = smoothstep(0.42, 0.0, edge.add(stain.r.sub(0.5).mul(0.35))), bleached = smoothstep(0.5, 0.0, abs(cl.y).add(stain.g.sub(0.5).mul(0.5))).mul(home.x.oneMinus());
        // creases: they run out of each peg and out of the two ends of the ridge, where the cloth is pulled hardest
        const big = mix(1.1, 1.02, home.y), gap = big.mul(0.4 * 2.05 * 1.015), peg = cl.x.div(gap), dx = fract(peg).sub(0.5).mul(gap), dy = big.mul(2.141).sub(abs(cl.y)).max(0), ex = big.mul(2.05).sub(abs(cl.x)).max(0), ey = abs(cl.y);
        // (with a rounded crest, rounder where a pixel is large: a relief is worked out over blocks of two pixels, and a
        // sharp fold across them comes out as a flight of steps)
        const SOFT = HI ? 0.006 : 0.035;
        const fan = (u, v, n, ph, long) => { const d = length(vec2(u, v)); const w = sin(atan(u, v.add(0.02)).mul(n).add(ph).add(stain.g.mul(0.9))); return pow(w.mul(w).add(SOFT).sqrt().oneMinus().max(0), 1.35).mul(d).mul(exp(d.mul(-long))).mul(smoothstep(0.02, 0.12, d)); };
        const pull = max(fan(dx, dy, 4.6, floor(peg).mul(2.4), 1.7).mul(smoothstep(0.5, 0.3, abs(fract(peg).sub(0.5)))), fan(ex, ey, 5.5, cl.y.sign(), 1.25).mul(0.9)).mul(home.x.oneMinus()).toVar();
        // rain has run down it for years, and left its lines
        const run = texture(noiseTex, vec2(cl.x.mul(0.83).add(home.y.mul(0.37)), cl.y.mul(0.045))).g, wash = smoothstep(0.5, 0.8, run.mul(0.75).add(mould.g.mul(0.3))).mul(smoothstep(0.1, 0.9, abs(cl.y)));
        let c = mix(vec3(0.235, 0.195, 0.118), vec3(0.31, 0.27, 0.18), stain.r).mul(slub.mul(0.4).add(0.8)).mul(weave.mul(0.12).add(1));
        c = mix(c, vec3(0.39, 0.355, 0.27), bleached.mul(0.55)); c = c.mul(wash.mul(vec3(0.3, 0.34, 0.4)).oneMinus()).mul(pull.mul(0.45).oneMinus()); c = mix(c, vec3(0.105, 0.083, 0.055), foot.mul(0.78)); c = c.mul(smoothstep(0.35, 0.75, mould.r.mul(0.6).add(stain.b.mul(0.4))).mul(0.16).oneMinus());
        c = mix(c.mul(step.mul(0.24).oneMinus()), vec3(0.5, 0.45, 0.33), thread.mul(0.7));
        m.colorNode = c; m.roughnessNode = float(0.86).sub(stain.g.mul(0.12));
        m.normalNode = reliefNormal(step.mul(0.0014).add(weave.mul(0.00022)).add(thread.mul(0.0008)).add(pucker.mul(0.0022)).add(stain.b.mul(0.012)).add(mould.r.mul(0.006)).add(pull.mul(0.062)));
        m.thicknessColorNode = c.mul(vec3(1.7, 1.25, 0.72)).mul(step.mul(0.55).oneMinus()); m.thicknessDistortionNode = float(0.2); m.thicknessAmbientNode = float(0); m.thicknessAttenuationNode = float(1); m.thicknessPowerNode = float(2); m.thicknessScaleNode = float(1.5);
        // inside, the sun on the roof comes through as a warm light on everything, strongest high up
        m.emissiveNode = c.mul(vec3(1.0, 0.7, 0.36)).mul(select(frontFacing, 0, 1)).mul(step.mul(0.5).oneMinus()).mul(0.55);
        const cloth = new THREE.Mesh(CLOTH.geometry(), m); cloth.name = 'canvas'; cloth.castShadow = cloth.receiveShadow = true; group.add(cloth);
    }

    // ---- the fire ---------------------------------------------------------------------------------------
    // The beach slopes here a little, and the hearth is scraped into it: dug in by a hand on the upper side and trodden flat all
    // round, with nothing heaped up. top: the sand as it was left, how high over the ground and where
    const stones = bundle({ wear: 2, soot: 1 }), LIFT = 0.012, level = (x, z) => y + LIFT + 0.94 * (ground(x, z) - y), heaped = createBanks({ terrain, surf, noiseTex, tone: 0.98, sand: true });
    const top = (x, z) => { const g = ground(x, z), r = Math.hypot(x - X, z - Z), a = Math.atan2(z - Z, x - X), t = ss(0.75, 1.75 + 0.25 * Math.sin(a * 3 + 1) + 0.12 * Math.sin(a * 5), r), up = Math.max(0, lerp(level(x, z) + 0.01 * ss(0.8, 1.05, r) - g, 0, t)) + (0.022 * perlin3(x * 4, z * 4, 3) + 0.024 * perlin3(x * 1.7, z * 1.7, 8)) * (1 - t) + 0.012 * (1 - ss(0.9, 1, t)) - 0.02 * ss(0.85, 1, t); return [up, g + up]; };
    heaped.heap(X, Z, 0.55, 2.1, top, (r) => 1 - ss(0.8, 1.7, r), 56, 11);
    for (let i = 0; i < 11; i++) {
        const a = (i / 11) * 2 * P + 0.25 * rnd(), k = lerp(0.3, 0.47, rnd()), r = 0.88 + 0.07 * rnd(), b = block({ w: k * 1.25, h: k * lerp(0.62, 0.95, rnd()), d: k, seg: HI ? [8, 6, 8] : [5, 4, 5], bury: 0.09, seed: 60 + i, round: k * 0.3, chips: 6, bite: 0.24, rough: 0.02, grain: 0.18 }), sx = X + Math.cos(a) * r, sz = Z + Math.sin(a) * r;
        const m = at(sx, top(sx, sz)[1] - 0.1 - 0.07 * rnd(), sz, 0.24 * (rnd() - 0.5), rnd() * 6, 0.24 * (rnd() - 0.5)), soot = [], v = new THREE.Vector3();
        for (let q = 0; q < b.p.length / 3; q++) { v.set(b.p[q * 3], b.p[q * 3 + 1], b.p[q * 3 + 2]).applyMatrix4(m); soot.push(1 - ss(0.7, 1.16, Math.hypot(v.x - X, v.z - Z))); }
        stones.add(b, m, { wear: b.wear, soot });
    }
    // (one flat one just outside, for the kettle)
    const [kx, kz] = Q(-0.55, -1.32); { const b = block({ w: 0.62, h: 0.26, d: 0.5, seg: [8, 5, 8], bury: 0.08, seed: 91, round: 0.07, chips: 7, bite: 0.2, rough: 0.012 }); stones.add(b, at(kx, ground(kx, kz), kz, 0, 0.7, 0), { wear: b.wear, soot: 0.15 }); }
    {
        const m = new THREE.MeshStandardNodeMaterial(), s = surf.around(ROCK, positionWorld, normalWorld, 0.9), l = surf.around(LICHEN, positionWorld, normalWorld, 1.1), wear = attribute('wear', 'vec2'), soot = attribute('soot', 'float'), n = texture(noiseTex, positionWorld.xz.mul(0.8)).g;
        const k = over(s, l, smoothstep(0.5, 0.75, n).mul(soot.oneMinus()).mul(0.6)), black = smoothstep(0.25, 0.75, soot.add(n.sub(0.5).mul(0.7)));
        m.colorNode = mix(mix(k.rgb, pattern(k.rgb, ROCK).mul(vec3(0.15, 0.145, 0.135)), 0.88).mul(wear.x.mul(0.5).add(0.85)).mul(wear.y.mul(0.5).oneMinus()), vec3(0.016, 0.015, 0.014), black.mul(0.88)); m.roughnessNode = mix(float(0.9), float(0.7), black); m.normalNode = toView(bent(normalWorld, k.bend, 0.8));
        // (what the fire gives the sides that face it: beside the sun it is little, in their own shade it shows)
        const to = vec3(X, y + 0.6, Z).sub(positionWorld), far = to.dot(to), warm = saturate(normalize(normalWorld.add(k.bend.mul(0.6))).dot(to.div(far.sqrt())).mul(0.8).add(0.2)).div(far.add(0.25));
        m.emissiveNode = max(m.colorNode, vec3(0.06)).mul(vec3(1.0, 0.36, 0.08)).mul(warm).mul(sin(time.mul(9.1)).mul(0.06).add(sin(time.mul(5.3)).mul(0.1)).add(1)).mul(amount).mul(7.5);
        const f = new THREE.Mesh(stones.geometry(), m); f.name = 'hearth'; f.castShadow = f.receiveShadow = true; group.add(f);
    }
    group.add(heaped.mesh());
    // the bed: ash with coals in it, that breathe
    {
        const g = new THREE.CircleGeometry(0.88, 40, 0, P * 2).rotateX(-P / 2), rows = new THREE.RingGeometry(0.001, 0.88, 40, 10).rotateX(-P / 2), p = rows.attributes.position; g.dispose();
        for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z) / 0.88; p.setY(i, Math.max(level(X + x, Z + z), ground(X + x, Z + z)) - y + 0.02 + 0.1 * (1 - r * r) + 0.02 * perlin3(x * 6, z * 6, 1)); } rows.computeVertexNormals();
        const m = new THREE.MeshStandardNodeMaterial(), q = positionGeometry.xz, r = length(q).div(0.88), c = texture(noiseTex, q.mul(1.25)), f = texture(noiseTex, q.mul(3.3).add(0.4)), lump = c.a.mul(0.6).add(f.a.mul(0.4)), hot = smoothstep(0.75, 0.1, r.add(c.r.sub(0.5).mul(0.8)));
        const breath = sin(time.mul(1.3).add(c.r.mul(30))).mul(0.22).add(0.78), gap = smoothstep(0.55, 0.2, lump);
        m.colorNode = mix(vec3(0.015, 0.014, 0.014), vec3(0.27, 0.255, 0.235), smoothstep(0.35, 0.8, f.g.mul(0.7).add(c.b.mul(0.4)))).mul(smoothstep(0.2, 0.95, r).mul(0.85).add(0.15)); m.roughnessNode = float(0.95); m.normalNode = reliefNormal(lump.mul(0.03));
        m.emissiveNode = ember(gap.mul(0.34).add(0.1)).mul(gap.mul(1.5).add(0.05)).mul(hot).mul(breath).mul(amount).mul(1.1);
        const bed = new THREE.Mesh(rows, m); bed.position.set(X, y, Z); bed.receiveShadow = true; bed.name = 'coals'; bed.userData.footprint = false; group.add(bed);
    }
    // the logs in it: leant together, their feet burnt through where they meet
    for (let i = 0; i < 6; i++) {
        const a = i * 1.05 + 0.5 + 0.3 * rnd(), out = lerp(0.72, 1.02, rnd()), c = Math.cos(a), s = Math.sin(a), in_ = -0.12 - 0.12 * rnd(), yo = LIFT + 0.12 + 0.06 * rnd(), yi = LIFT + 0.27 + 0.16 * rnd(), r = lerp(0.055, 0.088, rnd()), k = 0.09 * (rnd() - 0.5);
        T.pole([[X + c * out, y + yo, Z + s * out], [X + c * lerp(out, in_, 0.5) + s * k, y + lerp(yo, yi, 0.55), Z + s * lerp(out, in_, 0.5) - c * k], [X + c * in_, y + yi, Z + s * in_]], (t) => r * (1 - 0.35 * ss(0.6, 1, t)) * (1 + 0.1 * Math.sin(t * 17 + i)), '#4b3b2a', null, { round: 10, steps: 9, bark: i % 2 === 0, char: (t) => ss(0.08, 0.55, t) * 1.05 });
    }
    group.add(createFire({ origin: [X, y + LIFT + 0.06, Z], radius: 0.72, height: 2.75, noiseTex, flame, amount, tongues: MID ? 9 : 5, gathered: MID }));
    group.add(createSmoke({ origin: [X, y + 0.45, Z], height: 12, wind: [6.5, 2.6], noiseTex, atmosphere, amount }));
    group.add(createSparks({ count: 80, origin: [X, y + 0.5, Z], radius: 0.26, height: 5.2, life: 2.4, size: 0.016, spread: 0.55, drift: [1.1, 0.4], gain: 16, amount, seed: 23 }));
    // (by day it hardly shows beside the sun: a little warmth on the stones and the logs)
    const light = new THREE.PointLight(0xffa048, 0, 11, 1.8); light.position.set(X, y + 1.25, Z); group.add(light);

    // ---- what stands round it --------------------------------------------------------------------------
    // two logs to sit on: the scanned one where it is at hand
    const seats = [[1.75, -0.7, face + P / 2 + 0.16, 1.45], [-0.2, -2.25, face - 0.32, 1.25]];
    if (kit) {
        const g = kit.log.geometry, b = bundle({ uv: 2, turn: 4 }), q = new THREE.Quaternion(), p = part(g);
        for (const [f, r, w, k] of seats) { const [x, z] = Q(f, r), e = [Math.cos(w) * 1.3 * k / 1.45, -Math.sin(w) * 1.3 * k / 1.45], tilt = Math.atan2(ground(x + e[0], z + e[1]) - ground(x - e[0], z - e[1]), 2 * Math.hypot(...e)), M = at(x, ground(x, z) + 0.13 * k, z, 0, w, tilt, [k * 0.85, k * 1.5, k * 1.5]); q.setFromEuler(new THREE.Euler(0, w, tilt)); b.add(p, M, { uv: g.attributes.uv.array, turn: q.toArray() }); clear.push([x, z, 1.8]); }
        const m = new THREE.MeshStandardNodeMaterial(), t = attribute('turn', 'vec4'), o = texture(kit.log.n, uv()).rgb.mul(2).sub(1), c = texture(kit.log.c, uv()).rgb, n = o.add(cross(t.xyz, cross(t.xyz, o).add(o.mul(t.w))).mul(2));
        // (sat on for years: polished along the top)
        const sat = smoothstep(0.8, 1, normalWorld.y).mul(texture(noiseTex, positionWorld.xz.mul(0.4)).r); m.colorNode = c.mul(sat.mul(0.35).add(0.95)); m.roughnessNode = mix(float(0.88), float(0.55), sat); m.normalNode = transformNormalToView(normalize(n));
        const logs = new THREE.Mesh(b.geometry(), m); logs.name = 'seats'; logs.castShadow = logs.receiveShadow = true; group.add(logs);
    } else for (const [f, r, w] of seats) { const [x, z] = Q(f, r), c = Math.cos(w) * 1.3, s = -Math.sin(w) * 1.3; T.pole([[x - c, ground(x - c, z - s) + 0.17, z - s], [x, ground(x, z) + 0.2, z], [x + c, ground(x + c, z + s) + 0.17, z + s]], 0.19, '#5d4a36', null, { bark: true, round: 11 }); clear.push([x, z, 1.8]); }
    // crates of rough board, rope at their ends
    const crate = (f, r, w, up = 0, k = 1) => {
        const [x, z] = Q(f, r), g = ground(x, z) - 0.02 + up, M = at(x, g, z, 0, w, up ? 0.02 : 0, k), W = 0.86, HH = 0.52, D = 0.56, m = (...a) => M.clone().multiply(at(...a)), C = '#7f6a4c';
        T.beam(W - 0.03, HH - 0.03, D - 0.03, m(0, HH / 2, 0), '#120e0b', { bevel: 0 });
        for (let i = 0; i < 3; i++) for (const s of [-1, 1]) { const h = HH / 3; T.beam(W, h - 0.012, 0.022, m(0, h * (i + 0.5), s * D / 2, 0, 0, 0.012 * (rnd() - 0.5)), C, { tone: 0.24 }); T.beam(0.022, h - 0.012, D - 0.03, m(s * (W / 2 - 0.012), h * (i + 0.5), 0), C, { tone: 0.24 }); }
        for (let i = 0; i < 4; i++) T.beam(W + 0.03, 0.022, D / 4 - 0.008, m(0, HH + 0.012 + 0.004 * rnd(), (i - 1.5) * D / 4, 0, 0.01 * (rnd() - 0.5), 0), C, { tone: 0.26 });
        for (const a of [-1, 1]) { for (const s of [-1, 1]) T.beam(0.075, HH, 0.02, m(a * (W / 2 - 0.05), HH / 2, s * (D / 2 + 0.02)), '#6b583f'); T.beam(0.08, 0.02, D, m(a * (W / 2 - 0.06), HH + 0.036, 0), '#6b583f'); T.pole([[a * W / 2, HH * 0.72, -0.13], [a * (W / 2 + 0.05), HH * 0.66, -0.1], [a * (W / 2 + 0.07), HH * 0.55, 0], [a * (W / 2 + 0.05), HH * 0.66, 0.1], [a * W / 2, HH * 0.72, 0.13]], 0.013, '#a3977c', M, { wood: false, rough: 0.95, round: 6, steps: 8 }); }
        return M;
    };
    crate(1.1, -3.35, face + 0.5); crate(1.75, -4.35, face + 1.25); crate(1.12, -3.3, face + 0.78, 0.545, 0.8);
    // a storm lantern beside them, out for the day: brass, glass and a wire handle
    {
        const [lx, lz] = Q(0.5, -2.75), g = ground(lx, lz), L = at(lx, g, lz, 0, 0.4, 0);
        T.thing(turned([[0.075, 0], [0.085, 0.012], [0.085, 0.06], [0.06, 0.085], [0.035, 0.1], [0.035, 0.115]], { steps: 16 }), L, '#5c4a22', { rough: 0.42, metal: 0.8 }); T.thing(turned([[0.036, 0.115], [0.058, 0.16], [0.056, 0.2], [0.038, 0.25]], { steps: 16 }), L, '#8d918c', { rough: 0.08 }); T.thing(turned([[0.04, 0.25], [0.056, 0.262], [0.05, 0.3], [0.025, 0.325], [0, 0.33]], { steps: 16 }), L, '#5c4a22', { rough: 0.42, metal: 0.8 });
        for (const s of [-1, 1]) T.pole([[s * 0.075, 0.05, 0], [s * 0.09, 0.17, 0], [s * 0.05, 0.28, 0]], 0.006, '#5c4a22', L, { wood: false, metal: 0.8, round: 5, steps: 5 }); T.pole([[-0.08, 0.25, 0], [-0.06, 0.38, 0.02], [0.06, 0.38, 0.02], [0.08, 0.25, 0]], 0.003, '#6a6a66', L, { wood: false, metal: 0.8, round: 5, steps: 8 });
    }
    // split wood in a heap, and the block it was split on, the axe left in it
    {
        const [wx, wz] = Q(-0.9, -3.2), wedge = (s) => { const L = 0.46, a = 0.095, sh = new THREE.Shape(); sh.moveTo(0, 0); for (let i = 0; i <= 6; i++) { const t = (i / 6) * s; sh.lineTo(Math.cos(t) * a * 1.35, Math.sin(t) * a * 1.35); } const g = new THREE.ExtrudeGeometry(sh, { depth: L, bevelEnabled: false }).translate(-a * 0.5, -a * 0.4, -L / 2); return part(g); };
        const A = wedge(1.5), B = wedge(1.1); for (let i = 0; i < 17; i++) { const row = i < 7 ? 0 : i < 12 ? 1 : i < 15 ? 2 : 3, u = (i - [0, 7, 12, 15][row]) - [3, 2, 1, 0.5][row], c = Math.cos(face), s = -Math.sin(face), px = wx + c * u * 0.165, pz = wz + s * u * 0.165; T.thing(i % 2 ? A : B, at(px, ground(px, pz) + 0.05 + row * 0.125, pz, 0.1 * (rnd() - 0.5), face + 0.14 * (rnd() - 0.5), rnd() * 6), i % 3 ? '#9a7b52' : '#6e573c', { rough: 0.85, kind: 1 }); }
        const [bx, bz] = Q(-2.1, -2.35), g = ground(bx, bz); T.pole([[bx, g - 0.1, bz], [bx + 0.01, g + 0.42, bz]], (t) => 0.27 * (1 + 0.06 * (1 - t)), '#a5865c', null, { straight: true, round: 22, bark: true });
        const M = at(bx + 0.02, g + 0.42, bz, 0, face + 2.5, 0).multiply(at(0, 0, 0, 0, 0, 0.62)); T.pole([[0, 0.05, 0], [0.24, 0.075, 0], [0.5, 0.05, 0], [0.72, 0.075, 0]], (t) => 0.019 + 0.006 * ss(0.9, 1, t), '#a07c4e', M, { round: 10, steps: 10, r2: 0.013 });
        const head = new THREE.Shape(); head.moveTo(-0.05, 0.1); head.lineTo(0.05, 0.1); head.lineTo(0.045, 0.02); head.quadraticCurveTo(0.05, -0.05, 0.09, -0.09); head.quadraticCurveTo(0, -0.12, -0.075, -0.09); head.quadraticCurveTo(-0.04, -0.04, -0.045, 0.02); head.closePath();
        const hg = new THREE.ExtrudeGeometry(head, { depth: 0.036, bevelEnabled: false, curveSegments: 6 }).translate(0, 0, -0.018), hp = hg.attributes.position; for (let i = 0; i < hp.count; i++) hp.setZ(i, hp.getZ(i) * (0.1 + 0.9 * ss(-0.12, 0.03, hp.getY(i)))); hg.computeVertexNormals(); T.thing(part(hg), M, '#5b5e62', { rough: 0.38, metal: 0.85 });
        clear.push([wx, wz, 1.2], [bx, bz, 0.9]);
    }
    // the kettle on its stone: enamel gone black from the fire
    {
        const g = ground(kx, kz) + 0.175, M = at(kx, g, kz, 0, face + 1.9, 0), E = { rough: 0.32 }, C = '#1c2326';
        T.thing(turned([[0, 0], [0.125, 0], [0.138, 0.012], [0.136, 0.07], [0.118, 0.13], [0.082, 0.165], [0.078, 0.172], [0.082, 0.18], [0.05, 0.197], [0, 0.2]], { steps: 26 }), M, C, E); T.thing(turned([[0.0, 0.2], [0.012, 0.2], [0.02, 0.218], [0, 0.23]], { steps: 10 }), M, '#0c0c0c', E);
        T.thing(rod([[0.11, 0.05, 0], [0.18, 0.09, 0], [0.205, 0.16, 0], [0.235, 0.178, 0]], (t) => lerp(0.032, 0.014, t), undefined, { steps: 8, round: 10 }), M, C, E); T.pole([[-0.09, 0.15, 0], [-0.1, 0.27, 0], [0, 0.325, 0], [0.1, 0.27, 0], [0.09, 0.15, 0]], 0.007, '#33302c', M, { wood: false, metal: 0.8, rough: 0.5, round: 6, steps: 14 });
    }
    group.add(T.mesh('gear')); group.add(banks.mesh());
    clear.push([X, Z, 3.6], [...Q(4.6, 1.2), 3.4]);         // (and no pebbles on the slope behind it: from here they would hang beside the flames)
    // (each of these meshes is many things in one: what they stand on is told piece by piece)
    for (const m of group.children) m.userData.footprint = false;
    stands.push([X, Z, 2, false]);
    for (const [f, r, w, k] of seats) { const [x, z] = Q(f, r); for (const e of [-0.95, -0.35, 0.35, 0.95]) stands.push([x + Math.cos(w) * e * k / 1.45, z - Math.sin(w) * e * k / 1.45, 0.26]); }
    for (const [f, r, q] of [[1.1, -3.35, 0.5], [1.75, -4.35, 0.5], [-0.9, -3.2, 0.55], [-2.1, -2.35, 0.3], [-0.55, -1.32, 0.32]]) stands.push([...Q(f, r), q]);
    // (`hot`: the air over it, which the lens sees the beach through: see post.js)
    const hot = { at: new THREE.Vector3(X, y + 0.9, Z), along: new THREE.Vector3(0.5, 3.4, 0.2), wide: 0.55 };
    return { group, clear, stands, hot, update(t) { light.intensity = 0.8 * (11 + 2.6 * Math.sin(t * 9.1) * Math.sin(t * 13.7) + 1.6 * Math.sin(t * 5.3 + 1) * Math.sin(t * 3.1) + 0.8 * Math.sin(t * 27)) * amount.value; } };
}
