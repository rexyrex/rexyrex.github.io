/* Grabby — the tray demo. "Paste & Grab" lists the sample page's photos;
   tapping one (or "Save all 8") drops it into the tray, as in the icon. */
(() => {
  const demo = document.querySelector('[data-demo]');
  if (!demo) return;
  const PHOTOS = [
    ['sunset', 'Woman in a green dress at sunset'],
    ['cafe', 'Woman in a cream sweater at a café'],
    ['city', 'Woman in a camel coat in the city'],
    ['studio', 'Woman in a white blazer'],
    ['flowers', 'Woman in a straw hat in a lavender field'],
    ['snow', 'Woman in a red jacket in the mountains'],
    ['evening', 'Woman in a navy dress in the evening'],
    ['street', 'Woman in a yellow shirt with a scooter'],
  ];
  const at = (name) => demo.querySelector(`[data-${name}]`);
  const [grab, found, stack, count, all] = ['grab', 'found', 'stack', 'count', 'all'].map(at);
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const src = (name) => `/apps/grabby/img/s/${name}.webp`;
  let saved = 0;

  const say = () => {
    count.textContent = saved === 0
      ? 'Tap a photo to save it.'
      : saved === PHOTOS.length ? 'All 8 saved.' : `${saved} of 8 saved.`;
    all.hidden = found.hidden || saved === PHOTOS.length;
    all.textContent = saved === 0 ? 'Save all 8' : `Save the other ${PHOTOS.length - saved}`;
  };

  const save = async (button, delay = 0) => {
    if (button.getAttribute('aria-pressed') === 'true') return;
    button.setAttribute('aria-pressed', 'true');
    saved += 1;
    say();
    const card = new Image(58, 87);
    card.src = src(button.dataset.photo);
    card.alt = '';
    card.style.setProperty('--r', `${((saved * 5) % 13) - 6}deg`);
    stack.append(card);
    if (still.matches) return;
    const from = button.getBoundingClientRect();
    const to = card.getBoundingClientRect();
    const fly = card.cloneNode();
    fly.className = 'gb-fly';
    Object.assign(fly.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });
    card.style.opacity = '0';
    document.body.append(fly);
    try {
      await fly.animate([
        { transform: 'none' },
        { transform: `translate(${to.left + to.width / 2 - from.left - from.width / 2}px, ${to.top + to.height / 2 - from.top - from.height / 2}px) scale(${to.width / from.width})` },
      ], { duration: 460, delay, easing: 'cubic-bezier(.5, 0, .75, .4)', fill: 'both' }).finished;
      card.animate([{ translate: '0 0' }, { translate: '0 -9px' }, { translate: '0 0' }], { duration: 220, easing: 'ease-out' });
    } finally {
      card.style.opacity = '';
      fly.remove();
    }
  };

  grab.addEventListener('click', () => {
    saved = 0;
    stack.replaceChildren();
    found.replaceChildren(...PHOTOS.map(([name, label], i) => {
      const li = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.photo = name;
      button.setAttribute('aria-pressed', 'false');
      button.setAttribute('aria-label', `Save photo: ${label}`);
      const img = new Image(264, 396);
      img.src = src(name);
      img.alt = '';
      button.append(img);
      button.addEventListener('click', () => save(button));
      li.append(button);
      if (!still.matches) li.animate([{ opacity: 0, translate: '0 14px' }, { opacity: 1, translate: '0 0' }], { duration: 260, delay: i * 45, fill: 'backwards', easing: 'ease-out' });
      return li;
    }));
    found.hidden = false;
    grab.textContent = 'Start again';
    say();
  });

  all.addEventListener('click', () => {
    [...found.querySelectorAll('[aria-pressed="false"]')].forEach((button, i) => save(button, i * 90));
    grab.focus({ preventScroll: true });
  });
})();
