const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const base = 'http://127.0.0.1:5199';
const out = process.argv[2];
const acct = process.env.ACCT ?? '2';
const only = process.env.ONLY;
const SCREENS = [
  ['markets', '/', true],
  ['markets-community', '/?tab=community', true],
  ['markets-disconnected', '/', false],
  ['market-0', '/market/0', true],
  ['market-4', '/market/4', true],
  ['market-25', '/market/25', true],
  ['market-0-disconnected', '/market/0', false],
  ['portfolio', '/portfolio', true],
  ['money', '/money', true],
  ['create', '/create', true],
  ['resolve', '/resolve', true],
  ['team', '/team', true],
  ['verify', '/verify', true],
  ['notfound', '/nope', false],
];
(async () => {
  const browser = await chromium.launch();
  for (const width of (process.env.WIDTHS ?? '1440,400').split(',').map(Number)) {
    const ctx = await browser.newContext({ viewport: { width, height: width <= 400 ? 860 : 900 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.error(`[pageerror ${width}] ${e.message}`));
    page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && console.error(`[console.${m.type()} ${width}] ${m.text().slice(0, 300)}`));
    for (const [name, path, connect] of SCREENS) {
      if (only && !only.split(',').includes(name)) continue;
      await page.goto(base + '/', { waitUntil: 'networkidle' });
      await page.evaluate(([c, a]) => { localStorage.setItem('cubra.localAccount', a); if (c) localStorage.setItem('cubra.localAccount.on', '1'); else localStorage.removeItem('cubra.localAccount.on'); }, [connect, acct]);
      const t0 = Date.now();
      await page.goto(base + path, { waitUntil: 'networkidle' });
      await page.waitForTimeout(1200);
      // fixed bars absolute for full-page

      const file = `${out}/${name}-${width}.png`;
      await page.screenshot({ path: file, fullPage: true });
      console.log(file, Date.now() - t0, 'ms');
    }
    await ctx.close();
  }
  await browser.close();
})();
