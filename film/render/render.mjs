// Renders the film. Usage: node render.mjs [workers=4]
// Each worker renders a contiguous frame range to its own H.264 segment; segments are concatenated losslessly.
import { createRequire } from 'module';
import { spawn, execFileSync } from 'child_process';
import path from 'path';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const here = path.dirname(new URL(import.meta.url).pathname);
const FPS = 60, FRAMES = 3840, N = +(process.argv[2] || 4);
const out = path.resolve(here, '../out'), tmp = path.join(out, 'seg');
fs.mkdirSync(tmp, { recursive: true });
const url = 'file://' + path.resolve(here, '../scene/index.html');
const t0 = Date.now();
async function worker(k) {
  const a = Math.floor((FRAMES * k) / N), b = Math.floor((FRAMES * (k + 1)) / N);
  const file = path.join(tmp, `seg${k}.mp4`);
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-threads', '1', file], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((res, rej) => ff.on('close', c => (c === 0 ? res() : rej(new Error('ffmpeg ' + c)))));
  const br = await chromium.launch();
  const p = await br.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  p.on('pageerror', e => console.error('PAGEERROR', e.message));
  await p.goto(url); await p.evaluate(() => window.ready);
  for (let i = a; i < b; i++) {
    await p.evaluate(tt => window.seek(tt), i / FPS);
    const buf = await p.screenshot({ type: 'png' });
    if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
    if ((i - a) % 240 === 0) console.log(`w${k} frame ${i}/${b} ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  }
  ff.stdin.end(); await done; await br.close();
  return file;
}
const files = await Promise.all(Array.from({ length: N }, (_, k) => worker(k)));
fs.writeFileSync(path.join(tmp, 'list.txt'), files.map(f => `file '${f}'`).join('\n'));
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(tmp, 'list.txt'), '-c', 'copy', '-movflags', '+faststart', path.join(out, 'video.mp4')]);
console.log(`total ${((Date.now() - t0) / 1000).toFixed(1)}s`);
