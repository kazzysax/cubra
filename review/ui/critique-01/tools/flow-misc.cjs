const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const base = 'http://127.0.0.1:5199';
const out = process.argv[2];
const log = (...a) => console.log(...a);
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error(`[pageerror] ${e.message}`));
  await page.goto(base + '/', { waitUntil: 'networkidle' });
  await page.evaluate(() => { localStorage.setItem('cubra.localAccount', '2'); localStorage.setItem('cubra.localAccount.on', '1'); });
  await page.goto(base + '/', { waitUntil: 'networkidle' }); await page.waitForTimeout(800);
  // account dialog esc focus
  await page.getByRole('button', { name: /^Account/ }).click(); await page.waitForTimeout(400);
  log('dialog open:', await page.locator('dialog[open]').count(), 'focus in dialog:', await page.evaluate(() => !!document.activeElement.closest('dialog')), await page.evaluate(() => document.activeElement.outerHTML.slice(0, 80)));
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  log('after Esc dialog:', await page.locator('dialog[open]').count(), 'focus:', await page.evaluate(() => (document.activeElement.getAttribute('aria-label') || document.activeElement.textContent).trim().slice(0, 40)));
  // "/" shortcut
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('/');
  log('after "/" focus:', await page.evaluate(() => document.activeElement.tagName + ' ' + document.activeElement.getAttribute('placeholder')));
  await page.keyboard.type('zzqq'); await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/search-empty.png`, clip: { x: 0, y: 400, width: 1440, height: 420 } });
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  log('after Esc in search value:', await page.locator('input[type=search], .search input').first().inputValue());
  await page.locator('.search input').fill('bitcoin'); await page.waitForTimeout(300);
  log('cards for bitcoin:', await page.locator('.mcard').count());
  await page.locator('.search input').fill('');
  // chip keyboard
  const chips = page.locator('.chips button, .chip');
  log('chips:', await chips.count(), 'chip roles:', await page.evaluate(() => [...document.querySelectorAll('.chips > *')].slice(0, 3).map((c) => c.tagName + ':' + (c.getAttribute('role') || '') + ':' + (c.getAttribute('aria-pressed') || c.getAttribute('aria-selected') || c.getAttribute('aria-checked') || '')).join(' ')));
  // hover a card
  const card = page.locator('.mcard').nth(5);
  await card.scrollIntoViewIfNeeded();
  await card.hover(); await page.waitForTimeout(400);
  const bb = await card.boundingBox();
  await page.screenshot({ path: `${out}/card-hover.png`, clip: { x: bb.x - 20, y: bb.y - 20, width: bb.width * 2 + 60, height: bb.height + 40 } });
  log('card tag:', await card.evaluate((c) => c.tagName + ' ' + c.getAttribute('href')), 'cursor:', await card.evaluate((c) => getComputedStyle(c).cursor), 'transform:', await card.evaluate((c) => getComputedStyle(c).transform));
  // hover yes link in card
  await card.locator('.yes, a.yes, [class*=yes]').first().hover(); await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/card-yes-hover.png`, clip: { x: bb.x - 20, y: bb.y - 20, width: bb.width + 40, height: bb.height + 40 } });
  // keyboard focus a card
  await page.keyboard.press('Tab');
  // fonts
  await page.goto(base + '/verify', { waitUntil: 'networkidle' }); await page.waitForTimeout(800);
  log('verify mono font:', await page.evaluate(() => { const el = document.querySelector('.vtable .addr .mono') || document.querySelector('.mono'); return el ? el.tagName + ' ' + getComputedStyle(el).fontFamily : 'none'; }));
  log('verify code font:', await page.evaluate(() => { const el = document.querySelector('.vline code, .vline .mono'); return el ? el.tagName + ' ' + el.className + ' ' + getComputedStyle(el).fontFamily : 'none'; }));
  log('fonts loaded:', await page.evaluate(async () => { await document.fonts.ready; return [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family + ' ' + f.weight).join(', '); }));
  log('geist 400 check:', await page.evaluate(() => document.fonts.check('400 12px "Geist Mono"')));
  const vt = page.locator('.vtable').first(); await vt.screenshot({ path: `${out}/verify-table.png` });
  await browser.close();
})();
