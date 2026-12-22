const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const base = 'http://127.0.0.1:5199';
(async () => {
  const browser = await chromium.launch();
  for (const [name, p, cpu] of [['fast-4g', { d: 9e6 / 8, u: 1.5e6 / 8, l: 60 }, 4], ['slow-4g', { d: 1.6e6 / 8, u: 0.75e6 / 8, l: 150 }, 4]]) {
    const ctx = await browser.newContext({ viewport: { width: 400, height: 860 }, isMobile: true });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable'); await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await cdp.send('Network.emulateNetworkConditions', { offline: false, downloadThroughput: p.d, uploadThroughput: p.u, latency: p.l });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
    const t0 = Date.now(); const ev = [];
    page.on('requestfinished', (r) => { const u = r.url(); if (/ZamaBridge|index-.*\.js|\.css|figtree-latin-300/.test(u)) ev.push(`${Date.now() - t0}ms done ${u.split('/').pop().slice(0, 30)}`); });
    await page.addInitScript(() => { window.__lcp = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true }); });
    await page.goto(base + '/', { waitUntil: 'load' });
    await page.waitForTimeout(6000);
    const m = await page.evaluate(() => ({ fcp: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime || 0), lcp: Math.round(window.__lcp), cards: document.querySelectorAll('.mcard').length, cls: 0 }));
    console.log(name, 'cpu x' + cpu, JSON.stringify(m)); ev.forEach((e) => console.log('   ', e));
    await ctx.close();
  }
  await browser.close();
})();
