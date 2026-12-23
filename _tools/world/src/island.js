// The island as data: where things are, and how high the ground is. Pure CPU,
// no three.js, so it also runs in Node (see ../relief.mjs).
//
// Axes: +x east, +z south, +y up, metres. Sea level is y = 0.
import { clamp, lerp, smoothstep, smin, smax, fbm2, ridged2, perlin2, polyDist, hash2, mulberry32 } from './noise.js';
import { SEDIMENT } from './beds.js';
import { tongueAt, ravineAt, SCARS } from './volcano.js';

export const WORLD = 2560;          // side of the square the heightmap covers
export const SEA_FLOOR = -62;

// ---- designed features --------------------------------------------------------
export const VOLCANO = { x: 70, z: -380, rim: 66, top: 262, floor: 196 };
const RIM_STAND = Math.atan2(0.24, 0.97);          // which way from its middle the stop's camera stands on the rim (places.js)
export const LAKE = { x: 430, z: 120, r: 150 };
export const RIDGE = [[150, -250], [215, -180], [262, -112], [300, -40]];
export const RIVER = [[96, -118], [20, -70], [-46, 4], [-18, 78], [70, 128], [190, 138], [300, 118], [430, 120], [575, 150], [690, 172], [800, 196], [960, 230]];
export const TRAIL = [[-250, 210], [-170, 150], [-80, 150], [10, 176], [96, 196], [176, 190], [250, 168]];
export const CANYON = [[352, 486], [420, 462], [490, 470], [556, 486], [628, 506], [730, 540]];
export const STACKS = [[-748, -404, 30, 58], [-790, -322, 21, 40], [-716, -486, 36, 66], [-822, -430, 15, 26], [-694, -292, 13, 22]];

// Named places. `at` is the ground point the place is about; cameras, props and
// planting are all derived from it (see places.js).
export const SITES = {
    overlook: { x: -508, z: 318 },
    typing: { x: -332, z: -84 },
    balloons: { x: -604, z: -352 },
    apps: { x: -152, z: 262 },
    games: { x: 70, z: -380 },
    mac: { x: 262, z: -112 },
    tesla: { x: 10, z: 176 },
    music: { x: 372, z: 268 },
    log: { x: 490, z: 470 },
    index: { x: 0, z: 0 },
    contact: { x: 150, z: 700 },
};

// nearest and second nearest of a scatter of points, which it was, and the way to it: [f1, f2, id, dx, dz]
const _v = [0, 0, 0, 0, 0];
export function cells(x, z, seed) {
    const xi = Math.floor(x), zi = Math.floor(z);
    let a = 9, b = 9, id = 0, ex = 0, ez = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const cx = xi + i, cz = zi + j, h = hash2(cx, cz, seed), h2 = (h * 977.13) % 1;
        const dx = cx + 0.12 + 0.76 * h - x, dz = cz + 0.12 + 0.76 * h2 - z, d = dx * dx + dz * dz;
        if (d < a) { b = a; a = d; id = (h * 311.7) % 1; ex = dx; ez = dz; } else if (d < b) b = d;
    }
    _v[0] = Math.sqrt(a); _v[1] = Math.sqrt(b); _v[2] = id; _v[3] = ex; _v[4] = ez;
    return _v;
}

const coastNoise = (x, z) => {
    const a = Math.atan2(z, x);
    // big lobes (bays and headlands), then smaller coves
    return 150 * fbm2(Math.cos(a) * 1.15 + 3.1, Math.sin(a) * 1.15 - 1.3, 4) + 64 * fbm2(x / 300 + 9.2, z / 300 + 4.4, 4);
};

// signed distance to the coast, + inland (before features move it)
function shoreDist(x, z) {
    const r = Math.hypot(x * 0.93, z * 1.04);
    return 770 + coastNoise(x, z) - r;
}

// The mesas are one high tableland, cut up afterwards by what drains off it (`drain` below). Round the ledge the
// stop's camera and its animal stand on, and by the lagoon to the north, the ground stays as they were set down on.
const tableland = (x, z) => 74 + 20 * fbm2(x / 150 + 4, z / 150, 2) + 3 * fbm2(x / 27, z / 27, 3);
const fromLedge = (x, z) => smoothstep(34, 70, Math.min(Math.hypot(x - 294, z - 484), Math.hypot(x - 322, z - 478), Math.hypot(x - 376, z - 262) - 50));

// The gravel slope to the left of that ledge, close under the camera (cliffs.js carves it as well, though it is not
// steep). It keeps clear of where the camera and the animal stand.
const LOG_CREST = [[305, 487], [309, 477], [312, 472]];
export const LOG_RIB = (x, z) => smoothstep(19, 12, Math.hypot(x - 309, z - 462)) * smoothstep(6, 9, Math.hypot(x - 322, z - 478)) * smoothstep(8, 13, Math.hypot(x - 294, z - 484));

