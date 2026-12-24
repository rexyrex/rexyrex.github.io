/* Recoil Range — /apps/recoil_range/
   The range at the top fires the app's own recordings: a close shot plus the echo of the chosen place, or the
   recording from 100 / 500 m, which arrives as late as sound does (343 m/s). Nothing plays until the trigger is
   pulled. The echo drawn under the gun is the loudness of the very file that plays, in 40 ms steps. */
(() => {
  'use strict';

  const BASE = '/apps/recoil_range';
  const GUNS = {
    m1911: {"name": "M1911A1", "cls": "pistol", "rpm": 0, "cap": 7, "kick": 0.98, "w": 846, "h": 534, "mx": 0.9863, "my": 0.1482, "open": true, "pump": false},
    r500: {"name": "Big .500", "cls": "heavy", "rpm": 0, "cap": 5, "kick": 2.13, "w": 1149, "h": 530, "mx": 0.9915, "my": 0.1881, "open": false, "pump": false},
    mp5: {"name": "MP5", "cls": "pistol", "rpm": 800, "cap": 30, "kick": 0.78, "w": 1229, "h": 533, "mx": 0.9928, "my": 0.247, "open": true, "pump": false},
    ak47: {"name": "AK-47", "cls": "rifle", "rpm": 600, "cap": 30, "kick": 1.29, "w": 1208, "h": 395, "mx": 0.993, "my": 0.275, "open": true, "pump": false},
    m870: {"name": "Pump-Action 12", "cls": "shotgun", "rpm": 0, "cap": 6, "kick": 1.72, "w": 1230, "h": 232, "mx": 0.9929, "my": 0.1479, "open": true, "pump": true},
    mg42: {"name": "MG 42", "cls": "rifle", "rpm": 1200, "cap": 50, "kick": 1.18, "w": 1166, "h": 400, "mx": 0.9919, "my": 0.1986, "open": true, "pump": false},
    m82: {"name": "M107 .50", "cls": "heavy", "rpm": 0, "cap": 10, "kick": 2.46, "w": 1174, "h": 377, "mx": 0.9918, "my": 0.2877, "open": true, "pump": false}
  };
  // loudness, one character per 40 ms
  const ECHO = {
    'range-pistol': 'urpnkljffhfdbYYWSPJKFA3',
    'range-rifle': 'vutrqnnlkihhgfeadbVURPMMIC742',
    'range-shotgun': 'vtvsqrolojjfeeacZbVSTOKJFBA3',
    'range-heavy': 'vvwvvuoopolkklhegbebZVURPIGC72',
    'warehouse-pistol': 'pppooonopojiklkjlhjihgjfeieefeedccaaaZaXXXUTRRSPNLNLHEEECBB671',
    'warehouse-rifle': 'qqqqrqrqrrnnononjlmkkjmiiigjgjhggghegddcddZcaXaYWXUUUWTSQNQLNKKJHGGDABA7412',
    'warehouse-shotgun': 'oqprqprrqqnmnomnnllklkjklijkiigfeghgfcgedbaaZXXUSUVSQOPPNNNLJJIHDEDA87733',
    'warehouse-heavy': 'qututvurvurtturrotrpsrnppnpoommllljlkkkmjihggfdadceZVbYYUUQVQTQRRPOMMJKJJEGABC66543',
    'hangar-pistol': 'ogoqrroppnoopullmkllmmllkknpjfhfhgihijgggifhhehdffeecededdbaZaaYZWWXWVTRSPONKJHHGEDA876',
    'hangar-rifle': 'okssuttsstssqyqopoppqrpnportplmmmlmnmmmllljkjkmikkiijijhfggdeccdcZaZZZaYYZWYWVSWTQSSTQRNJMLLFGFDDDBA53',
    'hangar-shotgun': 'onstssssusssswroopqqnpppooprmmlknmmkkmmkllilkjgjhjkhiihgifgfgefbdeedcbYYZYaZWVWUTUTRSMPOQOLJIIHDDCAA846',
    'hangar-heavy': 'pnuwwwuxuwwvxyuustuuuqrtttstrqrrsrspsqpoppqklppomlnnjkknlnnjpmljlhfijjgieeggdcfdddddccZVWWYXXTVSUQPQSPNKHGKGBEABC302',
    'tunnel-pistol': 'srrssqrprrppoonnmnnnnmkmklklkiiiehjigjiiggefffeeffeZbdYZcbXVWRUTRQPLMJIGFBB774',
    'tunnel-rifle': 'tuuuuwvsutssssrrqqpqpoppomonmknnlllllkkkjlhiikiighiifhcddeaeZYYYXVVVUTTRQPPMMKLJJIFEGC98842',
    'tunnel-shotgun': 'tutuuuuusssuspsqqsoqnpopponnoonnmlilollilhjliikgeijhhdgefecebcaabWUWVUVVTQPQMNONKJKJFCF86754',
    'tunnel-heavy': 'twxwyyyxxxyyxvyyvxxststvttstsproqrqtqorplnnloknqllmlollnkgjhhhhhddebcaaZYYVUYXUTSRQSQRPLMMOLJIFDC98833',
    'garage-pistol': 'rqrppponmolmkjjjihhifgfdefdcaYYWUSPPOLKIFDA842',
    'garage-rifle': 'rsrqrqpqrnnmmnljlkjhkhhggfgffddcaXWVUVTROMLJIGEBB885',
    'garage-shotgun': 'rstuustsrpnnpqommmmhhkkgijhehdebcZZYVXQPROLNKJHGE8A632',
    'garage-heavy': 'rvwvvuvvssstsrrnnopqmlohijihikifdecYWWVURSQPNMHKHHGDBB8673',
    'cellar-pistol': 'sqrpnnolljjhhgedcdcaabYWSROOJHC871',
    'cellar-rifle': 'tsrsqppoonklmkjijgggedaZWVVTSMMKIFD87',
    'cellar-shotgun': 'uttrtsromnmnjjjkggffedcZYZXSTQOLJHCA754',
    'cellar-heavy': 'suwwwwvqqstsronnonkihkjkfjfdZZYTRPRNHJDD872',
    'rooftop-pistol': 'jmpgnljnmiilnbcbdnfZXaXYbnbTRTSRSPOLegXQJFD8653',
    'rooftop-rifle': 'osqkqporrpppqijgkpkdhgffgphZWYYXWXWVgleUPOMKJHHFFDA88665',
    'rooftop-shotgun': 'krqlrqnsrporqklkjrjceeecfpfZYYYZZXVVhlcUNMLKIJIEFECB8752',
    'rooftop-heavy': 'TqworsswutsstnqlpsphijnjirjadebfccaZkniXSSPPOOROKKLKGFDCBC7776321',
    'forest-pistol': 'orkonmkiihgddbaZmjWPRPPQNNIHHEFEBC6572',
    'forest-rifle': 'ptponnklkihefebbmiXTRUSTRTOPOMOPLLLHJJHEDDC852',
    'forest-shotgun': 'ntpsssllkhhgfkhcmkdXTaYYZYbUURPRSRNQMMNJKHEDB97622',
    'forest-heavy': 'XtwrsspqmokkjhgiqocaXYYXVTSQQQPPPJIHIGJHIFHDDCCBB9941',
    'pines-pistol': 'orjoopmllnohfebeddaabaZklhbVSNLKGGCBC8661',
    'pines-rifle': 'psompommkopggfddddccYbajlgbWRPPRONOLLKIGFFFB96442',
    'pines-shotgun': 'mtprrtnpmpqlikigegeebdclmjcXVSRSUTPQOOOLLJGGFCBA774',
    'pines-heavy': 'WswqstsrpqumnnjkkikifggnolfZYUUUSNPNMKKKKIIFFEEDDCC75211',
    'snow-pistol': 'hqnkgddcXTUSNNJHFA9imjcVNGB1',
    'snow-rifle': 'kssomkfhdbaYXWUSQQJkoldZTMGB2',
    'snow-shotgun': 'krrmkjfcdaYUSTNQMHIjnmeZRMGA3',
    'snow-heavy': 'ltssolkijdaZaWWWUUOlpofbROJE7',
    'desert-pistol': 'pldhfhgikkllllkjiggfdffeadcaaZcYikkifdZXSQMLKLHE9AA9QXaZZYYTQPLED6',
    'desert-rifle': 'ookhfhijkmmllmjkhhiihfeeedebbbdbfjkjidXWSQOPQPMOJMKKPZeegedbaVVQOJIE952',
    'desert-shotgun': 'pnjklnijlmlmnmlkjjihihifffeccccchkmkecZUURQOOOOMMJJHUcfggdgcaZVTRMLIE853',
    'desert-heavy': 'mmtllnppqqsqstssponlonmlknjmkikilnpnlhccaZZZXVUSTRQOPdgkjlhgidaXXPNLEFCC2',
    'savanna-pistol': 'omeifgggiijkkkljiighgddddeecdcaZbbbYaYUTTRPQXefgffgccVVSQNLIA863',
    'savanna-rifle': 'ppkhffhkkjjlklllhihhhghgfegaececcbaccZaWXUWUYdfeifgcZZVWRRNMIJEC988A8',
    'savanna-shotgun': 'qplmnphllnmopmpplklnkihigghffffgfdeddcbbaaVWbhiijjihcabZWXSRNNHE9CB563',
    'savanna-heavy': 'pmumlmlpsqprqprrsqpqnnmmnnmmilkkkjjkjfcdcfcabhkmjjjhigfbWUTROLIHIGED99886963',
    'canyon-pistol': 'oZoV9IWafktZceikmlltcccdedegfgseWaZXZaZabZZZYpjYORQPPONPNNMJLKIIHVkjeUOIEB9A65464010000000BRZWRJC4',
    'canyon-rifle': 'ndpVIOXejluhhkmooontjgkjjjikklthecdedffggfgffrnZSTVXYXVYXWUURORNNbnnhaTOIIGFGEE9BDCB776886LbjlfYQLG94',
    'canyon-shotgun': 'neqXCRbjmpuhkmoosqrwmljklmnjlmvjfhhfiiggihhjhsoaTZYZaZWXYXWWUVSSSbpofYQNNLKJGGGFFECCD7BA79MelmhbWNJB83',
    'canyon-heavy': 'mfucGUfprtxmoqsvwtvwrrqrptsospxrklmomoppmljnowrhcefgggeedgeYbbdZXgrsmfYTQPSKOOLPLMNIJHEEGFPgrmmhaRNHAB7733104',
    'quarry-pistol': 'orjntmosklmmmshhghghhgpkYZabbdZaYWVVWVSPQOMNMKIGECBB9A832',
    'quarry-rifle': 'rupmunrtooonnuliljkljjpmefeeeeegdcccaZYYVXVQRPOPMLMKKIGHFDBC8855142',
    'quarry-shotgun': 'ntoqutquqrrpptlmlmlllkqkddeefffggffgegZaaaYXWTUURRPMOMLLHHDFDC8A7541',
    'quarry-heavy': 'XrwpxsvxstuvtwroonqtqnrpnkmlnkjkiiihhfebdbYZXWWWTUQPSQNMLKIIIEDGCDD9BA562'
  };
  const FAR = {
    'm1911-100': '0sebbYUPKKHFDABB998',
    'm1911-500': '0000000000neWZcZWVVVTTPONHGDBCFGGGBBCA8844432',
    'r500-100': 'XsieaZbWSPNNKIIHDCB6553',
    'r500-500': 'J100000000mgUXcfbbVPVXVPPQSSSQOMJKJF38CD70036762',
    'mp5-100': 'breeWYcbZaYSQMHEHD6354',
    'mp5-500': 'O600000000lgfeihaYadaVQJNNROPNKMLLHFDDD9C73100222',
    'ak47-100': 'ZrgdecaXVWTPPMJGFGE7785',
    'ak47-500': 'L100000000miVYYabcXSPQUUSOLLLOOJ9DECDC866043',
    'm870-100': '0sjfaaXVUQNJIHDCC963',
    'm870-500': '0000000000mgZZYacZYZZVVTVURSOOJIBHKE836877422',
    'm82-100': 'XshcXWXVTVURNLJHD5265122',
    'm82-500': 'L600000000libcYYUUYWXVRNJKKMOMJDA997935655583',
    'mg42-100': 'crehfdaYTNMPNMKIDB974',
    'mg42-500': 'Q800000000mgZcceffccaabbXWRRPOJKIHGHEHID75CDCAA61'
  };
  const WHERE = { range: 'on the indoor range', warehouse: 'in the warehouse', hangar: 'in the hangar', tunnel: 'in the tunnel', garage: 'in the parking garage', cellar: 'in the castle cellar', rooftop: 'on the rooftop', forest: 'in the forest', pines: 'in the pine wood', snow: 'in the snowfield', desert: 'in the desert', savanna: 'at the night camp', canyon: 'in the canyon', quarry: 'in the quarry' };
  const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_';
  const LEAD = 0.055;           // every shot and echo file starts with 60 ms of silence
  const SPAN = 6;               // seconds across the drawing
  const SPEED = 343;

  const $ = (s, r = document) => r.querySelector(s);
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  /* ---------- the range ---------------------------------------- */

  const range = $('[data-range]');
  const fire = $('[data-fire]');
  const hint = $('[data-hint]');
  const gunEl = $('[data-gun]');
  const rest = $('[data-rest]');
  const open = $('[data-open]');
  const flash = $('[data-flash]');
  const back = $('[data-back]');
  const label = $('[data-echo-label]');
  const trace = $('[data-trace]');
  range.addEventListener('submit', (e) => e.preventDefault());

  const pick = (name) => range.elements[name].value;
  const gun = () => GUNS[pick('gun')];

  /* sound */
  let ctx = null, out = null, noise = 0;
  const buffers = new Map();
  // decoding needs no permission to play, so the first shot is not late
  const decoder = window.OfflineAudioContext ? new OfflineAudioContext(2, 1, 48000) : null;

  function load(name) {
    if (!buffers.has(name)) {
      const entry = { data: null };
      entry.ready = fetch(`${BASE}/snd/${name}.m4a`)
        .then((r) => { if (!r.ok) throw new Error(`${name}: ${r.status}`); return r.arrayBuffer(); })
        .then((b) => decoder.decodeAudioData(b))
        .then((d) => { entry.data = d; })
        .catch(() => { buffers.delete(name); });
      buffers.set(name, entry);
    }
    return buffers.get(name);
  }

  function needed() {
    const id = pick('gun'), from = +pick('from');
    if (from) return [`${id}-far${from}`];
    const list = [0, 1, 2].map((i) => `${id}-${i}`).concat(`tail-${pick('place')}-${gun().cls}`);
    return gun().pump ? list.concat('f-pump_back', 'f-pump_fwd') : list;
  }

  function wake() {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      out = ctx.createGain();
      const limit = ctx.createDynamicsCompressor();
      limit.threshold.value = -8; limit.ratio.value = 12; limit.attack.value = 0.002; limit.release.value = 0.16;
      out.connect(limit).connect(ctx.destination);
      volume();
    }
    if (ctx.state !== 'running') ctx.resume();
  }

  function volume() {
    if (out) out.gain.value = Math.pow(+pick('vol') / 100, 1.6);
  }

  function play(name, at, gain = 1, from = LEAD) {
    const b = buffers.get(name);
    if (!b || !b.data) return null;
    const s = ctx.createBufferSource(), g = ctx.createGain();
    s.buffer = b.data;
    s.playbackRate.value = 0.985 + Math.random() * 0.03;
    g.gain.value = gain;
    s.connect(g).connect(out);
    s.start(at, from);
    return s;
  }

  /* one shot, `at` on the audio clock */
  let take = 0, lastEcho = -1, coming = [];
  function shot(at) {
    const id = pick('gun'), g = GUNS[id], from = +pick('from'), sounds = [];
    if (from) {
      sounds.push(play(`${id}-far${from}`, at + from / SPEED));
    } else {
      take = (take + 1 + (Math.random() * 2 | 0)) % 3;
      sounds.push(play(`${id}-${take}`, at));
      if (at - lastEcho > 0.055) {                       // in fast bursts the room is one roar
        lastEcho = at;
        sounds.push(play(`tail-${pick('place')}-${g.cls}`, at, 0.8));
      }
      if (g.pump) { play('f-pump_back', at + 0.42, 0.5, 0); play('f-pump_fwd', at + 0.62, 0.5, 0); }
    }
    const seen_ = setTimeout(() => show(g), Math.max(0, (at - ctx.currentTime) * 1000));
    coming = coming.filter((c) => c.at > ctx.currentTime);
    coming.push({ at, sounds, seen_ });
  }

  /* rounds already on the clock when the trigger is let go never leave the gun */
  function hold() {
    if (!ctx) return;
    for (const c of coming) {
      if (c.at <= ctx.currentTime + 0.015) continue;
      c.sounds.forEach((s) => { if (s) s.stop(); });
      clearTimeout(c.seen_);
    }
    coming = [];
    lastEcho = -1;
  }

  /* what you see */
  let kick = 0, speed = 0, frame = 0, lastFlash = 0, fired = -1e9, moving = false;

  function show(g) {
    fired = performance.now();
    rounds = Math.max(0, rounds - 1);
    count();
    if (!calm.matches) {
      speed += 9 * g.kick;
      // never more than three flashes a second, whatever the gun does
      if (fired - lastFlash > 350) {
        lastFlash = fired;
        flash.style.backgroundPositionY = `${(Math.random() * 4 | 0) * 33.333}%`;
        flash.classList.remove('is-on');
        void flash.offsetWidth;
        flash.classList.add('is-on');
      }
      if (g.open) {
        clearTimeout(frame);
        if (g.pump) frame = setTimeout(() => { bolt(true); frame = setTimeout(() => bolt(false), 210); }, 430);
        else { bolt(true); frame = setTimeout(() => bolt(false), g.rpm ? Math.min(45, 26000 / g.rpm) : 60); }
      }
    }
    if (!moving) { moving = true; then = performance.now(); requestAnimationFrame(step); }
  }

  function bolt(back_) { gunEl.classList.toggle('is-open', back_); }

  let then = 0;
  function step(now) {
    const dt = Math.min(0.033, (now - then) / 1000); then = now;
    for (let i = 0; i < 2; i++) {                        // a stiff spring, in two halves
      speed += (-190 * kick - 17 * speed) * dt / 2;
      kick += speed * dt / 2;
    }
    gunEl.style.transform = `translate3d(${(-26 * kick).toFixed(2)}px, ${(-5 * kick).toFixed(2)}px, 0) rotate(${(-4.2 * kick).toFixed(3)}deg)`;
    draw();
    const busy = Math.abs(kick) + Math.abs(speed) > 0.01 || now - fired < SPAN * 1000;
    if (busy) requestAnimationFrame(step);
    else { moving = false; gunEl.style.transform = ''; draw(); }
  }

  /* the trigger */
  let held = false, next = 0, timer = 0, rounds = 0, left = 0;

  async function press(once) {
    if (held) return;
    wake();
    held = true;
    fire.classList.add('is-down');
    const g = gun(), mine = ++noise;
    const waiting = needed().map(load);
    if (waiting.some((b) => !b.data)) {
      await Promise.race([Promise.all(waiting.map((b) => b.ready)), new Promise((r) => setTimeout(r, 2500))]);
      if (mine !== noise) return;
    }
    next = ctx.currentTime + 0.012;
    if (rounds <= 0) { rounds = g.cap; }
    left = rounds;
    if (g.rpm && !once && held) {
      const feed = () => {
        while (held && left > 0 && next < ctx.currentTime + 0.07) { shot(next); left--; next += 60 / g.rpm; }
        if (!held || left <= 0) stopFeed();
      };
      stopFeed();
      timer = setInterval(feed, 20);
      feed();
    } else if (ctx.currentTime - lastSingle > (g.pump ? 0.75 : 0.09)) {
      lastSingle = ctx.currentTime;
      shot(next);
    }
  }
  let lastSingle = -9;

  function stopFeed() { clearInterval(timer); timer = 0; }

  function release() {
    if (!held) return;
    held = false;
    fire.classList.remove('is-down');
    if (timer) hold();
    stopFeed();
  }

  function count() {
    const g = gun();
    const how = g.pump ? 'It pumps itself' : g.rpm ? 'Hold for full auto' : 'One shot per tap';
    hint.innerHTML = `<span>${how}</span> <b>${rounds}/${g.cap}</b>`;
  }

  fire.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    fire.setPointerCapture(e.pointerId);
    press(false);
  });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) fire.addEventListener(t, release);
  fire.addEventListener('contextmenu', (e) => e.preventDefault());
  fire.addEventListener('keydown', (e) => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    if (!e.repeat) press(false);
  });
  fire.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); release(); } });
  fire.addEventListener('blur', release);
  // a click that came from neither a pointer nor a key: a screen reader or voice control
  fire.addEventListener('click', (e) => { if (e.detail === 0) { press(true); setTimeout(release, 60); } });
  document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });

  /* choosing */
  const seen = new Set();
  function preload(src) { if (!seen.has(src)) { seen.add(src); new Image().src = src; } }

  function setGun() {
    release();
    noise++;
    const id = pick('gun'), g = gun();
    rounds = g.cap;
    for (const [img, n] of [[rest, 0], [open, g.open ? 1 : 0]]) {
      img.src = `${BASE}/img/gun/${id}-${n}.webp`;
      img.width = g.w; img.height = g.h;
    }
    rest.alt = g.name;
    gunEl.classList.remove('is-open');
    gunEl.style.setProperty('--ratio', g.w / g.h);
    gunEl.style.setProperty('--mx', `${g.mx * 100}%`);
    gunEl.style.setProperty('--my', `${g.my * 100}%`);
    gunEl.style.setProperty('--blast', (0.2 + 0.09 * g.kick).toFixed(3));
    gunEl.dataset.size = g.w / g.h < 2 ? 'short' : g.w / g.h < 2.6 ? 'mid' : 'long';
    count();
    change();
  }

  function setPlace() {
    const src = `${BASE}/img/place/${pick('place')}.webp`;
    const img = new Image();
    img.src = src;
    const swap = () => {
      if (src !== `${BASE}/img/place/${pick('place')}.webp`) return;
      if (back.getAttribute('src') === src) return;
      const old = back.cloneNode();
      old.removeAttribute('data-back');
      back.after(old);
      back.src = src;
      if (calm.matches) old.remove();
      else old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 420, easing: 'ease' }).finished.finally(() => old.remove());
    };
    (img.decode ? img.decode() : Promise.resolve()).then(swap, swap);
    change();
  }

  /* the drawing */
  const levels = (code) => Array.from(code, (c) => DIGITS.indexOf(c) / 63);
  let now_ = [], was = [], offset = 0, wasOffset = 0, key = '';

  function change() {
    const from = +pick('from'), id = pick('gun');
    const k = from ? `${id}-${from}` : `${pick('place')}-${gun().cls}`;
    if (k !== key) {
      was = now_; wasOffset = offset;
      now_ = levels(from ? FAR[k] : ECHO[k]);
      offset = from / SPEED;
      key = k;
    }
    label.textContent = from
      ? `Heard from ${from} m away, ${offset.toFixed(1)} s after the flash`
      : `Echo ${WHERE[pick('place')]}`;
    fired = -1e9;
    draw();
    if (warm) needed().forEach(load);
  }

  let warm = false;
  const g2 = trace.getContext('2d');
  let W = 0, H = 0;
  function size() {
    const d = Math.min(2, devicePixelRatio || 1);
    W = trace.clientWidth; H = trace.clientHeight;
    trace.width = Math.round(W * d); trace.height = Math.round(H * d);
    g2.setTransform(d, 0, 0, d, 0, 0);
    draw();
  }

  function draw() {
    if (!W) return;
    const t = (performance.now() - fired) / 1000, step_ = 0.04 / SPAN * W, bar = Math.max(1, step_ * 0.62);
    g2.clearRect(0, 0, W, H);
    g2.fillStyle = 'rgba(241, 236, 225, 0.10)';
    for (let s = 0; s <= SPAN; s++) g2.fillRect(Math.min(W - 1, s / SPAN * W), 0, 1, H);
    // where the last choice would have ended, for comparison
    g2.fillStyle = 'rgba(158, 163, 171, 0.34)';
    was.forEach((v, i) => { const h = Math.max(1, v * H); g2.fillRect((wasOffset / SPAN) * W + i * step_, (H - h) / 2, 1, h); });
    now_.forEach((v, i) => {
      const at = offset + i * 0.04, h = Math.max(1.5, v * H), on = t < SPAN && at <= t;
      g2.fillStyle = on ? '#ffcf6b' : 'rgba(233, 178, 76, 0.52)';
      g2.fillRect(at / SPAN * W, (H - h) / 2, bar, h);
    });
    if (t < SPAN) { g2.fillStyle = '#ff6a45'; g2.fillRect(t / SPAN * W - 1, 0, 2, H); }
  }

  range.addEventListener('change', (e) => {
    if (e.target.name === 'gun') setGun();
    else if (e.target.name === 'place') setPlace();
    else if (e.target.name === 'from') { release(); change(); }
  });
  range.elements.vol.addEventListener('input', volume);

  if (decoder && (window.AudioContext || window.webkitAudioContext)) {
    fire.disabled = false;
    setGun();
    setPlace();
    const warmUp = () => { if (!warm) { warm = true; needed().forEach(load); preload(open.src); } };
    // the first sounds are about 90 kB: fetch them once the page has settled, or as soon as someone reaches for them
    if (!(navigator.connection && navigator.connection.saveData)) {
      addEventListener('load', () => setTimeout(warmUp, 1200), { once: true });
    }
    for (const t of ['pointerover', 'focusin', 'touchstart']) range.addEventListener(t, warmUp, { once: true, passive: true });
  } else {
    hint.textContent = 'This browser cannot play the sounds';
  }
  new ResizeObserver(size).observe(trace);

  // bring the chosen place into view on a narrow screen, without moving the page
  const strip = $('.rr-places > div'), chosen = $('.rr-place input:checked');
  if (strip && chosen) {
    const c = chosen.closest('label');
    strip.scrollLeft = c.offsetLeft - (strip.clientWidth - c.offsetWidth) / 2;
  }

  /* ---------- clips -------------------------------------------- */

  document.querySelectorAll('[data-clip]').forEach((fig) => {
    const video = $('video', fig), button = $('.rr-shoot', fig);
    const { go, again } = fig.dataset;
    const resets = again === 'Set up again';
    video.controls = false;
    button.hidden = false;
    video.addEventListener('ended', () => { fig.classList.remove('is-playing'); button.textContent = again; });
    video.addEventListener('pause', () => { if (!video.ended) { fig.classList.remove('is-playing'); button.textContent = go; } });
    video.addEventListener('playing', () => { fig.classList.add('is-playing'); button.textContent = 'Pause'; });
    const press_ = () => {
      if (!video.paused && !video.ended) { video.pause(); return; }
      if (video.ended && resets) { video.currentTime = 0; button.textContent = go; return; }
      video.play().catch(() => { video.controls = true; button.hidden = true; });
    };
    button.addEventListener('click', press_);
    video.addEventListener('click', press_);
  });

  /* ---------- armory ------------------------------------------- */

  const tabs = $('[data-tabs]'), items = Array.from(document.querySelectorAll('[data-list] > li'));
  tabs.hidden = false;
  tabs.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    tabs.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    items.forEach((li) => { li.hidden = Boolean(b.dataset.cat) && li.dataset.cat !== b.dataset.cat; });
  });
})();
