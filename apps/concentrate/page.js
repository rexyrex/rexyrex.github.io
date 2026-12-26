/* Concentrate, /apps/concentrate/: a small Cup Shuffle.
   The rules are the app's own (src/games/cups.gd): how many cups there are,
   how many moves they make, how fast the moves get and which paths are clear.
   Positions are in the app's world units; page.css turns them into pixels.
   No dependencies. Without this file the table simply stands still. */
(() => {
  'use strict';

  const root = document.querySelector('[data-game]');
  if (!root) return;
  const $ = (s) => root.querySelector(s);
  const world = $('[data-world]');
  const ball = $('[data-ball]');
  const ballShadow = $('[data-ballshadow]');
  const phone = $('[data-phone]');
  const note = $('[data-note]');
  const hud = $('[data-hud]');
  const bar = $('[data-bar]');
  const roundText = $('[data-round]');
  const say = $('[data-say]');
  const sub = $('[data-sub]');
  const go = $('[data-go]');
  const toggle = $('[data-switch]');
  const distract = $('[data-distract]');

  const calmQuery = matchMedia('(prefers-reduced-motion: reduce)');
  const calm = () => calmQuery.matches;

  /* ---------- The app's numbers -------------------------------- */

  const ROUNDS = 5;
  const STRIDE = 2; // a first visit climbs two levels per right answer
  const R = 0.49;   // a cup's radius
  const movesFor = (lv) => Math.min(6 + Math.floor(lv * 1.3), 22);
  const paceFor = (lv) => Math.max(0.8 * Math.pow(0.955, lv - 1), 0.36);
  const quickestFor = (lv) => paceFor(lv) * 0.52;
  const countFor = (lv) => [3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8][Math.min(lv - 1, 10)];
  const FINISH = ['is-copper', 'is-steel', 'is-cream'];
  const finishFor = (lv) => FINISH[Math.floor((lv - 1) / 2) % FINISH.length];

  const NOTES = [
    ['Mia', 'omg you HAVE to see this'], ['Clips', '14 new videos you might like'], ['Leo', 'are you there??'],
    ['Family group', '38 new messages'], ['Clips', 'Your video is getting views!'], ['Shopping', 'Only 9 minutes left'],
    ['Sam', 'sent you a clip'], ['News', 'You won’t believe what happened'], ['Noah', 'lol look'], ['Game', 'Your energy is full!'],
  ];

  /* ---------- Small helpers ------------------------------------ */

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, u) => a + (b - a) * u;
  const rand = (a, b) => a + Math.random() * (b - a);
  const shuffled = (list) => {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const linear = (u) => u;
  const sineOut = (u) => Math.sin(u * Math.PI / 2);
  const quadIn = (u) => u * u;
  const cubicOut = (u) => 1 - Math.pow(1 - u, 3);
  const backOut = (u) => 1 + 2.7 * Math.pow(u - 1, 3) + 1.7 * Math.pow(u - 1, 2);
  const smooth = (u) => u * u * u * (u * (u * 6 - 15) + 10);

  /* One clock for everything. Stopping the game drops all that is running. */
  const STOPPED = Symbol('stopped');
  let jobs = new Set();
  let ticking = false;
  let last = 0;
  let onTick = null;

  function tick(now) {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    for (const j of [...jobs]) {
      j.t += dt;
      const u = Math.min(j.t / j.time, 1);
      j.fn(j.ease(u), dt);
      if (u >= 1) { jobs.delete(j); j.done(); }
    }
    if (onTick) onTick(dt);
    if (jobs.size || onTick) requestAnimationFrame(tick); else ticking = false;
  }

  function tween(time, fn, ease = linear) {
    return new Promise((done, fail) => {
      jobs.add({ t: 0, time: Math.max(time, 0.001), fn, ease, done, fail });
      if (!ticking) { ticking = true; last = performance.now(); requestAnimationFrame(tick); }
    });
  }
  const wait = (time) => tween(time, () => {});

  function dropAll() {
    const old = jobs;
    jobs = new Set();
    onTick = null;
    old.forEach((j) => j.fail(STOPPED));
  }
  // Side effects that nobody waits for: a stop is not an error there.
  const aside = (p) => p.catch((e) => { if (e !== STOPPED) throw e; });

  /* ---------- Things on the table ------------------------------ */

  const set = (el, props) => { for (const k in props) el.style.setProperty(k, props[k]); };
  const make = (tag, cls) => { const el = document.createElement(tag); el.className = cls; return el; };

  class Cup {
    constructor(slot, finish) {
      this.el = make('button', `cc-cup ${finish}`);
      this.el.type = 'button';
      this.el.disabled = true;
      this.shadow = make('span', 'cc-shadow');
      this.x = slot.x; this.z = slot.z; this.y = 0; this.tip = 0; this.lean = 0; this.sq = 1; this.fade = 1;
      world.prepend(this.shadow);
      world.append(this.el);
      this.el.addEventListener('click', () => answer(this));
      this.draw();
    }
    draw() {
      const f = clamp(Math.round(this.tip * 6), 0, 6);
      set(this.el, { '--x': this.x, '--z': this.z, '--y': this.y, '--f': f, '--r': `${this.lean}rad`, '--sq': this.sq });
      this.el.style.zIndex = Math.round((this.z + 2) * 100);
      this.el.style.opacity = this.fade;
      set(this.shadow, { '--x': this.x, '--z': this.z, '--f': f });
      this.shadow.style.opacity = this.tip > 0 ? 1 : this.fade * clamp(1 - this.y / 3, 0, 1);
    }
    remove() { this.el.remove(); this.shadow.remove(); }
  }

  const b = { x: 0.1, z: 0.3, y: 0.27, turn: 7 };
  function drawBall() {
    const f = ((Math.round(b.turn) % 16) + 16) % 16;
    set(ball, { '--x': b.x, '--z': b.z, '--y': b.y, '--bf': f });
    ball.style.zIndex = Math.round((b.z + 2) * 100) + 1;
    set(ballShadow, { '--x': b.x, '--z': b.z });
  }
  // One step behind a cup, so that the cup covers the ball it stands on.
  const ballBehind = (c) => { if (b.x === c.x && b.z === c.z) ball.style.zIndex = Math.round((c.z + 2) * 100) - 1; };
  function showBall(on) { ball.hidden = ballShadow.hidden = !on; ball.style.opacity = ballShadow.style.opacity = on ? 1 : 0; }

  const ring = make('span', 'cc-ring');
  ring.setAttribute('aria-hidden', 'true');
  world.prepend(ring);
  function ringAt(x, z) {
    set(ring, { '--x': x, '--z': z });
    ring.classList.remove('is-on');
    void ring.offsetWidth;
    ring.classList.add('is-on');
  }

  /* ---------- State -------------------------------------------- */

  let cups = [];
  let slots = [];
  let at = [];      // cup index -> slot index
  let home = 0;     // the cup with the ball
  let level = 1;
  let best = 0;
  let round = 0;
  let running = false;
  let choose = null; // resolves with the picked cup

  const width = () => Math.max(...slots.map((s) => Math.abs(s.x))) * 2 + 1.9;

  function prompt(text, tone = '') {
    say.textContent = text;
    say.classList.toggle('is-good', tone === 'good');
  }
  const along = (part) => { bar.style.transform = `scaleX(${clamp((round + part) / ROUNDS, 0, 1)})`; };

  function layOut() {
    const n = countFor(level);
    const rows = n <= 4 ? [n] : [Math.ceil(n / 2), n - Math.ceil(n / 2)];
    slots = [];
    rows.forEach((count, r) => {
      for (let i = 0; i < count; i++) {
        slots.push({ x: (i - (count - 1) / 2) * 1.3, z: rows.length === 1 ? 0 : (r === 0 ? -0.75 : 0.85) });
      }
    });
    world.style.setProperty('--span', Math.max(width(), 4.5));
  }

  /* New cups drop in one after another. */
  async function swapSet() {
    showBall(false);
    const old = cups;
    const rest = [...world.querySelectorAll('[data-rest]')];
    if (calm()) {
      old.forEach((c) => c.remove());
      rest.forEach((el) => el.remove());
    } else {
      const y0 = rest.map((el) => parseFloat(el.style.getPropertyValue('--y')) || 0);
      await tween(0.36, (u) => {
        old.forEach((c) => { c.y = 2.6 * u; c.fade = 1 - u; c.draw(); });
        rest.forEach((el, i) => {
          if (el.classList.contains('cc-cup')) el.style.setProperty('--y', y0[i] + 2.6 * u);
          el.style.opacity = 1 - u;
        });
      }, quadIn);
      old.forEach((c) => c.remove());
      rest.forEach((el) => el.remove());
    }
    layOut();
    cups = slots.map((s) => new Cup(s, finishFor(level)));
    at = slots.map((_, i) => i);
    if (calm()) return;
    cups.forEach((c) => { c.y = 2.6; c.fade = 0; c.draw(); });
    await Promise.all(cups.map(async (c, i) => {
      await wait(i * 0.07 + 0.001);
      await tween(0.32, (u) => { c.y = 2.6 * (1 - u); c.fade = clamp(u * 2, 0, 1); c.draw(); }, quadIn);
      land(c, 0.8);
    }));
    await wait(0.25);
  }

  function land(c, force = 1) {
    if (calm()) return;
    aside(tween(0.3, (u) => {
      c.sq = 1 - 0.07 * force * Math.cos(u * Math.PI * 3) * (1 - u) * (1 - u);
      c.draw();
    }).then(() => { c.sq = 1; c.draw(); }));
  }

  const lift = (c, h = 1.25, time = 0.42) =>
    tween(calm() ? 0.6 : time, (u) => {
      c.y = h * (calm() ? smooth(u) : backOut(u));
      c.tip = cubicOut(u);
      c.draw();
    });

  async function lower(c, time = 0.3) {
    const h = c.y;
    ballBehind(c);
    await tween(calm() ? 0.6 : time, (u) => { c.y = h * (1 - quadIn(u)); c.tip = 1 - Math.min(u / 0.8, 1); c.draw(); });
    land(c, 0.9);
  }

  /* It rolls in from the side, hops, and settles under the raised cup. */
  async function hideBall() {
    const c = cups[home];
    const side = c.x < -0.01 ? -1 : 1;
    const from = { x: side * (width() * 0.5 + 1.2), z: c.z + 1.7 };
    const mid = { x: c.x, z: c.z + 0.95 };
    aside(lift(c, 1.35, 0.5));
    if (calm()) {
      await wait(0.6);
      Object.assign(b, { x: c.x, z: c.z, y: 0.27 });
      drawBall();
      showBall(true);
      await wait(1.2);
    } else {
      Object.assign(b, { x: from.x, z: from.z, y: 0.27 });
      drawBall();
      showBall(true);
      let px = b.x;
      const roll = () => { b.turn += (b.x - px) / (2 * Math.PI * 0.27) * 16; px = b.x; drawBall(); };
      await tween(0.7, (u) => { b.x = lerp(from.x, mid.x, u); b.z = lerp(from.z, mid.z, u); roll(); }, sineOut);
      await tween(0.34, (u) => { b.z = lerp(mid.z, c.z, u); b.y = 0.27 + 4 * u * (1 - u) * 0.42; drawBall(); });
      ringAt(c.x, c.z);
      await wait(Math.max(0.42 - level * 0.015, 0.2));
    }
    await lower(c);
    showBall(false);
  }

  /* ---------- The shuffle -------------------------------------- */

  /* A plan is a list of {cup, a, b (slots), k (sideways swing)}. */
  function path(m, u) {
    const a = slots[m.a];
    const c = slots[m.b];
    const hx = (c.x - a.x) / 2;
    const hz = (c.z - a.z) / 2;
    const len = Math.hypot(hx, hz) || 1;
    const cos = Math.cos(Math.PI * u);
    const sin = Math.sin(Math.PI * u) * m.k;
    return { x: (a.x + c.x) / 2 - hx * cos - (hz / len) * sin, z: (a.z + c.z) / 2 - hz * cos + (hx / len) * sin };
  }

  function clear(plan) {
    const busy = new Set();
    for (const m of plan) {
      if (busy.has(m.cup)) return false;
      busy.add(m.cup);
    }
    const near = (p, q) => Math.hypot(p.x - q.x, p.z - q.z) < R * 2.06;
    for (let i = 0; i <= 16; i++) {
      const pts = plan.map((m) => path(m, i / 16));
      for (let j = 0; j < pts.length; j++) {
        if (Math.abs(pts[j].x) > width() * 0.5 + 0.35 || pts[j].z > 2.6) return false;
        for (let k = j + 1; k < pts.length; k++) if (near(pts[j], pts[k])) return false;
        for (let c = 0; c < cups.length; c++) if (!busy.has(c) && near(pts[j], slots[at[c]])) return false;
      }
    }
    return true;
  }

  function planPairs(pairs) {
    for (const want of [pairs, 1]) {
      for (let attempt = 0; attempt < 40; attempt++) {
        const order = shuffled(cups.map((_, i) => i));
        let plan = [];
        let ok = true;
        for (let p = 0; p < want && ok; p++) {
          let c = order[p * 2];
          let e = order[p * 2 + 1];
          // The cup with the ball moves often enough to be worth watching.
          if (p === 0 && Math.random() < 0.55) {
            c = home;
            if (e === home) e = order[0];
          }
          const side = Math.random() < 0.5 ? 1 : -1;
          let found = null;
          search:
          for (const amp of [0.72, 0.95, 1.25, 1.6]) {
            for (const s of [side, -side]) {
              const t = plan.concat({ cup: c, a: at[c], b: at[e], k: amp * s }, { cup: e, a: at[e], b: at[c], k: amp * s });
              if (clear(t)) { found = t; break search; }
            }
          }
          if (found) plan = found; else ok = false;
        }
        if (ok) return plan;
      }
    }
    return [];
  }

  function planCycle() {
    for (let attempt = 0; attempt < 40; attempt++) {
      const o = shuffled(cups.map((_, i) => i));
      for (const amp of [0.35, 0.6, 0.9, 1.3]) {
        for (const s of [1, -1]) {
          const plan = [0, 1, 2].map((i) => ({ cup: o[i], a: at[o[i]], b: at[o[(i + 1) % 3]], k: amp * s }));
          if (clear(plan)) return plan;
        }
      }
    }
    return planPairs(1);
  }

  async function move(plan, time, back = false) {
    if (!plan.length) return;
    const still = calm();
    await tween(time, (t, dt) => {
      const u = back ? Math.sin(Math.PI * t) * 0.42 : t; // starts to go, then thinks better of it
      const e = lerp(u, smooth(u), 0.55);
      for (const m of plan) {
        const c = cups[m.cup];
        const p = path(m, e);
        const v = (p.x - c.x) / Math.max(dt, 0.001);
        c.x = p.x;
        c.z = p.z;
        c.lean = still ? 0 : lerp(c.lean, clamp(v * 0.012, -0.11, 0.11), 0.35);
        c.draw();
      }
    });
    for (const m of plan) {
      const c = cups[m.cup];
      const s = slots[back ? m.a : m.b];
      c.x = s.x;
      c.z = s.z;
      c.lean = 0;
      c.draw();
      if (!back) at[m.cup] = m.b;
    }
  }

  async function shuffle() {
    const n = movesFor(level);
    const base = calm() ? 1.25 : paceFor(level);
    startDistractions();
    for (let i = 0; i < n; i++) {
      const u = i / Math.max(n - 1, 1);
      // Slow and readable at first, then steadily quicker right up to the last move.
      const d = calm() ? base : base * lerp(1.25, 0.52, Math.pow(u, 1.15));
      along(0.2 + 0.7 * u);
      const roll = Math.random();
      if (level >= 6 && roll < 0.14 && u < 0.9) await move(planPairs(1), d * 1.1, true);
      else if (level >= 5 && cups.length >= 5 && roll < 0.34) await move(planCycle(), d * 1.2);
      else if (level >= 3 && cups.length >= 4 && roll < 0.62) await move(planPairs(2), d * 1.08);
      else await move(planPairs(1), d);
      await wait(lerp(0.1, 0, u) + 0.001);
    }
    stopDistractions();
  }

  /* ---------- Distractions ------------------------------------- */

  let noteI = Math.floor(Math.random() * NOTES.length);
  let phoneT = 0;
  let phoneOn = false;

  function showNote() {
    noteI = (noteI + 1) % NOTES.length;
    $('[data-note-title]').textContent = NOTES[noteI][0];
    $('[data-note-text]').textContent = NOTES[noteI][1];
    note.classList.add('is-on');
    aside(wait(2).then(() => note.classList.remove('is-on')));
  }

  function showPhone() {
    if (phoneOn) return;
    phoneOn = true;
    const side = Math.random() < 0.5 ? -1 : 1;
    const x = side * (width() * 0.5 + 0.05);
    phone.classList.toggle('is-left', side < 0);
    phone.classList.add('is-on');
    phone.style.zIndex = 20;
    phone.dataset.side = side;
    const start = Math.floor(rand(0, 4)) * 3;
    phoneT = 0;
    // With scale: -1 the whole offset is mirrored, so the left side is the right side seen in a mirror.
    const put = (v) => set(phone, { '--x': Math.abs(v), '--z': -1.5, '--f': (start + Math.floor(phoneT / 0.4)) % 12 });
    phone._put = put;
    phone._x = x;
    aside(tween(0.8, (u) => put(Math.abs(x) + 3 * (1 - u)), backOut));
  }

  function leavePhone() {
    if (!phoneOn) return;
    phoneOn = false;
    const from = Math.abs(phone._x);
    aside(tween(0.5, (u) => phone._put(from + 4 * u), quadIn).then(() => phone.classList.remove('is-on')));
  }

  function startDistractions() {
    if (level < 2 || !distract.checked || calm()) return;
    const kinds = level >= 3 ? ['note', 'phone'] : ['note'];
    const gap = [Math.max(2.6 - level * 0.12, 1.1), Math.max(4.4 - level * 0.2, 2)];
    let next = rand(0.5, 1.2);
    let lastKind = '';
    onTick = (dt) => {
      if (phoneOn) {
        phoneT += dt;
        if (phoneT > 0.8) phone._put(phone._x);
      }
      next -= dt;
      if (next > 0 || !distract.checked) return;
      next = rand(gap[0], gap[1]);
      let kind = kinds[Math.floor(Math.random() * kinds.length)];
      if (kind === lastKind && kinds.length > 1) kind = kinds[(kinds.indexOf(kind) + 1) % kinds.length];
      lastKind = kind;
      if (kind === 'note') showNote(); else showPhone();
    };
  }

  function stopDistractions() {
    onTick = null;
    leavePhone();
    note.classList.remove('is-on');
  }

  /* ---------- The answer --------------------------------------- */

  function ask() {
    // Reading order on screen: back row first, left to right. Tab, arrows and digits follow it.
    const order = cups.slice().sort((p, q) => p.z - q.z || p.x - q.x);
    order.forEach((c, i) => {
      c.el.disabled = false;
      c.el.setAttribute('aria-label', `Cup ${i + 1} of ${order.length}`);
      world.append(c.el);
    });
    root.classList.add('is-asking');
    if (document.activeElement === go) order[0].el.focus({ preventScroll: true });
    return new Promise((done, fail) => {
      choose = { done, fail, order };
    }).finally(() => {
      choose = null;
      root.classList.remove('is-asking');
      if (cups.some((c) => c.el === document.activeElement)) go.focus({ preventScroll: true });
      cups.forEach((c) => { c.el.disabled = true; });
    });
  }

  function answer(c) { if (choose) choose.done(c); }

  root.addEventListener('keydown', (e) => {
    if (!choose || e.metaKey || e.ctrlKey || e.altKey) return;
    const { order } = choose;
    const i = order.findIndex((c) => c.el === document.activeElement);
    if (/^[1-9]$/.test(e.key) && order[e.key - 1]) {
      e.preventDefault();
      answer(order[e.key - 1]);
      return;
    }
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    order[i < 0 ? 0 : (i + step + order.length) % order.length].el.focus();
  });

  async function playRound() {
    along(0);
    roundText.textContent = `Round ${round + 1} of ${ROUNDS}`;
    if (cups.length !== countFor(level) || !cups[0].el.classList.contains(finishFor(level))) await swapSet();
    home = Math.floor(Math.random() * cups.length);
    prompt('Watch the ball');
    await wait(0.15);
    await hideBall();
    await wait(0.2);
    prompt('Follow it');
    await shuffle();
    await wait(0.2);
    prompt('Where is the ball?');
    sub.textContent = matchMedia('(hover: hover)').matches ? 'Pick a cup. The arrow keys and Enter work too.' : 'Tap a cup.';
    const pick = await ask();
    sub.textContent = '';
    const target = cups[home];
    Object.assign(b, { x: target.x, z: target.z, y: 0.27 });
    drawBall();
    ballBehind(target);
    showBall(true);
    if (pick === target) {
      await lift(target);
      best = Math.max(best, level);
      prompt('There it is', 'good');
      ringAt(target.x, target.z);
      along(1);
      if (!calm()) {
        for (const h of [0.5, 0.2, 0.07]) {
          await tween(0.3, (u) => { b.y = 0.27 + 4 * u * (1 - u) * h; drawBall(); });
        }
      }
      await wait(calm() ? 1.2 : 0.35);
      level += STRIDE;
    } else {
      await lift(pick);
      prompt('Not this one');
      along(1);
      await wait(0.4);
      await lift(target);
      await wait(1.1);
      if (round < ROUNDS - 1) await lower(pick);
    }
    round += 1;
    if (round < ROUNDS) {
      await lower(target);
      showBall(false);
    }
  }

  function result() {
    if (best) prompt(`You followed it through ${movesFor(best)} moves`, 'good');
    else prompt('The cups won this time');
    const quick = best && !calm() ? `The quickest one took ${quickestFor(best).toFixed(1)} seconds. ` : '';
    sub.textContent = `${quick}A Harvard lab played this with students and a parrot named Griffin. Their cups made 4 moves at most, though there were up to 4 colors to keep track of. (Pailian and others, 2020)`;
  }

  async function start() {
    running = true;
    level = 1;
    best = 0;
    round = 0;
    phone.classList.add('is-ready');
    hud.hidden = false;
    sub.textContent = '';
    go.textContent = 'Stop';
    go.classList.add('is-quiet');
    if (root.getBoundingClientRect().top < 0) root.scrollIntoView({ block: 'start', behavior: calm() ? 'auto' : 'smooth' });
    try {
      while (round < ROUNDS) await playRound();
      result();
      go.textContent = 'Play again';
    } catch (e) {
      if (e !== STOPPED) throw e;
      prompt('Stopped');
      sub.textContent = 'Start again whenever you like.';
      go.textContent = 'Start the shuffle';
      hud.hidden = true;
      tidy();
    }
    running = false;
    go.classList.remove('is-quiet');
  }

  /* After a stop: every cup back on the table, the ball in front of them. */
  function tidy() {
    note.classList.remove('is-on');
    phone.classList.remove('is-on');
    phoneOn = false;
    layOut();
    cups.forEach((c) => c.remove());
    cups = slots.map((s) => new Cup(s, finishFor(level)));
    at = slots.map((_, i) => i);
    world.querySelectorAll('[data-rest]').forEach((el) => el.remove());
    Object.assign(b, { x: 0.65, z: slots[slots.length - 1].z + 1.1, y: 0.27, turn: 7 });
    drawBall();
    showBall(true);
  }

  go.addEventListener('click', () => {
    if (!running) { start(); return; }
    if (choose) choose.fail(STOPPED);
    dropAll();
  });

  distract.addEventListener('change', () => {
    if (distract.checked) return;
    note.classList.remove('is-on');
    leavePhone();
  });

  function motionNote() {
    toggle.hidden = calm();
    if (!running && calm()) sub.textContent = 'Your device asks for less motion, so the cups move slowly here and nothing pops up.';
  }
  calmQuery.addEventListener('change', motionNote);
  go.hidden = false;
  motionNote();
})();
