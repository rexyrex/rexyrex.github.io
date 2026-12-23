// Sky, sun, haze and clouds.
//
// The clear sky is computed once, on the CPU: sunlight marched through a model atmosphere of air, sea haze and
// ozone, with the light that has been scattered more than once worked out after Hillaire (2020). The result is a
// small HDR table that three things read: the sky dome, the distance haze, and the image-based ambient light. One
// source, so the horizon, the haze in front of it and the light on the ground always agree.
import * as THREE from 'three/webgpu';
import {
    Fn, uniform, texture, vec2, vec3, vec4, float, normalize, max, min, sqrt, exp, pow, dot, cross, mix, clamp, abs, atan, length, floor, acos, output,
    positionWorld, cameraPosition, modelViewProjection, saturate, select, step, screenUV, positionView, viewportDepthTexture, perspectiveDepthToViewZ, cameraNear, cameraFar, If,
} from 'three/tsl';
import { smoothstep, grain } from './tsl.js';
import { plumeShade } from './plume.js';
import { dataTexture } from './textures.js';
import { bakeCloudField, createClouds, TILE, BASE } from './clouds.js';

const KM = 1000;
const RG = 6360, RT = 6430;                     // planet and atmosphere radii, km
const BETA_R = [5.802e-3, 13.558e-3, 33.1e-3];  // per km
const BETA_M = 3.996e-3, BETA_M_EXT = 4.44e-3;
const BETA_O = [0.650e-3, 1.881e-3, 0.085e-3];
const HR = 8, HM = 1.2;
const G = 0.85;
const ALBEDO = 0.08;                            // open sea

