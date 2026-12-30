/* Visitor statistics: Google Analytics 4, property "rexyrex.github.io (website)".
   Dependency-free. /js/common.js loads this file on every page that has the
   site chrome; the few pages without it link the file themselves.

   What is measured
   - every page view
   - where the visit came from: Google's own referrer and utm_ handling, plus
     in-app browsers (KakaoTalk, Instagram, ...), which send no referrer and
     would otherwise all be filed under "direct"
   - store_click, app_download, game_open: the clicks the pages exist for
   - section_view: the stops of the home page that were really looked at
   - whatever a page reports itself with window.rexTrack(name, params)
   Scrolling to the end, outbound links and time on page come from the
   property's enhanced measurement, not from here.

   What is never sent
   - query strings and fragments, except campaign tags. A shared quiz's ?id=
     opens a chat room's quiz, so it must not end up in a report.
   - the title of a shared quiz (it names the chat room)
   - advertising signals: ad storage and personalization are denied

   Nobody is measured who asks not to be (Global Privacy Control, Do Not
   Track), and visitors in the EEA, the UK and Switzerland get no analytics
   cookie. /?analytics=off turns it off for good in that browser (for our own
   devices), /?analytics=on turns it back on. The notice is on /support/. */
(function () {
    'use strict';

    var ID = 'G-QELMBZN3PK';
    var HOST = 'rexyrex.github.io';
    var OFF_KEY = 'rex-analytics';
    var CAMPAIGN = /^(utm_[a-z_]+|gclid|gbraid|wbraid|dclid|srsltid|fbclid)$/;
    // EEA, the UK and Switzerland: no cookie without a consent banner
    var NO_COOKIE = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IS', 'IE', 'IT', 'LV',
        'LI', 'LT', 'LU', 'MT', 'NL', 'NO', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'GB', 'CH'];

    // Pages may call this at any time; it does nothing when measuring is off.
    window.rexTrack = window.rexTrack || function () {};

    if (window.rexAnalyticsLoaded) return;
    window.rexAnalyticsLoaded = true;

    function optedOut() {
        try {
            var m = /[?&]analytics=(on|off)\b/.exec(location.search);
            if (m && m[1] === 'off') localStorage.setItem(OFF_KEY, 'off');
            if (m && m[1] === 'on') localStorage.removeItem(OFF_KEY);
            return localStorage.getItem(OFF_KEY) === 'off';
        } catch (e) {
            return false;
        }
    }

    if (optedOut() || location.hostname !== HOST) return;
    if (navigator.globalPrivacyControl || navigator.doNotTrack === '1') return;
    if (navigator.webdriver || /HeadlessChrome/.test(navigator.userAgent)) return;      // scripts, not people

    /* ---------- What page this is -------------------------------- */

    var path = location.pathname.replace(/index\.html$/, '');
    var appOfPath = (/^\/apps\/([^/]+)\//.exec(path) || [])[1] || '';
    var isQuiz = path.indexOf('/apps/kakaoparser/quiz/') === 0;

    // The address without anything that could identify a person or open
    // something private: only campaign tags survive.
    function clean(href) {
        try {
            var url = new URL(href, location.href);
            if (url.protocol !== 'https:' && url.protocol !== 'http:') return href;
            var keep = [];
            url.searchParams.forEach(function (value, key) {
                if (CAMPAIGN.test(key)) keep.push(encodeURIComponent(key) + '=' + encodeURIComponent(value));
            });
            return url.origin + url.pathname + (keep.length ? '?' + keep.join('&') : '');
        } catch (e) {
            return '';
        }
    }

    /* ---------- Where the visit came from ------------------------ */

    var IN_APP = [
        [/KAKAOTALK/i, 'kakaotalk', 'social'],
        [/Instagram/i, 'instagram', 'social'],
        [/Barcelona/, 'threads', 'social'],
        [/FBAN|FBAV|FB_IAB/, 'facebook', 'social'],
        [/\bLine\//, 'line', 'social'],
        [/Twitter/i, 'twitter', 'social'],
        [/musical_ly|BytedanceWebview|TikTok/i, 'tiktok', 'social'],
        [/NAVER\(inapp/i, 'naver', 'referral'],
        [/DaumApps/i, 'daum', 'referral'],
        [/; wv\)/, 'android_app', 'referral']   // a web view inside some other app, ours included
    ];

    // Only for visits Google could not place itself: no referrer, no tags.
    function origin() {
        if (/[?&](utm_source|gclid|gbraid|wbraid|dclid|srsltid)=/.test(location.search)) return null;
        var ref = document.referrer;
        var app = /^android-app:\/\/([^/]+)/.exec(ref);
        if (app) return { source: app[1], medium: 'referral' };
        if (ref) return null;
        for (var i = 0; i < IN_APP.length; i++) {
            if (IN_APP[i][0].test(navigator.userAgent)) return { source: IN_APP[i][1], medium: IN_APP[i][2] };
        }
        return null;
    }

    /* ---------- Google tag --------------------------------------- */
    // The order matters. gtag('js') makes the tag configure itself and send the
    // page view at once, and it then ignores whatever a later gtag('config')
    // says (seen 2026-12-30). So everything it must know is set before that:
    // move `set` below `js` and quiz links and room names go out as they are.
    //
    // The typing game and /parser/ run Firebase Analytics on the same page with
    // their own ids; the settings below suit those too, and every event of ours
    // names the id it is for.

    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
    var gtag = function () { window.gtag.apply(window, arguments); };

    gtag('consent', 'default', {
        analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied',
        region: NO_COOKIE
    });
    gtag('consent', 'default', {
        analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied'
    });

    var settings = {
        page_location: clean(location.href),
        page_title: isQuiz ? '우리 방 퀴즈' : document.title,
        allow_google_signals: false,
        allow_ad_personalization_signals: false
    };
    if (document.referrer) settings.page_referrer = clean(document.referrer);
    var from = origin();
    if (from) {
        settings.campaign_source = from.source;
        settings.campaign_medium = from.medium;
    }
    gtag('set', settings);
    gtag('js', new Date());
    gtag('config', ID);

    var tag = document.createElement('script');
    tag.async = true;
    tag.src = 'https://www.googletagmanager.com/gtag/js?id=' + ID;
    document.head.appendChild(tag);

    function track(name, params) {
        var p = { send_to: ID };
        for (var k in params || {}) if (params[k]) p[k] = params[k];
        gtag('event', name, p);
    }
    window.rexTrack = track;

    /* ---------- Clicks that matter ------------------------------- */

    // Which app a link is about: the page it is on, the card around it, or
    // failing both the store's own id.
    function appOf(a, fallback) {
        var card = a.closest('[data-app]');
        return (card && card.getAttribute('data-app')) || appOfPath || fallback || '';
    }

    function onClick(e) {
        if (e.type === 'auxclick' && e.button !== 1) return;
        var a = e.target && e.target.closest && e.target.closest('a[href]');
        if (!a) return;
        var url;
        try { url = new URL(a.href); } catch (err) { return; }

        if (url.hostname === 'play.google.com' && url.pathname.indexOf('/store/apps/details') === 0) {
            var pkg = url.searchParams.get('id') || '';
            track('store_click', { store: 'Google Play', app: appOf(a, pkg.replace(/^com\.rexyrex\./, '')) });
        } else if (url.hostname === 'apps.apple.com') {
            track('store_click', { store: 'App Store', app: appOf(a, (/id\d+/.exec(url.pathname) || [])[0]) });
        } else if (/\.(dmg|exe|msi|zip|apk)$/i.test(url.pathname)) {
            var file = url.pathname.split('/').pop();
            track('app_download', { app: appOf(a, file.replace(/\.\w+$/, '').replace(/[-_.]?\d.*$/, '')), file: file });
        } else if (url.hostname === HOST && url.pathname === '/deadlyBalloons/play/') {
            track('game_open', { app: 'deadly_balloons_3' });      // the game itself is a build we do not edit
        } else if (url.hostname === 'games.rexy.win') {
            track('game_open', { app: 'games.rexy.win' });
        }
    }
    document.addEventListener('click', onClick, true);
    document.addEventListener('auxclick', onClick, true);

    /* ---------- Home page stops ---------------------------------- */
    // One section_view per stop and visit, once it has held the middle of
    // the screen for a second, so scrolling past does not count.

    function watchStops() {
        var stops = document.querySelectorAll('section.stop[id]');
        if (!stops.length || !('IntersectionObserver' in window)) return;
        var timers = {};
        var io = new IntersectionObserver(function (entries) {
            entries.forEach(function (entry) {
                var id = entry.target.id;
                clearTimeout(timers[id]);
                if (!entry.isIntersecting) return;
                timers[id] = setTimeout(function () {
                    io.unobserve(entry.target);
                    track('section_view', { section: id });
                }, 1000);
            });
        }, { rootMargin: '-50% 0px -50% 0px' });
        for (var i = 0; i < stops.length; i++) io.observe(stops[i]);
    }

    if (document.readyState !== 'loading') watchStops();
    else document.addEventListener('DOMContentLoaded', watchStops);
})();
