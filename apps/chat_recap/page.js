/* Chat Recap — /apps/chat_recap/
   The recap deck demo: tap the right 70% for the next card, the left
   30% for the previous one (as in the app), or use the arrow keys; a
   swipe works too. No autoplay, so nothing moves on its own. Plus a
   small reveal on scroll that only runs with JS and stops under
   reduced motion. Dependency-free. */
(function () {
    'use strict';

    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // ---------- deck ----------
    var deck = document.getElementById('deck');
    if (deck) {
        var cards = Array.prototype.slice.call(deck.querySelectorAll('.card'));
        var bars = Array.prototype.slice.call(deck.querySelectorAll('.deck-bars i'));
        var i = 0;
        var show = function (n) {
            i = (n + cards.length) % cards.length;
            deck.setAttribute('data-i', String(i));
            cards.forEach(function (c, k) {
                c.classList.toggle('is-on', k === i);
                c.setAttribute('aria-hidden', k === i ? 'false' : 'true');
            });
            bars.forEach(function (b, k) { b.classList.toggle('is-done', k <= i); });
        };
        deck.querySelector('.deck-next').addEventListener('click', function () { show(i + 1); });
        deck.querySelector('.deck-prev').addEventListener('click', function () { show(i - 1); });
        deck.addEventListener('keydown', function (e) {
            if (e.key === 'ArrowRight') { show(i + 1); e.preventDefault(); }
            if (e.key === 'ArrowLeft') { show(i - 1); e.preventDefault(); }
        });
        var x0 = null;
        deck.addEventListener('touchstart', function (e) { x0 = e.touches[0].clientX; }, { passive: true });
        deck.addEventListener('touchend', function (e) {
            if (x0 === null) return;
            var dx = e.changedTouches[0].clientX - x0;
            x0 = null;
            if (Math.abs(dx) > 40) { show(dx < 0 ? i + 1 : i - 1); e.preventDefault(); }
        });
        show(0);
    }

    // ---------- reveal ----------
    var items = document.querySelectorAll('.cr-feature-grid > *, .how-card, .cr-private-grid > *, .cr-faq details');
    if (reduced || !('IntersectionObserver' in window)) return;
    Array.prototype.forEach.call(items, function (el) { el.classList.add('cr-reveal'); });
    var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) {
            if (!e.isIntersecting) return;
            e.target.classList.add('is-in');
            io.unobserve(e.target);
        });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
    Array.prototype.forEach.call(items, function (el) { io.observe(el); });
})();
