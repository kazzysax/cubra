const { chromium } = require('/opt/node22/lib/node_modules/playwright');
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } }); const p = await ctx.newPage();
  await p.goto('http://127.0.0.1:4179/', { waitUntil: 'networkidle' }); await p.waitForTimeout(800);
  await p.keyboard.press('End'); await p.waitForTimeout(2500);
  console.log('after End+2.5s:', await p.evaluate(() => [...document.querySelectorAll('h2')].map((h) => { let op = 1; for (let e = h; e; e = e.parentElement) op *= +getComputedStyle(e).opacity; const r = h.getBoundingClientRect(); return `${h.innerText.slice(0, 22)} op=${op.toFixed(2)} inView=${r.top < innerHeight && r.bottom > 0}`; }).join('\n')));
  console.log('reveal classes:', await p.evaluate(() => [...new Set([...document.querySelectorAll('[class*=reveal],[class*=rv],[data-reveal]')].map((e) => e.className))].slice(0, 5)));
  // keyboard focus walk on landing
  await p.goto('http://127.0.0.1:4179/', { waitUntil: 'networkidle' }); await p.waitForTimeout(600);
  const stops = [];
  for (let i = 0; i < 40; i++) { await p.keyboard.press('Tab'); stops.push(await p.evaluate(() => { const a = document.activeElement; const cs = getComputedStyle(a); return `${a.tagName}:${(a.innerText || a.getAttribute('aria-label') || '').trim().slice(0, 22)} [${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}${cs.boxShadow !== 'none' ? ' shadow' : ''}]`; })); }
  console.log(stops.join('\n'));
  await b.close();
})();
