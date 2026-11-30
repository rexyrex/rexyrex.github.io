/* Kept — /apps/message_keeper/
   The "follow one message" demo: three steps set data-state on #demo,
   the app choice sets data-family; CSS draws the rest. Plus a small
   reveal on scroll that only runs with JS and stops under reduced
   motion. Dependency-free. */
(function () {
    'use strict';

    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // ---------- demo ----------
    var demo = document.getElementById('demo');
    if (demo) {
        var ORDER = ['arrive', 'kept', 'delete'];
        var CAPTION = {
            wa: {
                arrive: 'Sam’s message arrives. Your phone shows it as a notification, and that is all Kept needs.',
                kept: 'Kept saves a copy the moment the notification appears: the text, Sam’s name and the chat. It stays on this phone.',
                'delete': 'Sam deletes it. The chat now says “This message was deleted”, but Kept still has the words, marks them “Deleted by sender” and, if you like, tells you with a quiet alert.'
            },
            other: {
                arrive: 'Sam’s message arrives. Your phone shows it as a notification, and that is all Kept needs.',
                kept: 'Kept saves a copy the moment the notification appears: the text, Sam’s name and the chat. It stays on this phone.',
                'delete': 'Sam deletes it. These apps just remove the notification, which looks the same as you reading it. Kept still has the message, but it doesn’t flag it or send an alert.'
            }
        };
        var steps = Array.prototype.slice.call(demo.querySelectorAll('[data-step]'));
        var radios = Array.prototype.slice.call(demo.querySelectorAll('input[name="demo-app"]'));
        var caption = demo.querySelector('.demo-caption');

        var set = function (state) {
            demo.setAttribute('data-state', state);
            var at = ORDER.indexOf(state);
            steps.forEach(function (b) {
                if (ORDER.indexOf(b.getAttribute('data-step')) === at) b.setAttribute('aria-current', 'step');
                else b.removeAttribute('aria-current');
            });
            var fam = demo.getAttribute('data-family') === 'other' ? 'other' : 'wa';
            if (caption) caption.textContent = CAPTION[fam][state];
        };

        steps.forEach(function (b) {
            b.addEventListener('click', function () { set(b.getAttribute('data-step')); });
        });
        radios.forEach(function (r) {
            r.addEventListener('change', function () {
                if (!r.checked) return;
                demo.setAttribute('data-family', r.value);
                set(demo.getAttribute('data-state') || 'arrive');
            });
        });
        set('arrive');
    }

    // ---------- reveal ----------
    var items = document.querySelectorAll('.kp-feature-grid > *, .how-card, .kp-private-grid > *, .faq details');
    if (reduced || !('IntersectionObserver' in window)) return;
    Array.prototype.forEach.call(items, function (el) { el.classList.add('kp-reveal'); });
    var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) {
            if (!e.isIntersecting) return;
            e.target.classList.add('is-in');
            io.unobserve(e.target);
        });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
    Array.prototype.forEach.call(items, function (el) { io.observe(el); });
})();
