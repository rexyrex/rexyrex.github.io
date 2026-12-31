#!/usr/bin/env node
// Captures one common, one rare and one epic upgrade card from the game's own
// draft screen for the trailer.  node stills.mjs <outdir>
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { open, sleep } from './cdp.mjs';

const out = resolve(process.argv[2]);
mkdirSync(out, { recursive: true });
const b = await open({ width: 1920, height: 1080, dpr: 2, profile: 'chrome-stills' });
await b.goto('http://localhost:8123/deadlyBalloons/play/?nopause', '!!(window.db3 && window.db3.world)');
await sleep(1500);
// Deal hands until one of each rarity is on the table, then hold the cards still.
const cards = await b.evaluate(`(async () => {
  const css = document.createElement('style');
  css.textContent = '.upgrade,.upgrade::after{animation:none!important;transition:none!important}.upgrade .num{display:none!important}';
  document.head.append(css);
  const want = ['common', 'rare', 'epic'];
  for (let k = 0; k < 400; k++) {
    // The draft stops the game's clock, so each deal needs a run of its own.
    db3.startRun('campaign', db3.levels[2]);
    db3.world.emit({ type: 'draft' });
    for (let t = 0; t < 40 && db3.state !== 'draft'; t++) await new Promise((r) => setTimeout(r, 8));
    const els = [...document.querySelectorAll('.upgrade')];
    const pick = want.map((w) => els.find((e) => e.classList.contains(w)));
    if (pick.every(Boolean)) {
      document.activeElement.blur();
      await new Promise((r) => setTimeout(r, 200));
      return pick.map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, name: e.querySelector('b').textContent }; });
    }
  }
  return null;
})()`);
if (!cards) throw new Error('no hand with all three rarities');
for (const [i, { name, ...clip }] of cards.entries()) {
  writeFileSync(resolve(out, `card-${i}.png`), await b.shot({ clip: { ...clip, scale: 1 } }));
  console.log(`card-${i}: ${name} ${Math.round(clip.width)}x${Math.round(clip.height)}`);
}
b.close();