// (`strength`: the sun outside the air, in the colour a camera set for daylight gives it)
export function createSkyModel({ sunDir, altitude = 120, turbidity = 1.1, strength = [19, 20, 22.4] }) {
    const sx = sunDir.x, sy = sunDir.y, sz = sunDir.z;
    const cy = RG + altitude / KM;
    const bm = BETA_M * turbidity, bme = BETA_M_EXT * turbidity;
    const density = (h, o) => { o[0] = Math.exp(-h / HR); o[1] = Math.exp(-h / HM); o[2] = Math.max(0, 1 - Math.abs(h - 25) / 15); return o; };

    // How much sunlight is left at a height, for a sun at a given slant: worked out once for every pair (after
    // Bruneton's layout, which spends its cells where the light changes fastest: at the horizon)
    const TW = 96, TH = 32, top = Math.sqrt(RT * RT - RG * RG), trans = new Float32Array(TW * TH * 3), _d = [0, 0, 0];
    for (let j = 0; j < TH; j++) for (let i = 0; i < TW; i++) {
        const rho = (top * j) / (TH - 1), r = Math.sqrt(rho * rho + RG * RG), dMin = RT - r, dMax = rho + top, d = dMin + ((dMax - dMin) * i) / (TW - 1);
        const mu = d < 1e-6 ? 1 : Math.min(1, Math.max(-1, (top * top - rho * rho - d * d) / (2 * r * d)));
        let a = 0, b = 0, c = 0; const S = 40, ds = d / S;
        for (let k = 0; k < S; k++) { const t = (k + 0.5) * ds; density(Math.max(0, Math.sqrt(t * t + 2 * r * mu * t + r * r) - RG), _d); a += _d[0]; b += _d[1]; c += _d[2]; }
        for (let q = 0; q < 3; q++) trans[(j * TW + i) * 3 + q] = Math.exp(-(BETA_R[q] * a + bme * b + BETA_O[q] * c) * ds);
    }
    const sunlight = (r, mu, out) => {
        const rr = r * r, disc = rr * (mu * mu - 1) + RG * RG;
        if (mu < 0 && disc >= 0) { out[0] = out[1] = out[2] = 0; return out; }       // the planet is in the way
        const rho = Math.sqrt(Math.max(0, rr - RG * RG)), d = Math.max(0, -r * mu + Math.sqrt(Math.max(0, rr * (mu * mu - 1) + RT * RT))), dMin = RT - r, dMax = rho + top;
        const x = Math.min(TW - 1.001, Math.max(0, ((d - dMin) / (dMax - dMin)) * (TW - 1))), y = Math.min(TH - 1.001, (rho / top) * (TH - 1));
        const i = x | 0, j = y | 0, fx = x - i, fy = y - j, o = (j * TW + i) * 3, p = o + TW * 3;
        for (let q = 0; q < 3; q++) out[q] = (trans[o + q] * (1 - fx) + trans[o + 3 + q] * fx) * (1 - fy) + (trans[p + q] * (1 - fx) + trans[p + 3 + q] * fx) * fy;
        return out;
    };

    // Light that arrives at a height after two or more bounces, for a full-strength sun; the same from every side.
    // The sun hardly moves along any one ray here, so its slant is taken at a few values round the true one.
    const MH = 18, MS = 5, multi = new Float32Array(MH * MS * 3), hOf = (j) => 60 * Math.pow(j / (MH - 1), 2) + 0.01, muOf = (i) => sy + (i / (MS - 1) - 0.5) * 0.24, _s = [0, 0, 0];
    for (let j = 0; j < MH; j++) for (let i = 0; i < MS; i++) {
        const r = RG + hOf(j), mus = muOf(i), sx0 = Math.sqrt(1 - mus * mus), L = [0, 0, 0], F = [0, 0, 0], NT = 8, NP = 8, S = 16;
        for (let a = 0; a < NT; a++) for (let b = 0; b < NP; b++) {
            const ct = 1 - (2 * (a + 0.5)) / NT, st = Math.sqrt(1 - ct * ct), ph = ((b + 0.5) / NP) * Math.PI * 2, dx = st * Math.cos(ph);
            const dg = r * r * (ct * ct - 1) + RG * RG, hit = ct < 0 && dg >= 0, len = hit ? -r * ct - Math.sqrt(dg) : -r * ct + Math.sqrt(r * r * (ct * ct - 1) + RT * RT), ds = len / S;
            const od = [0, 0, 0];
            for (let k = 0; k < S; k++) {
                const t = (k + 0.5) * ds, y = r + ct * t, x = dx * t, z2 = st * st * t * t, rr = Math.sqrt(y * y + z2); density(Math.max(0, rr - RG), _d);
                const m = (y * mus + x * sx0) / rr; sunlight(rr, m, _s);
                for (let q = 0; q < 3; q++) {
                    const sc = BETA_R[q] * _d[0] + bm * _d[1], ex = BETA_R[q] * _d[0] + bme * _d[1] + BETA_O[q] * _d[2], T = Math.exp(-(od[q] + ex * ds * 0.5)); od[q] += ex * ds;
                    L[q] += T * sc * ds * _s[q] / (4 * Math.PI); F[q] += T * sc * ds;
                }
            }
            if (hit) { const y = r + ct * len, x = dx * len; const m = (y * mus + x * sx0) / RG; sunlight(RG + 1e-4, m, _s); for (let q = 0; q < 3; q++) L[q] += Math.exp(-od[q]) * _s[q] * Math.max(0, m) * ALBEDO / Math.PI; }
        }
        for (let q = 0; q < 3; q++) multi[(j * MS + i) * 3 + q] = (L[q] / (NT * NP)) / (1 - F[q] / (NT * NP));
    }
    const bounced = (h, mus, out) => {
        const y = Math.min(MH - 1.001, Math.sqrt(Math.max(0, h) / 60) * (MH - 1)), x = Math.min(MS - 1.001, Math.max(0, ((mus - sy) / 0.24 + 0.5) * (MS - 1))), i = x | 0, j = y | 0, fx = x - i, fy = y - j, o = (j * MS + i) * 3, p = o + MS * 3;
        for (let q = 0; q < 3; q++) out[q] = (multi[o + q] * (1 - fx) + multi[o + 3 + q] * fx) * (1 - fy) + (multi[p + q] * (1 - fx) + multi[p + 3 + q] * fx) * fy;
        return out;
    };

    // radiance of the clear sky from direction (dx,dy,dz), the sun itself left out
    const _m = [0, 0, 0], e = [0, 0, 0];
    const radiance = (dx, dy, dz, out) => {
        dy = Math.max(dy, 0);
        const len = -cy * dy + Math.sqrt(cy * cy * (dy * dy - 1) + RT * RT), S = 40, mu = dx * sx + dy * sy + dz * sz;
        const pR = (3 / (16 * Math.PI)) * (1 + mu * mu), pM = ((3 * (1 - G * G)) / (8 * Math.PI * (2 + G * G))) * (1 + mu * mu) / Math.pow(1 + G * G - 2 * G * mu, 1.5);
        let last = 0; e[0] = e[1] = e[2] = 0; out[0] = out[1] = out[2] = 0;
        for (let k = 0; k < S; k++) {
            const u = (k + 1) / S, t1 = len * u * u, ds = t1 - last, t = (t1 + last) / 2; last = t1;      // finer near the eye, where the air is thickest
            const x = dx * t, y = cy + dy * t, z = dz * t, r = Math.sqrt(x * x + y * y + z * z), h = Math.max(0, r - RG), mus = (x * sx + y * sy + z * sz) / r;
            density(h, _d); sunlight(r, mus, _s); bounced(h, mus, _m);
            for (let q = 0; q < 3; q++) {
                const sr = BETA_R[q] * _d[0], sm = bm * _d[1], ex = sr + bme * _d[1] + BETA_O[q] * _d[2], T = Math.exp(-(e[q] + ex * ds * 0.5)); e[q] += ex * ds;
                out[q] += strength[q] * T * ds * ((sr * pR + sm * pM) * _s[q] + (sr + sm) * _m[q]);
            }
        }
        return out;
    };
    const sun = sunlight(cy, sy, [0, 0, 0]).map((v, q) => v * strength[q]);          // direct sunlight reaching the ground
    return { radiance, sun, sunDir };
}

