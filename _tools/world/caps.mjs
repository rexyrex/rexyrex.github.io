#!/usr/bin/env node
/* Pictures of the island, fast: several headless Chromes of its own, each drawing a share of the stops.

   node caps.mjs <out-dir> [--only top,apps,j0,pair] [--tier ultra] [--bundle world] [--base http://localhost:8123]
                 [--w 2560 --h 1440 --dpr 1] [--mobile] [--webgl] [--q shafts:0,ao:0] [--jobs 4]
                 [--views 'name=px,py,pz,tx,ty,tz;…'] [--page /index.html] [--fps]   (--fps: one Chrome, no vsync, frame times per stop)
   --page: the real page with its panels instead of the bare world; --only then names its sections
   Stops: top typing balloons apps games mac tesla music log index contact; j0…j4 are moments between stops;
   pair is the same view 0.2 s apart. Prints one line per picture that went wrong, and a summary. */
import { mkdirSync, readFileSync, writeFileSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawn } from 'node:child_process';

const argv = process.argv.slice(2), out = resolve(argv[0]); mkdirSync(out, { recursive: true });
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; }, flag = (k) => argv.includes('--' + k);
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const W = +opt('w', 2560), H = +opt('h', 1440), DPR = +opt('dpr', 1), base = opt('base', 'http://localhost:8123'), fps = flag('fps');
const ids = ['top', 'typing', 'balloons', 'apps', 'games', 'mac', 'tesla', 'music', 'log', 'index', 'contact'];
const AT = { tesla: 5.55, games: 12 };
const J = [[0, 7, 0.25], [0, 7, 0.5], [0, 7, 0.75], [3, 4, 0.5], [8, 10, 0.4]];
const all = [...ids, ...J.map((_, i) => 'j' + i), 'pair'];
const page = opt('page', ''), G = page ? 'rexWorld' : '__world';
const only = page ? (opt('only', '') ? opt('only').split(',') : ids) : opt('only', '') ? opt('only').split(',') : (opt('views', '') ? [] : all);
let jobs = only.map((n) => {
    if (page) return [[`page-${n}`, `document.getElementById('${n}').scrollIntoView({behavior:'instant'})`]];
    if (n === 'pair') return [['pair-a', `w.setPlace(7);w.run(1,7)`], ['pair-b', `w.run(7,7.2)`]];
    if (/^j\d$/.test(n)) { const [a, b, u] = J[+n[1]]; return [[`${n}-${ids[a]}-${ids[b]}-${u * 100}`, `w.setJourney(${a},${b},${u});w.run(6,7)`]]; }
    const t = AT[n] || 7; if (fps) return [[n, `w.setPlace(${ids.indexOf(n)});w.run(${t - 0.2},${t},{tail:3})`]]; return [[`${String(ids.indexOf(n) + 1).padStart(2, '0')}-${n}`, `w.setPlace(${ids.indexOf(n)});w.run(${t - 6},${t})`]];
});
for (const v of opt('views', '').split(';').filter(Boolean)) { const [n, p] = v.split('='); jobs.push([[n, `w.setView(${p});w.run(5,7)`]]); }
const K = fps ? 1 : Math.min(+opt('jobs', 4), jobs.length);
// (a second working copy that lives inside the first is served by the same server, from further down)
const here = dirname(fileURLToPath(import.meta.url)), main = dirname(resolve(here, execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd: here, encoding: 'utf8' }).trim())), sub = relative(main, resolve(here, '../..'));
const q = opt('q', ''), url = page ? `${base}/${sub ? sub + '/' : ''}${page.replace(/^\//, '')}?island=${opt('tier', 'ultra')}${flag('webgl') ? '&webgl=1' : ''}` : `${base}/${sub ? sub + '/' : ''}_tools/world/dev.html?hud=0&tier=${opt('tier', 'ultra')}${flag('webgl') ? '&webgl=1' : ''}${q ? '&q=' + q : ''}&bundle=${opt('bundle', 'world')}${opt('extra', '')}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const queue = jobs.slice(), done = [], bad = [], t0 = Date.now(), rates = {};

async function worker(k) {
    const dir = mkdtempSync(join(tmpdir(), 'island-caps-'));
    const chrome = spawn(CHROME, ['--headless=new', '--no-first-run', '--no-default-browser-check', '--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', ...(fps ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : []), '--remote-debugging-port=0', `--user-data-dir=${dir}`, 'about:blank'], { stdio: 'ignore' });
    try {
        if (process.env.CAPS_DEBUG) console.log(dir);
        let ver = null; for (let i = 0; i < 150 && !ver; i++) { await sleep(100); let port = 0; try { port = +readFileSync(join(dir, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch (e) { continue; } ver = await fetch(`http://127.0.0.1:${port}/json/version`).then((r) => r.json(), () => null); }
        const ws = new WebSocket(ver.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
        let id = 0, sid = null; const wait = new Map();
        ws.onmessage = (ev) => {
            const m = JSON.parse(ev.data), p = m.params || {};
            if (m.id && wait.has(m.id)) { wait.get(m.id)(m.result || m.error); wait.delete(m.id); return; }
            if (m.method === 'Runtime.exceptionThrown') bad.push(`exception: ${p.exceptionDetails?.exception?.description || p.exceptionDetails?.text}`.slice(0, 700));
            else if (m.method === 'Runtime.consoleAPICalled' && (p.type === 'error' || p.type === 'warning')) bad.push(`${p.type}: ${(p.args || []).map((a) => a.value ?? a.description ?? '').join(' ')}`.slice(0, 700));
        };
        const send = (method, params = {}) => { const i = ++id; ws.send(JSON.stringify({ id: i, method, params, ...(sid ? { sessionId: sid } : {}) })); return new Promise((r) => wait.set(i, r)); };
        const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) bad.push('eval: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text).slice(0, 700)); return r.result?.value; };
        const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
        ({ sessionId: sid } = await send('Target.attachToTarget', { targetId, flatten: true }));
        await Promise.all([send('Page.enable'), send('Runtime.enable')]);
        await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DPR, mobile: flag('mobile') });
        if (flag('mobile')) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
        await send('Page.navigate', { url });
        const t1 = Date.now(); let st = ''; while (!st && Date.now() - t1 < 120000) { await sleep(150); st = await ev(`window.__error || window.rexWorldError ? "E" + (window.__error || window.rexWorldError) : window.${G} ? "ok" : ""`); }
        if (st !== 'ok') { bad.push('load: ' + (st || 'timed out')); return; }
        if (!sub && await ev(`${G}.plants === 'painted' && ${G}.quality.plants > 0`)) console.log(`browser ${k}: the scanned plants did not load, these pictures show the painted ones`);
        if (!k) console.log(`${await ev(`${G}.backend+" "+${G}.quality.name`)}, up in ${((Date.now() - t1) / 1000).toFixed(1)} s`);
        if (!page) await ev('__world.stop()'); else await sleep(1500);
        for (let job; (job = queue.shift());) for (const [name, js] of job) {
            await ev(`(()=>{const w=${G};${js};return 1})()`);
            if (page) { await sleep(3200); const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 92 }); writeFileSync(join(out, name + '.jpg'), Buffer.from(shot.data, 'base64')); done.push(name); continue; }
            await ev('(async()=>{const d=__world.renderer.backend.device;if(d)await d.queue.onSubmittedWorkDone();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return 1})()');
            if (fps) rates[name] = await ev(`(async()=>{const w=__world,d=w.renderer.backend.device,gl=d?null:w.renderer.backend.gl;const N=40;w.thaw();for(let i=0;i<8;i++)w.frame(1/60);const fin=async()=>{if(d)await d.queue.onSubmittedWorkDone();else{const p=new Uint8Array(4);gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,p)}};await fin();const t=performance.now();let cpu=0;for(let i=0;i<N;i++){const c=performance.now();w.frame(1/60);cpu+=performance.now()-c;}await fin();const ms=(performance.now()-t)/N;w.frame(1/60);const n=w.info();return {ms:+ms.toFixed(2),cpu:+(cpu/N).toFixed(2),calls:n.calls,Mtris:+(n.tris/1e6).toFixed(2)}})()`);
            if (fps && !flag('keep')) continue;
            // the swap chain is only good for the frame it was drawn in: draw once more, then take it
            await ev('__world.frame()');
            const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 92 });
            if (shot?.data) { writeFileSync(join(out, name + '.jpg'), Buffer.from(shot.data, 'base64')); done.push(name); } else bad.push('no picture: ' + name);
        }
        ws.close();
    } finally { chrome.kill('SIGKILL'); await sleep(300); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
}
await Promise.all(Array.from({ length: K }, (_, k) => worker(k)));
if (fps) console.log(Object.entries(rates).map(([k, v]) => `${k.padEnd(14)} ${JSON.stringify(v)}`).join('\n'));
console.log(`${done.length} pictures in ${((Date.now() - t0) / 1000).toFixed(0)} s`); { const seen = new Set(); for (const b of bad) { const k = b.replace(/\?\d{6,}/g, '').slice(0, 90); if (seen.has(k) || seen.size > 7) continue; seen.add(k); console.log('!', b.replace(/https?:\S*\/js\/|\?\d{6,}/g, '').slice(0, 420)); } }
process.exit(bad.some((b) => !b.startsWith('warning')) ? 1 : 0);