// How far from the lake's middle, as its shore goes: spits and bays, but for the piece of shore the lagoon's stop looks
// out from, which stays where it was drawn.
const byMusic = (x, z) => 1 - smoothstep(95, 170, Math.hypot(x - 384, z - 256));
const lakeDist = (x, z) => {
    const d = Math.hypot(x - LAKE.x, (z - LAKE.z) * 1.25) + 18 * fbm2(x / 95 + 7, z / 95, 3);
    return d > 420 ? d : d + (1 - byMusic(x, z)) * (92 * fbm2(x / 118 + 2.4, z / 118 - 4, 2) + 15 * perlin2(x / 31, z / 31) + 14);
};
// The sea's bed. It shelves slowly here and falls away close to the shore there; off the wide shelves there are bars of
// sand, banks of reef with channels between them, and pools. (`o`: metres from the shore)
const seabed = (x, z, o) => {
    const calm = 1 - 0.75 * smoothstep(210, 110, Math.hypot(x - 136, z - 800)), broad = fbm2(x / 260 + 11, z / 260 - 3, 3);
    const w = lerp(1, lerp(0.5, 2.3, smoothstep(-0.32, 0.38, broad)), calm), q = o < 26 ? o : 26 + (o - 26) / w;
    let h = -(0.05 * Math.min(q, 60) + 0.11 * Math.max(0, Math.min(q, 160) - 60) + (-SEA_FLOOR - 14) * smoothstep(120, 520, q));
    if (o > 18 && o < 420 && h > -26) {
        const open = smoothstep(18, 60, o) * calm;
        // (reefs grow along a coast and not across it: a belt some way out, long in the coast's own direction, and little
        // outside that belt. So they are looked up as if the sea were squeezed toward the shore.)
        const out = (700 + o * 2.6) / Math.max(Math.hypot(x, z), 1), ax = x * out, az = z * out, belt = smoothstep(50, 100, o) * smoothstep(240, 150, o);
        h += open * 1.5 * smoothstep(0.1, 0.5, perlin2(ax / 80 - 5, az / 80 + 2 * perlin2(x / 120, z / 120))) * smoothstep(-9, -2, h);
        const reef = smoothstep(0.02, 0.24, fbm2(ax / 92 + 40, az / 92, 3) + 0.3 * belt - 0.19) * open * smoothstep(-22, -7, h);
        if (reef > 0) { const cut = smoothstep(0.72, 0.9, ridged2(x / 52 + 6, z / 52, 2)), head = -1.5 - 1.6 * ridged2(x / 17, z / 17, 3) + 1.2 * perlin2(x / 6, z / 6); h = lerp(h, Math.max(h, head), reef * (1 - cut)); }
        h -= open * 3.2 * smoothstep(0.25, 0.6, perlin2(ax / 60 - 9, az / 60 + 2)) * (1 - reef);
        h = Math.min(h, -0.9 * open - 0.4);
    }
    return h;
};