const half = THREE.DataUtils.toHalfFloat;

// The table for the dome and the haze. Across: the angle from the sun's bearing, 0 to half a turn (the sky is
// the same on both sides of it, so there is no seam to hide). Up: the square root of the height.
// Its fourth channel has nothing to do with the sky: it is the shade of the clouds on the sea (see clouds.js),
// kept here because every material on the island already reads this table for its haze.
export function bakeSkyTable(model, field, W = 128, H = 96) {
    const lin = new Float32Array(W * H * 3), c = [0, 0, 0], az = Math.atan2(model.sunDir.z, model.sunDir.x), S = field.N;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
        const v = j / (H - 1), y = v * v, r = Math.sqrt(Math.max(0, 1 - y * y)), a = az + (i / (W - 1)) * Math.PI;
        model.radiance(Math.cos(a) * r, y, Math.sin(a) * r, c); lin.set(c, (j * W + i) * 3);
    }
    const look = (u, v, out) => {
        const x = Math.min(W - 1.001, Math.max(0, u * (W - 1))), y = Math.min(H - 1.001, Math.max(0, v * (H - 1))), i = x | 0, j = y | 0, fx = x - i, fy = y - j, o = (j * W + i) * 3, p = o + W * 3;
        for (let q = 0; q < 3; q++) out[q] = (lin[o + q] * (1 - fx) + lin[o + 3 + q] * fx) * (1 - fy) + (lin[p + q] * (1 - fx) + lin[p + 3 + q] * fx) * fy;
        return out;
    };
    const data = new Uint16Array(S * S * 4);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
        look(i / (S - 1), j / (S - 1), c); const o = (j * S + i) * 4;
        data[o] = half(c[0]); data[o + 1] = half(c[1]); data[o + 2] = half(c[2]); data[o + 3] = half(field.shade[j * S + i]);
    }
    const tex = dataTexture(data, S, S, { type: THREE.HalfFloatType, repeat: true });
    // the sky in a direction, for whatever is worked out on the CPU
    const at = (dx, dy, dz, out) => { const n = Math.hypot(dx, dz) || 1, k = Math.cos(az) * (dx / n) + Math.sin(az) * (dz / n); return look(Math.acos(Math.min(1, Math.max(-1, k))) / Math.PI, Math.sqrt(Math.min(1, Math.max(0, dy))), out); };
    return { tex, lin, W, H, S, at };
}

