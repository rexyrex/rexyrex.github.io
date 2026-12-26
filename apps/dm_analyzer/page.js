/* DMA: DM Analyzer — /apps/dm_analyzer/
   The demo thread, counted the way the app counts a chat between two
   people (lib/analysis/chat_analyzer.dart):
   - a conversation starts with the first message after 3 quiet hours;
   - a reply is the other person's next message inside a conversation, and
     an average needs 5 of them;
   - a laugh is a message with a real laugh in it;
   - hearts are reactions left on the other person's messages;
   - Balance averages how even the messages, characters, starts and replies
     are, plus how close the two reply speeds are.
   After a change there, copy the rule here. Dependency-free; without it
   the page shows the Messages count written in the HTML. */
(function () {
    'use strict';

    var thread = document.getElementById('demoThread');
    if (!thread) return;

    var LEO = 0, MAYA = 1;
    var NAMES = ['Leo', 'Maya'];
    var SESSION_MIN = 3 * 60;
    var MIN_REPLIES = 5;
    // the English part of the app's laughPattern
    var LAUGH = /\b(?:lo+l(?:o+l)*|lmf?ao+|rofl|h+a+h+a+[ha]*|h+e+h+e+[he]*|h+i+h+i+[hi]*)\b|😂|🤣|😆|😹/i;
    var HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-8.5-5.3-8.5-11.4A4.9 4.9 0 0 1 12 6.5a4.9 4.9 0 0 1 8.5 3.1C20.5 15.7 12 21 12 21z"/></svg>';

    var $ = function (id) { return document.getElementById(id); };
    var lens = 'messages';

    var msgs = Array.prototype.map.call(thread.querySelectorAll('li[data-at]'), function (li) {
        var button = li.querySelector('button');
        var who = li.classList.contains('is-them') ? LEO : MAYA;
        var text = button.textContent;
        var m = { li: li, button: button, who: who, at: +li.dataset.at, text: text, reel: 'reel' in li.dataset, out: false, tag: null, heart: null };
        if ('heart' in li.dataset) {
            m.heart = document.createElement('span');
            m.heart.className = 'demo-heart by-' + (who === LEO ? 'maya' : 'leo');
            m.heart.innerHTML = HEART + NAMES[1 - who];
            li.appendChild(m.heart);
        }
        m.tag = document.createElement('span');
        m.tag.className = 'demo-tag';
        m.tag.hidden = true;
        li.appendChild(m.tag);
        button.setAttribute('aria-pressed', 'false');
        button.setAttribute('aria-label', NAMES[who] + ': ' + text + '. Take out of the count');
        button.addEventListener('click', function () {
            m.out = !m.out;
            button.setAttribute('aria-pressed', String(m.out));
            draw();
        });
        return m;
    });

    function pair() { return [0, 0]; }

    function count() {
        var r = { messages: pair(), chars: pair(), starts: pair(), laughs: pair(), hearts: pair(), replies: pair(), wait: pair() };
        var prev = null;
        msgs.forEach(function (m) {
            m.start = m.laugh = false;
            m.gap = null;
            if (m.out) return;
            r.messages[m.who]++;
            // a shared reel is a message without text of its own
            if (!m.reel) r.chars[m.who] += Array.from(m.text).length;
            var gap = prev ? m.at - prev.at : Infinity;
            if (gap >= SESSION_MIN) {
                m.start = true;
                r.starts[m.who]++;
            } else if (prev.who !== m.who) {
                m.gap = gap;
                r.replies[m.who]++;
                r.wait[m.who] += gap;
            }
            if (!m.reel && LAUGH.test(m.text)) {
                m.laugh = true;
                r.laughs[m.who]++;
            }
            if (m.heart) r.hearts[1 - m.who]++;
            prev = m;
        });
        return r;
    }

    function average(r, who) { return r.replies[who] ? r.wait[who] / r.replies[who] : 0; }

    function balance(r) {
        var even = function (p) { return p[0] + p[1] === 0 ? 1 : 1 - Math.abs(p[0] / (p[0] + p[1]) - 0.5) * 2; };
        if (!r.messages[0] && !r.messages[1]) return 0;
        var parts = [even(r.messages), even(r.chars), even(r.starts), even(r.replies)];
        if (r.replies[0] >= MIN_REPLIES && r.replies[1] >= MIN_REPLIES) {
            var a = Math.max(average(r, 0) * 60, 3), b = Math.max(average(r, 1) * 60, 3);
            parts.push(Math.min(a, b) / Math.max(a, b));
        }
        return Math.round(100 * parts.reduce(function (x, y) { return x + y; }, 0) / parts.length);
    }

    var LENSES = {
        messages: {
            says: 'writes more', tie: 'Neck and neck',
            rule: 'Every message counts once, whoever sends it. Calls are counted on their own.',
            hit: function (m) { return true; }
        },
        starts: {
            says: 'texts first more often', tie: 'They take turns texting first',
            rule: 'The first message after 3 quiet hours starts a new conversation.',
            hit: function (m) { return m.start; }
        },
        replies: {
            says: 'replies faster', tie: 'Equally quick',
            rule: 'The wait before each answer inside a conversation. An average needs at least 5 replies.',
            hit: function (m) { return m.gap !== null; }
        },
        laughs: {
            says: 'laughs more', tie: 'They laugh the same',
            rule: 'Messages with a real laugh in them, like haha, lol or 😂. One message, one laugh.',
            hit: function (m) { return m.laugh; }
        },
        hearts: {
            says: 'gives more hearts', tie: 'Hearts are even',
            rule: "Heart reactions, counted for the person who left them on the other's message.",
            hit: function () { return false; }
        }
    };

    function minutes(v) { return v < 1 ? 'under 1 min' : Math.round(v) + ' min'; }

    function draw() {
        var r = count(), l = LENSES[lens], shown, values, ahead;

        if (lens === 'replies') {
            var enough = [r.replies[0] >= MIN_REPLIES, r.replies[1] >= MIN_REPLIES];
            values = [average(r, 0), average(r, 1)];
            shown = values.map(function (v, i) { return enough[i] ? minutes(v) : 'too few'; });
            ahead = !enough[0] || !enough[1] ? null : values[0] === values[1] ? -1 : values[0] < values[1] ? 0 : 1;
        } else {
            values = r[lens];
            shown = values.map(String);
            ahead = values[0] === values[1] ? -1 : values[0] > values[1] ? 0 : 1;
        }

        var verdict = ahead === null ? 'Not enough replies to compare' : ahead < 0 ? l.tie : NAMES[ahead] + ' ' + l.says;
        if ($('demoVerdict').textContent !== verdict) $('demoVerdict').textContent = verdict;
        $('demoLeo').textContent = shown[0];
        $('demoMaya').textContent = shown[1];
        var sum = values[0] + values[1];
        $('demoBar').style.setProperty('--leo', (sum ? values[0] / sum * 100 : 50).toFixed(1) + '%');
        $('demoRule').textContent = l.rule;

        var b = balance(r);
        $('demoBalance').textContent = b;
        $('demoArc').style.setProperty('--v', b);
        $('demoReset').hidden = !msgs.some(function (m) { return m.out; });

        msgs.forEach(function (m) {
            m.li.classList.toggle('is-out', m.out);
            m.li.classList.toggle('is-counted', !m.out && l.hit(m));
            m.tag.hidden = m.out || lens !== 'replies' || m.gap === null;
            if (!m.tag.hidden) m.tag.textContent = minutes(m.gap);
            if (m.heart) {
                m.heart.hidden = m.out;
                m.heart.classList.toggle('is-counted', lens === 'hearts');
            }
        });
    }

    var chips = document.querySelectorAll('.demo-lenses button');
    Array.prototype.forEach.call(chips, function (chip) {
        chip.addEventListener('click', function () {
            lens = chip.dataset.lens;
            Array.prototype.forEach.call(chips, function (c) { c.setAttribute('aria-pressed', String(c === chip)); });
            draw();
        });
    });

    $('demoReset').addEventListener('click', function () {
        msgs.forEach(function (m) { m.out = false; m.button.setAttribute('aria-pressed', 'false'); });
        draw();
        msgs[0].button.focus({ preventScroll: true });
    });

    draw();
})();
