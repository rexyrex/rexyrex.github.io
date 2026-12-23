// Where the scanned plants grow. The rules that keep the views open and the animals visible are flora.js's; what is
// added here is what a real wood has and a scattering of trees does not: an edge that comes down to the ground,
// something growing at every foot, and light where the light has reason to be.
import { mulberry32, clamp as cl, lerp, smoothstep as sstep, fbm2 } from './noise.js';
import { WORLD } from './island.js';
import { leanOf } from './grove.js';

export function plantGrove({ grove, island, places, density, sunDir, sunlight, footprints, rules }) {
    const { blocked, inVista, nearCam, nearRex, behindRex } = rules, half = WORLD / 2, add = grove.add, H = (n) => grove.plants[n].h, Rad = (n) => grove.plants[n].r;
    const stops = places.filter((p) => !p.aerial);
    const flat = Math.hypot(sunDir.x, sunDir.z), RUN = flat / sunDir.y, sx = -sunDir.x / flat, sz = -sunDir.z / flat;

    // What each stop is about stands in the sun. The shadow of a tall fir reaches fifty metres, so what may grow up-sun
    // of a subject is limited by how far off it is: near it shrubs, then small trees, then tall ones behind.
    const lit = [];
    for (const p of stops) { lit.push([p.site.x, p.site.z, 13]); if (p.rex) lit.push([p.rex.x, p.rex.z, 7]); if (p.lensAt) lit.push([p.lensAt[0], p.lensAt[2], 8]); lit.push([p.cam[0] + p.fwd[0] * 13, p.cam[2] + p.fwd[1] * 13, 7]); }
    const tallest = (x, z, r) => {
        let best = 1e9;
        for (const [cx, cz, R] of lit) { const dx = cx - x, dz = cz - z, along = dx * sx + dz * sz, off = Math.abs(dx * sz - dz * sx); if (along < -R || along > 75 || off > R + r) continue; const h = Math.max(0, along - R) / RUN + (off > R ? (off - R) * 0.5 : 0); if (h < best) best = h; }
        return best;
    };
    // nor may anything taller than the grass stand between a stop's camera and its animal
    const lines = stops.filter((p) => p.rex).map((p) => { const dx = p.rex.x - p.cam[0], dz = p.rex.z - p.cam[2], l = Math.hypot(dx, dz) || 1; return [p.cam[0], p.cam[2], dx / l, dz / l, l]; });
    const inWay = (x, z) => { for (const [cx, cz, dx, dz, l] of lines) { const px = x - cx, pz = z - cz, t = px * dx + pz * dz; if (t > -1 && t < l + 4 && Math.abs(px * dz - pz * dx) < 3.5 + t * 0.07) return true; } return false; };
    // At the standing stones the rex holds its head up against the wood, and at the laptop, on an upright screen, against
    // the sky: no trunk stands just behind it, or it wears the boughs as antlers. (Which way its head is from the camera.)
    const heads = [['henge', 0.689, 0.725], ['typing', 0.013, 1]].map(([pose, dx, dz]) => [stops.find((p) => p.pose === pose), dx, dz]).filter((q) => q[0]);
    const antlers = (x, z) => heads.some(([p, dx, dz]) => { const px = x - p.cam[0], pz = z - p.cam[2], t = px * dx + pz * dz; return t > 20 && t < 130 && Math.abs(px * dz - pz * dx) < 1.5 + t * 0.035; });
    const PALM = ['palm0', 'palm1', 'palm2'], FERN = ['fern0', 'fern1', 'fern2'], SHAPE = { fir0: 'conifer', fir1: 'conifer', fir2: 'conifer', spruce0: 'conifer', spruce1: 'conifer', giant: 'conifer', shore0: 'broadleaf', shore1: 'broadleaf', ash: 'broadleaf', laurel: 'broadleaf', gnarl: 'broadleaf', palm0: 'palm', palm1: 'palm', palm2: 'palm', fern0: 'treeFern', fern1: 'treeFern', fern2: 'treeFern' };
    const stand = (x, z) => 0.5 + 0.5 * fbm2(x / 75 + 11, z / 75 - 4, 3);       // stands and glades
    // What kind of wood it is here. Trees keep to their own: firs and spruces hold the slopes, broad crowns the hollows and
    // the water's edge, pines whatever the wind gets at, palms the sand; and each stand is of one age. Mixed evenly over the
    // island, all kinds and sizes everywhere, they look sown by a machine.
    const wood = (x, z, h, veg) => {
        const wet = island.wetAt(x, z), out = Math.hypot(x * 0.93, z * 1.04), about = (island.heightAt(x + 45, z) + island.heightAt(x - 45, z) + island.heightAt(x, z + 45) + island.heightAt(x, z - 45)) / 4, crest = h - about;
        const kind = fbm2(x / 95 + 3, z / 95 + 17, 3) * 1.15 + cl(crest / 14, -0.5, 0.5) + cl((h - 26) / 70, -0.35, 0.5) - 0.9 * sstep(0.15, 0.6, wet);
        const wind = cl(sstep(3.5, 11, crest) * sstep(22, 60, h) + sstep(585, 665, out) * sstep(26, 6, h) * 0.8 + sstep(70, 110, h) * 0.6, 0, 1);
        return { wet, wind, kind, hollow: cl(-crest / 9, -1, 1), shape: beachy(x, z, h) ? 'palm' : '', age: cl(0.5 + 0.95 * fbm2(x / 120 + 41, z / 120 + 23, 3) - 0.35 * wind + 0.1 * (veg - 0.5), 0, 1) };
    };
    // which tree, and how green: 0 the cold green of a spruce in the shade, 1 the olive of a dry crown
    const species = (site, r2, r3) => {
        const own = r3 * 13.7 % 1;
        if (site.shape === 'palm') return r2 < 0.56 ? [PALM[Math.floor(r3 * 2.999)], 0.75 + 0.25 * own] : r2 < 0.8 ? [r3 < 0.6 ? 'shore0' : 'shore1', 0.5] : ['gnarl', 0.7];
        if (r2 < site.wind * 0.6) return [r3 < 0.5 ? 'shore0' : r3 < 0.85 ? 'shore1' : 'fir2', 0.35 + 0.4 * own];
        let r = site.wind > 0 ? (r2 - site.wind * 0.6) / (1 - site.wind * 0.6) : r2;
        if (site.wet > 0.3 && r < 0.42) return r < 0.27 ? [FERN[Math.floor(r3 * 1.999)], 0.55 + 0.4 * own] : [PALM[Math.floor(r3 * 2.999)], 0.8];
        if (site.wet > 0.3) { r = (r - 0.42) / 0.58; if (r > 0.88) return [r3 < 0.6 ? 'shore0' : 'shore1', 0.45]; }
        if (r3 * 31.3 % 1 < sstep(-0.32, 0.3, site.kind) * 0.86 + 0.08) {
            if (r > 0.95) return ['snag', 0.5]; if (r > 0.95 - 0.075 * sstep(0.45, 0.8, site.age)) return ['giant', 0.3 + 0.3 * own];
            return r < 0.2 ? ['fir0', 0.3 + 0.5 * own] : r < 0.36 ? ['fir1', 0.35 + 0.5 * own] : r < 0.5 ? ['fir2', 0.4 + 0.5 * own] : r < 0.74 ? ['spruce0', 0.35 * own] : ['spruce1', 0.05 + 0.4 * own];
        }
        return r < 0.4 ? ['ash', 0.45 + 0.55 * own] : r < 0.74 ? ['laurel', 0.3 + 0.5 * own] : r < 0.93 ? ['gnarl', 0.4 + 0.5 * own] : [FERN[Math.floor(r3 * 1.999)], 0.7];
    };
    // The leaves of the broad crowns were photographed in June and the needles in winter: side by side the ones are lime and
    // the others khaki. They meet in the middle here, and on top of that every stand has a green of its own, so that from
    // the air a wood is a cloth of many pieces.
    // The map of the shade keeps how high a shadow stands, and for the first ten paces from a trunk that is next to nothing:
    // the shade of a crown lay on a meadow as a dark round spot with no tree to it. So the way from the foot to where the
    // crown's own shade takes over is stamped as well, with the far ends of a few low ones that start up-sun of the tree.
    const shadeOf = (x, z, name, tall, r) => {
        sunlight.addTree(x, z, SHAPE[name], tall, r); if (nearCam(x, z, 22) || SHAPE[name] === 'palm') return;
        const run = Math.min(RUN, 1.9), low = Math.min(7.5, tall * 0.7), wide = Math.max(1.6, r * (SHAPE[name] === 'conifer' ? 0.75 : 0.5));
        for (let d = 0; d < Math.min(tall * 0.5, 6) * run; d += 3.6) { const back = low * run * 0.8 - d; sunlight.addTree(x - sx * back, z - sz * back, 'palm', low, wide); }
    };
    const green = (name, hue, x, z) => { const own = 0.3 * fbm2(x / 130 + 9, z / 130 - 31, 2); return /ash|laurel|gnarl/.test(name) ? cl(0.4 + 0.6 * hue + own, 0.3, 1) : /fir|giant|spruce|young/.test(name) ? cl(hue * 0.95 - 0.2 + 1.3 * own, 0, 1) : hue; };
    // needles are darker than leaves, and a dead tree is silver
    const tone = (name) => (name === 'snag' ? 1.2 : /spruce|giant/.test(name) ? 0.78 : /fir/.test(name) ? 0.9 : /shore/.test(name) ? 0.9 : /palm/.test(name) ? 0.8 : /ash|laurel|gnarl/.test(name) ? 0.87 : 1);
    const beachy = (x, z, h) => h < 9 && Math.hypot(x * 0.93, z * 1.04) > 640;
    // (out on the stacks the salt wind keeps everything short, and dries it)
    const offshore = (x, z) => Math.hypot(x * 0.93, z * 1.04) > 728 && island.heightAt(x, z) > 7;
    // (a step in the rock is no foothold: what is set on its lip hangs out over the wall)
    const breaks = (x, z, r = 0.55) => { const h = 2 * island.heightAt(x, z); return Math.max(Math.abs(island.heightAt(x + r, z) + island.heightAt(x - r, z) - h), Math.abs(island.heightAt(x, z + r) + island.heightAt(x, z - r) - h)) > 0.34; };
    // on a rock face, or at the lip or foot of one: there is a crack to root in and no soil, and what grows is short and bent
    const crag = (x, z) => { if (island.slopeAt(x, z) > 0.36) return true; const thin = island.vegAt(x, z) < 0.6 && island.heightAt(x, z) > 12; return [[7, 0], [-7, 0], [0, 7], [0, -7], [5, 5], [5, -5], [-5, 5], [-5, -5]].some(([a, b]) => island.strataAt(x + a, z + b) > 0.4 || (thin && island.slopeAt(x + a, z + b) > 0.38)); };
    // The shores of the lagoon and its river. Trees there grow as they can: in clumps with open bank between them, tall behind
    // low, and those at the front out over the water, where the light is.
    const shoreOf = (x, z, h) => (h < 7 && Math.hypot(x * 0.93, z * 1.04) < 600 ? sstep(0.12, 0.35, island.wetAt(x, z)) : 0);
    const leaning = (x, z, r) => { const gx = island.heightAt(x + 4, z) - island.heightAt(x - 4, z), gz = island.heightAt(x, z + 4) - island.heightAt(x, z - 4), l = Math.hypot(gx, gz) || 1; let best = r, most = -1; for (let k = 0; k < 24; k++) { const w = (r + k * 0.381966) % 1, [a, t] = leanOf(w), q = -(Math.cos(a) * gx + Math.sin(a) * gz) / l * t; if (q > most) { most = q; best = w; } } return best; };
    // one stand is darker than the next, with its age, its soil and its kind
    const deepness = (x, z) => cl(1 + 0.95 * fbm2(x / 88 - 17, z / 88 + 29, 3), 0.72, 1.4);
    // where a storm has been through: a hole in the wood a few trees wide, with one or two dead ones left standing in it
    const gapAt = (x, z) => sstep(0.24, 0.34, fbm2(x / 27 + 7, z / 27 - 13, 2));
    // What stops at the ground stands on it; what goes down behind nothing, to a green like its own, ends in mid-air. So
    // something grows at the foot of a tree, as it does wherever a mower cannot go: a shrub, or, further off, its picture.
    const footing = (x, z, h, s, r) => {
        const d = stops.reduce((m, p) => Math.min(m, Math.hypot(x - p.cam[0], z - p.cam[2])), 1e9); if (d < 42 || d > 330) return;
        const near = d < 105; if (r > (near ? 0.3 : 0.8) || (near && inWay(x, z))) return;
        const a = r * 97 % 6.283, q = r * 31 % 1, x2 = x + Math.cos(a) * 0.9 * s, z2 = z + Math.sin(a) * 0.9 * s, name = near ? (q < 0.5 ? 'bracken0' : 'bush1') : q < 0.5 ? 'bank2' : q < 0.85 ? 'bank4' : 'bank5';
        add(name, x2, island.heightAt(x2, z2) - 0.1, z2, (name === 'bank5' ? 0.5 : /bracken|bank4/.test(name) ? 1.5 : 1.0) * (0.75 + 0.7 * (r * 53 % 1)), a * 3 % 6.283, 0.3 + 0.5 * q, 0.75 + 0.3 * q, q);
    };
    // (a trunk that lies pointing at whoever looks is a pale disc in the grass)
    const endOn = (x, z, rot) => stops.some((p) => { const dx = x - p.cam[0], dz = z - p.cam[2], d = Math.hypot(dx, dz); return d < 80 && Math.abs((dx * Math.sin(rot) + dz * Math.cos(rot)) / (d || 1)) < 0.5; });
    const trees = [];
    // (Two trunks out of one spot, a pole of a fir up through the arms of a broad crown, are two models that never met. Where
    // it can be seen, whatever comes second keeps out from under a broad one. Nor does it stand a few strides behind: from
    // the stop's camera that is the same thing.)
    const close = [], round = stops.map((p) => [p, []]);
    const crowded = (x, z, broad) => close.some((t) => Math.hypot(t[0] - x, t[2] - z) < (t[5] || broad ? Math.min(5, 1.8 + 0.42 * t[3]) : 1.6)) || round.some(([p, seen]) => {
        const ax = x - p.cam[0], az = z - p.cam[2], d = Math.hypot(ax, az); return d < 110 && seen.some(([t, bx, bz, e]) => (broad || t[5]) && Math.abs(d - e) < 16 && ax * bx + az * bz > 0 && Math.abs(ax * bz - az * bx) / Math.max(d, e) < 1.7);
    });
    const stood = (t) => { trees.push(t); if (nearCam(t[0], t[2], 180)) close.push(t); for (const [p, seen] of round) { const bx = t[0] - p.cam[0], bz = t[2] - p.cam[2], e = Math.hypot(bx, bz); if (e < 120) seen.push([t, bx, bz, e]); } };
    // From the wood to the beach the trees grow fewer and lower: salt, wind and sand.
    // (And where a wood stops at the sand all at once, because the ground does, its last trees do too: from the height of the
    // map a whole one ends as if cut with a knife.)
    const salted = (x, z, h) => {
        const r = Math.hypot(x * 0.93, z * 1.04), low = sstep(20, 7, h); if (r < 500 || low <= 0) return 0; const rough = fbm2(x / 60 + 5, z / 60 - 21, 2);
        const reach = 30 + 34 * rough, least = Math.min(island.vegAt(x + reach, z), island.vegAt(x - reach, z), island.vegAt(x, z + reach), island.vegAt(x, z - reach));
        return Math.max(sstep(575, 655, r + 45 * rough), sstep(0.4, 0.1, least)) * low;
    };
    // Nor is a wood equally thick all over: here the crowns touch, a hundred metres on they stand apart with scrub between
    // them. (Not near a stop, where what stands is placed for the picture.)
    const loose = (x, z) => (nearCam(x, z, 230) ? 0 : sstep(0.06, 0.32, fbm2(x / 135 + 41, z / 135 - 3, 3)));
    // Where nobody stands, a wood is seen from the height of the map, and what tells how high that is is the size of its crowns
    // against each other: a few broad ones, many small, the tall in the hollows where the water runs, the low on the backs
    // between. All of a size they are moss on a model. (`r`: a throw of its own for each tree)
    const wild = (x, z) => sstep(150, 300, stops.reduce((m, p) => Math.min(m, Math.hypot(x - p.cam[0], z - p.cam[2])), 1e9));
    const spread = (x, z, site, r) => lerp(1, lerp(0.4, 1.12, Math.pow(r, 1.9)) * (1 + 0.3 * site.hollow), wild(x, z));
    const damp = (x, z, site, r) => lerp(1, lerp(0.8, 1.14, r), nearCam(x, z, 60) ? 0 : 1) * (1 - 0.2 * site.hollow * wild(x, z));
    // Behind the stone keyboard the wood stands as a wall across the picture. What makes a wall of trees a wood is that one looks
    // in between them into the dark: so those behind the first rows are dim, and the first stand out against them.
    const hall = stops.find((p) => p.id === 'typing');
    const behind = (x, z) => { if (!hall) return 1; const dx = x - hall.cam[0], dz = z - hall.cam[2], d = Math.hypot(dx, dz); return 1 - 0.45 * sstep(66, 92, d) * sstep(230, 150, d) * sstep(0.45, 0.7, (dx * hall.fwd[0] + dz * hall.fwd[1]) / (d || 1)); };
    // Toward the top of a mountain a wood gets lower, and ends as stubble: a full-grown fir on the skyline of the volcano
    // makes a hill of it.
    const lofty = (x, z, h) => lerp(1, lerp(1, 0.34, sstep(40, 120, h)), sstep(36, 72, stops.reduce((m, p) => Math.min(m, Math.hypot(x - p.cam[0], z - p.cam[2])), 1e9)));
    // the shade at the foot of whatever stands where a visitor looks: it is drawn into the ground with the stones' own
    const shade = (x, z, r) => { if (footprints) footprints.add(x, z, r, true, false); };

    // The first picture anyone sees is framed by a few firs. They stand where they stand however densely the rest is
    // planted, and the rest keeps its distance from them.
    const FRAME = [['fir0', -511.5, 273.3, 1.24, 6.05], ['fir0', -530.4, 281.8, 1.09, 4.21], ['fir1', -519.8, 271.4, 1.2, 2.15], ['fir1', -521.8, 278.7, 0.76, 1.33], ['fir2', -461.4, 322.6, 0.62, 2.97], ['fir0', -466.1, 313.5, 0.57, 0.7], ['young0', -459.5, 328.7, 1.14, 3.55]];
    const framed = (x, z) => FRAME.some((f) => Math.hypot(f[1] - x, f[2] - z) < 4.5);
    for (const [name, x, z, s, yaw] of FRAME) { if (!grove.plants[name]) continue; const h = island.heightAt(x, z); add(name, x, h - 0.12, z, s, yaw, 0.45, 1, 0.37); if (SHAPE[name]) { if (sunlight) sunlight.addTree(x, z, SHAPE[name], H(name) * s, Rad(name) * s * 1.05); trees.push([x, h, z, Rad(name) * s, H(name) * s]); } shade(x, z, 0.75 * s); }

    // So is the view out to the balloons: a clump of firs on the near stack, on whatever firm ground is highest there.
    const STACK = [-777, -328, 24], CLUMP = [['fir1', 0.86, 2.2, 0.3], ['spruce1', 0.56, 4.1, 0.2], ['fir0', 0.42, 0.9, 0.35], ['spruce1', 0.34, 3.3, 0.3], ['shore1', 0.5, 1.2, 0.5]];
    const onStack = (x, z) => Math.hypot(x - STACK[0], z - STACK[1]) < STACK[2];
    {
        const spots = []; for (let a = -STACK[2]; a <= STACK[2]; a++) for (let b = -STACK[2]; b <= STACK[2]; b++) { const x = STACK[0] + a, z = STACK[1] + b, h = island.heightAt(x, z); if (onStack(x, z) && h > 15 && island.slopeAt(x, z) < 0.42 && !breaks(x, z, 0.75) && !blocked(x, z, 0.5)) spots.push([x, h, z]); }
        spots.sort((p, q) => q[1] - p[1]); const taken = [];
        for (const [name, s, yaw, hue] of CLUMP) {
            const at = spots.find((p) => taken.every((t) => Math.hypot(p[0] - t[0], p[2] - t[2]) > 3)); if (!at || !grove.plants[name]) continue;
            taken.push(at); add(name, at[0], at[1] - 0.2, at[2], s, yaw, hue, 0.95, 0.37); if (sunlight && SHAPE[name]) sunlight.addTree(at[0], at[2], SHAPE[name], H(name) * s, Rad(name) * s);
        }
    }

    // ---- trees, over the whole island
    {
        const step = 7.4 / Math.sqrt(Math.max(0.3, density)), rnd = mulberry32(9001), n = Math.floor(1700 / step);
        for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
            const x = (i + rnd() * 1.4 - 0.2) * step, z = (j + rnd() * 1.4 - 0.2) * step, r1 = rnd(), r2 = rnd(), r3 = rnd(), r4 = rnd();
            if (Math.abs(x) > half - 20 || Math.abs(z) > half - 20) continue;
            const veg = island.vegAt(x, z), patch = stand(x, z);
            if (veg < 0.12 || r1 > veg * (0.3 + 1.7 * sstep(0.25, 0.75, patch))) continue;
            const h = island.heightAt(x, z);
            if (h < 1.5 || framed(x, z) || onStack(x, z) || blocked(x, z, 2.5) || inVista(x, z) || nearCam(x, z, 24) || nearRex(x, z, 11) || behindRex(x, z) || antlers(x, z) || island.strataAt(x, z) > 0.45) continue;
            // (one tree by itself on a bare ridge hangs in the sky: on high ground they stand together or not at all)
            if (h > 60 && (veg < 0.3 || island.volcanicAt(x, z) > 0.3)) continue;
            const site = wood(x, z, h, veg), bank = shoreOf(x, z, h), salt = salted(x, z, h) * (site.shape === 'palm' ? 0.6 : 1); if (r4 * 7.3 % 1 < Math.max(0.62 * salt, 0.55 * loose(x, z))) continue; const away = !nearCam(x, z, 120), torn = away ? gapAt(x, z) : 0; let name, hue;
            if (bank > 0.3 && fbm2(x / 17 + 31, z / 17 + 5, 2) > 0.12) continue; if (torn > r3 * 0.999 && r2 > 0.05) continue;
            if ((nearCam(x, z, 52) && site.shape !== 'palm')) { name = r3 < 0.6 ? FERN[Math.floor(r2 * 1.999)] : PALM[Math.floor(r2 * 2.999)]; hue = 0.8; }
            else [name, hue] = species(site, r2, r3);
            if (torn > 0.5) [name, hue] = ['snag', 0.5]; if (bank > 0.3 && r4 * 19.7 % 1 < 0.07) [name, hue] = ['snag', 0.5];
            // (Close by, a dead one that has lost all its boughs is a pole somebody has put up.)
            if (name === 'snag' && nearCam(x, z, 95)) { name = 'gnarl'; hue = 0.7; }
            // (nor does the flat crown of a pine from the shore, on its bare pole, belong in front of a wood)
            const slim = /shore/.test(name) && site.shape !== 'palm' && nearCam(x, z, 95); if (slim) name = 'spruce1';
            // (nobody has ever seen a palm grow out of a rock face)
            if (/palm|fern/.test(name) && (h > 70 || island.slopeAt(x, z) > 0.22 || breaks(x, z, 3))) { if (island.slopeAt(x, z) > 0.4) continue; name = 'gnarl'; hue = 0.6; }
            // (High up only what has boughs down to the ground: against the sky, from half the island away, a trunk is thinner
            // than a pixel, and a round crown on it floats.)
            if (h > 90 && !/fir|spruce|young/.test(name)) { name = r3 < 0.55 ? 'spruce1' : 'young0'; hue = 0.2 + 0.3 * r3; }
            // How tall it stands is the stand's affair first (one of an age is of a height, and next to it is one of another
            // age) and its own second; one in six has only just come up.
            const s0 = (r4 < 0.16 ? lerp(0.42, 0.66, r4 / 0.16) : lerp(0.62, 1.2, site.age * 0.62 + 0.38 * Math.pow((r4 - 0.16) / 0.84, 1.3))) * (0.88 + 0.18 * sstep(0.3, 0.9, veg)) * (name === 'giant' ? 0.95 : 1) * (bank > 0.3 ? 0.55 + 0.95 * sstep(-0.35, 0.4, fbm2(x / 31 - 9, z / 31 + 2, 2)) : 1);
            // (up-sun of a stop: whatever is low enough to leave it in the light, and now and then one that is not, for the dapple)
            const limit = tallest(x, z, 4), dapple = r1 * 97 % 1 < 0.07; const rocky = crag(x, z); let s = s0;
            if (rocky) { if (r3 > 0.55) continue; name = r3 < 0.3 ? 'gnarl' : r3 < 0.42 ? 'young1' : 'bush0'; hue = 0.35 + 0.4 * r2; s = name === 'gnarl' ? lerp(0.3, 0.55, r2) : lerp(0.8, 1.5, r2); }
            if (!dapple && H(name) * s > limit) { const low = [...FERN, 'young0', 'young1', 'bush0', 'gnarl', 'shore0', 'laurel', 'spruce1', 'ash', 'spruce1'].filter((q) => H(q) * 0.5 < limit); if (!low.length) continue; name = low[Math.floor((r3 * 7.7 % 1) * 0.999 * low.length)]; s = Math.min(s0, limit / H(name)); if (s < 0.45) continue; }
            s *= (1 - 0.3 * salt) * (rocky ? lofty(x, z, h) : Math.min(1, lofty(x, z, h) * 1.25) * lerp(spread(x, z, site, r4 * 43.7 % 1), 1, sstep(60, 100, h) * 0.6)); if (name === 'snag') s *= lerp(0.42, 1, r3 * 5.7 % 1); if (slim) s *= 0.7; const broad = /ash|laurel|gnarl/.test(name); if (nearCam(x, z, 170) && crowded(x, z, broad)) continue;
            const tall = H(name) * s;
            // (on open sand far from a stop none: see the shrubs further down)
            if (sunlight && SHAPE[name] && !(h < 9 && beachy(x, z, h) && !nearCam(x, z, 200))) shadeOf(x, z, name, tall, Rad(name) * s * 1.05);
            add(name, x, h - 0.12, z, s, r1 * 6.283 * 17 % 6.283, green(name, hue, x, z), lerp(0.84, 1.12, r3 * 7 % 1) * tone(name) * deepness(x, z) * behind(x, z) * damp(x, z, site, r2 * 29 % 1), rocky || (bank > 0.3 && r1 * 41 % 1 < 0.5) ? leaning(x, z, r4) : r4);
            if (!rocky) footing(x, z, h, s, r1 * 173 % 1);
            stood([x, h, z, Rad(name) * s, tall, broad]); shade(x, z, 0.7 * s);
        }
    }

    // ---- the canopy closed. Where nobody ever stands, a wood is only seen from the air, and there one storey of
    // trees all of an age reads as so many balls on a cloth: between them go lower ones, and over them a few old giants.
    {
        const step = 6.1 / Math.sqrt(Math.max(0.3, density)), rnd = mulberry32(7117), n = Math.floor(1700 / step), far = (x, z) => stops.every((p) => Math.hypot(x - p.cam[0], z - p.cam[2]) > 125 && Math.hypot(x - p.site.x, z - p.site.z) > 90);
        for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
            const x = (i + rnd() * 1.3) * step, z = (j + rnd() * 1.3) * step, r1 = rnd(), r2 = rnd(), r3 = rnd(), r4 = rnd(); if (Math.abs(x) > half - 20 || Math.abs(z) > half - 20) continue;
            const veg = island.vegAt(x, z), patch = stand(x, z); if (veg < 0.3 || r1 > veg * sstep(0.3, 0.6, patch) * 0.85 || !far(x, z)) continue;
            const h = island.heightAt(x, z); if (h < 2 || h > 75 || blocked(x, z, 3) || inVista(x, z) || island.strataAt(x, z) > 0.4 || island.slopeAt(x, z) > 0.55 || beachy(x, z, h)) continue;
            const site = wood(x, z, h, veg), old = r4 > 0.985 - 0.035 * site.age, torn = gapAt(x, z); if (torn > r1 * 7 % 1 || crag(x, z) || (shoreOf(x, z, h) > 0.3 && fbm2(x / 17 + 31, z / 17 + 5, 2) > 0.12)) continue; let [name, hue] = species(site, r2, r3); const salt = salted(x, z, h); if (r4 * 7.3 % 1 < Math.max(0.85 * salt, 0.8 * loose(x, z))) continue;
            // (an old broad crown is thirty metres across: near a stop it would be a picture larger than it was taken)
            if (old) name = r3 < 0.45 ? 'giant' : r3 < 0.6 || nearCam(x, z, 260) ? 'spruce0' : r3 < 0.8 ? 'ash' : 'laurel'; else if (name === 'giant') name = 'spruce1';
            const s = old ? lerp(0.85, 1.12, r2) * (name === 'laurel' ? 1.45 : name === 'ash' ? 1.2 : 1) * lofty(x, z, h) : lerp(0.26, 0.5 + 0.28 * site.age, (r2 * 5 % 1) ** 1.5) * (1 - 0.3 * salt) * lofty(x, z, h);
            if (sunlight && SHAPE[name]) shadeOf(x, z, name, H(name) * s, Rad(name) * s * 1.05);
            add(name, x, h - 0.12, z, s, r1 * 6.283 * 17 % 6.283, green(name, hue, x, z), lerp(0.76, 1.08, r4 * 9 % 1) * tone(name) * deepness(x, z) * behind(x, z) * damp(x, z, site, r2 * 29 % 1), r3 * 7 % 1); footing(x, z, h, s, r2 * 173 % 1);
        }
    }

    // ---- the skirt: young trees and bushes wherever a wood ends or lets light in, and here and there within it
    {
        const step = 4.6 / Math.sqrt(Math.max(0.45, density)), rnd = mulberry32(515), n = Math.floor(1700 / step);
        for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
            const x = (i + rnd()) * step, z = (j + rnd()) * step, r1 = rnd(), r2 = rnd(), r3 = rnd(); if (Math.abs(x) > half - 20 || Math.abs(z) > half - 20) continue;
            const veg = island.vegAt(x, z);
            // (a few of them stand out on the sand in front of a wood that ends there, more the nearer it is)
            if (veg < 0.24 && r1 < 0.16 && Math.hypot(x * 0.93, z * 1.04) > 600 && beachy(x, z, island.heightAt(x, z))) {
                const h = island.heightAt(x, z), most = (d) => Math.max(island.vegAt(x + d, z), island.vegAt(x - d, z), island.vegAt(x, z + d), island.vegAt(x, z - d));
                if (h > 1.7 && r1 < (most(12) > 0.35 ? 0.16 : most(28) > 0.35 ? 0.06 : 0) && !nearCam(x, z, 150) && !stops.some((p) => Math.hypot(x - p.site.x, z - p.site.z) < 90) && !offshore(x, z) && !blocked(x, z, 2) && island.strataAt(x, z) < 0.3 && island.slopeAt(x, z) < 0.3) {
                    const name = r2 < 0.45 ? 'shore1' : r2 < 0.7 ? 'gnarl' : 'laurel', s = lerp(0.3, 0.62, r3);
                    // (no shade for these: the map of it has cells two strides wide, and in it a shrub's is a grey plate lying next to it)
                    add(name, x, h - 0.12, z, s, r1 * 977 % 6.283, green(name, 0.6, x, z), 0.95 * tone(name), leaning(x, z, r3));
                }
                continue;
            }
            if (veg < 0.1 || (r1 * 61 % 1 < 0.6 && !nearCam(x, z, 150) && r1 * 61 % 1 < 0.6 * salted(x, z, island.heightAt(x, z)))) continue;
            const patch = stand(x, z), edge = sstep(0.1, 0.3, veg) * (1 - sstep(0.45, 0.85, veg)) + sstep(0.28, 0.42, patch) * (1 - sstep(0.5, 0.66, patch)), wood = veg * sstep(0.3, 0.7, patch);
            if (r1 > 0.78 * edge + 0.34 * wood || framed(x, z)) continue;
            const h = island.heightAt(x, z); if (h < 1.0 || island.slopeAt(x, z) > 0.5 || island.strataAt(x, z) > 0.5 || island.volcanicAt(x, z) > 0.6 || island.trailAt(x, z) > 0.4) continue;
            if (offshore(x, z) || breaks(x, z, 0.8) || blocked(x, z, 1.4) || nearCam(x, z, 11) || nearRex(x, z, 7) || behindRex(x, z)) continue;
            if (beachy(x, z, h) && (h < 4.2 || r2 < 0.5)) continue;
            const wet = island.wetAt(x, z), dry = !beachy(x, z, h); let name = r2 < 0.2 && dry && wet < 0.4 ? 'young0' : r2 < 0.34 && dry && wet < 0.4 ? 'young1' : r2 < 0.56 ? 'bush0' : r2 < 0.78 ? 'bush1' : r2 < 0.9 ? 'bush2' : wet > 0.25 ? 'fern2' : 'cycad1';
            let s = lerp(0.65, 1.4, r3); const limit = Math.min(tallest(x, z, 1.5) + 1.2, inVista(x, z) ? 1.3 : 99, inWay(x, z) ? 0.7 : 99); if (H(name) * s > limit) { name = 'bush2'; s = Math.min(s, limit / H(name)); if (s < 0.45) continue; }
            add(name, x, h - 0.08, z, s, r1 * 313 % 6.283, cl(0.2 + 0.8 * r3, 0, 1), lerp(0.8, 1.1, r2 * 13 % 1), r3); shade(x, z, Rad(name) * s * 0.6);
        }
    }

    // ---- between the trunks, for whoever flies over: shrubs, ferns and saplings in drifts, thicker where the crowns let light in
    {
        const step = 4.5 / density ** 0.47, rnd = mulberry32(2718), n = Math.floor(1700 / step);
        // (one flies in a straight line from stop to stop: far off to the side a shrub is a pixel or two, and few will do)
        const aside = (x, z) => { let best = 1e9; for (let i = 1; i < places.length; i++) { const a = places[i - 1].cam, b = places[i].cam, dx = b[0] - a[0], dz = b[2] - a[2], t = cl(((x - a[0]) * dx + (z - a[2]) * dz) / (dx * dx + dz * dz || 1), 0, 1); best = Math.min(best, Math.hypot(x - a[0] - dx * t, z - a[2] - dz * t)); } return best; };
        for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
            const x = (i + rnd()) * step, z = (j + rnd()) * step, r1 = rnd(), r2 = rnd(), r3 = rnd(); if (Math.abs(x) > half - 20 || Math.abs(z) > half - 20) continue;
            const veg = island.vegAt(x, z); if (veg < 0.2 || r1 > sstep(0.2, 0.45, veg) * (0.3 + 0.7 * sstep(0.35, 0.6, 0.5 + 0.5 * fbm2(x / 16 + 5, z / 16, 2))) * lerp(1, 0.2, sstep(110, 270, aside(x, z)))) continue;
            const h = island.heightAt(x, z); if (h < 0.6 || island.slopeAt(x, z) > 0.5 || island.strataAt(x, z) > 0.4 || island.volcanicAt(x, z) > 0.5 || island.trailAt(x, z) > 0.25 || (veg < 0.4 && beachy(x, z, h)) || blocked(x, z, 2)) continue;
            if (stops.some((p) => Math.hypot(x - p.cam[0], z - p.cam[2]) < 40 || Math.hypot(x - p.site.x, z - p.site.z) < 40)) continue;
            // (on a slope that a stop looks at, the floor of the wood is as plain to see from there as from the air)
            const seen = island.slopeAt(x, z) > 0.07 && stops.some((p) => { const dx = x - p.cam[0], dz = z - p.cam[2], d = Math.hypot(dx, dz); return d > 70 && d < 330 && (dx * p.fwd[0] + dz * p.fwd[1]) > 0.72 * d; });
            const name = r2 < 0.36 ? (seen ? 'bank2' : 'scrub0') : r2 < 0.72 ? (seen ? 'bank2' : 'scrub1') : r2 < 0.92 ? (seen ? 'bank4' : 'scrub2') : seen ? 'bank5' : 'scrub3';
            add(name, x, h - 0.08, z, (/scrub2|bank4/.test(name) ? 1.7 : /scrub3|bank5/.test(name) ? 0.6 : 0.78) * lerp(0.7, 1.4, r3), r1 * 991 % 6.283, cl(0.25 + 0.6 * r3, 0, 1), lerp(0.56, 0.84, r2 * 17 % 1), r3);
        }
    }

    // ---- open grass further off than single clumps of it are drawn: a taller tuft here and there, in drifts, some green and
    // some gone to seed, so that the meadow does not end in a cloth. Only where a stop looks.
    {
        const step = 2.6 / Math.cbrt(density), rnd = mulberry32(3371);
        for (const p of stops) for (let u = 44; u < 215; u += step) for (let v = -u * 0.78; v < u * 0.78; v += step * (0.75 + u / 170)) {
            const a = u + rnd() * step, b = v + rnd() * step, r1 = rnd(), r2 = rnd(), r3 = rnd(), x = p.cam[0] + p.fwd[0] * a - p.fwd[1] * b, z = p.cam[2] + p.fwd[1] * a + p.fwd[0] * b;
            if (Math.abs(x) > half - 20 || Math.abs(z) > half - 20 || r1 > 0.8 * sstep(0.44, 0.66, 0.5 + 0.5 * fbm2(x / 14 - 3, z / 14 + 8, 3))) continue;
            const veg = island.vegAt(x, z), h = island.heightAt(x, z); if (veg < 0.03 || h < 0.9 || island.slopeAt(x, z) > 0.4 || island.strataAt(x, z) > 0.3 || island.volcanicAt(x, z) > 0.4 || island.trailAt(x, z) > 0.25 || beachy(x, z, h) || offshore(x, z) || blocked(x, z, 0.6) || nearRex(x, z, 4) || nearCam(x, z, 40)) continue;
            const dry = fbm2(x / 23 + 14, z / 23 + 3, 2) > 0.05, tall = r2 < 0.8; add(tall ? 'bank1' : 'bank0', x, h - 0.05, z, (tall ? 1.7 : 1.3) * lerp(0.6, 1.25, r3), r1 * 977 % 6.283, dry ? 1.35 + 0.4 * r3 : 0.4 + 0.5 * r3, lerp(0.8, 1.1, r2), r3);
        }
    }

    // ---- the lagoon and its river: beds of reed and sedge at the edge of the water, bushes that lean out over it, and the
    // timber it has carried there, in stretches, with open bank between (near a stop its own floor is planted instead)
    {
        const rnd = mulberry32(8086), step = 1.35, n = Math.floor(560 / step), ways = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [Math.cos(k * 0.785), Math.sin(k * 0.785)]);
        for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
            const x = (i + rnd()) * step, z = (j + rnd()) * step, r1 = rnd(), r2 = rnd(), r3 = rnd(), h = island.heightAt(x, z);
            if (h < -0.3 || h > 1.6 || Math.hypot(x * 0.93, z * 1.04) > 560 || island.slopeAt(x, z) > 0.45 || !ways.some(([a, b]) => island.heightAt(x + a * 5, z + b * 5) < -0.15)) continue;
            if (stops.some((p) => Math.hypot(x - p.cam[0], z - p.cam[2]) < 70 || Math.hypot(x - p.site.x, z - p.site.z) < 26) || blocked(x, z, 0.6)) continue;
            const bed = 0.5 + 0.5 * fbm2(x / 24 + 3, z / 24 - 9, 2), veg = island.vegAt(x, z), yaw = r1 * 977 % 6.283;
            if (r2 > 0.99) { if (h > 0) add('bank3', x, h - 0.12, z, lerp(0.7, 1.3, r3), yaw, 0.6, 1.15, r3); }
            else if (r1 < sstep(0.38, 0.56, bed) * (h < 0.75 ? 0.75 : 0.2)) { const sedge = r2 < 0.3; add(sedge ? 'bank0' : 'bank1', x, h - 0.05, z, (sedge ? 2.6 : 3.3) * lerp(0.6, 1.25, r3) * (0.6 + 0.6 * sstep(0.38, 0.62, bed)), yaw, lerp(0.7, 1.2, r3), lerp(0.55, 0.85, r2), r3); }
            else if (h > 0.25 && r1 < 0.03 + 0.11 * veg) add('bank2', x, h - 0.1, z, lerp(0.8, 1.7, r3), yaw, lerp(0.2, 0.7, r3), 0.9, r3);
        }
    }

    // ---- fallen trunks, all through the woods and along the shores of the lagoon, where the water leaves what it carries
    {
        const step = 21 / Math.sqrt(Math.max(0.45, density)), rnd = mulberry32(6151), n = Math.floor(1700 / step);
        for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
            const x = (i + rnd()) * step, z = (j + rnd()) * step, r1 = rnd(), r2 = rnd(), r3 = rnd(), rot = rnd() * 6.283; if (Math.abs(x) > half - 20 || Math.abs(z) > half - 20) continue;
            const veg = island.vegAt(x, z), h = island.heightAt(x, z); if (h < 0.35 || r1 > sstep(0.2, 0.5, veg) * 0.9 || island.slopeAt(x, z) > 0.1 || island.strataAt(x, z) > 0.3 || island.trailAt(x, z) > 0.2 || beachy(x, z, h) || breaks(x, z, 2)) continue;
            if (blocked(x, z, 5) || inVista(x, z) || nearCam(x, z, 16) || nearRex(x, z, 9) || behindRex(x, z) || endOn(x, z, rot) || trees.some((t) => Math.abs(t[0] - x) < 2.2 && Math.abs(t[2] - z) < 2.2)) continue;
            add('log', x, h - 0.12, z, lerp(0.7, 1.35, r2), rot, 0.5, lerp(0.75, 1.1, r3), 0.0651);
        }
    }

    // ---- the floor, where a visitor stands
    const pick = (a, r) => a[Math.min(a.length - 1, Math.floor(r * a.length))];
    for (const pl of stops) {
        if (!pl.focus || !pl.zone) continue;
        const rnd = mulberry32(100 + pl.index * 31), zx = pl.focus.x, zz = pl.focus.z, ZR = pl.zone, many = Math.sqrt(0.4 + 0.6 * density);          // (what grows at a visitor's feet is thinned less than the woods)
        const ring = (step, radius, fn) => { const n = Math.ceil(radius / step); for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) { const x = zx + (i + rnd() - 0.5) * step, z = zz + (j + rnd() - 0.5) * step, d = Math.hypot(x - zx, z - zz); if (d <= radius) fn(x, z, d); } };
        const patchy = (x, z, s) => 0.5 + 0.5 * fbm2(x / s + pl.index * 7, z / s, 3);
        const bare = (x, z) => (1 - 0.92 * island.trailAt(x, z)) * (1 - 0.75 * island.strataAt(x, z)) * (1 - 0.8 * island.volcanicAt(x, z)) * (beachy(x, z, island.heightAt(x, z) + 3.5) ? 0.12 : 1);
        const put = (name, x, z, lo, hi, sink = 0.02) => { const s = lerp(lo, hi, rnd() ** 1.4); add(name, x, island.heightAt(x, z) - sink, z, s, rnd() * 6.283, rnd(), lerp(0.8, 1.15, rnd()), rnd()); if (/cycad|willow|money|bush|bracken/.test(name)) shade(x, z, Rad(name) * s * 0.5); };
        // On dry gravel, on sand and out on the stacks nothing of the woods' floor grows: a sedge, a thin grass, half dead, and wide apart.
        const barren = (x, z) => island.strataAt(x, z) > 0.25 || offshore(x, z) || beachy(x, z, island.heightAt(x, z) + 1.5), sparse = (x, z, k = 0.4) => { if (rnd() > k) return; const s = lerp(0.5, 1.05, rnd()); add(pick(['sedge0', 'sedge1', 'grass3', 'grass1'], rnd()), x, island.heightAt(x, z) - 0.02, z, s, rnd() * 6.283, 1.55 + 0.4 * rnd(), lerp(0.9, 1.25, rnd()), rnd()); };
        const ok = (x, z, pad, lowest = 0.4, steep = 0.4) => !nearRex(x, z, 3.6) && island.heightAt(x, z) > lowest && island.slopeAt(x, z) < (offshore(x, z) ? Math.min(steep, 0.16) : steep) && !blocked(x, z, pad) && !breaks(x, z);

        // round the foot of every tree: ferns, seedlings, its own litter
        for (const [tx, th, tz, tr] of trees) {
            if (Math.hypot(tx - zx, tz - zz) > ZR + 25) continue;
            const n = Math.round(3 + rnd() * 5);
            for (let k = 0; k < n; k++) { const a = rnd() * 6.283, d = 0.5 + rnd() * rnd() * tr * 0.9, x = tx + Math.cos(a) * d, z = tz + Math.sin(a) * d, r = rnd(); if (!ok(x, z, 0.4) || nearCam(x, z, 5) || offshore(x, z)) continue; if (r < 0.34) put(pick(['bracken0', 'bracken1'], rnd()), x, z, 0.6, 1.25); else if (r < 0.7) put('sword' + Math.floor(rnd() * 4), x, z, 0.8, 1.7); else if (r < 0.8) put(pick(['money0', 'money1'], rnd()), x, z, 0.6, 1.1); else put('litter' + Math.floor(rnd() * 2), x, z, 1.0, 1.9, 0); }
        }
        // ferns in drifts, thick under the trees and in hollows
        ring(1.3 / many, ZR, (x, z, d) => {
            const veg = island.vegAt(x, z), wet = island.wetAt(x, z), keep = (0.07 + 1.05 * veg + 0.3 * wet) * (0.04 + 1.5 * sstep(0.42, 0.66, patchy(x, z, 12))) * (1 - 0.5 * sstep(ZR * 0.6, ZR, d)) * bare(x, z);
            if (rnd() > keep || !ok(x, z, -0.8) || nearCam(x, z, 4.4)) return;
            if (barren(x, z)) return sparse(x, z);
            const r = rnd(); put(r < 0.42 ? 'sword' + Math.floor(rnd() * 4) : r < 0.72 ? 'bracken1' : 'bracken0', x, z, 0.65, 1.5);
        });
        // what stands knee- to head-high: willow, money trees, cycads
        ring(3.1 / many, ZR + 15, (x, z) => {
            const veg = island.vegAt(x, z), wet = island.wetAt(x, z); if (rnd() > (0.07 + veg) * sstep(0.46, 0.7, patchy(x, z, 19)) * 0.85 * bare(x, z) || !ok(x, z, 0.5, 0.6) || nearCam(x, z, 8) || nearRex(x, z, 6.5) || behindRex(x, z)) return;
            if (inWay(x, z)) return;
            if (barren(x, z)) return sparse(x, z, 0.8);
            const r = rnd(), low = tallest(x, z, 1) < 0.8 || inVista(x, z); if (r < 0.3) put(low ? 'cycad0' : pick(['cycad0', 'cycad0', 'cycad1'], rnd()), x, z, 0.65, 1.2, 0.05); else if (r < 0.62) put('willow' + Math.floor(rnd() * 3), x, z, 0.6, low ? 0.8 : 1.15); else if (r < 0.85) put(low ? 'money0' : 'money' + Math.floor(rnd() * 3), x, z, 0.7, 1.2); else put('bush2', x, z, 0.6, low ? 0.9 : 1.3, 0.05);
        });
        // weeds, sedges and single clumps between them
        ring(0.95 / many, Math.min(ZR, 42), (x, z, d) => {
            const veg = island.vegAt(x, z), p = patchy(x, z, 5), keep = (0.2 + 0.7 * veg) * sstep(0.4, 0.68, p) * (1 - 0.8 * sstep(16, 42, d)) * bare(x, z); if (rnd() > keep || !ok(x, z, -1.8)) return;
            if (barren(x, z)) return sparse(x, z, 0.5);
            const r = rnd(), w = island.wetAt(x, z); put(r < 0.3 ? 'nettle' + Math.floor(rnd() * 3) : r < 0.5 ? 'dock' + Math.floor(rnd() * 3) : r < 0.72 ? pick(['grass0', 'grass1', 'grass2', 'grass3'], rnd()) : r < 0.72 + 0.16 * (0.4 + w) ? 'sedge' + Math.floor(rnd() * 2) : 'herb' + Math.floor(rnd() * 2), x, z, 0.7, 1.45);
        });
        // fallen leaves and moss: in the hollows and under the trees
        ring(1.05 / many, Math.min(ZR, 46), (x, z) => {
            const veg = island.vegAt(x, z), p = patchy(x, z, 7); if (rnd() > (0.08 + 0.6 * veg) * (0.25 + p) * bare(x, z) || !ok(x, z, -1, 0.5, 0.3) || barren(x, z)) return;
            if (rnd() < 0.3) { if (veg > 0.25) put('moss', x, z, 0.7, 1.9, 0); } else put('litter' + Math.floor(rnd() * 2), x, z, 0.8, 1.7, 0);
        });
        // Where a stop's camera looks down over plain grass, nothing leads the eye across it. So some things stand in it that are
        // more than grass, each with a shade of its own under it: [where, how wide, of what].
        // (dealt from a pack of their own: whatever is changed here, what comes after stays as it was)
        const lot = mulberry32(4711);
        for (const [cx, cz, wide, of] of { top: [[-515.6, 317.4, 1.6, 'low'], [-512.2, 316.2, 1.1, 'hay'], [-511.6, 322.0, 1.2, 'hay'], [-508.2, 324.4, 1.4, 'low'], [-507.4, 314.6, 1.4, 'hay']], typing: [[-337.2, -70.8, 0.9, 'low'], [-343.4, -77.4, 0.6, 'low'], [-341.2, -79.6, 0.9, 'hay']], tesla: [[-11.6, 188.6, 1.5, 'high'], [-2.6, 191.4, 1.9, 'high'], [6.4, 166.8, 2.3, 'high'], [17.5, 174.6, 2.0, 'high'], [-8.2, 181.2, 1.3, 'low']], music: [[380.9, 249.6, 1.1, 'low'], [384.9, 246.2, 1.3, 'high'], [381.2, 243.6, 1.2, 'hay'], [386.2, 249.8, 0.9, 'hay'], [378.0, 246.0, 1.5, 'high']] }[pl.id] || []) {
            const n = Math.round(6 + wide * 4), far = Math.hypot(cx - pl.cam[0], cz - pl.cam[2]) > 24;
            if (nearRex(cx, cz, 3.6) || island.heightAt(cx, cz) < 0.4) continue; shade(cx, cz, wide * 0.8);
            for (let k = 0; k < n; k++) {
                const a = k * 2.39996, d = wide * Math.sqrt((k + 0.3) / n), x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d, r = lot(), out = 1 - 0.45 * d / wide; if (pl.id !== 'tesla' && blocked(x, z, 0)) continue;          // (the car hovers: what is low may grow under it)
                // (of few kinds: each is a call of its own)
                const name = far || pl.id === 'tesla' ? (k < 2 ? 'bush2' : r < 0.6 ? 'bracken0' : 'bush1') : of === 'hay' ? (r < 0.8 ? 'grass3' : 'sedge0') : of === 'high' && k < 2 ? 'bracken0' : r < 0.7 ? 'bracken' + (k % 2) : 'sword0';
                add(name, x, island.heightAt(x, z) - 0.03, z, (of === 'hay' ? lerp(1.6, 2.4, lot()) : of === 'high' ? lerp(0.8, 1.3, lot()) : lerp(1.3, 1.9, lot())) * out, lot() * 6.283, of === 'hay' ? 1.35 + 0.5 * lot() : 0.2 + 0.6 * lot(), lerp(0.85, 1.1, lot()), lot());
            }
        }
        ring(16, ZR, (x, z) => {
            if (rnd() > 0.5 || !ok(x, z, 4, 0.8, 0.06) || island.vegAt(x, z) < 0.25 || nearCam(x, z, 14) || inVista(x, z)) return;
            const s = lerp(0.7, 1.15, rnd()), rot = rnd() * 6.283; if (endOn(x, z, rot)) return; add('log', x, island.heightAt(x, z) - 0.1, z, s, rot, 0.5, lerp(0.85, 1.1, rnd()), 0.0651); // (this seed leaves a trunk as long as it is: others are drawn out or in by a fifth)
            // (nothing grows up through a trunk: its length, as a row of rounds)
            if (footprints) for (let k = -6; k <= 6; k++) footprints.add(x + Math.cos(rot) * k * 0.5 * s, z - Math.sin(rot) * k * 0.5 * s, 0.45 * s);
            for (let k = 0; k < 7; k++) { const a = rnd() * 6.283, x2 = x + Math.cos(rot) * (rnd() - 0.5) * 6 * s + Math.cos(a) * 0.7, z2 = z - Math.sin(rot) * (rnd() - 0.5) * 6 * s + Math.sin(a) * 0.7; if (ok(x2, z2, 0)) put(rnd() < 0.6 ? 'sword' + Math.floor(rnd() * 4) : 'moss', x2, z2, 0.7, 1.3); }
        });
    }
}
