/* The fight on /apps/runeblade_saga/: a small sample of the game's own
   Hollow Sentinel fight. Sprites are the game's sheets, cut down to the
   columns used here; the wind-up times, the charge speed, the ring of ten
   ice shards and the dash come from lib/sim/monster_kind.dart and jobs.dart.
   Nothing runs until someone starts it, and it stops when out of sight. */
(function () {
  'use strict';
  var arena = document.querySelector('[data-arena]');
  if (!arena) return;
  var canvas = arena.querySelector('[data-stage]');
  var g = canvas.getContext && canvas.getContext('2d');
  if (!g) return;

  var still = arena.querySelector('.rb-arena-still');
  var bar = arena.querySelector('[data-bar]');
  var startBtn = arena.querySelector('[data-start]');
  var dashBtn = arena.querySelector('[data-dash]');
  var say = arena.querySelector('[data-say]');
  var pick = document.querySelector('[data-pick]');
  var note = document.querySelector('[data-note]');
  bar.hidden = false; pick.hidden = false; note.hidden = false;

  var W = 400, H = 240, DIR = '/apps/runeblade_saga/img/sprites/';
  // Columns of the cut-down sheets; rows are down, up, right, left.
  var WALK = 1, SWING = 9, DASH = 17, CAST = 22, FALL = 26;
  var JOBS = {
    soldier: { reach: 44, speed: 96, dashCd: 0.5, hurt: 2, every: 0.5, color: '#8fe0ea' },
    archer: { reach: 150, speed: 101, dashCd: 0.5, hurt: 1, every: 0.55, shot: true, color: '#ffe9a8' },
    mage: { reach: 130, speed: 94, dashCd: 0.6, hurt: 1.3, every: 0.7, shot: true, color: '#c39bff' },
    rogue: { reach: 40, speed: 108, dashCd: 0.45, hurt: 1.5, every: 0.36, color: '#ffb3d0' }
  };

  var img = {};
  function load(name) {
    if (img[name]) return img[name];
    img[name] = new Promise(function (ok, no) {
      var i = new Image();
      i.onload = function () { ok(i); };
      i.onerror = no;
      i.src = DIR + name + '.webp';
    });
    return img[name];
  }

  var S = null, raf = 0, last = 0, visible = true, keys = {}, pointer = null;
  var sprites = {};

  function job() {
    var c = pick.querySelector('input:checked');
    return c ? c.value : 'soldier';
  }

  function fresh(name) {
    return {
      job: name, def: JOBS[name], t: 0, over: '', overT: 0, shake: 0,
      hero: { x: 110, y: 150, dx: 1, dy: 0, hp: 5, walk: 0, swing: 0, next: 0, dash: 0, dashCd: 0, safe: 0, moving: false },
      foe: { x: 270, y: 120, dx: -1, dy: 0, hp: 40, max: 40, walk: 0, act: 'walk', actT: 0, wait: 1.4, turn: 0, flash: 0, tx: 0, ty: 0 },
      shards: [], shots: [], pops: []
    };
  }

  function row(dx, dy) {
    return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 2 : 3) : (dy > 0 ? 0 : 1);
  }
  function face(o, dx, dy) {
    var l = Math.hypot(dx, dy) || 1;
    o.dx = dx / l; o.dy = dy / l;
  }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function pop(x, y, text, color) { S.pops.push({ x: x, y: y, text: text, color: color, t: 0 }); }

  function hurtHero() {
    var h = S.hero;
    if (h.safe > 0 || h.dash > 0 || S.over) return;
    h.hp -= 1; h.safe = 1.1; S.shake = 0.2;
    pop(h.x, h.y - 40, 'HIT', '#ff8d7a');
    if (h.hp <= 0) end('lost');
  }
  function hurtFoe(n) {
    var f = S.foe;
    if (S.over) return;
    f.hp -= n; f.flash = 0.1;
    pop(f.x + (Math.random() * 20 - 10), f.y - 52, String(Math.round(n * 95 + Math.random() * 20)), '#fff4d0');
    if (f.hp <= 0) end('won');
  }
  function end(how) {
    S.over = how; S.overT = 0;
    S.shards = []; S.shots = [];
    S.foe.act = 'walk'; S.foe.boom = 0;
    say.textContent = how === 'won'
      ? 'The Hollow Sentinel falls. The way to the summit Sealstone is open.'
      : 'You fell. Watch the red marks, and dash through the blow.';
    startBtn.textContent = 'Fight again';
    startBtn.hidden = false; dashBtn.hidden = true;
  }

  function dash() {
    if (!S || S.over) return;
    var h = S.hero;
    if (h.dashCd > 0) return;
    h.dash = 0.2; h.dashCd = 0.2 + S.def.dashCd;
  }

  function step(dt) {
    var h = S.hero, f = S.foe, d = S.def, mx = 0, my = 0;
    S.t += dt; S.shake = Math.max(0, S.shake - dt); f.flash = Math.max(0, f.flash - dt);
    S.pops = S.pops.filter(function (p) { p.t += dt; return p.t < 0.8; });
    if (S.over) { S.overT += dt; return; }

    // The hero.
    if (keys.ArrowLeft || keys.a) mx -= 1;
    if (keys.ArrowRight || keys.d) mx += 1;
    if (keys.ArrowUp || keys.w) my -= 1;
    if (keys.ArrowDown || keys.s) my += 1;
    if (!mx && !my && pointer) {
      var px = pointer.x - h.x, py = pointer.y - (h.y - 16);
      if (Math.hypot(px, py) > 8) { mx = px; my = py; }
    }
    h.moving = !!(mx || my);
    h.safe = Math.max(0, h.safe - dt); h.dashCd = Math.max(0, h.dashCd - dt);
    h.swing = Math.max(0, h.swing - dt); h.next = Math.max(0, h.next - dt);
    if (h.moving) face(h, mx, my);
    if (h.dash > 0) {
      h.dash -= dt; h.x += h.dx * 330 * dt; h.y += h.dy * 330 * dt;
    } else if (h.moving) {
      h.x += h.dx * d.speed * dt; h.y += h.dy * d.speed * dt; h.walk += dt * 14.5;
    }
    h.x = clamp(h.x, 16, W - 16); h.y = clamp(h.y, 74, H - 10);

    var tx = f.x - h.x, ty = f.y - h.y, dist = Math.hypot(tx, ty);
    if (dist < d.reach && h.next <= 0 && h.dash <= 0) {
      if (!h.moving) face(h, tx, ty);
      h.swing = 0.32; h.next = d.every; h.aimX = tx / dist; h.aimY = ty / dist;
      if (d.shot) S.shots.push({ x: h.x, y: h.y - 18, dx: tx / dist, dy: ty / dist, t: 0 });
      else hurtFoe(d.hurt);
    }

    // The Sentinel: walk in, pick a move, wind up, let it go.
    f.actT += dt;
    if (f.act === 'walk') {
      face(f, h.x - f.x, h.y - f.y);
      if (dist > 34) { f.x += f.dx * 46 * dt; f.y += f.dy * 46 * dt; f.walk += dt * 10; }
      f.wait -= dt;
      if (f.wait <= 0) {
        var moves = f.hp < f.max / 2 ? ['charge', 'ring', 'nova'] : ['charge', 'ring'];
        f.act = 'wind-' + moves[f.turn++ % moves.length]; f.actT = 0;
        f.tx = f.dx; f.ty = f.dy;
      }
    } else if (f.act === 'wind-charge') {
      if (f.actT < 0.35) { face(f, h.x - f.x, h.y - f.y); f.tx = f.dx; f.ty = f.dy; }
      if (f.actT > 0.7) { f.act = 'charge'; f.actT = 0; }
    } else if (f.act === 'charge') {
      f.x += f.tx * 320 * dt; f.y += f.ty * 320 * dt;
      if (Math.hypot(h.x - f.x, h.y - f.y) < 22) hurtHero();
      if (f.actT > 0.5 || f.x < 20 || f.x > W - 20 || f.y < 82 || f.y > H - 12) rest(1.5);
    } else if (f.act === 'wind-ring' && f.actT > 0.9) {
      for (var i = 0; i < 10; i++) {
        var a = i / 10 * Math.PI * 2 + S.t;
        S.shards.push({ x: f.x, y: f.y - 14, dx: Math.cos(a), dy: Math.sin(a) });
      }
      rest(1.7);
    } else if (f.act === 'wind-nova' && f.actT > 1) {
      if (Math.hypot(h.x - f.x, h.y - f.y) < 70) hurtHero();
      S.shake = 0.25; f.boom = 0.3; rest(1.6);
    }
    f.boom = Math.max(0, (f.boom || 0) - dt);
    f.x = clamp(f.x, 20, W - 20); f.y = clamp(f.y, 82, H - 12);

    S.shards = S.shards.filter(function (s) {
      s.x += s.dx * 150 * dt; s.y += s.dy * 150 * dt;
      if (Math.hypot(s.x - h.x, s.y - (h.y - 14)) < 12) { hurtHero(); return false; }
      return s.x > -10 && s.x < W + 10 && s.y > -10 && s.y < H + 10;
    });
    S.shots = S.shots.filter(function (s) {
      s.t += dt; s.x += s.dx * 330 * dt; s.y += s.dy * 330 * dt;
      if (Math.hypot(s.x - f.x, s.y - (f.y - 20)) < 22) { hurtFoe(d.hurt); return false; }
      return s.t < 0.8;
    });
  }
  function rest(sec) { S.foe.act = 'walk'; S.foe.actT = 0; S.foe.wait = S.foe.hp < S.foe.max / 2 ? sec * 0.75 : sec; }

  function frame(sheet, col, r, x, y, scale) {
    g.drawImage(sheet, col * 64, r * 64, 64, 64, Math.round(x - 32 * scale), Math.round(y - 54 * scale), 64 * scale, 64 * scale);
  }
  function shadow(x, y, w) {
    g.fillStyle = 'rgba(30,40,70,.28)';
    g.beginPath(); g.ellipse(x, y, w, w * 0.4, 0, 0, 7); g.fill();
  }

  function draw() {
    var h = S.hero, f = S.foe, p;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.imageSmoothingEnabled = false;
    if (S.shake > 0) g.translate(Math.round(Math.random() * 4 - 2), Math.round(Math.random() * 4 - 2));
    g.drawImage(sprites.summit, 0, 0, W, H);

    // Warnings on the ground.
    if (f.act === 'wind-charge') {
      p = clamp(f.actT / 0.7, 0, 1);
      g.save(); g.translate(f.x, f.y); g.rotate(Math.atan2(f.ty, f.tx));
      g.fillStyle = 'rgba(226,56,56,.24)'; g.fillRect(0, -15, 170, 30);
      g.fillStyle = 'rgba(226,56,56,.42)'; g.fillRect(0, -15, 170 * p, 30);
      g.restore();
    } else if (f.act === 'wind-nova' || f.act === 'wind-ring') {
      var R = f.act === 'wind-nova' ? 70 : 26, T = f.act === 'wind-nova' ? 1 : 0.9;
      p = clamp(f.actT / T, 0, 1);
      g.fillStyle = f.act === 'wind-nova' ? 'rgba(226,56,56,.22)' : 'rgba(70,150,230,.25)';
      g.beginPath(); g.arc(f.x, f.y, R, 0, 7); g.fill();
      g.fillStyle = f.act === 'wind-nova' ? 'rgba(226,56,56,.38)' : 'rgba(70,150,230,.4)';
      g.beginPath(); g.arc(f.x, f.y, R * p, 0, 7); g.fill();
    }
    if (f.boom > 0) {
      g.strokeStyle = 'rgba(180,90,255,' + (f.boom / 0.3) + ')'; g.lineWidth = 6;
      g.beginPath(); g.arc(f.x, f.y, 70 * (1.15 - f.boom), 0, 7); g.stroke();
    }

    function drawHero() {
      var col = 0, r = row(h.dx, h.dy);
      if (S.over === 'lost') col = FALL + Math.min(3, Math.floor(S.overT * 7));
      else if (h.dash > 0) col = DASH + Math.min(4, Math.floor((0.2 - h.dash) * 25));
      else if (h.swing > 0) { col = SWING + Math.min(7, Math.floor((0.32 - h.swing) / 0.32 * 8)); r = row(h.aimX, h.aimY); }
      else if (h.moving) col = WALK + Math.floor(h.walk) % 8;
      shadow(h.x, h.y, 10);
      if (h.safe > 0 && !S.over && Math.floor(S.t * 14) % 2) g.globalAlpha = 0.45;
      frame(sprites[S.job], col, r, h.x, h.y, 1);
      g.globalAlpha = 1;
    }
    function drawFoe() {
      var col = 0, r = row(f.dx, f.dy);
      if (S.over === 'won') col = FALL + Math.min(3, Math.floor(S.overT * 5));
      else if (f.act === 'walk') col = WALK + Math.floor(f.walk) % 8;
      else if (f.act === 'charge') col = SWING + 4;
      else col = f.act === 'wind-charge' ? SWING + 1 : CAST + 1;
      shadow(f.x, f.y, 15);
      if (f.flash > 0) g.filter = 'brightness(2.2)';
      frame(sprites.sentinel, col, r, f.x, f.y, 1.3);
      g.filter = 'none';
    }
    if (h.y < f.y) { drawHero(); drawFoe(); } else { drawFoe(); drawHero(); }

    S.shards.forEach(function (s) {
      g.save(); g.translate(s.x, s.y); g.rotate(Math.atan2(s.dy, s.dx));
      g.fillStyle = '#2b5fa8'; g.fillRect(-8, -3, 16, 6);
      g.fillStyle = '#bdeaff'; g.fillRect(-6, -2, 12, 4);
      g.restore();
    });
    S.shots.forEach(function (s) {
      g.save(); g.translate(s.x, s.y); g.rotate(Math.atan2(s.dy, s.dx));
      g.fillStyle = '#17182c'; g.fillRect(-8, -3, 16, 6);
      g.fillStyle = S.def.color; g.fillRect(-7, -2, 14, 4);
      g.restore();
    });

    // Hearts, his health, numbers.
    g.textAlign = 'center';
    S.pops.forEach(function (q) {
      g.font = '700 14px "Pixelify Sans", monospace';
      g.lineWidth = 3; g.strokeStyle = '#17182c'; g.globalAlpha = q.t > 0.55 ? (0.8 - q.t) * 4 : 1;
      g.strokeText(q.text, q.x, q.y - q.t * 26); g.fillStyle = q.color; g.fillText(q.text, q.x, q.y - q.t * 26);
      g.globalAlpha = 1;
    });
    for (var i = 0; i < 5; i++) {
      g.fillStyle = '#17182c'; g.fillRect(8 + i * 16, 8, 14, 12);
      g.fillStyle = i < h.hp ? '#e8483f' : '#4b4a66'; g.fillRect(10 + i * 16, 10, 10, 8);
    }
    g.fillStyle = '#17182c'; g.fillRect(W - 168, 8, 160, 12);
    g.fillStyle = '#e8483f'; g.fillRect(W - 166, 10, 156 * clamp(f.hp / f.max, 0, 1), 8);
    g.font = '600 12px "Pixelify Sans", monospace'; g.textAlign = 'right';
    g.fillStyle = '#17182c'; g.fillText('The Hollow Sentinel', W - 8, 32);
  }

  function loop(now) {
    raf = 0;
    if (!S || !visible || document.hidden) { last = 0; return; }
    var dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    step(dt); draw();
    if (!S.over || S.overT < 1.2) raf = requestAnimationFrame(loop);
    else last = 0;
  }
  function wake() { if (S && !raf) raf = requestAnimationFrame(loop); }

  function start() {
    var name = job();
    startBtn.disabled = true;
    Promise.all([load(name), load('sentinel'), load('summit')]).then(function (r) {
      sprites[name] = r[0]; sprites.sentinel = r[1]; sprites.summit = r[2];
      still.hidden = true; canvas.hidden = false;
      startBtn.disabled = false; startBtn.hidden = true; dashBtn.hidden = false;
      say.textContent = S && S.over === 'lost'
        ? 'Again. Red marks first, then your turn.'
        : 'Hold and drag to walk, or use the arrow keys. You strike by yourself when close enough.';
      S = fresh(name); keys = {}; pointer = null; last = 0;
      canvas.focus({ preventScroll: true });
      wake();
    }, function () {
      startBtn.disabled = false;
      say.textContent = 'The fight could not be loaded. Try again.';
    });
  }

  startBtn.addEventListener('click', start);
  dashBtn.addEventListener('pointerdown', function (e) { e.preventDefault(); dash(); });
  dashBtn.addEventListener('click', function (e) { if (e.detail === 0) dash(); });
  pick.addEventListener('change', function () { if (S) start(); });

  var MOVE = { ArrowLeft: 1, ArrowRight: 1, ArrowUp: 1, ArrowDown: 1, a: 1, d: 1, w: 1, s: 1 };
  canvas.addEventListener('keydown', function (e) {
    var k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (!S || S.over || e.metaKey || e.ctrlKey || e.altKey) return;
    if (MOVE[k]) { keys[k] = true; e.preventDefault(); }
    if (k === ' ') { e.preventDefault(); if (!e.repeat) dash(); }
  });
  canvas.addEventListener('keyup', function (e) { keys[e.key.length === 1 ? e.key.toLowerCase() : e.key] = false; });
  canvas.addEventListener('blur', function () { keys = {}; });

  function at(e) {
    var r = canvas.getBoundingClientRect();
    pointer = { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H };
  }
  canvas.addEventListener('pointerdown', function (e) {
    if (!S || S.over) return;
    canvas.setPointerCapture(e.pointerId); at(e);
  });
  canvas.addEventListener('pointermove', function (e) { if (pointer) at(e); });
  ['pointerup', 'pointercancel'].forEach(function (n) { canvas.addEventListener(n, function () { pointer = null; }); });

  document.addEventListener('visibilitychange', wake);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (es) { visible = es[es.length - 1].isIntersecting; if (visible) wake(); }).observe(arena);
  }
})();
