/* SFX Forge — /apps/sfx_forge/
   Dependency-free. Two jobs:
     1. the bench unit in #try, a browser sketch of the app's Roll key.
        The kinds roll from the app's own ranges (lib/src/engine/
        generators.dart). Each layer is played by a port of the app's layer
        voice (synth.dart: the twelve waveforms, unison, pitch moves, the
        envelope with punch and curve, the state-variable filter, tremolo,
        ring mod), then drive and the bitcrusher. Motion, EQ, echo, reverb
        and the compressor are left out, and the page says so. A sound is
        rendered whole into a buffer, played with Web Audio only after a key
        press, and drawn the way the app's Wave view draws it
        (visualizer.dart): the mix as a grey body with a brighter loudness
        core, each layer's envelope in its own hue, a green playhead, and a
        320 ms morph from the old picture to the new one.
        A roll's recipe is the app's own format (SFXFORGE1: + base64url
        JSON, editor.dart), so pasting it into SFX Forge loads the same
        sound with every effect;
     2. keeping the browser's theme-color on this page's own chassis.
   The part between sketch:start and sketch:end touches no DOM. */
(function () {
    'use strict';

    const root = document.documentElement;
    root.classList.add('sf-js');
    const reducedMQ = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    const lightMQ = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
    const listen = (mq, fn) => { if (!mq) return; if (mq.addEventListener) mq.addEventListener('change', fn); else if (mq.addListener) mq.addListener(fn); };
    const reduced = () => !!(reducedMQ && reducedMQ.matches);

    /* ---------- theme-color follows the chassis ------------------ */

    function syncThemeMeta() {
        const bg = getComputedStyle(root).getPropertyValue('--sf-chassis').trim();
        const meta = document.querySelector('meta[name="theme-color"]:not([media])');
        if (meta && bg) meta.setAttribute('content', bg);
    }
    syncThemeMeta();
    document.addEventListener('rex:theme', () => requestAnimationFrame(syncThemeMeta));
    listen(lightMQ, () => requestAnimationFrame(syncThemeMeta));

    /* ==== sketch:start ============================================ */

    const TAU = Math.PI * 2;

    // ----- parameters (lib/src/engine/params.dart) -----
    const LIN = 0, LOG = 1, POW = 2, BI = 3, INT = 4, CHOICE = 5, TOGGLE = 6;
    const P = (id, min, max, d, kind, skew, unit) => ({ id, min, max, d, kind: kind || LIN, skew: skew || 1, unit: unit || '' });
    const LAYER_PARAMS = [
        P('on', 0, 1, 1, TOGGLE), P('wave', 0, 11, 3, CHOICE), P('vol', 0, 1, 0.8, LIN, 1, '%'), P('pan', -1, 1, 0, LIN, 1, 'pan'),
        P('freq', 20, 12000, 440, LOG, 1, 'Hz'), P('timbre', 0, 1, 0, LIN, 1, '%'), P('duty', 0.02, 0.98, 0.5, LIN, 1, '%'),
        P('dutySweep', -2, 2, 0, BI, 2, '/s'), P('fmRatio', 0.125, 16, 2, LOG, 1, 'x'), P('fmIndex', 0, 30, 4, POW, 2),
        P('fmDecay', 0, 4, 0, POW, 3, 's'), P('voices', 1, 7, 1, INT), P('detune', 0, 100, 12, POW, 2, 'c'), P('spread', 0, 1, 0.6, LIN, 1, '%'),
        P('slide', -10, 10, 0, BI, 2.5, 'oct/s'), P('accel', -40, 40, 0, BI, 2.5, 'oct/s²'), P('penv', -48, 48, 0, BI, 1.5, 'st'),
        P('penvTime', 0.001, 2, 0.08, POW, 3, 's'), P('vibDepth', 0, 12, 0, POW, 2.5, 'st'), P('vibRate', 0.1, 60, 6, LOG, 1, 'Hz'),
        P('arp1', -24, 24, 0, INT, 1, 'st'), P('arp1Time', 0, 2, 0.1, POW, 2, 's'), P('arp2', -24, 24, 0, INT, 1, 'st'), P('arp2Time', 0, 2, 0.2, POW, 2, 's'),
        P('retrig', 0, 60, 0, POW, 2, 'Hz'), P('retrigAmp', 0, 1, 0, TOGGLE), P('delay', 0, 3, 0, POW, 2.5, 's'),
        P('attack', 0, 3, 0.003, POW, 3, 's'), P('hold', 0, 3, 0.04, POW, 3, 's'), P('decay', 0, 5, 0.2, POW, 3, 's'), P('sustain', 0, 1, 0.4, LIN, 1, '%'),
        P('length', 0.005, 8, 0.3, POW, 2.5, 's'), P('release', 0, 5, 0.12, POW, 3, 's'), P('punch', 0, 1, 0, LIN, 1, '%'), P('curve', -1, 1, 0.4, BI),
        P('fType', 0, 6, 0, CHOICE), P('fCut', 20, 20000, 2000, LOG, 1, 'Hz'), P('fRes', 0, 1, 0.2, LIN, 1, '%'), P('fEnv', -8, 8, 0, BI, 1.5, 'oct'),
        P('fEnvTime', 0.001, 4, 0.25, POW, 3, 's'), P('fSweep', -10, 10, 0, BI, 2, 'oct/s'), P('fLfoDepth', 0, 6, 0, POW, 2, 'oct'), P('fLfoRate', 0.05, 40, 4, LOG, 1, 'Hz'),
        P('tremDepth', 0, 1, 0, LIN, 1, '%'), P('tremRate', 0.1, 60, 8, LOG, 1, 'Hz'), P('ringMix', 0, 1, 0, LIN, 1, '%'), P('ringFreq', 1, 5000, 200, LOG, 1, 'Hz')
    ];
    const GLOBAL_PARAMS = [
        P('drvOn', 0, 1, 0, TOGGLE), P('drvType', 0, 4, 0, CHOICE), P('drvAmt', 0, 1, 0.4), P('drvMix', 0, 1, 1),
        P('crsOn', 0, 1, 0, TOGGLE), P('crsBits', 1, 16, 8), P('crsRate', 1, 64, 4, POW, 2), P('crsMix', 0, 1, 1),
        P('modOn', 0, 1, 0, TOGGLE), P('modType', 0, 2, 0, CHOICE), P('modRate', 0.05, 12, 0.8, LOG), P('modDepth', 0, 1, 0.5), P('modFb', -0.95, 0.95, 0.3), P('modMix', 0, 1, 0.5),
        P('eqOn', 0, 1, 0, TOGGLE), P('eqLow', -18, 18, 0), P('eqMid', -18, 18, 0), P('eqMidFreq', 150, 10000, 1200, LOG), P('eqHigh', -18, 18, 0),
        P('dlyOn', 0, 1, 0, TOGGLE), P('dlyTime', 0.01, 1.5, 0.18, POW, 2), P('dlyFb', 0, 0.95, 0.35), P('dlyMix', 0, 1, 0.3), P('dlyDamp', 0, 1, 0.3), P('dlyPing', 0, 1, 1, TOGGLE),
        P('revOn', 0, 1, 0, TOGGLE), P('revSize', 0, 1, 0.6), P('revDamp', 0, 1, 0.4), P('revPre', 0, 0.25, 0.01, POW, 2), P('revWidth', 0, 1, 1), P('revMix', 0, 1, 0.25),
        P('cmpOn', 0, 1, 0, TOGGLE), P('cmpAmt', 0, 1, 0.5),
        P('gain', -30, 12, 0, BI), P('speed', 0.25, 4, 1, LOG), P('width', 0, 2, 1), P('fadeIn', 0, 3, 0, POW, 2.5), P('fadeOut', 0, 4, 0, POW, 2.5),
        P('reverse', 0, 1, 0, TOGGLE), P('normalize', 0, 1, 1, TOGGLE), P('trim', 0, 1, 1, TOGGLE), P('seed', 0, 9999, 1, INT)
    ];
    const GP = {};
    GLOBAL_PARAMS.forEach((p) => { GP[p.id] = p; });
    const WAVES = ['Sine', 'Triangle', 'Saw', 'Square', 'Noise', 'Pink Noise', 'Brown Noise', 'Metal Noise', 'Crackle', 'FM', 'Organ', 'Breaker'];
    const MOTIONS = ['Chorus', 'Flanger', 'Phaser'];
    const DRIVES = ['Soft', 'Hard', 'Fold', 'Fuzz', 'Rectify'];

    const isDiscrete = (p) => p.kind === INT || p.kind === CHOICE || p.kind === TOGGLE;
    function clampP(p, v) {
        if (Number.isNaN(v)) return p.d;
        const c = Math.min(p.max, Math.max(p.min, v));
        return isDiscrete(p) ? Math.round(c) : c;
    }
    function biEnds(p) {
        const m = Math.max(Math.abs(p.max), Math.abs(p.min));
        return { m, lo: -Math.pow(Math.abs(p.min) / m, 1 / p.skew), hi: Math.pow(Math.abs(p.max) / m, 1 / p.skew) };
    }
    function toNorm(p, v) {
        v = clampP(p, v);
        switch (p.kind) {
            case LOG: return Math.log(v / p.min) / Math.log(p.max / p.min);
            case POW: return Math.pow((v - p.min) / (p.max - p.min), 1 / p.skew);
            case BI: {
                const e = biEnds(p);
                const x = v / e.m;
                const s = Math.sign(x) * Math.pow(Math.abs(x), 1 / p.skew);
                return Math.min(1, Math.max(0, (s - e.lo) / (e.hi - e.lo)));
            }
            default: return (v - p.min) / (p.max - p.min);
        }
    }
    function fromNorm(p, n) {
        n = Math.min(1, Math.max(0, n));
        let v;
        switch (p.kind) {
            case LOG: v = p.min * Math.pow(p.max / p.min, n); break;
            case POW: v = p.min + (p.max - p.min) * Math.pow(n, p.skew); break;
            case BI: {
                const e = biEnds(p);
                const s = e.lo + (e.hi - e.lo) * n;
                v = Math.sign(s) * Math.pow(Math.abs(s), p.skew) * e.m;
                break;
            }
            default: v = p.min + (p.max - p.min) * n;
        }
        return clampP(p, v);
    }

    // ----- a sound: three layers, effects and master (SfxPatch) -----
    const defaultsOf = (list) => { const o = {}; list.forEach((p) => { o[p.id] = p.d; }); return o; };
    function buildPatch(name, cat, layers, global) {
        const g = Object.assign(defaultsOf(GLOBAL_PARAMS), global || {});
        const l = [];
        for (let i = 0; i < 3; i++) {
            const m = defaultsOf(LAYER_PARAMS);
            if (i < layers.length) { Object.assign(m, layers[i]); m.on = 1; } else m.on = 0;
            l.push(m);
        }
        return { name, cat, g, l };
    }
    const copyPatch = (p) => ({ name: p.name, cat: p.cat, g: Object.assign({}, p.g), l: p.l.map((m) => Object.assign({}, m)) });

    // Seeded random for the sound the page opens with (the same one the
    // static picture in index.html was drawn from).
    function mulberry32(a) {
        return function () {
            a = (a + 0x6D2B79F5) | 0;
            let t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    // ----- the Roll kinds (lib/src/engine/generators.dart) -----
    const KINDS = { coin: 'Pickup', laser: 'Laser', explosion: 'Explosion', powerup: 'Power-up', hit: 'Hit', jump: 'Jump', blip: 'Blip', whoosh: 'Whoosh', zap: 'Zap' };

    function generate(id, rand) {
        const u = (a, b) => a + (b - a) * rand();
        const lg = (a, b) => a * Math.pow(b / a, rand());
        const chance = (p) => rand() < p;
        const pick = (xs) => xs[Math.floor(rand() * xs.length)];
        const int = (a, b) => a + Math.floor(rand() * (b - a + 1));
        const env = (a, h, d, s, len, rel) => ({ attack: a, hold: h, decay: d, sustain: s, length: len, release: rel });
        const g = { seed: int(0, 9999) };
        const layers = [];
        switch (id) {
            case 'coin': {
                const f = lg(500, 1800);
                layers.push({
                    wave: pick([3, 3, 1, 0, 11]), duty: u(0.2, 0.5), freq: f,
                    ...(chance(0.8) ? { arp1: pick([3, 4, 5, 7, 12]) } : {}),
                    arp1Time: u(0.03, 0.1),
                    ...env(0, u(0.02, 0.08), u(0.1, 0.4), 0, u(0.12, 0.4), u(0.02, 0.1)),
                    punch: u(0, 0.6)
                });
                if (chance(0.3)) Object.assign(g, { dlyOn: 1, dlyTime: u(0.06, 0.15), dlyFb: u(0.1, 0.4), dlyMix: u(0.1, 0.3) });
                break;
            }
            case 'laser':
                layers.push({
                    wave: pick([3, 2, 0, 11, 9]), duty: u(0.1, 0.5), dutySweep: u(-1, 1), freq: lg(500, 3000),
                    slide: -u(2, 9), accel: u(-5, 8), fmRatio: lg(0.5, 4), fmIndex: u(1, 8),
                    voices: chance(0.3) ? int(2, 4) : 1, detune: u(5, 40),
                    ...env(0, u(0, 0.05), u(0.08, 0.35), 0, u(0.1, 0.35), u(0.01, 0.06)),
                    punch: u(0, 0.6)
                });
                if (chance(0.4)) Object.assign(g, { revOn: 1, revSize: u(0.2, 0.6), revMix: u(0.08, 0.25) });
                break;
            case 'explosion':
                layers.push({
                    wave: pick([4, 6, 5]), freq: lg(60, 600), slide: -u(0, 1.5),
                    fType: 2, fCut: lg(250, 2500), fEnv: u(0, 3), fEnvTime: u(0.05, 0.5),
                    ...env(0, u(0.02, 0.15), u(0.5, 2.2), 0, u(0.6, 2.3), u(0.1, 0.4)),
                    punch: u(0.4, 1),
                    ...(chance(0.3) ? { tremDepth: u(0.2, 0.6) } : {}),
                    tremRate: u(4, 14)
                });
                if (chance(0.7)) {
                    layers.push({ wave: 0, freq: lg(35, 90), penv: u(10, 30), penvTime: u(0.04, 0.2), ...env(0, 0.03, u(0.2, 0.8), 0, u(0.25, 0.9), 0.1) });
                }
                Object.assign(g, { drvOn: chance(0.6) ? 1 : 0, drvAmt: u(0.2, 0.6), revOn: chance(0.6) ? 1 : 0, revSize: u(0.5, 0.95), revMix: u(0.1, 0.35) });
                if (chance(0.25)) Object.assign(g, { crsOn: 1, crsBits: u(4, 9), crsRate: u(1, 6) });
                break;
            case 'powerup':
                layers.push({
                    wave: pick([3, 1, 11, 10]), freq: lg(200, 700), slide: u(0.6, 3),
                    ...(chance(0.6) ? { retrig: u(5, 14) } : {}),
                    ...(chance(0.4) ? { vibDepth: u(0.1, 0.8) } : {}),
                    vibRate: u(6, 20),
                    ...env(0, u(0.05, 0.3), u(0.2, 0.6), u(0.2, 0.6), u(0.35, 0.9), u(0.05, 0.3))
                });
                break;
            case 'hit':
                layers.push({ wave: pick([4, 4, 3, 2]), freq: lg(150, 900), slide: -u(1, 5), ...env(0, u(0, 0.02), u(0.05, 0.25), 0, u(0.06, 0.25), 0.03), punch: u(0.3, 1) });
                if (chance(0.5)) Object.assign(g, { drvOn: 1, drvAmt: u(0.2, 0.6) });
                break;
            case 'jump':
                layers.push({ wave: pick([3, 3, 0, 1]), duty: u(0.2, 0.5), freq: lg(150, 500), slide: u(1.5, 5), ...env(0, u(0, 0.05), u(0.1, 0.3), 0, u(0.12, 0.35), 0.03) });
                break;
            case 'blip':
                layers.push({
                    wave: pick([3, 0, 1, 2]), duty: u(0.2, 0.5), freq: lg(400, 2400),
                    ...(chance(0.3) ? { arp1: pick([-12, 7, 12]) } : {}),
                    arp1Time: u(0.02, 0.05),
                    ...env(0, u(0.01, 0.05), u(0.01, 0.08), 0, u(0.03, 0.1), 0.01)
                });
                break;
            case 'whoosh':
                layers.push({
                    wave: pick([5, 4, 6]), freq: 12000, fType: 5, fCut: lg(300, 1500), fRes: u(0.2, 0.7), fSweep: u(-8, 10),
                    ...env(u(0.05, 0.3), 0, u(0.1, 0.5), 0, u(0.2, 0.7), u(0.03, 0.2)),
                    curve: u(-0.5, 0.3)
                });
                g.width = u(1, 1.8);
                break;
            default: // zap
                layers.push({ wave: pick([2, 3, 9]), freq: lg(1200, 5000), slide: -u(5, 10), fmRatio: lg(1, 8), fmIndex: u(2, 12), ...env(0, 0, u(0.08, 0.25), 0, u(0.08, 0.25), 0.02) });
                layers.push({ wave: 8, freq: lg(1000, 5000), timbre: u(0, 0.3), ...env(0, 0, u(0.05, 0.2), 0, u(0.05, 0.2), 0.02), vol: u(0.3, 0.7) });
                Object.assign(g, { drvOn: 1, drvType: int(0, 2), drvAmt: u(0.2, 0.6) });
        }
        return buildPatch((KINDS[id] || 'Zap') + ' ' + int(100, 999), 'Generated', layers, g);
    }

    // ----- Mutate: nudges every continuous control a little -----
    function mutate(src, amount, rand) {
        const p = copyPatch(src);
        const gauss = () => {
            const u1 = Math.max(1e-9, rand());
            const u2 = rand();
            return Math.sqrt(-2 * Math.log(u1)) * Math.cos(TAU * u2);
        };
        const skip = { on: 1, wave: 1, fType: 1, voices: 1, retrigAmp: 1 };
        for (let li = 0; li < 3; li++) {
            const m = p.l[li];
            if (m.on < 0.5) continue;
            LAYER_PARAMS.forEach((d) => {
                if (skip[d.id]) return;
                const cur = m[d.id];
                if (d.kind === INT) {
                    if (rand() < amount * 0.3 && cur !== 0) m[d.id] = clampP(d, cur + (rand() < 0.5 ? 1 : -1));
                    return;
                }
                if (cur === 0 && rand() > amount * 0.25) return;
                m[d.id] = fromNorm(d, toNorm(d, cur) + gauss() * amount * 0.12);
            });
        }
        const fx = { drvAmt: 'drvOn', crsBits: 'crsOn', crsRate: 'crsOn', modRate: 'modOn', modDepth: 'modOn', modFb: 'modOn', dlyTime: 'dlyOn', dlyFb: 'dlyOn', revSize: 'revOn', revDamp: 'revOn' };
        Object.keys(fx).forEach((k) => {
            if (p.g[fx[k]] < 0.5) return;
            const d = GP[k];
            p.g[k] = fromNorm(d, toNorm(d, p.g[k]) + gauss() * amount * 0.1);
        });
        if (!/\*$/.test(p.name)) p.name += '*';
        return p;
    }

    // ----- the recipe: what SFX Forge's "Paste recipe" reads -----
    function compact(m, defs) {
        const out = {};
        defs.forEach((d) => {
            const v = m[d.id];
            if (typeof v !== 'number') return;
            if (Math.abs(v - d.d) > 1e-9 || d.id === 'on') out[d.id] = Number(v.toPrecision(6));
        });
        return out;
    }
    function recipe(p) {
        const json = JSON.stringify({ v: 1, name: p.name, cat: p.cat, g: compact(p.g, GLOBAL_PARAMS), l: p.l.map((m) => compact(m, LAYER_PARAMS)) });
        const bytes = new TextEncoder().encode(json);
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        return 'SFXFORGE1:' + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_');
    }

    // ----- rendering (lib/src/engine/synth.dart, layers + drive + crusher) -----

    // xorshift32, seeded like the app's Rng, so a layer's noise is its own.
    function Rng(seed) {
        let s = ((Math.imul(seed, 2654435761 | 0) >>> 0) ^ 0x9E3779B9) >>> 0;
        if (s === 0) s = 0x1234567;
        const next = () => {
            let x = s;
            x = (x ^ (x << 13)) >>> 0;
            x = (x ^ (x >>> 17)) >>> 0;
            x = (x ^ (x << 5)) >>> 0;
            s = x;
            return x / 4294967296;
        };
        for (let i = 0; i < 8; i++) next();
        return { next, bi: () => next() * 2 - 1 };
    }

    function tanh(x) {
        if (x > 15) return 1;
        if (x < -15) return -1;
        const e = Math.exp(2 * x);
        return (e - 1) / (e + 1);
    }

    function blep(t, dt) {
        if (t < dt) { t /= dt; return t + t - t * t - 1; }
        if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; }
        return 0;
    }

    function svfOut(type, x, band, low, k) {
        switch (type) {
            case 1: case 2: return low;
            case 3: case 4: return x - k * band - low;
            case 5: return k * band;
            default: return x - k * band;
        }
    }

    function renderLayer(m, sr, mixL, mixR, track, seed) {
        const rng = Rng(seed);
        const wave = Math.round(m.wave), vol = m.vol, pan = m.pan, baseFreq = m.freq, timbre = m.timbre;
        const duty0 = m.duty, dutySweep = m.dutySweep, fmRatio = m.fmRatio, fmIndex = m.fmIndex, fmDecay = m.fmDecay;
        const voices = Math.min(7, Math.max(1, Math.round(m.voices))), detune = m.detune, spread = m.spread;
        const slide = m.slide, accel = m.accel, penv = m.penv, penvTime = Math.max(0.001, m.penvTime);
        const vibDepth = m.vibDepth, vibRate = m.vibRate, arp1 = m.arp1, arp1Time = m.arp1Time, arp2 = m.arp2, arp2Time = m.arp2Time;
        const retrig = m.retrig, retrigAmp = m.retrigAmp >= 0.5 && retrig > 0.01;
        const attack = Math.max(0.0003, m.attack), hold = m.hold, decay = m.decay, sustain = m.sustain;
        const gate = m.length, release = Math.max(0.002, m.release), punch = m.punch, curveK = Math.pow(2, m.curve * 2.2);
        const fType = Math.round(m.fType), fCut = m.fCut, fRes = m.fRes, fEnv = m.fEnv, fEnvTime = Math.max(0.001, m.fEnvTime);
        const fSweep = m.fSweep, fLfoDepth = m.fLfoDepth, fLfoRate = m.fLfoRate;
        const tremDepth = m.tremDepth, tremRate = m.tremRate, ringMix = m.ringMix, ringFreq = m.ringFreq;

        const start = Math.round(m.delay * sr);
        if (start >= mixL.length) return;
        const n = Math.min(Math.ceil((gate + release) * sr), mixL.length - start);
        if (n <= 0) return;
        const period = retrig > 0.01 ? 1 / retrig : 0;

        // per-sample frequency, shared by all voices
        const freqArr = new Float64Array(n);
        const fmArr = wave === 9 && fmDecay > 0 ? new Float64Array(n) : null;
        const penvK = 4.6 / penvTime;
        for (let i = 0; i < n; i++) {
            const t = i / sr;
            const tt = period > 0 ? t % period : t;
            let semis = 12 * (slide * tt + 0.5 * accel * tt * tt);
            if (penv !== 0) semis += penv * Math.exp(-tt * penvK);
            if (arp1 !== 0 && tt >= arp1Time) semis += arp1;
            if (arp2 !== 0 && tt >= arp2Time) semis += arp2;
            if (vibDepth > 0) semis += vibDepth * Math.sin(TAU * vibRate * t);
            if (semis > 130) semis = 130;
            if (semis < -130) semis = -130;
            let f = baseFreq * Math.pow(2, semis / 12);
            if (f > 200000) f = 200000;
            freqArr[i] = f;
            if (fmArr) fmArr[i] = fmIndex * Math.exp(-tt / fmDecay);
        }

        // oscillators into a stereo buffer
        const bufL = new Float64Array(n), bufR = new Float64Array(n);
        const voiceNorm = 1 / Math.sqrt(voices);
        const nyq = 0.5;
        for (let vi = 0; vi < voices; vi++) {
            const pos = voices === 1 ? 0 : (2 * vi / (voices - 1) - 1);
            const mul = Math.pow(2, detune * pos / 1200);
            const vp = Math.min(1, Math.max(-1, pan + spread * pos));
            const gl = (vp <= 0 ? 1 : 1 - vp) * voiceNorm;
            const gr = (vp >= 0 ? 1 : 1 + vp) * voiceNorm;

            let ph = voices === 1 ? 0 : rng.next();
            let mph = 0, acc = 0, held = rng.bi();
            let b0 = 0, b1 = 0, b2 = 0, brown = 0, crack = 0;
            let lfsr = 1 + Math.floor(rng.next() * 32766);
            const lfsrTap = timbre >= 0.5 ? 6 : 1;
            const crackDecay = Math.exp(-1 / ((0.0004 + timbre * timbre * 0.02) * sr));
            const gritMul = 32 * Math.pow(2, -timbre * 5);
            const organB = 0.25 + timbre * 0.65;
            const triSkew = 0.5 + timbre * 0.49;
            const sineFold = timbre * 2.5;

            for (let i = 0; i < n; i++) {
                const f = freqArr[i] * mul;
                const inc = f / sr;
                const dt = inc < nyq ? inc : nyq;
                let y;
                switch (wave) {
                    case 0: {
                        const x = TAU * ph;
                        y = sineFold > 0 ? Math.sin(x + sineFold * Math.sin(x)) : Math.sin(x);
                        break;
                    }
                    case 1:
                        y = ph < triSkew ? -1 + 2 * ph / triSkew : 1 - 2 * (ph - triSkew) / (1 - triSkew);
                        break;
                    case 2:
                        y = 2 * ph - 1 - blep(ph, dt);
                        break;
                    case 3: {
                        const t = period > 0 ? (i / sr) % period : i / sr;
                        let d = duty0 + dutySweep * t;
                        if (d < 0.02) d = 0.02;
                        if (d > 0.98) d = 0.98;
                        y = ph < d ? 1 : -1;
                        y += blep(ph, dt);
                        let p2 = ph - d;
                        if (p2 < 0) p2 += 1;
                        y -= blep(p2, dt);
                        y -= 2 * d - 1;
                        break;
                    }
                    case 4:
                        acc += inc * gritMul;
                        if (acc >= 1) { acc -= Math.floor(acc); held = rng.bi(); }
                        y = held;
                        break;
                    case 5: {
                        const w = rng.bi();
                        b0 = 0.99765 * b0 + w * 0.0990460;
                        b1 = 0.96300 * b1 + w * 0.2965164;
                        b2 = 0.57000 * b2 + w * 1.0526913;
                        y = (b0 + b1 + b2 + w * 0.1848) * 0.22;
                        break;
                    }
                    case 6:
                        brown = (brown + 0.02 * rng.bi()) / 1.02;
                        y = brown * 3.5;
                        break;
                    case 7: {
                        acc += inc * 8;
                        let steps = 0;
                        while (acc >= 1 && steps < 64) {
                            acc -= 1;
                            const bit = (lfsr ^ (lfsr >> lfsrTap)) & 1;
                            lfsr = (lfsr >> 1) | (bit << 14);
                            steps++;
                        }
                        y = (lfsr & 1) === 1 ? 0.8 : -0.8;
                        break;
                    }
                    case 8:
                        crack *= crackDecay;
                        if (rng.next() < f / sr) crack += rng.bi() * (0.4 + 0.6 * rng.next());
                        y = crack;
                        break;
                    case 9: {
                        const idx = fmArr ? fmArr[i] : fmIndex;
                        y = Math.sin(TAU * ph + idx * Math.sin(TAU * mph));
                        mph += inc * fmRatio;
                        if (mph >= 1) mph -= Math.floor(mph);
                        break;
                    }
                    case 10: {
                        const x = TAU * ph;
                        const s1 = Math.sin(x), c2 = 2 * Math.cos(x);
                        let sPrev = 0, sCur = s1, w = 1, sum = s1, norm = 1;
                        for (let h = 2; h <= 8; h++) {
                            const sNext = c2 * sCur - sPrev;
                            sPrev = sCur;
                            sCur = sNext;
                            w *= organB;
                            if (h * inc >= nyq) break;
                            sum += sCur * w;
                            norm += w;
                        }
                        y = sum / Math.sqrt(norm);
                        break;
                    }
                    default: // breaker
                        y = 1 - 2 * ph * ph + blep(ph, dt);
                }
                bufL[i] += y * gl;
                bufR[i] += y * gr;
                ph += inc;
                if (ph >= 1) ph -= Math.floor(ph);
            }
        }

        // filter, modulation, envelope, mix
        const pre = (te) => {
            if (te < attack) return 1 - Math.pow(1 - te / attack, curveK);
            te -= attack;
            if (te < hold) return 1;
            te -= hold;
            if (te < decay) return sustain + (1 - sustain) * Math.pow(1 - te / decay, curveK);
            return sustain;
        };
        const gateLevel = pre(retrigAmp ? gate % period : gate);
        const filt = fType > 0;
        const two = fType === 2 || fType === 4;
        let k = 2 - 1.96 * fRes;
        if (two) k = Math.max(k, 0.12);
        let a1 = 0, a2 = 0, a3 = 0;
        let s1L = 0, s2L = 0, s1R = 0, s2R = 0, t1L = 0, t2L = 0, t1R = 0, t2R = 0;
        const fEnvK = 4.6 / fEnvTime;
        const maxCut = sr * 0.45;

        for (let i = 0; i < n; i++) {
            const t = i / sr;
            let l = bufL[i], r = bufR[i];
            if (filt) {
                if ((i & 3) === 0) {
                    const tt = period > 0 ? t % period : t;
                    let oct = fSweep * t;
                    if (fEnv !== 0) oct += fEnv * Math.exp(-tt * fEnvK);
                    if (fLfoDepth > 0) oct += fLfoDepth * Math.sin(TAU * fLfoRate * t);
                    let fc = fCut * Math.pow(2, Math.min(20, Math.max(-20, oct)));
                    if (fc < 16) fc = 16;
                    if (fc > maxCut) fc = maxCut;
                    const gg = Math.tan(Math.PI * fc / sr);
                    a1 = 1 / (1 + gg * (gg + k));
                    a2 = gg * a1;
                    a3 = gg * a2;
                }
                let v3 = l - s2L, v1 = a1 * s1L + a2 * v3, v2 = s2L + a2 * s1L + a3 * v3;
                s1L = 2 * v1 - s1L; s2L = 2 * v2 - s2L;
                let yl = svfOut(fType, l, v1, v2, k);
                v3 = r - s2R; v1 = a1 * s1R + a2 * v3; v2 = s2R + a2 * s1R + a3 * v3;
                s1R = 2 * v1 - s1R; s2R = 2 * v2 - s2R;
                let yr = svfOut(fType, r, v1, v2, k);
                if (two) {
                    v3 = yl - t2L; v1 = a1 * t1L + a2 * v3; v2 = t2L + a2 * t1L + a3 * v3;
                    t1L = 2 * v1 - t1L; t2L = 2 * v2 - t2L;
                    yl = svfOut(fType, yl, v1, v2, k);
                    v3 = yr - t2R; v1 = a1 * t1R + a2 * v3; v2 = t2R + a2 * t1R + a3 * v3;
                    t1R = 2 * v1 - t1R; t2R = 2 * v2 - t2R;
                    yr = svfOut(fType, yr, v1, v2, k);
                }
                l = yl;
                r = yr;
            }

            let env;
            if (t < gate) env = pre(retrigAmp ? t % period : t);
            else {
                const x = (t - gate) / release;
                env = x >= 1 ? 0 : gateLevel * Math.pow(1 - x, curveK);
            }
            if (punch > 0) env *= 1 + punch * 1.6 * Math.exp(-(retrigAmp ? t % period : t) / 0.07);
            let amp = env * vol;
            if (tremDepth > 0) amp *= 1 - tremDepth * (0.5 - 0.5 * Math.cos(TAU * tremRate * t));
            if (ringMix > 0) amp *= (1 - ringMix) + ringMix * Math.sin(TAU * ringFreq * t);

            l *= amp;
            r *= amp;
            const o = start + i;
            mixL[o] += l;
            mixR[o] += r;
            const a = Math.max(Math.abs(l), Math.abs(r));
            const bin = o >> 7;
            if (a > track[bin]) track[bin] = a;
        }
    }

    function drive(g, l, r, sr) {
        const type = Math.round(g.drvType), amt = g.drvAmt, mix = g.drvMix;
        const preGain = 1 + amt * amt * 50;
        const rc = 1 - TAU * 15 / sr;
        [l, r].forEach((buf) => {
            let x1 = 0, y1 = 0;
            for (let i = 0; i < buf.length; i++) {
                const dry = buf[i];
                const x = dry * preGain;
                let y;
                switch (type) {
                    case 0: y = tanh(x); break;
                    case 1: y = x > 1 ? 1 : (x < -1 ? -1 : x); break;
                    case 2: y = Math.sin(x * Math.PI / 2); break;
                    case 3: y = tanh(x * 1.5 + 0.5) - 0.4621; break;
                    default: y = Math.abs(tanh(x)) * 1.6;
                }
                if (type >= 3) {
                    const hy = y - x1 + rc * y1;
                    x1 = y;
                    y1 = hy;
                    y = hy;
                }
                buf[i] = dry * (1 - mix) + y * mix;
            }
        });
    }

    function crush(g, l, r) {
        const rate = g.crsRate, mix = g.crsMix;
        const q = Math.pow(2, g.crsBits - 1);
        let acc = rate, hl = 0, hr = 0;
        for (let i = 0; i < l.length; i++) {
            acc += 1;
            if (acc >= rate) {
                acc -= rate;
                hl = Math.round(l[i] * q) / q;
                hr = Math.round(r[i] * q) / q;
            }
            l[i] = l[i] * (1 - mix) + hl * mix;
            r[i] = r[i] * (1 - mix) + hr * mix;
        }
    }

    function dcBlock(a, sr) {
        const rr = 1 - TAU * 6 / sr;
        let x1 = 0, y1 = 0;
        for (let i = 0; i < a.length; i++) {
            const x = a[i];
            const y = x - x1 + rr * y1;
            x1 = x;
            y1 = y;
            a[i] = y;
        }
    }

    function softClip(x) {
        const a = Math.abs(x);
        if (a <= 0.95) return x;
        const y = 0.95 + 0.05 * tanh((a - 0.95) / 0.05);
        return x < 0 ? -y : y;
    }

    const ENV_COLS = 512;

    function render(p, sr) {
        const audible = (li) => p.l[li].on >= 0.5 && p.l[li].vol > 0;
        let dur = 0;
        for (let li = 0; li < 3; li++) if (audible(li)) dur = Math.max(dur, p.l[li].delay + p.l[li].length + Math.max(p.l[li].release, 0.002));
        if (dur <= 0) dur = 0.05;
        dur = Math.min(dur, 20);
        const total = Math.max(16, Math.ceil(dur * sr));
        const mixL = new Float64Array(total), mixR = new Float64Array(total);
        const seed = Math.round(p.g.seed);
        const tracks = [null, null, null];
        for (let li = 0; li < 3; li++) {
            if (!audible(li)) continue;
            tracks[li] = new Float64Array((total >> 7) + 2);
            renderLayer(p.l[li], sr, mixL, mixR, tracks[li], seed * 31 + li * 7919);
        }
        if (p.g.drvOn >= 0.5) drive(p.g, mixL, mixR, sr);
        if (p.g.crsOn >= 0.5) crush(p.g, mixL, mixR);
        dcBlock(mixL, sr);
        dcBlock(mixR, sr);

        let peak = 0;
        for (let i = 0; i < total; i++) peak = Math.max(peak, Math.abs(mixL[i]), Math.abs(mixR[i]));
        let gain = Math.pow(10, p.g.gain / 20);
        if (p.g.normalize >= 0.5 && peak > 1e-7) gain *= 0.891 / peak;
        for (let i = 0; i < total; i++) {
            let a = mixL[i] * gain, b = mixR[i] * gain;
            if (Math.abs(a) > 0.95 || Math.abs(b) > 0.95) { a = softClip(a); b = softClip(b); }
            mixL[i] = a;
            mixR[i] = b;
        }

        // trim trailing silence
        let len = total;
        if (p.g.trim >= 0.5) {
            let last = len - 1;
            while (last > 0 && Math.abs(mixL[last]) < 0.0008 && Math.abs(mixR[last]) < 0.0008) last--;
            const keep = Math.min(len, last + 1 + Math.round(0.012 * sr));
            len = Math.min(total, Math.max(1, Math.max(keep, Math.round(0.01 * sr))));
            const f = Math.min(Math.round(0.008 * sr), len);
            for (let j = 0; j < f; j++) {
                const i = len - 1 - j;
                mixL[i] *= j / f;
                mixR[i] *= j / f;
            }
        }

        const L = new Float32Array(len), R = new Float32Array(len);
        let finalPeak = 0;
        for (let i = 0; i < len; i++) {
            L[i] = mixL[i];
            R[i] = mixR[i];
            finalPeak = Math.max(finalPeak, Math.abs(mixL[i]), Math.abs(mixR[i]));
        }

        // each layer's envelope on the output timeline, for its coloured trace
        const env = tracks.map((tr) => {
            if (!tr) return null;
            const e = new Float32Array(ENV_COLS);
            for (let c = 0; c < ENV_COLS; c++) {
                const o0 = Math.floor(c * len / ENV_COLS);
                const o1 = Math.max(o0 + 1, Math.floor((c + 1) * len / ENV_COLS));
                const bA = o0 >> 7, bB = Math.min(tr.length - 1, o1 >> 7);
                let mx = 0;
                for (let b = bA; b <= bB; b++) if (tr[b] > mx) mx = tr[b];
                e[c] = Math.min(1.5, mx * gain);
            }
            return e;
        });

        return { L, R, len, sr, duration: len / sr, peak: finalPeak, env };
    }

    // The Wave view's columns: min, max and loudness of the mix (analysis.dart).
    const WAVE_COLS = 600;
    function waveView(s) {
        const minV = new Float32Array(WAVE_COLS), maxV = new Float32Array(WAVE_COLS), rmsV = new Float32Array(WAVE_COLS);
        const n = s.len;
        for (let c = 0; c < WAVE_COLS; c++) {
            const a = Math.floor(c * n / WAVE_COLS), b = Math.max(a + 1, Math.floor((c + 1) * n / WAVE_COLS));
            let lo = 0, hi = 0, sq = 0, cnt = 0;
            for (let i = a; i < b && i < n; i++) {
                const v = (s.L[i] + s.R[i]) * 0.5;
                if (v < lo) lo = v;
                if (v > hi) hi = v;
                sq += v * v;
                cnt++;
            }
            minV[c] = lo;
            maxV[c] = hi;
            rmsV[c] = cnt ? Math.sqrt(sq / cnt) : 0;
        }
        return { minV, maxV, rmsV, env: s.env, duration: s.duration };
    }

    // ----- readouts, as the app formats them -----
    const minus = (t) => t.replace(/-/g, '−');
    function fmtHz(v) {
        if (v >= 1000) return (v / 1000).toFixed(v >= 10000 ? 1 : 2) + ' kHz';
        if (v >= 100) return v.toFixed(0) + ' Hz';
        if (v >= 10) return v.toFixed(1) + ' Hz';
        return v.toFixed(2) + ' Hz';
    }
    const fmtTime = (v) => (v < 1 ? Math.round(v * 1000) + ' ms' : v.toFixed(2) + ' s');
    const fmtSlide = (v) => minus((v > 0 ? '+' : '') + v.toFixed(2) + ' oct/s');
    const fmtDb = (peak) => (peak > 0 ? minus((20 * Math.log10(peak)).toFixed(1) + ' dB') : '−∞ dB');
    function effectsOf(p) {
        const g = p.g, out = [];
        if (g.drvOn >= 0.5) out.push({ name: 'Drive', type: DRIVES[Math.round(g.drvType)], here: true });
        if (g.crsOn >= 0.5) out.push({ name: 'Crusher', here: true });
        if (g.modOn >= 0.5) out.push({ name: 'Motion', type: MOTIONS[Math.round(g.modType)], here: false });
        if (g.eqOn >= 0.5) out.push({ name: 'EQ', here: false });
        if (g.dlyOn >= 0.5) out.push({ name: 'Echo', here: false });
        if (g.revOn >= 0.5) out.push({ name: 'Reverb', here: false });
        if (g.cmpOn >= 0.5) out.push({ name: 'Compressor', here: false });
        return out;
    }

    const SR = 44100;
    const FIRST = { kind: 'laser', seed: 23 };
    const firstPatch = () => generate(FIRST.kind, mulberry32(FIRST.seed));

    /* ==== sketch:end ============================================== */

    const unit = document.querySelector('.sf-unit');
    if (!unit) return;

    const el = {
        name: unit.querySelector('.sf-sound-name'),
        sub: unit.querySelector('.sf-sound-sub'),
        status: unit.querySelector('.sf-status-text'),
        dur: unit.querySelector('.sf-dur'),
        db: unit.querySelector('.sf-db'),
        cap: unit.querySelector('.sf-screen-cap'),
        scope: unit.querySelector('.sf-scope'),
        canvas: unit.querySelector('.sf-canvas'),
        layers: unit.querySelector('.sf-layers tbody'),
        fx: unit.querySelector('.sf-fx-list'),
        recipe: unit.querySelector('.sf-recipe-code'),
        copy: unit.querySelector('.sf-copybtn'),
        copyLabel: unit.querySelector('.sf-copy-label'),
        play: unit.querySelector('[data-act="play"]'),
        playLabel: unit.querySelector('.sf-play-label'),
        undo: unit.querySelector('[data-act="undo"]'),
        roll: unit.querySelector('[data-act="roll"]'),
        rollKind: unit.querySelector('.sf-roll-kind'),
        kinds: unit.querySelectorAll('.sf-kind'),
        live: document.getElementById('sf-live')
    };
    const g2 = el.canvas && el.canvas.getContext ? el.canvas.getContext('2d') : null;
    if (!g2) return;

    const state = { patch: firstPatch(), kind: FIRST.kind, undo: [], sound: null, view: null, from: null, morphAt: 0 };

    /* ---------- readouts --------------------------------------- */

    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    let liveTimer = 0;
    function announce(msg) {
        clearTimeout(liveTimer);
        liveTimer = setTimeout(() => { if (el.live) el.live.textContent = msg; }, 120);
    }

    function updateReadouts(sub) {
        const p = state.patch, s = state.sound;
        el.name.textContent = p.name;
        if (sub) el.sub.textContent = sub;
        el.dur.textContent = fmtTime(s.duration);
        el.db.textContent = fmtDb(s.peak);
        const rows = [];
        const letters = ['A', 'B', 'C'];
        p.l.forEach((m, li) => {
            if (m.on < 0.5) return;
            rows.push('<tr class="is-' + letters[li].toLowerCase() + '"><th scope="row"><span class="sf-chip">' + letters[li] + '</span></th>' +
                '<td>' + esc(WAVES[Math.round(m.wave)]) + (m.voices > 1 ? ' <small>×' + Math.round(m.voices) + '</small>' : '') + '</td>' +
                '<td>' + fmtHz(m.freq) + '</td><td>' + fmtSlide(m.slide) + '</td><td>' + fmtTime(m.length) + '</td></tr>');
        });
        el.layers.innerHTML = rows.join('');
        const fx = effectsOf(p);
        el.fx.innerHTML = fx.length
            ? fx.map((f) => '<li class="' + (f.here ? 'is-here' : 'is-app') + '">' + esc(f.name) + (f.type ? ' <small>' + esc(f.type) + '</small>' : '') + '</li>').join('')
            : '<li class="is-none">None</li>';
        el.recipe.value = recipe(p);
        el.cap.textContent = 'Waveform of ' + p.name + ', ' + fmtTime(s.duration) + ' long, drawn the way the app’s Wave view draws it.';
        el.undo.disabled = !state.undo.length;
        el.rollKind.textContent = KINDS[state.kind];
        el.kinds.forEach((b) => {
            const on = b.getAttribute('data-kind') === state.kind;
            b.classList.toggle('is-current', on);
            if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
        });
    }

    /* ---------- the screen -------------------------------------- */

    const C = {
        screen: '#151614', line: '#2B2C29', dim: '#8D8E86', phosphor: '232, 233, 225',
        traces: ['#6D9BFF', '#F070C8', '#F2B23C'], live: '#4BDB8A'
    };
    let cssW = 0, cssH = 0, dpr = 1;

    function sizeCanvas() {
        const r = el.scope.getBoundingClientRect();
        cssW = Math.max(1, Math.round(r.width));
        cssH = Math.max(1, Math.round(r.height));
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        el.canvas.width = Math.round(cssW * dpr);
        el.canvas.height = Math.round(cssH * dpr);
    }

    const ease = (t) => 1 - Math.pow(1 - t, 3);
    function mixView(a, b, t) {
        if (!a || t >= 1) return b;
        const lerpArr = (x, y) => {
            const out = new Float32Array(y.length);
            for (let i = 0; i < y.length; i++) out[i] = (x ? x[i] : 0) + (y[i] - (x ? x[i] : 0)) * t;
            return out;
        };
        const env = b.env.map((e, i) => {
            const from = a.env[i];
            if (!e && !from) return null;
            if (!e) return lerpArr(from, new Float32Array(from.length));
            return lerpArr(from, e);
        });
        return { minV: lerpArr(a.minV, b.minV), maxV: lerpArr(a.maxV, b.maxV), rmsV: lerpArr(a.rmsV, b.rmsV), env, duration: b.duration };
    }

    function band(top, bottom, amp, mid, mirror) {
        const n = top.length;
        const path = new Path2D();
        for (let i = 0; i < n; i++) {
            const x = i / (n - 1) * cssW, y = mid - top[i] * amp;
            if (i === 0) path.moveTo(x, y); else path.lineTo(x, y);
        }
        for (let i = n - 1; i >= 0; i--) {
            const v = mirror ? -top[i] : bottom[i];
            path.lineTo(i / (n - 1) * cssW, mid - v * amp);
        }
        path.closePath();
        return path;
    }

    function draw(v, progress) {
        const g = g2;
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.fillStyle = C.screen;
        g.fillRect(0, 0, cssW, cssH);
        const mid = cssH / 2, amp = mid * 0.86;

        // grid: the centre line and a tick per step, labelled like the app
        g.strokeStyle = C.line;
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(0, Math.round(mid) + 0.5);
        g.lineTo(cssW, Math.round(mid) + 0.5);
        const steps = [0.005, 0.01, 0.02, 0.05, 0.1, 0.25, 0.5, 1, 2, 5];
        let step = steps[steps.length - 1];
        for (const s of steps) { if (v.duration / s <= 5) { step = s; break; } }
        const ticks = [];
        for (let t = step; t < v.duration - 1e-9; t += step) {
            const x = Math.round(t / v.duration * cssW) + 0.5;
            g.moveTo(x, 0);
            g.lineTo(x, cssH);
            ticks.push([x, step < 1 ? Math.round(t * 1000) + ' ms' : (t % 1 === 0 ? t.toFixed(0) : t.toFixed(1)) + ' s']);
        }
        g.stroke();
        g.font = '500 11px "IBM Plex Mono", ui-monospace, monospace';
        g.fillStyle = C.dim;
        g.textBaseline = 'bottom';
        ticks.forEach(([x, label]) => { if (x + g.measureText(label).width + 6 < cssW) g.fillText(label, x + 4, cssH - 5); });

        // the mix: a grey body with a brighter loudness core
        const body = band(v.maxV, v.minV, amp, mid, false);
        g.fillStyle = 'rgba(' + C.phosphor + ', 0.28)';
        g.fill(body);
        g.save();
        g.clip(body);
        g.fillStyle = 'rgba(' + C.phosphor + ', 0.8)';
        g.fill(band(v.rmsV, v.rmsV, amp, mid, true));
        g.restore();

        // each layer's envelope in its own hue
        v.env.forEach((e, li) => {
            if (!e) return;
            const top = new Path2D(), bot = new Path2D();
            for (let i = 0; i < e.length; i++) {
                const x = i / (e.length - 1) * cssW, val = Math.min(e[i], 1.1);
                if (i === 0) { top.moveTo(x, mid - val * amp); bot.moveTo(x, mid + val * amp); } else { top.lineTo(x, mid - val * amp); bot.lineTo(x, mid + val * amp); }
            }
            g.lineWidth = 1.5;
            g.lineJoin = 'round';
            g.strokeStyle = C.traces[li];
            g.globalAlpha = 1;
            g.stroke(top);
            g.globalAlpha = 0.45;
            g.stroke(bot);
            g.globalAlpha = 1;
        });

        if (progress >= 0) {
            const x = progress * cssW;
            g.fillStyle = 'rgba(21, 22, 20, 0.4)';
            g.fillRect(x, 0, cssW - x, cssH);
            g.strokeStyle = C.live;
            g.lineWidth = 1.5;
            g.beginPath();
            g.moveTo(x, 0);
            g.lineTo(x, cssH);
            g.stroke();
        }
    }

    let raf = 0;
    function frame() {
        raf = 0;
        const now = performance.now();
        let t = 1;
        if (state.from && !reduced()) t = Math.min(1, (now - state.morphAt) / 320);
        const v = mixView(state.from, state.view, ease(t));
        let progress = -1;
        if (audio.playing && audio.ctx && !reduced()) {
            progress = (audio.ctx.currentTime - audio.t0) / audio.dur;
            if (progress < 0) progress = 0;
            if (progress > 1) progress = -1;
        }
        draw(v, progress);
        if (t < 1 || (audio.playing && !reduced())) schedule();
        else state.from = null;
    }
    const schedule = () => { if (!raf) raf = requestAnimationFrame(frame); };

    function setSound(p, opts) {
        const o = opts || {};
        const now = performance.now();
        // Morph from whatever the screen shows right now, even mid-morph.
        let shown = state.view;
        if (state.from && shown) shown = mixView(state.from, shown, ease(Math.min(1, (now - state.morphAt) / 320)));
        state.patch = p;
        state.sound = render(p, SR);
        state.view = waveView(state.sound);
        state.from = shown && !o.instant && !reduced() ? shown : null;
        state.morphAt = now;
        updateReadouts(o.sub);
        schedule();
    }

    /* ---------- sound ------------------------------------------- */

    const audio = { ctx: null, master: null, src: null, playing: false, t0: 0, dur: 0 };

    function ensureAudio() {
        if (!audio.ctx) {
            const AC = window.AudioContext || window.webkitAudioContext;
            if (!AC) return null;
            try { audio.ctx = new AC(); } catch (e) { return null; }
            audio.master = audio.ctx.createGain();
            audio.master.gain.value = 0.5;
            audio.master.connect(audio.ctx.destination);
        }
        if (audio.ctx.state === 'suspended' && audio.ctx.resume) audio.ctx.resume();
        return audio.ctx;
    }

    function setPlaying(on) {
        audio.playing = on;
        unit.setAttribute('data-state', on ? 'playing' : 'idle');
        el.playLabel.textContent = on ? 'Stop' : 'Play';
        el.play.setAttribute('aria-label', on ? 'Stop' : 'Play ' + state.patch.name);
        el.status.textContent = on ? 'Playing' : (audio.ctx ? 'Ready' : 'Sound starts when you press a key');
    }

    function stop() {
        if (audio.src) {
            const s = audio.src;
            audio.src = null;
            try { s.onended = null; s.stop(); } catch (e) { /* already stopped */ }
        }
        setPlaying(false);
        schedule();
    }

    function play() {
        const ctx = ensureAudio();
        if (!ctx) { el.status.textContent = 'This browser has no Web Audio'; return; }
        stop();
        const s = state.sound;
        const buf = ctx.createBuffer(2, s.len, s.sr);
        if (buf.copyToChannel) { buf.copyToChannel(s.L, 0); buf.copyToChannel(s.R, 1); } else { buf.getChannelData(0).set(s.L); buf.getChannelData(1).set(s.R); }
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(audio.master);
        src.onended = () => { if (audio.src === src) { audio.src = null; setPlaying(false); schedule(); } };
        audio.t0 = ctx.currentTime + 0.03;
        audio.dur = s.duration;
        audio.src = src;
        src.start(audio.t0);
        setPlaying(true);
        schedule();
    }

    /* ---------- the keys ---------------------------------------- */

    function pushUndo() {
        state.undo.push(copyPatch(state.patch));
        if (state.undo.length > 60) state.undo.shift();
    }

    function roll(kind) {
        state.kind = kind;
        pushUndo();
        setSound(generate(kind, Math.random), { sub: 'Rolled, not saved' });
        play();
        const m = state.patch.l[0];
        announce(state.patch.name + ': ' + WAVES[Math.round(m.wave)] + ', ' + fmtTime(state.sound.duration) + '.');
    }

    function doMutate() {
        pushUndo();
        setSound(mutate(state.patch, 0.5, Math.random), { sub: 'Mutated, not saved' });
        play();
        announce(state.patch.name + ' mutated: ' + fmtTime(state.sound.duration) + '.');
    }

    function doUndo() {
        const p = state.undo.pop();
        if (!p) return;
        setSound(p, { sub: 'Undone' });
        play();
        announce('Back to ' + p.name + '.');
    }

    function togglePlay() {
        if (audio.playing) stop(); else play();
    }

    unit.addEventListener('click', (e) => {
        const b = e.target.closest && e.target.closest('button');
        if (!b || b.disabled || !unit.contains(b)) return;
        const kind = b.getAttribute('data-kind');
        if (kind) { roll(kind); return; }
        switch (b.getAttribute('data-act')) {
            case 'roll': roll(state.kind); break;
            case 'play': togglePlay(); break;
            case 'mutate': doMutate(); break;
            case 'undo': doUndo(); break;
        }
    });

    unit.addEventListener('keydown', (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
        if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
        const k = (e.key || '').toLowerCase();
        const act = { r: () => roll(state.kind), m: doMutate, p: togglePlay, u: doUndo }[k];
        if (!act) return;
        e.preventDefault();
        act();
    });

    // Copy recipe: the clipboard when allowed, else the code is selected for copying by hand.
    let copyTimer = 0;
    el.copy.addEventListener('click', () => {
        const text = el.recipe.value;
        const done = (ok) => {
            el.copyLabel.textContent = ok ? 'Copied' : 'Selected';
            clearTimeout(copyTimer);
            copyTimer = setTimeout(() => { el.copyLabel.textContent = 'Copy'; }, 1800);
            announce(ok ? 'Recipe copied. In SFX Forge, open the menu and choose Paste recipe.' : 'Recipe selected. Copy it with your keyboard or the context menu.');
        };
        const select = () => { el.recipe.focus(); el.recipe.select(); done(false); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => done(true), select);
        else select();
    });
    el.recipe.addEventListener('focus', () => el.recipe.select());

    /* ---------- start ------------------------------------------- */

    sizeCanvas();
    state.sound = render(state.patch, SR);
    state.view = waveView(state.sound);
    updateReadouts();
    unit.querySelectorAll('button[disabled]').forEach((b) => { if (b !== el.undo) b.disabled = false; });
    unit.classList.add('is-live');
    setPlaying(false);
    draw(state.view, -1);

    let resizeRaf = 0;
    const onResize = () => {
        cancelAnimationFrame(resizeRaf);
        resizeRaf = requestAnimationFrame(() => { sizeCanvas(); draw(mixView(null, state.view, 1), -1); schedule(); });
    };
    if ('ResizeObserver' in window) new ResizeObserver(onResize).observe(el.scope);
    else window.addEventListener('resize', onResize);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => schedule());
    document.addEventListener('visibilitychange', () => { if (document.hidden && audio.playing) stop(); });
})();
