/* Voice Warp — /apps/voice_warp/
   Dependency-free. One job: the "One take, nine voices" demo (#try), a
   small browser version of the app's Record tab.

     - The take is either a sample (a synthetic voice made right here by a
       little formant synthesizer, so no recording ships with the page) or
       a few seconds from the visitor's microphone, recorded only after they
       press Record, processed in this tab and never sent anywhere.
     - Each voice is rebuilt from that voice's settings in the app
       (assets/voices.json): pitch and timbre (formant) shifts by
       pitch-synchronous overlap-add, then the same kinds of filters, drive,
       ring modulation, comb, echo and reverb, rendered offline with Web
       Audio. The app's own engine is native code and runs live; this is the
       idea of it, not the engine.
     - "You vs Voice" is drawn like the app's TranslationScope: your level as
       a mirrored envelope with your pitch traced over it (log scale,
       60–900 Hz), the changed voice below in pink, the median pitch of each
       in Hz beside it.
   Without JavaScript the section shows a static picture of the sample take
   as Squirrel (drawn from this same code) and the controls stay disabled. */

/* dsp:start — pure functions, no DOM. _tools-free; the static picture in
   index.html was drawn from makeDSP(24000).synthSample() + analyse(). */
function makeDSP(SR) {
    'use strict';
    var HOP = Math.round(SR / 100); // 10 ms frames: 100 columns a second, like the app's scope

    function rng(seed) {
        var a = seed >>> 0;
        return function () {
            a = (a + 0x6D2B79F5) | 0;
            var t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    /* ---------- the sample take: "Hello, how are you? I sound like this." ---------- */

    // First three formants (Hz) of each sound, roughly an adult speaker.
    var F = {
        e: [580, 1800, 2600], o: [500, 900, 2400], U: [430, 1050, 2350], a: [760, 1300, 2500],
        A: [730, 1090, 2440], I: [400, 1950, 2550], u: [320, 900, 2250], l: [360, 1000, 2600],
        r: [460, 1200, 1650], j: [280, 2250, 2950], n: [260, 1450, 2500]
    };
    // [sound, ms, f0 from, f0 to]. _ pause, h breath into the next sound,
    // s hiss, c closure, b release burst.
    var PHRASE = [
        ['_', 180], ['h', 70], ['e', 95, 150, 170], ['l', 70, 170, 160], ['o', 120, 160, 140], ['U', 110, 140, 122], ['_', 150],
        ['h', 60], ['a', 120, 146, 150], ['U', 100, 150, 136], ['A', 110, 136, 128], ['r', 70, 128, 125], ['j', 60, 125, 134], ['u', 260, 134, 186], ['_', 380],
        ['a', 120, 156, 150], ['I', 110, 150, 140], ['s', 130], ['a', 110, 146, 140], ['U', 80, 140, 132], ['n', 70, 132, 128], ['c', 40],
        ['l', 60, 130, 136], ['a', 110, 140, 134], ['I', 90, 134, 128], ['c', 50], ['b', 20], ['n', 40, 124, 122], ['I', 110, 122, 112], ['s', 170], ['_', 250]
    ];

    function synthSample() {
        var rnd = rng(7);
        var segs = [], t = 0, i, k;
        for (i = 0; i < PHRASE.length; i++) {
            var p = PHRASE[i], len = Math.round(p[1] / 1000 * SR), ch = p[0];
            var s = { ch: ch, a: t, b: t + len, f0a: p[2] || 0, f0b: p[3] || 0, av: 0, asp: 0, fric: 0, F: null };
            if ('eoUaAIu'.indexOf(ch) >= 0) { s.av = 1; s.F = F[ch]; }
            else if ('lrj'.indexOf(ch) >= 0) { s.av = 0.6; s.F = F[ch]; }
            else if (ch === 'n') { s.av = 0.42; s.F = F.n; }
            else if (ch === 'h') { s.asp = 1; }
            else if (ch === 's') { s.fric = 1; }
            else if (ch === 'b') { s.fric = 0.7; s.asp = 0.6; }
            segs.push(s);
            t += len;
        }
        var N = t;
        // Breath takes the formants of the sound it leads into; silent stretches keep the last ones.
        for (i = segs.length - 1, k = null; i >= 0; i--) { if (segs[i].F) k = segs[i].F; else if (segs[i].ch === 'h') segs[i].F = k; }
        for (i = 0, k = F.e; i < segs.length; i++) { if (segs[i].F) k = segs[i].F; else segs[i].F = k; }
        // Pitch carries across unvoiced stretches so the glottal phase never jumps.
        for (i = 0, k = 150; i < segs.length; i++) { if (segs[i].f0a) k = segs[i].f0b; else { segs[i].f0a = k; segs[i].f0b = k; } }

        var out = new Float32Array(N);
        var CR = Math.max(16, Math.round(SR / 500)); // control rate: every 2 ms
        var aF = 1 - Math.exp(-CR / (SR * 0.022)), aA = 1 - Math.exp(-CR / (SR * 0.012)), aP = 1 - Math.exp(-CR / (SR * 0.03));
        var BW = [70, 95, 140, 200, 260];
        var fr = [500, 1500, 2500, 3400, 4300];
        var y1 = new Float64Array(5), y2 = new Float64Array(5), A = new Float64Array(5), B = new Float64Array(5), C = new Float64Array(5);
        var av = 0, asp = 0, fric = 0, f0 = 150, jit = 0, phase = 0, gPrev = 0;
        // hiss: one resonator at 5.6 kHz
        var hF = Math.min(5600, SR * 0.4), hBW = 1800;
        var hC = -Math.exp(-2 * Math.PI * hBW / SR), hB = 2 * Math.exp(-Math.PI * hBW / SR) * Math.cos(2 * Math.PI * hF / SR), hA = 1 - hB - hC;
        var h1 = 0, h2 = 0, seg = 0;
        for (var n = 0; n < N; n++) {
            if (n % CR === 0) {
                while (seg < segs.length - 1 && n >= segs[seg].b) seg++;
                var S = segs[seg], pos = (n - S.a) / Math.max(1, S.b - S.a);
                for (k = 0; k < 3; k++) fr[k] += aF * (S.F[k] - fr[k]);
                av += aA * (S.av - av);
                asp += aA * (S.asp - asp);
                fric += aA * (S.fric - fric);
                f0 += aP * (S.f0a + (S.f0b - S.f0a) * pos - f0);
                jit = jit * 0.96 + (rnd() - 0.5) * 0.006;
                for (k = 0; k < 5; k++) {
                    C[k] = -Math.exp(-2 * Math.PI * BW[k] / SR);
                    B[k] = 2 * Math.exp(-Math.PI * BW[k] / SR) * Math.cos(2 * Math.PI * fr[k] / SR);
                    A[k] = 1 - B[k] - C[k];
                }
            }
            // Glottal flow (raised-cosine pulse, open 40 %, closing 16 %); its derivative is the source.
            phase += f0 * (1 + jit) / SR;
            if (phase >= 1) phase -= 1;
            var g = phase < 0.4 ? 0.5 - 0.5 * Math.cos(Math.PI * phase / 0.4) : phase < 0.56 ? Math.cos(Math.PI / 2 * (phase - 0.4) / 0.16) : 0;
            var noise = rnd() * 2 - 1;
            var x = (g - gPrev) * av * 8 + noise * (asp * 0.085 + av * 0.0015);
            gPrev = g;
            for (k = 0; k < 5; k++) {
                var yk = A[k] * x + B[k] * y1[k] + C[k] * y2[k];
                y2[k] = y1[k]; y1[k] = yk; x = yk;
            }
            var hs = hA * noise * fric + hB * h1 + hC * h2;
            h2 = h1; h1 = hs;
            out[n] = x + hs * 0.05;
        }
        // DC block, then normalise.
        var prevX = 0, prevY = 0, peak = 0;
        for (n = 0; n < N; n++) {
            var yy = out[n] - prevX + 0.995 * prevY;
            prevX = out[n]; prevY = yy; out[n] = yy;
            if (Math.abs(yy) > peak) peak = Math.abs(yy);
        }
        var gain = peak > 0 ? 0.8 / peak : 1;
        for (n = 0; n < N; n++) out[n] *= gain;
        return out;
    }

    /* ---------- analysis: level and pitch per 10 ms frame ---------- */

    function levels(x) {
        var frames = Math.max(1, Math.ceil(x.length / HOP)), lv = new Float32Array(frames);
        for (var f = 0; f < frames; f++) {
            var s = 0, c = 0, end = Math.min(x.length, (f + 1) * HOP);
            for (var i = f * HOP; i < end; i++) { s += x[i] * x[i]; c++; }
            lv[f] = c ? Math.sqrt(s / c) : 0;
        }
        return lv;
    }

    function median(list) {
        if (!list.length) return 0;
        var v = list.slice().sort(function (a, b) { return a - b; });
        return v[v.length >> 1];
    }

    // YIN on a downsampled copy: difference function, cumulative mean
    // normalisation, first dip under 0.15, parabolic refinement.
    function analyse(x) {
        var lv = levels(x), frames = lv.length, maxLv = 0, f, i;
        for (f = 0; f < frames; f++) if (lv[f] > maxLv) maxLv = lv[f];
        var gate = Math.max(0.003, maxLv * 0.08);
        var ds = SR >= 32000 ? 4 : 2, dsr = SR / ds, m = Math.floor(x.length / ds), d = new Float32Array(m);
        for (i = 0; i < m; i++) { var s = 0; for (var j = 0; j < ds; j++) s += x[i * ds + j]; d[i] = s / ds; }
        var W = Math.round(dsr * 0.025), tMin = Math.floor(dsr / 900), tMax = Math.ceil(dsr / 60);
        var df = new Float32Array(tMax + 2), raw = new Float32Array(frames);
        for (f = 0; f < frames; f++) {
            if (lv[f] < gate) continue;
            var c0 = Math.round((f * HOP + HOP / 2) / ds) - (W >> 1);
            if (c0 < 0 || c0 + W + tMax + 2 >= m) continue;
            var run = 0, best = -1, tau;
            df[0] = 1;
            for (tau = 1; tau <= tMax + 1; tau++) {
                var sum = 0;
                for (var q = 0; q < W; q++) { var e = d[c0 + q] - d[c0 + q + tau]; sum += e * e; }
                run += sum;
                df[tau] = run > 0 ? sum * tau / run : 1;
            }
            for (tau = tMin; tau <= tMax; tau++) {
                if (df[tau] < 0.15) {
                    while (tau + 1 <= tMax && df[tau + 1] < df[tau]) tau++;
                    best = tau;
                    break;
                }
            }
            if (best < 0) {
                var mn = Infinity;
                for (tau = tMin; tau <= tMax; tau++) if (df[tau] < mn) { mn = df[tau]; best = tau; }
                if (mn > 0.3) continue;
            }
            var a = df[best - 1], b = df[best], cc = df[best + 1], den = a - 2 * b + cc;
            var shift = den !== 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (a - cc) / den)) : 0;
            var hz = dsr / (best + shift);
            if (hz >= 60 && hz <= 900) raw[f] = hz;
        }
        // Tidy: a median of three over voiced neighbours, and no lone voiced frames.
        var f0 = new Float32Array(frames), voiced = [];
        for (f = 0; f < frames; f++) {
            if (!raw[f]) continue;
            var nb = [raw[f]];
            if (f > 0 && raw[f - 1]) nb.push(raw[f - 1]);
            if (f + 1 < frames && raw[f + 1]) nb.push(raw[f + 1]);
            if (nb.length < 2) continue;
            f0[f] = median(nb);
            voiced.push(f0[f]);
        }
        return { x: x, lv: lv, f0: f0, hz: Math.round(median(voiced)) };
    }

    /* ---------- pitch and timbre: pitch-synchronous overlap-add ----------
       o.pitch and o.formant in semitones (the app's units), o.vib = [rate Hz,
       depth cents], o.robotHz holds every voiced period at one pitch. */
    function psola(x, f0, o) {
        var n = x.length, U = Math.round(SR * 0.005);
        var marks = [], per = [], t = 0;
        while (t < n) {
            var hz = f0[Math.min(f0.length - 1, Math.floor(t / HOP))];
            if (hz > 0) {
                var P = SR / hz, first = !per.length || !per[per.length - 1];
                var lo = Math.max(0, Math.floor(t - (first ? 0 : P * 0.3)));
                var hi = Math.min(n - 1, Math.ceil(t + (first ? P : P * 0.3)));
                var at = Math.round(t), mx = -Infinity;
                for (var i = lo; i <= hi; i++) if (x[i] > mx) { mx = x[i]; at = i; }
                if (marks.length && at <= marks[marks.length - 1]) at = marks[marks.length - 1] + Math.max(1, Math.round(P * 0.5));
                marks.push(at); per.push(P); t = at + P;
            } else {
                marks.push(Math.round(t)); per.push(0); t += U;
            }
        }
        var out = new Float32Array(n), ws = new Float32Array(n);
        var q = Math.pow(2, (o.formant || 0) / 12);
        var vib = o.vib || null;
        function ratioAt(s) {
            var st = (o.pitch || 0) + (vib ? vib[1] / 100 * Math.sin(2 * Math.PI * vib[0] * s / SR) : 0);
            return Math.pow(2, st / 12);
        }
        function read(p) {
            var i = Math.floor(p);
            if (i < 0 || i + 1 >= n) return 0;
            return x[i] + (x[i + 1] - x[i]) * (p - i);
        }
        var ts = 0, k = 0;
        while (ts < n) {
            while (k + 1 < marks.length && Math.abs(marks[k + 1] - ts) <= Math.abs(marks[k] - ts)) k++;
            var Pk = per[k], voicedK = Pk > 0;
            var centre = voicedK ? marks[k] : ts;
            var half = voicedK ? Math.max(8, Math.round(Pk / q)) : U;
            var o0 = Math.round(ts);
            for (var j = -half; j < half; j++) {
                var at2 = o0 + j;
                if (at2 < 0 || at2 >= n) continue;
                var w = 0.5 + 0.5 * Math.cos(Math.PI * j / half);
                out[at2] += w * read(centre + j * q);
                ws[at2] += w;
            }
            ts += voicedK ? SR / (o.robotHz || (SR / Pk) * ratioAt(ts)) : U;
        }
        for (var z = 0; z < n; z++) if (ws[z] > 1) out[z] /= ws[z];
        return out;
    }

    // Bit depth and sample-and-hold, like the app's crusher.
    function crush(x, bits, hold) {
        var qn = Math.pow(2, bits - 1), y = new Float32Array(x.length), v = 0;
        hold = Math.max(1, hold | 0);
        for (var i = 0; i < x.length; i++) { if (i % hold === 0) v = Math.round(x[i] * qn) / qn; y[i] = v; }
        return y;
    }

    return { SR: SR, HOP: HOP, rng: rng, synthSample: synthSample, analyse: analyse, levels: levels, median: median, psola: psola, crush: crush };
}
/* dsp:end */

