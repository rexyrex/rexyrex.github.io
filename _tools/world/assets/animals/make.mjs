#!/usr/bin/env node
/* The animals, from clay to web files:  node make.mjs <work-dir> [rex …] [--size 2048]
   Compiles the sculptor (make.cpp), lays the skin out flat (unwrap.py, needs Blender), paints it, and writes
   /assets/island/animals/<animal>[-half].body and its three pictures. Needs clang++, Blender, cwebp and gzip. */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url)), out = resolve(here, '../../../../assets/island/animals'), argv = process.argv.slice(2), work = resolve(argv[0]);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv.splice(i, 2)[1] : d; }, only = argv.includes('--paint') ? argv.splice(argv.indexOf('--paint'), 1) : null;
const SIZE = { rex: 2048, hadro: 1024, trike: 1024, sauropod: 1024 }, size = +opt('size', 0), FAR = { colour: 80, relief: 70, surface: 66 }, Q = { rex: { colour: 88, relief: 80, surface: 72 }, hadro: FAR, trike: FAR, sauropod: FAR };
const run = (c, a) => process.stdout.write(execFileSync(c, a, { cwd: here, encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'inherit'] }));
mkdirSync(out, { recursive: true }); mkdirSync(work, { recursive: true });
run('clang++', ['-std=c++20', '-O3', '-ffast-math', '-march=native', '-o', join(work, 'make'), 'make.cpp']);
for (const k of argv.slice(1).length ? argv.slice(1) : Object.keys(SIZE)) {
    const dir = join(work, k); mkdirSync(dir, { recursive: true });
    if (!only) { run(join(work, 'make'), ['mesh', k, dir]); run(process.env.BLENDER || '/Applications/Blender.app/Contents/MacOS/Blender', ['--background', '--factory-startup', '--disable-autoexec', '--python', 'unwrap.py', '--', dir]); }
    run(join(work, 'make'), ['bake', k, dir, String(size || SIZE[k])]);
    let total = 0; for (const t of ['', '-half']) {
        const b = gzipSync(readFileSync(join(dir, `body${t}.bin`)), { level: 9 }); writeFileSync(join(out, `${k}${t}.body`), b); let sum = b.length;
        for (const n of ['colour', 'relief', 'surface']) { const f = join(out, `${k}-${n}${t}.webp`); execFileSync('cwebp', ['-quiet', '-m', '6', '-q', String(Q[k][n] - (t ? (k === 'rex' ? 17 : 6) : 0)), join(dir, `${n}${t}.${n === 'colour' ? 'ppm' : 'pgm'}`), '-o', f]); sum += readFileSync(f).length; }
        console.log(`${k}${t}: ${(sum / 1024).toFixed(0)} KB (points and triangles ${(b.length / 1024).toFixed(0)} KB)`);
    }
}