// A normal equirectangular panorama for the ambient light: sky above, a dim
// ground below so that undersides are lit by bounce, not by more sky.
export function bakeEnvPanorama(model, table, ground = [0.05, 0.055, 0.03], W = 192, H = 96) {
    const data = new Uint16Array(W * H * 4), c = [0, 0, 0];
    // hemisphere irradiance, to light the stand-in ground
    let e0 = 0, e1 = 0, e2 = 0, wsum = 0;
    for (let j = 0; j < 16; j++) {
        for (let i = 0; i < 32; i++) {
            const y = (j + 0.5) / 16, a = (i / 32) * Math.PI * 2, r = Math.sqrt(1 - y * y);
            table.at(Math.cos(a) * r, y, Math.sin(a) * r, c);
            e0 += c[0] * y; e1 += c[1] * y; e2 += c[2] * y; wsum += 1;
        }
    }
    const k = (2 * Math.PI) / wsum;   // uniform-in-y sampling of the hemisphere
    const irr = [e0 * k + model.sun[0] * model.sunDir.y, e1 * k + model.sun[1] * model.sunDir.y, e2 * k + model.sun[2] * model.sunDir.y];
    for (let j = 0; j < H; j++) {
        const phi = ((j + 0.5) / H) * Math.PI, y = Math.cos(phi), r = Math.sin(phi);
        for (let i = 0; i < W; i++) {
            const th = ((i + 0.5) / W) * Math.PI * 2;
            // three's equirect: u = atan2(z, x) / 2pi + 0.5
            const a = th - Math.PI, dx = Math.cos(a) * r, dz = Math.sin(a) * r;
            table.at(dx, y, dz, c);
            if (y <= 0) {
                const t = Math.min(1, -y * 6);
                for (let q = 0; q < 3; q++) c[q] = c[q] * (1 - t) * 0.6 + (ground[q] * irr[q] / Math.PI) * (0.4 + 0.6 * t);
            }
            const o = (j * W + i) * 4;
            data[o] = half(c[0]); data[o + 1] = half(c[1]); data[o + 2] = half(c[2]); data[o + 3] = half(1);
        }
    }
    const tex = dataTexture(data, W, H, { type: THREE.HalfFloatType });
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.needsUpdate = true;
    return { tex, irradiance: irr, skyIrradiance: [e0 * k, e1 * k, e2 * k] };
}