(function () {
    'use strict';

    var root = document.documentElement;
    root.classList.add('vw-js');

    var rig = document.querySelector('.vw-rig');
    if (!rig) return;
    var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!OAC || !AC || !window.Float32Array || !window.Path2D) {
        rig.setAttribute('data-state', 'unsupported');
        var note = rig.querySelector('.vw-src-text');
        if (note) note.textContent = 'This browser can’t play the demo. The picture above is the sample take as Squirrel.';
        return;
    }

    // 24 kHz keeps the maths light; browsers that refuse it get 44.1 kHz.
    var RATE = 24000;
    try { new OAC(1, 1, RATE); } catch (e) { RATE = 44100; }
    var dsp = makeDSP(RATE), SR = dsp.SR, HOP = dsp.HOP;

    /* Nine of the app's voices, from assets/voices.json. ring = [Hz, mix],
       comb = [delay ms, feedback, mix], chorus = [delay ms, depth ms, rate Hz,
       feedback, mix], echo = [ms, feedback, mix], rev = [mix, size, damp],
       peak = [Hz, dB, Q], crush = [bits, hold]. */
    var VOICES = {
        normal: {},
        squirrel: { pitch: 9, formant: 9 },
        giant: { pitch: -9, formant: -5, lowShelf: 3, rev: [0.2, 0.75, 0.4] },
        trailer: { pitch: -4, formant: -1.5, lowShelf: 4, peak: [2500, 2, 1], rev: [0.18, 0.6, 0.5] },
        robot: { robotHz: 105, ring: [50, 0.15], comb: [4, 0.5, 0.25] },
        alien: { pitch: 4, formant: 3, vib: [7, 35], ring: [85, 0.45], chorus: [3, 1.5, 0.3, 0.6, 0.4] },
        monster: { pitch: -10, formant: -7, ring: [35, 0.3], drive: 0.35, lowShelf: 4 },
        phone: { hp: 400, lp: 3400, drive: 0.15, peak: [1800, 3, 1], crush: [12, 1] },
        canyon: { echo: [550, 0.55, 0.5], rev: [0.15, 0.7, 0.4] }
    };
    var MAX_REC = 5; // seconds

    var $ = function (s) { return rig.querySelector(s); };
    var el = {
        play: $('.vw-play'),
        emoji: $('.vw-take-emoji'),
        vname: $('.vw-vname'),
        vdesc: $('.vw-vdesc'),
        scrub: $('.vw-scrub canvas'),
        range: $('.vw-scrub input'),
        tNow: $('.vw-time-now'),
        tEnd: $('.vw-time-end'),
        scope: $('.vw-scope canvas'),
        youHz: $('.vw-hz-you'),
        voiceHz: $('.vw-hz-voice'),
        rec: $('.vw-rec'),
        recLabel: $('.vw-rec-label'),
        srcText: $('.vw-src-text'),
        back: $('.vw-use-sample'),
        tiles: rig.querySelectorAll('input[name="vw-voice"]'),
        live: document.getElementById('vw-live')
    };

    var state = {
        source: 'sample',
        voice: 'squirrel',
        takes: { sample: null, mine: null },
        cache: {},
        render: null,    // what is drawn and played: {take, voice, buffer, y, lv, hz, pitch, dur}
        playing: false,
        pos: 0,          // seconds into the render when paused
        startedAt: 0,
        node: null,
        recording: null,
        recLv: [],
        token: 0
    };
    var ctx = null;

    function announce(msg) {
        if (!el.live) return;
        el.live.textContent = '';
        setTimeout(function () { el.live.textContent = msg; }, 60);
    }

    function clock(s) {
        s = Math.max(0, Math.round(s));
        return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    }

    function tileFor(id) {
        for (var i = 0; i < el.tiles.length; i++) if (el.tiles[i].value === id) return el.tiles[i];
        return null;
    }

    /* ---------- rendering a voice ---------- */

    function shaper(c, amount) {
        var k = 1 + amount * 30, n = 1024, curve = new Float32Array(n), norm = Math.tanh(k);
        for (var i = 0; i < n; i++) { var x = i / (n - 1) * 2 - 1; curve[i] = Math.tanh(k * x) / norm; }
        var w = c.createWaveShaper();
        w.curve = curve;
        w.oversample = '2x';
        return w;
    }

    function impulse(c, size, damp) {
        var len = Math.round(SR * (0.3 + 2.2 * size)), b = c.createBuffer(1, len, SR), d = b.getChannelData(0);
        var r = dsp.rng(11), lp = 0;
        for (var i = 0; i < len; i++) {
            var t = i / len;
            var a = 0.12 + 0.8 * (1 - damp * t);
            lp += a * ((r() * 2 - 1) - lp);
            d[i] = lp * Math.pow(1 - t, 2 + 3 * (1 - size));
        }
        return b;
    }

    function tailFor(v) {
        var tail = 0.05;
        if (v.echo) tail = Math.max(tail, Math.min(2.4, v.echo[0] / 1000 * Math.log(0.02) / Math.log(v.echo[1])));
        if (v.rev) tail = Math.max(tail, 0.3 + 2.2 * v.rev[1]);
        if (v.comb || v.chorus) tail = Math.max(tail, 0.1);
        return tail;
    }

    function renderVoice(take, id) {
        var key = take.id + ':' + id;
        if (state.cache[key]) return Promise.resolve(state.cache[key]);
        var v = VOICES[id] || {};
        var y = take.x;
        if (v.pitch || v.formant || v.robotHz || v.vib) y = dsp.psola(y, take.f0, v);
        if (v.crush) y = dsp.crush(y, v.crush[0], Math.round(v.crush[1] * SR / 48000));
        var len = y.length + Math.round(tailFor(v) * SR);
        var c = new OAC(1, len, SR);
        var buf = c.createBuffer(1, y.length, SR);
        if (buf.copyToChannel) buf.copyToChannel(y, 0); else buf.getChannelData(0).set(y);
        var src = c.createBufferSource();
        src.buffer = buf;
        var node = src;
        function chain(n) { node.connect(n); node = n; return n; }
        function biquad(type, f, gain, Q) {
            var b = c.createBiquadFilter();
            b.type = type;
            b.frequency.value = f;
            if (gain != null) b.gain.value = gain;
            if (Q != null) b.Q.value = Q;
            return chain(b);
        }
        if (v.hp) biquad('highpass', v.hp, null, 0.707);
        if (v.lp) biquad('lowpass', v.lp, null, 0.707);
        if (v.lowShelf) biquad('lowshelf', 220, v.lowShelf);
        if (v.peak) biquad('peaking', v.peak[0], v.peak[1], v.peak[2]);
        if (v.drive) chain(shaper(c, v.drive));
        function mixInto(wetIn, mix, dryLevel) {
            // node → dry, node → wetIn … wetOut; returns a sum node
            var sum = c.createGain(), dry = c.createGain();
            dry.gain.value = dryLevel == null ? 1 : dryLevel;
            node.connect(dry); dry.connect(sum);
            node.connect(wetIn.input);
            var wet = c.createGain();
            wet.gain.value = mix;
            wetIn.output.connect(wet); wet.connect(sum);
            node = sum;
        }
        if (v.ring) {
            var m = c.createGain(), osc = c.createOscillator(), og = c.createGain();
            m.gain.value = 0;
            osc.frequency.value = v.ring[0];
            og.gain.value = 1;
            osc.connect(og); og.connect(m.gain);
            osc.start(0);
            mixInto({ input: m, output: m }, v.ring[1], 1 - v.ring[1]);
        }
        if (v.comb || v.chorus) {
            var cp = v.comb ? [v.comb[0], 0, 0, v.comb[1], v.comb[2]] : v.chorus;
            var dl = c.createDelay(0.1), fb = c.createGain();
            dl.delayTime.value = cp[0] / 1000;
            fb.gain.value = cp[3];
            dl.connect(fb); fb.connect(dl);
            if (cp[1] > 0) {
                var lfo = c.createOscillator(), lg = c.createGain();
                lfo.frequency.value = cp[2];
                lg.gain.value = cp[1] / 1000;
                lfo.connect(lg); lg.connect(dl.delayTime);
                lfo.start(0);
            }
            mixInto({ input: dl, output: dl }, cp[4], 1);
        }
        if (v.echo) {
            var ed = c.createDelay(2), ef = c.createGain();
            ed.delayTime.value = v.echo[0] / 1000;
            ef.gain.value = v.echo[1];
            ed.connect(ef); ef.connect(ed);
            mixInto({ input: ed, output: ed }, v.echo[2], 1);
        }
        if (v.rev) {
            var cv = c.createConvolver();
            cv.buffer = impulse(c, v.rev[1], v.rev[2]);
            mixInto({ input: cv, output: cv }, v.rev[0] * 1.6, 1);
        }
        node.connect(c.destination);
        src.start(0);

        function done(out) {
            var data = out.getChannelData(0), n = data.length, i;
            // Trim the silent end of the tail.
            var last = take.x.length;
            for (i = n - 1; i >= last; i--) if (Math.abs(data[i]) > 0.002) break;
            n = Math.min(data.length, Math.max(last, i + Math.round(0.05 * SR)));
            // Same loudness as the take, never clipping.
            var si = 0, so = 0, peak = 0;
            for (i = 0; i < take.x.length; i++) { si += take.x[i] * take.x[i]; so += data[i] * data[i]; }
            for (i = 0; i < n; i++) if (Math.abs(data[i]) > peak) peak = Math.abs(data[i]);
            var g = so > 0 ? Math.max(0.25, Math.min(4, Math.sqrt(si / so))) : 1;
            if (peak * g > 0.97) g = 0.97 / peak;
            var yOut = new Float32Array(n);
            for (i = 0; i < n; i++) yOut[i] = data[i] * g;
            // The pitch the voice is moved to, where the take is voiced.
            var lv = dsp.levels(yOut), pitch = new Float32Array(lv.length), list = [];
            for (i = 0; i < take.f0.length && i < pitch.length; i++) {
                var hz = take.f0[i];
                if (!hz) continue;
                if (v.robotHz) hz = v.robotHz;
                else if (v.pitch || v.vib) hz *= Math.pow(2, ((v.pitch || 0) + (v.vib ? v.vib[1] / 100 * Math.sin(2 * Math.PI * v.vib[0] * i * HOP / SR) : 0)) / 12);
                pitch[i] = hz;
                list.push(hz);
            }
            var r = { take: take, voice: id, y: yOut, lv: lv, pitch: pitch, hz: Math.round(dsp.median(list)), dur: n / SR, buffer: null };
            state.cache[key] = r;
            return r;
        }
        var p = c.startRendering();
        if (p && p.then) return p.then(done);
        return new Promise(function (resolve) { c.oncomplete = function (e) { resolve(done(e.renderedBuffer)); }; });
    }

    /* ---------- drawing ---------- */

    var COL = {
        well: '#0c0b0d', line: '#2a272c', you: '#8e878c', youLine: '#f4f0f2',
        voice: '#ec3f7b', voiceLine: '#ffffff', bar: '#47424a', head: '#ffffff'
    };

    function sizeCanvas(cv) {
        var dpr = Math.min(window.devicePixelRatio || 1, 2), w = cv.clientWidth, h = cv.clientHeight;
        if (!w || !h) return null;
        if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
            cv.width = Math.round(w * dpr);
            cv.height = Math.round(h * dpr);
        }
        var g = cv.getContext('2d');
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, w, h);
        return { g: g, w: w, h: h };
    }

    function position() {
        if (!state.render) return 0;
        if (state.playing && ctx) return Math.min(state.render.dur, ctx.currentTime - state.startedAt);
        return state.pos;
    }

    function drawScrub(p) {
        var s = sizeCanvas(el.scrub), r = state.render;
        if (!s || !r) return;
        var g = s.g, bars = Math.max(30, Math.min(90, Math.floor(s.w / 6))), gap = 2;
        var bw = (s.w - (bars - 1) * gap) / bars, per = r.y.length / bars, mid = s.h / 2;
        var px = r.dur ? p / r.dur * s.w : 0, peak = 0, peaks = [], i, j;
        for (i = 0; i < bars; i++) {
            var mx = 0, a = Math.floor(i * per), b = Math.floor((i + 1) * per);
            for (j = a; j < b; j += 4) { var av = Math.abs(r.y[j]); if (av > mx) mx = av; }
            peaks.push(mx);
            if (mx > peak) peak = mx;
        }
        for (i = 0; i < bars; i++) {
            var hh = Math.max(3, Math.sqrt(peak ? peaks[i] / peak : 0) * (s.h - 4));
            var x = i * (bw + gap);
            g.fillStyle = x + bw / 2 <= px ? COL.voice : COL.bar;
            roundRect(g, x, mid - hh / 2, bw, hh, Math.min(bw / 2, 2));
        }
        if (p > 0) {
            g.fillStyle = COL.head;
            g.fillRect(Math.min(s.w - 2, px), 0, 2, s.h);
        }
    }

    function roundRect(g, x, y, w, h, r) {
        g.beginPath();
        g.moveTo(x + r, y);
        g.arcTo(x + w, y, x + w, y + h, r);
        g.arcTo(x + w, y + h, x, y + h, r);
        g.arcTo(x, y + h, x, y, r);
        g.arcTo(x, y, x + w, y, r);
        g.closePath();
        g.fill();
    }

    var MIN_HZ = 60, MAX_HZ = 900;

    function drawScope(p) {
        var s = sizeCanvas(el.scope);
        if (!s) return;
        var g = s.g, left = s.w < 420 ? 64 : 76, right = s.w - 8, gapL = 6;
        var laneH = (s.h - 10 - gapL) / 2, top1 = 5, top2 = top1 + laneH + gapL;
        var r = state.render, rec = state.recording;
        var take = r ? r.take : null;
        var frames = r ? r.lv.length : Math.max(1, Math.round(MAX_REC * 100));
        var span = right - left, colW = span / Math.max(1, frames - 1);
        var px = r && r.dur ? left + p / r.dur * span : left;

        function lane(lv, f0, n, top, fill, line, norm) {
            var mid = top + laneH / 2;
            g.strokeStyle = COL.line;
            g.lineWidth = 1;
            g.beginPath(); g.moveTo(left, mid); g.lineTo(right, mid); g.stroke();
            if (!n) return;
            var path = new Path2D(), i, a;
            for (i = 0; i < n; i++) {
                a = Math.sqrt(Math.min(1, lv[i] / norm)) * laneH * 0.48;
                if (i === 0) path.moveTo(left, mid - a); else path.lineTo(left + i * colW, mid - a);
            }
            for (i = n - 1; i >= 0; i--) {
                a = Math.sqrt(Math.min(1, lv[i] / norm)) * laneH * 0.48;
                path.lineTo(left + i * colW, mid + a);
            }
            path.closePath();
            var trace = new Path2D(), on = false;
            for (i = 0; i < n; i++) {
                var hz = f0 ? f0[i] : 0;
                if (!hz) { on = false; continue; }
                var y = top + laneH - Math.log(Math.max(MIN_HZ, Math.min(MAX_HZ, hz)) / MIN_HZ) / Math.log(MAX_HZ / MIN_HZ) * laneH;
                if (on) trace.lineTo(left + i * colW, y); else { trace.moveTo(left + i * colW, y); on = true; }
            }
            // played part bright, the rest dimmer
            [[left, px, 1], [px, right, 0.42]].forEach(function (part) {
                if (part[1] - part[0] <= 0) return;
                g.save();
                g.beginPath(); g.rect(part[0], top, part[1] - part[0], laneH); g.clip();
                g.globalAlpha = 0.78 * part[2];
                g.fillStyle = fill; g.fill(path);
                g.globalAlpha = 0.92 * part[2];
                g.strokeStyle = line; g.lineWidth = 2; g.lineCap = 'round'; g.lineJoin = 'round';
                g.stroke(trace);
                g.restore();
            });
        }

        if (rec) {
            // While recording: the level so far, nothing below yet.
            var n = rec.lv.length, mx = 0.02;
            for (var i = 0; i < n; i++) if (rec.lv[i] > mx) mx = rec.lv[i];
            px = right;
            lane(rec.lv, null, n, top1, COL.you, COL.youLine, mx);
            lane([], null, 0, top2, COL.voice, COL.voiceLine, 1);
            return;
        }
        if (!r) return;
        var norm = 0.0001, k;
        for (k = 0; k < take.lv.length; k++) norm = Math.max(norm, take.lv[k]);
        for (k = 0; k < r.lv.length; k++) norm = Math.max(norm, r.lv[k]);
        lane(take.lv, take.f0, Math.min(take.lv.length, frames), top1, COL.you, COL.youLine, norm);
        lane(r.lv, r.pitch, r.lv.length, top2, COL.voice, COL.voiceLine, norm);
        if (p > 0) {
            g.fillStyle = 'rgba(255,255,255,0.75)';
            g.fillRect(Math.min(right - 1, px), 2, 1.5, s.h - 4);
        }
    }

    // The latest pitch of each lane, like the app: the median of the last 40
    // voiced columns before the playhead; the whole take when stopped.
    function updateHz(p) {
        var r = state.render;
        if (!r) return;
        var you = r.take.hz, voice = r.hz;
        if (p > 0) {
            var end = Math.min(r.take.f0.length, Math.floor(p * 100)), a = [], b = [];
            for (var i = Math.max(0, end - 40); i < end; i++) {
                if (r.take.f0[i]) a.push(r.take.f0[i]);
                if (r.pitch[i]) b.push(r.pitch[i]);
            }
            if (a.length > 3) you = Math.round(dsp.median(a));
            if (b.length > 3) voice = Math.round(dsp.median(b));
        }
        el.youHz.textContent = you ? you + ' Hz' : '';
        el.voiceHz.textContent = voice ? voice + ' Hz' : '';
    }

    function paint() {
        var p = position();
        drawScrub(p);
        drawScope(p);
        if (state.render && !state.recording) {
            updateHz(p);
            el.tNow.textContent = clock(p);
            el.tEnd.textContent = clock(state.render.dur);
            el.range.value = String(Math.round(state.render.dur ? p / state.render.dur * 1000 : 0));
            el.range.setAttribute('aria-valuetext', clock(p) + ' of ' + clock(state.render.dur));
        }
    }

    var raf = 0;
    function loop() {
        raf = 0;
        if (state.playing && state.render && position() >= state.render.dur - 0.005) {
            stop(true);
            return;
        }
        paint();
        if (state.playing || state.recording) raf = requestAnimationFrame(loop);
    }
    function kick() { if (!raf) raf = requestAnimationFrame(loop); }

    /* ---------- playback ---------- */

    function ensureCtx() {
        if (!ctx) ctx = new AC();
        if (ctx.state === 'suspended' && ctx.resume) ctx.resume();
        return ctx;
    }

    function bufferFor(r) {
        if (!r.buffer) {
            r.buffer = ctx.createBuffer(1, r.y.length, SR);
            if (r.buffer.copyToChannel) r.buffer.copyToChannel(r.y, 0); else r.buffer.getChannelData(0).set(r.y);
        }
        return r.buffer;
    }

    function startAt(offset) {
        if (!state.render || !ctx) return;
        if (state.node) { try { state.node.onended = null; state.node.stop(); } catch (e) { /* already stopped */ } }
        var n = ctx.createBufferSource();
        n.buffer = bufferFor(state.render);
        n.connect(ctx.destination);
        offset = Math.max(0, Math.min(offset, state.render.dur - 0.02));
        n.start(0, offset);
        state.node = n;
        state.startedAt = ctx.currentTime - offset;
        state.playing = true;
        setRig();
        kick();
    }

    function stop(ended) {
        if (state.node) { try { state.node.onended = null; state.node.stop(); } catch (e) { /* already stopped */ } }
        state.node = null;
        state.pos = ended ? 0 : position();
        state.playing = false;
        setRig();
        paint();
    }

    function voiceName() {
        var t = tileFor(state.voice);
        return t ? t.getAttribute('data-name') : '';
    }

    function setRig() {
        var busy = state.recording ? 'recording' : state.playing ? 'playing' : 'idle';
        rig.setAttribute('data-state', busy);
        var name = voiceName();
        el.play.setAttribute('aria-label', (state.playing ? 'Pause' : 'Play') + ' the take as ' + name);
        el.play.disabled = !!state.recording || !state.render;
        el.range.disabled = !!state.recording || !state.render;
        for (var i = 0; i < el.tiles.length; i++) el.tiles[i].disabled = !!state.recording;
    }

    function showVoice() {
        var t = tileFor(state.voice);
        if (!t) return;
        el.emoji.textContent = t.getAttribute('data-emoji');
        el.vname.textContent = t.getAttribute('data-name');
        el.vdesc.textContent = t.getAttribute('data-desc');
    }

    // Choose a voice (and/or a take); render it, then play from the same
    // moment if it was playing, from the start if asked to.
    function select(opts) {
        var take = state.takes[state.source];
        if (!take) return Promise.resolve();
        var token = ++state.token;
        var wasPlaying = state.playing, at = position();
        showVoice();
        rig.classList.add('is-rendering');
        return renderVoice(take, state.voice).then(function (r) {
            if (token !== state.token) return;
            rig.classList.remove('is-rendering');
            // The canvases take over from the static picture once there is something to draw.
            rig.classList.add('is-ready');
            state.render = r;
            if (opts && opts.play && ctx) {
                startAt(wasPlaying ? at : 0);
                announce('Playing as ' + voiceName() + ': ' + (r.take.hz ? r.take.hz + ' Hz becomes ' + r.hz + ' Hz.' : ''));
            } else {
                state.pos = Math.min(state.pos, r.dur);
                setRig();
                paint();
            }
        }).catch(function () {
            rig.classList.remove('is-rendering');
            announce('That voice could not be made in this browser.');
        });
    }

    /* ---------- your own take ---------- */

    function setSourceText(msg) { el.srcText.textContent = msg; }

    function sampleText() {
        setSourceText('Sample take: a synthetic voice made by this page.');
        el.back.hidden = true;
    }

    function mineText(take) {
        setSourceText('Your take, ' + clock(take.x.length / SR) + ' long: it stays in this tab.');
        el.back.hidden = false;
    }

    function useSample() {
        if (state.recording) return;
        if (state.playing) stop(false);
        state.source = 'sample';
        state.pos = 0;
        sampleText();
        select({ play: false });
    }

    function resampleTo(buffer) {
        // Mono, at the demo's rate.
        var len = Math.max(1, Math.round(buffer.duration * SR));
        var c = new OAC(1, len, SR), s = c.createBufferSource();
        s.buffer = buffer;
        s.connect(c.destination);
        s.start(0);
        var p = c.startRendering();
        if (p && p.then) return p;
        return new Promise(function (res) { c.oncomplete = function (e) { res(e.renderedBuffer); }; });
    }

    function tidy(x) {
        // Trim the quiet ends, fade in and out, bring the peak up.
        var lv = dsp.levels(x), mx = 0, i;
        for (i = 0; i < lv.length; i++) if (lv[i] > mx) mx = lv[i];
        var gate = mx * 0.06, a = 0, b = lv.length - 1;
        while (a < b && lv[a] < gate) a++;
        while (b > a && lv[b] < gate) b--;
        var from = Math.max(0, (a - 8) * HOP), to = Math.min(x.length, (b + 12) * HOP);
        var y = x.slice(from, to), peak = 0, fade = Math.round(SR * 0.01);
        for (i = 0; i < y.length; i++) if (Math.abs(y[i]) > peak) peak = Math.abs(y[i]);
        var g = peak > 0 ? Math.min(12, 0.85 / peak) : 1;
        for (i = 0; i < y.length; i++) {
            var f = Math.min(1, i / fade, (y.length - 1 - i) / fade);
            y[i] *= g * f;
        }
        return { x: y, voicedFrames: b - a, peak: peak };
    }

    function recordStart() {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
            setSourceText('This browser can’t record here. The sample take still works.');
            return;
        }
        ensureCtx();
        if (state.playing) stop(false);
        el.rec.disabled = true;
        setSourceText('Waiting for the microphone…');
        navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).then(function (stream) {
            var chunks = [], rec;
            try { rec = new MediaRecorder(stream); } catch (e) { stream.getTracks().forEach(function (t) { t.stop(); }); throw e; }
            var srcNode = ctx.createMediaStreamSource(stream), an = ctx.createAnalyser();
            an.fftSize = 2048;
            srcNode.connect(an); // to the analyser only: nothing is played back while recording
            var buf = new Float32Array(an.fftSize), started = performance.now(), lastCol = 0;
            var R = state.recording = { lv: [], stream: stream, rec: rec, timer: 0, an: an, src: srcNode };
            rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
            rec.onstop = function () { finishRecording(chunks, rec.mimeType); };
            rec.start();
            // level columns at 100 a second for the You lane
            R.timer = setInterval(function () {
                var el2 = (performance.now() - started) / 1000;
                if (an.getFloatTimeDomainData) an.getFloatTimeDomainData(buf);
                var s = 0;
                for (var i = 0; i < buf.length; i++) s += buf[i] * buf[i];
                var rms = Math.sqrt(s / buf.length), cols = Math.min(MAX_REC * 100, Math.round(el2 * 100));
                while (lastCol < cols) { R.lv.push(rms); lastCol++; }
                el.recLabel.textContent = 'Stop';
                setSourceText('Recording ' + clock(el2) + ' of ' + clock(MAX_REC) + '. Say something silly.');
                if (el2 >= MAX_REC) recordStop();
            }, 40);
            el.rec.disabled = false;
            el.rec.setAttribute('aria-label', 'Stop recording');
            el.recLabel.textContent = 'Stop';
            setRig();
            announce('Recording. Up to five seconds.');
            kick();
        }).catch(function (err) {
            el.rec.disabled = false;
            state.recording = null;
            setRig();
            var denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
            setSourceText(denied
                ? 'No microphone access, so nothing was recorded. You can allow it in the browser’s site settings, or keep playing the sample.'
                : 'No microphone was found. The sample take still works.');
            announce(el.srcText.textContent);
        });
    }

    function recordStop() {
        var R = state.recording;
        if (!R || R.stopping) return;
        R.stopping = true;
        clearInterval(R.timer);
        try { R.rec.stop(); } catch (e) { finishRecording([], ''); }
        R.stream.getTracks().forEach(function (t) { t.stop(); });
        try { R.src.disconnect(); } catch (e) { /* gone */ }
        el.rec.disabled = true;
        setSourceText('Making your take…');
    }

    function finishRecording(chunks, type) {
        var fail = function (msg) {
            state.recording = null;
            el.rec.disabled = false;
            el.rec.setAttribute('aria-label', 'Record your voice, up to five seconds');
            el.recLabel.textContent = 'Record';
            setSourceText(msg);
            announce(msg);
            setRig();
            paint();
        };
        if (!chunks.length) { fail('Nothing came through from the microphone. Try again, or keep playing the sample.'); return; }
        var blob = new Blob(chunks, { type: type || 'audio/webm' });
        blob.arrayBuffer().then(function (ab) {
            return new Promise(function (res, rej) {
                var p = ctx.decodeAudioData(ab, res, rej);
                if (p && p.then) p.then(res, rej);
            });
        }).then(resampleTo).then(function (b) {
            var t = tidy(b.getChannelData(0).slice());
            if (t.peak < 0.004 || t.voicedFrames < 40) {
                fail('Too short to keep. Say a few words, then stop.');
                return;
            }
            var a = dsp.analyse(t.x);
            a.id = 'mine' + Date.now();
            // A new take replaces the old one, and its renders.
            state.cache = {};
            state.takes.mine = a;
            state.source = 'mine';
            state.recording = null;
            state.pos = 0;
            el.rec.disabled = false;
            el.rec.setAttribute('aria-label', 'Record again, up to five seconds');
            el.recLabel.textContent = 'Again';
            mineText(a);
            setRig();
            select({ play: true });
        }).catch(function () {
            fail('This browser couldn’t read the recording. The sample take still works.');
        });
    }

    /* ---------- wiring ---------- */

    function wire() {
        el.play.addEventListener('click', function () {
            if (!state.render) return;
            ensureCtx();
            if (state.playing) { stop(false); announce('Paused.'); }
            else {
                startAt(state.pos >= state.render.dur - 0.05 ? 0 : state.pos);
                announce('Playing as ' + voiceName() + '.');
            }
        });
        rig.addEventListener('change', function (e) {
            var t = e.target;
            if (t.name !== 'vw-voice' || !t.checked) return;
            state.voice = t.value;
            ensureCtx();
            select({ play: true });
        });
        // Clicking the voice that is already chosen plays it again, like tapping a tile in the app.
        rig.addEventListener('click', function (e) {
            var label = e.target.closest ? e.target.closest('.vw-tile') : null;
            if (!label) return;
            var input = label.querySelector('input');
            if (input && input.checked && input.value === state.voice && !state.playing && state.render && !state.recording && e.detail > 0) {
                ensureCtx();
                startAt(0);
            }
        });
        el.range.addEventListener('input', function () {
            if (!state.render) return;
            var at = (+el.range.value / 1000) * state.render.dur;
            if (state.playing) startAt(at); else { state.pos = at; paint(); }
        });
        el.rec.addEventListener('click', function () {
            if (state.recording) recordStop(); else recordStart();
        });
        el.back.addEventListener('click', useSample);
        var redraw = function () { paint(); };
        if ('ResizeObserver' in window) new ResizeObserver(redraw).observe(rig);
        else window.addEventListener('resize', redraw);
    }

    function init() {
        var x = dsp.synthSample();
        var a = dsp.analyse(x);
        a.id = 'sample';
        state.takes.sample = a;
        var checked = rig.querySelector('input[name="vw-voice"]:checked');
        if (checked) state.voice = checked.value;
        wire();
        sampleText();
        el.rec.disabled = false;
        select({ play: false });
    }

    // The synthesizer and the first render are quick, but not needed before the page paints.
    if ('IntersectionObserver' in window) {
        var io = new IntersectionObserver(function (entries) {
            if (!entries.some(function (e) { return e.isIntersecting; })) return;
            io.disconnect();
            init();
        }, { rootMargin: '600px 0px' });
        io.observe(rig);
    } else {
        init();
    }
})();
