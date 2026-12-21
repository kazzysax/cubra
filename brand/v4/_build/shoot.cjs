const { chromium } = require('playwright');
(async () => {
  const [qs, out, w, h] = process.argv.slice(2);
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: +w, height: +h } });
  const errs=[]; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type()==='error'&&errs.push(m.text()));
  await p.goto(`file://${__dirname}/eclipse.html?w=${w}&h=${h}&${qs}`);
  await p.waitForFunction(() => window.ready === true, null, { timeout: 120000 }).catch(()=>{});
  await p.locator('canvas').screenshot({ path: out });
  if (errs.length) console.log(errs.join('\n'));
  await b.close();
})();
