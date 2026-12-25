/* global window, document, PopStateEvent */
// Phase 2 reveal screenshots (demo data), at 1440 px and 400 px, saved to app/screenshots/p2-*.png (git-ignored).
// Start the app with the flag on: VITE_PHASE2=on npx vite --mode demo --port 5174 --strictPort
// then: node scripts/shots-phase2.mjs [baseUrl]
// The profile lives in memory, so screens after "open" are reached by client-side navigation, never a reload.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const PW = process.env.PLAYWRIGHT_PATH ?? '/opt/node22/lib/node_modules/playwright';
const { chromium } = require(PW);

const base = process.argv[2] ?? 'http://localhost:5174';
const out = join(import.meta.dirname, '..', 'screenshots');
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
for (const width of [1440, 400]) {
  const ctx = await browser.newContext({ viewport: { width, height: width === 400 ? 860 : 900 }, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(20_000);
  page.on('pageerror', (e) => console.error(`[pageerror] ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && console.error(`[console] ${m.text()}`));
  const shot = async (name) => {
    await page.evaluate(() => window.scrollTo(0, 0)); // a sticky header would otherwise land mid-page in a full-page shot
    await page.waitForTimeout(700);
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    if (sw > width) {
      console.error(`OVERFLOW ${name} at ${width}: page is ${sw} px wide`);
      process.exitCode = 1;
    }
    const file = join(out, `p2-${name}-${width}.png`);
    await page.screenshot({ path: file, fullPage: true });
    console.log(file);
  };
  const nav = async (path) => {
    await page.evaluate((p) => {
      window.history.pushState({}, '', p);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, path);
    await page.waitForTimeout(500);
  };
  const step = (title) => page.locator('.mstep').filter({ has: page.getByRole('heading', { name: title }) });

  await page.goto(base + '/markets');
  await page.evaluate(() => {
    sessionStorage.clear();
    localStorage.clear();
    sessionStorage.setItem('cubra.demo.connected', '1');
  });
  await page.goto(base + '/money', { waitUntil: 'networkidle' });
  await shot('money-locked');
  await page.getByRole('button', { name: 'Open your private profile' }).click();
  await page.locator('.prof.on').waitFor();
  await shot('money-profile');

  // A deposit into round #12, closed and claimed; a withdrawal to a one-time address, closed and paid out.
  await step('Deposit into a round').getByRole('textbox').fill('200');
  await step('Deposit into a round').getByRole('button', { name: 'Deposit', exact: true }).click();
  await step('Deposit into a round').getByText('Deposited.').waitFor();
  await shot('money-deposited');
  const r12 = step('Claim from the round').locator('.round').filter({ hasText: 'Round #12' });
  await r12.getByRole('button', { name: 'Close round' }).click();
  await step('Claim from the round').locator('.claim-all').waitFor();
  await shot('money-claim-all');
  await step('Claim from the round').locator('.claim-all').getByRole('button', { name: 'Claim', exact: true }).click();
  await r12.getByText('Claimed', { exact: true }).waitFor();
  await page.locator('.node-p').getByRole('button', { name: 'Reveal' }).click();
  await page.locator('.node-p .revealed, .node-p').getByText('1,450.00').waitFor();
  const wd = step('Withdraw into a round');
  await wd.getByRole('textbox').first().fill('200');
  await shot('money-warn-exact');
  await wd.getByRole('textbox').first().fill('120');
  await wd.getByRole('button', { name: 'Withdraw', exact: true }).click();
  await wd.getByText('Filed.').waitFor();
  const r7 = step('Pay out').locator('.round').filter({ hasText: 'Round #7' });
  await r7.getByRole('button', { name: 'Close round' }).click();
  await r7.getByRole('button', { name: 'Pay out', exact: true }).click();
  await r7.getByRole('button', { name: 'Export key' }).waitFor();
  await shot('money-done');

  await nav('/market/0?side=yes');
  await page.locator('#amt-d, #amt-s').first().fill('25').catch(() => undefined);
  await shot('market-ticket');
  await nav('/portfolio');
  await shot('portfolio');
  await nav('/verify');
  await page.getByRole('button', { name: 'Check the latest rounds' }).click();
  await page.locator('#rounds pre').getByText('RESULT').waitFor();
  await shot('verify');
  await ctx.close();
}
await browser.close();