// The height of the island's large shapes at (x, z). Everything else in the
// world reads the baked grid (heightAt), not this.
export function shapeHeight(x, z) {
    if (Math.hypot(x * 0.93, z * 1.04) > 1410) return SEA_FLOOR;
    const s = shoreDist(x, z);
    let h;
    if (s < 0) {
        h = seabed(x, z, -s);
    } else {
        // beaches of uneven width; here and there no beach at all, just rock rising from the water
        const bw = 12 + 46 * smoothstep(-0.2, 0.5, fbm2(x / 210 + 20, z / 210 - 7, 3));
        const rocky = smoothstep(0.18, 0.5, fbm2(x / 160 - 31, z / 160 + 12, 3));
        h = 2.6 * clamp(s / bw, 0, 1) + 15 * smoothstep(bw * 0.6, 250, s) + 7 * rocky * smoothstep(0, 16, s);
    }
    const inland = smoothstep(30, 330, s);

    // rolling hills, a few rocky spines
    if (s > 6) {
        const hills = fbm2(x / 290 + 1.7, z / 290 - 2.9, 5);
        h += inland * (30 * hills + 14 * Math.max(0, hills) * ridged2(x / 150, z / 150, 4));
        h += inland * 3.2 * fbm2(x / 46, z / 46, 3) + smoothstep(8, 60, s) * 0.7 * fbm2(x / 11, z / 11, 2);
    }

    // volcano: concave cone, flattened summit, crater bowl, radial gullies
    {
        const dx = x - VOLCANO.x, dz = z - VOLCANO.z, d = Math.hypot(dx, dz);
        if (d < 520) {
            const a = Math.atan2(dz, dx), ca = Math.cos(a), sa = Math.sin(a), flank = smoothstep(30, 200, d);
            // rain has cut gullies between sharp ribs, with finer ones feeding them lower down; and the
            // cone was built by flows that did not all run the same way, so it is not quite round
            const gully = 1 + (0.17 * ridged2(ca * 3.2 + 5, sa * 3.2 + d / 420, 3) + 0.09 * ridged2(ca * 8.3 + 1, sa * 8.3 + d / 230, 2) * smoothstep(-0.2, 0.3, fbm2(ca * 2.1 + 7, sa * 2.1 + d / 300, 2)) * smoothstep(90, 260, d) - 0.06) * flank
                - 0.05 * (1 - flank) + 0.07 * fbm2(ca * 1.15 + 3, sa * 1.15 + 8, 2) * smoothstep(70, 230, d);
            let cone = (330 * Math.pow(clamp(1 - d / 470, 0, 1), 2.25) + 46 * Math.exp(-(d * d) / (250 * 250))) * gully;
            // (where the stop's camera stands on the rim, and round about it, the ground stays as it was set down on)
            const da = Math.abs(a - RIM_STAND), own = (1 - smoothstep(0.85, 0.5, Math.min(da, 2 * Math.PI - da)) * smoothstep(150, 105, d)) * smoothstep(34, 44, d);
            // The slope runs up to a sharp and broken edge, higher here and lower there: rounded off, the mountain
            // is a hill with a hole in it.
            const edge = own * smoothstep(42, 62, d), crown = edge * (13 * fbm2(ca * 1.5 + 9, sa * 1.5 + 2, 2) + 6 * fbm2(ca * 4.3 + 1, sa * 4.3, 2) + 3);
            cone = smin(cone, VOLCANO.top + crown + 7 * fbm2(x / 30, z / 30, 2), lerp(26, 6, edge));
            // water has cut ravines down its sides, and lava has run down between them
            const far = own * smoothstep(60, 120, polyDist(x, z, RIDGE)[0]) * smoothstep(34, 80, polyDist(x, z, RIVER)[0]);
            if (far > 0 && d > 60) {
                const r = ravineAt(a, d); cone += far * (5 * r[1] - r[0]);
                const t = tongueAt(a, d); cone += far * t[0] * (3.4 + 2.2 * smoothstep(0.35, 0.72, Math.abs(t[1])) + 0.9 * perlin2(x / 6, z / 6)) * smoothstep(74, 100, d);
            }
            // The pit: a wall down to a level floor, here in one sheer drop and there in two with a shelf between them.
            // In places the wall has come down: there the rim stands further back and what fell leans against its foot.
            let back = 0, fan = -1e9;
            if (d < 130) for (const [at, w, deep, high] of SCARS) {
                const e = Math.abs(a - at), g = own * Math.exp(-((Math.min(e, 2 * Math.PI - e) / w) ** 2)); if (g * deep > back) back = g * deep;
                fan = Math.max(fan, VOLCANO.floor - 5 + high - 0.78 * Math.hypot(dx - Math.cos(at) * (45 + deep), dz - Math.sin(at) * (45 + deep)));
            }
            const wob = 3.5 * perlin2(x / 9, z / 9) - back, n1 = perlin2(ca * 2.1 + 4, sa * 2.1 + 7), n2 = perlin2(ca * 1.7 - 5, sa * 1.7 + 1);
            const upper = 0.52 + own * 0.42 * clamp(n1 * 1.4, -0.75, 0.75), shelf = own * smoothstep(-0.15, 0.4, n2) * 7;
            cone -= (VOLCANO.top - VOLCANO.floor) * (upper * smoothstep(VOLCANO.rim, 57 - shelf * 0.6, d + wob) + (1 - upper) * smoothstep(50 + shelf, 41, d + wob));
            // (the floor falls away toward the wall's foot, so that the lake reaches the wall all the way round)
            cone -= 4.5 * smoothstep(36.5, 41, d) * smoothstep(47.5, 43.5, d + wob * own);
            if (d < 90) cone = smax(cone, fan + 1.1 * perlin2(x / 5, z / 5), 2);
            // a notch in the south-west rim, where lava once left
            const notch = Math.exp(-Math.pow((a - 2.25) / lerp(0.33, 0.2, own), 2)) * smoothstep(120, 55, d) * smoothstep(20, 50, d);
            cone -= 24 * notch;
            h += cone * smoothstep(520, 300, d);
        }
    }

    // the spur the outpost stands on
    {
        const [d, t] = polyDist(x, z, RIDGE);
        if (d < 260) {
            h += 74 * Math.exp(-(d * d) / (62 * 62)) * (0.86 + 0.2 * fbm2(x / 60, z / 60, 3));
            // (its sides are cut by chutes, no two as far apart, each with what came down it lying in a cone at its foot)
            const side = x + z * 1.1 > 172 + 18 * Math.sin(t * 5) ? 9.3 : 0, chute = smoothstep(0.5, 0.86, ridged2(t * 6.4 + side + 0.004 * d, 2.7 + side, 2));
            h += chute * (4 * smoothstep(74, 100, d) * smoothstep(150, 110, d) - 17 * smoothstep(24, 50, d) * smoothstep(104, 78, d));
        }
    }

    // overlook headland: a high shoulder that drops away to the north-east
    {
        const dx = x - (SITES.overlook.x - 26), dz = z - (SITES.overlook.z + 22);
        const d = Math.hypot(dx * 0.9, dz * 1.1);
        if (d < 380) {
            const lean = (dx - dz) * 0.0016; // steeper where the view is
            h += 108 * smoothstep(300 - lean * 300, 26, d) * (0.9 + 0.12 * fbm2(x / 70, z / 70, 3)) * smoothstep(-14, 46 + 14 * perlin2(x / 31, z / 31), s);
        }
    }

    // sea cliffs in the north-west, and stacks off them
    {
        const dx = x - SITES.balloons.x, dz = z - SITES.balloons.z, d = Math.hypot(dx, dz);
        if (d < 420) {
            const m = smoothstep(400, 150, d);
            const cliff = (84 + 16 * fbm2(x / 90, z / 90, 3)) * smoothstep(-6, 34 + 10 * perlin2(x / 23, z / 23), s);
            h = lerp(h, Math.max(h, cliff * (0.55 + 0.45 * smoothstep(-40, 160, s))), m * smoothstep(-12, 6, s));
        }
        for (const [sx, sz, r, top] of STACKS) {
            const ds = Math.hypot(x - sx, z - sz);
            if (ds < r * 3.4) {
                const an = Math.atan2(z - sz, x - sx);
                const wob = 1 + 0.3 * fbm2(Math.cos(an) * 1.6 + sx, Math.sin(an) * 1.6 + sz, 3) + 0.08 * perlin2(x / 3.1, z / 3.1);
                const q = ds / (r * wob) * (1 + 0.1 * perlin2(x / 2.9 + sz, z / 2.9));
                // Sheer sides and a broken crown: the stack is split from top to bottom by joints, and each of the
                // pillars between them has lost a different length off its head.
                const lean = 1 + 0.25 * Math.cos(an - sx), c = cells(x / (r * 0.44) + sx, z / (r * 0.44), 17);
                // (a pillar stands or has gone as a whole: cut off where the outline happens to run, what is left of it is a blade)
                const qc = Math.hypot(x + c[3] * r * 0.44 - sx, z + c[4] * r * 0.44 - sz) / (r * 0.86), qe = 0.35 * q + 0.65 * Math.max(qc, q * 0.8);
                // (the outer ones more of it: it narrows toward the top)
                const lost = (0.06 + 0.42 * c[2] * c[2]) * smoothstep(0.12, 0.62, qc) + 0.2 * smoothstep(0.42, 0.85, qc) + 0.34 * c[2] * smoothstep(0.4, 0.8, qc) * Math.max(0, -Math.sin(an));
                // (and none was cut off with a saw: each head falls away to a side of its own, and its corners have gone)
                const w1 = c[2] * 43.7 % 1 * 6.283, fell = r > 20 ? smoothstep(2.5, 9, ds) * (5 * Math.max(0, (c[3] * Math.cos(w1) + c[4] * Math.sin(w1)) * 1.7 + 0.35) + 5.5 * smoothstep(0.42, 0.04, c[1] - c[0]) ** 2 + 4 * Math.max(0, 0.2 + perlin2(x / 5.3 + sz, z / 5.3))) : 0;
                // (the last of them, in the middle, stands up as a broken tooth and no table: notched, and lower to seaward)
                const crown = r > 20 ? smoothstep(13, 5, ds) * (6.5 * perlin2(x / 6.3 + 3, z / 6.3 + sz) + 3.2 * perlin2(x / 2.7, z / 2.7 + 7) - 0.32 * Math.max(0, dx - sx + SITES.balloons.x)) : 0;
                const pillar = (top * lean * (1 - lost) - fell + crown) * smoothstep(1.0, 0.86, qe) + 2 * fbm2(x / 9 + sx, z / 9, 3) * smoothstep(1.0, 0.7, q);
                // a low broken shelf at its foot, awash
                // (which falls away into deep water well inside the reach of this stack, and not in a ring:
                // a shelf that ended where the arithmetic does showed from the air as a pale disc)
                const qa = q + 0.25 * perlin2(x / 7, z / 7), qo = q * (1 + 0.3 * perlin2(x / 29 + sx, z / 29));
                const apron = 5.2 * smoothstep(1.9, 1.0, qa) - 5.5 - 70 * smoothstep(1.35, 2.7, qo);
                h = Math.max(h, pillar + apron);
            }
        }
    }

    // keyboard terrace: a levelled shelf
    {
        const d0 = Math.hypot(x - SITES.typing.x, z - SITES.typing.z);
        if (d0 < 170) { const d = d0 + 26 * fbm2(x / 55 + 3, z / 55, 3); h = lerp(h, 47 + 0.5 * fbm2(x / 16, z / 16, 2), smoothstep(112, 50, d)); }
    }

    // nesting ground: a sandy hollow
    {
        const d0 = Math.hypot(x - SITES.apps.x, z - SITES.apps.z);
        if (d0 < 150) { const d = d0 + 22 * fbm2(x / 48 - 6, z / 48, 3); h = lerp(h, 8.4 + 0.5 * fbm2(x / 13, z / 13, 2), smoothstep(92, 32, d)); }
    }

    // strata country: stepped mesas and a gorge cut through them
    {
        const dx = x - SITES.log.x, dz = z - SITES.log.z, d = Math.hypot(dx, dz);
        if (d < 290) {
            const m = smoothstep(270, 120, d) * smoothstep(-20, 50, s);
            const mesa = 30 + 62 * smoothstep(-0.35, 0.5, fbm2(x / 170 + 4, z / 170, 4));
            const step = 13;
            const q = mesa / step, f = q - Math.floor(q);
            const terraced = lerp((Math.floor(q) + smoothstep(0.62, 0.92, f)) * step + 1.6 * fbm2(x / 20, z / 20, 2), tableland(x, z), fromLedge(x, z));
            h = lerp(h, terraced, m);
            const dc = polyDist(x, z, CANYON)[0];
            // the walls stand back in bays with buttresses between them (not where the stop's camera looks in from),
            // and what has fallen off them lies in fans along their feet
            const bay = smoothstep(38, 80, Math.hypot(x - 300, z - 484)), wall = 20 + 7 * perlin2(x / 37, z / 37) + bay * (11 * smoothstep(0.42, 0.8, ridged2(x / 41 + 3, z / 41, 2)) - 2)
                // (and well back where the mesa's shadow falls across the floor: a nose standing in it was a black wedge in
                // the middle of the view)
                + 19 * smoothstep(38, 16, Math.hypot(x - 430, (z - 484) * 0.8));
            const fan = (1.6 + 5 * smoothstep(-0.1, 0.5, fbm2(x / 26 + 8, z / 26, 2))) * smoothstep(wall - 11, wall - 1, dc) * bay;
            // (and where the last flood ran it has left its bed, a man deep, now on one side of a bar and now on both)
            const ran = 0.9 * smoothstep(3.4, 1.3, Math.abs(dc - 4.5 - 4.5 * perlin2(x / 23 + 7, z / 23)));
            h = lerp(h, Math.min(h, 3.3 + 0.7 * fbm2(x / 12, z / 12, 2) + 0.03 * dc - ran + fan), m * smoothstep(wall + 9, wall - 4, dc));
            // the slope above the ledge comes up in low steps, where one bed after another crops out of its own gravel
            const rib = LOG_RIB(x, z);
            if (rib > 0) { const w = 1.3 * fbm2(x / 13 + 2, z / 13, 2), q2 = (h + w) / 2.8, g = q2 - Math.floor(q2); h = lerp(h, (Math.floor(q2) + smoothstep(0.55, 0.92, g)) * 2.8 - w - 0.5, rib); }
            // (its crest is kept low, or in the afternoon sun the animal below it would stand in its shadow)
            h -= 2.1 * smoothstep(7.5, 2.5, polyDist(x, z, LOG_CREST)[0]);
            // (nor does the knob on the wall across from it stand so high that the tip of its shadow lies, a black shape
            // by itself, on the lit wall behind)
            h -= 3.6 * smoothstep(14, 5, Math.hypot(x - 349, z - 452));
        }
    }

    // lake, and the river that feeds and drains it. Both sit at sea level, so
    // the one water surface serves the sea, the river and the lake.
    {
        // (its bank is a mud flat a stone's throw wide in one place, and in the next the trees' roots hang over the water)
        const dl = lakeDist(x, z), own = byMusic(x, z), flat = lerp(smoothstep(-0.25, 0.3, fbm2(x / 63 - 8, z / 63, 2)), 1, own);
        let lake = -5.2 * smoothstep(LAKE.r, LAKE.r * 0.25, dl) - 0.9 + 3.2 * smoothstep(LAKE.r * lerp(0.97, 0.82, flat), LAKE.r * lerp(1.06, 1.25, flat), dl) + 0.05 * Math.max(0, dl - LAKE.r * 1.25);
        // (where the river comes in it has dropped what it carried: bars of mud, just awash)
        const delta = (1 - own) * smoothstep(74, 30, Math.hypot(x - 322, (z - 112) * 1.2)); if (delta > 0) lake += delta * Math.max(0, 0.35 - lake) * smoothstep(-0.05, 0.28, perlin2(x / 21, z / 11));
        const pr = polyDist(x, z, RIVER);
        const dr = pr[0] + 9 * perlin2(x / 46, z / 46) + 3 * perlin2(x / 13, z / 13);
        const tr = Math.min(1, pr[1] / 0.42);                       // 0 at the spring, 1 by the lake
        const half = 0.6 + 9.5 * Math.pow(tr, 0.8) * (0.75 + 0.5 * (0.5 + 0.5 * perlin2(x / 60 + 5, z / 60)));
        // (a bar of silt on one side, a cut bank on the other)
        const bank = 2.5 + 3 * tr + (4 + 13 * tr) * smoothstep(-0.15, 0.4, perlin2(x / 37 + 2, z / 37));
        const bed = -(0.25 + 1.5 * tr) + (2.3 + 1.5 * tr) * smoothstep(half, half + bank, dr) + 0.024 * Math.pow(Math.max(0, dr - half - 5 - 8 * tr), 1.28);
        // each only reshapes the ground near it, so hills further off keep their height (and the spring least of all,
        // or it would take the foot of the mountain away)
        const wl = smoothstep(LAKE.r * 2.3, LAKE.r * 1.15, dl), near = smoothstep(70, 250, Math.hypot(x - RIVER[0][0], z - RIVER[0][1])), wr = smoothstep(lerp(105, 200, near), lerp(26, 70, near), dr);
        if (wl > 0) h = lerp(h, smin(h, lake, 7), wl);
        if (wr > 0) h = lerp(h, smin(h, bed, 7), wr);
    }

    // outpost: a levelled shoulder on the spur, room for a tower and for someone to stand back from it
    {
        const d = Math.hypot(x - SITES.mac.x, z - SITES.mac.z) + 6 * perlin2(x / 19, z / 19);
        if (d < 80) h = lerp(h, 99 + 0.4 * fbm2(x / 14, z / 14, 2), smoothstep(66, 24, d));
    }
    return h;
}

