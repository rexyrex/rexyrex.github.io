/* /apps/backtalk/: the first half of a turn, in the browser.
   Dependency-free. Record the phrase, hear it backwards, record a copy of
   that, hear the copy flipped back. The phrases are the app's own
   (lib/game/phrases.dart); trimming, playback levels and the waveform follow
   lib/audio/turn_audio.dart. There is no score here: the app scores on the
   phone. Nothing recorded leaves the tab: no network requests, nothing
   stored, and the microphone is released after every take. */
(() => {
    'use strict';

    const deck = document.querySelector('.bt-deck');
    if (!deck) return;

    /* ---------------- The app's phrases ---------------- */

    const PHRASES = {
        easy: ['Banana', 'Pizza', 'Hello', 'Monkey', 'Taco', 'Pickle', 'Robot', 'Penguin', 'Popcorn', 'Cupcake', 'Noodle', 'Waffle', 'Donut', 'Giraffe', 'Octopus', 'Tornado', 'Avocado', 'Spaghetti', 'Burrito', 'Kangaroo', 'Dinosaur', 'Hamburger', 'Broccoli', 'Umbrella', 'Potato', 'Pancake', 'Lollipop', 'Elephant', 'Watermelon', 'Volcano', 'Jellyfish', 'Pineapple', 'Bubblegum', 'Cucumber', 'Butterfly', 'Marshmallow'],
        medium: ['Hello world', 'Pizza time', 'Good morning', 'I love you', 'Peanut butter', 'Open the door', 'Happy birthday', 'Jelly beans', 'Taco Tuesday', 'Chocolate cake', 'See you later', 'Nice to meet you', 'Thank you very much', 'Banana split', "Let's go shopping", 'My cat is fat', 'Ice cream sandwich', 'Rubber duck', "What's for dinner", 'I like turtles', 'Big red balloon', 'Time for bed', 'The floor is lava', 'Pass the salt', 'Where is my phone', "Don't touch that", 'Game over', 'Wash your hands', 'Hot chocolate', 'Bubble bath', 'Pet the dog', 'Fish and chips'],
        hard: ['Purple monkey dishwasher', 'She sells sea shells', 'The quick brown fox', 'My dog is a genius', 'Banana pancakes for breakfast', 'Unique New York', 'Red lorry yellow lorry', 'I scream you scream', 'Peter Piper picked peppers', 'Toy boat toy boat toy boat', 'A proper copper coffee pot', 'The sixth sick sheep', 'Rubber baby buggy bumpers', 'Six slippery snails', 'The penguin stole my sandwich', "Please don't eat the purple crayons", 'Dancing pickles at midnight', 'My grandma plays the drums', 'Never trust a smiling cat', 'I need a vacation right now', 'Can you hear me backwards', 'The pizza delivery is late again', 'Fuzzy wuzzy was a bear', 'Freshly fried flying fish']
    };

    // PhraseDeck: deals without repeats until the pile runs out.
    function makePile(list, skip) {
        let pile = [];
        return () => {
            if (!pile.length) {
                pile = list.filter((p) => p !== skip);
                skip = null;
                for (let i = pile.length - 1; i > 0; i--) {
                    const j = Math.floor(Math.random() * (i + 1));
                    [pile[i], pile[j]] = [pile[j], pile[i]];
                }
            }
            return pile.pop();
        };
    }

    /* ---------------- Constants from the app ---------------- */

    const BARS = 48;              // TurnAudio.waveform
    const MAX_MS = 10000;         // TurnController.maxRecording
    const SHORT_MS = 900;         // TurnController.shortTake
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    /* ---------------- Elements ---------------- */

    const $ = (s) => deck.querySelector(s);
    const radios = Array.from(deck.querySelectorAll('input[name="bt-len"]'));
    const shuffleBtn = $('.bt-shuffle');
    const railItems = Array.from(deck.querySelectorAll('.bt-rail li'));
    const phraseText = $('.bt-phrase-text');
    const phraseEcho = $('.bt-phrase-echo');
    const tapeLabel = $('.bt-tape-label');
    const wave = $('.bt-wave');
    const bars = Array.from(wave.children);
    const playBtns = Array.from(deck.querySelectorAll('.bt-play'));
    const recBtn = $('.bt-rec');
    const captionIdle = $('.bt-caption-idle');
    const captionClock = $('.bt-caption-clock');
    const clock = $('.bt-clock');
    const clockHint = $('.bt-clock-hint');
    const problemBox = $('.bt-problem');
    const problemTitle = $('.bt-problem-title');
    const problemBody = $('.bt-problem-body');
    const redoBtn = $('.bt-redo');
    const resultBox = $('.bt-result');
    const nextBtn = $('.bt-next');
    const againBtn = $('.bt-again');
    const live = document.getElementById('bt-live');

    const AC = window.AudioContext || window.webkitAudioContext;
    const canRecord = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder && AC);

    /* ---------------- State ---------------- */

    let level = (radios.find((r) => r.checked) || {}).value || 'medium';
    let phrase = phraseText.textContent.trim();
    let draw = makePile(PHRASES[level], phrase);
    let stage = 'say';
    let ctx = null;
    let rec = null;
    let playing = null;
    let clips = {};
    let shapes = {};
    let turnTimer = 0;

    const STAGES = {
        say: { step: 0, label: 'Nothing recorded yet', idle: 'Tap record and say it the normal way.', busy: 'Turning it backwards…', rec: 'Record your take' },
        listen: { step: 1, label: 'Your take, backwards', idle: 'Now copy that backwards sound as closely as you can.', busy: 'Flipping your copy back…', rec: 'Record your copy of the backwards sound' },
        flip: { step: 2, label: 'Your copy, flipped back' }
    };
    const STEP_NAMES = ['Say it', 'Copy it backwards', 'Hear the flip'];

    const say = (text) => {
        live.textContent = '';
        window.setTimeout(() => { live.textContent = text; }, 40);
    };

    /* ---------------- Waveform ---------------- */

    function setWave(values) {
        for (let i = 0; i < BARS; i++) {
            bars[i].style.setProperty('--h', values ? values[i].toFixed(3) : '0');
            bars[i].classList.remove('is-played');
        }
    }

    // The wave turns over, edge-on, and comes back the other way round.
    function cancelTurn() {
        window.clearTimeout(turnTimer);
        wave.classList.remove('is-turning', 'is-returning');
    }

    function turnWave(values, then) {
        cancelTurn();
        if (reduceMotion.matches) {
            setWave(values);
            if (then) then();
            return;
        }
        void wave.offsetWidth;
        wave.classList.add('is-turning');
        turnTimer = window.setTimeout(() => {
            setWave(values);
            wave.classList.remove('is-turning');
            wave.classList.add('is-returning');
            turnTimer = window.setTimeout(() => {
                wave.classList.remove('is-returning');
                if (then) then();
            }, 270);
        }, 190);
    }

    /* ---------------- Audio work (TurnAudio) ---------------- */

    function mixdown(buffer) {
        const n = buffer.length;
        const out = new Float32Array(n);
        for (let c = 0; c < buffer.numberOfChannels; c++) {
            const d = buffer.getChannelData(c);
            for (let i = 0; i < n; i++) out[i] += d[i] / buffer.numberOfChannels;
        }
        return out;
    }

    // Where the speech is: 10 ms frames within 30 dB of the loudest.
    function findSpeech(x, sr) {
        const frame = Math.max(1, Math.round(sr * 0.01));
        const count = Math.floor(x.length / frame);
        const rms = new Float32Array(count);
        let peak = 0;
        for (let f = 0; f < count; f++) {
            let e = 0;
            for (let i = f * frame; i < (f + 1) * frame; i++) e += x[i] * x[i];
            rms[f] = Math.sqrt(e / frame);
            if (rms[f] > peak) peak = rms[f];
        }
        if (peak < 0.004) return null;
        const floor = Math.max(peak * 0.0316, 0.0025);
        let first = -1;
        let last = -1;
        let loud = 0;
        for (let f = 0; f < count; f++) {
            if (rms[f] >= floor) {
                if (first < 0) first = f;
                last = f;
                loud++;
            }
        }
        if (loud < 10) return null;
        return { start: (first * frame) / sr, end: ((last + 1) * frame) / sr };
    }

    // A little air around the speech so nothing is clipped.
    function trim(x, sr, speech) {
        const s = Math.max(0, Math.floor((speech.start - 0.05) * sr));
        const e = Math.min(x.length, Math.ceil((speech.end + 0.08) * sr));
        return x.slice(s, e);
    }

    function reversed(x) {
        const out = new Float32Array(x.length);
        for (let i = 0, n = x.length; i < n; i++) out[i] = x[n - 1 - i];
        return out;
    }

    // Normalized to a comfortable level, faded, with a short lead-in.
    function forPlayback(x, sr) {
        let peak = 0;
        for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
        const gain = peak > 1e-4 ? Math.min(8, 0.89 / peak) : 1;
        const before = Math.round(0.08 * sr);
        const after = Math.round(0.05 * sr);
        const fade = Math.max(1, Math.round(0.012 * sr));
        const out = new Float32Array(before + x.length + after);
        for (let i = 0; i < x.length; i++) {
            const f = Math.min(1, i / fade, (x.length - 1 - i) / fade);
            out[before + i] = x[i] * gain * Math.max(0, f);
        }
        const buf = ctx.createBuffer(1, out.length, sr);
        buf.getChannelData(0).set(out);
        return buf;
    }

    // Peak levels across the clip, 0–1 on a 28 dB perceptual scale.
    function waveform(x) {
        const out = new Array(BARS).fill(0);
        if (!x.length) return out;
        for (let b = 0; b < BARS; b++) {
            const lo = Math.floor((b * x.length) / BARS);
            const hi = Math.max(lo + 1, Math.floor(((b + 1) * x.length) / BARS));
            let e = 0;
            for (let i = lo; i < hi && i < x.length; i++) e += x[i] * x[i];
            out[b] = Math.sqrt(e / (hi - lo));
        }
        const top = Math.max(...out);
        return out.map((v) => (top <= 0 ? 0 : Math.min(1, Math.max(0.04, 1 + (20 * Math.log10(Math.max(v / top, 1e-4))) / 28))));
    }

    function decode(data) {
        return new Promise((resolve, reject) => {
            const p = ctx.decodeAudioData(data, resolve, reject);
            if (p && typeof p.then === 'function') p.then(resolve, reject);
        });
    }

    function ensureContext() {
        if (!ctx) ctx = new AC();
        if (ctx.state === 'suspended') ctx.resume();
        return ctx;
    }

    /* ---------------- Problems (TurnView's ProblemNote) ---------------- */

    function problem(kind, attempt, quiet) {
        const kept = attempt ? ' Your backwards clip is kept.' : '';
        const notes = {
            micDenied: ["This page can't use the microphone", 'Allow the microphone for this site in your browser, then tap record again.' + kept],
            micUnavailable: ["The microphone didn't start", 'There may be no microphone, or another app is using it. Tap record to try again.' + kept],
            nothingRecorded: ["That take didn't save", 'Tap record and say it again.' + kept],
            tooShort: ['Too short to flip', attempt
                ? 'Keep recording until you have copied the whole backwards sound, then tap stop.' + kept
                : 'Keep recording until you have said the whole phrase, then tap stop.'],
            silent: [attempt ? 'Your copy came through silent' : 'Nothing came through', attempt
                ? 'Get closer to the microphone and copy the backwards sound a little louder.' + kept
                : 'Get closer to the microphone and say the phrase a little louder.'],
            failed: ["That take couldn't be read", 'Record it again.' + kept],
            unsupported: ["This browser can't record here", 'Recording needs a microphone and a browser that allows it on this page. You can still deal phrases; the app does the rest on your phone.']
        };
        const [title, body] = notes[kind];
        problemTitle.textContent = title;
        problemBody.textContent = body;
        problemBox.hidden = false;
        if (!quiet) say(title + '. ' + body);
    }

    function clearProblem() {
        problemBox.hidden = true;
    }

    /* ---------------- Stages ---------------- */

    function setStage(next, quiet) {
        stage = next;
        const s = STAGES[next];
        deck.dataset.stage = next;
        railItems.forEach((li, i) => {
            li.classList.toggle('is-on', i === s.step);
            li.classList.toggle('is-done', i < s.step);
        });
        tapeLabel.textContent = s.label;
        playBtns.forEach((b) => {
            const id = b.dataset.clip;
            b.hidden = next === 'listen' ? id !== 'reversed' : next === 'flip' ? id === 'reversed' : true;
        });
        recBtn.closest('.bt-key-row').hidden = next === 'flip';
        if (s.idle) captionIdle.textContent = s.idle;
        if (s.rec) recBtn.setAttribute('aria-label', s.rec);
        redoBtn.hidden = next !== 'listen';
        resultBox.hidden = next !== 'flip';
        if (!quiet) say('Step ' + (s.step + 1) + ' of 3: ' + STEP_NAMES[s.step] + '.');
    }

    function resetTurn(quiet) {
        cancelTurn();
        stopPlayback();
        abortRecording();
        clearProblem();
        clips = {};
        shapes = {};
        setWave(null);
        setStage('say', quiet);
    }

    function showPhrase(p) {
        phrase = p;
        phraseText.textContent = p;
        phraseEcho.textContent = p;
    }

    function newPhrase() {
        showPhrase(draw());
        resetTurn(true);
        say('Say this: ' + phrase + '.');
    }

    /* ---------------- Recording ---------------- */

    const MIMES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];

    async function startRecording() {
        stopPlayback();
        clearProblem();
        ensureContext();
        const kind = stage === 'listen' ? 'attempt' : 'take';
        const attempt = kind === 'attempt';
        let stream;
        try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true } });
        } catch (e) {
            const denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError' || e.name === 'PermissionDeniedError');
            problem(denied ? 'micDenied' : 'micUnavailable', attempt);
            return;
        }
        const mime = MediaRecorder.isTypeSupported ? MIMES.find((t) => MediaRecorder.isTypeSupported(t)) : undefined;
        let recorder;
        try {
            recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
        } catch (e) {
            stream.getTracks().forEach((t) => t.stop());
            problem('micUnavailable', attempt);
            return;
        }

        const r = { kind, recorder, stream, chunks: [], t0: 0, timer: 0, raf: 0, source: null, discard: false };
        recorder.addEventListener('dataavailable', (e) => { if (e.data && e.data.size) r.chunks.push(e.data); });
        recorder.addEventListener('stop', () => finishRecording(r));

        // The record key's halo follows the microphone level.
        try {
            r.source = ctx.createMediaStreamSource(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 1024;
            r.source.connect(analyser);
            const data = new Float32Array(analyser.fftSize);
            const meter = () => {
                analyser.getFloatTimeDomainData(data);
                let e = 0;
                for (let i = 0; i < data.length; i++) e += data[i] * data[i];
                recBtn.style.setProperty('--lvl', Math.min(1, Math.sqrt(e / data.length) * 7).toFixed(3));
                r.raf = window.requestAnimationFrame(meter);
            };
            if (!reduceMotion.matches) meter();
        } catch (e) { /* the halo is decoration */ }

        rec = r;
        recorder.start();
        r.t0 = performance.now();
        deck.dataset.rec = 'on';
        recBtn.setAttribute('aria-label', 'Stop recording');
        recBtn.setAttribute('aria-pressed', 'true');
        captionIdle.hidden = true;
        captionClock.hidden = false;
        radios.forEach((x) => { x.disabled = true; });
        shuffleBtn.disabled = true;
        redoBtn.hidden = true;
        const tick = () => {
            const ms = performance.now() - r.t0;
            const left = MAX_MS - ms;
            clock.textContent = (Math.min(ms, MAX_MS) / 1000).toFixed(1) + ' s';
            clockHint.textContent = left < 3000 ? 'Stops by itself in ' + Math.max(1, Math.ceil(left / 1000)) : 'Tap stop when you are done';
            if (ms >= MAX_MS) stopRecording();
        };
        tick();
        r.timer = window.setInterval(tick, 100);
        say('Recording.');
    }

    function stopRecording() {
        if (!rec) return;
        if (rec.recorder.state !== 'inactive') rec.recorder.stop();
    }

    function abortRecording() {
        if (!rec) return;
        rec.discard = true;
        stopRecording();
    }

    function releaseRecorder(r) {
        window.clearInterval(r.timer);
        window.cancelAnimationFrame(r.raf);
        try { if (r.source) r.source.disconnect(); } catch (e) { /* already gone */ }
        r.stream.getTracks().forEach((t) => t.stop());
        if (rec === r) rec = null;
        delete deck.dataset.rec;
        recBtn.style.setProperty('--lvl', '0');
        recBtn.removeAttribute('aria-pressed');
        captionIdle.hidden = false;
        captionClock.hidden = true;
        radios.forEach((x) => { x.disabled = false; });
        shuffleBtn.disabled = false;
    }

    async function finishRecording(r) {
        const held = performance.now() - r.t0;
        releaseRecorder(r);
        if (r.discard) return;
        const attempt = r.kind === 'attempt';
        setStage(stage, true);
        if (!r.chunks.length) return problem('nothingRecorded', attempt);

        deck.dataset.busy = '';
        captionIdle.textContent = STAGES[stage].busy;
        recBtn.disabled = true;
        let samples;
        let sr;
        try {
            const blob = new Blob(r.chunks, { type: r.recorder.mimeType || '' });
            const buffer = await decode(await blob.arrayBuffer());
            samples = mixdown(buffer);
            sr = buffer.sampleRate;
        } catch (e) {
            samples = null;
        }
        delete deck.dataset.busy;
        recBtn.disabled = false;
        captionIdle.textContent = STAGES[stage].idle;
        if (!samples) return problem('failed', attempt);

        if (!attempt) {
            const speech = findSpeech(samples, sr);
            if (held < SHORT_MS) return problem('tooShort', false);
            if (!speech) return problem('silent', false);
            const take = trim(samples, sr, speech);
            clips.take = forPlayback(take, sr);
            clips.reversed = forPlayback(reversed(take), sr);
            shapes.take = waveform(take);
            shapes.reversed = shapes.take.slice().reverse();
            setWave(shapes.take);
            setStage('listen');
            turnWave(shapes.reversed, () => play('reversed'));
        } else {
            const flipped = reversed(samples);
            const speech = findSpeech(flipped, sr);
            if (held < SHORT_MS) return problem('tooShort', true);
            if (!speech) return problem('silent', true);
            const clip = trim(flipped, sr, speech);
            clips.flipped = forPlayback(clip, sr);
            clips.attempt = forPlayback(reversed(clip), sr);
            shapes.flipped = waveform(clip);
            setWave(shapes.attempt = shapes.flipped.slice().reverse());
            setStage('flip');
            turnWave(shapes.flipped, () => play('flipped'));
        }
    }

    /* ---------------- Playback ---------------- */

    const waveClip = () => (stage === 'listen' ? 'reversed' : stage === 'flip' ? 'flipped' : null);

    function play(id) {
        if (playing && playing.id === id) { stopPlayback(); return; }
        stopPlayback();
        const buffer = clips[id];
        if (!buffer || !ctx) return;
        ensureContext();
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.connect(ctx.destination);
        const t0 = ctx.currentTime + 0.03;
        src.start(t0);
        const btn = playBtns.find((b) => b.dataset.clip === id && !b.hidden);
        playing = { id, src, t0, dur: buffer.duration, btn, raf: 0 };
        deck.dataset.playing = id;
        if (btn) {
            btn.classList.add('is-playing');
            btn.querySelector('span').textContent = 'Stop';
            btn.setAttribute('aria-label', 'Stop ' + btn.dataset.label);
        }
        const onWave = waveClip() === id;
        if (onWave) wave.classList.add('is-active');
        const p = playing;
        const progress = () => {
            if (playing !== p) return;
            const frac = (ctx.currentTime - p.t0) / p.dur;
            if (onWave) {
                const lit = Math.floor(Math.max(0, frac) * BARS);
                for (let i = 0; i < BARS; i++) bars[i].classList.toggle('is-played', i < lit);
            }
            p.raf = window.requestAnimationFrame(progress);
        };
        progress();
        src.onended = () => { if (playing === p) stopPlayback(); };
    }

    function stopPlayback() {
        const p = playing;
        if (!p) return;
        playing = null;
        window.cancelAnimationFrame(p.raf);
        try { p.src.onended = null; p.src.stop(); } catch (e) { /* already ended */ }
        delete deck.dataset.playing;
        wave.classList.remove('is-active');
        bars.forEach((b) => b.classList.remove('is-played'));
        if (p.btn) {
            p.btn.classList.remove('is-playing');
            p.btn.querySelector('span').textContent = p.btn.dataset.label;
            p.btn.removeAttribute('aria-label');
        }
    }

    /* ---------------- Wiring ---------------- */

    radios.forEach((r) => {
        r.disabled = false;
        r.addEventListener('change', () => {
            if (!r.checked) return;
            level = r.value;
            draw = makePile(PHRASES[level], null);
            newPhrase();
        });
    });

    shuffleBtn.disabled = false;
    shuffleBtn.addEventListener('click', newPhrase);

    playBtns.forEach((b) => b.addEventListener('click', () => play(b.dataset.clip)));

    redoBtn.addEventListener('click', () => {
        resetTurn();
        recBtn.focus();
    });

    againBtn.addEventListener('click', () => {
        cancelTurn();
        stopPlayback();
        clearProblem();
        delete clips.flipped;
        delete clips.attempt;
        setStage('listen');
        turnWave(shapes.reversed);
        recBtn.focus();
    });

    nextBtn.addEventListener('click', () => {
        newPhrase();
        recBtn.focus();
    });

    if (canRecord) {
        recBtn.disabled = false;
        recBtn.addEventListener('click', () => {
            if (rec) stopRecording();
            else startRecording();
        });
    } else {
        problem('unsupported', false, true);
    }

    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            stopRecording();
            stopPlayback();
        }
    });

    setStage('say', true);
})();
