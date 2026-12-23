#!/usr/bin/env node
/* What the roadster mirrors: the island as it stands round it in the bend before the lens, looked at from there in every
   direction, without the sky (that is put in live), and folded into one picture of all the directions from 45 degrees
   below the level to 45 above it. around.py makes the asset out of it.

   node around.mjs <out.bin> [--base http://localhost:8123] [--bundle world] */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawn } from 'node:child_process';

const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const here = dirname(fileURLToPath(import.meta.url)), main = dirname(resolve(here, execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd: here, encoding: 'utf8' }).trim())), sub = relative(main, resolve(here, '../../../..'));
const url = `${opt('base', 'http://localhost:8123')}/${sub ? sub + '/' : ''}_tools/world/dev.html?hud=0&tier=ultra&bundle=${opt('bundle', 'world')}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), dir = mkdtempSync(join(tmpdir(), 'island-around-'));
const chrome = spawn(process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--no-first-run', '--no-default-browser-check', '--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--remote-debugging-port=0', `--user-data-dir=${dir}`, 'about:blank'], { stdio: 'ignore' });
const setup = `(async()=>{
    const w=__world;let RT=null;const seen=new Set(),dig=(o,d)=>{if(!o||typeof o!=='object'||d>4||seen.has(o)||RT)return;seen.add(o);if(o.isRenderTarget){RT=o.constructor;return}for(const k in o){try{dig(o[k],d+1)}catch(e){}}};
    w.stop();w.setPlace(6);w.run(0,5.55,{tail:2});
    const W=2048,H=1024,S=1600,R=w.renderer,a=window.__a={RT:(dig(w.sun,0),dig(w.sunlight,0),dig(w.atmosphere,0),RT),W,H,S,sum:new Float32Array(W*H*4),n:new Float32Array(W*H),at:w.scenes.car.pos.toArray()};
    const h=new Float32Array(65536);for(let i=0;i<65536;i++){const s=i>>15?-1:1,e=(i>>10)&31,f=i&1023;h[i]=e?s*2**(e-15)*(1+f/1024):s*2**-14*(f/1024);}a.half=h;
    return JSON.stringify({at:a.at,fov:w.camera.fov,aspect:w.camera.aspect});})()`;
const look = (yaw, pitch) => `(async()=>{
    const w=__world,a=__a,R=w.renderer,{W,H,S}=a,[x,y,z]=a.at,cy=Math.cos(${yaw}),sy=Math.sin(${yaw}),cp=Math.cos(${pitch}),sp=Math.sin(${pitch});
    w.setView(x,y,z,x+cy*cp*10,y+sp*10,z+sy*cp*10);w.run(5.5,5.55,{tail:3});
    const hide=[w.scenes.car.group,w.atmosphere.dome,w.fauna.group].filter(Boolean),was=hide.map(o=>o.visible);hide.forEach(o=>{o.visible=false});
    const old=w.scene.background;w.scene.background=null;const C=w.camera,RT=a.rt||(a.rt=new a.RT(S,S,{type:1016,depthBuffer:true}));
    R.setClearColor(0,0);R.setRenderTarget(RT);R.clear();R.render(w.scene,C);
    const px=await R.readRenderTargetPixelsAsync(RT,0,0,S,S);R.setRenderTarget(null);hide.forEach((o,i)=>{o.visible=was[i]});w.scene.background=old;
    C.updateMatrixWorld();const m=C.matrixWorld.elements,t=Math.tan(C.fov*Math.PI/360),as=C.aspect,F=px instanceof Uint16Array,stride=px.length/S;
    for(let j=0;j<S;j++)for(let i=0;i<S;i++){const u=((i+.5)/S*2-1)*t*as,v=(1-(j+.5)/S*2)*t,dx=m[0]*u+m[4]*v-m[8],dy=m[1]*u+m[5]*v-m[9],dz=m[2]*u+m[6]*v-m[10];
        const el=Math.atan2(dy,Math.hypot(dx,dz))/Math.PI*180,q=((45-el)/90*H)|0;if(el>45||q<0||q>=H)continue;const p=(((Math.atan2(dz,dx)/6.283185307+1)%1)*W)|0,o=q*W+p,k=j*stride+i*4,g=(c)=>F?a.half[px[k+c]]:px[k+c],al=Math.min(1,Math.max(0,g(3)));
        if(!(g(0)>=0)||!(g(1)>=0)||!(g(2)>=0))continue;a.n[o]++;a.sum[o*4]+=Math.min(4,g(0));a.sum[o*4+1]+=Math.min(4,g(1));a.sum[o*4+2]+=Math.min(4,g(2));a.sum[o*4+3]+=al;}
    return JSON.stringify({fov:C.fov,as,kind:px.constructor.name,stride,mid:[0,1,2,3].map(c=>{const k=(S>>1)*stride+(S>>1)*4+c;return F?a.half[px[k]]:px[k]})});})()`;
try {
    let ver = null; for (let i = 0; i < 150 && !ver; i++) { await sleep(100); let port = 0; try { port = +readFileSync(join(dir, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch (e) { continue; } ver = await fetch(`http://127.0.0.1:${port}/json/version`).then((r) => r.json(), () => null); }
    const ws = new WebSocket(ver.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
    let id = 0, sid; const wait = new Map(); ws.onmessage = (e) => { const m = JSON.parse(e.data); if (wait.has(m.id)) { wait.get(m.id)(m.result || m.error); wait.delete(m.id); } };
    const send = (method, params = {}) => { const i = ++id; ws.send(JSON.stringify({ id: i, method, params, ...(sid ? { sessionId: sid } : {}) })); return new Promise((r) => wait.set(i, r)); };
    const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value; };
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' }); ({ sessionId: sid } = await send('Target.attachToTarget', { targetId, flatten: true }));
    await send('Page.enable'); await send('Emulation.setDeviceMetricsOverride', { width: 900, height: 900, deviceScaleFactor: 1, mobile: false }); await send('Page.navigate', { url });
    for (let i = 0; i < 600; i++) { await sleep(150); if (await ev('!!window.__world||!!window.__error')) break; }
    console.log(await ev(setup));
    for (const pitch of [-0.5, 0, 0.5]) for (let k = 0; k < 10; k++) { const r = await ev(look(k * 0.6283, pitch)); if (!k) console.log(pitch, r); }
    const n = await ev(`(()=>{const a=__a,o=new Float32Array(a.W*a.H*4);for(let i=0;i<a.n.length;i++)for(let c=0;c<4;c++)o[i*4+c]=a.n[i]?a.sum[i*4+c]/a.n[i]:-1;const b=new Uint8Array(o.buffer);let s='';const C=32768;a.out=[];for(let i=0;i<b.length;i+=C*30){s='';for(let j=i;j<Math.min(b.length,i+C*30);j+=C)s+=String.fromCharCode.apply(null,b.subarray(j,Math.min(b.length,j+C)));a.out.push(btoa(s));}return a.out.length;})()`);
    const parts = []; for (let i = 0; i < n; i++) parts.push(Buffer.from(await ev(`__a.out[${i}]`), 'base64'));
    writeFileSync(argv[0], Buffer.concat(parts)); ws.close();
} finally { chrome.kill('SIGKILL'); await sleep(300); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
process.exit(0);
