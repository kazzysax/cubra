const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const base = 'http://127.0.0.1:5199';
const out = process.argv[2];
const mid = process.env.MID ?? '4';
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const t00 = Date.now();
  const reqs = [];
  page.on('request', (r) => { const u = r.url(); if (u.includes('/assets/') || u.includes('8550')) reqs.push([Date.now() - t00, u.replace(base, '').slice(0, 90), r.method()]); });
  page.on('pageerror', (e) => console.error(`[pageerror] ${e.message}`));
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && console.error(`[console.${m.type()}] ${m.text().slice(0, 300)}`));
  await page.goto(base + '/', { waitUntil: 'networkidle' });
  await page.evaluate(() => { localStorage.setItem('cubra.localAccount', '2'); localStorage.setItem('cubra.localAccount.on', '1'); });
  await page.goto(base + '/market/' + mid, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  const tk = page.locator('aside.mp-side');
  // keyboard walk
  const stops = [];
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press('Tab');
    const d = await page.evaluate(() => { const a = document.activeElement; if (!a) return null; const cs = getComputedStyle(a); const r = a.getBoundingClientRect();
      return { tag: a.tagName, role: a.getAttribute('role'), txt: (a.getAttribute('aria-label') || a.textContent || a.id || '').trim().slice(0, 40), outline: cs.outlineStyle + ' ' + cs.outlineWidth + ' ' + cs.outlineColor, box: [r.x|0, r.y|0, r.width|0, r.height|0] }; });
    stops.push(d);
    if (d && d.role === 'radio') { await page.screenshot({ path: `${out}/kb-radio.png`, clip: { x: d.box[0] - 30, y: d.box[1] - 40, width: 420, height: 160 } }); break; }
  }
  console.log('TAB STOPS'); stops.forEach((s, i) => console.log(i + 1, JSON.stringify(s)));
  await page.keyboard.press('ArrowRight');
  console.log('after ArrowRight:', await page.evaluate(() => [...document.querySelectorAll('[role=radio]')].map((b) => b.textContent + '=' + b.getAttribute('aria-checked')).join(' ') + ' focus=' + document.activeElement.textContent));
  await page.keyboard.press('ArrowLeft');
  console.log('after ArrowLeft:', await page.evaluate(() => [...document.querySelectorAll('[role=radio]')].map((b) => b.textContent + '=' + b.getAttribute('aria-checked')).join(' ')));
  await page.keyboard.press('Tab');
  await tk.screenshot({ path: `${out}/kb-switch.png` });
  console.log('focus now', await page.evaluate(() => document.activeElement.getAttribute('role') + ' ' + document.activeElement.getAttribute('aria-checked')));
  await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  await tk.screenshot({ path: `${out}/ticket-public.png` });
  await page.keyboard.press('Space');
  await page.locator('#amt-d').fill('5');
  await page.locator('#amt-d').focus();
  await page.waitForTimeout(300);
  await tk.screenshot({ path: `${out}/ticket-ready.png` });
  // over-balance and invalid
  await page.locator('#amt-d').fill('0.5');
  await page.waitForTimeout(200);
  await tk.screenshot({ path: `${out}/ticket-under.png` });
  await page.locator('#amt-d').fill('5');
  // hover gold
  const gold = page.locator('aside.mp-side .btn-gold');
  await gold.hover(); await page.waitForTimeout(250);
  await tk.screenshot({ path: `${out}/ticket-gold-hover.png` });
  // place
  const tClick = Date.now();
  await gold.click();
  const labels = [];
  for (const ms of [60, 200, 350, 600, 900, 1500]) {
    await page.waitForTimeout(ms - (Date.now() - tClick) > 0 ? ms - (Date.now() - tClick) : 0);
    labels.push([Date.now() - tClick, await page.locator('aside.mp-side').innerText().then((t) => t.split('\n').slice(0, 14).join(' | '))]);
    await tk.screenshot({ path: `${out}/seal-${ms}.png` });
  }
  // wait for done
  let done = false;
  for (let i = 0; i < 120 && !done; i++) {
    await page.waitForTimeout(250);
    const t = await tk.innerText();
    if (/Place another|placed|Try again|wasn/.test(t)) { done = true; labels.push([Date.now() - tClick, t.split('\n').slice(0, 20).join(' | ')]); }
  }
  console.log('SEAL TIMELINE'); labels.forEach((l) => console.log(l[0] + 'ms', l[1]));
  await tk.screenshot({ path: `${out}/ticket-done.png` });
  await page.screenshot({ path: `${out}/market-after-bet.png`, fullPage: true });
  console.log('REQUESTS (assets + rpc count)');
  const assets = reqs.filter((r) => r[1].includes('/assets/'));
  assets.forEach((r) => console.log(r[0], r[1]));
  console.log('rpc calls', reqs.filter((r) => r[1].includes('8550')).length);
  await browser.close();
})();
