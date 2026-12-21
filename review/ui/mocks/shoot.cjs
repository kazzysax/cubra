// Screenshots of the reference mocks at deviceScaleFactor 2.
// Usage: node review/ui/mocks/shoot.cjs [name ...]   (Playwright from the global install or NODE_PATH)
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node22/lib/node_modules/playwright'); }
const path = require('path');
const dir = __dirname, out = path.join(dir, 'shots');
const jobs = [
  ['markets-1440', 'markets.html', 1440, 900, { full: true }],
  ['markets-400', 'markets.html', 400, 860, { full: true }],
  ['market-1440', 'market.html', 1440, 900, { full: true }],
  ['market-400', 'market.html', 400, 860, { full: true }],
  ['market-400-fold', 'market.html', 400, 860, { full: false }],
  ['markets-400-fold', 'markets.html', 400, 860, { full: false }],
  ['market-400-ticket', 'market.html#ticket', 400, 860, { full: false }],
  ['portfolio-1440', 'portfolio.html', 1440, 900, { full: true }],
  ['portfolio-400', 'portfolio.html', 400, 860, { full: true }],
  ['states-1440', 'states.html', 1440, 900, { full: true }],
  ['market-1440-hover-focus', 'markets.html', 1440, 900, { full: false, hover: true }],
];
const only = process.argv.slice(2);
(async () => {
  const b = await pw.chromium.launch();
  for (const [name, file, w, h, o] of jobs) {
    if (only.length && !only.some((n) => name.startsWith(n))) continue;
    const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: w < 600, isMobile: w < 600 });
    await p.goto('file://' + path.join(dir, file), { waitUntil: 'load' });
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(700);
    if (o.hover) {
      await p.mouse.move(600, 200);
      const cards = await p.$$('.mcard');
      await cards[1].hover();
      await p.keyboard.press('Tab');
      await p.evaluate(() => { const a = document.querySelectorAll('.mc-q a')[2]; a.focus(); });
      await p.evaluate(() => window.scrollTo(0, 360));
      await p.waitForTimeout(400);
    }
    if (o.full && w < 900) await p.addStyleTag({ content: 'body{position:relative}.tabbar,.actbar{position:absolute!important}' });
    await p.screenshot({ path: path.join(out, name + '.png'), fullPage: o.full });
    console.log('shot', name);
    await p.close();
  }
  await b.close();
})();
