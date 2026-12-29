/* global document, scrollTo */
// Screenshots of the design v2 pages: every landing section, the design and token pages, and markets v3, at 1440 and
// 400 px wide. Run against a dev server or preview: node scripts/shots-site.mjs http://127.0.0.1:5174
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT ?? '/opt/node22/lib/node_modules/playwright');
const base = process.argv[2] ?? 'http://127.0.0.1:5174';
const out = new URL('../screenshots/design-v2/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
const thirdParty = [];
for (const width of [1440, 400]) {
  const page = await browser.newPage({ viewport: { width, height: width > 600 ? 900 : 860 }, deviceScaleFactor: width > 600 ? 1 : 2 });
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!['127.0.0.1', 'localhost'].includes(u.hostname) && !u.protocol.startsWith('data')) thirdParty.push(r.url());
  });
  const settle = async () => {
    // Scroll through so every section's reveal runs, then back to the top.
    const h = await page.evaluate(() => document.body.scrollHeight);
    for (let y = 0; y < h; y += 400) {
      await page.evaluate((v) => scrollTo(0, v), y);
      await page.waitForTimeout(60);
    }
    // Lazy images don't paint in a full-page capture until scrolled to (CRITIQUE-02 m8): load them all first.
    await page.evaluate(async () => {
      const imgs = [...document.images];
      imgs.forEach((i) => (i.loading = 'eager'));
      await Promise.all(imgs.map((i) => (i.complete ? null : new Promise((r) => i.addEventListener('load', r, { once: true })))));
    });
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForTimeout(900);
  };
  const tag = width > 600 ? '1440' : '400';

  await page.goto(`${base}/`, { waitUntil: 'networkidle' });
  await settle();
  await page.screenshot({ path: `${out}landing-full-${tag}.png`, fullPage: true });
  const sections = [
    ['01-announce-nav', '.s-announce'],
    ['03-hero', '.s-hero'],
    ['04-built-with', '.s-built'],
    ['05-public-vs-sealed', 'section[aria-labelledby=h-vs]'],
    ['06-demo', 'section[aria-labelledby=h-demo]'],
    ['07-how', '#how'],
    ['08-markets', 'section[aria-labelledby=h-mk]'],
    ['09-verify', 'section[aria-labelledby=h-ver]'],
    ['10-who', 'section[aria-labelledby=h-who]'],
    ['11-faq', '#faq'],
    ['12-exhibits', '.s-exs'],
    ['13-closing-footer', '.s-foot'],
  ];
  for (const [name, sel] of sections) {
    const el = page.locator(sel).first();
    await el.scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    if (name === '01-announce-nav') {
      await page.evaluate(() => scrollTo(0, 0));
      await page.screenshot({ path: `${out}landing-${name}-${tag}.png`, clip: { x: 0, y: 0, width, height: 130 } });
    } else await el.screenshot({ path: `${out}landing-${name}-${tag}.png` });
  }
  // The demo toggle, public view with the side hidden, then shown.
  await page.getByRole('button', { name: 'What the public sees' }).click();
  await page.locator('section[aria-labelledby=h-demo]').screenshot({ path: `${out}landing-06-demo-public-${tag}.png` });
  await page.getByText('Show my side').click();
  await page.locator('section[aria-labelledby=h-demo]').screenshot({ path: `${out}landing-06-demo-public-shown-${tag}.png` });
  if (width < 600) {
    await page.evaluate(() => scrollTo(0, 0));
    await page.getByRole('button', { name: 'Open menu' }).click();
    await page.screenshot({ path: `${out}landing-02-menu-${tag}.png` });
  }

  for (const p of ['brand', 'token']) {
    await page.goto(`${base}/${p}`, { waitUntil: 'networkidle' });
    await settle();
    await page.screenshot({ path: `${out}${p}-full-${tag}.png`, fullPage: true });
    await page.screenshot({ path: `${out}${p}-top-${tag}.png` });
  }

  await page.goto(`${base}/markets`, { waitUntil: 'networkidle' });
  await settle();
  await page.screenshot({ path: `${out}markets-${tag}.png` });
  await page.screenshot({ path: `${out}markets-full-${tag}.png`, fullPage: true });
  const card = page.locator('.mcard').first();
  await card.hover();
  await page.waitForTimeout(700);
  await card.screenshot({ path: `${out}markets-card-hover-${tag}.png` });
  await page.close();
}
await browser.close();
console.log(thirdParty.length ? `THIRD-PARTY REQUESTS:\n${[...new Set(thirdParty)].join('\n')}` : 'no third-party requests');
console.log(`screenshots in ${out}`);
