const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const base = 'http://127.0.0.1:5199';
const out = process.argv[2];
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error(`[pageerror] ${e.message}`));
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && console.error(`[console.${m.type()}] ${m.text().slice(0, 300)}`));
  const t00 = Date.now(); const reqs = [];
  page.on('request', (r) => { const u = r.url(); if (u.includes('/assets/')) reqs.push([Date.now() - t00, u.replace(base, '').slice(0, 90)]); });
  await page.goto(base + '/', { waitUntil: 'networkidle' });
  await page.evaluate(() => { localStorage.setItem('cubra.localAccount', '2'); localStorage.setItem('cubra.localAccount.on', '1'); });
  await page.goto(base + '/market/0', { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  const pos = page.locator('.pos').first();
  await pos.screenshot({ path: `${out}/pos-sealed.png` });
  await page.evaluate(() => {
    window.__f = []; const t0 = performance.now(); const el = document.querySelector('.pos');
    const rec = () => { const line = `${(performance.now() - t0) | 0}ms ${el.innerText.replace(/\n/g, ' | ')}`;
      if (!window.__f.length || window.__f.at(-1).replace(/^\d+ms/, '') !== line.replace(/^\d+ms/, '')) window.__f.push(line);
      if (performance.now() - t0 < 6000) requestAnimationFrame(rec); };
    requestAnimationFrame(rec);
  });
  const tR = Date.now();
  await pos.getByRole('button', { name: /Reveal/ }).click();
  // dialog?
  await page.waitForTimeout(150);
  const dlg = await page.locator('dialog[open]').count();
  console.log('dialog open after reveal click:', dlg);
  if (dlg) { await page.locator('dialog[open]').screenshot({ path: `${out}/permit-dialog.png` }); console.log(await page.locator('dialog[open]').innerText()); }
  for (let i = 0; i < 5; i++) { await pos.screenshot({ path: `${out}/rev-${i}.png` }); }
  await page.waitForTimeout(3000);
  await pos.screenshot({ path: `${out}/pos-revealed.png` });
  (await page.evaluate(() => window.__f)).forEach((l) => console.log(l));
  console.log('reveal click->', Date.now() - tR, 'ms total wait');
  // balance chip popover
  await page.locator('button.balchip').click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/balpop.png`, clip: { x: 860, y: 0, width: 580, height: 330 } });
  console.log('balpop:', await page.locator('.balpop').innerText().catch(() => 'none'));
  const rb = page.locator('.balpop').getByRole('button', { name: /Reveal/ });
  if (await rb.count()) { await rb.click(); await page.waitForTimeout(1500); await page.screenshot({ path: `${out}/balpop-revealed.png`, clip: { x: 860, y: 0, width: 580, height: 330 } }); console.log('balpop after:', await page.locator('.balpop').innerText().catch(() => 'none')); }
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  console.log('balpop after Esc count:', await page.locator('.balpop').count(), 'focus:', await page.evaluate(() => document.activeElement.className));
  await page.locator('aside.mp-side').screenshot({ path: `${out}/ticket-after-reveal.png` });
  console.log('ASSETS'); reqs.forEach((r) => console.log(r[0], r[1]));
  // account menu
  await page.getByRole('button', { name: /^Account/ }).click(); await page.waitForTimeout(400);
  if (await page.locator('dialog[open]').count()) { await page.locator('dialog[open]').screenshot({ path: `${out}/account-dialog.png` }); console.log('ACCOUNT:', (await page.locator('dialog[open]').innerText()).replace(/\n/g, ' | ')); }
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  console.log('dialog after Esc:', await page.locator('dialog[open]').count(), 'focus:', await page.evaluate(() => document.activeElement.textContent.trim().slice(0, 30)));
  await browser.close();
})();
