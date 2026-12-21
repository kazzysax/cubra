// node frames.cjs "<qs>" outdir w h nframes
const { chromium } = require('playwright');
(async () => {
  const [qs, out, w, h, n] = process.argv.slice(2);
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: +w, height: +h } });
  await p.goto(`http://127.0.0.1:8765/blocks.html?w=${w}&h=${h}&dpr=1&${qs}`);
  await p.waitForFunction(() => window.ready === true, null, { timeout: 120000 });
  const c = p.locator('canvas');
  for (let i = 0; i < +n; i++) {
    await p.evaluate((x) => window.renderLoop(x), i / +n);
    await c.screenshot({ path: `${out}/f${String(i).padStart(4, '0')}.png` });
  }
  await b.close();
})();
