const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const base = 'http://127.0.0.1:5199';
const out = process.argv[2];
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error(`[pageerror] ${e.message}`));
  page.on('console', (m) => (m.type() === 'error') && console.error(`[console.error] ${m.text().slice(0, 200)}`));
  await page.goto(base + '/', { waitUntil: 'networkidle' });
  await page.evaluate(() => { localStorage.setItem('cubra.localAccount', '10'); localStorage.setItem('cubra.localAccount.on', '1'); });
  await page.goto(base + '/money', { waitUntil: 'networkidle' }); await page.waitForTimeout(1000);
  const cards = page.locator('.mcard2');
  const add = cards.nth(0);
  const inputs = add.locator('input');
  await inputs.nth(0).fill('25'); await inputs.nth(1).fill('20'); await page.waitForTimeout(300);
  await add.screenshot({ path: `${out}/money-add-filled.png` });
  console.log('buttons:', await add.locator('button').evaluateAll((bs) => bs.map((b) => b.textContent.trim() + (b.disabled ? '(disabled)' : '') + ':' + b.className).join(' | ')));
  await inputs.nth(0).fill('999999'); await page.waitForTimeout(300);
  console.log('over-balance hints:', await add.innerText().then((t) => t.split('\n').filter((l) => /more|than|balance|enough/i.test(l)).join(' / ')));
  await inputs.nth(0).fill('25');
  await add.getByRole('button', { name: /^Shield/ }).click();
  const t0 = Date.now(); let last = '';
  for (let i = 0; i < 60; i++) { await page.waitForTimeout(200); const t = (await add.innerText()).replace(/\n/g, ' | '); if (t !== last) { console.log(Date.now() - t0, 'ms', t.slice(0, 500)); last = t; } if (/Shielded|done|Done|✓/.test(t) && i > 5) break; }
  await add.screenshot({ path: `${out}/money-after-shield.png` });
  await add.getByRole('button', { name: /^Deposit/ }).click();
  for (let i = 0; i < 4; i++) { await add.screenshot({ path: `${out}/money-deposit-${i}.png` }); }
  await page.waitForTimeout(3000);
  await add.screenshot({ path: `${out}/money-after-deposit.png` });
  console.log('after deposit:', (await add.innerText()).replace(/\n/g, ' | ').slice(0, 600));
  await page.screenshot({ path: `${out}/money-page-after.png`, fullPage: true });
  await browser.close();
})();
