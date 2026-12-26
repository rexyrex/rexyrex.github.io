/* Drum Room, /apps/drum_room/: the playable kit.
   stage.js (made by tool/site/kit.py in the app's repository) says where every
   drum is, how its head is divided and which recording each part makes. */
(function () {
    'use strict';
    var data = window.DRUM_ROOM_STAGE, stage = document.querySelector('[data-stage]');
    if (!data || !stage || !window.AudioContext) return;

    var BASE = '/apps/drum_room/', TAU = Math.PI * 2, NS = 'http://www.w3.org/2000/svg';
    var hang = stage.querySelector('[data-hang]'), marks = stage.querySelector('[data-marks]');
    var last = document.querySelector('[data-last]'), beatButton = document.querySelector('[data-beat]'), hintsButton = document.querySelector('[data-hints]');
    var narrow = matchMedia('(max-width: 699.98px)'), still = matchMedia('(prefers-reduced-motion: reduce)');
    var KEYS = { ' ': 'kick', s: 'snare', a: 'hat', q: 'hat:1', d: 'tom1', f: 'tom2', g: 'floor', w: 'crash', r: 'crash2', j: 'ride', k: 'ride:1', e: 'extra' };
    var CYMBAL = { hat: 1, crash: 1, crash2: 1, ride: 1, extra: 1 };
    var drums = {}, order = [], names = null, shown;

    /* ---------- Sound ------------------------------------------ */

    var audio = null, out = null, files = {}, buffers = {}, ringing = {};

    function fetchAll() {
        Object.keys(data.sounds).forEach(function (role) {
            data.sounds[role].forEach(function (s) {
                files[s.f] = files[s.f] || fetch(BASE + 'snd/' + s.f + '.m4a').then(function (r) { return r.ok ? r.arrayBuffer() : Promise.reject(r.status); });
                files[s.f].catch(function () { delete files[s.f]; });
            });
        });
    }

    function wake() {
        if (!audio) {
            audio = new AudioContext({ latencyHint: 'interactive' });
            var limit = audio.createDynamicsCompressor();
            limit.threshold.value = -6; limit.ratio.value = 8; limit.attack.value = 0.002; limit.release.value = 0.12;
            out = audio.createGain(); out.gain.value = 1.1;
            out.connect(limit); limit.connect(audio.destination);
            fetchAll();
        }
        if (audio.state !== 'running') audio.resume();
    }

    function buffer(name) {
        if (!buffers[name]) {
            if (!files[name]) fetchAll();
            buffers[name] = files[name].then(function (bytes) { return audio.decodeAudioData(bytes.slice(0)); });
            buffers[name].catch(function () { delete buffers[name]; });
        }
        return buffers[name];
    }

    function choke(role, at, seconds) {
        (ringing[role] || []).forEach(function (v) {
            v.gain.gain.cancelScheduledValues(at);
            v.gain.gain.setTargetAtTime(0, at, seconds / 3);
            v.source.stop(at + seconds * 2);
        });
        ringing[role] = [];
    }

    function sound(role, part, strength, when) {
        wake();
        var s = data.sounds[role][part], asked = performance.now();
        buffer(s.f).then(function (b) {
            // A sound that arrives long after the finger is worse than none.
            if (!when && performance.now() - asked > 1500) return;
            var at = when || audio.currentTime, v = { source: audio.createBufferSource(), gain: audio.createGain() };
            if (role === 'hat') choke('hat', at, 0.03);
            v.source.buffer = b;
            v.gain.gain.value = Math.pow(strength, 1.5);
            v.source.connect(v.gain); v.gain.connect(out);
            v.source.start(at);
            (ringing[role] = (ringing[role] || []).slice(-5)).push(v);
        }, function () {});
    }

    /* ---------- Drawing the stage ------------------------------- */

    function el(name, attributes, parent) {
        var e = document.createElementNS(NS, name);
        for (var k in attributes) e.setAttribute(k, attributes[k]);
        parent.appendChild(e);
        return e;
    }

    // From the head's unit circle to the picture, in its pixels.
    function place(d, u, v) {
        var c = Math.cos(d.t), s = Math.sin(d.t), rx = d.rx / 100 * shown.w, ry = d.ry / 100 * shown.h;
        return [d.x / 100 * shown.w + u * rx * c - v * ry * s, d.y / 100 * shown.h + u * rx * s + v * ry * c];
    }

    function edge(d, angle) {
        var hx = d.hub[0], hy = d.hub[1], c = Math.cos(angle), s = Math.sin(angle), b = hx * c + hy * s;
        var r = -b + Math.sqrt(b * b - (hx * hx + hy * hy) + 1);
        return [hx + r * c, hy + r * s];
    }

    // Part 0 runs from the last cut round to the first.
    function slice(d, n) {
        var from = d.cuts[(n + d.cuts.length - 1) % d.cuts.length], sweep = ((d.cuts[n] - from) % TAU + TAU) % TAU, points = [d.hub];
        for (var i = 0; i <= 24; i++) points.push(edge(d, from + sweep * i / 24));
        var middle = edge(d, from + sweep / 2);
        return {
            path: 'M' + points.map(function (p) { var q = place(d, p[0], p[1]); return q[0].toFixed(1) + ' ' + q[1].toFixed(1); }).join('L') + 'Z',
            label: place(d, d.hub[0] + (middle[0] - d.hub[0]) * 0.6, d.hub[1] + (middle[1] - d.hub[1]) * 0.6)
        };
    }

    function draw() {
        shown = data.stages[narrow.matches ? 'tall' : 'wide'];
        marks.setAttribute('viewBox', '0 0 ' + shown.w + ' ' + shown.h);
        marks.textContent = ''; hang.textContent = '';
        if (names) names.remove();
        names = document.createElement('div');
        names.className = 'dr-names'; names.setAttribute('aria-hidden', 'true');
        names.hidden = hintsButton.getAttribute('aria-pressed') !== 'true';
        stage.appendChild(names);
        drums = {}; order = [];
        shown.drums.forEach(function (d) {
            var item = { d: d, role: d.role, slices: [], swing: null };
            if (d.pic) {
                var img = new Image();
                img.src = BASE + 'img/kit/' + d.role + '.webp'; img.alt = ''; img.draggable = false;
                img.style.cssText = 'left:' + d.pic[0] + '%;top:' + d.pic[1] + '%;width:' + d.pic[2] + '%;height:' + d.pic[3] + '%;transform-origin:' + d.pivot[0] + '% ' + d.pivot[1] + '%';
                hang.appendChild(img); item.swing = img;
            }
            var shape = { cx: d.x / 100 * shown.w, cy: d.y / 100 * shown.h, rx: d.rx / 100 * shown.w, ry: d.ry / 100 * shown.h };
            shape.transform = 'rotate(' + d.t * 360 / TAU + ' ' + shape.cx + ' ' + shape.cy + ')';
            item.glow = el('ellipse', Object.assign({ 'class': 'glow' }, shape), marks);
            data.sounds[d.role].forEach(function (s, n) {
                var at;
                if (d.cuts) {
                    var cut = slice(d, n); at = cut.label;
                    item.slices.push(el('path', { 'class': 'slice', d: cut.path }, marks));
                } else at = place(d, 0, 0);
                var tag = document.createElement('span');
                tag.textContent = s.name.indexOf(', ') < 0 ? s.name : s.name.split(', ')[1].replace(/^./, function (c) { return c.toUpperCase(); });
                tag.style.left = at[0] / shown.w * 100 + '%'; tag.style.top = at[1] / shown.h * 100 + '%';
                names.appendChild(tag);
            });
            el('ellipse', Object.assign({ 'class': 'hit', 'data-drum': d.role }, shape), marks);
            drums[d.role] = item; order.push(item);
        });
    }

    /* ---------- Playing ----------------------------------------- */

    function show(role, part, strength) {
        var item = drums[role], lit = item.slices[part];
        last.textContent = data.sounds[role][part].name;
        if (lit) {
            lit.classList.add('is-lit');
            setTimeout(function () { lit.classList.remove('is-lit'); }, 110);
        }
        item.glow.animate([{ opacity: 0.95 * strength }, { opacity: 0 }], { duration: 260, easing: 'ease-out' });
        if (item.swing && !still.matches) {
            var tilt = 2.6 * strength * (role === 'hat' ? 0.35 : 1), frames = [];
            for (var i = 0; i <= 16; i++) frames.push({ transform: 'rotate(' + (tilt * Math.sin(i * 1.45) * Math.exp(-i / 5)).toFixed(3) + 'deg) scaleY(' + (1 - 0.03 * strength * Math.cos(i * 1.1) * Math.exp(-i / 4)).toFixed(4) + ')' });
            item.swing.animate(frames, { duration: role === 'hat' ? 500 : 1300 });
        }
    }

    function strike(role, part, strength) {
        sound(role, part, strength);
        show(role, part, strength);
    }

    // The front-most drum under a point of the page, and which of its parts.
    function find(x, y) {
        var box = stage.getBoundingClientRect(), px = (x - box.left) / box.width * shown.w, py = (y - box.top) / box.height * shown.h;
        for (var i = order.length - 1; i >= 0; i--) {
            var d = order[i].d, dx = px - d.x / 100 * shown.w, dy = py - d.y / 100 * shown.h, c = Math.cos(d.t), s = Math.sin(d.t);
            var u = (dx * c + dy * s) / (d.rx / 100 * shown.w), v = (dy * c - dx * s) / (d.ry / 100 * shown.h), far = Math.hypot(u, v);
            if (far > 1.04) continue;
            var part = 0;
            if (d.cuts) {
                var turn = function (a) { return ((a - d.cuts[d.cuts.length - 1]) % TAU + TAU) % TAU; }, a = turn(Math.atan2(v - d.hub[1], u - d.hub[0]));
                while (part < d.cuts.length - 1 && a >= turn(d.cuts[part])) part++;
            }
            // As in the app: a drum is loudest in the middle, a crash anywhere.
            return { role: d.role, part: part, strength: CYMBAL[d.role] || part ? 0.95 : 1 - 0.5 * Math.pow(Math.min(far, 1), 1.5) };
        }
        return null;
    }

    var held = {};
    stage.addEventListener('pointerdown', function (e) {
        if (e.button > 0) return;
        var hit = find(e.clientX, e.clientY);
        if (!hit) return;
        e.preventDefault();
        strike(hit.role, hit.part, hit.strength);
        // Keep a finger on a cymbal and it stops.
        if (CYMBAL[hit.role]) held[e.pointerId] = setTimeout(function () { choke(hit.role, audio.currentTime, 0.12); }, 380);
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (name) {
        stage.addEventListener(name, function (e) { clearTimeout(held[e.pointerId]); });
    });
    // Safari lets sound start on the way up only.
    stage.addEventListener('touchend', function () { if (audio && audio.state !== 'running') audio.resume(); }, { passive: true });
    stage.addEventListener('contextmenu', function (e) { if (find(e.clientX, e.clientY)) e.preventDefault(); });

    addEventListener('keydown', function (e) {
        var key = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key], box = stage.getBoundingClientRect();
        if (!key || e.repeat || e.ctrlKey || e.metaKey || e.altKey || box.bottom < 80 || box.top > innerHeight - 80) return;
        if (e.target.closest && e.target.closest('input, textarea, select, button, a, summary, dialog, [contenteditable], [role="dialog"]')) return;
        e.preventDefault();
        key = key.split(':');
        strike(key[0], +key[1] || 0, 0.9);
    });

    /* ---------- A beat ------------------------------------------- */

    // Sixteen steps to a bar, four bars: hi-hat, snare, kick, and a fill to end on.
    var TEMPO = 96, STEP = 60 / TEMPO / 4, bars = [
        { hat: '8.6.8.6.8.6.8.6.', snare: '....9..2.2..9..2', kick: '9.....8.9.8.....' },
        { hat: '8.6.8.6.8.6.8.6.', snare: '....9..2.2..9..2', kick: '9.....8.9.8.....' },
        { hat: '8.6.8.6.8.6.8...', snare: '....9..2.2..9..2', kick: '9.....8.9.8.....', open: '..............7.' },
        { hat: '8.6.8.6.........', snare: '....9...97......', kick: '9.....8.........', tom1: '..........87....', tom2: '............8...', floor: '.............789' }
    ];
    bars[0].crash = '9...............';
    var beat = null;

    function schedule() {
        while (beat && beat.next < audio.currentTime + 0.14) {
            var bar = bars[Math.floor(beat.step / 16) % 4], n = beat.step % 16;
            for (var line in bar) {
                var level = +bar[line][n] || 0, role = line === 'open' ? 'hat' : line, part = line === 'open' ? 1 : 0;
                if (level) {
                    sound(role, part, level / 10, beat.next);
                    beat.draws.push(setTimeout(show, Math.max(0, (beat.next - audio.currentTime) * 1000), role, part, level / 10));
                }
            }
            beat.step++; beat.next += STEP;
            beat.draws = beat.draws.slice(-24);
        }
    }

    function stopBeat() {
        if (!beat) return;
        clearInterval(beat.timer); beat.draws.forEach(clearTimeout); beat = null;
        beatButton.setAttribute('aria-pressed', 'false'); beatButton.textContent = 'Play a beat';
        last.textContent = 'Your turn';
    }

    beatButton.addEventListener('click', function () {
        if (beat) return stopBeat();
        wake();
        beatButton.setAttribute('aria-pressed', 'true'); beatButton.textContent = 'Stop';
        var mine = beat = { step: 0, next: 0, draws: [], timer: 0 };
        var needed = ['hat-main', 'hat-open', 'snare-main', 'kick-main', 'tom1-main', 'tom2-main', 'floor-main', 'crash-main'].map(buffer);
        Promise.all(needed).then(function () {
            if (beat !== mine) return;
            mine.next = audio.currentTime + 0.12;
            mine.timer = setInterval(schedule, 30);
        }, stopBeat);
    });
    document.addEventListener('visibilitychange', function () { if (document.hidden) stopBeat(); });

    hintsButton.addEventListener('click', function () {
        var on = hintsButton.getAttribute('aria-pressed') !== 'true';
        hintsButton.setAttribute('aria-pressed', on); names.hidden = !on;
    });

    draw();
    narrow.addEventListener('change', draw);
    stage.classList.add('is-live');
    document.querySelector('[data-tools]').hidden = false;
    if (matchMedia('(hover: hover) and (pointer: fine)').matches) document.querySelector('[data-keys]').hidden = false;
    // Half a megabyte of recordings: fetched once the page is quiet, unless the visitor saves data.
    if (!(navigator.connection && navigator.connection.saveData)) (window.requestIdleCallback || function (f) { setTimeout(f, 1200); })(fetchAll);
})();
