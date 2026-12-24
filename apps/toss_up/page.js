/* TossUp page: the list and the picker drive the app's own simulation,
   which runs in a frame inside the phone (/apps/toss_up/play/). It is only
   fetched when someone asks for it: until then the phone shows a capture. */
(function () {
  'use strict';

  var form = document.querySelector('[data-table]');
  if (!form) return;
  var $ = function (name) { return form.querySelector('[data-' + name + ']'); };
  var screen = $('screen'), stage = $('stage'), go = $('go'), chip = $('chip'), sound = $('sound');
  var result = $('result'), without = $('without'), odds = $('odds'), status = $('status');
  var rows = Array.prototype.slice.call(form.querySelectorAll('[data-options] li'));

  // as in the app: lib/models/scenario.dart
  var DECIDERS = {
    claw: { title: 'Claw Machine', thing: 'claw', act: 'Drop', run: 'Grabbing…', lead: 'Inside the capsule' },
    race: { title: 'Marble Race', thing: 'race', act: 'Race', run: 'Racing…', lead: 'Won the race' },
    wheel: { title: 'Prize Wheel', thing: 'wheel', act: 'Spin', run: 'Spinning…', lead: 'The wheel stopped on' },
    plinko: { title: 'Plinko', thing: 'board', act: 'Drop', run: 'Bouncing…', lead: 'Landed in' },
    sumo: { title: 'Knockout Arena', thing: 'arena', act: 'Fight', run: 'Fighting…', lead: 'Last one standing' },
    lottery: { title: 'Lottery Drum', thing: 'drum', act: 'Draw', run: 'Mixing…', lead: 'Drawn' },
    darts: { title: 'Darts', thing: 'dartboard', act: 'Throw', run: 'In flight…', lead: 'The dart hit' },
    bottle: { title: 'Spin the Bottle', thing: 'bottle', act: 'Spin', run: 'Spinning…', lead: 'The bottle points at' },
    coin: { title: 'Coin Flip', thing: 'coin', act: 'Flip', run: 'Flipping…', lead: 'Landed on', scene: 'dice', params: { die: 'coin', count: 1, skin: 'gold' } },
    dice: { title: 'Dice Roll', thing: 'dice', act: 'Roll', run: 'Rolling…', lead: 'You rolled', scene: 'dice', params: { die: 'd6', count: 2, skin: 'ivory' } }
  };
  var COLORS = ['#ff5a5f', '#ffb400', '#3ddc97', '#2ec4f1', '#9b5de5', '#f15bb5'];

  var frame = null;     // the iframe, once asked for
  var engine = null;    // window.TossUp inside it
  var session = 0;      // number of the scene on show; late messages from an older one are dropped
  var phase = 'poster'; // poster | loading | ready | running | done | broken
  var out = {};         // numbers left out of the next round
  var lineup = [];      // what the scene on show was built from
  var muted = true;
  var watchdog = 0;

  function decider() {
    var id = form.querySelector('input[name="decider"]:checked').value;
    var d = DECIDERS[id];
    return { id: id, d: d };
  }

  function choices() {
    var all = rows.map(function (li, i) {
      return { label: li.querySelector('input').value.trim(), color: COLORS[i], num: i + 1 };
    }).filter(function (o) { return o.label; });
    var id = decider().id;
    if (id === 'dice') return [];
    if (id === 'coin') {
      all = all.slice(0, 2);
      while (all.length < 2) all.push({ label: all.length ? 'Tails' : 'Heads', color: COLORS[all.length], num: all.length + 1 });
      return all;
    }
    var left = all.filter(function (o) { return !out[o.num]; });
    if (left.length >= 2) return left;
    // fewer than two names: numbered, like the app's own empty list
    return all.length >= 2 ? all : COLORS.slice(0, 4).map(function (c, i) { return { label: all[i] ? all[i].label : '', color: c, num: i + 1 }; });
  }

  function describe() {
    var id = decider().id, list = choices();
    rows.forEach(function (li, i) {
      li.classList.toggle('is-empty', !li.querySelector('input').value.trim());
      li.classList.toggle('is-out', !!out[i + 1] && id !== 'coin' && id !== 'dice');
    });
    odds.textContent = id === 'dice' ? 'The dice roll numbers, so your list waits.'
      : id === 'coin' ? 'The coin uses your first two. Each has exactly a 1 in 2 chance.'
      : 'Each choice has exactly a 1 in ' + list.length + ' chance.';
  }

  function show(next) {
    phase = next;
    var d = decider().d;
    chip.textContent = d.title;
    result.hidden = phase !== 'done';
    go.disabled = phase === 'loading' || phase === 'running' || phase === 'broken';
    go.textContent = phase === 'poster' ? 'Set up the ' + d.thing
      : phase === 'loading' ? 'Setting up the ' + d.thing + '…'
      : phase === 'running' ? d.run
      : phase === 'done' ? d.act + ' again'
      : phase === 'broken' ? 'No 3D in this browser'
      : d.act;
    sound.hidden = phase === 'poster' || phase === 'broken';
  }

  function broken() {
    clearTimeout(watchdog);
    screen.classList.remove('is-live');
    if (frame) frame.remove();
    frame = engine = null;
    show('broken');
    status.textContent = 'The simulation could not start in this browser. The picture is from the app.';
  }

  function build() {
    if (!engine) return;
    var d = decider().d;
    lineup = choices();
    session += 1;
    show('loading');
    engine.load({
      n: session, scene: d.scene || decider().id, options: lineup, params: d.params || {},
      insets: { top: 104, bottom: 108 }, muted: muted
    });
  }

  function start() {
    show('loading');
    status.textContent = 'Loading the simulation.';
    frame = document.createElement('iframe');
    frame.title = 'TossUp simulation';
    frame.src = '/apps/toss_up/play/';
    frame.addEventListener('error', broken);
    stage.insertBefore(frame, stage.firstChild);
    watchdog = setTimeout(broken, 30000);
  }

  function finished(m) {
    var d = decider(), win = lineup[m.winner], color, name, num;
    if (d.id === 'dice') {
      name = String(m.total); num = null; color = '#efe9dc';
    } else if (win) {
      name = win.label || 'Number ' + win.num; num = win.num; color = win.color;
    } else return;
    result.style.setProperty('--c', color);
    $('lead').textContent = d.d.lead;
    $('winner').textContent = name;
    $('winner').classList.toggle('is-long', name.length > 10);
    $('num').textContent = num || '';
    $('num').hidden = !num;
    // the coin has two sides and the dice have no names to leave out
    var can = num && d.id !== 'coin' && lineup.length > 2;
    without.hidden = !can;
    without.textContent = can ? 'Next round without ' + name : '';
    without.value = num || '';
    status.textContent = d.d.lead + ': ' + name + '.';
  }

  window.addEventListener('message', function (e) {
    if (!frame || e.source !== frame.contentWindow || e.origin !== location.origin || !e.data || !e.data.tossup) return;
    var m;
    try { m = JSON.parse(e.data.tossup); } catch (err) { return; }
    if (m.type === 'ready') {
      engine = frame.contentWindow.TossUp;
      build();
      return;
    }
    if (m.type === 'error') { if (phase === 'loading') broken(); return; }
    if (m.n !== session) return;
    if (m.type === 'loaded') {
      clearTimeout(watchdog);
      screen.classList.add('is-live');
      if (phase === 'loading') show('ready');
      visible();
    } else if (m.type === 'phase') {
      if (m.phase === 'resetting') show('running');
      else if (m.phase === 'ready' && phase === 'loading') return; // wait for 'loaded'
      else if (m.phase !== 'done') show(m.phase);
      else show('done');
    } else if (m.type === 'result') finished(m);
  });

  go.addEventListener('click', function () {
    if (phase === 'poster') start();
    else if (phase === 'ready') engine.command('go');
    else if (phase === 'done') engine.command('again');
  });

  without.addEventListener('click', function () {
    out[without.value] = true;
    describe();
    build();
    go.focus({ preventScroll: true });
  });

  sound.addEventListener('click', function () {
    muted = !muted;
    sound.setAttribute('aria-pressed', String(!muted));
    if (engine) engine.setMuted(muted);
  });

  var typing = 0;
  form.addEventListener('input', function (e) {
    if (e.target.name === 'decider') return;
    out = {};
    describe();
    clearTimeout(typing);
    typing = setTimeout(function () { if (engine) build(); }, 500);
  });

  form.addEventListener('change', function (e) {
    if (e.target.name !== 'decider') return;
    out = {};
    describe();
    if (engine) build();
    else if (phase === 'poster') start();
  });

  form.addEventListener('submit', function (e) { e.preventDefault(); });

  // The app's screen is 411 px wide; scale it into whatever the frame is.
  function fit() { stage.style.setProperty('--k', screen.clientWidth / 411); }
  fit();
  if (window.ResizeObserver) new ResizeObserver(fit).observe(screen);
  else window.addEventListener('resize', fit);

  // No drawing while nobody can see it.
  var inView = true;
  function visible() { if (engine) engine.pause(document.hidden || !inView); }
  document.addEventListener('visibilitychange', visible);
  if (window.IntersectionObserver) {
    new IntersectionObserver(function (list) { inView = list[list.length - 1].isIntersecting; visible(); }).observe(screen);
  }

  // A browser may restore the form after a reload.
  describe();
  show('poster');
})();
