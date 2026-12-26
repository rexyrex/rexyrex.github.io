/* /apps/wash_bay/: the pressure washer, the foam gun and the mitt on the game's own pictures.
   Four captures of one view of the game lie over each other: the clean bay (an <img>), and the car with film, with
   mud and in foam. Each of the three has a mask; a stroke paints or rubs out the masks, by the game's rules:
   the washer takes off mud and foam, foam sticks to everything, and the mitt only works where there is foam and
   no mud. */
(function () {
  'use strict';

  var root = document.querySelector('[data-bay]');
  if (!root || !window.CanvasRenderingContext2D) return;

  var DIR = '/apps/wash_bay/';
  var CAR = { x: 250, y: 260, w: 1140, h: 640 };   // where the car pictures lie in the 2000 x 900 view
  var K = 0.5;                                      // size of the masks against the pictures
  var calm = window.matchMedia('(prefers-reduced-motion: reduce)');

  var view = root.querySelector('[data-car]');
  var spray = root.querySelector('[data-spray]');
  var bar = root.querySelector('[data-bar]');
  var say = root.querySelector('[data-say]');
  var meter = root.querySelector('[data-meter]');
  var number = root.querySelector('[data-number]');
  var again = root.querySelector('[data-again]');
  var sound = root.querySelector('[data-sound]');
  var tools = [].slice.call(root.querySelectorAll('input[name="tool"]'));

  var ctx = view.getContext('2d');
  var sctx = spray.getContext('2d');
  var img = {};
  var mask = {};
  var car = null;          // which pixels of the masks are car
  var carCount = 1;
  var tool = 'washer';
  var down = false;
  var at = null;           // the pointer, in the pictures' pixels
  var last = null;
  var stale = true;
  var running = false;
  var measured = 0;
  var stage = 'mud';       // what is next: mud, foam, scrub, rinse, done
  var left = { mud: 1, film: 1, foam: 0 };
  var drops = [];

  var WORDS = {
    mud: 'It’s a picture from the game, but the mud comes off. Hold and drag.',
    foam: 'Mud’s off. There is still film on the paint: cover it in foam.',
    more: 'Some film is left. Foam it again, then scrub.',
    scrub: 'Now the mitt. Scrub while the foam is wet.',
    rinse: 'Rinse the foam off with the washer.',
    done: 'Spotless. In the game you would dry it now, before the water spots form.',
    dryMitt: 'The mitt needs foam. Scrubbing dry paint leaves swirls.',
    mudMitt: 'Still muddy there. Rinse first, or you rub grit into the paint.'
  };
  var NEXT = { mud: 'washer', foam: 'foam', scrub: 'mitt', rinse: 'washer' };

  function sheet(w, h, read) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c.getContext('2d', read ? { willReadFrequently: true } : undefined);
  }

  function load(name) {
    return new Promise(function (ok, bad) {
      var i = new Image();
      i.onload = function () { img[name] = i; ok(); };
      i.onerror = bad;
      i.src = DIR + 'img/' + name + '.webp';
    });
  }

  var MW = CAR.w * K;
  var MH = CAR.h * K;
  var tmp = sheet(CAR.w, CAR.h);
  var stroke = sheet(MW, MH);

  /* ---------- the car's outline: where the film picture differs from the clean one ---------- */

  function outline() {
    var a = sheet(MW, MH, true);
    a.drawImage(img['bay-clean'], CAR.x, CAR.y, CAR.w, CAR.h, 0, 0, MW, MH);
    var one = a.getImageData(0, 0, MW, MH).data;
    a.drawImage(img['car-foam'], 0, 0, MW, MH);
    var two = a.getImageData(0, 0, MW, MH).data;
    car = new Uint8Array(MW * MH);
    carCount = 0;
    for (var i = 0; i < car.length; i++) {
      var j = i * 4;
      if (Math.abs(one[j] - two[j]) + Math.abs(one[j + 1] - two[j + 1]) + Math.abs(one[j + 2] - two[j + 2]) > 90) {
        car[i] = 1;
        carCount++;
      }
    }
  }

  function dirty() {
    ['film', 'mud', 'foam'].forEach(function (m) {
      mask[m] = mask[m] || sheet(MW, MH, true);
      mask[m].globalCompositeOperation = 'source-over';
      mask[m].clearRect(0, 0, MW, MH);
      if (m !== 'foam') {
        mask[m].fillStyle = '#000';
        mask[m].fillRect(0, 0, MW, MH);
      }
    });
    left = { mud: 1, film: 1, foam: 0 };
    stage = 'mud';
    stale = true;
    root.classList.remove('is-done');
    show();
    talk(WORDS.mud);
    pick('washer');
  }

  /* ---------- strokes ---------- */

  function blob(c, x, y, rx, ry, power, turn) {
    c.save();
    c.translate(x, y);
    c.rotate(turn || 0);
    c.scale(rx, ry);
    var g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, 'rgba(0,0,0,' + power + ')');
    g.addColorStop(0.55, 'rgba(0,0,0,' + power * 0.8 + ')');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.fillRect(-1, -1, 2, 2);
    c.restore();
  }

  function along(from, to, step, fn) {
    var dx = to.x - from.x;
    var dy = to.y - from.y;
    var n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / step));
    for (var i = 1; i <= n; i++) fn(from.x + dx * i / n, from.y + dy * i / n);
  }

  function rub(m, x, y, rx, ry, power, turn) {
    mask[m].globalCompositeOperation = 'destination-out';
    blob(mask[m], x, y, rx, ry, power, turn);
  }

  function work() {
    if (!at || stage === 'done') return;
    var a = { x: (last || at).x * K, y: (last || at).y * K };
    var b = { x: at.x * K, y: at.y * K };
    last = at;
    if (tool === 'washer') {
      along(a, b, 7, function (x, y) {
        rub('mud', x, y, 40, 30, 0.34, -0.35);
        rub('foam', x, y, 50, 40, 0.5, -0.35);
      });
    } else if (tool === 'foam') {
      mask.foam.globalCompositeOperation = 'source-over';
      along(a, b, 9, function (x, y) {
        blob(mask.foam, x, y, 50, 40, 0.3);
        for (var i = 0; i < 3; i++) {
          blob(mask.foam, x + (Math.random() - 0.5) * 90, y + (Math.random() - 0.5) * 72, 9 + Math.random() * 10, 8 + Math.random() * 8, 0.7);
        }
      });
    } else {
      // the stroke, kept to where there is foam and no mud
      stroke.globalCompositeOperation = 'source-over';
      stroke.clearRect(0, 0, MW, MH);
      along(a, b, 7, function (x, y) { blob(stroke, x, y, 40, 36, 0.6); });
      stroke.globalCompositeOperation = 'destination-in';
      stroke.drawImage(mask.foam.canvas, 0, 0);
      stroke.globalCompositeOperation = 'destination-out';
      stroke.drawImage(mask.mud.canvas, 0, 0);
      mask.film.globalCompositeOperation = 'destination-out';
      mask.film.drawImage(stroke.canvas, 0, 0);
      along(a, b, 14, function (x, y) { rub('foam', x, y, 26, 22, 0.012); });
      hint(b.x, b.y);
    }
    stale = true;
  }

  function hint(x, y) {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= MW || y >= MH || !car[y * MW + x]) return;
    if (mask.mud.getImageData(x, y, 1, 1).data[3] > 130) talk(WORDS.mudMitt);
    else if (mask.foam.getImageData(x, y, 1, 1).data[3] < 40 && mask.film.getImageData(x, y, 1, 1).data[3] > 90) talk(WORDS.dryMitt);
    else talk(WORDS[stage]);
  }

  /* ---------- how clean ---------- */

  function share(m) {
    var d = mask[m].getImageData(0, 0, MW, MH).data;
    var sum = 0;
    for (var i = 0; i < car.length; i += 3) if (car[i]) sum += d[i * 4 + 3];
    return sum * 3 / 255 / carCount;
  }

  function wipe(m) { mask[m].clearRect(0, 0, MW, MH); }

  function measure() {
    left.mud = share('mud');
    left.film = share('film');
    left.foam = share('foam');
    // nobody has to hunt for the last speck
    if (left.mud < 0.07) { wipe('mud'); left.mud = 0; stale = true; }
    if (left.film < 0.1) { wipe('film'); left.film = 0; stale = true; }
    if (left.film === 0 && left.mud === 0 && left.foam < 0.08) { wipe('foam'); left.foam = 0; stale = true; }

    var next = stage;
    if (left.mud > 0) next = 'mud';
    else if (left.film > 0) next = left.foam > 0.88 || (stage === 'scrub' && left.foam > 0.2) ? 'scrub' : 'foam';
    else next = left.foam > 0 ? 'rinse' : 'done';
    if (next !== stage) {
      stage = next;
      talk(stage === 'foam' && left.film < 0.9 ? WORDS.more : WORDS[stage]);
      point();
      if (stage === 'done') finish();
    }
    show();
  }

  function show() {
    var clean = 0.4 * (1 - left.mud) + 0.45 * (1 - left.film) + 0.15 * (left.film > 0 ? 0 : 1 - left.foam);
    var n = stage === 'done' ? 100 : Math.min(99, Math.round(clean * 100));
    number.textContent = n + '%';
    meter.style.transform = 'scaleX(' + n / 100 + ')';
  }

  function finish() {
    down = false;
    hush();
    play('complete', false, 0.5);
    root.classList.add('is-done');
    again.focus({ preventScroll: true });
  }

  function talk(words) { if (say.textContent !== words) say.textContent = words; }

  function point() {
    tools.forEach(function (t) {
      t.parentNode.classList.toggle('is-next', t.value === NEXT[stage] && t.value !== tool);
    });
  }

  function pick(id) {
    tool = id;
    tools.forEach(function (t) { t.checked = t.value === id; });
    point();
    talk(WORDS[stage]);
    if (down) { hush(); noise(); }
  }

  /* ---------- drawing ---------- */

  function layer(name, m) {
    tmp.globalCompositeOperation = 'copy';
    tmp.drawImage(mask[m].canvas, 0, 0, CAR.w, CAR.h);
    tmp.globalCompositeOperation = 'source-in';
    tmp.drawImage(img[name], 0, 0);
    ctx.drawImage(tmp.canvas, 0, 0);
  }

  function draw() {
    ctx.clearRect(0, 0, CAR.w, CAR.h);
    if (left.film > 0) layer('car-film', 'film');
    if (left.mud > 0) layer('car-mud', 'mud');
    layer('car-foam', 'foam');
    stale = false;
  }

  function water(dt) {
    var w = spray.width;
    var h = spray.height;
    sctx.clearRect(0, 0, w, h);
    if (down && at && stage !== 'done') {
      var to = { x: CAR.x + at.x, y: CAR.y + at.y };
      var from = { x: 1420, y: 930 };
      if (tool !== 'mitt') {
        var wide = tool === 'foam' ? 62 : 46;
        var dx = to.x - from.x;
        var dy = to.y - from.y;
        var d = Math.hypot(dx, dy) || 1;
        var nx = -dy / d;
        var ny = dx / d;
        var g = sctx.createLinearGradient(from.x, from.y, to.x, to.y);
        g.addColorStop(0, 'rgba(255,255,255,0.85)');
        g.addColorStop(1, tool === 'foam' ? 'rgba(255,255,255,0.12)' : 'rgba(205,236,255,0.04)');
        sctx.fillStyle = g;
        sctx.beginPath();
        sctx.moveTo(from.x - nx * 3, from.y - ny * 3);
        sctx.lineTo(to.x - nx * wide, to.y - ny * wide);
        sctx.lineTo(to.x + nx * wide, to.y + ny * wide);
        sctx.lineTo(from.x + nx * 3, from.y + ny * 3);
        sctx.fill();
        sctx.lineWidth = 2;
        for (var i = 0; i < 9; i++) {
          var o = (Math.random() * 2 - 1) * wide;
          var s = 0.15 + Math.random() * 0.4;
          sctx.strokeStyle = 'rgba(255,255,255,' + (0.2 + Math.random() * 0.4) + ')';
          sctx.beginPath();
          sctx.moveTo(from.x + dx * s + nx * o * s, from.y + dy * s + ny * o * s);
          sctx.lineTo(to.x + nx * o, to.y + ny * o);
          sctx.stroke();
        }
      }
      if (!calm.matches && drops.length < 140) {
        for (var k = 0; k < (tool === 'mitt' ? 1 : 5); k++) {
          drops.push({
            x: to.x + (Math.random() - 0.5) * 60, y: to.y + (Math.random() - 0.5) * 40,
            vx: (Math.random() - 0.5) * 520, vy: -Math.random() * 380,
            r: tool === 'washer' ? 1.5 + Math.random() * 2.5 : 3 + Math.random() * 5,
            t: 0.35 + Math.random() * 0.4,
            c: tool === 'washer' && left.mud > 0 && Math.random() < 0.4 ? '150,84,46' : '235,247,255'
          });
        }
      }
    }
    drops = drops.filter(function (p) {
      p.t -= dt;
      p.vy += 1500 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      sctx.fillStyle = 'rgba(' + p.c + ',' + Math.max(0, Math.min(0.85, p.t * 3)) + ')';
      sctx.beginPath();
      sctx.arc(p.x, p.y, p.r, 0, 6.3);
      sctx.fill();
      return p.t > 0;
    });
  }

  var before = 0;
  function frame(now) {
    var dt = Math.min(0.05, (now - before) / 1000);
    before = now;
    if (down) {
      work();
      if (now - measured > 220) { measured = now; measure(); }
    }
    if (stale) draw();
    water(dt);
    if (down || stale || drops.length) requestAnimationFrame(frame);
    else running = false;
  }

  function go() {
    if (running) return;
    running = true;
    before = performance.now();
    requestAnimationFrame(frame);
  }

  /* ---------- sound: off until asked for ---------- */

  var audio = null;
  var gain = null;
  var clips = {};
  var playing = [];
  var loud = false;
  var LOOPS = { washer: ['washer_air', 'washer_hit_paint'], foam: ['foam_spray'], mitt: ['mitt_scrub'] };

  function clip(name) {
    clips[name] = clips[name] || fetch(DIR + 'snd/' + name + '.m4a')
      .then(function (r) { return r.arrayBuffer(); })
      .then(function (b) { return audio.decodeAudioData(b); });
    return clips[name];
  }

  function play(name, loop, level) {
    if (!loud || !audio) return;
    var mine = { stop: function () { this.off = true; } };
    if (loop) playing.push(mine);
    clip(name).then(function (b) {
      if (mine.off) return;
      var s = audio.createBufferSource();
      var g = audio.createGain();
      s.buffer = b;
      s.loop = loop;
      g.gain.value = level;
      s.connect(g).connect(gain);
      s.start();
      mine.stop = function () {
        g.gain.setTargetAtTime(0, audio.currentTime, 0.04);
        s.stop(audio.currentTime + 0.25);
      };
    }).catch(function () {});
  }

  function noise() { LOOPS[tool].forEach(function (n) { play(n, true, 0.5); }); }
  function hush() { playing.forEach(function (p) { p.stop(); }); playing = []; }

  sound.addEventListener('click', function () {
    loud = !loud;
    if (loud && !audio) {
      var A = window.AudioContext || window.webkitAudioContext;
      if (!A) { loud = false; return; }
      audio = new A();
      gain = audio.createGain();
      gain.gain.value = 0.7;
      gain.connect(audio.destination);
    }
    if (loud) audio.resume();
    else hush();
    sound.setAttribute('aria-pressed', String(loud));
  });

  /* ---------- hands ---------- */

  function where(e) {
    var r = view.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width * CAR.w, y: (e.clientY - r.top) / r.height * CAR.h };
  }

  function press(p) {
    if (stage === 'done') return;
    at = p;
    last = null;
    if (!down) noise();
    down = true;
    go();
  }

  function lift() {
    if (!down) return;
    down = false;
    last = null;
    hush();
    measure();
    go();
  }

  view.addEventListener('pointerdown', function (e) {
    if (e.button) return;
    e.preventDefault();
    root.classList.add('by-hand');
    view.focus({ preventScroll: true });
    try { view.setPointerCapture(e.pointerId); } catch (x) { /* the pointer is already gone */ }
    press(where(e));
  });
  view.addEventListener('pointermove', function (e) { if (down) at = where(e); });
  ['pointerup', 'pointercancel', 'lostpointercapture', 'blur'].forEach(function (n) { view.addEventListener(n, lift); });

  // arrow keys move the nozzle and wash as they go
  var keys = {};
  var spot = { x: 500, y: 330 };
  var STEP = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  view.addEventListener('keydown', function (e) {
    if (!STEP[e.key]) return;
    e.preventDefault();
    root.classList.remove('by-hand');
    keys[e.key] = true;
    spot.x = Math.max(60, Math.min(CAR.w - 60, spot.x + STEP[e.key][0] * 34));
    spot.y = Math.max(60, Math.min(CAR.h - 60, spot.y + STEP[e.key][1] * 34));
    if (!down) press({ x: spot.x, y: spot.y });
    else at = { x: spot.x, y: spot.y };
  });
  view.addEventListener('keyup', function (e) {
    delete keys[e.key];
    if (!Object.keys(keys).length) lift();
  });

  tools.forEach(function (t) { t.addEventListener('change', function () { pick(t.value); }); });
  again.addEventListener('click', function () { dirty(); go(); });

  Promise.all(['bay-clean', 'car-film', 'car-mud', 'car-foam'].map(load)).then(function () {
    view.width = CAR.w;
    view.height = CAR.h;
    spray.width = 2000;
    spray.height = 900;
    outline();
    dirty();
    draw();
    view.hidden = false;
    bar.hidden = false;
    root.classList.add('is-ready');
  }).catch(function () { /* the still picture stays */ });
})();