// ---- GPU side ------------------------------------------------------------------
export function createAtmosphere({ sunDir, noiseTex, quality, salt = 0 }) {
    const model = createSkyModel({ sunDir });
    const field = bakeCloudField(sunDir);
    const table = bakeSkyTable(model, field, quality.skyW, quality.skyH);
    const env = bakeEnvPanorama(model, table);

    const uSunDir = uniform(new THREE.Vector3(sunDir.x, sunDir.y, sunDir.z));
    const uSunColor = uniform(new THREE.Vector3(model.sun[0], model.sun[1], model.sun[2]));
    const uCloudShade = uniform(0.62);           // how much of the sun a thick cloud takes from the ground under it
    const uHaze = uniform(1.0);

    const flat = Math.hypot(sunDir.x, sunDir.z), sunAz = vec2(sunDir.x / flat, sunDir.z / flat), IN = 1 - 1 / table.S, OFF = 0.5 / table.S;
    // radiance of the clear sky in a direction
    const skyLookup = Fn(([dir]) => {
        // (straight up has no bearing: nudged, it has one, and every bearing reads the same sky there anyway)
        const h = dir.xz.add(vec2(1e-5, 0)), c = clamp(dot(h, sunAz).div(max(length(h), 1e-6)), -1.0, 1.0);
        return texture(table.tex, vec2(acos(c).div(Math.PI), sqrt(clamp(dir.y, 0.0, 1.0))).mul(IN).add(OFF)).level(0).rgb;
    });

    const hg = Fn(([mu, g]) => {
        const g2 = g.mul(g);
        return float(1).sub(g2).div(pow(float(1).add(g2).sub(g.mul(2).mul(mu)), 1.5).mul(12.566));
    });

    const clouds = createClouds({ sunDir, field, noiseTex, quality, skyLookup, uSunDir, uSunColor, hg });

    // The shade the clouds cast on a point of the world: follow the sunbeam up to the level they stand on.
    // Shadows drifting over the woods and hills are what gives a wide view of the island its form, but the few clouds up-sun of it leave
    // it without any for minutes on end. So the island gets its own, from a part of the pattern where there are always a few; nobody can
    // tell that they belong to no cloud. They keep away from the eye: where one stands the sun shines.
    const shadeAt = (P) => {
        const q = P.xz.add(clouds.run.mul(float(BASE).sub(P.y))).toConst(), at = q.add(clouds.uDrift).toConst(), cast = (at) => texture(table.tex, at.div(TILE)).level(0).a.oneMinus();
        if (!quality.post) return float(1).sub(cast(at).mul(clouds.roomFor(q)).mul(uCloudShade).mul(step(P.y, BASE)));
        // (which of the two it is turns out on the water off the beach, where neither has any strength: so one look does for both)
        const here = smoothstep(1500.0, 750.0, length(P.xz)).mul(2).sub(1).toConst(), land = here.greaterThan(0).toConst();
        const much = select(land, smoothstep(170.0, 560.0, length(P.sub(cameraPosition))).mul(1.32), clouds.roomFor(q)).mul(abs(here));
        return float(1).sub(cast(select(land, at.add(vec2(10700, 10500)), at)).mul(much).mul(uCloudShade).mul(step(P.y, BASE)));
    };
    // (the smallest machines do without the shadow of the smoke: it would be worked out for everything that is lit)
    const smoke = quality.post ? plumeShade(sunDir) : null, cloudShadow = Fn(([P]) => smoke ? shadeAt(P).mul(smoke(P)) : shadeAt(P));
    // the same shade for a point in the haze
    const cloudShadowAir = Fn(([P]) => shadeAt(P));

    // The sun and the glow round it. The disc is dimmer and redder toward its limb, as the real one is; the haze
    // right in front of it scatters a tight aureole that the table is too coarse to hold.
    const sunGlow = (mu) => {
        const s = max(float(1).sub(mu), 0), rim = float(1 - Math.cos(0.00475)), x = saturate(s.div(rim));      // 0 at the middle, 1 at the limb
        const edge = smoothstep(1.06, 0.94, s.div(rim)), deep = sqrt(max(float(1).sub(x), 0));
        const disc = vec3(1).sub(vec3(0.42, 0.52, 0.66).mul(float(1).sub(deep))).mul(edge).mul(220);
        return uSunColor.mul(disc.add(exp(s.mul(-5200)).mul(1.3)).add(vec3(1.0, 0.9, 0.74).mul(exp(s.mul(-900)).mul(0.26).add(exp(s.mul(-210)).mul(0.075)))));
    };

    // everything overhead along a ray, clouds and all, without the disc
    const skyAlong = (ro, rd, opt) => {
        // One lobe stands for all the dust in the air when the light of the whole sky is worked out, and that is enough for a
        // light; looked at, it lays a grey veil a hand wide round the sun. The dust that does this is coarse, and throws
        // most of its light much closer to the disc (see sunGlow): out here the sky is still blue.
        const off = max(dot(rd, uSunDir).oneMinus(), 0).toConst();
        const sky = skyLookup(rd).mul(mix(vec3(1), vec3(0.50, 0.60, 0.77), exp(off.mul(-6.5)).mul(smoothstep(0.0, 0.016, off).mul(0.75).add(0.25)))).toVar(), clear = vec3(sky).toConst();
        const high = clouds.cirrus(ro, rd, opt.drift, clear).toConst();
        sky.assign(mix(sky, high.rgb, high.a));
        const low = clouds.march(ro, rd, { ...opt, sky: clear }).toConst();
        return { col: sky.mul(low.a).add(low.rgb), open: low.a.mul(high.a.mul(0.8).oneMinus()) };
    };
    const map = clouds.makeMap((ro, rd, opt) => skyAlong(ro, rd, opt).col);
    // the sky as the water sees it, clouds included; `lod` blurs it
    const skyMirror = (dir, lod) => map.now.sample(clouds.mapUV(dir)).level(lod).rgb;
    // The dome on small machines shows that picture several times as large as it was drawn. Read the plain way the edge of a cloud would
    // climb from texel to texel in stairs: so it is read through a rounder curve, sixteen texels in four looks.
    // (That curve blurs too, and clouds out of focus over a sharp mountain are a stage set. So it is made good again: what the picture has more than a
    // blurred copy of it is added once more. And the places are shaken a little by a fine noise, for an edge has detail smaller than a texel.)
    const mapped = (dir) => {
        const size = vec2(clouds.Q.mapW, clouds.Q.mapH), crisp = quality.post >= 1, uv0 = clouds.mapUV(dir).mul(size).sub(0.5).toConst();
        const at = (crisp ? uv0.add(texture(noiseTex, uv0.div(size.x.div(48))).level(1).rg.sub(0.5).mul(2.7)).add(texture(noiseTex, uv0.div(size.x.div(158)).add(0.3)).level(1).gb.sub(0.5).mul(1.0)) : uv0).toConst(), i = floor(at).toConst(), f = at.sub(i).toConst(), g = f.oneMinus().toConst();
        const w0 = g.mul(g).mul(g).div(6).toConst(), w3 = f.mul(f).mul(f).div(6).toConst(), w1 = f.mul(f).mul(f.mul(0.5).sub(1)).add(2 / 3).toConst(), w2 = vec2(1).sub(w0).sub(w1).sub(w3).toConst();
        const lo = w0.add(w1).toConst(), hi = w2.add(w3).toConst(), a = i.sub(0.5).add(w1.div(lo)).div(size).toConst(), b = i.add(1.5).add(w3.div(hi)).div(size).toConst();
        const read = (m) => { const at = (x, y) => m.sample(vec2(x, y)).level(0).rgb; return mix(mix(at(a.x, a.y), at(b.x, a.y), hi.x), mix(at(a.x, b.y), at(b.x, b.y), hi.x), hi.y); };
        const c = mix(read(map.was), read(map.now), map.uBlend);
        if (!crisp) return c;
        const o = at.add(0.5).div(size).toConst(), soft = mix(map.was.sample(o).level(1.6).rgb, map.now.sample(o).level(1.6).rgb, map.uBlend).toConst(), k = c.toConst();
        // (it may darken a cloud, but not the blue beside one: that would be a dark line drawn round it)
        const grey = smoothstep(0.5, 0.85, k.r.div(max(k.b, 1e-4)));
        return max(k.add(k.sub(soft).mul(1.1).clamp(soft.mul(-0.22).mul(grey), soft.mul(0.3))), 0);
    };

    // ---- the thin air between the eye and everything. It takes blue out of what is behind it and gives its own
    // back, so near hills go blue and far ones pale; and there is a little damp mist low over the ground.
    const uFogBase = uniform(0.000034);      // the air itself, per metre
    const uFogLow = uniform(0.00042);        // the mist, at sea level
    const uFogHeight = uniform(62.0);
    const uFogVeil = uniform(0.8);          // and the sea air a few hundred metres deep, damp and full of salt, that makes a mountain a mountain
    const TINT = vec3(0.5, 0.95, 1.95), SALT = vec3(0.84, 1.0, 1.2);      // how unevenly the air takes the three colours; salt takes them nearly alike
    // The mist is the forest's breath and lies over the island. A ray that goes out over the sea would gather it for miles, and the
    // sea be lost behind it long before the horizon: there is only so much of it in any direction.
    const DAMP = 0.17;
    const airTau = (from, to) => {
        const v = to.sub(from), d = length(v), dy = v.y, a = from.y.div(uFogHeight).negate(), b = to.y.div(uFogHeight).negate();
        // integral of exp(-y/H) along the ray
        const slab = select(abs(dy).greaterThan(0.01), exp(a).sub(exp(b)).mul(uFogHeight).div(dy), exp(a)).mul(d);
        // `salt` changes nothing visible; a different value makes every shader text new, which is how a
        // cold shader cache is reproduced when measuring load times (?salt=n)
        // The sea air does not show across a clearing and plainly shows across the island: for the first few hundred metres it
        // is left out, so that what is dark near by stays dark, from there it grows as the square of the distance, and past a
        // kilometre no more is added than the two above add. It is thickest low down, so an eye at the foot of the hills has more of it
        // before it than one above the crowns, which sees twice as far before the woods go pale.
        const above = smoothstep(110.0, 230.0, from.y).toConst();
        const deep = max(d.mul(exp(from.y.add(to.y).mul(-0.5 / 430))).sub(above.mul(180).add(200)), 0).div(520).toConst();
        // From high up one looks down through all of it the short way, not along it: under the eye the island lies in its own
        // colours, and only toward the rim of the picture, where the look slants, does the air gather again. (Even a tenth of the
        // sky's light laid over a wood is as much as the wood itself sends up.)
        const down = smoothstep(0.55, 0.92, dy.negate().div(max(d, 1e-3))).mul(smoothstep(250.0, 1100.0, from.y)).mul(0.85).oneMinus().toConst();
        // (It is the woods that breathe most of it out: past the shore the air is cleaner, and the sea shows its wind. That has to be so from the first
        // water on. Did the air clear only farther out, the sea would be paler near the island than behind it, and a dark band lie under the horizon.)
        const veil = float(1).sub(exp(deep.mul(deep).negate())).mul(uFogVeil).mul(above.mul(-0.5).add(1)).mul(down).mul(smoothstep(700.0, 1350.0, length(to.xz)).mul(-0.45).add(1));
        // (And far out at sea it is what the horizon goes under in: a white that takes all colours alike. Were it left to the clear air,
        // which takes the blue first, there would be a line of cyan along the edge of the sea.)
        const sunk = d.div(13000).toConst();
        // The clear air too is let in slowly: a wood four hundred metres off keeps its black, the hills behind it go blue.
        const clear = d.mul(d).div(d.add(700)).mul(down);
        // And the mist lies between the trunks. An eye among them looks along it, an eye over the crowns sees their tops, which stand out of it.
        const damp = slab.mul(above.mul(0.75).oneMinus()).mul(down);
        return { thin: clear.mul(uFogBase).mul(uHaze), veil: veil.mul(uHaze), mist: sunk.mul(sqrt(sunk)).mul(uHaze).add(float(1).sub(exp(max(damp, 0.0).mul(d.div(d.add(70))).mul(uFogLow).div(-DAMP))).mul(DAMP).mul(uHaze)).add(float(salt * 1e-9).mul(1e-9)) };
    };
    // `far`: 0 for what is near, 1 for what the air has all but hidden. What it is hidden by at the very last is the sky it
    // stands against: a horizon is where the two are the same.
    const airColor = (dir, far = float(0)) => {
        // (straight down there is no bearing to take the colour from, and it must not matter which way it is lost: it turns
        // to the sky square to the sun as the eye turns down)
        const r = max(length(dir.xz), 1e-4), fall = max(dir.y.negate(), 0), h = mix(dir.xz.div(r), vec2(sunAz.y.negate(), sunAz.x), smoothstep(0.5, 0.98, fall)).mul(select(dir.y.greaterThan(0), r, 1)).toConst(), up = max(dir.y, 0), mu = dot(dir, uSunDir);
        // (one look at the sky does for both kinds: a little above the horizon near by, on it at the very last)
        const low = skyLookup(normalize(vec3(h.x, up.mul(0.6).add(mix(0.08, 0.012, far)).add(fall.mul(0.25)), h.y))).toConst();
        return {
            thin: low.mul(0.92),
            // (mist is drops of water, whiter than the sky that lights it; but most of what hangs in clear air is far finer, and blue)
            mist: mix(vec3(dot(low, vec3(0.3, 0.5, 0.2))).mul(vec3(0.97, 1.02, 1.09)), low, far.mul(0.3).add(0.7)).mul(mix(0.72, 1.0, far)).add(uSunColor.mul(hg(mu, float(0.62))).mul(mix(0.05, 0.02, far))),
        };
    };
    const farOf = (tau) => smoothstep(0.3, 1.3, tau.mist.add(tau.thin).add(tau.veil));
    // what a colour at `to` looks like from `from`
    const throughAir = (c, from, to) => {
        const tau = airTau(from, to), air = airColor(normalize(to.sub(from)), farOf(tau).toConst()), T = exp(TINT.mul(tau.thin).negate()), M = exp(SALT.mul(tau.veil).add(tau.mist).negate());
        return mix(air.mist, mix(air.thin, c, T), M);
    };
    // and back: what a thing looks like without the air in front of it. (For what is seen through the water, or in it: that
    // was drawn with its haze already, and the water's own is still to come.) Returns a function of the colour.
    const airTaken = (from, to) => {
        const tau = airTau(from, to), air = airColor(normalize(to.sub(from)), farOf(tau).toConst()), T = exp(TINT.mul(tau.thin).negate()).toConst(), M = exp(SALT.mul(tau.veil).add(tau.mist).negate()).toConst();
        const own = air.mist.mul(M.oneMinus()).add(air.thin.mul(T.oneMinus()).mul(M)).toConst(), k = max(T.mul(M), 0.06).toConst();
        return (c) => max(c.sub(own), 0).div(k);
    };
    const fogNode = Fn(() => vec4(throughAir(output.rgb, cameraPosition, positionWorld), output.a))();

    // ---- dome
    const PIT = 0.008;                       // how wide a pit in a cloud may look, as an angle
    const domeMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
    domeMat.vertexNode = Fn(() => { const p = modelViewProjection; p.z.assign(p.w); return p; })();
    domeMat.colorNode = Fn(() => {
        const dir = normalize(positionWorld.sub(cameraPosition)).toConst(), mu = dot(dir, uSunDir);
        if (!quality.clouds.direct) { const c = mapped(dir); return vec4(c.add(sunGlow(mu).mul(smoothstep(6.0, 2.0, c.g))), 1); }
        const s = skyAlong(cameraPosition, dir, { from: map.nearest(dir), steps: quality.clouds.steps, sunSteps: quality.clouds.sun, jitter: grain(), two: true, drift: clouds.uDrift, churn: clouds.uChurn });
        // Between two heads of a cloud one sees here and there a scrap of wall further in, that the sun does not reach. In truth it is
        // bright all the same: white walls stand round it on every side and light it. The march knows nothing of that, and would leave a
        // dark speck there. So what is darker than everything on a small ring round it gets the light of the darkest place on that ring.
        // (No edge and no grey base is ever that: from there some of the ring lies in the dark too. The ring is read off the small
        // picture of the sky that the water mirrors, and off a softened copy of it: that one is drawn plainly and has hard edges where this one has none.
        // Only the brightness is taken from there. Beside the open sky the darkest place is the blue, and that has no business on a cloud.)
        const lum = (c) => dot(c, vec3(0.25, 0.6, 0.15)), across = normalize(cross(dir, vec3(0, 1, 0.001))).toConst(), over = cross(across, dir).toConst(), wall = float(1e6).toVar(), own = max(lum(s.col), 1e-4).toConst();
        // (and in the open blue there is no cloud to have a pit)
        If(s.open.lessThan(0.7), () => { for (let k = 0; k < 8; k++) {
            const a = (k + 0.5) * Math.PI / 4, l = lum(skyMirror(normalize(dir.add(across.mul(Math.cos(a) * PIT)).add(over.mul(Math.sin(a) * PIT))), 1.2));
            wall.assign(min(wall, l));
        } });
        const lit = s.col.mul(mix(1.0, clamp(wall.div(own), 1.0, 2.5), smoothstep(0.03, 0.2, float(1).sub(own.div(max(wall, 1e-4)))).mul(smoothstep(0.7, 0.25, s.open)).mul(select(wall.lessThan(1e5), 0.6, 0))));
        return vec4(lit.add(sunGlow(mu).mul(s.open)), 1);
    })();
    domeMat.toneMapped = true;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), domeMat);
    dome.frustumCulled = false;
    // (after everything solid: what the island hides is not worked out)
    dome.renderOrder = 1000;
    dome.name = 'sky';

    // ---- and from above. Looking down from over their level the clouds lie between the eye and the sea, so they are
    // laid over the finished picture as far as the first solid thing along each ray. Only the view from high up
    // needs this: below that level nothing solid stands behind a cloud.
    const under = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, transparent: true, depthWrite: false, depthTest: false, fog: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    under.vertexNode = Fn(() => { const p = modelViewProjection; p.z.assign(p.w); return p; })();
    under.outputNode = Fn(() => {
        const dir = normalize(positionWorld.sub(cameraPosition)).toConst(), out = vec4(0).toVar();
        If(dir.y.lessThan(0), () => {
            const z = perspectiveDepthToViewZ(viewportDepthTexture(screenUV).r, cameraNear, cameraFar).negate(), ahead = normalize(positionView).z.negate();
            // (the sea past the far plane has no depth of its own, but it is certainly behind them)
            const limit = select(z.greaterThan(cameraFar.mul(0.9)), 1e6, z.div(max(ahead, 0.05)));
            const c = clouds.march(cameraPosition, dir, { steps: quality.clouds.above, sunSteps: 3, limit, fine: quality.post >= 1, jitter: quality.taa ? grain() : float(0.5), two: quality.taa, drift: clouds.uDrift, churn: clouds.uChurn, sky: airColor(dir).thin });
            out.assign(vec4(c.rgb, c.a.oneMinus()));
        });
        return out;
    })();
    const veil = new THREE.Mesh(dome.geometry, under);
    veil.frustumCulled = false; veil.renderOrder = 12; veil.name = 'clouds below'; veil.visible = false;
    dome.add(veil);

    const update = (renderer, camera, seconds) => { clouds.update(renderer, seconds); map.update(renderer, camera.position); veil.visible = camera.position.y > BASE - 40; };

    return {
        model, table, field, clouds, env, dome, fogNode, skyLookup, skyMirror, hg, cloudShadow, cloudShadowAir, throughAir, airTaken, airTau, airColor, update,
        uSunDir, uSunColor, uCloudShade, uHaze, uFogBase, uFogLow, uFogHeight, uFogVeil,
        sunColor: new THREE.Color(model.sun[0], model.sun[1], model.sun[2]),
    };
}
