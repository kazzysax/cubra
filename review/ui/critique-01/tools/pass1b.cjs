const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const base = 'http://127.0.0.1:5199';
const out = process.argv[2];
const only = process.env.ONLY;
const SCREENS = [
  ['markets', '/', '2'], ['market-0', '/market/0', '2'], ['market-4', '/market/4', '2'], ['market-25', '/market/25', '2'],
  ['portfolio', '/portfolio', '2'], ['money', '/money', '2'], ['create', '/create', '2'], ['resolve', '/resolve', '2'],
  ['team', '/team', '1'], ['verify', '/verify', '2'], ['market-0-disc', '/market/0', null], ['markets-disc', '/', null],
];
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 400, height: 860 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error(`[pageerror] ${e.message}`));
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && console.error(`[console.${m.type()}] ${m.text().slice(0, 300)}`));
  for (const [name, path, acct] of SCREENS) {
    if (only && !only.split(',').includes(name)) continue;
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await page.evaluate((a) => { if (a) { localStorage.setItem('cubra.localAccount', a); localStorage.setItem('cubra.localAccount.on', '1'); } else localStorage.removeItem('cubra.localAccount.on'); }, acct);
    await page.goto(base + path, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${out}/${name}-400-fold.png` });
    await page.addStyleTag({ content: 'body{position:relative}.tabbar,.actbar{position:absolute!important}' });
    await page.screenshot({ path: `${out}/${name}-400-full.png`, fullPage: true });
    console.log(name);
  }
  await browser.close();
})();
