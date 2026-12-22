const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const base = 'http://127.0.0.1:5199';
const out = process.argv[2];
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 400, height: 860 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error(`[pageerror] ${e.message}`));
  await page.goto(base + '/', { waitUntil: 'networkidle' });
  await page.evaluate(() => { localStorage.setItem('cubra.localAccount', '2'); localStorage.setItem('cubra.localAccount.on', '1'); });
  await page.goto(base + '/market/10', { waitUntil: 'networkidle' }); await page.waitForTimeout(1000);
  await page.locator('.actbar').getByText('Yes', { exact: true }).tap(); await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/sheet-open.png` });
  console.log('sheet/dialog:', await page.locator('dialog[open], .sheet').count(), 'checked:', await page.evaluate(() => [...document.querySelectorAll('[role=radio]')].map((b) => b.textContent + '=' + b.getAttribute('aria-checked')).join(' ')), 'focus:', await page.evaluate(() => document.activeElement.tagName + ' ' + (document.activeElement.textContent || '').trim().slice(0, 30)));
  await page.locator('dialog[open] input, .sheet input').first().fill('12');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/sheet-filled.png` });
  // keyboard on mobile: tab inside
  await page.keyboard.press('Escape'); await page.waitForTimeout(500);
  console.log('after Esc open:', await page.locator('dialog[open], .sheet').count(), 'focus:', await page.evaluate(() => document.activeElement.tagName + ' ' + (document.activeElement.textContent || '').trim().slice(0, 30)));
  // balance popover mobile
  await page.locator('button.balchip').tap(); await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/balpop-400.png` });
  await page.keyboard.press('Escape');
  // more menu
  await page.goto(base + '/', { waitUntil: 'networkidle' }); await page.waitForTimeout(600);
  await page.locator('.tabbar').getByText('More').tap(); await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/more-400.png` });
  // reduced motion
  const rctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const rp = await rctx.newPage();
  await rp.goto(base + '/', { waitUntil: 'networkidle' }); await rp.waitForTimeout(1500);
  const a = await rp.locator('.hero canvas').screenshot(); await rp.waitForTimeout(1200); const b = await rp.locator('.hero canvas').screenshot();
  console.log('reduced: hero canvas identical over 1.2 s:', Buffer.compare(a, b) === 0, 'dots anim:', await rp.evaluate(() => { const d = document.querySelector('.dots'); return d ? getComputedStyle(d).animationName : 'none'; }));
  const nctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const np = await nctx.newPage(); await np.goto(base + '/', { waitUntil: 'networkidle' }); await np.waitForTimeout(1500);
  const c = await np.locator('.hero canvas').screenshot(); await np.waitForTimeout(1200); const d = await np.locator('.hero canvas').screenshot();
  console.log('normal: hero canvas changes over 1.2 s:', Buffer.compare(c, d) !== 0);
  await browser.close();
})();
