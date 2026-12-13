/* Topple Town — /apps/topple_town/
   Dependency-free. One job: the teaser (#try), a flat sketch of the game's
   level 2, the Water Tower, with its challenge loadout (one small and two
   medium charges), its fuse steps and its star marks.

   What it borrows from the game (src/core, src/sim):
     - blast radii: blocks closer than 2.25 × size are removed, closer than
       3.0 × size are knocked loose and thrown; distance is scaled by
       material strength^0.2, so steel resists and wood gives way
       (sim_tuning.gd BLAST_*; Bomb.scale 0.7 small, 1.0 medium);
     - toppling: a standing part whose centre of mass lies outside the
       blocks carrying it at some layer tips over about that layer's edge;
       a part no longer joined to the ground falls; pieces break where they
       hit (PLAN.md §5);
     - scoring: a block counts as destroyed when a blast removed it or it
       ended more than 1.5 blocks from home; stars at the Water Tower's
       40 / 65 / 85%; score = destruction × 10,000 + 250 per unused charge
       once a star is earned (game_api.gd, building_def.gd).
   Everything else is simplified for a 2D page. Reduced motion skips the
   animation and shows where everything ended up. */
(function () {
    'use strict';

    /* SIM-START */
    var TT = (function () {
        var COLS = 33;      // visible columns, x 0..33
        var ROWS = 26;
        var PAD = 12;       // hidden columns each side, so rubble can spread out of frame
        var GRID_W = COLS + PAD * 2;
        var G = 9.8;
        var SIZES = [
            { name: 'Small', letter: 'S', scale: 0.7 },
            { name: 'Medium', letter: 'M', scale: 1.0 }
        ];
        var LOADOUT = [1, 2];
        var DELAYS = [0, 0.5, 1, 1.5, 2];
        var THRESHOLDS = [0.4, 0.65, 0.85];
        var UNUSED_BONUS = 250;
        var VAPOR_R = 2.25;
        var LOOSE_R = 3.0;
        var CRACK_R = 4.2;
        var MATERIAL_EXP = 0.2;
        var LOOSE_SPEED = 8.5;
        var LOOSE_SPEED_MIN = 3.0;
        var UP_BIAS = 0.35;

        var MATS = {
            leg: { color: '#d0583f', strength: 2.2, density: 1.6, part: 'leg' },
            strut: { color: '#5f6f84', strength: 2.2, density: 1.6, part: 'strut' },
            deck: { color: '#f0c36d', strength: 0.8, density: 0.8, part: 'platform' },
            tank: { color: '#ecb95f', strength: 0.55, density: 0.4, part: 'tank' },
            hoop: { color: '#58697f', strength: 2.2, density: 1.6, part: 'tank hoop' },
            roof: { color: '#cc5540', strength: 0.6, density: 0.7, part: 'roof' },
            cap: { color: '#f0c36d', strength: 0.8, density: 0.8, part: 'finial' }
        };

        // The Water Tower from the side: two 3-wide steel legs tied by two
        // struts, a platform, a banded tank and a stepped roof. x0 centres it.
        function waterTower() {
            var out = [];
            var x0 = 9;
            function row(a, b, y, m) { for (var l = a; l <= b; l++) out.push({ x: x0 + l, y: y, m: m }); }
            for (var y = 0; y <= 8; y++) { row(0, 2, y, 'leg'); row(12, 14, y, 'leg'); }
            row(3, 11, 3, 'strut');
            row(3, 11, 6, 'strut');
            row(-1, 15, 9, 'deck');
            var bands = ['hoop', 'tank', 'tank', 'hoop', 'tank', 'tank'];
            for (var i = 0; i < bands.length; i++) row(1, 13, 10 + i, bands[i]);
            row(-1, 15, 16, 'roof');
            row(1, 13, 17, 'roof');
            row(3, 11, 18, 'roof');
            row(5, 9, 19, 'roof');
            row(7, 7, 20, 'cap');
            return out;
        }
        var BUILDING = waterTower();

        function mulberry(seed) {
            var a = seed >>> 0;
            return function () {
                a = (a + 0x6D2B79F5) >>> 0;
                var t = a;
                t = Math.imul(t ^ (t >>> 15), t | 1);
                t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
                return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
            };
        }

        function seedOf(charges) {
            var h = 2166136261;
            charges.forEach(function (c) {
                [c.block, c.size, Math.round(c.delay * 2)].forEach(function (v) {
                    h ^= v + 7;
                    h = Math.imul(h, 16777619);
                });
            });
            return h >>> 0;
        }

        // States of a block.
        var STAND = 0, BODY = 1, FLY = 2, REST = 3, VAPOR = 4, GONE = 5;

        function create(charges) {
            var n = BUILDING.length;
            var rng = mulberry(seedOf(charges));
            var hx = new Int16Array(n), hy = new Int16Array(n), mat = [];
            var st = new Uint8Array(n);
            var px = new Float64Array(n), py = new Float64Array(n);
            var vx = new Float64Array(n), vy = new Float64Array(n);
            var rot = new Float64Array(n), vr = new Float64Array(n);
            var bodyOf = new Int16Array(n);
            var occ = new Int16Array(GRID_W * ROWS);
            occ.fill(-1);
            bodyOf.fill(-1);
            BUILDING.forEach(function (b, i) {
                hx[i] = b.x; hy[i] = b.y; mat.push(MATS[b.m]);
                px[i] = b.x + 0.5; py[i] = b.y + 0.5;
                occ[b.x + PAD + b.y * GRID_W] = i;
            });
            var bodies = [];
            var fx = [];          // effects for the renderer: {k, x, y, t, ...}
            var t = 0;
            var queue = charges.map(function (c, k) { return { k: k, at: c.delay, block: c.block, size: c.size }; })
                .sort(function (a, b) { return a.at - b.at || a.k - b.k; });
            var lastAt = queue.length ? queue[queue.length - 1].at : 0;
            var fired = [];
            var quiet = 0;
            var done = false;
            var shake = 0;

            function inGrid(x) { return x >= -PAD && x < COLS + PAD; }
            function cell(x, y) { return (!inGrid(x) || y < 0 || y >= ROWS) ? -1 : x + PAD + y * GRID_W; }
            function occupied(x, y) {
                if (y < 0) return true;
                var c = cell(x, y);
                return c >= 0 && occ[c] >= 0;
            }
            function clearOcc(i) {
                var c = cell(Math.floor(px[i]), Math.floor(py[i]));
                if (c >= 0 && occ[c] === i) occ[c] = -1;
            }

            function bodyPos(b, k) {
                var c = Math.cos(b.th), s = Math.sin(b.th);
                return [b.ox + c * b.dx[k] - s * b.dy[k], b.oy + s * b.dx[k] + c * b.dy[k]];
            }
            function bodyVel(b, k) {
                var c = Math.cos(b.th), s = Math.sin(b.th);
                var rx = c * b.dx[k] - s * b.dy[k], ry = s * b.dx[k] + c * b.dy[k];
                return [b.vx - b.w * ry, b.vy + b.w * rx];
            }
            function refreshBody(b) {
                var I = 0;
                for (var k = 0; k < b.list.length; k++) {
                    var d = mat[b.list[k]].density;
                    I += d * (b.dx[k] * b.dx[k] + b.dy[k] * b.dy[k] + 1 / 6);
                }
                b.I = Math.max(I, 0.1);
            }
            function makeBody(list, pivot, dir) {
                var m = 0, mx = 0, my = 0;
                list.forEach(function (i) {
                    var d = mat[i].density;
                    m += d; mx += d * (hx[i] + 0.5); my += d * (hy[i] + 0.5);
                });
                var b = { list: list.slice(), dx: [], dy: [], th: 0, w: 0, vx: 0, vy: 0, pivot: !!pivot, I: 1, alive: true };
                if (pivot) { b.ox = pivot[0]; b.oy = pivot[1]; b.w = dir * 0.35; } else { b.ox = mx / m; b.oy = my / m; b.w = (rng() - 0.5) * 0.4; }
                var id = bodies.length;
                list.forEach(function (i) {
                    b.dx.push(px[i] - b.ox);
                    b.dy.push(py[i] - b.oy);
                    clearOcc(i);
                    st[i] = BODY;
                    bodyOf[i] = id;
                });
                refreshBody(b);
                bodies.push(b);
                return b;
            }
            function toParticle(i, x, y, ux, uy, spin) {
                px[i] = x; py[i] = y; vx[i] = ux; vy[i] = uy;
                vr[i] = spin;
                st[i] = FLY;
                bodyOf[i] = -1;
            }
            function dropFromBody(b, k) {
                var i = b.list[k];
                var p = bodyPos(b, k), v = bodyVel(b, k);
                rot[i] = b.th;
                toParticle(i, p[0], p[1], v[0] * 0.75 + (rng() - 0.5) * 1.2, v[1] * 0.6 + rng() * 1.4, (rng() - 0.5) * 9);
                b.list.splice(k, 1); b.dx.splice(k, 1); b.dy.splice(k, 1);
            }
            function shatter(b) {
                while (b.list.length) dropFromBody(b, b.list.length - 1);
                b.alive = false;
            }

            // Standing blocks in 4-connected pieces; a piece off the ground
            // falls, a piece whose weight hangs past its support tips over.
            function structure() {
                for (var guard = 0; guard < 12; guard++) {
                    var seen = new Uint8Array(n);
                    var changed = false;
                    for (var s0 = 0; s0 < n && !changed; s0++) {
                        if (st[s0] !== STAND || seen[s0]) continue;
                        var comp = [s0], grounded = false;
                        seen[s0] = 1;
                        for (var q = 0; q < comp.length; q++) {
                            var i = comp[q];
                            if (hy[i] === 0) grounded = true;
                            var nb = [[1, 0], [-1, 0], [0, 1], [0, -1]];
                            for (var e = 0; e < 4; e++) {
                                var c = cell(hx[i] + nb[e][0], hy[i] + nb[e][1]);
                                if (c < 0) continue;
                                var j = occ[c];
                                if (j >= 0 && st[j] === STAND && !seen[j]) { seen[j] = 1; comp.push(j); }
                            }
                        }
                        if (!grounded) { makeBody(comp, null, 0); changed = true; break; }
                        var tip = overturn(comp);
                        if (tip) { makeBody(tip.above, tip.pivot, tip.dir); changed = true; }
                    }
                    if (!changed) return;
                }
            }
            function overturn(comp) {
                var rows = {}, top = 0;
                comp.forEach(function (i) { (rows[hy[i]] = rows[hy[i]] || []).push(i); if (hy[i] > top) top = hy[i]; });
                // mass and moment of each row, then sums from the top down
                var m = [], mx = [];
                for (var y = 0; y <= top; y++) {
                    var a = 0, b = 0;
                    (rows[y] || []).forEach(function (i) { var d = mat[i].density; a += d; b += d * (hx[i] + 0.5); });
                    m.push(a); mx.push(b);
                }
                var am = 0, amx = 0;
                var aboveM = [], aboveMx = [];
                for (var y2 = top; y2 >= 0; y2--) { aboveM[y2] = am; aboveMx[y2] = amx; am += m[y2]; amx += mx[y2]; }
                for (var y3 = 0; y3 < top; y3++) {
                    if (!rows[y3] || aboveM[y3] <= 0) continue;
                    var lo = Infinity, hi = -Infinity;
                    rows[y3].forEach(function (i) { lo = Math.min(lo, hx[i]); hi = Math.max(hi, hx[i] + 1); });
                    var com = aboveMx[y3] / aboveM[y3];
                    if (com < lo - 0.02 || com > hi + 0.02) {
                        var left = com < lo;
                        return {
                            above: comp.filter(function (i) { return hy[i] > y3; }),
                            pivot: [left ? lo : hi, y3 + 1],
                            dir: left ? 1 : -1
                        };
                    }
                }
                return null;
            }

            function blast(x, y, scale) {
                var rv = VAPOR_R * scale, rl = LOOSE_R * scale, rc = CRACK_R * scale;
                var hit = {};
                for (var i = 0; i < n; i++) {
                    var s = st[i];
                    if (s === VAPOR || s === GONE) continue;
                    var p;
                    if (s === BODY) {
                        var b = bodies[bodyOf[i]];
                        p = bodyPos(b, b.list.indexOf(i));
                    } else p = [px[i], py[i]];
                    var ddx = p[0] - x, ddy = p[1] - y;
                    var dist = Math.sqrt(ddx * ddx + ddy * ddy);
                    var d = dist * Math.pow(mat[i].strength, MATERIAL_EXP);
                    if (d >= rc) continue;
                    var ux = ddx / Math.max(dist, 0.001), uy = ddy / Math.max(dist, 0.001) + UP_BIAS;
                    var ul = Math.sqrt(ux * ux + uy * uy);
                    ux /= ul; uy /= ul;
                    if (s === BODY) hit[bodyOf[i]] = true;
                    if (s === STAND || s === BODY) {
                        if (d < rv) {
                            if (s === STAND) clearOcc(i); else removeFromBody(i);
                            px[i] = p[0]; py[i] = p[1];
                            st[i] = VAPOR;
                            fx.push({ k: 'bit', x: p[0], y: p[1], vx: ux * 4 * rng(), vy: uy * 4 * rng() + 1, t: 0, life: 0.5 + rng() * 0.4, c: mat[i].color });
                        } else if (d < rl) {
                            var f = 1 - (d - rv) / (rl - rv);
                            var sp = (LOOSE_SPEED_MIN + (LOOSE_SPEED - LOOSE_SPEED_MIN) * f) * (0.8 + 0.4 * rng()) * Math.sqrt(scale);
                            if (s === STAND) clearOcc(i); else removeFromBody(i);
                            rot[i] = 0;
                            var turn = (rng() - 0.5) * 0.7, ca = Math.cos(turn), sa = Math.sin(turn);
                            toParticle(i, p[0], p[1], (ux * ca - uy * sa) * sp, (ux * sa + uy * ca) * sp, (rng() - 0.5) * 14);
                        }
                    } else {
                        // rubble already loose gets pushed
                        var push = (1 - d / rc) * 6 * Math.sqrt(scale);
                        if (s === REST) { clearOcc(i); st[i] = FLY; }
                        vx[i] += ux * push; vy[i] += uy * push;
                        vr[i] += (rng() - 0.5) * 8;
                    }
                }
                Object.keys(hit).forEach(function (id) {
                    var b = bodies[id];
                    if (!b.alive) return;
                    var keep = [];
                    // a piece caught by the blast breaks up near it
                    for (var k = b.list.length - 1; k >= 0; k--) {
                        var p2 = bodyPos(b, k);
                        var dd = Math.hypot(p2[0] - x, p2[1] - y);
                        if (dd < rc + 1) dropFromBody(b, k); else keep.push(k);
                    }
                    if (b.list.length < 4) shatter(b); else refreshBody(b);
                });
                fx.push({ k: 'flash', x: x, y: y, r: rv * 1.15, t: 0, life: 0.32 });
                for (var s2 = 0; s2 < 9; s2++) {
                    var a = rng() * Math.PI * 2, r = rng() * rv * 0.7;
                    fx.push({ k: 'smoke', x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, vx: Math.cos(a) * 0.8, vy: 0.6 + rng() * 0.9, r: 0.7 + rng() * 0.9 * scale, t: 0, life: 1.2 + rng() * 0.9 });
                }
                shake = Math.max(shake, 0.18 + 0.12 * scale);
                structure();
            }
            function removeFromBody(i) {
                var b = bodies[bodyOf[i]];
                var k = b.list.indexOf(i);
                var p = bodyPos(b, k);
                px[i] = p[0]; py[i] = p[1];
                b.list.splice(k, 1); b.dx.splice(k, 1); b.dy.splice(k, 1);
                bodyOf[i] = -1;
            }

            function fire(q) {
                var i = q.block, x, y;
                if (st[i] === BODY) {
                    var b = bodies[bodyOf[i]];
                    var p = bodyPos(b, b.list.indexOf(i));
                    x = p[0]; y = p[1];
                } else { x = px[i]; y = py[i]; }
                fired.push(q.k);
                blast(x, y, SIZES[q.size].scale);
            }

            function restAt(i) {
                var cx = Math.floor(px[i]), cy = Math.max(0, Math.floor(py[i]));
                if (!inGrid(cx)) { st[i] = GONE; return; }
                while (cy < ROWS && occupied(cx, cy)) cy++;
                if (cy >= ROWS) return;
                px[i] = cx + 0.5; py[i] = cy + 0.5;
                vx[i] = 0; vy[i] = 0; vr[i] = 0;
                st[i] = REST;
                occ[cell(cx, cy)] = i;
            }

            function stepBodies(dt) {
                for (var bi = 0; bi < bodies.length; bi++) {
                    var b = bodies[bi];
                    if (!b.alive) continue;
                    if (!b.list.length) { b.alive = false; continue; }
                    if (b.pivot) {
                        var c = Math.cos(b.th), s = Math.sin(b.th), tq = 0;
                        for (var k = 0; k < b.list.length; k++) tq -= G * mat[b.list[k]].density * (c * b.dx[k] - s * b.dy[k]);
                        b.w += tq / b.I * dt;
                        b.th += b.w * dt;
                    } else {
                        b.vy -= G * dt;
                        b.ox += b.vx * dt;
                        b.oy += b.vy * dt;
                        b.th += b.w * dt;
                    }
                    // first block in contact with the ground or with anything standing or settled
                    var hitK = -1, hp = null;
                    for (var k2 = 0; k2 < b.list.length; k2++) {
                        var p = bodyPos(b, k2);
                        if (p[1] < 0.55 || occupied(Math.floor(p[0]), Math.floor(p[1] - 0.45))) { hitK = k2; hp = p; break; }
                        if (!inGrid(Math.floor(p[0]))) { hitK = k2; hp = p; break; }
                    }
                    if (hitK < 0 && !(b.pivot && Math.abs(b.th) > 1.75)) continue;
                    if (hitK < 0) { shatter(b); continue; }
                    var v = bodyVel(b, hitK);
                    var speed = Math.hypot(v[0], v[1]);
                    if (speed < 2.4 || b.list.length < 8) {
                        fx.push({ k: 'dust', x: hp[0], y: Math.max(hp[1] - 0.4, 0.2), r: 1.6, t: 0, life: 1.1 });
                        shatter(b);
                        continue;
                    }
                    // break off what is near the contact; the rest carries on
                    var R = Math.min(3.4, Math.max(1.3, 0.9 + speed * 0.26));
                    for (var k3 = b.list.length - 1; k3 >= 0; k3--) {
                        var p3 = bodyPos(b, k3);
                        if (Math.hypot(p3[0] - hp[0], p3[1] - hp[1]) < R) dropFromBody(b, k3);
                    }
                    fx.push({ k: 'dust', x: hp[0], y: Math.max(hp[1] - 0.4, 0.2), r: 0.8 + speed * 0.12, t: 0, life: 1.0 });
                    if (b.pivot) b.w *= 0.86;
                    else { b.vy = Math.abs(b.vy) * 0.1; b.vx *= 0.7; b.w *= 0.7; b.oy += 0.04; }
                    if (b.list.length < 4) shatter(b); else refreshBody(b);
                }
            }

            function stepParticles(dt) {
                for (var i = 0; i < n; i++) {
                    if (st[i] !== FLY) continue;
                    vy[i] -= G * dt;
                    var nx = px[i] + vx[i] * dt, ny = py[i] + vy[i] * dt;
                    rot[i] += vr[i] * dt;
                    if (!inGrid(Math.floor(nx))) { st[i] = GONE; continue; }
                    var landed = false;
                    var cx = Math.floor(nx);
                    // sideways into something: bounce back a little
                    if (cx !== Math.floor(px[i]) && occupied(cx, Math.floor(py[i]))) {
                        nx = px[i]; vx[i] = -vx[i] * 0.3; cx = Math.floor(nx);
                    }
                    if (occupied(cx, Math.floor(ny))) {
                        // started inside something (a piece broke up in contact): lift it out
                        ny = Math.floor(ny) + 1.5; landed = true;
                        vx[i] += (rng() - 0.5) * 2;
                    } else if (vy[i] < 0) {
                        // the bottom edge decides where it lands
                        var by = Math.floor(ny - 0.5);
                        if (ny < 0.5) { ny = 0.5; landed = true; }
                        else if (occupied(cx, by)) { ny = by + 1.5; landed = true; }
                    } else if (vy[i] > 0 && occupied(cx, Math.floor(ny + 0.5))) {
                        ny = Math.floor(ny + 0.5) - 0.5; vy[i] = 0;
                    }
                    px[i] = nx; py[i] = ny;
                    if (landed && vy[i] <= 0) {
                        if (-vy[i] < 1.7) {
                            // slow landing: settle, or skid on if it is still moving sideways
                            if (Math.abs(vx[i]) < 1.1) { restAt(i); continue; }
                            vy[i] = 0;
                            vx[i] *= 0.86;
                            vr[i] = vx[i] * -2.5;
                            continue;
                        }
                        vy[i] = -vy[i] * 0.22;
                        vx[i] = vx[i] * 0.72 + (rng() - 0.5) * 1.2;
                        vr[i] *= 0.5;
                        if (-vy[i] > 3) fx.push({ k: 'dust', x: nx, y: ny - 0.4, r: 0.5, t: 0, life: 0.6 });
                    }
                }
            }

            function settle() {
                // settled rubble slumps: down if nothing is under it, sometimes sideways off a ledge
                for (var i = 0; i < n; i++) {
                    if (st[i] !== REST) continue;
                    var cx = Math.floor(px[i]), cy = Math.floor(py[i]);
                    if (cy === 0) continue;
                    if (!occupied(cx, cy - 1)) { clearOcc(i); st[i] = FLY; vy[i] = 0; continue; }
                    // a lone stack slumps sooner than a block in a heap
                    var alone = !occupied(cx - 1, cy) && !occupied(cx + 1, cy);
                    if (rng() > (alone ? 0.45 : 0.1)) continue;
                    var dir = rng() < 0.5 ? -1 : 1;
                    for (var tries = 0; tries < 2; tries++, dir = -dir) {
                        // a step of one holds; a drop of two or more spills over
                        if (!occupied(cx + dir, cy) && !occupied(cx + dir, cy - 1) && !occupied(cx + dir, cy - 2)) {
                            clearOcc(i);
                            st[i] = FLY;
                            // tip it over the edge so it drops into the free column
                            px[i] = cx + 0.5 + dir * 0.62;
                            vx[i] = dir * 1.4; vy[i] = 0; vr[i] = dir * -5;
                            break;
                        }
                    }
                }
            }

            function stepFx(dt) {
                for (var k = fx.length - 1; k >= 0; k--) {
                    var e = fx[k];
                    e.t += dt;
                    if (e.vx !== undefined) { e.x += e.vx * dt; e.y += e.vy * dt; }
                    if (e.k === 'bit') e.vy -= G * 0.6 * dt;
                    if (e.t >= e.life) fx.splice(k, 1);
                }
                if (fx.length > 260) fx.splice(0, fx.length - 260);
                shake = Math.max(0, shake - dt * 0.9);
            }

            function moving() {
                for (var b = 0; b < bodies.length; b++) if (bodies[b].alive) return true;
                var flying = 0;
                for (var i = 0; i < n; i++) if (st[i] === FLY && ++flying > 2) return true;
                return false;
            }

            function step(dt) {
                if (done) return;
                t += dt;
                while (queue.length && queue[0].at <= t) fire(queue.shift());
                stepBodies(dt);
                stepParticles(dt);
                settle();
                stepFx(dt);
                quiet = moving() ? 0 : quiet + dt;
                if (!queue.length && t > lastAt + 1.5 && quiet > 0.35) done = true;
                if (t > lastAt + 10) done = true;
            }

            function destroyed() {
                var d = 0;
                for (var i = 0; i < n; i++) {
                    var s = st[i];
                    if (s === STAND) continue;
                    if (s === VAPOR || s === GONE) { d++; continue; }
                    var x = px[i], y = py[i];
                    if (s === BODY) {
                        var b = bodies[bodyOf[i]];
                        var p = bodyPos(b, b.list.indexOf(i));
                        x = p[0]; y = p[1];
                    }
                    if (Math.hypot(x - hx[i] - 0.5, y - hy[i] - 0.5) > 1.5) d++;
                }
                return d;
            }

            function result() {
                var dest = destroyed() / n;
                var stars = dest >= THRESHOLDS[2] ? 3 : dest >= THRESHOLDS[1] ? 2 : dest >= THRESHOLDS[0] ? 1 : 0;
                var unused = LOADOUT[0] + LOADOUT[1] - charges.length;
                var score = Math.round(dest * 10000) + (stars > 0 ? unused * UNUSED_BONUS : 0);
                return { destruction: dest, stars: stars, score: score, unused: unused };
            }

            return {
                n: n, hx: hx, hy: hy, mat: mat, st: st, px: px, py: py, rot: rot,
                bodies: bodies, bodyOf: bodyOf, bodyPos: bodyPos, fx: fx, fired: fired,
                step: step,
                runToEnd: function () { var g = 0; while (!done && g++ < 60 * 30) step(1 / 60); },
                isDone: function () { return done; },
                time: function () { return t; },
                shake: function () { return shake; },
                destruction: function () { return destroyed() / n; },
                result: result
            };
        }

        return {
            COLS: COLS, ROWS: ROWS, SIZES: SIZES, LOADOUT: LOADOUT, DELAYS: DELAYS, THRESHOLDS: THRESHOLDS,
            MATS: MATS, BUILDING: BUILDING, create: create,
            STAND: STAND, BODY: BODY, FLY: FLY, REST: REST, VAPOR: VAPOR, GONE: GONE
        };
    })();
    /* SIM-END */

    if (typeof document === 'undefined') return;

    var doc = document;
    var root = doc.documentElement;
    var board = doc.getElementById('tt-board');
    var canvas = doc.getElementById('tt-canvas');
    if (!board || !canvas || !canvas.getContext) return;

    var media = function (q) { return window.matchMedia ? window.matchMedia(q) : { matches: false }; };
    var mqReduce = media('(prefers-reduced-motion: reduce)');
    var mqLight = media('(prefers-color-scheme: light)');
    function onChange(mq, fn) {
        if (mq.addEventListener) mq.addEventListener('change', fn);
        else if (mq.addListener) mq.addListener(fn);
    }
    function theme() {
        var t = root.getAttribute('data-theme');
        if (t === 'light' || t === 'dark') return t;
        return mqLight.matches ? 'light' : 'dark';
    }

    var $ = function (id) { return doc.getElementById(id); };
    var stage = $('tt-stage');
    var ctx = canvas.getContext('2d');
    var live = $('tt-live');
    var toastEl = $('tt-toast');
    var countEl = $('tt-count');
    var resultEl = $('tt-result');
    var skipBtn = $('tt-skip');
    var chipsEl = $('tt-chips');
    var fuseEl = $('tt-fuse');
    var tray = $('tt-tray');
    var meterFill = $('tt-meter-fill');
    var meterVal = $('tt-meter-val');
    var sizeBtns = board.querySelectorAll('.tt-size');
    var detonateBtn = board.querySelector('.tt-actions [data-act="detonate"]');
    var clearBtn = board.querySelector('.tt-actions [data-act="clear"]');

    var COLS = TT.COLS;
    var VIEW_TOP = 23.2;
    var VIEW_BOTTOM = -2.6;
    var VIEW_ROWS = VIEW_TOP - VIEW_BOTTOM;

    // Old Town by day (light), Starfall Array at dusk (dark): the game's own
    // district palettes (district_look.gd: zenith, horizon, ground, landscape).
    var SKIES = {
        light: { zen: '#6698c4', hor: '#f1d7b6', ground: '#b79a76', land: '#99a067', hills: ['#a3b1b8', '#8f9f78', '#7d915f'], pad: '#e9e1d0', padEdge: '#5d5560', rail: '#f0c36d', post: '#6d6a6e' },
        dark: { zen: '#272e61', hor: '#ad9dbf', ground: '#88819f', land: '#79789a', hills: ['#8c84a8', '#6f6890', '#5d5880'], pad: '#c9c1d4', padEdge: '#3d3650', rail: '#f0c36d', post: '#4a4560' }
    };

    var state = {
        phase: 'plan',      // plan | countdown | collapse | result
        charges: [],        // {block, size, delay}
        size: 1,
        selected: -1,
        cursor: -1,
        hover: -1,
        sim: null,
        best: 0
    };
    try { state.best = parseInt(localStorage.getItem('tt-teaser-best') || '0', 10) || 0; } catch (e) {}

    // ---------- geometry ----------
    var view = { w: 0, h: 0, cell: 0, dpr: 1 };
    var bg = doc.createElement('canvas');
    var sprites = {};

    // The canvas lies over the static picture (same 33 : 25.8 box), so the
    // page doesn't move when the script takes over.
    function resize() {
        var r = canvas.getBoundingClientRect();
        var w = Math.max(200, r.width);
        var h = Math.max(120, r.height || w / COLS * VIEW_ROWS);
        var dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        view = { w: w, h: h, cell: w / COLS, dpr: dpr };
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        sprites = {};
        paintBackground();
        draw();
    }
    function sx(x) { return x * view.cell; }
    function sy(y) { return (VIEW_TOP - y) * view.cell; }

    function shade(hex, f) {
        var v = parseInt(hex.slice(1), 16);
        var r = (v >> 16) & 255, g = (v >> 8) & 255, b = v & 255;
        var m = function (c) { return Math.max(0, Math.min(255, Math.round(f >= 0 ? c + (255 - c) * f : c * (1 + f)))); };
        return 'rgb(' + m(r) + ',' + m(g) + ',' + m(b) + ')';
    }
    function roundRect(g, x, y, w, h, r) {
        g.beginPath();
        g.moveTo(x + r, y);
        g.arcTo(x + w, y, x + w, y + h, r);
        g.arcTo(x + w, y + h, x, y + h, r);
        g.arcTo(x, y + h, x, y, r);
        g.arcTo(x, y, x + w, y, r);
        g.closePath();
    }

    // A toy block: bevelled, lit from the top left, a hairline gap all round.
    function sprite(color) {
        if (sprites[color]) return sprites[color];
        var px = Math.max(4, Math.round(view.cell * view.dpr));
        var c = doc.createElement('canvas');
        c.width = px; c.height = px;
        var g = c.getContext('2d');
        var gap = Math.max(0.6, px * 0.05), r = px * 0.2;
        roundRect(g, gap, gap, px - gap * 2, px - gap * 2, r);
        g.fillStyle = shade(color, -0.28);
        g.fill();
        roundRect(g, gap, gap, px - gap * 2, px - gap * 2 - px * 0.1, r);
        g.fillStyle = color;
        g.fill();
        var lg = g.createLinearGradient(0, gap, 0, px * 0.55);
        lg.addColorStop(0, 'rgba(255,255,255,0.38)');
        lg.addColorStop(1, 'rgba(255,255,255,0)');
        roundRect(g, gap + px * 0.08, gap + px * 0.06, px - gap * 2 - px * 0.16, px * 0.38, r * 0.7);
        g.fillStyle = lg;
        g.fill();
        sprites[color] = c;
        return c;
    }

    function paintBackground() {
        var pal = SKIES[theme()];
        bg.width = canvas.width; bg.height = canvas.height;
        var g = bg.getContext('2d');
        g.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
        var groundY = sy(0);
        var sky = g.createLinearGradient(0, 0, 0, groundY);
        sky.addColorStop(0, pal.zen);
        sky.addColorStop(1, pal.hor);
        g.fillStyle = sky;
        g.fillRect(0, 0, view.w, groundY + 1);
        // distant hills, back to front
        var seedR = 7;
        var rnd = function () { seedR = (seedR * 16807) % 2147483647; return seedR / 2147483647; };
        pal.hills.forEach(function (col, layer) {
            g.beginPath();
            g.moveTo(0, groundY);
            var base = groundY - view.cell * (3.2 - layer * 0.9);
            for (var x = 0; x <= view.w + 20; x += 20) {
                var y = base - Math.sin(x / (90 + layer * 40) + layer * 2) * view.cell * (0.9 - layer * 0.2) - rnd() * view.cell * 0.2;
                g.lineTo(x, y);
            }
            g.lineTo(view.w, groundY);
            g.closePath();
            g.globalAlpha = 0.55 + layer * 0.2;
            g.fillStyle = col;
            g.fill();
        });
        g.globalAlpha = 1;
        // ground and the yard pad the building stands on
        g.fillStyle = pal.ground;
        g.fillRect(0, groundY, view.w, view.h - groundY);
        g.fillStyle = pal.land;
        g.fillRect(0, groundY, view.w, view.cell * 0.55);
        var padL = sx(5.5), padR = sx(COLS - 5.5);
        g.fillStyle = pal.pad;
        g.fillRect(padL, groundY, padR - padL, view.cell * 0.7);
        g.strokeStyle = pal.padEdge;
        g.lineWidth = Math.max(1, view.cell * 0.12);
        g.setLineDash([view.cell * 0.5, view.cell * 0.35]);
        g.beginPath();
        g.moveTo(padL, groundY + view.cell * 0.68);
        g.lineTo(padR, groundY + view.cell * 0.68);
        g.stroke();
        g.setLineDash([]);
        g.fillStyle = 'rgba(0,0,0,0.08)';
        g.fillRect(padL, groundY + view.cell * 0.7, padR - padL, view.cell * 0.25);
        // a fence along the back of the yard
        var fy = groundY - view.cell * 0.05;
        g.strokeStyle = pal.rail;
        g.lineWidth = Math.max(1, view.cell * 0.1);
        g.beginPath();
        g.moveTo(0, fy - view.cell * 0.85); g.lineTo(view.w, fy - view.cell * 0.85);
        g.moveTo(0, fy - view.cell * 0.45); g.lineTo(view.w, fy - view.cell * 0.45);
        g.stroke();
        g.fillStyle = pal.post;
        for (var x2 = view.cell * 0.8; x2 < view.w; x2 += view.cell * 3.1) g.fillRect(x2, fy - view.cell * 1.1, Math.max(1.5, view.cell * 0.16), view.cell * 1.1);
    }

    // ---------- the picture ----------
    var BLINK = 0;
    function draw() {
        if (!view.w) return;
        var sim = state.sim;
        var g = ctx;
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.clearRect(0, 0, canvas.width, canvas.height);
        var shakeX = 0, shakeY = 0;
        if (sim && !mqReduce.matches && sim.shake() > 0) {
            var a = sim.shake() * view.cell * view.dpr;
            shakeX = (Math.random() - 0.5) * a; shakeY = (Math.random() - 0.5) * a;
        }
        g.drawImage(bg, shakeX, shakeY);
        g.setTransform(view.dpr, 0, 0, view.dpr, shakeX, shakeY);
        var cs = view.cell;
        var B = TT.BUILDING;

        // ground shadow under the tower while it stands
        if (!sim) {
            g.fillStyle = 'rgba(40,30,40,0.14)';
            g.fillRect(sx(8.2), sy(0), sx(16.6), cs * 0.35);
        }

        function block(color, x, y, angle) {
            var sp = sprite(color);
            if (!angle) { g.drawImage(sp, sx(x) - cs / 2, sy(y) - cs / 2, cs, cs); return; }
            g.save();
            g.translate(sx(x), sy(y));
            g.rotate(-angle);
            g.drawImage(sp, -cs / 2, -cs / 2, cs, cs);
            g.restore();
        }

        if (!sim) {
            for (var i = 0; i < B.length; i++) block(TT.MATS[B[i].m].color, B[i].x + 0.5, B[i].y + 0.5, 0);
        } else {
            for (var j = 0; j < sim.n; j++) {
                var s = sim.st[j];
                if (s === TT.VAPOR || s === TT.GONE) continue;
                if (s === TT.BODY) {
                    var b = sim.bodies[sim.bodyOf[j]];
                    var p = sim.bodyPos(b, b.list.indexOf(j));
                    block(sim.mat[j].color, p[0], p[1], b.th);
                } else {
                    block(sim.mat[j].color, sim.px[j], sim.py[j], s === TT.STAND ? 0 : sim.rot[j]);
                }
            }
            drawFx(g, sim.fx);
        }

        // charge markers
        if (state.phase !== 'result') {
            state.charges.forEach(function (c, k) {
                if (sim && sim.fired.indexOf(k) >= 0) return;
                var pos = chargePos(c);
                if (pos) marker(g, pos[0], pos[1], k, c);
            });
        }
        // aim
        if (state.phase === 'plan') {
            var aim = state.cursor >= 0 && stage === doc.activeElement && keyboardAim ? state.cursor : state.hover;
            if (aim >= 0) {
                var a2 = B[aim];
                g.lineWidth = Math.max(1.5, cs * 0.12);
                g.strokeStyle = theme() === 'light' ? '#3b3340' : '#fffaf1';
                g.setLineDash([cs * 0.22, cs * 0.16]);
                roundRect(g, sx(a2.x) + 0.5, sy(a2.y + 1) + 0.5, cs - 1, cs - 1, cs * 0.2);
                g.stroke();
                g.setLineDash([]);
            }
        }
    }

    function chargePos(c) {
        var sim = state.sim;
        var B = TT.BUILDING[c.block];
        if (!sim) return [B.x + 0.5, B.y + 0.5];
        var s = sim.st[c.block];
        if (s === TT.VAPOR || s === TT.GONE) return null;
        if (s === TT.BODY) { var b = sim.bodies[sim.bodyOf[c.block]]; return sim.bodyPos(b, b.list.indexOf(c.block)); }
        return [sim.px[c.block], sim.py[c.block]];
    }

    function marker(g, x, y, k, c) {
        var cs = view.cell;
        var r = Math.max(8.5, cs * 0.62);
        var cx = sx(x), cy = sy(y);
        var sel = state.selected === k && state.phase === 'plan';
        var pulse = (!mqReduce.matches && state.phase !== 'plan') ? 0.5 + 0.5 * Math.sin(BLINK * 9) : 0;
        g.save();
        g.shadowColor = 'rgba(30,20,30,0.35)';
        g.shadowBlur = 6;
        g.beginPath();
        g.arc(cx, cy, r + (sel ? 2 : 0), 0, Math.PI * 2);
        g.fillStyle = c.size === 0 ? '#f0c36d' : '#e2725b';
        g.fill();
        g.restore();
        g.beginPath();
        g.arc(cx, cy, r * 0.74, 0, Math.PI * 2);
        g.fillStyle = 'rgba(255,250,241,' + (0.94 - pulse * 0.3) + ')';
        g.fill();
        if (sel) {
            g.lineWidth = 2.5;
            g.strokeStyle = '#3b3340';
            g.beginPath();
            g.arc(cx, cy, r + 3.5, 0, Math.PI * 2);
            g.stroke();
        }
        g.fillStyle = '#3b3340';
        g.font = '700 ' + Math.round(r * 1.05) + 'px Fredoka, Nunito, system-ui, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(String(k + 1), cx, cy + r * 0.05);
    }

    function drawFx(g, list) {
        var cs = view.cell;
        var calm = mqReduce.matches;
        list.forEach(function (e) {
            var f = e.t / e.life;
            if (e.k === 'flash') {
                if (calm) return;
                var rr = e.r * cs * (0.6 + f * 0.8);
                var gr = g.createRadialGradient(sx(e.x), sy(e.y), 0, sx(e.x), sy(e.y), rr);
                gr.addColorStop(0, 'rgba(255,248,214,' + (0.95 * (1 - f)) + ')');
                gr.addColorStop(0.45, 'rgba(255,190,90,' + (0.75 * (1 - f)) + ')');
                gr.addColorStop(1, 'rgba(226,114,91,0)');
                g.fillStyle = gr;
                g.beginPath(); g.arc(sx(e.x), sy(e.y), rr, 0, Math.PI * 2); g.fill();
            } else if (e.k === 'smoke' || e.k === 'dust') {
                var rr2 = e.r * cs * (0.6 + f * 0.9);
                g.fillStyle = e.k === 'smoke' ? 'rgba(120,110,118,' + (0.42 * (1 - f)) + ')' : 'rgba(214,196,164,' + (0.5 * (1 - f)) + ')';
                g.beginPath(); g.arc(sx(e.x), sy(e.y), rr2, 0, Math.PI * 2); g.fill();
            } else if (e.k === 'bit') {
                var sz = cs * 0.35 * (1 - f);
                g.fillStyle = e.c;
                g.globalAlpha = 1 - f;
                g.fillRect(sx(e.x) - sz / 2, sy(e.y) - sz / 2, sz, sz);
                g.globalAlpha = 1;
            }
        });
    }

    // ---------- planning ----------
    var B = TT.BUILDING;
    var at = {};
    B.forEach(function (b, i) { at[b.x + ',' + b.y] = i; });

    function partName(i) {
        var b = B[i], m = TT.MATS[b.m];
        if (b.m === 'leg') return (b.x < 16 ? 'left' : 'right') + ' leg, ' + (b.y === 0 ? 'at the ground' : b.y + (b.y === 1 ? ' block' : ' blocks') + ' up');
        var side = b.x < 14 ? 'left' : b.x > 18 ? 'right' : 'middle';
        return m.part + ', ' + side;
    }
    function used(size) { return state.charges.filter(function (c) { return c.size === size; }).length; }
    function left(size) { return TT.LOADOUT[size] - used(size); }
    function totalLeft() { return left(0) + left(1); }
    function chargeAt(i) { for (var k = 0; k < state.charges.length; k++) if (state.charges[k].block === i) return k; return -1; }

    function say(msg) { live.textContent = ''; window.setTimeout(function () { live.textContent = msg; }, 30); }
    var toastTimer = 0;
    function toast(msg) {
        toastEl.textContent = msg;
        toastEl.hidden = false;
        window.clearTimeout(toastTimer);
        toastTimer = window.setTimeout(function () { toastEl.hidden = true; }, 2400);
        say(msg);
    }

    function place(i) {
        if (state.phase !== 'plan' || i < 0) return;
        var k = chargeAt(i);
        if (k >= 0) { select(state.selected === k ? -1 : k); return; }
        if (!totalLeft()) { toast('No charges left! Remove one or detonate.'); return; }
        if (!left(state.size)) state.size = left(0) ? 0 : 1;
        state.charges.push({ block: i, size: state.size, delay: 0 });
        state.selected = -1;
        if (!left(state.size) && totalLeft()) state.size = left(0) ? 0 : 1;
        var n = state.charges.length;
        say('Charge ' + n + ', ' + TT.SIZES[state.charges[n - 1].size].name.toLowerCase() + ', on the ' + partName(i) + '. Fuse 0 seconds. ' + totalLeft() + ' left.');
        refresh();
    }
    function select(k) {
        state.selected = k;
        refresh();
        if (k >= 0) say('Charge ' + (k + 1) + ' selected, fuse ' + state.charges[k].delay + ' seconds.');
    }
    function removeCharge(k) {
        if (k < 0 || k >= state.charges.length) return;
        if (fuseEl.contains(doc.activeElement)) stage.focus({ preventScroll: true });
        state.charges.splice(k, 1);
        state.selected = -1;
        say('Charge removed. ' + totalLeft() + ' left.');
        refresh();
    }

    function refresh() {
        var plan = state.phase === 'plan';
        $('tt-left').textContent = totalLeft() + ' left';
        $('tt-n0').textContent = '×' + left(0);
        $('tt-n1').textContent = '×' + left(1);
        Array.prototype.forEach.call(sizeBtns, function (b) {
            var s = +b.getAttribute('data-size');
            b.setAttribute('aria-pressed', String(state.size === s));
            b.disabled = !plan || !left(s);
        });
        // chips (rebuilt; focus stays on the same chip)
        var focusChip = -1;
        chipsEl.querySelectorAll('.tt-chip').forEach(function (c, i) { if (c === doc.activeElement) focusChip = i; c.remove(); });
        $('tt-chips-empty').hidden = state.charges.length > 0;
        state.charges.forEach(function (c, k) {
            var b = doc.createElement('button');
            b.type = 'button';
            b.className = 'tt-chip' + (c.size === 0 ? ' is-small' : '');
            b.setAttribute('aria-pressed', String(state.selected === k));
            b.setAttribute('aria-label', 'Charge ' + (k + 1) + ', ' + TT.SIZES[c.size].name.toLowerCase() + ', on the ' + partName(c.block) + ', fuse ' + c.delay + ' seconds');
            b.innerHTML = '<b>' + (k + 1) + '</b><span>' + TT.SIZES[c.size].letter + ' &middot; ' + c.delay + 's</span>';
            b.disabled = !plan;
            b.addEventListener('click', function () { select(state.selected === k ? -1 : k); });
            chipsEl.appendChild(b);
            if (k === focusChip && !b.disabled) b.focus({ preventScroll: true });
        });
        // fuse row
        var sel = state.selected >= 0 && plan ? state.charges[state.selected] : null;
        fuseEl.hidden = !sel;
        if (sel) {
            $('tt-fuse-label').textContent = 'Charge ' + (state.selected + 1) + ' fuse';
            fuseEl.querySelectorAll('[data-delay]').forEach(function (b) {
                b.setAttribute('aria-pressed', String(+b.getAttribute('data-delay') === sel.delay));
            });
        }
        detonateBtn.disabled = !plan || !state.charges.length;
        clearBtn.disabled = !plan || !state.charges.length;
        board.classList.toggle('is-busy', state.phase === 'countdown' || state.phase === 'collapse');
        board.classList.toggle('is-result', state.phase === 'result');
        draw();
    }

    // ---------- pointer and keys ----------
    function blockNear(x, y) {
        var best = -1, bd = 1.7;
        for (var i = 0; i < B.length; i++) {
            var d = Math.hypot(B[i].x + 0.5 - x, B[i].y + 0.5 - y);
            if (d < bd) { bd = d; best = i; }
        }
        return best;
    }
    function eventBlock(e) {
        var r = canvas.getBoundingClientRect();
        var x = (e.clientX - r.left) / view.cell;
        var y = VIEW_TOP - (e.clientY - r.top) / view.cell;
        return blockNear(x, y);
    }
    var keyboardAim = false;
    var down = null;
    canvas.addEventListener('pointerdown', function (e) { down = { x: e.clientX, y: e.clientY }; });
    canvas.addEventListener('pointerup', function (e) {
        if (!down) return;
        var moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
        down = null;
        if (moved > 12 || state.phase !== 'plan') return;
        keyboardAim = false;
        var i = eventBlock(e);
        if (i >= 0) { state.cursor = i; place(i); }
    });
    canvas.addEventListener('pointermove', function (e) {
        if (e.pointerType !== 'mouse' || state.phase !== 'plan') return;
        var i = eventBlock(e);
        if (i !== state.hover) { state.hover = i; keyboardAim = false; draw(); }
        canvas.style.cursor = i >= 0 ? 'pointer' : 'default';
    });
    canvas.addEventListener('pointerleave', function () { if (state.hover >= 0) { state.hover = -1; draw(); } });

    function moveCursor(dx, dy) {
        if (state.cursor < 0) state.cursor = at['16,12'];
        var c = B[state.cursor];
        var best = -1, bs = Infinity;
        for (var i = 0; i < B.length; i++) {
            var ex = B[i].x - c.x, ey = B[i].y - c.y;
            var along = ex * dx + ey * dy;
            if (along <= 0) continue;
            var across = Math.abs(ex * dy) + Math.abs(ey * dx);
            var score = along + across * 2.2;
            if (score < bs) { bs = score; best = i; }
        }
        if (best >= 0) state.cursor = best;
        keyboardAim = true;
        var k = chargeAt(state.cursor);
        say(partName(state.cursor) + (k >= 0 ? ', charge ' + (k + 1) + ' is here' : ''));
        draw();
    }
    stage.addEventListener('keydown', function (e) {
        if (e.target !== stage || state.phase !== 'plan') return;
        var k = e.key;
        if (k === 'ArrowLeft') moveCursor(-1, 0);
        else if (k === 'ArrowRight') moveCursor(1, 0);
        else if (k === 'ArrowUp') moveCursor(0, 1);
        else if (k === 'ArrowDown') moveCursor(0, -1);
        else if (k === 'Enter' || k === ' ') {
            if (state.cursor < 0) { moveCursor(0, 0); return e.preventDefault(); }
            keyboardAim = true;
            place(state.cursor);
        } else if (k === 'Delete' || k === 'Backspace') {
            var sel = state.selected >= 0 ? state.selected : chargeAt(state.cursor);
            removeCharge(sel);
        } else return;
        e.preventDefault();
    });
    stage.addEventListener('focus', function () {
        if (state.cursor < 0) state.cursor = at['16,12'];
        keyboardAim = true;
        draw();
    });
    stage.addEventListener('blur', function () { draw(); });

    board.addEventListener('click', function (e) {
        var t = e.target.closest ? e.target.closest('button') : null;
        if (!t || t.disabled) return;
        if (t.hasAttribute('data-size')) {
            state.size = +t.getAttribute('data-size');
            refresh();
            return;
        }
        if (t.hasAttribute('data-delay')) {
            if (state.selected < 0) return;
            state.charges[state.selected].delay = +t.getAttribute('data-delay');
            refresh();
            say('Charge ' + (state.selected + 1) + ' fuse ' + state.charges[state.selected].delay + ' seconds.');
            return;
        }
        var act = t.getAttribute('data-act');
        if (act === 'remove') removeCharge(state.selected);
        else if (act === 'clear') { reset(false); say('Charges cleared.'); }
        else if (act === 'retry') { reset(true); say('The tower is back, with your charges where they were.'); }
        else if (act === 'detonate') detonate();
        else if (act === 'skip') finish();
    });

    // ---------- the run ----------
    var raf = 0, last = 0, acc = 0, runToken = 0, skipTimer = 0, meterTimer = 0;
    var TIME_SCALE = 1.35;
    var STEP = 1 / 60;

    function setMeter(d) {
        var pct = Math.round(d * 100);
        meterFill.style.width = pct + '%';
        meterVal.textContent = pct + '%';
        board.querySelectorAll('.tt-mark').forEach(function (m, i) { m.classList.toggle('is-on', d >= TT.THRESHOLDS[i]); });
    }

    function detonate() {
        if (state.phase !== 'plan' || !state.charges.length) return;
        state.selected = -1;
        state.hover = -1;
        if (board.contains(doc.activeElement)) stage.focus({ preventScroll: true });
        // bring the whole stage into view for the show
        var sr = stage.getBoundingClientRect();
        var navH = 64, statusH = 36;
        if (sr.top < navH || sr.bottom > window.innerHeight - statusH) {
            window.scrollBy({ top: sr.top - navH - Math.max(0, (window.innerHeight - navH - statusH - sr.height) / 2), behavior: mqReduce.matches ? 'auto' : 'smooth' });
        }
        // the result card takes the tray's place: keep the board's height steady
        refresh();
        tray.style.minHeight = Math.round(tray.getBoundingClientRect().height) + 'px';
        var token = ++runToken;
        if (mqReduce.matches) {
            state.sim = TT.create(state.charges);
            state.sim.runToEnd();
            state.phase = 'collapse';
            refresh();
            finish();
            return;
        }
        state.phase = 'countdown';
        refresh();
        var n = 3;
        var tick = function () {
            if (token !== runToken) return;
            if (n === 0) { countEl.hidden = true; start(token); return; }
            countEl.textContent = String(n);
            countEl.hidden = false;
            countEl.classList.remove('is-pop');
            void countEl.offsetWidth;
            countEl.classList.add('is-pop');
            n--;
            window.setTimeout(tick, 450);
        };
        say('3, 2, 1.');
        tick();
    }

    function start(token) {
        state.sim = TT.create(state.charges);
        state.phase = 'collapse';
        refresh();
        last = performance.now();
        acc = 0;
        skipTimer = window.setTimeout(function () { if (token === runToken && state.phase === 'collapse') skipBtn.hidden = false; }, 2500);
        var frame = function (now) {
            if (token !== runToken) return;
            var dt = Math.min(0.1, (now - last) / 1000);
            last = now;
            BLINK += dt;
            acc += dt * TIME_SCALE;
            while (acc >= STEP && !state.sim.isDone()) { state.sim.step(STEP); acc -= STEP; }
            meterTimer += dt;
            if (meterTimer > 0.15) { meterTimer = 0; setMeter(state.sim.destruction()); }
            draw();
            if (state.sim.isDone()) { finish(); return; }
            raf = window.requestAnimationFrame(frame);
        };
        raf = window.requestAnimationFrame(frame);
    }

    function finish() {
        if (!state.sim) return;
        window.cancelAnimationFrame(raf);
        window.clearTimeout(skipTimer);
        skipBtn.hidden = true;
        if (!state.sim.isDone()) state.sim.runToEnd();
        var r = state.sim.result();
        state.phase = 'result';
        setMeter(r.destruction);
        var titles = ['So close!', 'Down it comes!', 'Great blast!', 'Perfect demolition!'];
        $('tt-result-title').textContent = titles[r.stars];
        $('tt-result-tip').hidden = r.stars > 0;
        $('tt-stars').querySelectorAll('i').forEach(function (s, i) { s.classList.toggle('is-on', i < r.stars); });
        $('tt-result-dest').textContent = Math.round(r.destruction * 100) + '%';
        $('tt-result-score').textContent = r.score.toLocaleString('en-US');
        var isBest = r.score > state.best && r.stars > 0;
        if (isBest) { state.best = r.score; try { localStorage.setItem('tt-teaser-best', String(r.score)); } catch (e) {} }
        $('tt-result-best').hidden = !isBest;
        resultEl.hidden = false;
        refresh();
        say(titles[r.stars] + ' ' + r.stars + (r.stars === 1 ? ' star, ' : ' stars, ') + Math.round(r.destruction * 100) + '% destruction, score ' + r.score.toLocaleString('en-US') + (isBest ? '. New best!' : '.'));
        var first = resultEl.querySelector('[data-act="retry"]');
        if (first && board.contains(doc.activeElement)) first.focus({ preventScroll: true });
    }

    function reset(keep) {
        runToken++;
        window.cancelAnimationFrame(raf);
        window.clearTimeout(skipTimer);
        skipBtn.hidden = true;
        countEl.hidden = true;
        resultEl.hidden = true;
        state.sim = null;
        state.phase = 'plan';
        tray.style.minHeight = '';
        state.selected = -1;
        if (!keep) state.charges = [];
        state.size = left(1) ? 1 : left(0) ? 0 : 1;
        setMeter(0);
        refresh();
    }

    // ---------- go ----------
    board.classList.add('is-live');
    root.classList.add('tt-js');
    Array.prototype.forEach.call(sizeBtns, function (b) { b.disabled = false; });
    resize();
    refresh();
    if ('ResizeObserver' in window) {
        var lastW = 0;
        new ResizeObserver(function () {
            var w = Math.round(stage.getBoundingClientRect().width);
            if (w !== lastW) { lastW = w; resize(); }
        }).observe(stage);
    } else window.addEventListener('resize', resize);
    var repaint = function () { sprites = {}; paintBackground(); draw(); };
    doc.addEventListener('rex:theme', repaint);
    onChange(mqLight, repaint);
    if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(draw);
})();
