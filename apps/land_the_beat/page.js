/* Land the Beat: one playable round of level 7 (96 BPM, 8 beats heard, land on
   beat 16). Every sound is made here with WebAudio and every judgement is taken
   from the audio clock, so a slow frame never moves the beat. */
(function () {
  'use strict';

  var BPM = 96, BEAT = 60 / BPM, HEARD = 8, TARGET = 16, COUNT_IN = 4;
  // the app's windows for this level, in seconds
  var PERFECT = 0.0394, GREAT = 0.0854, GOOD = 0.1577;

  var stage = document.getElementById('lb-stage');
  if (!stage) return;
  var pad = document.getElementById('lb-pad');
  var label = document.getElementById('lb-pad-label');
  var word = document.getElementById('lb-word');
  var note = document.getElementById('lb-note');
  var lane = document.getElementById('lb-lane');
  var ring = document.getElementById('lb-tap');
  var dots = Array.prototype.slice.call(lane.querySelectorAll('li'));
  var AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) {
    pad.disabled = true;
    say('No sound here', 'This browser can’t play the round. The app can.');
    return;
  }

  var ctx = null, noise = null, out = null, raf = 0;
  var state = 'ready', start = 0, doneAt = -1e9, best = null, voices = [];

  function say(w, n) { word.textContent = w; note.textContent = n; }
  function set(s) { state = s; stage.dataset.state = s; }

  // ---------------------------------------------------------------- sound

  function open() {
    if (ctx) return;
    ctx = new AC({ latencyHint: 'interactive' });
    out = ctx.createDynamicsCompressor();
    out.threshold.value = -14;
    out.connect(ctx.destination);
    var len = Math.floor(ctx.sampleRate * 1.5);
    noise = ctx.createBuffer(1, len, ctx.sampleRate);
    var d = noise.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  function env(t, peak, decay) {
    var g = ctx.createGain();
    g.gain.setValueAtTime(peak, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + decay);
    g.connect(out);
    return g;
  }

  function tone(t, from, to, peak, decay, type) {
    var o = ctx.createOscillator();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + Math.min(decay, 0.12));
    o.connect(env(t, peak, decay));
    o.start(t);
    o.stop(t + decay + 0.02);
    voices.push(o);
  }

  function hiss(t, type, freq, peak, decay) {
    var s = ctx.createBufferSource(), f = ctx.createBiquadFilter();
    s.buffer = noise;
    f.type = type;
    f.frequency.value = freq;
    s.connect(f);
    f.connect(env(t, peak, decay));
    s.start(t, Math.random() * 0.2);
    s.stop(t + decay + 0.02);
    voices.push(s);
  }

  var kick = function (t) { tone(t, 150, 46, 0.95, 0.26); };
  var snare = function (t) { hiss(t, 'highpass', 1500, 0.42, 0.16); tone(t, 210, 170, 0.3, 0.09, 'triangle'); };
  var hat = function (t, v) { hiss(t, 'highpass', 7800, v, 0.045); };
  var crash = function (t) { hiss(t, 'highpass', 4200, 0.4, 1.2); };
  var stick = function (t, one) { tone(t, one ? 1900 : 1500, one ? 1800 : 1400, 0.35, 0.05, 'square'); };

  function bar(t0, withKick) {
    for (var e = 0; e < 8; e++) hat(t0 + e * BEAT / 2, e % 2 ? 0.1 : 0.2);
    if (withKick) kick(t0);
    kick(t0 + 1.5 * BEAT);
    kick(t0 + 2.5 * BEAT);
    snare(t0 + BEAT);
    snare(t0 + 3 * BEAT);
  }

  function hush() {
    voices.forEach(function (v) { try { v.stop(); } catch (e) { /* already over */ } });
    voices = [];
  }

  /** The moment being heard at performance time [ms]: the audio clock, minus
      the time sound takes to leave the speaker. */
  function heardAt(ms) {
    if (ctx.getOutputTimestamp) {
      var s = ctx.getOutputTimestamp();
      if (s.performanceTime > 0 && s.contextTime > 0) return s.contextTime + (ms - s.performanceTime) / 1000;
    }
    return ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0) - (performance.now() - ms) / 1000;
  }

  var beatTime = function (n) { return start + (n - 1) * BEAT; };

  // ---------------------------------------------------------------- round

  function begin() {
    open();
    hush();
    ctx.resume().then(function () {
      start = ctx.currentTime + 0.25 + COUNT_IN * BEAT;
      for (var c = 0; c < COUNT_IN; c++) stick(start - (COUNT_IN - c) * BEAT, c === 0);
      crash(start);
      bar(start, true);
      bar(start + 4 * BEAT, true);
      // the band comes back on the target, wherever you tap
      crash(beatTime(TARGET));
      kick(beatTime(TARGET));
      bar(beatTime(TARGET + 1), true);
      dots.forEach(function (d) { d.classList.remove('is-lit', 'is-now'); });
      ring.hidden = true;
      set('count');
      label.textContent = 'Listen';
      say('Listen', 'Count along: the drums stop after beat 8.');
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(frame);
    });
  }

  function frame() {
    var t = heardAt(performance.now());
    var beat = Math.floor((t - start) / BEAT) + 1;
    if (state === 'count' || state === 'silent') {
      dots.forEach(function (d, i) {
        var n = i + 1;
        d.classList.toggle('is-lit', n <= HEARD && t >= beatTime(n));
        d.classList.toggle('is-now', n === beat && n <= HEARD);
      });
      // the pad breathes only while there is something to hear
      var into = ((t - start) % BEAT + BEAT) % BEAT;
      pad.style.setProperty('--pulse', beat <= HEARD ? Math.exp(-into / 0.12).toFixed(3) : 0);
      if (state === 'count' && t >= beatTime(HEARD) + BEAT / 2) {
        set('silent');
        label.textContent = 'Tap';
        say('Keep counting', 'Tap on beat 16.');
      }
      if (t > beatTime(TARGET) + 1.5 * BEAT) return finish(null);
    }
    raf = requestAnimationFrame(frame);
  }

  function finish(t) {
    doneAt = performance.now();
    cancelAnimationFrame(raf);
    pad.style.setProperty('--pulse', 0);
    set('done');
    label.textContent = 'Again';
    dots[TARGET - 1].classList.add('is-lit');
    if (t === null) return say('Too late', 'Beat 16 was the cymbal crash you just heard.');

    var off = t - beatTime(TARGET), ms = Math.round(Math.abs(off) * 1000);
    var beat = (t - start) / BEAT + 1, near = Math.round(beat);
    place(beat);
    var where = ms === 0 ? 'Dead on beat 16.' : ms + ' ms ' + (off < 0 ? 'early' : 'late') + '.';
    if (near !== TARGET) return say('You landed on beat ' + near, Math.abs(near - TARGET) === 1 ? 'One beat ' + (near < TARGET ? 'early' : 'late') + '. Count the silent beats out loud.' : 'Count the silent beats out loud: nine, ten, eleven…');
    var a = Math.abs(off);
    var w = a <= PERFECT ? 'Perfect' : a <= GREAT ? 'Great' : a <= GOOD ? 'Good' : 'Close';
    var record = best === null || ms < best;
    if (record) best = ms;
    say(w, where + (a <= PERFECT ? ' Three stars in the app.' : off < 0 ? ' You rushed the silence a little.' : ' You dragged a little.') + (record ? '' : ' Best here: ' + best + ' ms.'));
    stage.dataset.grade = a <= PERFECT ? 'perfect' : a <= GOOD ? 'good' : 'miss';
  }

  /** Puts the ring where the tap fell between the dots. */
  function place(beat) {
    var n = Math.max(1, Math.min(TARGET, Math.round(beat)));
    var box = lane.getBoundingClientRect();
    var mid = function (i) {
      var r = dots[i - 1].firstElementChild.getBoundingClientRect();
      return { x: r.left + r.width / 2 - box.left, y: r.top + r.height / 2 - box.top };
    };
    var at = mid(n), step = mid(2).x - mid(1).x;
    ring.style.left = at.x + Math.max(-0.5, Math.min(0.5, beat - n)) * step + 'px';
    ring.style.top = at.y + 'px';
    ring.hidden = false;
  }

  function press(ms) {
    if (state === 'silent') return finish(heardAt(ms));
    if (state === 'ready' || state === 'done') {
      delete stage.dataset.grade;
      begin();
    }
  }

  // the tap that lands the beat must not also press the button again
  function justFinished() { return performance.now() - doneAt < 600; }

  pad.addEventListener('pointerdown', function (e) {
    if (!e.button && state === 'silent') press(e.timeStamp);
  });
  // starting waits for the click: browsers only allow sound after one
  pad.addEventListener('click', function (e) {
    if (state !== 'silent' && !(state === 'done' && justFinished())) press(e.timeStamp);
  });

  document.addEventListener('keydown', function (e) {
    if (e.code !== 'Space' || e.repeat || state === 'ready') return;
    if (state === 'silent') { e.preventDefault(); press(e.timeStamp); }
    else if (state === 'count') e.preventDefault();
  });
  document.addEventListener('keyup', function (e) {
    if (e.code === 'Space' && justFinished()) e.preventDefault();
  });

  // a round can't be judged while the page is hidden
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden || (state !== 'count' && state !== 'silent')) return;
    cancelAnimationFrame(raf);
    hush();
    set('ready');
    label.textContent = 'Start';
    say('Round stopped', 'You left the page. Start again when you’re ready.');
  });
})();
