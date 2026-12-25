// Screenshots of every screen at 1440 px and 400 px (deviceScaleFactor 1), saved to app/screenshots/.
// Usage: start the app (npm run dev:demo), then: node scripts/shots.mjs [baseUrl] [only]
// Local node: SHOTS_LOCAL_ACCOUNT=2 node scripts/shots.mjs http://localhost:5174  (Hardhat account #2, files local-*.png)
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const PW = process.env.PLAYWRIGHT_PATH ?? '/opt/node22/lib/node_modules/playwright';
const { chromium } = require(PW);

const base = process.argv[2] ?? 'http://localhost:5174';
const only = process.argv[3];
const out = join(import.meta.dirname, '..', 'screenshots');
const LOCAL = process.env.SHOTS_LOCAL_ACCOUNT;
const prefix = LOCAL ? 'local-' : '';
mkdirSync(out, { recursive: true });

/** name, path, optional setup (runs after load), connect first? */
const SCREENS = [
  { name: 'markets', path: '/markets' },
  { name: 'markets-community', path: '/?tab=community' },
  { name: 'market-open', path: '/market/0', connect: true },
  { name: 'market-ticket', path: '/market/0?side=yes', connect: true },
  { name: 'market-settling', path: '/market/9', connect: true },
  { name: 'market-settled', path: '/market/10', connect: true },
  { name: 'market-proposed', path: '/market/15', connect: true },
  { name: 'market-disconnected', path: '/market/2' },
  // Settled below the minimum (H-02); the setup reveals the position, so the private refund line shows.
  {
    name: 'market-refund-minimum',
    path: '/market/11',
    connect: true,
    setup: async (page) => {
      await page.locator('.pos').getByRole('button', { name: 'Reveal' }).click();
      await page.locator('.pos-refund').waitFor({ timeout: 15_000 });
      await page.waitForTimeout(1300);
    },
  },
  { name: 'market-voided-timeout', path: '/market/17', connect: true },
  { name: 'market-challenged', path: '/market/16', connect: true },
  { name: 'portfolio', path: '/portfolio', connect: true },
  { name: 'money', path: '/money', connect: true },
  { name: 'create', path: '/create', connect: true },
  { name: 'resolve', path: '/resolve', connect: true },
  { name: 'team', path: '/team', connect: true },
  { name: 'verify', path: '/verify', connect: true },
  { name: 'not-found', path: '/nope' },
];

const browser = await chromium.launch();
for (const width of [1440, 400]) {
  const ctx = await browser.newContext({ viewport: { width, height: width === 400 ? 860 : 900 }, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error(`[pageerror] ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && console.error(`[console] ${m.text()}`));
  for (const s of SCREENS) {
    if (only && !s.name.startsWith(only)) continue;
    await page.goto(base + '/markets', { waitUntil: 'networkidle' });
    await page.evaluate(
      ([c, local]) => {
        if (local !== undefined) {
          localStorage.setItem('cubra.localAccount', local);
          if (c) localStorage.setItem('cubra.localAccount.on', '1');
          else localStorage.removeItem('cubra.localAccount.on');
        } else if (c) sessionStorage.setItem('cubra.demo.connected', '1');
        else sessionStorage.removeItem('cubra.demo.connected');
      },
      [!!s.connect, LOCAL],
    );
    await page.goto(base + s.path, { waitUntil: 'networkidle' });
    await page.waitForTimeout(700);
    if (s.setup) await s.setup(page);
    const file = join(out, `${prefix}${s.name}-${width}.png`);
    await page.screenshot({ path: file, fullPage: true });
    console.log(file);
  }
  await ctx.close();
}
await browser.close();