// ---- the baked island ---------------------------------------------------------
// height: Float32 N*N (row = z). info A: normal.x, normal.z, vegetation, ao.
// info B: volcanic, strata, trail, wet.
// Round the stone keys the grass is worn away by whoever comes to use them, and there is a path to them out of the wood.
// (The board lies turned: keyboard.js says how far. Its middle is a little nearer the camera than the site.)
const YAW = 0.67, WAY = [[6, -6], [11, -13], [12, -22], [19, -31], [22, -44]];
function trodden(x, z) {
    const dx = x - SITES.typing.x, dz = z - SITES.typing.z; if (Math.abs(dx) > 60 || Math.abs(dz) > 60) return 0;
    const u = dx * Math.cos(YAW) + dz * Math.sin(YAW), v = -dx * Math.sin(YAW) + dz * Math.cos(YAW), a = Math.abs(u) - 10.6, b = Math.abs(v - 1.4) - 5.4;
    const off = Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0), stray = 1.3 * perlin2(x / 6, z / 6) + 0.5 * perlin2(x / 2.3, z / 2.3);
    return 0.85 * Math.max(smoothstep(2.6, 0.7, Math.abs(off - 1.3) + stray), smoothstep(2.4, 0.7, polyDist(u, v, WAY)[0] + stray) * smoothstep(46, 34, Math.hypot(dx, dz)));
}

