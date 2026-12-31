#!/usr/bin/env node
// Exports Deadly Balloons 3's own art (balloons with faces, bosses, power-up
// icons, the ship) from the running game: portraits composed by its renderer,
// the rest straight from its texture atlas.
//   node sprites.mjs <site balloon dir> <trailer asset dir>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { open } from './cdp.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const [siteDir, trailerDir] = process.argv.slice(2).map((p) => resolve(p));
mkdirSync(siteDir, { recursive: true });
mkdirSync(trailerDir, { recursive: true });
// shim.js claims a large screen, so the art is baked at full detail.
const b = await open({ width: 1600, height: 1200, dpr: 2, profile: 'chrome-sprites', init: readFileSync(resolve(HERE, 'shim.js'), 'utf8') });
await b.goto('http://localhost:8123/deadlyBalloons/play/?nopause', '!!(window.db3 && window.db3.renderer && window.db3.renderer.atlas)');
const out = await b.evaluate(`(async () => {
  const R = db3.renderer, a = R.atlas, W = db3.world;
  const load = (url) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = url; });
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h); return c; };
  const crop = (t, scale = 1) => {
    const f = t.frame; const c = canvas(f.width * scale, f.height * scale);
    c.getContext('2d').drawImage(t.source.resource, f.x, f.y, f.width, f.height, 0, 0, c.width, c.height); return c;
  };
  const defs = {};
  const def = (kind) => { if (!defs[kind]) { defs[kind] = W.enemies.spawn(W.rng, kind, 500, 500).def; W.enemies.clear(); } return defs[kind]; };
  // One balloon in one colour, cropped to the game's 200 x 236 sprite frame (its body radius is 92).
  let n = 0;
  const balloon = async (kind, color, w) => {
    const d = def(kind), keep = d.colors;
    d.colors = [color];
    const px = (w * 92) / 200 / 0.4;
    // Portraits are cached by size: a hair's difference keeps two colours of one kind apart.
    const img = await load(R.portrait(kind, px + ++n * 0.01));
    d.colors = keep;
    const r = px * 0.4, c = canvas(w, w * 1.18);
    // A Spinner's saw reaches past the frame: step back a little.
    const k = kind === 'spinner' ? 0.8 : 1;
    const g = c.getContext('2d');
    g.translate(c.width / 2, (104 / 92) * r); g.scale(k, k);
    g.drawImage(img, -px / 2, -px * 0.46);
    return c;
  };
  const res = {};
  const site = [['chaser', 0], ['tank', 4], ['spinner', 3], ['bomber', 0], ['gift', 2], ['splitter', 7], ['chaser', 1], ['shielder', 5], ['mother', 3], ['weaver', 6]];
  for (const [i, [kind, color]] of site.entries()) {
    res['site/b' + i + '.webp'] = (await balloon(kind, color, 320)).toDataURL('image/webp', 0.88);
    res['trailer/balloon-' + i + '.png'] = (await balloon(kind, color, 320)).toDataURL('image/png');
  }
  for (let c = 0; c < 8; c++) res['trailer/plain-' + c + '.png'] = (await balloon('drifter', c, 320)).toDataURL('image/png');
  for (const kind of ['kingGumball', 'rexyrex', 'queen', 'overlord']) res['trailer/boss-' + kind + '.png'] = R.portrait(kind, 1000);
  for (const k of Object.keys(a.icons)) res['trailer/icon-' + k + '.png'] = crop(a.icons[k], 2).toDataURL('image/png');
  res['trailer/ship.png'] = crop(a.ship[(a.ship.length - 1) / 2], 1.5).toDataURL('image/png');
  return res;
})()`);
for (const [k, url] of Object.entries(out)) {
  const [where, name] = k.split('/');
  writeFileSync(resolve(where === 'site' ? siteDir : trailerDir, name), Buffer.from(url.split(',')[1], 'base64'));
}
console.log(Object.keys(out).length, 'sprites');
b.close();
