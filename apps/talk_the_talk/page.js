/* 톡더톡 (Talk the Talk) — the page's script. No dependencies.
   Scenes come alive, the pen draws, four questions can be answered, and
   words are said when somebody taps them. Without it the page is complete
   but still: every scene has its picture, the first question its answer. */
(() => {
  const ROOT = '/apps/talk_the_talk/';
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  document.documentElement.classList.add('tt-js');

  const make = (tag, attrs = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === false || v == null) continue;
      if (k === 'class') el.className = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    el.append(...kids.filter((k) => k != null));
    return el;
  };
  const icon = (name, attrs = {}) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    for (const [k, v] of Object.entries(attrs)) svg.setAttribute(k, v);
    if (!attrs['aria-label']) svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(svg.namespaceURI, 'use');
    use.setAttribute('href', `#i-${name}`);
    svg.append(use);
    return svg;
  };

  /* ---------- Store links ------------------------------------------
     The addresses live in the "sameAs" list of the JSON-LD in <head>. */
  const STORES = { ios: 'apps.apple.com', play: 'play.google.com' };
  try {
    const links = JSON.parse($('#app-data').textContent).sameAs || [];
    const found = Object.entries(STORES)
      .map(([store, host]) => [store, links.find((l) => new URL(l).hostname === host)])
      .filter(([, url]) => url);
    for (const [store, url] of found) {
      for (const soon of $$(`.is-soon[data-store="${store}"]`)) {
        const link = make('a', { class: 'store-badge', 'data-store': store, href: url, target: '_blank', rel: 'noopener noreferrer' });
        link.append(...soon.childNodes);
        $('small', link).textContent = '다운로드하기';
        soon.replaceWith(link);
      }
    }
    if (found.length) {
      const has = (s) => found.some(([store]) => store === s);
      $('[data-soon]').textContent = has('ios') && has('play') ? '이제 받을 수 있어요' : has('ios') ? 'App Store에 먼저 나왔어요' : 'Google Play에 먼저 나왔어요';
    }
  } catch { /* the badges keep saying "곧 나와요" */ }

  /* ---------- Sound: one clip at a time, only after a tap ---------- */
  let clip = null;
  let button = null;
  const hush = () => {
    clip?.pause();
    button?.classList.remove('is-on');
    clip = button = null;
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-say]');
    if (!b) return;
    const again = b === button;
    hush();
    if (again) return;
    button = b;
    clip = new Audio(`${ROOT}audio/${b.dataset.say}.m4a`);
    const mine = clip;
    const end = () => { if (clip === mine) hush(); };
    mine.addEventListener('ended', end);
    mine.addEventListener('error', end);
    b.classList.add('is-on');
    mine.play().catch(end);
  });
  const sayButton = (id, words) => {
    const b = make('button', { type: 'button', class: 'tt-say', 'data-say': id, 'aria-label': `${words} 발음 듣기` });
    b.append(icon('say'));
    return b;
  };

  /* ---------- The pen (lib/ui/pen.dart) ----------------------------
     A superellipse that starts at the upper left, drifts outwards and ends
     past where it began, as a quick circle does. */
  const rng = (seed) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const stroke = (kind, w, h, seed, reach, middle = w / 2) => {
    const r = rng(seed * 7919 + 17);
    const jitter = (by) => (r() - 0.5) * 2 * by;
    const cx = w / 2;
    const cy = h / 2;
    if (kind === 'strike') {
      const dx = w < 120 ? Math.max(w * 0.42, h * 0.4) : Math.min(h * 0.55, w * 0.3);
      const mx = Math.min(middle, w - dx) + jitter(Math.min(6, w * 0.05));
      return `M${mx + dx} ${h * 0.1 + jitter(2)}Q${mx + jitter(5)} ${h * 0.5 + jitter(4)} ${mx - dx} ${h * 0.92 + jitter(2)}`;
    }
    const rx = cx + reach;
    const ry = cy + reach;
    const n = 2 + (Math.min(6, Math.max(1, w / h)) - 1) * 0.55;
    const tilt = jitter(0.012);
    let d = '';
    for (let i = 0; i <= 72; i++) {
      const f = i / 72;
      const a = -Math.PI * 0.72 + Math.PI * 2.13 * f;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const drift = 1 + (f - 0.5) * ((4 / Math.max(rx, ry)) * 1.6);
      const px = cx + Math.sign(c) * Math.abs(c) ** (2 / n) * rx * drift;
      const py = cy + Math.sign(s) * Math.abs(s) ** (2 / n) * (ry + (f - 0.5) * 5) + (px - cx) * tilt;
      d += `${i ? 'L' : 'M'}${px.toFixed(1)} ${py.toFixed(1)}`;
    }
    return d;
  };
  const resized = new ResizeObserver((list) => list.forEach(({ target }) => target.ttRedraw?.()));
  /** Marks [el] with a circle or a stroke. With [wait] it is drawn when seen.
      A stroke goes through [over], the words in a wide row. */
  const pen = (el, kind, { seed = 1, reach = 5, wait = false, over = null } = {}) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'tt-ink-mark');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('pathLength', '1');
    svg.append(path);
    el.append(svg);
    el.ttRedraw = () => {
      if (!el.offsetWidth) return;
      const middle = over ? Math.min(el.offsetWidth / 2, over.offsetLeft + over.offsetWidth / 2) : undefined;
      path.setAttribute('d', stroke(kind, el.offsetWidth, el.offsetHeight, seed, reach, middle));
    };
    el.ttRedraw();
    resized.observe(el);
    if (still.matches) return;
    if (!wait) { svg.classList.add('is-drawing'); return; }
    svg.classList.add('is-waiting');
    whenSeen(el, () => svg.classList.replace('is-waiting', 'is-drawing'));
  };
  const seen = new Map();
  const watcher = new IntersectionObserver((list) => {
    for (const { target, isIntersecting } of list) {
      if (!isIntersecting) continue;
      watcher.unobserve(target);
      seen.get(target)?.();
      seen.delete(target);
    }
  }, { rootMargin: '0px 0px -18% 0px' });
  const whenSeen = (el, run) => { seen.set(el, run); watcher.observe(el); };

  /* ---------- Scenes ------------------------------------------------
     Each SVG is one loop on one clock. It gets a shadow root of its own (the
     class names repeat between files), starts at the frame the picture shows,
     and stands still while it is off screen or paused by hand. */
  const drawings = new Map();
  const load = (id) => {
    if (!drawings.has(id)) {
      drawings.set(id, fetch(`${ROOT}scenes/${id}.svg`)
        .then((r) => (r.ok ? r.text() : Promise.reject(new Error(r.status))))
        .then((text) => new DOMParser().parseFromString(text, 'image/svg+xml').documentElement));
    }
    return drawings.get(id);
  };
  const near = new IntersectionObserver((list) => {
    for (const { target, isIntersecting } of list) {
      if (!isIntersecting) continue;
      near.unobserve(target);
      mount(target).catch(() => {});
    }
  }, { rootMargin: '300px 0px' });
  const onStage = new IntersectionObserver((list) => {
    for (const { target, intersectionRatio } of list) {
      target.ttVisible = intersectionRatio >= 0.45;
      target.ttRun?.();
    }
  }, { threshold: [0, 0.45, 1] });

  const mount = async (box) => {
    const svg = document.importNode(await load(box.dataset.scene), true);
    if (!box.isConnected || still.matches || $('.tt-live', box)) return;
    const host = make('div', { class: 'tt-live', 'aria-hidden': 'true' });
    const root = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = 'svg{display:block;width:100%;height:100%}';
    root.append(style, svg);
    box.append(host);
    const hold = make('button', { type: 'button', class: 'tt-hold', 'aria-label': '장면 멈추기', 'aria-pressed': 'false' }, icon('pause'));
    box.append(hold);
    const clocks = svg.getAnimations({ subtree: true });
    const from = Number(svg.dataset.poster || 0) * 1000;
    for (const a of clocks) { a.pause(); a.currentTime = from; }
    let held = false;
    box.ttRun = () => {
      const go = box.ttVisible && !held && !still.matches;
      for (const a of clocks) go ? a.play() : a.pause();
    };
    hold.addEventListener('click', () => {
      held = !held;
      hold.setAttribute('aria-pressed', String(held));
      hold.replaceChildren(icon(held ? 'play' : 'pause'));
      box.ttRun();
    });
    onStage.observe(box);
  };
  const scenes = (el = document) => { if (!still.matches) $$('[data-scene]', el).forEach((s) => near.observe(s)); };
  still.addEventListener('change', () => {
    if (!still.matches) { scenes(); return; }
    $$('.tt-live, .tt-hold').forEach((el) => el.remove());
  });
  scenes();

  /* ---------- The lesson --------------------------------------------
     Real questions of the app, one for each age. The words, the meanings and
     the wrong options are the app's own content. */
  const WORDS = {
    'read-the-room': ['everyday', 'read the room', '분위기를 파악하다, 눈치를 보다'],
    'break-the-ice': ['classic', 'break the ice', '(처음 만나) 어색한 분위기를 깨다'],
    'low-key': ['online', 'low-key', '은근히, 살짝 (조용히 속마음을 인정할 때)'],
    'let-him-cook': ['fresh', 'let him cook', '하게 놔둬, 뭔가 보여줄 거야 (방해하지 말고 지켜봐)'],
    'spill-the-tea': ['online', 'spill the tea', '(남 얘기, 가십을) 털어놓다, 썰 풀다'],
    'drop-the-ball': ['classic', 'drop the ball', '(맡은 일을) 놓치다, 실수로 일을 망치다'],
    hangry: ['online', 'hangry', '배고파서 짜증 난'],
    ghost: ['online', 'ghost', '(설명 없이) 갑자기 연락을 끊다, 잠수 타다'],
    delulu: ['fresh', 'delulu', '망상에 빠진, 김칫국 마시는 (delusional을 귀엽게 줄인 말)'],
    salty: ['online', 'salty', '삐친, 뒤끝 있는, (작은 일로) 짜증 난'],
    'speak-of-the-devil': ['classic', 'speak of the devil', '호랑이도 제 말 하면 온다더니 (말하던 사람이 마침 나타났을 때)'],
    'break-a-leg': ['classic', 'break a leg', '행운을 빌어! (공연·발표 직전에 하는 응원)'],
    'when-pigs-fly': ['classic', 'when pigs fly', '그런 일은 절대 없을걸, 해가 서쪽에서 뜨겠다'],
    'piece-of-cake': ['classic', 'piece of cake', '식은 죽 먹기, 아주 쉬운 일'],
  };
  const LESSON = [
    { kind: 'scene', ask: '이럴 때 뭐라고 할까요?', id: 'read-the-room', options: ['break-the-ice', 'read-the-room', 'low-key', 'let-him-cook'],
      alt: '회의실에 먹구름이 낀 두 사람. 파티 모자를 쓴 동료가 폭죽을 터뜨리며 들어왔다가 분위기를 보고 얼어붙어요.' },
    { kind: 'meaning', ask: '무슨 뜻일까요?', id: 'spill-the-tea', options: ['drop-the-ball', 'hangry', 'spill-the-tea', 'ghost'] },
    { kind: 'ox', ask: '이 뜻이 맞을까요?', id: 'delulu', about: 'salty' },
    { kind: 'dialog', ask: '대화에 들어갈 말은?', id: 'speak-of-the-devil', options: ['speak-of-the-devil', 'break-a-leg', 'when-pigs-fly', 'piece-of-cake'],
      lines: [['Has anyone seen Jake today?', '오늘 제이크 본 사람?'], ['Oh, ___! Here he comes.', '어, 호랑이도 제 말 하면 온다더니! 저기 오네.']] },
  ];
  const RIGHT = ['그거예요.', '감이 좋은데요.', '깔끔하게 맞혔어요.', '정확해요.'];
  const WRONG = ['아깝네요.', '헷갈릴 만해요.', '좀 까다로웠죠.', '이번엔 아니에요.'];

  const box = $('[data-lesson]');
  const live = $('[data-lesson-live]');
  const word = (id, extra = '') => make('span', { class: `tt-era is-${WORDS[id][0]} ${extra}`, lang: 'en' }, WORDS[id][1]);
  let at = 0;
  let missed = new Set();

  const show = (focus) => {
    const q = LESSON[at];
    const head = make('div', { class: 'tt-q-head', tabindex: '-1', role: 'group', 'aria-label': `문제 ${at + 1}. ${q.ask}` }, make('p', { class: 'tt-ask' }, q.ask));
    if (q.kind === 'scene') {
      const picture = make('img', { src: `${ROOT}img/scenes/${q.id}.webp`, width: 960, height: 600, alt: q.alt, loading: 'lazy' });
      head.append(make('div', { class: 'tt-scene', 'data-scene': q.id }, picture));
    } else if (q.kind === 'dialog') {
      const chat = make('div', { class: 'tt-chat' });
      q.lines.forEach(([en, ko], i) => {
        const [before, after] = en.split('___');
        const said = make('span', { lang: 'en' }, before);
        if (after != null) said.append(make('span', { class: 'tt-blank', role: 'img', 'aria-label': '빈칸' }), after);
        const bubble = make('p', { class: `tt-bubble is-${i % 2 ? 'right' : 'left'}` }, said);
        // The translation of the line with the blank would give it away.
        bubble.append(make('small', after != null ? { hidden: true, 'data-later': true } : {}, ko));
        chat.append(bubble);
      });
      head.append(chat);
    } else {
      head.classList.add('is-poster', `is-${WORDS[q.id][0]}`);
      head.append(make('p', { class: `tt-q-word tt-era is-${WORDS[q.id][0]}`, lang: 'en' }, WORDS[q.id][1]));
      if (q.kind === 'ox') head.append(make('p', { class: 'tt-q-state' }, WORDS[q.about][2]));
    }

    const list = make('ul', { class: `tt-options${q.kind === 'ox' ? ' tt-ox' : ''}` });
    const picks = q.kind === 'ox' ? [true, false] : q.options;
    const right = q.kind === 'ox' ? false : q.id;
    for (const pick of picks) {
      const b = make('button', { type: 'button', class: 'tt-option' });
      if (q.kind === 'ox') {
        const shape = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        shape.setAttribute('viewBox', '0 0 64 64');
        shape.setAttribute('class', 'tt-shape');
        shape.setAttribute('aria-hidden', 'true');
        shape.innerHTML = pick
          ? '<circle cx="32" cy="32" r="26" fill="none" stroke="currentColor" stroke-width="9"/>'
          : '<path d="M10 10l44 44M54 10L10 54" stroke="currentColor" stroke-width="9" stroke-linecap="round"/>';
        b.append(shape, make('span', { class: 'tt-foot' }, pick ? '맞아요' : '아니에요'));
      } else {
        b.append(q.kind === 'meaning' ? make('span', {}, WORDS[pick][2]) : word(pick));
      }
      b.addEventListener('click', () => answer(q, pick, right, list, picks));
      list.append(make('li', {}, b));
    }

    const bar = make('div', { class: 'tt-bar', 'aria-hidden': 'true' }, make('i', { style: `width:${Math.max(3, (at / LESSON.length) * 100)}%` }));
    box.replaceChildren(bar, make('div', { class: 'tt-q' }, head, list));
    scenes(box);
    live.textContent = '';
    if (focus) {
      head.focus({ preventScroll: true });
      const top = box.getBoundingClientRect().top;
      if (top < 70) window.scrollBy({ top: top - 76, behavior: still.matches ? 'auto' : 'smooth' });
    }
  };

  const answer = (q, pick, right, list, picks) => {
    if (list.dataset.done) return;
    list.dataset.done = '1';
    const ok = pick === right;
    if (!ok) missed.add(q.id);
    $$('.tt-option', list).forEach((b, i) => {
      b.setAttribute('aria-disabled', 'true');
      const mark = picks[i] === right ? 'circle' : picks[i] === pick ? 'strike' : null;
      if (!mark) return;
      const sign = icon(mark === 'circle' ? 'check' : 'cross', { class: 'tt-mark', role: 'img', 'aria-label': mark === 'circle' ? '정답' : '내가 고른 답, 틀림' });
      ($('.tt-foot', b) || b).append(sign);
      pen(b, mark, { seed: at * 5 + i + 1, reach: 5, over: q.kind === 'ox' ? null : b.firstElementChild });
    });
    const blank = $('.tt-blank', box);
    if (blank) {
      const kept = word(q.id);
      blank.replaceWith(kept);
      $('[data-later]', box).hidden = false;
    }
    $('.tt-bar i', box).style.width = `${((at + 1) / LESSON.length) * 100}%`;

    const verdict = (ok ? RIGHT : WRONG)[at];
    const text = make('div', {}, make('p', { class: 'tt-verdict' }, icon(ok ? 'check' : 'cross'), verdict, sayButton(q.id, WORDS[q.id][1])));
    if (!ok || q.kind === 'ox') {
      text.append(word(q.id, 'tt-answer'), make('p', {}, WORDS[q.id][2]));
    }
    const other = q.kind === 'ox' ? q.about : pick;
    if (!ok || q.kind === 'ox') {
      text.append(q.kind === 'meaning' || q.kind === 'ox'
        ? make('p', { class: 'tt-why' }, `${q.kind === 'ox' ? '위에 적힌 건' : '고른 건'} ‘`, make('b', { lang: 'en' }, WORDS[other][1]), '’의 뜻이에요.')
        : make('p', { class: 'tt-why' }, '고른 답 ', make('b', { lang: 'en' }, WORDS[other][1]), ` ${WORDS[other][2]}`));
    }
    const go = make('button', { type: 'button', class: 'tt-go' }, at + 1 < LESSON.length ? '계속' : '결과 보기');
    go.addEventListener('click', () => { at += 1; at < LESSON.length ? show(true) : finish(); });
    const panel = make('div', { class: 'tt-panel', 'data-row': true }, text, go);
    box.append(panel);
    live.textContent = `${ok ? '맞았어요' : '틀렸어요'}. 정답은 ${q.kind === 'ox' ? '아니에요' : WORDS[q.id][1]}. ${WORDS[q.id][2]}`;
    go.focus({ preventScroll: true });
    // The site's own bar covers the bottom of the window.
    const over = panel.getBoundingClientRect().bottom - (innerHeight - 42);
    if (over > 0) window.scrollBy({ top: over, behavior: still.matches ? 'auto' : 'smooth' });
  };

  const COUNT = ['하나도 못', '한 개', '두 개', '세 개', '네 개'];
  const finish = () => {
    const right = LESSON.length - missed.size;
    const title = right === LESSON.length ? '한 번에 다 맞혔어요.' : right === 0 ? '이제 네 개를 알았으니 됐어요.' : `네 문제 중 ${COUNT[right]} 맞혔어요.`;
    const head = make('h3', { tabindex: '-1' }, title);
    const rows = make('ul');
    for (const { id } of LESSON) {
      const spot = make('span', { class: 'tt-pen' });
      rows.append(make('li', {}, word(id), make('span', {}, WORDS[id][2]), spot));
      if (missed.has(id)) spot.append(make('span', { class: 'app-visually-hidden' }, '틀렸어요'));
    }
    const again = make('button', { type: 'button', class: 'tt-go' }, '다시 풀어 보기');
    again.addEventListener('click', () => { at = 0; missed = new Set(); show(true); });
    const foot = make('div', { class: 'tt-done-foot' }, make('p', {}, missed.size
      ? '앱에서는 틀린 표현이 레슨 끝에 한 번 더 나오고, 며칠에 걸쳐 다시 찾아와요.'
      : '앱에서는 맞힌 표현도 잊을 때쯤 다시 찾아와요.'), again);
    box.replaceChildren(make('div', { class: 'tt-done' }, head, rows, foot));
    $$('.tt-pen', rows).forEach((spot, i) => { if (missed.has(LESSON[i].id)) pen(spot, 'strike', { seed: i + 3 }); });
    live.textContent = '';
    head.focus({ preventScroll: true });
    const top = box.getBoundingClientRect().top;
    if (top < 70) window.scrollBy({ top: top - 76, behavior: still.matches ? 'auto' : 'smooth' });
  };
  show(false);

  /* ---------- Marks that are part of the page ---------------------- */
  $$('[data-pen]').forEach((el, i) => pen(el, el.dataset.pen, { seed: i + 11, reach: el.dataset.pen === 'circle' ? 7 : 5, wait: true }));

  /* ---------- The chat arrives line by line ------------------------ */
  const chat = $('[data-chat]');
  if (chat && !still.matches) {
    chat.classList.add('is-playing');
    whenSeen(chat, () => $$('.tt-bubble', chat).forEach((line, i) => setTimeout(() => line.classList.add('is-in'), 250 + i * 1050)));
  }

  /* ---------- The next half year ------------------------------------
     Learned today and right every time: Scheduling.intervals, one after the
     other from the day of each review. */
  const months = $('[data-months]');
  if (months) {
    const now = new Date();
    const day = (n) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n);
    const key = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    let sum = 0;
    const due = [1, 3, 7, 16, 35, 90].map((n) => day(sum += n));
    const dueKeys = due.map(key);
    const short = (d) => `${d.getMonth() + 1}월 ${d.getDate()}일`;
    $('[data-dates]').textContent = `오늘 하나 배우면 ${due.map(short).join(', ')}에 다시 만나요.`;
    for (let m = 0; m < 6; m++) {
      const first = new Date(now.getFullYear(), now.getMonth() + m, 1);
      const grid = make('div');
      for (let d = new Date(first); d.getMonth() === first.getMonth(); d.setDate(d.getDate() + 1)) {
        const cell = make('i', {}, String(d.getDate()));
        if (d.getDate() === 1) cell.style.gridColumnStart = d.getDay() + 1;
        if (key(d) === key(now)) cell.className = 'is-start';
        const n = dueKeys.indexOf(key(d));
        if (n >= 0) { cell.className = 'is-due'; cell.dataset.n = n; }
        grid.append(cell);
      }
      months.append(make('div', { class: 'tt-month' }, make('b', {}, `${first.getMonth() + 1}월`), grid));
    }
    $$('.is-due', months).forEach((c) => pen(c, 'circle', { seed: Number(c.dataset.n) + 31, reach: 1, wait: true }));
  }
})();