export function createIsland(N = 1024) {
    const height = new Float32Array(N * N);
    const cell = WORLD / (N - 1);
    const half = WORLD / 2;
    const island = { N, cell, height, infoA: null, infoB: null, ready: false };

    island.fillRows = (r0, r1) => {
        for (let j = r0; j < r1; j++) {
            const z = -half + j * cell;
            for (let i = 0; i < N; i++) height[j * N + i] = shapeHeight(-half + i * cell, z);
        }
    };

    // bilinear height of the baked grid
    const gridAt = (x, z) => {
        let fx = (x + half) / cell, fz = (z + half) / cell;
        if (fx < 0 || fz < 0 || fx > N - 1 || fz > N - 1) return SEA_FLOOR;
        let i = Math.floor(fx), j = Math.floor(fz);
        if (i > N - 2) i = N - 2; if (j > N - 2) j = N - 2;
        const u = fx - i, v = fz - j, o = j * N + i;
        const a = height[o], b = height[o + 1], c = height[o + N], d = height[o + N + 1];
        return a + (b - a) * u + ((c + (d - c) * u) - (a + (b - a) * u)) * v;
    };
    island.gridAt = gridAt;
    // set by terrain.js once the detail texture exists; adds the fine relief the GPU adds
    island.detailAt = () => 0;
    island.heightAt = (x, z) => gridAt(x, z) + island.detailAt(x, z);

    island.normalAt = (x, z, out, e = 2.5) => {
        const hx = island.heightAt(x + e, z) - island.heightAt(x - e, z);
        const hz = island.heightAt(x, z + e) - island.heightAt(x, z - e);
        const l = Math.hypot(hx, 2 * e, hz);
        out[0] = -hx / l; out[1] = (2 * e) / l; out[2] = -hz / l;
        return out;
    };
    island.slopeAt = (x, z) => { const n = island.normalAt(x, z, _n); return 1 - n[1]; };

    // Rain on the mountain. Drops are let fall on the volcano's flanks and run down them, each taking up ground
    // where it runs fast and dropping it where it slows; some tens of thousands of them cut the gullies, and the
    // gullies the drops after them run in, which no formula for a slope does. Not on the crater's rim, nor
    // anywhere near a place something stands.
    const rain = () => {
        const reach = 400, sites = Object.values(SITES).filter((s) => s !== SITES.games && s !== SITES.index), rnd = mulberry32(515);
        const free = (x, z) => {
            const d = Math.hypot(x - VOLCANO.x, z - VOLCANO.z); let k = smoothstep(78, 104, d) * smoothstep(reach, 300, d);
            if (k > 0) for (const s of sites) k *= smoothstep(56, 100, Math.hypot(x - s.x, z - s.z));
            // (Rain that cut everywhere alike would leave a pleated skirt. It has bitten deep where the rock is soft, and on the
            // hard sides between it has hardly taken hold.)
            if (k > 0) k *= 0.12 + 0.88 * smoothstep(-0.16, 0.22, fbm2((x - VOLCANO.x) / d * 2.6 + 4, (z - VOLCANO.z) / d * 2.6 + d / 260, 2));
            // (and the lava is younger than most of the rain)
            if (k > 0) k *= 1 - 0.85 * tongueAt(Math.atan2(z - VOLCANO.z, x - VOLCANO.x), d)[0];
            return k > 0 ? k * smoothstep(34, 90, polyDist(x, z, RIVER)[0]) : 0;
        };
        const i0 = Math.floor((VOLCANO.x - reach + half) / cell), j0 = Math.floor((VOLCANO.z - reach + half) / cell), W = Math.ceil(2 * reach / cell);
        const mask = new Float32Array(W * W), H = new Float32Array(W * W);
        for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) { mask[j * W + i] = free((i + i0) * cell - half, (j + j0) * cell - half); H[j * W + i] = height[(j + j0) * N + i + i0]; }
        const drops = Math.round(46000 * Math.pow(N / 1024, 2)), top = W - 3;
        for (let n = 0; n < drops; n++) {
            const a = rnd() * 6.283, r = (80 + 250 * Math.sqrt(rnd())) / cell;
            let x = W / 2 + Math.cos(a) * r, z = W / 2 + Math.sin(a) * r, dx = 0, dz = 0, v = 1, w = 1, load = 0;
            for (let t = 0; t < 46; t++) {
                const i = x | 0, j = z | 0; if (i < 2 || j < 2 || i > top || j > top) break;
                const u = x - i, q = z - j, o = j * W + i, a0 = H[o], b0 = H[o + 1], c0 = H[o + W], d0 = H[o + W + 1];
                const gx = (b0 - a0) * (1 - q) + (d0 - c0) * q, gz = (c0 - a0) * (1 - u) + (d0 - b0) * u, h = (a0 * (1 - u) + b0 * u) * (1 - q) + (c0 * (1 - u) + d0 * u) * q;
                dx = dx * 0.25 - gx * 0.75; dz = dz * 0.25 - gz * 0.75; const l = Math.hypot(dx, dz); if (l < 1e-4) break; dx /= l; dz /= l;
                const nx = x + dx, nz = z + dz, i1 = nx | 0, j1 = nz | 0; if (i1 < 2 || j1 < 2 || i1 > top || j1 > top) break;
                const u1 = nx - i1, q1 = nz - j1, p = j1 * W + i1, fall = (H[p] * (1 - u1) + H[p + 1] * u1) * (1 - q1) + (H[p + W] * (1 - u1) + H[p + W + 1] * u1) * q1 - h;
                const can = Math.max(-fall, 0.02) * v * w * 2.2, m = mask[o];
                if (load > can || fall > 0) { const g = fall > 0 ? Math.min(fall, load) : (load - can) * 0.25; load -= g; const k = g * m; H[o] += k * (1 - u) * (1 - q); H[o + 1] += k * u * (1 - q); H[o + W] += k * (1 - u) * q; H[o + W + 1] += k * u * q; }
                else {
                    const g = Math.min((can - load) * 0.3, -fall), k = g * m; load += g;
                    // (taken from a little round about as well, or a gully is a slot one cell wide)
                    H[o] -= k * 0.2; H[o + 1] -= k * 0.2; H[o + W] -= k * 0.2; H[o + W + 1] -= k * 0.2; H[o - 1] -= k * 0.05; H[o - W] -= k * 0.05; H[o + 2] -= k * 0.05; H[o + 2 * W] -= k * 0.05;
                }
                v = Math.sqrt(Math.max(0.01, v * v * 0.9 - fall * 0.5)); w *= 0.975; x = nx; z = nz;
            }
        }
        for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) if (mask[j * W + i] > 0) height[(j + j0) * N + i + i0] = H[j * W + i];
    };

    // Water has cut the tableland up from its edges and from the gorge. Every spot drains to its lowest neighbour;
    // a stream needs less fall the more ground feeds it, so the bed of each rises steeply at its head and hardly
    // at all near its mouth, and what no stream has reached yet is left standing, flat on top. Worked out from the
    // mouths upward, a few times over, since the cut ground gathers its water differently from the uncut.
    // Then the beds have their say: sheer where a hard bank comes to the face, sloping where it is mudstone.
    const drain = () => {
        const reach = 288, cx = SITES.log.x, cz = SITES.log.z, W = Math.ceil(2 * reach / cell), i0 = Math.floor((cx - reach + half) / cell), j0 = Math.floor((cz - reach + half) / cell);
        const n = W * W, top = new Float32Array(n), H = new Float32Array(n), k = new Float32Array(n), steep = new Float32Array(n);
        for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
            const o = j * W + i, x = (i + i0) * cell - half, z = (j + j0) * cell - half, h = height[(j + j0) * N + i + i0], edge = Math.min(i, j, W - 1 - i, W - 1 - j);
            H[o] = top[o] = h;
            k[o] = edge < 2 || h < 9 ? 0 : fromLedge(x, z) * smoothstep(284, 262, Math.hypot(x - cx, z - cz)) * smoothstep(8, 34, shoreDist(x, z)) * smoothstep(9, 14, h);
            steep[o] = 1.05 + 0.5 * fbm2(x / 30 + 60, z / 30, 2);
        }
        const from = new Int32Array(n), order = new Int32Array(n), area = new Float32Array(n), done = new Uint8Array(n), heap = new Int32Array(n * 2), key = new Float32Array(n);
        const NEAR = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
        for (let pass = 0; pass < 5; pass++) {
            let size = 0, seen = 0;
            const push = (o) => { let i = size++; while (i) { const p = (i - 1) >> 1; if (key[heap[p]] <= key[o]) break; heap[i] = heap[p]; i = p; } heap[i] = o; };
            const pop = () => { const r = heap[0], o = heap[--size]; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= size) break; if (c + 1 < size && key[heap[c + 1]] < key[heap[c]]) c++; if (key[heap[c]] >= key[o]) break; heap[i] = heap[c]; i = c; } heap[i] = o; return r; };
            done.fill(0); area.fill(cell * cell);
            for (let o = 0; o < n; o++) if (k[o] <= 0.02) { done[o] = 1; from[o] = -1; key[o] = H[o]; push(o); }
            while (size) {
                const o = pop(), i = o % W, j = (o / W) | 0; order[seen++] = o;
                for (const [a, b] of NEAR) { const u = i + a, v = j + b; if (u < 0 || v < 0 || u >= W || v >= W) continue; const q = v * W + u; if (done[q]) continue; done[q] = 1; from[q] = o; // (a little by chance: on a level plain water does not run in straight lines)
                    key[q] = Math.max(H[q] + 1.2 * hash2(u, v, 91), key[o] + 0.01); push(q); }
            }
            for (let s = seen - 1; s >= 0; s--) { const o = order[s]; if (from[o] >= 0) area[from[o]] += area[o]; }
            for (let s = 0; s < seen; s++) {
                const o = order[s], p = from[o]; if (p < 0) continue;
                const d = cell * ((o % W) !== (p % W) && Math.abs(o - p) > 1 && Math.abs(o - p) !== W ? 1.414 : 1);
                H[o] = Math.min(top[o], H[p] + d * Math.min(steep[o], 19 * Math.pow(area[o], -0.47)));
            }
        }
        for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) { const o = j * W + i, q = (j + j0) * N + i + i0; if (k[o] > 0) height[q] = lerp(height[q], benched(H[o]), k[o]); }
    };

    // Round the sea stacks sand lies against the reefs and bars, and falls away from their brows no steeper than moving water
    // leaves it. (From the cliff above one looks down on that sea at a low angle and does not see behind a steeper brow: the
    // colour of the water would change along a line there.) The stacks themselves go down as steep as they come up.
    const silt = () => {
        const falls = new Float32Array(N * N), side = cell * Math.SQRT2;
        for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) {
            const o = j * N + i, x = i * cell - half, z = j * cell - half; if (height[o] > -1 || x * x + z * z < 560 * 560) continue;
            const seen = smoothstep(460, 300, Math.hypot(x - SITES.balloons.x, z - SITES.balloons.z)); if (seen <= 0) continue;
            let near = 1e9; for (const [sx, sz, r] of STACKS) near = Math.min(near, Math.hypot(x - sx, z - sz) - r);
            falls[o] = lerp(1.1, 0.18 + 0.1 * perlin2(x / 23, z / 23), smoothstep(8, 40, near) * seen);
        }
        const from = (o, q, d) => { const v = Math.min(height[q], -1) - falls[o] * d; if (v > height[o]) height[o] = v; };
        for (let pass = 0; pass < 2; pass++) {
            for (let o = N; o < N * N - N; o++) if (falls[o]) { from(o, o - 1, cell); from(o, o - N, cell); from(o, o - N - 1, side); from(o, o - N + 1, side); }
            for (let o = N * N - N - 1; o > N; o--) if (falls[o]) { from(o, o + 1, cell); from(o, o + N, cell); from(o, o + N + 1, side); from(o, o + N - 1, side); }
        }
    };
    island.finish = () => {
        drain(); rain(); silt();
        const A = new Uint8Array(N * N * 4), B = new Uint8Array(N * N * 4);
        // blurred height for large-scale occlusion (two box blurs)
        const blur = boxBlur(boxBlur(height, N, 7), N, 7);
        const blur2 = boxBlur(blur, N, 16);
        for (let j = 0; j < N; j++) {
            const z = -half + j * cell;
            for (let i = 0; i < N; i++) {
                const x = -half + i * cell, o = j * N + i;
                const h = height[o];
                const hl = height[j * N + Math.max(0, i - 1)], hr = height[j * N + Math.min(N - 1, i + 1)];
                const hu = height[Math.max(0, j - 1) * N + i], hd = height[Math.min(N - 1, j + 1) * N + i];
                let nx = -(hr - hl), nz = -(hd - hu), ny = 2 * cell;
                const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
                const slope = 1 - ny;

                const ao = clamp(1 - Math.max(0, blur[o] - h) * 0.085 - Math.max(0, blur2[o] - h) * 0.03, 0.25, 1);

                // moisture: lowlands, river and lake margins, sheltered ground
                const dr = polyDist(x, z, RIVER)[0];
                const dl = lakeDist(x, z) - LAKE.r;
                const wet = clamp(Math.max(smoothstep(110, 8, dr), smoothstep(90, 0, dl)) * smoothstep(-3, 0.4, h), 0, 1);

                const dv = Math.hypot(x - VOLCANO.x, z - VOLCANO.z);
                let volcanic = clamp(smoothstep(250, 120, dv) * (0.75 + 0.5 * fbm2(x / 60, z / 60, 3)) + smoothstep(110, 190, h) * 0.35, 0, 1);
                // (and as far down as lava has run or the ravines have spread their rubble)
                if (dv < 380 && dv > 90) { const av = Math.atan2(z - VOLCANO.z, x - VOLCANO.x), own = smoothstep(60, 120, polyDist(x, z, RIDGE)[0]) * smoothstep(34, 80, dr); volcanic = Math.max(volcanic, own * tongueAt(av, dv)[0], own * smoothstep(0.15, 0.75, ravineAt(av, dv)[1] + 0.35 * fbm2(x / 13, z / 13, 2)) * 0.9); }
                const dlog = Math.hypot(x - SITES.log.x, z - SITES.log.z);
                const strata = smoothstep(275, 130, dlog);
                const dt = polyDist(x, z, TRAIL)[0];
                const trail = Math.max(smoothstep(4.6, 1.2, dt + 1.6 * perlin2(x / 9, z / 9)), trodden(x, z));

                // vegetation: wants soil, water and shelter; hates salt, ash and steep rock
                const patches = 0.5 + 0.5 * fbm2(x / 120 + 30, z / 120 - 8, 4);
                let veg = smoothstep(lerp(1.6, 0.25, wet), lerp(6, 1.4, wet), h) * smoothstep(0.42, 0.16, slope) * (0.3 + 0.75 * smoothstep(0.28, 0.62, patches) + 0.5 * wet);
                veg *= 1 - smoothstep(0.35, 0.8, volcanic) * 0.95;
                veg *= 1 - strata * 0.82;
                veg *= 1 - smoothstep(150, 250, h);
                // clearings where something stands
                veg *= clearing(x, z, SITES.typing, 34, 64, 30);
                veg *= clearing(x, z, SITES.apps, 30, 58, 30);
                veg *= clearing(x, z, SITES.contact, 26, 60);
                veg *= 1 - smoothstep(26, 6, dt) * 0.85;
                // the open plain the herds use
                veg *= 1 - 0.8 * smoothstep(170, 60, Math.hypot(x - 40, (z - 150) * 1.5));
                veg = clamp(veg, 0, 1);

                A[o * 4] = clamp(Math.round((nx * 0.5 + 0.5) * 255), 0, 255);
                A[o * 4 + 1] = clamp(Math.round((nz * 0.5 + 0.5) * 255), 0, 255);
                A[o * 4 + 2] = Math.round(veg * 255);
                A[o * 4 + 3] = Math.round(ao * 255);
                B[o * 4] = Math.round(volcanic * 255);
                B[o * 4 + 1] = Math.round(strata * 255);
                B[o * 4 + 2] = Math.round(trail * 255);
                B[o * 4 + 3] = Math.round(wet * 255);
            }
        }
        island.infoA = A; island.infoB = B;
        island.ready = true;
    };

    const sampleInfo = (arr, ch, x, z) => {
        const i = clamp(Math.round((x + half) / cell), 0, N - 1), j = clamp(Math.round((z + half) / cell), 0, N - 1);
        return arr[(j * N + i) * 4 + ch] / 255;
    };
    island.vegAt = (x, z) => sampleInfo(island.infoA, 2, x, z);
    island.aoAt = (x, z) => sampleInfo(island.infoA, 3, x, z);
    island.volcanicAt = (x, z) => sampleInfo(island.infoB, 0, x, z);
    island.strataAt = (x, z) => sampleInfo(island.infoB, 1, x, z);
    // (what is trodden round the keys is for the ground and the grass to show. Where things are planted is dealt by chance, one after
    // another, and one left out there would move all the others on the island.)
    island.trailAt = (x, z) => (Math.hypot(x - SITES.typing.x, z - SITES.typing.z) < 45 ? 0 : sampleInfo(island.infoB, 2, x, z));
    island.wetAt = (x, z) => sampleInfo(island.infoB, 3, x, z);

    // walk from (x, z) along (dx, dz) until the ground crosses `level`
    island.findLevel = (x, z, dx, dz, level, max = 900, step = 2) => {
        const l = Math.hypot(dx, dz); dx /= l; dz /= l;
        let prev = gridAt(x, z) - level;
        for (let t = step; t < max; t += step) {
            const cur = gridAt(x + dx * t, z + dz * t) - level;
            if ((prev > 0) !== (cur > 0)) { const k = prev / (prev - cur); return [x + dx * (t - step + step * k), z + dz * (t - step + step * k)]; }
            prev = cur;
        }
        return [x, z];
    };
    return island;
}

