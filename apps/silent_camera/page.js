/* Silent Camera: Quiet Shutter — /apps/silent_camera/
   Dependency-free. Two jobs:
   1. Language: the EN / 日本語 / 한국어 toggle. <head> already picked the
      language before first paint (?lang= → last choice → browser); this
      keeps the URL's ?lang= in step so the address bar is shareable.
   2. The viewfinder: tap to focus, then drag for brightness and warmth,
      ported from the Flutter app (lib/camera_screen.dart and
      lib/camera_controller.dart): the 72 px ring with a 136 px brightness
      track beside it and a warmth track under it (each flipping side near
      an edge), the axis picked by the first 6 px of a drag, brightness =
      start − dy / 160 and warmth = start + dx / 180 on −1…1, warmth
      snapping to 0 within 0.03, labels of value × 2 (stops, one decimal)
      and value × 10 (whole numbers), the ring fading 5 s after the last
      touch and leaving the chip while either is not the camera's own,
      warmth for photos only, brightness back to 0 when the camera
      restarts for the other mode. The picture is a still (the store
      art's studio plate); brightness is 2^(2·value) in linear light and
      warmth the app's own red / blue gains, ±0.3 stop, luma kept. The
      shutter blinks the preview (50 ms in, 150 ms out) and plays nothing;
      held, it bursts (up to 100), as in the app. */
