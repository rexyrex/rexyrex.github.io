/* Second Thought interactive pause demo — grounded directly in
   lib/core/reality_check.dart, lib/core/content.dart and lib/intervention/exercises.dart. */
(function () {
    'use strict';

    var chamber = document.getElementById('stChamber');
    if (!chamber) return;

    var APPS = {
        instagram: {
            name: 'Instagram',
            facts: [
                {
                    text: 'Instagram\'s own researchers wrote: "We make body image issues worse for one in three teen girls."',
                    source: 'The Wall Street Journal, 2021'
                },
                {
                    text: 'A review of 71 studies and nearly 100,000 people found heavier short-form video use linked to worse attention and self-control.',
                    source: 'Psychological Bulletin, 2025'
                },
                {
                    text: 'Students who cut social media to 30 minutes a day for three weeks reported significantly less loneliness and depression.',
                    source: 'Journal of Social and Clinical Psychology, 2018'
                }
            ]
        },
        tiktok: {
            name: 'TikTok',
            facts: [
                {
                    text: 'TikTok\'s own internal documents estimated that someone can form a habit after about 260 videos. At a few seconds each, that\'s under 35 minutes.',
                    source: 'NPR, 2024 (Kentucky lawsuit filings)'
                },
                {
                    text: 'In an experiment, scrolling TikTok-style short videos made people worse at remembering what they had planned to do next.',
                    source: 'ACM CHI, 2023'
                },
                {
                    text: 'In China, ByteDance limits under-14s on Douyin, TikTok\'s sister app, to 40 minutes a day. Nobody set that limit for you.',
                    source: 'ByteDance, 2021'
                }
            ]
        },
        youtube: {
            name: 'YouTube',
            facts: [
                {
                    text: 'More than 70% of what people watch on YouTube is chosen by its recommendation algorithm, not by them.',
                    source: 'Neal Mohan, YouTube, 2018'
                },
                {
                    text: 'Over 500 hours of video are uploaded to YouTube every minute. You will never reach the end. Nobody does.',
                    source: 'YouTube, 2019'
                },
                {
                    text: 'After an interruption, it takes about 23 minutes on average to get fully back to what you were doing.',
                    source: 'Gloria Mark, UC Irvine'
                }
            ]
        },
        x: {
            name: 'X',
            facts: [
                {
                    text: 'On Twitter, false news was 70% more likely to be retweeted than the truth, and reached people about six times faster.',
                    source: 'Science, 2018'
                },
                {
                    text: 'Each moral-emotional word in a tweet, like "hate", "shame" or "evil", raised its retweets by about 20%. The feed rewards outrage.',
                    source: 'PNAS, 2017'
                },
                {
                    text: 'Each word about the "other side" in a post raised its odds of being shared by 67%. Feeds are tuned for anger, not for truth.',
                    source: 'PNAS, 2021'
                }
            ]
        },
        reddit: {
            name: 'Reddit',
            facts: [
                {
                    text: 'Reddit has over 100,000 active communities. There will always be one more thread. The rabbit hole has no bottom.',
                    source: 'Reddit, 2024'
                },
                {
                    text: 'The inventor of infinite scroll, Aza Raskin, estimated it wastes about 200,000 human lifetimes every day. He regrets building it.',
                    source: 'BBC, 2018'
                },
                {
                    text: 'Our attention on a screen used to last about 2.5 minutes (2004). Now it\'s about 47 seconds.',
                    source: 'Gloria Mark, UC Irvine, 2023'
                }
            ]
        }
    };

    var ALTERNATIVES = [
        'Stretch for one minute',
        'Drink a glass of water',
        'Take five slow breaths',
        'Step outside for some fresh air',
        'Read one page of a book',
        'Look out of the window for a minute',
        'Tidy one small thing nearby',
        'Message a friend directly instead'
    ];

    var WORDS = [
        { word: 'Sonder', meaning: 'Realising every passer-by has a life as full as yours' },
        { word: 'Petrichor', meaning: 'The pleasant smell after rain on dry ground' },
        { word: 'Equanimity', meaning: 'Calmness, especially in a difficult situation' },
        { word: 'Ephemeral', meaning: 'Lasting for a very short time' },
        { word: 'Halcyon', meaning: 'Calm, peaceful and happy, often about the past' },
        { word: 'Lucid', meaning: 'Clear and easy to understand' }
    ];

    var ENCOURAGEMENTS = [
        'Nice. You just took back a little of your day.',
        'Good call. Future you says thanks.',
        'That was a choice, not a reflex. Well done.',
        'One less scroll. That adds up.',
        'You stayed in charge of your attention.'
    ];

    var ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

    var state = {
        appKey: 'instagram',
        exercise: 'breath',
        minutes: 252,
        realityIdx: 0,
        altIdx: 0,
        skipCount: 0,
        breathRaf: 0,
        wordTimer: 0,
        code: ''
    };

    var reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function fmtMinutes(m) {
        if (m < 60) return m + ' min';
        var h = Math.floor(m / 60);
        var r = m % 60;
        return r === 0 ? h + ' h' : h + ' h ' + r + ' min';
    }

    function fmtNum(x) {
        if (x >= 10) return String(Math.round(x));
        var r = Math.round(x * 10) / 10;
        return r === Math.round(r) ? String(Math.round(r)) : r.toFixed(1);
    }

    function buildRealityLines() {
        var app = APPS[state.appKey];
        var m = state.minutes;
        var time = fmtMinutes(m);
        var personal = [];

        if (m / 45 >= 2) {
            personal.push({
                text: 'During the ' + time + ' you spent on ' + app.name + ' this week, someone else went to the gym ' + Math.floor(m / 45) + ' times and got a little fitter every time.'
            });
        }
        var novels = m / 378;
        if (novels >= 1.5) {
            personal.push({
                text: time + ' is enough to read ' + fmtNum(novels) + ' whole novels. (The average adult reads 238 words a minute.)'
            });
        } else {
            var pages = Math.round((m * 238 / 300) / 10) * 10;
            if (pages >= 20) {
                personal.push({
                    text: time + ' is enough to read ' + pages + ' pages of a good book.'
                });
            }
        }
        var months10y = (m * 52 * 10) / 1440 / 30;
        if (months10y >= 1) {
            personal.push({
                text: 'Keep this up for ten years and that\'s ' + fmtNum(months10y) + ' months, day and night, gone into ' + app.name + '.'
            });
        }
        if (m / 92 >= 2) {
            personal.push({
                text: 'In that time, the International Space Station circled the Earth ' + Math.floor(m / 92) + ' times. You watched ' + app.name + '.'
            });
        }
        var steps = (m * 100).toLocaleString('en-US');
        personal.push({
            text: time + ' of walking is about ' + steps + ' steps. Instead, one thumb did all the work.'
        });

        // Interleave personal lines and published research, matching reality_check.dart.
        var out = [];
        var maxLen = Math.max(personal.length, app.facts.length);
        for (var i = 0; i < maxLen; i++) {
            if (i < personal.length) out.push(personal[i]);
            if (i < app.facts.length) out.push(app.facts[i]);
        }
        return out;
    }

    function updateAppBindings() {
        var name = APPS[state.appKey].name;
        chamber.querySelectorAll('[data-bind="appName"]').forEach(function (el) {
            el.textContent = name;
        });
    }

    function renderReality() {
        var lines = buildRealityLines();
        var line = lines[state.realityIdx % lines.length];
        var headEl = document.getElementById('stRealityHead');
        var textEl = document.getElementById('stRealityText');
        var srcEl = document.getElementById('stRealitySrc');
        headEl.textContent = 'This week on ' + APPS[state.appKey].name + ': ' + fmtMinutes(state.minutes);
        textEl.textContent = line.text;
        if (line.source) {
            srcEl.textContent = line.source;
            srcEl.hidden = false;
        } else {
            srcEl.textContent = '';
            srcEl.hidden = true;
        }
    }

    function stopTimers() {
        if (state.breathRaf) {
            cancelAnimationFrame(state.breathRaf);
            state.breathRaf = 0;
        }
        if (state.wordTimer) {
            clearTimeout(state.wordTimer);
            state.wordTimer = 0;
        }
    }

    function showStage(name) {
        stopTimers();
        chamber.setAttribute('data-stage', name);
        chamber.querySelectorAll('[data-view]').forEach(function (el) {
            el.hidden = el.getAttribute('data-view') !== name;
        });
    }

    function startBreath() {
        showStage('breath');
        var orb = document.getElementById('stOrb');
        var phaseEl = document.getElementById('stBreathPhase');
        var secEl = document.getElementById('stBreathSec');
        var totalMs = reducedMotion ? 3000 : 6000;
        var started = performance.now();

        function ease(t) {
            return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        }

        function tick(now) {
            var elapsed = now - started;
            var p = Math.min(1, elapsed / totalMs);
            var rem = Math.max(0, Math.ceil((totalMs - elapsed) / 1000));
            secEl.textContent = String(rem);

            var scale = 0.55;
            if (p < 0.45) {
                phaseEl.textContent = 'Breathe in';
                scale = 0.55 + 0.45 * ease(p / 0.45);
            } else if (p < 0.55) {
                phaseEl.textContent = 'Hold';
                scale = 1.0;
            } else {
                phaseEl.textContent = 'Breathe out';
                scale = 1.0 - 0.45 * ease((p - 0.55) / 0.45);
            }
            if (!reducedMotion) {
                orb.style.transform = 'scale(' + scale.toFixed(3) + ')';
            } else {
                orb.style.transform = 'scale(0.82)';
            }

            if (p < 1) {
                state.breathRaf = requestAnimationFrame(tick);
            } else {
                state.breathRaf = 0;
                showChoice();
            }
        }
        state.breathRaf = requestAnimationFrame(tick);
    }

    function startWord() {
        showStage('word');
        var idx = Math.floor(Math.random() * WORDS.length);
        var w = WORDS[idx];
        var others = WORDS.filter(function (x) { return x !== w; });
        others.sort(function () { return Math.random() - 0.5; });
        var opts = [w.meaning, others[0].meaning, others[1].meaning].sort(function () { return Math.random() - 0.5; });

        var promptEl = document.getElementById('stWordPrompt');
        var titleEl = document.getElementById('stWordTitle');
        var box = document.getElementById('stWordOpts');
        promptEl.textContent = 'What does this word mean?';
        titleEl.textContent = w.word;
        box.innerHTML = '';

        var picked = false;
        opts.forEach(function (meaning) {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'st-word-opt';
            btn.textContent = meaning;
            btn.addEventListener('click', function () {
                if (picked) return;
                picked = true;
                var right = meaning === w.meaning;
                promptEl.textContent = right ? 'That\'s right.' : 'Now you know.';
                box.querySelectorAll('.st-word-opt').forEach(function (b) {
                    b.disabled = true;
                    if (b.textContent === w.meaning) b.classList.add('is-right');
                    else if (b === btn) b.classList.add('is-wrong');
                });
                state.wordTimer = setTimeout(showChoice, 1300);
            });
            box.appendChild(btn);
        });
    }

    function startCode() {
        showStage('code');
        var s = '';
        for (var i = 0; i < 6; i++) {
            s += ALPHABET.charAt(Math.floor(Math.random() * ALPHABET.length));
        }
        state.code = s;
        var input = document.getElementById('stCodeInput');
        input.value = '';
        renderCode('');
        try { input.focus({ preventScroll: true }); } catch (e) {}
    }

    function renderCode(typed) {
        var clean = typed.replace(/\s+/g, '').toLowerCase();
        var targetEl = document.getElementById('stCodeTarget');
        targetEl.innerHTML = '';
        for (var i = 0; i < state.code.length; i++) {
            var span = document.createElement('span');
            span.textContent = state.code[i];
            if (i < clean.length) {
                span.className = clean[i] === state.code[i] ? 'is-ok' : 'is-bad';
            }
            targetEl.appendChild(span);
        }
        if (clean === state.code) {
            showChoice();
        }
    }

    function showChoice() {
        updateAppBindings();
        renderReality();
        showStage('choice');
    }

    function showDone(skipped) {
        var titleEl = document.getElementById('stDoneTitle');
        var subEl = document.getElementById('stDoneSub');
        if (skipped) {
            titleEl.textContent = ENCOURAGEMENTS[state.skipCount % ENCOURAGEMENTS.length];
            state.skipCount++;
            subEl.textContent = 'About 5 minutes back in your day.';
        } else {
            titleEl.textContent = 'Going into ' + APPS[state.appKey].name + ' on purpose.';
            subEl.textContent = 'In the app, it unlocks for your chosen time and pauses again when time is up.';
        }
        showStage('done');
    }

    function runExercise() {
        updateAppBindings();
        if (state.exercise === 'word') startWord();
        else if (state.exercise === 'code') startCode();
        else startBreath();
    }

    // Wire sidebar app selector
    var appGroup = document.querySelector('[data-demo-apps]');
    if (appGroup) {
        appGroup.addEventListener('click', function (e) {
            var btn = e.target.closest('button[data-app]');
            if (!btn) return;
            state.appKey = btn.getAttribute('data-app');
            state.realityIdx = 0;
            appGroup.querySelectorAll('button').forEach(function (b) {
                b.setAttribute('aria-checked', b === btn ? 'true' : 'false');
            });
            updateAppBindings();
            renderReality();
        });
    }

    // Wire exercise selector
    var exGroup = document.querySelector('[data-demo-exercises]');
    if (exGroup) {
        exGroup.addEventListener('click', function (e) {
            var btn = e.target.closest('button[data-ex]');
            if (!btn) return;
            state.exercise = btn.getAttribute('data-ex');
            exGroup.querySelectorAll('button').forEach(function (b) {
                b.setAttribute('aria-checked', b === btn ? 'true' : 'false');
            });
            runExercise();
        });
    }

    // Wire weekly minutes slider
    var slider = document.getElementById('demoHours');
    var sliderOut = document.getElementById('demoHoursOut');
    if (slider && sliderOut) {
        slider.addEventListener('input', function () {
            state.minutes = parseInt(slider.value, 10) || 252;
            sliderOut.textContent = fmtMinutes(state.minutes);
            renderReality();
        });
    }

    // Wire code input (no paste, matching TypeTextExercise)
    var codeInput = document.getElementById('stCodeInput');
    if (codeInput) {
        codeInput.addEventListener('paste', function (e) { e.preventDefault(); });
        codeInput.addEventListener('input', function () { renderCode(codeInput.value); });
    }

    // Wire intention chips
    var intentBox = chamber.querySelector('[data-demo-intentions]');
    if (intentBox) {
        intentBox.addEventListener('click', function (e) {
            var chip = e.target.closest('.st-chip');
            if (!chip) return;
            var was = chip.getAttribute('aria-pressed') === 'true';
            intentBox.querySelectorAll('.st-chip').forEach(function (c) {
                c.setAttribute('aria-pressed', 'false');
            });
            if (!was) chip.setAttribute('aria-pressed', 'true');
        });
    }

    // Wire chamber actions
    chamber.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-action]');
        if (!btn) return;
        var act = btn.getAttribute('data-action');
        if (act === 'restart') {
            runExercise();
        } else if (act === 'toChoice') {
            showChoice();
        } else if (act === 'nextReality') {
            state.realityIdx++;
            renderReality();
        } else if (act === 'nextAlt') {
            state.altIdx = (state.altIdx + 1) % ALTERNATIVES.length;
            document.getElementById('stAltText').textContent = ALTERNATIVES[state.altIdx];
        } else if (act === 'skip') {
            showDone(true);
        } else if (act === 'continue') {
            showDone(false);
        }
    });

    updateAppBindings();
    renderReality();
})();