// how high a slope that rose evenly to `z` stands once its beds have weathered each at its own rate
const RISE = (() => {
    const out = []; let z = 0;
    for (let i = 0; i < SEDIMENT.length - 1 && SEDIMENT[i + 1][0] < 1e4; i++) { out.push([z, SEDIMENT[i][0]]); z += (SEDIMENT[i + 1][0] - SEDIMENT[i][0]) / (SEDIMENT[i][1] > 0.6 ? 2.7 : SEDIMENT[i + 1][0] - SEDIMENT[i][0] > 3 ? 0.5 : 0.42); }
    const y0 = out[0][1], k = (out[out.length - 1][1] - y0) / out[out.length - 1][0]; for (const r of out) r[0] = y0 + r[0] * k;
    return out;
})();
const benched = (z) => { let i = 0; while (i < RISE.length - 2 && RISE[i + 1][0] <= z) i++; const a = RISE[i], b = RISE[i + 1]; return a[1] + (b[1] - a[1]) * (z - a[0]) / (b[0] - a[0]); };

const _n = [0, 0, 0];
// (`bays`: how far the open ground runs in among the trees here and there. A wood does not end in a circle, and from
// the height of the map a round glade is a hole punched in it)
const clearing = (x, z, site, r0, r1, bays = 0) => smoothstep(r0, r1, Math.hypot(x - site.x, z - site.z) + 20 * fbm2(x / 44 + site.x, z / 44, 3) - (bays ? bays * Math.max(0, fbm2(x / 27 + site.z, z / 27, 3) + 0.04) * 3 : 0));

function boxBlur(src, N, r) {
    const tmp = new Float32Array(N * N), out = new Float32Array(N * N);
    const w = 2 * r + 1;
    for (let j = 0; j < N; j++) {
        let acc = 0; const row = j * N;
        for (let i = -r; i <= r; i++) acc += src[row + clamp(i, 0, N - 1)];
        for (let i = 0; i < N; i++) {
            tmp[row + i] = acc / w;
            acc += src[row + Math.min(N - 1, i + r + 1)] - src[row + Math.max(0, i - r)];
        }
    }
    for (let i = 0; i < N; i++) {
        let acc = 0;
        for (let j = -r; j <= r; j++) acc += tmp[clamp(j, 0, N - 1) * N + i];
        for (let j = 0; j < N; j++) {
            out[j * N + i] = acc / w;
            acc += tmp[Math.min(N - 1, j + r + 1) * N + i] - tmp[Math.max(0, j - r) * N + i];
        }
    }
    return out;
}

export { hash2 };
