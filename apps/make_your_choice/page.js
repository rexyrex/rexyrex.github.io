/* Make Your Choice page: the first two decisions of Exam Day, played with
   the game's own clips, and one ending per chapter that plays on request.
   Story text is the game's (lib/game/chapters/exam_day.dart): after a story
   change, render the clips again and copy the words. Dependency-free. */
(function () {
  'use strict';

  var CLIPS = '/apps/make_your_choice/clips/';
  var still = window.matchMedia('(prefers-reduced-motion: reduce)');
  var muted = true;

  // ---------- The story ----------
  var KINDS = {
    hurt: ['🤕', 'Hurt', '#ff8a3c'],
    doom: ['💀', 'Dead', '#ff3b5c'],
    lost: ['🌫️', 'Missing', '#7d8cc4'],
    shame: ['😳', 'Humiliated', '#ff5fc8'],
    busted: ['🚨', 'Busted', '#3d7bff']
  };
  var SCENES = [
    {
      clip: 'exam-alarm', say: "8:40 AM. Exam at 9. You're asleep.",
      choices: [
        { icon: '🪟', label: 'Shortcut: out the window', clip: 'exam-window', kind: 'hurt', stamp: 'In a cast', title: 'Shortcut', say: 'Second floor. The bushes broke your fall. And your leg.', tip: 'Doors exist for a reason.' },
        { icon: '🚿', label: 'Quick shower first', clip: 'exam-shower', kind: 'doom', stamp: 'Deceased', title: 'Soap Opera', say: 'You found the soap. With your foot.', tip: 'Shower later. Live longer.' },
        { icon: '🏃', label: 'Run now. Pants later.', clip: 'exam-awake', stamp: 'Awake', say: 'Out the door by 8:41. Pants in hand.' },
        { icon: '📱', label: "Text: 'Running late!'", clip: 'exam-snooze', kind: 'lost', stamp: 'Absent', title: 'Running Late', say: "You texted 'running late!' Then rested your eyes. It's July now.", tip: 'Text from the bus, not the bed.' }
      ]
    },
    {
      clip: 'exam-bus', say: '8:47. The bus is leaving without you!',
      choices: [
        { icon: '📞', label: 'Call Mom for a ride', clip: 'exam-mom', kind: 'shame', stamp: 'Humiliated', title: 'Mom Mode', say: 'Mom honked. Mom waved. Mom yelled it. In front of everyone.', tip: 'Some rides cost more than gas.' },
        { icon: '🏃', label: 'Chase the bus!', clip: 'exam-on-board', stamp: 'On board', say: 'You ran. The driver felt sorry for you.' },
        { icon: '🚕', label: 'Flag down a taxi', clip: 'exam-getaway', kind: 'busted', stamp: 'Accomplice', title: 'Getaway Car', say: 'It stopped instantly. Not a taxi. A getaway car. With you in it.', tip: 'Real taxis say TAXI on top.' },
        { icon: '🛹', label: "Borrow a kid's skateboard", clip: 'exam-skate', kind: 'doom', stamp: 'Deceased', title: 'Kickflip', say: "You've never skated before. It showed.", tip: 'Skateboards are not taxis.' }
      ]
    },
    { clip: 'exam-test', say: '9:00. Question 1. You know nothing.' }
  ];

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  // ---------- The playable scene ----------
  var game = document.querySelector('[data-game]');
  if (game) (function () {
    var $ = function (name) { return game.querySelector('[data-' + name + ']'); };
    var stage = $('stage'), poster = $('still'), freeze = $('freeze'), video = $('video');
    var stamp = $('stamp'), replay = $('replay'), sound = $('sound');
    var say = $('say'), list = $('choices'), report = $('report'), live = $('live');
    var track = $('track').children, failsOut = $('fails');

    var at = 0;          // which decision is on screen
    var fails = 0;
    var tried = {};      // clips of the wrong choices already seen
    var token = 0;       // the clip on show; late events of an older one are dropped
    var finish = null;   // what to do when it ends; null once it has
    var guard = 0;
    var warmed = {};
    var keep = [];

    function hold() {
      // Keep the last picture up while the next clip loads.
      if (video.readyState >= 2 && video.classList.contains('is-on')) {
        freeze.getContext('2d').drawImage(video, 0, 0, freeze.width, freeze.height);
        freeze.hidden = false;
        poster.hidden = true;
      }
      video.classList.remove('is-on');
    }

    function done(id) {
      if (id !== token || !finish) return;
      clearTimeout(guard);
      var next = finish;
      finish = null;
      replay.classList.remove('is-skip');
      $('replay-label').textContent = 'Watch again';
      next();
    }

    function play(clip, then) {
      hold();
      var id = ++token;
      finish = then;
      stamp.hidden = true;
      stamp.classList.remove('is-tucked');
      replay.hidden = false;
      replay.classList.add('is-skip');
      $('replay-label').textContent = 'Skip';
      video.muted = muted;
      video.src = CLIPS + clip + '.mp4';
      clearTimeout(guard);
      guard = setTimeout(function () { done(id); }, 14000);

      video.onloadeddata = function () {
        if (id !== token) return;
        if (still.matches) video.currentTime = Math.max(0, video.duration - 0.05);
        else video.classList.add('is-on');
      };
      video.onseeked = function () {
        if (id !== token) return;
        video.classList.add('is-on');
        if (still.matches) done(id);
      };
      video.onended = function () { done(id); };
      video.onerror = function () { done(id); };
      if (still.matches) { video.load(); return; }
      var p = video.play();
      if (p && p.catch) p.catch(function (err) {
        // A newer clip took over (AbortError): that one looks after itself.
        if (id === token && err && err.name === 'NotAllowedError') done(id);
      });
    }

    function slam(text, colour) {
      stamp.textContent = text;
      stamp.style.setProperty('--stamp', colour);
      stamp.hidden = false;
      // restart the animation
      void stamp.offsetWidth;
      stamp.classList.add('is-tucked');
    }

    function marks(failed) {
      for (var i = 0; i < track.length; i++) {
        track[i].className = i < at ? 'is-done' : i === at ? (failed ? 'is-fail' : 'is-now') : '';
      }
      failsOut.textContent = fails + (fails === 1 ? ' fail' : ' fails');
    }

    function warm() {
      var c = navigator.connection;
      if (still.matches || (c && c.saveData) || !SCENES[at].choices) return;
      SCENES[at].choices.forEach(function (o) {
        if (warmed[o.clip]) return;
        warmed[o.clip] = true;
        var v = el('video');
        v.preload = 'auto';
        v.muted = true;
        v.src = CLIPS + o.clip + '.mp4';
        keep.push(v);
      });
    }

    function button(label, cls, act) {
      var b = el('button', 'mc-btn ' + cls, label);
      b.type = 'button';
      b.addEventListener('click', act);
      return b;
    }

    function open(nodes, focus) {
      report.textContent = '';
      nodes.forEach(function (n) { report.appendChild(n); });
      report.hidden = false;
      list.hidden = true;
      say.hidden = true;
      if (focus) focus.focus({ preventScroll: true });
    }

    function choices() {
      report.hidden = true;
      say.hidden = false;
      list.hidden = false;
      say.textContent = SCENES[at].say;
      list.textContent = '';
      SCENES[at].choices.forEach(function (o) {
        var li = el('li'), b = el('button', 'mc-choice');
        b.type = 'button';
        var i = el('i', '', o.icon);
        i.setAttribute('aria-hidden', 'true');
        b.appendChild(i);
        b.appendChild(el('span', '', o.label));
        if (tried[o.clip]) b.appendChild(el('em', '', 'Tried'));
        b.addEventListener('click', function () { choose(o, b); });
        li.appendChild(b);
        list.appendChild(li);
      });
    }

    function scene(n, focus) {
      at = n;
      marks(false);
      var s = SCENES[n];
      live.textContent = s.say;
      if (s.choices) {
        choices();
        play(s.clip, warm);
        if (focus) list.querySelector('button').focus({ preventScroll: true });
      } else {
        play(s.clip, function () {});
        teaser();
      }
      show();
    }

    // On a phone the picture may have scrolled away under the top bar.
    function show() {
      if (stage.getBoundingClientRect().top < 52) stage.scrollIntoView({ block: 'start', behavior: still.matches ? 'auto' : 'smooth' });
    }

    function choose(o, b) {
      if (list.classList.contains('is-picked')) return;
      list.classList.add('is-picked');
      b.classList.add('is-mine');
      show();
      play(o.clip, function () {
        list.classList.remove('is-picked');
        if (o.kind) wrong(o); else right(o);
      });
    }

    function wrong(o) {
      var k = KINDS[o.kind];
      fails++;
      tried[o.clip] = true;
      marks(true);
      slam(o.stamp, k[2]);
      var pill = el('p', 'mc-pill', k[0] + ' ' + k[1]);
      pill.style.setProperty('--stamp', k[2]);
      var tip = el('p', 'mc-tip');
      tip.appendChild(el('b', '', 'Pro tip'));
      tip.appendChild(document.createTextNode(o.tip));
      var again = button('Try again', 'is-lemon', function () {
        marks(false);
        choices();
        hold();
        play(SCENES[at].clip, warm);
        list.querySelector('button').focus({ preventScroll: true });
      });
      live.textContent = k[1] + '. ' + o.title + '. ' + o.say + ' Pro tip: ' + o.tip;
      open([pill, el('p', 'mc-title mc-chunk', o.title), el('p', 'mc-line', o.say), tip, again], again);
    }

    function right(o) {
      slam(o.stamp, '#22cf86');
      var on = button('Keep going', 'is-mint', function () { scene(at + 1, true); });
      live.textContent = o.stamp + '. ' + o.say;
      open([el('p', 'mc-title mc-chunk', 'That worked!'), el('p', 'mc-line', o.say), on], on);
    }

    function teaser() {
      var get = document.querySelector('.mc-get').cloneNode(true);
      get.classList.remove('mc-get');
      var again = button('Start over', 'is-plain', function () { fails = 0; tried = {}; scene(0, true); });
      open([
        el('p', 'mc-title mc-chunk', '9:00. Question 1.'),
        el('p', 'mc-line', 'You know nothing. Do you peek at the nerd\'s test, fake being sick, or guess C for everything?'),
        el('p', 'mc-line', 'Six more decisions in Exam Day are waiting in the app.'),
        get, again
      ], null);
    }

    replay.addEventListener('click', function () {
      if (finish) {
        // Skip to the end, as a tap on the picture does in the game.
        video.pause();
        if (video.duration) video.currentTime = Math.max(0, video.duration - 0.05);
        done(token);
      } else if (video.src) {
        video.currentTime = 0;
        video.play().catch(function () {});
      }
    });
    stage.addEventListener('click', function (e) {
      if (e.target.closest('button') || replay.hidden) return;
      replay.click();
    });

    sound.addEventListener('click', function () {
      muted = !muted;
      sound.setAttribute('aria-pressed', String(!muted));
      video.muted = muted;
      document.querySelectorAll('.mc-pic video').forEach(function (v) { v.muted = muted; });
    });

    sound.hidden = false;
    choices();
    play(SCENES[0].clip, warm);
  })();

  // ---------- One ending per chapter ----------
  document.querySelectorAll('.mc-pic').forEach(function (pic) {
    var b = pic.querySelector('.mc-play'), v = null;
    b.addEventListener('click', function () {
      document.querySelectorAll('.mc-pic video').forEach(function (o) { if (o !== v) o.pause(); });
      if (!v) {
        v = el('video');
        v.playsInline = true;
        v.width = v.height = 640;
        v.setAttribute('aria-hidden', 'true');
        v.src = pic.dataset.clip;
        v.addEventListener('playing', function () { pic.classList.add('is-playing', 'is-seen'); });
        v.addEventListener('pause', function () { pic.classList.remove('is-playing'); });
        pic.insertBefore(v, b);
      }
      v.muted = muted;
      if (!v.paused) { v.pause(); return; }
      if (v.ended || still.matches) v.currentTime = 0;
      v.play().catch(function () { pic.classList.add('is-seen'); });
    });
  });
})();
