const { chromium } = require('playwright'); const path = require('path');
(async () => { const b = await chromium.launch();
  for (const [f, w, h, out] of [['header.html',1500,500,'barrow-x-header.png'],['token.html',1600,900,'barrow-token-launch.png']]) {
    const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
    await p.goto('file://' + path.resolve(__dirname, f)); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(300);
    await p.screenshot({ path: path.resolve(__dirname, '..', out) }); }
  await b.close(); })();
