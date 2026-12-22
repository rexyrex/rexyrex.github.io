/* Redline Garage — /apps/redline_garage/
   The rev bench. Six of the app's engines, with the firing angles, header
   times, idle, redline and limiter from its catalog (lib/engine/), a rev
   counter drawn like the app's, and the exhaust pulses of one full cycle.
   The sound comes from synth.js, and only after the visitor starts it. */
(function () {
  'use strict';

  /* build:dial — also run once at build time for the static dial in index.html */
  function dialMarkup(e) {
    var top = Math.ceil((e.limit + 1) / e.step) * e.step, out = '';
    var at = function (rpm) { return -135 + 270 * rpm / top; };
    var pt = function (deg, r) {
      var a = (deg - 90) * Math.PI / 180;
      return (200 + r * Math.cos(a)).toFixed(1) + ' ' + (200 + r * Math.sin(a)).toFixed(1);
    };
    var arc = function (from, to, r) {
      return 'M' + pt(from, r) + 'A' + r + ' ' + r + ' 0 ' + (to - from > 180 ? 1 : 0) + ' 1 ' + pt(to, r);
    };
    out += '<path class="rg-arc" d="' + arc(-135, 135, 160) + '"/>';
    out += '<path class="rg-arc-red" d="' + arc(at(e.red), 135, 160) + '"/>';
    var minor = e.step / 4;
    for (var i = 0; i * minor <= top; i++) {
      var rpm = i * minor, major = i % 4 === 0, red = rpm >= e.red;
      out += '<path class="rg-tick' + (major ? ' is-major' : '') + (red ? ' is-red' : '') + '" d="M' + pt(at(rpm), 152) + 'L' + pt(at(rpm), major ? 132 : 142) + '"/>';
      if (major) {
        var p = pt(at(rpm), 112).split(' ');
        out += '<text class="rg-num' + (red ? ' is-red' : '') + '" x="' + p[0] + '" y="' + p[1] + '">' + rpm / 1000 + '</text>';
      }
    }
    return out;
  }
  /* /build:dial */

  var ENGINES = {
    detroit_thunder: {
      name: 'Detroit Thunder', accent: '#ff6a1a', litres: 6.2, cycle: 720, idle: 720, red: 6600, limit: 6800, step: 1000,
      ang: [0, 270, 630, 540, 450, 360, 180, 90], bank: [0, 1, 0, 1, 0, 1, 0, 1],
      head: [1.52, 2.04, 1.72, 2.38, 2.2, 1.66, 2.44, 1.92], str: [1, 0.97, 1.04, 0.99, 1.02, 0.95, 1.01, 1.05], bankMs: 1.12,
      ring: 2, pipe: 2.7, body: 92, sharp: 1, rasp: 0.55, lope: 0.6, loud: 1.02, width: 0.48, pops: 0.25, up: 1.0, down: 1.7, drop: 220,
      why: 'Eight cylinders fire 90° apart, but the left and right pipes each get their four unevenly. Those gaps are the burble.'
    },
    rotor13: {
      name: 'Brap Box', accent: '#ffc21a', litres: 1.3, cycle: 360, rotary: true, idle: 1050, red: 9000, limit: 9300, step: 1000,
      ang: [0, 180], bank: [0, 0], head: [0.9, 1.3], str: [1, 0.96], bankMs: 0,
      ring: 1.2, pipe: 2.2, body: 150, sharp: 1.6, rasp: 0.62, lope: 0.85, loud: 0.68, width: 0, pops: 0.6, up: 0.75, down: 1.3, drop: 260,
      why: 'Two rotors, two pulses for every turn of the shaft, no valves. At idle the bridge ports spoil some of the charges, and the misses are the brap.'
    },
    iron_twin: {
      name: 'Iron Twin', accent: '#b0b7c3', litres: 1.9, cycle: 720, idle: 900, red: 5500, limit: 5700, step: 1000,
      ang: [0, 315], bank: [0, 1], head: [1, 1.6], str: [1, 0.94], bankMs: 0,
      ring: 1.8, pipe: 1.3, body: 88, sharp: 0.9, rasp: 0.5, lope: 0.5, loud: 1.2, width: 0.25, pops: 0.4, up: 0.8, down: 1.4, drop: 200,
      why: 'Two bangs 315° apart, then a 405° wait. Short gap, long gap, repeat: potato-potato.'
    },
    group_b_five: {
      name: 'Group B Five', accent: '#ffe066', litres: 2.1, cycle: 720, idle: 900, red: 7500, limit: 7800, step: 1000,
      ang: [0, 144, 576, 288, 432], bank: [0, 0, 0, 0, 0], head: [1.1, 1.6, 1.3, 1.8, 1.4], str: [1, 0.97, 1.02, 1, 1.03], bankMs: 0,
      ring: 1.6, pipe: 2, body: 120, sharp: 1.2, rasp: 0.85, lope: 0.15, loud: 0.68, width: 0, pops: 0.7, up: 0.75, down: 1.3, drop: 300,
      why: 'One bang every 144°, so two and a half for each turn of the crank. The beat never lines up with the turn, and you hear a warble.'
    },
    redline_1000: {
      name: 'Redline 1000', accent: '#00b3ff', litres: 1, cycle: 720, idle: 1300, red: 14000, limit: 14300, step: 2000,
      ang: [0, 450, 270, 540], bank: [0, 0, 0, 0], head: [0.9, 1.05, 1, 1.1], str: [1, 0.99, 1.01, 1], bankMs: 0,
      ring: 1, pipe: 1.1, body: 200, sharp: 1.5, rasp: 0.8, lope: 0.05, loud: 0.62, width: 0, pops: 0.4, up: 0.6, down: 1.1, drop: 380,
      why: 'A superbike four on a cross-plane crank fires at 270, 180, 90 and 180° gaps, so it growls where an even four would hum.'
    },
    grand_prix_v10: {
      name: 'Grand Prix V10', accent: '#ff5a26', litres: 3, cycle: 720, idle: 4500, red: 19000, limit: 19300, step: 2000,
      ang: [0, 288, 432, 576, 144, 72, 360, 504, 648, 216], bank: [0, 0, 0, 0, 0, 1, 1, 1, 1, 1],
      head: [0.62, 0.66, 0.64, 0.68, 0.63, 0.65, 0.67, 0.62, 0.69, 0.64], str: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1], bankMs: 0.1,
      ring: 0.8, pipe: 0.9, body: 300, sharp: 1.6, rasp: 0.9, lope: 0.02, loud: 0.5, width: 0.4, pops: 0.15, up: 0.55, down: 0.9, drop: 420,
      why: 'Ten cylinders, perfectly even, 72° apart. At 19,000 rpm that is 1,583 bangs a second, and separate bangs become a scream.'
    }
  };

  var rig = document.querySelector('.rg-rig');
  if (!rig || !window.requestAnimationFrame) return;
  var $ = function (s) { return rig.querySelector(s); };
  var dial = $('.rg-dial-marks'), needle = $('.rg-needle'), rpmOut = $('.rg-rpm'), bangOut = $('.rg-bangs');
  var why = $('.rg-why'), pedal = $('.rg-pedal'), start = $('.rg-start'), sound = $('.rg-sound'), canvas = $('.rg-lanes canvas');
  var lights = rig.querySelectorAll('.rg-lights i'), status = $('.rg-status');
  var g = canvas.getContext('2d');

  var e = ENGINES.detroit_thunder, top = 7000;
  var on = false, rpm = 0, thr = 0, held = false, cut = false, cranking = 0, walk = 0, quiet = 0;
  var muted = false, exhaust = 1, ctx = null, node = null, loading = false;
  var calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var raf = 0, last = 0, visible = true, blipTimer = 0;

  /* ---------- sound ---------- */

  function tell(msg) { if (node) node.port.postMessage(msg); }

  function wakeSound() {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (muted || !AC || !window.AudioWorkletNode) return;
    if (ctx) { if (ctx.state !== 'running') ctx.resume(); return; }
    if (loading) return;
    loading = true;
    ctx = new AC({ latencyHint: 'interactive' });
    ctx.resume();
    ctx.audioWorklet.addModule('/apps/redline_garage/synth.js').then(function () {
      node = new AudioWorkletNode(ctx, 'redline-rev', { numberOfInputs: 0, outputChannelCount: [2] });
      node.connect(ctx.destination);
      tell({ engine: e, exh: exhaust, rpm: rpm, thr: thr, gain: on && !muted ? 0.8 : 0 });
    }).catch(function () { status.textContent = 'This browser can’t play the sound, but the bench still revs.'; });
  }

  /* ---------- engine ---------- */

  function setOn(next) {
    if (on === next) return;
    on = next;
    rig.classList.toggle('is-on', on);
    start.setAttribute('aria-pressed', String(on));
    start.querySelector('span').textContent = on ? 'Stop engine' : 'Start engine';
    status.textContent = on ? (muted ? 'Running, sound off' : 'Running') : 'Engine off';
    if (on) { cranking = 0.45; quiet = 0; wakeSound(); } else release();
    tell({ gain: on && !muted ? 0.8 : 0 });
    run();
  }

  function press() {
    clearTimeout(blipTimer);
    held = true; quiet = 0;
    pedal.classList.add('is-down');
    if (on) wakeSound(); else setOn(true);
    run();
  }

  function release() {
    held = false;
    pedal.classList.remove('is-down');
  }

  function step(dt) {
    var x = rpm / e.red;
    walk += ((Math.random() * 2 - 1) - walk) * Math.min(1, dt * 9);
    thr += ((held && on ? 1 : 0) - thr) * Math.min(1, dt * 16);
    if (!on) { rpm = Math.max(0, rpm - (rpm * 2.2 + 250) * dt); return; }
    if (cranking > 0) {
      cranking -= dt;
      rpm += (e.idle * (cranking > 0.2 ? 0.35 : 1.35) - rpm) * Math.min(1, dt * 12);
      return;
    }
    if (rpm >= e.limit) cut = true;
    else if (rpm < e.limit - e.drop) cut = false;
    var pull = cut ? 0 : (e.red / e.up) * thr * (0.55 + 0.75 * Math.sin(Math.PI * Math.min(1, 0.15 + 0.7 * x)));
    var drag = (e.red / e.down) * (cut ? 1.3 : 1 - thr) * (0.4 + 0.6 * x);
    var idle = e.idle * (1 + 0.07 * e.lope * walk);
    if (thr < 0.05 && rpm < idle * 1.06) rpm += (idle - rpm) * Math.min(1, dt * 7);
    else rpm = Math.min(rpm + (pull - drag) * dt, e.limit + 40);
    quiet = held ? 0 : quiet + dt;
    if (quiet > 20) setOn(false);
  }

  /* ---------- drawing ---------- */

  /* Exhaust pressure at the end of the headers over one cycle, per side. */
  function lanes() {
    var w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (!w) return;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    var turn = Math.max(rpm, e.idle), perMs = turn * 0.006, two = e.bank.indexOf(1) >= 0, n = two ? 2 : 1;
    var axis = 24, laneH = (h - axis) / n, pad = 14, inner = w - pad * 2;
    var width = Math.max(9, (0.45 + 0.95 * Math.sqrt(e.litres / e.ang.length)) * perMs * 1.4) * (e.cycle / 720);
    var X = function (deg) { return pad + inner * deg / e.cycle; };
    g.font = '600 13px Rajdhani, sans-serif';
    g.textBaseline = 'alphabetic';
    for (var q = 0; q <= 4; q++) {
      var gx = Math.round(X(e.cycle * q / 4)) + 0.5;
      g.strokeStyle = 'rgba(255,255,255,0.07)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(gx, 0); g.lineTo(gx, h - axis); g.stroke();
      g.fillStyle = '#959baa'; g.textAlign = q === 0 ? 'left' : q === 4 ? 'right' : 'center';
      g.fillText(e.cycle * q / 4 + '°', q === 0 ? pad - 4 : q === 4 ? w - pad + 4 : gx, h - 6);
    }
    for (var b = 0; b < n; b++) {
      var base = laneH * (b + 1) - 8, tall = laneH - 42, shots = [], ys = [], peak = 0.6;
      e.ang.forEach(function (a, i) {
        if (two && e.bank[i] !== b) return;
        shots.push({ n: i + 1, d: (a + (e.head[i] + (b ? e.bankMs : 0)) * perMs) % e.cycle, s: e.str[i] });
      });
      var wave = function (deg) {
        var y = 0;
        for (var k = 0; k < shots.length; k++) {
          var t = deg - shots[k].d;
          if (t < 0) t += e.cycle;
          y += shots[k].s * (1 - Math.exp(-t / (width * 0.18))) * Math.exp(-t / width);
        }
        return y;
      };
      for (var px = 0; px <= inner; px += 1.5) { var v = wave(e.cycle * px / inner); ys.push(v); if (v > peak) peak = v; }
      g.beginPath();
      ys.forEach(function (v, k) { g.lineTo(pad + k * 1.5, base - tall * v / peak); });
      g.strokeStyle = e.accent; g.lineWidth = 2; g.lineJoin = 'round'; g.stroke();
      g.lineTo(pad + inner, base); g.lineTo(pad, base); g.closePath();
      g.globalAlpha = 0.2; g.fillStyle = e.accent; g.fill(); g.globalAlpha = 1;
      g.fillStyle = '#f1f3f6'; g.textAlign = 'center';
      shots.forEach(function (s) {
        var d = s.d + width * 0.32;
        if (d > e.cycle) d -= e.cycle;
        var yy = base - tall * Math.min(1, wave(d) / peak) - 7;
        g.fillText(s.n, Math.max(pad + 5, Math.min(w - pad - 5, X(d))), yy);
      });
      g.fillStyle = '#959baa'; g.textAlign = 'left';
      if (two) g.fillText(b ? 'RIGHT PIPE' : 'LEFT PIPE', pad + 4, laneH * b + 14);
      else g.fillText('ONE PIPE', pad + 4, 14);
    }
  }

  function draw() {
    needle.setAttribute('transform', 'rotate(' + (-135 + 270 * Math.min(rpm, top) / top).toFixed(2) + ' 200 200)');
    rpmOut.textContent = Math.round(rpm / 10) * 10;
    bangOut.textContent = Math.round(rpm / 60 * e.ang.length * 360 / e.cycle).toLocaleString('en-US');
    var from = e.red * 0.55, lit = (rpm - from) / (e.red * 0.97 - from) * lights.length, flash = rpm > e.red * 0.97;
    var blue = flash && (calm || (last / 90 | 0) % 2 === 0);
    for (var i = 0; i < lights.length; i++) lights[i].className = blue ? 'is-blue' : !flash && i < lit ? 'is-lit' : '';
    rig.classList.toggle('is-cut', cut && on);
    lanes();
  }

  function frame(now) {
    var dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    step(dt);
    draw();
    tell({ rpm: rpm, thr: thr, cut: cut });
    raf = visible && (on || rpm > 1) ? requestAnimationFrame(frame) : 0;
    if (!raf && ctx && ctx.state === 'running' && !on) ctx.suspend();
  }

  function run() {
    if (raf) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }

  /* ---------- controls ---------- */

  function pick(id) {
    e = ENGINES[id] || e;
    top = Math.ceil((e.limit + 1) / e.step) * e.step;
    dial.innerHTML = dialMarkup(e);
    rig.style.setProperty('--e', e.accent);
    why.textContent = e.why;
    rpm = on ? e.idle : 0; cut = false; quiet = 0;
    tell({ engine: e, rpm: rpm });
    draw();
  }

  rig.querySelectorAll('input[name="rg-engine"]').forEach(function (r) {
    r.addEventListener('change', function () { if (r.checked) pick(r.value); });
    if (r.checked) pick(r.value);
  });
  rig.querySelectorAll('input[name="rg-exhaust"]').forEach(function (r) {
    var set = function () { if (r.checked) { exhaust = +r.value; quiet = 0; tell({ exh: exhaust }); } };
    r.addEventListener('change', set); set();
  });

  start.addEventListener('click', function () { setOn(!on); });
  sound.addEventListener('click', function () {
    muted = !muted;
    sound.setAttribute('aria-pressed', String(!muted));
    sound.querySelector('span').textContent = muted ? 'Sound off' : 'Sound on';
    if (on) { status.textContent = muted ? 'Running, sound off' : 'Running'; wakeSound(); }
    tell({ gain: on && !muted ? 0.8 : 0 });
  });

  var byPointer = false;
  pedal.addEventListener('pointerdown', function (ev) {
    if (ev.button) return;
    byPointer = true;
    try { pedal.setPointerCapture(ev.pointerId); } catch (_) {}
    press();
  });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (t) {
    pedal.addEventListener(t, function () { if (held && on && t === 'pointerup') wakeSound(); release(); });
  });
  pedal.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });
  pedal.addEventListener('keydown', function (ev) {
    if (ev.key !== ' ' && ev.key !== 'Enter') return;
    ev.preventDefault();
    if (!ev.repeat) press();
  });
  pedal.addEventListener('keyup', function (ev) { if (ev.key === ' ' || ev.key === 'Enter') { ev.preventDefault(); release(); } });
  pedal.addEventListener('blur', release);
  /* a click with no press before it (a screen reader, voice control) is a blip */
  pedal.addEventListener('click', function () {
    if (byPointer) { byPointer = false; return; }
    press(); blipTimer = setTimeout(release, 600);
  });

  document.addEventListener('visibilitychange', function () { if (document.hidden) setOn(false); });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) {
      visible = entries[0].isIntersecting;
      if (!visible) { setOn(false); rpm = 0; } else draw();
    }).observe(rig);
  }
  window.addEventListener('resize', draw);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(draw);
  rig.classList.add('is-ready');
})();
