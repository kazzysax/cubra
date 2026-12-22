const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const base = 'http://127.0.0.1:5199';
const out = process.argv[2]; const mid = process.env.MID ?? '5';
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error(`[pageerror] ${e.message}`));
  await page.goto(base + '/', { waitUntil: 'networkidle' });
  await page.evaluate(() => { localStorage.setItem('cubra.localAccount', '3'); localStorage.setItem('cubra.localAccount.on', '1'); });
  await page.goto(base + '/market/' + mid, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await page.getByRole('radio', { name: 'No' }).click();
  await page.locator('#amt-d').fill('1250');
  await page.evaluate(() => {
    window.__f = []; const t0 = performance.now(); const tk = document.querySelector('aside.mp-side');
    const rec = () => { const s = tk.querySelector('.seal-in'); const g = tk.querySelector('.btn-gold'); const st = [...tk.querySelectorAll('.steps li, .step')].map((l) => l.textContent.trim().slice(0, 30)).join(' / ');
      const line = `${(performance.now() - t0) | 0}ms seal=[${s ? s.textContent : '-'}] gold=[${g ? g.textContent : '-'}] steps=[${st}] title=[${(tk.querySelector('.okline b')||{}).textContent||''}]`;
      if (window.__f.length === 0 || window.__f[window.__f.length - 1].replace(/^\d+ms/, '') !== line.replace(/^\d+ms/, '')) window.__f.push(line);
      if (performance.now() - t0 < 4000) requestAnimationFrame(rec); };
    window.__go = () => { requestAnimationFrame(rec); };
  });
  const cdp = await ctx.newCDPSession(page);
  await page.evaluate(() => window.__go());
  await page.locator('aside.mp-side .btn-gold').click();
  // fast viewport clips
  const box = await page.locator('aside.mp-side').boundingBox();
  for (let i = 0; i < 8; i++) { await page.screenshot({ path: `${out}/sealf-${i}.png`, clip: { x: box.x, y: box.y + 120, width: box.width, height: 260 } }); }
  await page.waitForTimeout(3500);
  const f = await page.evaluate(() => window.__f);
  f.forEach((l) => console.log(l));
  await browser.close();
})();