(function () {
    'use strict';

    var root = document.documentElement;
    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var LANGS = ['en', 'ja', 'ko'];

    /* ---------- 1. Language ------------------------------------- */

    var TITLES = {
        en: 'Silent Camera: Quiet Shutter — Rexyrex',
        ja: '無音カメラ - シャッター音なしのカメラ — Rexyrex',
        ko: '무음 카메라 - 셔터음 없는 카메라 — Rexyrex'
    };
    var DESCRIPTIONS = {
        en: 'Photos and videos with no shutter sound, no recording chime and no vibration. Tap to focus, drag for brightness and warmth. Free on Google Play.',
        ja: 'シャッター音も録画の音も振動もなく、写真とビデオを撮れるカメラ。タップでピント、ドラッグで明るさと色温度。Google Playで無料。',
        ko: '셔터음도 녹화음도 진동도 없이 사진과 동영상을 찍는 카메라. 누르면 초점, 밀면 밝기와 색온도. Google Play에서 무료.'
    };

    function currentLang() {
        var l = root.getAttribute('data-lang');
        return LANGS.indexOf(l) >= 0 ? l : 'en';
    }

    function syncUrl(lang) {
        if (!window.history || !history.replaceState) return;
        try {
            var url = new URL(window.location.href);
            if (url.searchParams.get('lang') === lang) return;
            url.searchParams.set('lang', lang);
            history.replaceState(history.state, '', url.pathname + url.search + url.hash);
        } catch (e) { /* old browser: the toggle still works */ }
    }

    var langListeners = [];

    function applyLang(lang, opts) {
        opts = opts || {};
        root.setAttribute('lang', lang);
        root.setAttribute('data-lang', lang);
        document.title = TITLES[lang];
        var desc = document.querySelector('meta[name="description"]');
        if (desc) desc.setAttribute('content', DESCRIPTIONS[lang]);
        Array.prototype.forEach.call(document.querySelectorAll('[data-set-lang]'), function (btn) {
            btn.setAttribute('aria-pressed', String(btn.getAttribute('data-set-lang') === lang));
        });
        if (opts.remember) {
            try { localStorage.setItem('rex-lang', lang); } catch (e) { /* private mode */ }
        }
        if (opts.url !== false) syncUrl(lang);
        langListeners.forEach(function (fn) { fn(lang); });
    }

    // Only write ?lang= into the address bar when it was already there or the
    // visitor picks one; a plain visit keeps the clean URL.
    var hadParam = false;
    try { hadParam = new URLSearchParams(window.location.search).has('lang'); } catch (e) { /* noop */ }

    document.addEventListener('click', function (e) {
        var btn = e.target.closest && e.target.closest('[data-set-lang]');
        if (!btn) return;
        var lang = btn.getAttribute('data-set-lang');
        if (lang === currentLang()) return;
        applyLang(lang, { remember: true });
    });

    /* ---------- 2. The viewfinder -------------------------------- */

    var vf = document.getElementById('scVf');
    if (!vf) {
        applyLang(currentLang(), { url: hadParam });
        return;
    }

    var section = document.getElementById('try');
    var cam = document.getElementById('scCam');
    var img = document.getElementById('scScene');
    var canvas = document.getElementById('scCanvas');
    var ring = document.getElementById('scRing');
    var sun = document.getElementById('scSun');
    var warm = document.getElementById('scWarm');
    var sunValue = sun.querySelector('.sc-value');
    var warmValue = warm.querySelector('.sc-value');
    var chip = document.getElementById('scChip');
    var chipShow = document.getElementById('scChipShow');
    var chipReset = document.getElementById('scChipReset');
    var chipExp = chip.querySelector('.sc-chip-exp');
    var chipWarm = chip.querySelector('.sc-chip-warm');
    var pill = document.getElementById('scPill');
    var blinkEl = document.getElementById('scBlink');
    var shutterBtn = document.getElementById('scShutter');
    var modes = document.getElementById('scModes');
    var thumb = document.getElementById('scThumb');
    var thumbCanvas = thumb.querySelector('canvas');
    var outExp = document.getElementById('scOutExp');
    var outWarm = document.getElementById('scOutWarm');
    var outShots = document.getElementById('scOutShots');
    var status = document.getElementById('scStatus');

    // The app's words (lib/strings.dart) where it has them.
    var WORDS = {
        en: {
            vf: 'Sample viewfinder', role: 'viewfinder', modes: 'Mode',
            take: 'Take photo', start: 'Start recording', stop: 'Stop recording',
            show: 'Adjust brightness and warmth', reset: 'Reset brightness and warmth',
            focused: 'Focused', brightness: 'Brightness', warmth: 'Warmth',
            shot: 'Photo taken. No sound.', burst: function (n) { return n + ' photos in a burst. No sound.'; },
            recording: 'Recording', saved: 'Video saved', cleared: 'Brightness and warmth are back to the camera’s own'
        },
        ja: {
            vf: 'サンプルの撮影画面', role: 'ビューファインダー', modes: 'モード',
            take: '写真を撮る', start: '録画を開始', stop: '録画を停止',
            show: '明るさと色温度を調整', reset: '明るさと色温度を元に戻す',
            focused: 'ピントを合わせました', brightness: '明るさ', warmth: '色温度',
            shot: '撮影しました。音は鳴りません。', burst: function (n) { return n + '枚を連写しました。音は鳴りません。'; },
            recording: '録画中', saved: 'ビデオを保存しました', cleared: '明るさと色温度をカメラ本来の設定に戻しました'
        },
        ko: {
            vf: '샘플 촬영 화면', role: '뷰파인더', modes: '모드',
            take: '사진 촬영', start: '녹화 시작', stop: '녹화 중지',
            show: '밝기와 색온도 조절', reset: '밝기와 색온도 되돌리기',
            focused: '초점을 맞췄어요', brightness: '밝기', warmth: '색온도',
            shot: '사진을 찍었어요. 소리는 나지 않아요.', burst: function (n) { return n + '장을 연속으로 찍었어요. 소리는 나지 않아요.'; },
            recording: '녹화 중', saved: '동영상을 저장했어요', cleared: '밝기와 색온도를 카메라 본래 설정으로 되돌렸어요'
        }
    };

    function w() { return WORDS[currentLang()]; }

    /* --- the app's numbers --- */
    var RING = 72, TRACK = 136, GAP = 16, THUMB = 26;
    var RING_MS = 5000;          // the ring stays 5 s after the last touch
    var SLOP = 6;                // px before a finger moves a slider
    var WARMTH_STOPS = 0.3;      // red and blue at full warmth
    var BURST_LIMIT = 100;
    var HOLD_MS = 500;           // Flutter's long press
    var BURST_STEP_MS = 100;     // this page's pace; the app goes as fast as photos save

    var S = {
        mode: 'photo',
        exposure: 0,   // −1…1: two stops either way
        warmth: 0,     // −1…1: photos only
        at: null,      // where the ring shows, as fractions of the preview
        spot: null,    // the spot last tapped to focus
        axis: null,    // 'v' brightness or 'h' warmth while a finger drags
        shots: 0,
        bursting: false,
        burstCount: 0,
        recording: false,
        recSince: 0
    };

    function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

    // "+0.7" or "−1.2": a real minus sign, and no sign on zero.
    function signed(value, decimals) {
        var text = Math.abs(value).toFixed(decimals);
        if (parseFloat(text) === 0) return text;
        return (value > 0 ? '+' : '−') + text;
    }

    function mix(a, b, t) {
        return 'rgb(' + Math.round(a[0] + (b[0] - a[0]) * t) + ',' + Math.round(a[1] + (b[1] - a[1]) * t) + ',' + Math.round(a[2] + (b[2] - a[2]) * t) + ')';
    }

    // Blue, white in the middle, amber — as the app colours the thermometer.
    function warmthColour(v) {
        return v >= 0 ? mix([255, 255, 255], [255, 182, 72], clamp(v, 0, 1)) : mix([255, 255, 255], [111, 182, 255], clamp(-v, 0, 1));
    }

    function hasWarmth() { return S.mode === 'photo'; }

    /* --- where the ring and sliders go (the app's _FocusControls) --- */
    function size() { return { w: vf.clientWidth, h: vf.clientHeight }; }
    function px(f, b) { return { x: f.fx * b.w, y: f.fy * b.h }; }
    function sunOnRight(at, b) { return at.x + RING / 2 + GAP + THUMB + 30 <= b.w; }
    function sunAt(at, b) {
        return {
            x: sunOnRight(at, b) ? at.x + RING / 2 + GAP : at.x - RING / 2 - GAP - THUMB,
            y: clamp(at.y - TRACK / 2, 4, Math.max(4, b.h - TRACK - 4))
        };
    }
    function warmthBelow(at, b) { return at.y + RING / 2 + GAP + THUMB + 24 <= b.h; }
    function warmAt(at, b) {
        return {
            x: clamp(at.x - TRACK / 2, 4, Math.max(4, b.w - TRACK - 4)),
            y: warmthBelow(at, b) ? at.y + RING / 2 + GAP : at.y - RING / 2 - GAP - THUMB
        };
    }
    // The ring and both sliders, with room for a finger: a tap there is a
    // touch on the controls, not a new spot to focus on.
    function onControls(p, at, b) {
        var s = sunAt(at, b), h = warmAt(at, b);
        var l = Math.min(at.x - RING / 2, s.x, h.x) - 16;
        var t = Math.min(at.y - RING / 2, s.y, h.y) - 16;
        var r = Math.max(at.x + RING / 2, s.x + THUMB, h.x + TRACK) + 16;
        var bo = Math.max(at.y + RING / 2, s.y + TRACK, h.y + THUMB) + 16;
        return p.x >= l && p.x <= r && p.y >= t && p.y <= bo;
    }

    /* --- the picture: a still, lit in linear light --- */
    var ctx = null, base = null, out = null;
    var TO_LIN = new Float32Array(256);
    var LR = new Uint8ClampedArray(256), LG = new Uint8ClampedArray(256), LB = new Uint8ClampedArray(256);
    for (var i = 0; i < 256; i++) {
        var c = i / 255;
        TO_LIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    }

    function encode(x) {
        if (x >= 1) return 255;
        if (x <= 0) return 0;
        return Math.round((x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055) * 255);
    }

    // Brightness for both modes; warmth (red up, blue down, luma kept) for photos.
    function gains() {
        var e = Math.pow(2, 2 * S.exposure);
        if (!hasWarmth() || S.warmth === 0) return [e, e, e];
        var wv = clamp(S.warmth, -1, 1);
        var red = Math.pow(2, WARMTH_STOPS * wv);
        var blue = Math.pow(2, -WARMTH_STOPS * wv);
        var luma = 0.2126 * red + 0.7152 + 0.0722 * blue;
        return [e * red / luma, e / luma, e * blue / luma];
    }

    function render() {
        if (!base) return;
        var g = gains();
        for (var v = 0; v < 256; v++) {
            LR[v] = encode(TO_LIN[v] * g[0]);
            LG[v] = encode(TO_LIN[v] * g[1]);
            LB[v] = encode(TO_LIN[v] * g[2]);
        }
        var s = base.data, d = out.data, n = s.length;
        for (var k = 0; k < n; k += 4) {
            d[k] = LR[s[k]];
            d[k + 1] = LG[s[k + 1]];
            d[k + 2] = LB[s[k + 2]];
            d[k + 3] = 255;
        }
        ctx.putImageData(out, 0, 0);
    }

    var frameAsked = false;
    function relight() {
        if (frameAsked) return;
        frameAsked = true;
        requestAnimationFrame(function () {
            frameAsked = false;
            render();
        });
    }

    function goLive() {
        if (base) return;
        try {
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
            ctx = canvas.getContext('2d', { willReadFrequently: true });
            ctx.drawImage(img, 0, 0);
            base = ctx.getImageData(0, 0, canvas.width, canvas.height);
            out = ctx.createImageData(canvas.width, canvas.height);
        } catch (e) {
            base = null; // the still stays as it is
            return;
        }
        vf.classList.add('is-live', 'is-fresh');
        render();
    }

    if (img.complete && img.naturalWidth) goLive();
    else img.addEventListener('load', goLive);

    /* --- the screen --- */
    function clockText() {
        var secs = Math.floor((Date.now() - S.recSince) / 1000);
        var m = Math.floor(secs / 60), s = secs % 60;
        return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
    }

    function paint() {
        var b = size();
        var warmthOn = hasWarmth();
        vf.classList.toggle('has-ring', !!S.at);
        vf.classList.toggle('has-warmth', warmthOn);
        if (S.at) {
            var at = px(S.at, b);
            ring.style.left = at.x + 'px';
            ring.style.top = at.y + 'px';
            var sp = sunAt(at, b);
            sun.style.left = sp.x + 'px';
            sun.style.top = sp.y + 'px';
            sun.classList.toggle('value-left', !sunOnRight(at, b));
            sun.style.setProperty('--y', ((1 - (S.exposure + 1) / 2) * (TRACK - THUMB)) + 'px');
            sun.classList.toggle('is-dragging', S.axis === 'v');
            sunValue.textContent = signed(S.exposure * 2, 1);
            var wp = warmAt(at, b);
            warm.style.left = wp.x + 'px';
            warm.style.top = wp.y + 'px';
            warm.classList.toggle('value-above', warmthBelow(at, b));
            warm.style.setProperty('--x', ((S.warmth + 1) / 2 * (TRACK - THUMB)) + 'px');
            warm.style.setProperty('--wc', warmthColour(S.warmth));
            warm.classList.toggle('is-dragging', S.axis === 'h');
            warmValue.textContent = signed(S.warmth * 10, 0);
        }

        // The chip: once the ring is gone, while brightness or warmth is not the camera's own.
        var shownWarmth = warmthOn ? S.warmth : 0;
        var chipOn = !S.at && !S.bursting && !S.recording && (S.exposure !== 0 || shownWarmth !== 0);
        chip.hidden = !chipOn;
        if (chipOn) {
            chipExp.hidden = S.exposure === 0;
            chipExp.querySelector('b').textContent = signed(S.exposure * 2, 1);
            chipWarm.hidden = shownWarmth === 0;
            chipWarm.querySelector('b').textContent = signed(shownWarmth * 10, 0);
            chip.style.setProperty('--wc', warmthColour(shownWarmth));
        }

        if (S.bursting) {
            pill.hidden = false;
            pill.className = 'sc-pill is-burst';
            pill.textContent = String(S.burstCount);
        } else if (S.recording) {
            pill.hidden = false;
            pill.className = 'sc-pill';
            pill.innerHTML = '<i></i>' + clockText();
        } else {
            pill.hidden = true;
        }

        cam.classList.toggle('is-busy', S.bursting || S.recording);
        shutterBtn.classList.toggle('is-stop', S.recording);
        shutterBtn.setAttribute('aria-label', S.mode === 'photo' ? w().take : (S.recording ? w().stop : w().start));

        outExp.textContent = signed(S.exposure * 2, 1);
        outWarm.textContent = signed(S.warmth * 10, 0);
        outShots.textContent = String(S.shots);
    }

    var ringTimer = 0;
    function keepRing() {
        clearTimeout(ringTimer);
        ringTimer = setTimeout(function () {
            S.at = null;
            paint();
        }, RING_MS);
    }

    function restartAnimation(el, cls) {
        el.classList.remove(cls);
        void el.offsetWidth; // so the animation runs again
        el.classList.add(cls);
    }

    function focusAt(f) {
        S.at = f;
        S.spot = f;
        keepRing();
        paint();
        restartAnimation(ring, 'is-new');
        if (!reduced) restartAnimation(canvas, 'is-focusing');
    }

    // The sliders again, where focus last was, without focusing anew.
    function showControls() {
        S.at = S.spot || { fx: 0.5, fy: 0.5 };
        keepRing();
        paint();
    }

    function setExposure(v) {
        var next = Math.round(clamp(v, -1, 1) * 1e4) / 1e4;
        if (next === S.exposure) return;
        S.exposure = next;
        relight();
        paint();
    }

    function setWarmth(v) {
        if (!hasWarmth()) return;
        // Snaps to the camera's own colour near the middle, so it is easy to find.
        var next = Math.round(clamp(v, -1, 1) * 1e4) / 1e4;
        if (Math.abs(next) < 0.03) next = 0;
        if (next === S.warmth) return;
        S.warmth = next;
        relight();
        paint();
    }

    function resetAdjustments() {
        S.exposure = 0;
        S.warmth = 0;
        relight();
        paint();
    }

    function announce(text) {
        status.textContent = '';
        setTimeout(function () { status.textContent = text; }, 30);
    }

    function unfresh() { vf.classList.remove('is-fresh'); }

    /* --- touch and mouse on the preview (the app's Listener + onTapUp) --- */
    var fingers = 0;
    var adjustFinger = null;
    var downAt = null;
    var adjustStart = null;
    var adjustStartValue = 0;
    var adjusted = false;

    function local(e) {
        var r = vf.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
    }

    function endAdjust() {
        adjustFinger = null;
        if (S.axis === null) return;
        S.axis = null;
        paint();
        keepRing();
    }

    vf.addEventListener('pointerdown', function (e) {
        if (!base || chip.contains(e.target)) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        unfresh();
        fingers++;
        adjusted = false;
        if (fingers > 1) {
            endAdjust();
            downAt = null;
            return;
        }
        downAt = local(e);
        adjustStart = downAt;
        adjustFinger = S.at ? e.pointerId : null;
        try { vf.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    });

    vf.addEventListener('pointermove', function (e) {
        if (e.pointerId !== adjustFinger || !S.at) return;
        var p = local(e);
        var dx = p.x - adjustStart.x, dy = p.y - adjustStart.y;
        var axis = S.axis;
        if (axis === null) {
            if (Math.sqrt(dx * dx + dy * dy) < SLOP) return;
            axis = Math.abs(dx) > Math.abs(dy) && hasWarmth() ? 'h' : 'v';
            adjustStartValue = axis === 'v' ? S.exposure : S.warmth;
            adjusted = true;
            S.axis = axis;
            paint();
        }
        // Measured from where the finger began, so warmth's snap to the
        // middle cannot swallow a slow drag one small step at a time.
        if (axis === 'v') setExposure(adjustStartValue - dy / 160);
        else setWarmth(adjustStartValue + dx / 180);
        keepRing();
    });

    function fingerUp(e, cancelled) {
        if (fingers === 0) return;
        fingers = Math.max(0, fingers - 1);
        if (e.pointerId === adjustFinger) endAdjust();
        if (cancelled || !downAt || adjusted) return;
        var p = local(e);
        var moved = Math.sqrt(Math.pow(p.x - downAt.x, 2) + Math.pow(p.y - downAt.y, 2));
        downAt = null;
        if (moved > 12) return;
        var b = size();
        var f = { fx: clamp(p.x / b.w, 0, 1), fy: clamp(p.y / b.h, 0, 1) };
        if (S.at && onControls(p, px(S.at, b), b)) {
            keepRing();
            return;
        }
        focusAt(f);
    }

    vf.addEventListener('pointerup', function (e) { fingerUp(e, false); });
    vf.addEventListener('pointercancel', function (e) { fingerUp(e, true); });
    vf.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    /* --- keyboard on the preview --- */
    vf.addEventListener('keydown', function (e) {
        if (!base || e.target !== vf) return;
        var k = e.key;
        if (k === 'Enter' || k === ' ' || k === 'Spacebar') {
            e.preventDefault();
            unfresh();
            focusAt(S.spot || { fx: 0.5, fy: 0.5 });
            announce(w().focused);
        } else if (k === 'ArrowUp' || k === 'ArrowDown') {
            e.preventDefault();
            unfresh();
            if (!S.at) showControls();
            setExposure(S.exposure + (k === 'ArrowUp' ? 0.05 : -0.05));
            keepRing();
            announce(w().brightness + ' ' + signed(S.exposure * 2, 1));
        } else if ((k === 'ArrowLeft' || k === 'ArrowRight') && hasWarmth()) {
            e.preventDefault();
            unfresh();
            if (!S.at) showControls();
            setWarmth(S.warmth + (k === 'ArrowRight' ? 0.1 : -0.1));
            keepRing();
            announce(w().warmth + ' ' + signed(S.warmth * 10, 0));
        } else if (k === 'Escape') {
            if (S.exposure === 0 && S.warmth === 0) return;
            e.preventDefault();
            resetAdjustments();
            announce(w().cleared);
        }
    });

    /* --- the chip --- */
    chipShow.addEventListener('click', function () { showControls(); });
    chipReset.addEventListener('click', function () {
        resetAdjustments();
        announce(w().cleared);
        vf.focus({ preventScroll: true });
    });

    /* --- the shutter: blink, nothing else --- */
    function blink() {
        if (blinkEl.animate) {
            blinkEl.animate([{ opacity: 0 }, { opacity: 1, offset: 0.25 }, { opacity: 0 }], { duration: 200, easing: 'ease-out' });
        } else {
            blinkEl.style.opacity = '1';
            setTimeout(function () { blinkEl.style.opacity = '0'; }, 60);
        }
    }

    function keepThumbnail() {
        if (!base) return;
        var t = thumbCanvas.getContext('2d');
        var side = Math.min(canvas.width, canvas.height);
        t.drawImage(canvas, (canvas.width - side) / 2, (canvas.height - side) / 2, side, side, 0, 0, thumbCanvas.width, thumbCanvas.height);
        thumb.classList.add('has-shot');
    }

    function capture() {
        S.shots++;
        blink();
        keepThumbnail();
        paint();
    }

    var burstTimer = 0;
    function startBurst() {
        if (S.mode !== 'photo' || S.recording || S.bursting || !base) return;
        S.bursting = true;
        S.burstCount = 0;
        paint();
        burstTimer = setInterval(function () {
            if (S.burstCount >= BURST_LIMIT) {
                stopBurst();
                return;
            }
            S.burstCount++;
            S.shots++;
            if (S.burstCount % 4 === 1) keepThumbnail();
            paint();
        }, BURST_STEP_MS);
    }

    function stopBurst() {
        if (!S.bursting) return;
        clearInterval(burstTimer);
        S.bursting = false;
        keepThumbnail();
        paint();
        announce(w().burst(S.burstCount));
    }

    var recTimer = 0;
    function startRecording() {
        S.recording = true;
        S.recSince = Date.now();
        paint();
        recTimer = setInterval(paint, 250);
        announce(w().recording);
    }

    function stopRecording() {
        clearInterval(recTimer);
        S.recording = false;
        S.shots++;
        keepThumbnail();
        paint();
        announce(w().saved);
    }

    function shutter() {
        if (!base || S.bursting) return;
        unfresh();
        if (S.mode === 'video') {
            if (S.recording) stopRecording();
            else startRecording();
            return;
        }
        capture();
        announce(w().shot);
    }

    var holdTimer = 0;
    var swallowClick = false;

    shutterBtn.addEventListener('pointerdown', function (e) {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        shutterBtn.classList.add('is-down');
        clearTimeout(holdTimer);
        if (S.mode === 'photo' && !S.recording) {
            holdTimer = setTimeout(function () {
                swallowClick = true;
                startBurst();
            }, HOLD_MS);
        }
    });

    function shutterUp() {
        clearTimeout(holdTimer);
        shutterBtn.classList.remove('is-down');
        if (S.bursting) stopBurst();
    }

    shutterBtn.addEventListener('pointerup', shutterUp);
    shutterBtn.addEventListener('pointercancel', shutterUp);
    shutterBtn.addEventListener('pointerleave', shutterUp);
    shutterBtn.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    shutterBtn.addEventListener('click', function () {
        if (swallowClick) {
            swallowClick = false;
            return;
        }
        shutter();
    });

    /* --- PHOTO | VIDEO: the camera restarts, brightness goes back to 0 --- */
    modes.addEventListener('click', function (e) {
        var btn = e.target.closest && e.target.closest('[data-mode]');
        if (!btn) return;
        var next = btn.getAttribute('data-mode');
        if (next === S.mode || S.recording || S.bursting) return;
        S.mode = next;
        S.exposure = 0;
        S.at = null;
        S.spot = null;
        S.axis = null;
        clearTimeout(ringTimer);
        section.setAttribute('data-mode', next);
        Array.prototype.forEach.call(modes.querySelectorAll('[data-mode]'), function (b) {
            b.setAttribute('aria-pressed', String(b === btn));
        });
        relight();
        paint();
    });

    window.addEventListener('resize', function () { if (S.at) paint(); });

    function labels() {
        var t = w();
        vf.setAttribute('aria-label', t.vf);
        vf.setAttribute('aria-roledescription', t.role);
        modes.setAttribute('aria-label', t.modes);
        chipShow.setAttribute('aria-label', t.show);
        chipReset.setAttribute('aria-label', t.reset);
        paint();
    }

    langListeners.push(labels);
    applyLang(currentLang(), { url: hadParam });
})();
