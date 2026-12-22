const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const base = 'http://127.0.0.1:5199';
const out = process.argv[2];
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error(`[pageerror] ${e.message}`));
  page.on('console', (m) => (m.type() === 'error') && console.error(`[console.error] ${m.text().slice(0, 200)}`));
  await page.goto(base + '/', { waitUntil: 'networkidle' });
  await page.evaluate(() => { localStorage.setItem('cubra.localAccount', '2'); localStorage.setItem('cubra.localAccount.on', '1'); });
  await page.goto(base + '/portfolio', { waitUntil: 'networkidle' }); await page.waitForTimeout(1000);
  await page.getByRole('tab', { name: /Settled/ }).click().catch(async () => page.getByText(/^Settled/).click());
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/portfolio-settled.png`, fullPage: true });
  console.log('settled tab:', (await page.locator('main').innerText()).split('\n').slice(14, 60).join(' | ').slice(0, 900));
  await page.getByRole('button', { name: /Claim all/ }).click();
  const t0 = Date.now(); let last = '';
  for (let i = 0; i < 50; i++) { await page.waitForTimeout(200); const t = (await page.locator('.claimbar').innerText().catch(() => 'gone')).replace(/\n/g, ' | '); if (t !== last) { console.log(Date.now() - t0, 'ms claimbar:', t.slice(0, 300)); last = t; } }
  await page.screenshot({ path: `${out}/portfolio-after-claim.png`, fullPage: true });
  // reveal first settled row
  const rb = page.locator('table, .ptable').getByRole('button', { name: /Reveal/ }).first();
  if (await rb.count()) { await rb.click(); await page.waitForTimeout(2500); }
  await page.screenshot({ path: `${out}/portfolio-settled-revealed.png`, fullPage: true });
  console.log('after reveal:', (await page.locator('.ptable, table').first().innerText()).replace(/\n/g, ' | ').slice(0, 700));
  await page.goto(base + '/market/0', { waitUntil: 'networkidle' }); await page.waitForTimeout(800);
  await page.locator('.pos').first().getByRole('button', { name: /Reveal/ }).click().catch(() => {});
  await page.waitForTimeout(2500);
  await page.locator('aside.mp-side').screenshot({ path: `${out}/m0-claimed-revealed.png` });
  console.log('m0 aside:', (await page.locator('aside.mp-side').innerText()).replace(/\n/g, ' | '));
  await browser.close();
})();
