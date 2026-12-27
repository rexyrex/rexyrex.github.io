/* 번갈아 / Byturn: /apps/shift_calendar/
   Dependency-free. The page is complete without it; it adds
   1. the 한국어 / English toggle (<head> has already picked the language before first paint),
   2. links in place of the "곧 나와요" badges once the store addresses are in the JSON-LD,
   3. the line for now on the day strip,
   4. the month: a cycle, today's place in it and, if wanted, a second person's. It follows the app: the cycles, codes,
      colours and times are those of lib/domain/presets.dart, and a shared day off is one on which nobody works
      (lib/features/people/free_together.dart). After a change there copy it here.
   Dates are whole days counted from 1970 in the visitor's own calendar, never instants, so no time zone can shift one. */
(() => {
  'use strict';

  const root = document.documentElement;
  const $ = (q, at = document) => at.querySelector(q);
  const $$ = (q, at = document) => [...at.querySelectorAll(q)];
  const make = (tag, props = {}, ...kids) => {
    const el = Object.assign(document.createElement(tag), props);
    el.append(...kids);
    return el;
  };
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  /* ---------- Language ---------- */
  const TITLE = { ko: '번갈아 - 교대근무 달력, 듀티 근무표 알람 — Rexyrex', en: 'Byturn: Shift Work Calendar — Rexyrex' };
  const ABOUT = {
    ko: $('meta[name="description"]').content,
    en: 'A shift calendar that reads your roster from a photo. Patterns, widgets that change at midnight, an alarm for each shift, days off in common. Coming soon to Android and iPhone.',
  };
  let lang = root.dataset.lang === 'en' ? 'en' : 'ko';

  function speak(next, chosen) {
    lang = next;
    root.lang = root.dataset.lang = lang;
    document.title = TITLE[lang];
    $('meta[name="description"]').content = ABOUT[lang];
    for (const b of $$('[data-set-lang]')) b.setAttribute('aria-pressed', String(b.dataset.setLang === lang));
    for (const el of $$('[data-label-ko]')) el.setAttribute('aria-label', el.getAttribute(`data-label-${lang}`));
    if (chosen) {
      try { localStorage.setItem('rex-lang', lang); } catch { /* private mode */ }
      const url = new URL(location.href);
      url.searchParams.set('lang', lang);
      history.replaceState(history.state, '', url.pathname + url.search + url.hash);
    }
    draw();
  }

  /* ---------- Store links: the addresses live in the "sameAs" list of the JSON-LD in <head> ---------- */
  try {
    const links = JSON.parse($('#app-data').textContent).sameAs || [];
    const GET = { play: { ko: '다운로드하기', en: 'GET IT ON' }, ios: { ko: '다운로드하기', en: 'Download on the' } };
    const HOST = { play: 'play.google.com', ios: 'apps.apple.com' };
    const out = Object.keys(HOST).filter((store) => {
      const url = links.find((l) => new URL(l).hostname === HOST[store]);
      if (!url) return false;
      for (const soon of $$(`.is-soon[data-store="${store}"]`)) {
        const a = make('a', { className: 'store-badge', href: url, target: '_blank', rel: 'noopener noreferrer' }, ...soon.childNodes);
        for (const l of ['ko', 'en']) $(`small [lang="${l}"]`, a).textContent = GET[store][l];
        soon.replaceWith(a);
      }
      return true;
    });
    if (out.length) {
      const where = { play: 'Google Play', ios: 'App Store' };
      const both = out.length === 2;
      const answer = $('[data-soon]');
      $('[lang="ko"]', answer).textContent = both ? '지금 Google Play와 App Store에서 받을 수 있어요.' : `지금 ${where[out[0]]}에서 받을 수 있어요. 다른 스토어에도 곧 나와요.`;
      $('[lang="en"]', answer).textContent = both ? 'It is out now, on Google Play and the App Store.' : `It is out now on ${where[out[0]]}. The other store follows soon.`;
    }
  } catch { /* the badges keep saying "곧 나와요" */ }

  /* ---------- Shifts and cycles ---------- */
  // [code, name] in each language, the tone, and the hours in minutes from midnight. No hours: a day off.
  const KINDS = {
    D: { ko: ['D', '데이'], en: ['D', 'Day'], tone: 'sun', at: [420, 900] },
    E: { ko: ['E', '이브닝'], en: ['E', 'Evening'], tone: 'coral', at: [900, 1380] },
    N: { ko: ['N', '나이트'], en: ['N', 'Night'], tone: 'night', at: [1380, 1860] },
    O: { ko: ['OFF', '오프'], en: ['OFF', 'Off'], tone: 'mist' },
    주: { ko: ['주', '주간'], en: ['D', 'Day'], tone: 'sun', at: [420, 1140], at8: [420, 900] },
    오: { ko: ['오', '오후'], en: ['E', 'Evening'], tone: 'coral', at: [900, 1380] },
    야: { ko: ['야', '야간'], en: ['N', 'Night'], tone: 'night', at: [1140, 1860], at8: [1380, 1860] },
    당: { ko: ['당', '당직'], en: ['24', '24 h duty'], tone: 'teal', at: [540, 1980] },
    비: { ko: ['비', '비번'], en: ['R', 'Rest day'], tone: 'graphite' },
    휴: { ko: ['휴', '휴무'], en: ['OFF', 'Off'], tone: 'mist' },
  };
  const CYCLES = {
    nurse10: { days: 'DDEEONNNOO', three: true },
    '4j2k_4': { days: '주야비휴' },
    '4j2k_8': { days: '주주휴휴야야휴휴' },
    '4j3k_8': { days: '주주오오야야휴휴', three: true },
    dbh: { days: '당비휴' },
    fire21: { days: '주주주주주비비야비야비야비당비야비야비당비' },
    '4on4off': { days: '주주주주휴휴휴휴' },
    panama: { days: '주주휴휴주주주휴휴야야휴휴휴' },
  };
  const DAY = 1440;

  const me = { cycle: 'nurse10', place: 3 };
  const other = { cycle: '4j2k_4', place: 1, on: false };

  const kind = (who, day) => {
    const { days } = CYCLES[who.cycle];
    const n = days.length;
    return KINDS[days[(((who.place + day - today()) % n) + n) % n]];
  };
  const hours = (who, k) => (CYCLES[who.cycle].three && k.at8) || k.at;

  /* ---------- Days ---------- */
  const today = () => {
    const d = new Date();
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5;
  };
  const say = (day, form) => new Intl.DateTimeFormat(lang === 'ko' ? 'ko-KR' : 'en-US', { timeZone: 'UTC', ...form }).format(day * 864e5);
  const clock = (m) => `${String(Math.floor((m % DAY) / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  let shift = 0; // months away from this one

  /* ---------- The month ---------- */
  const cells = $$('#byCal tbody td').map((td) => ({
    td,
    date: $('.by-date', td),
    mine: $('.by-shift', td),
    theirs: td.appendChild(make('span', { className: 'by-theirs', hidden: true })),
    note: td.appendChild(make('span', { className: 'app-visually-hidden' })),
  }));

  function drawMonth(pop) {
    const now = today();
    const base = new Date(now * 864e5);
    const first = Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + shift, 1) / 864e5;
    const month = new Date(first * 864e5).getUTCMonth();
    const start = first - new Date(first * 864e5).getUTCDay();
    const counts = new Map([...new Set(CYCLES[me.cycle].days)].map((l) => [KINDS[l], 0]));
    let shared = 0;

    $('#byMonthName').textContent = say(first, { year: 'numeric', month: 'long' });
    $$('#byCal thead th').forEach((th, i) => { th.textContent = say(start + i, { weekday: 'short' }); });

    $('#byCal').classList.toggle('has-other', other.on);
    cells.forEach((c, i) => {
      const day = start + i;
      const date = new Date(day * 864e5);
      const inside = date.getUTCMonth() === month;
      const k = kind(me, day);
      const t = kind(other, day);
      const both = inside && other.on && !k.at && !t.at;
      if (inside) {
        counts.set(k, counts.get(k) + 1);
        shared += both;
      }
      c.date.textContent = date.getUTCDate();
      c.mine.textContent = k[lang][0];
      const was = c.mine.className;
      c.mine.className = `by-shift t-${k.tone}`;
      c.theirs.textContent = t[lang][0];
      const shown = !c.theirs.hidden;
      c.theirs.hidden = !other.on;
      const lit = c.td.classList.contains('is-shared');
      c.td.className = [!inside && 'is-out', day === now && 'is-now', both && 'is-shared'].filter(Boolean).join(' ');
      if (day === now) c.td.setAttribute('aria-current', 'date'); else c.td.removeAttribute('aria-current');
      c.note.textContent = both ? (lang === 'ko' ? '같이 쉬는 날' : 'Both off') : '';
      if (!pop || calm.matches) return;
      const wait = Math.min(Math.abs(day - now), 34) * 11;
      if (was !== c.mine.className) c.mine.animate([{ transform: 'scale(0.55)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260, delay: wait, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1.2)', fill: 'backwards' });
      if (other.on && !shown) c.theirs.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, delay: wait, fill: 'backwards' });
      if (both && !lit) c.date.animate([{ transform: 'scale(0.4)' }, { transform: 'scale(1.18)' }, { transform: 'none' }], { duration: 380, delay: wait + 160, easing: 'ease-out', fill: 'backwards' });
    });

    $('#byCounts').replaceChildren(...[...counts]
      .map(([k, n]) => make('span', {}, make('b', { className: `s-${k.tone}`, textContent: k[lang][0], title: k[lang][1] }), ` ${n}`)));
    drawShared(shared, first, now);
  }

  function drawShared(n, first, now) {
    const line = $('#byShared');
    line.classList.toggle('is-lit', other.on && n > 0);
    if (!other.on) {
      line.textContent = lang === 'ko' ? '한 사람을 더하면 같이 쉬는 날이 켜져요.' : 'Add someone and the days you share light up.';
      return;
    }
    let next = now;
    while (next < now + 366 && (kind(me, next).at || kind(other, next).at)) next++;
    const name = say(first, { month: 'long' });
    const when = say(next, { month: 'long', day: 'numeric', weekday: 'long' });
    if (next === now + 366) {
      line.textContent = lang === 'ko' ? '이 두 패턴은 같이 쉬는 날이 없어요.' : 'These two cycles never share a day off.';
    } else if (lang === 'ko') {
      line.textContent = `${name}에 같이 쉬는 날은 ${n}일이에요. ${next === now ? '오늘도 같이 쉬어요.' : `다음은 ${when}이에요.`}`;
    } else {
      line.textContent = `${n === 0 ? 'No days' : n === 1 ? 'One day' : `${n} days`} off together in ${name}. ${next === now ? 'Today is one.' : `Next: ${when}.`}`;
    }
  }

  /* ---------- Which of these is today ---------- */
  function drawDays(box, who, name) {
    const { days } = CYCLES[who.cycle];
    box.dataset.n = days.length;
    box.replaceChildren(...[...days].map((letter, i) => {
      const k = KINDS[letter];
      const input = make('input', { type: 'radio', name, value: i, checked: i === who.place });
      input.addEventListener('change', () => {
        who.place = i;
        label(box, who);
        drawMonth(true);
        drawTurn();
      });
      return make('label', {}, input,
        make('span', { className: `by-tile t-${k.tone}`, textContent: k[lang][0] }),
        make('small'));
    }));
    label(box, who);
  }
  const label = (box, who) => $$('small', box).forEach((s, i) => {
    s.textContent = i === who.place ? (lang === 'ko' ? '오늘' : 'Today') : lang === 'ko' ? `${i + 1}일째` : `Day ${i + 1}`;
  });

  /* ---------- 23:59 and 00:00 ---------- */
  function drawTurn() {
    const now = today();
    [[$('#byToday'), now], [$('#byTomorrow'), now + 1]].forEach(([box, day]) => {
      const k = kind(me, day);
      const before = kind(me, day - 1);
      const bars = [];
      if (before.at) bars.push([hours(me, before)[0] - DAY, hours(me, before)[1] - DAY, before.tone]);
      if (k.at) bars.push([...hours(me, k), k.tone]);
      $('.by-widget-date', box).textContent = say(day, { month: lang === 'ko' ? 'long' : 'short', day: 'numeric', weekday: 'short' });
      const face = $('.by-widget-face', box);
      face.className = `by-widget-face t-${k.tone}`;
      face.replaceChildren(make('b', { textContent: k[lang][0] }), make('span', { textContent: k[lang][1] }));
      $('.by-widget-time', box).textContent = k.at ? hours(me, k).map(clock).join('–') : lang === 'ko' ? '쉬는 날' : 'Day off';
      $('.by-strip', box).replaceChildren(...bars
        .map(([a, b, tone]) => [Math.max(a, 0), Math.min(b, DAY), tone])
        .filter(([a, b]) => b > a)
        .map(([a, b, tone]) => {
          const bar = make('i', { className: `t-${tone}` });
          bar.style.left = `${(a / DAY) * 100}%`;
          bar.style.width = `${((b - a) / DAY) * 100}%`;
          return bar;
        }));
    });
  }

  /* ---------- The line for now ---------- */
  function tick() {
    const d = new Date();
    const m = d.getHours() * 60 + d.getMinutes();
    const line = $('#byNow');
    line.style.setProperty('--at', m / DAY);
    line.firstElementChild.textContent = `${lang === 'ko' ? '지금' : 'Now'} ${clock(m)}`;
    line.hidden = false;
  }

  /* ---------- Controls ---------- */
  const picks = $$('input[name="by-cycle"]');
  const names = () => picks.map((p) => [p.value, $(`.by-cycle-name [lang="${lang}"]`, p.closest('label')).textContent]);
  for (const p of picks) {
    p.addEventListener('change', () => {
      me.cycle = p.value;
      me.place = 0;
      drawDays($('#byDays'), me, 'by-place');
      drawMonth(true);
      drawTurn();
    });
  }
  $('#byOther').addEventListener('change', (e) => {
    other.on = e.target.checked;
    $('#byOtherBody').hidden = !other.on;
    drawMonth(true);
  });
  $('#byOtherCycle').addEventListener('change', (e) => {
    other.cycle = e.target.value;
    other.place = 0;
    drawDays($('#byOtherDays'), other, 'by-other-place');
    drawMonth(true);
  });
  $('#byPrev').addEventListener('click', () => { shift--; drawMonth(false); });
  $('#byNext').addEventListener('click', () => { shift++; drawMonth(false); });

  function draw() {
    $('#byOtherCycle').replaceChildren(...names().map(([value, text]) => make('option', { value, textContent: text, selected: value === other.cycle })));
    drawDays($('#byDays'), me, 'by-place');
    drawDays($('#byOtherDays'), other, 'by-other-place');
    drawMonth(false);
    drawTurn();
    tick();
  }

  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-set-lang]');
    if (b && b.dataset.setLang !== lang) speak(b.dataset.setLang, true);
  });

  // A browser may bring the form back as it was left: go by what is on the page.
  const kept = picks.find((p) => p.checked);
  if (kept) me.cycle = kept.value;
  other.on = $('#byOther').checked;
  $('#byOtherBody').hidden = !other.on;

  speak(lang, false);
  let lastDay = today();
  setInterval(() => {
    tick();
    if (today() !== lastDay) { // midnight, here too
      for (const who of [me, other]) who.place = (who.place + 1) % CYCLES[who.cycle].days.length;
      lastDay = today();
      draw();
    }
  }, 15000);

  /* ---------- The roster turns into colours when it comes into view ---------- */
  const sheet = $('#bySheet');
  if ('IntersectionObserver' in window && !calm.matches) {
    sheet.classList.add('is-waiting');
    const seen = new IntersectionObserver((entries) => {
      if (!entries[0].isIntersecting) return;
      sheet.classList.remove('is-waiting');
      seen.disconnect();
    }, { threshold: 0.45 });
    seen.observe(sheet);
  }
})();
