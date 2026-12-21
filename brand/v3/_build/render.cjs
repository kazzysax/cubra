const { chromium } = require('playwright');
(async () => {
  const [,, qs, out, w = 1600, h = 900, dpr = 1] = process.argv;
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: +dpr });
  p.on('pageerror', e => console.log('ERR', e.message)); p.on('console', m => m.type() === 'error' && console.log('CONSOLE', m.text()));
  await p.goto(`http://127.0.0.1:8765/blocks.html?w=${w}&h=${h}&dpr=${dpr}&${qs}`);
  await p.waitForFunction(() => window.ready === true, null, { timeout: 120000 });
  await p.waitForTimeout(500);
  await p.locator('canvas').screenshot({ path: out });
  await b.close();
})();
