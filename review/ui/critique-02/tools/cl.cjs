const { chromium } = require('/opt/node22/lib/node_modules/playwright');
(async () => { const b = await chromium.launch();
  for (const w of [400, 1440]) { const p = await b.newPage({ viewport: { width: w, height: 900 } });
  await p.goto('http://127.0.0.1:4179/', { waitUntil: 'networkidle' });
  const h = p.locator('h2', { hasText: 'Your position' }); await h.scrollIntoViewIfNeeded(); await p.waitForTimeout(1500);
  const box = await h.evaluate(e => { const c = e.closest('section') || e.parentElement; const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
  await p.screenshot({ path: `closing-${w}.png`, clip: { x: 0, y: Math.max(0, box.y), width: w, height: Math.min(700, box.height) } });
  await p.close(); }
  await b.close(); })();
