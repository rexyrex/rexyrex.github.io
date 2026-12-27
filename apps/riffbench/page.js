/* Riffbench, /apps/riffbench/: "Hear it slow".
   Four bars of the app's demo song, rendered by the app's own engine at each
   speed (tool/site/ in the app's repository). Both ways of slowing down run at
   the same time and only one is let through, so the switch falls on the same
   beat. Nothing is fetched before the first press of play. */
(() => {
  'use strict';
  const RATE = 48000, PAD = 4800;                              // cut_clips.py: music before and after the loop
  const LOOP = { 100: 426667, 75: 568889, 50: 853334 };        // frames of the four bars at each speed
  const BPM = 108, BEATS = 16, SNARES = [1, 3, 5, 7, 9, 11], JOIN = 240;
  const WORDS = {
    crisp: 'Riffbench: the snare still cracks, and you can count the hi-hats. Now switch to the usual way.',
    usual: 'The usual way: the snare loses its front, and the hi-hat turns into a wash. Now switch back.',
    whole: 'This is the recording itself, so both sound the same. Slow it down to hear them part.',
  };

  const $ = (s) => document.querySelector(s);
  const desk = $('[data-desk]'), play = $('[data-play]'), head = $('[data-head]'), loop = $('[data-loop]'), listen = $('[data-listen]');
  if (!desk || !(window.AudioContext || window.webkitAudioContext)) return;
  const hits = [...loop.querySelectorAll('.rb-hit')], calm = matchMedia('(prefers-reduced-motion: reduce)');
  const chosen = (name) => desk.querySelector(`input[name="${name}"]:checked`).value;

  let ctx, on = false, at = 0, passes = 0, voice = null, turn = 0, width = 0, frame = 0;
  const files = new Map(), buffers = new Map();

  const nameOf = (speed, way) => `chorus-${speed}-${speed === '100' ? 'crisp' : way}`;
  function file(name) {
    if (!files.has(name)) {
      const f = fetch(`/apps/riffbench/snd/${name}.m4a`).then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); });
      f.catch(() => files.delete(name));
      files.set(name, f);
    }
    return files.get(name);
  }
  function sound(name, frames) {
    if (!buffers.has(name)) {
      const b = file(name).then((d) => ctx.decodeAudioData(d.slice(0))).then((buffer) => close(buffer, frames));
      b.catch(() => buffers.delete(name));
      buffers.set(name, b);
    }
    return buffers.get(name);
  }

  /* The clip begins and ends in the music. Its last 5 ms go over into the 5 ms
     before the loop, so what the encoder did to either side cannot be heard. */
  function close(buffer, frames) {
    const k = buffer.sampleRate / RATE, a = Math.round(PAD * k), b = a + Math.round(frames * k), n = Math.round(JOIN * k);
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const x = buffer.getChannelData(c);
      for (let i = 0; i < n; i++) { const t = (i + 1) / n; x[b - n + i] = x[b - n + i] * (1 - t) + x[a - n + i] * t; }
    }
    return { buffer, from: a / buffer.sampleRate, to: b / buffer.sampleRate };
  }

  const place = () => {
    if (!voice) return at;
    const heard = ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0);
    return Math.max(voice.first, voice.first + (heard - voice.start) / voice.seconds);
  };

  function hush(v, t) {
    v.out.gain.setTargetAtTime(0, t, 0.006);
    v.sources.forEach((s) => s.stop(t + 0.06));
  }

  async function run() {
    const mine = ++turn, speed = chosen('speed');
    play.toggleAttribute('data-wait', true);
    try {
      const ways = speed === '100' ? ['crisp'] : ['crisp', 'usual'];
      const clips = await Promise.all(ways.map((w) => sound(nameOf(speed, w), LOOP[speed])));
      if (mine !== turn || !on) return;
      const seconds = clips[0].to - clips[0].from, t = ctx.currentTime + 0.04, old = voice;
      const now = old ? old.first + (t - old.start) / old.seconds : at, out = ctx.createGain();
      out.gain.setValueAtTime(0, t);
      out.gain.linearRampToValueAtTime(1, t + 0.008);
      out.connect(ctx.destination);
      const v = { start: t, first: now, seconds, out, gains: {}, sources: [] };
      clips.forEach((clip, i) => {
        const s = ctx.createBufferSource(), g = ctx.createGain();
        s.buffer = clip.buffer; s.loop = true; s.loopStart = clip.from; s.loopEnd = clip.to;
        g.gain.value = ways.length === 1 || ways[i] === chosen('way') ? 1 : 0;
        s.connect(g).connect(out);
        s.start(t, clip.from + (now % 1) * seconds);
        v.gains[ways[i]] = g; v.sources.push(s);
      });
      if (old) hush(old, t);
      voice = v;
      play.removeAttribute('data-wait');
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(draw);
    } catch (e) {
      if (mine !== turn) return;
      stop();
      listen.textContent = 'The sound did not load. Check the connection and press play again.';
    }
  }

  function start() {
    ctx ??= new (window.AudioContext || window.webkitAudioContext)({ sampleRate: RATE, latencyHint: 'interactive' });
    ctx.resume();
    on = true;
    play.toggleAttribute('data-on', true);
    play.setAttribute('aria-label', 'Pause');
    say();
    run();
  }
  function stop() {
    at = place();
    on = false; turn++;
    if (voice) hush(voice, ctx.currentTime);
    voice = null;
    play.removeAttribute('data-on');
    play.removeAttribute('data-wait');
    play.setAttribute('aria-label', 'Play');
    show();
  }

  function say() {
    const speed = chosen('speed');
    $('[data-bpm]').textContent = Math.round(BPM * speed / 100);
    if (on) listen.textContent = speed === '100' ? WORDS.whole : WORDS[chosen('way')];
  }

  function show() {
    const p = place(), beat = (p % 1) * BEATS;
    head.style.transform = `translateX(${((calm.matches ? Math.floor(beat) : beat) / BEATS * width).toFixed(1)}px)`;
    hits.forEach((h, i) => h.classList.toggle('is-lit', on && !!voice && beat >= SNARES[i] - 0.02 && beat < SNARES[i] + 0.45));
    if (Math.floor(p) !== passes) $('[data-pass]').textContent = (passes = Math.floor(p)) + 1;
  }
  function draw() { if (on) { show(); frame = requestAnimationFrame(draw); } }

  play.addEventListener('click', () => (on ? stop() : start()));
  desk.addEventListener('change', (e) => {
    say();
    if (!on) return;
    if (e.target.name === 'speed') run();
    else if (voice) for (const [way, g] of Object.entries(voice.gains)) if (voice.sources.length > 1) g.gain.setTargetAtTime(way === e.target.value ? 1 : 0, ctx.currentTime, 0.005);
  });
  /* As in the app: a tap on the waveform goes there. */
  loop.addEventListener('click', (e) => {
    const r = loop.getBoundingClientRect();
    at = Math.floor(place()) + Math.min(0.999, Math.max(0, (e.clientX - r.left) / r.width));
    if (!on) return show();
    if (voice) { hush(voice, ctx.currentTime); voice = null; }
    run();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden && on) stop(); });

  new ResizeObserver(() => { width = loop.clientWidth; show(); }).observe(loop);
  $('[data-stage]').classList.add('is-live');
  $('[data-controls]').hidden = false;
  say();
})();
