// Usage: node stills.mjs outDir t1 t2 ...   Renders frames at given times, plus a contact sheet.
import { createRequire } from 'module';
import path from 'path';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const [outDir, ...ts] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
p.on('pageerror', e => console.error('PAGEERROR', e.message));
p.on('console', m => { if (m.type() === 'error') console.error('CONSOLE', m.text()); });
await p.goto('file://' + path.resolve(path.dirname(new URL(import.meta.url).pathname), '../scene/index.html'));
await p.evaluate(() => window.ready);
for (const t of ts) {
  await p.evaluate(tt => window.seek(tt), +t);
  await p.screenshot({ path: `${outDir}/t${(+t).toFixed(2)}.png` });
}
await b.close();
