const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const base = 'http://127.0.0.1:5199';
const [out, list] = [process.argv[2], process.argv[3]]; // list: name=path@acct@width,...
(async () => {
  const browser = await chromium.launch();
  for (const item of list.split(',')) {
    const [name, rest] = item.split('='); const [path, acct, w] = rest.split('@'); const width = Number(w || 1440);
    const ctx = await browser.newContext({ viewport: { width, height: width <= 400 ? 860 : 900 }, deviceScaleFactor: 1, isMobile: width <= 400, hasTouch: width <= 400 });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.error(`[pageerror] ${e.message}`));
    page.on('console', (m) => (m.type() === 'error') && console.error(`[console.error] ${m.text().slice(0, 200)}`));
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await page.evaluate((a) => { if (a && a !== '-') { localStorage.setItem('cubra.localAccount', a); localStorage.setItem('cubra.localAccount.on', '1'); } else localStorage.removeItem('cubra.localAccount.on'); }, acct);
    await page.goto(base + path, { waitUntil: 'networkidle' }); await page.waitForTimeout(1200);
    if (width <= 400) await page.addStyleTag({ content: 'body{position:relative}.tabbar,.actbar{position:absolute!important}' });
    await page.screenshot({ path: `${out}/${name}-${width}.png`, fullPage: true });
    const side = await page.locator('aside.mp-side').innerText().catch(() => '');
    console.log(name, width, '|', side.replace(/\n/g, ' | ').slice(0, 400));
    await ctx.close();
  }
  await browser.close();
})();
