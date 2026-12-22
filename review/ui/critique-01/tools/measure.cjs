const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const base = 'http://127.0.0.1:5199';
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.goto(base + '/', { waitUntil: 'networkidle' });
  await page.evaluate(() => { localStorage.setItem('cubra.localAccount', '2'); localStorage.setItem('cubra.localAccount.on', '1'); });
  await page.goto(base + '/create', { waitUntil: 'networkidle' }); await page.waitForTimeout(600);
  console.log('create:', await page.evaluate(() => [...document.querySelectorAll('.cform select, .cform input, .cform textarea')].map((e) => e.tagName + '.' + e.className + ' h=' + e.getBoundingClientRect().height + ' fs=' + getComputedStyle(e).fontSize).join(' | ')));
  const row = page.locator('.fld.two').first(); await row.screenshot({ path: process.argv[2] + '/create-row.png' });
  // submit empty to see validation
  await page.getByRole('button', { name: 'Create market' }).click(); await page.waitForTimeout(400);
  await page.locator('.cform').screenshot({ path: process.argv[2] + '/create-validation.png' });
  console.log('validation text:', (await page.locator('.cform').innerText()).split('\n').filter((l) => /needs|Add|Pick|Choose|least|must|required|Write/i.test(l)).join(' / '));
  await page.goto(base + '/verify', { waitUntil: 'networkidle' }); await page.waitForTimeout(600);
  console.log('verify acl:', await page.evaluate(() => [...document.querySelectorAll('.acl-ctl > *')].map((e) => e.tagName + '.' + e.className + ' h=' + e.getBoundingClientRect().height).join(' | ')));
  await page.getByRole('button', { name: /Run the ACL check/ }).click(); await page.waitForTimeout(2500);
  const o = page.locator('.acl-out'); if (await o.count()) { await page.locator('.acl-ctl').screenshot({ path: process.argv[2] + '/acl-ctl.png' }); await o.screenshot({ path: process.argv[2] + '/acl-out.png' }); console.log('ACL OUT:', (await o.innerText()).slice(0, 900)); }
  await browser.close();
})();
