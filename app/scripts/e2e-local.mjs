/* global document */
/**
 * Phase 1 end to end on a local Hardhat node, through the real app (Zama SDK, cleartext transport) in Chromium.
 * Six Hardhat test accounts each get test USDC, shield, deposit and bet (hidden and public) on one market; time is
 * moved past close; the minimum check, settlement and claim run from the app's own buttons. The oracle's `resolve`
 * is a plain public call, sent here from the node's unlocked account #1.
 *
 *   node scripts/local-deploy.mjs http://127.0.0.1:8546 --seed      # fresh contracts + .env.local-node.local
 *   npx vite --port 5174 --strictPort --mode local-node              # the app on the local node
 *   node scripts/e2e-local.mjs [appUrl=http://localhost:5174] [rpc=http://127.0.0.1:8546] [marketId=3]
 */
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH ?? '/opt/node22/lib/node_modules/playwright');

const app = process.argv[2] ?? 'http://localhost:5174';
const rpcUrl = process.argv[3] ?? 'http://127.0.0.1:8546';
const MARKET = process.argv[4] ?? '3';
const FROM = process.argv[5] ?? 'start'; // start | resolve
const out = new URL('../screenshots/e2e/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });

const env = Object.fromEntries(
  readFileSync(new URL('../.env.local-node.local', import.meta.url), 'utf8')
    .split('\n')
    .filter((l) => l.includes('=') && !l.startsWith('#'))
    .map((l) => l.split('=')),
);
let rid = 0;
async function rpc(method, params = []) {
  const r = await fetch(rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++rid, method, params }) });
  const j = await r.json();
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result;
}

const BETS = [
  // [account index, side, hidden, amount]
  [2, 'Yes', true, '5'],
  [3, 'Yes', false, '5'],
  [4, 'Yes', true, '10'],
  [5, 'No', true, '5'],
  [6, 'No', false, '5'],
  [7, 'No', true, '10'],
];

const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s]`, ...a);
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text().slice(0, 300)}`));

async function as(i, path) {
  await page.goto(`${app}/`);
  await page.evaluate((n) => {
    localStorage.setItem('cubra.localAccount', String(n));
    localStorage.setItem('cubra.localAccount.on', '1');
  }, i);
  await page.goto(`${app}${path}`);
  await page.waitForLoadState('networkidle');
}

async function okline(scope, re, timeout = 60_000) {
  try {
    await scope.locator('.okline b', { hasText: re }).first().waitFor({ timeout });
  } catch (cause) {
    const shot = `${out}fail-${Date.now()}.png`;
    await page.screenshot({ path: shot, fullPage: true });
    const alerts = await page.locator('.okline, .hint, [role=alert]').allInnerTexts();
    throw new Error(`waiting for "${re}" failed (${shot})\n  on screen: ${alerts.join(' | ')}\n  ${errors.slice(-5).join('\n  ')}`, { cause });
  }
}

async function moneyStep(n, amount, label, done) {
  const step = page.locator('.mstep').nth(n);
  await step.locator('input').fill(amount);
  await step.getByRole('button', { name: label, exact: true }).click();
  await okline(step, done);
}

// 1. Fund and bet from six accounts.
for (const [i, side, hidden, amount] of FROM === 'start' ? BETS : []) {
  await as(i, '/money');
  await page.getByRole('button', { name: /Get 100 test USDC/ }).click();
  await okline(page, /Test USDC received/);
  await moneyStep(0, '50', 'Shield', /Shielded/);
  await moneyStep(1, '20', 'Deposit', /Deposited/);
  log(`account #${i}: minted 100 USDC, shielded 50, deposited 20`);

  await page.goto(`${app}/market/${MARKET}`);
  const t = page.locator('.ticket.desk');
  await t.getByRole('radio', { name: side }).click();
  const sw = t.getByRole('switch');
  if ((await sw.getAttribute('aria-checked')) === 'true' && !hidden) await sw.click();
  await t.locator('input').fill(amount);
  await t.getByRole('button', { name: 'Place sealed position' }).click();
  await okline(t, /Position sealed/);
  log(`account #${i}: bet ${amount} on ${side}, side ${hidden ? 'hidden' : 'public'}`);
  if (i === 2) await page.screenshot({ path: `${out}01-bet-placed.png`, fullPage: true });
}

async function keeper(label, done) {
  await page.goto(`${app}/market/${MARKET}`);
  const card = page.locator('.ticket.status');
  const before = await card.locator('h2').innerText();
  await card.getByRole('button', { name: label }).click();
  // Done when the card moves to the next phase, or the run shows its last step done; fail on an error line.
  await page.waitForFunction(
    (b) => {
      const c = document.querySelector('.ticket.status');
      if (!c) return false;
      if (c.querySelector('.hint')) return true;
      const busy = c.querySelector('[aria-busy=true]');
      const h = c.querySelector('h2')?.textContent;
      const steps = [...c.querySelectorAll('.steps .step')];
      return !busy && (h !== b || (steps.length > 0 && steps.every((x) => x.classList.contains('done'))));
    },
    before,
    { timeout: 90_000 },
  );
  const err = await card.locator('.hint').allInnerTexts();
  if (err.length) throw new Error(`${label}: ${err.join(' ')}`);
  log(`${label}: done${done ? `, ${done}` : ''} (now: ${await card.locator('h2').innerText()})`);
}

// 2. Decrypt own position (account #2): permit signature + user decryption.
if (FROM === 'start') {
await as(2, `/market/${MARKET}`);
await page.locator('.pos').getByRole('button', { name: 'Reveal' }).click();
await page.locator('.pos .revealed').first().waitFor({ timeout: 60_000 });
await page.waitForTimeout(900); // let the reveal animation settle
log(`account #2 position: ${(await page.locator('.pos').innerText()).replace(/\s+/g, ' ')}`);
await page.screenshot({ path: `${out}02-position-revealed.png`, fullPage: true });

// 3. Close the market: move the node's clock past closeTime.
await rpc('evm_increaseTime', [3 * 3600]);
await rpc('evm_mine');
log('node time moved 3 h past now (market closed)');

// 4. Keeper steps from the app (anyone can run them).
await keeper('Start the minimum check');
await keeper('Finish the minimum check', 'public decryption with proof of the one public bit');
}
await as(2, `/market/${MARKET}`);
log(`status: ${(await page.locator('.ticket.status').innerText()).replace(/\s+/g, ' ').slice(0, 160)}`);

// 5. Oracle (account #1) reports Yes: a public call, no encrypted input.
const { encodeFunctionData, parseAbi } = await import('viem');
const data = encodeFunctionData({ abi: parseAbi(['function resolve(uint256 id, bool outcome)']), functionName: 'resolve', args: [BigInt(MARKET), true] });
const status = await page.locator('.ticket.status h2').innerText();
if (/Waiting for the outcome/.test(status)) {
const tx = await rpc('eth_sendTransaction', [{ from: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8', to: env.VITE_ADDR_MARKETS, data }]);
const rec = await rpc('eth_getTransactionReceipt', [tx]);
log(`oracle resolved Yes (status ${rec?.status})`);
}

// 6. Settlement steps from the app until "Payouts open".
for (let k = 0; k < 10; k++) {
  await page.goto(`${app}/market/${MARKET}`);
  const title = await page.locator('.ticket.status h2').innerText();
  if (/Payouts open/.test(title)) break;
  await keeper('Run settlement steps', title);
}
await page.screenshot({ path: `${out}03-settled.png`, fullPage: true });

// 7. Claim and reveal the payout (account #2, a winner); then a loser (#5) claims an encrypted 0.
for (const i of [2, 5]) {
  await as(i, `/market/${MARKET}`);
  const claimBtn = page.locator('.pos').getByRole('button', { name: 'Claim payout' });
  if (await claimBtn.count()) {
    await claimBtn.click();
    await okline(page.locator('.pos'), /Payout claimed/);
    log(`account #${i}: claimed`);
    await page.reload();
  } else log(`account #${i}: already claimed`);
  await page.locator('.pos').getByRole('button', { name: 'Reveal' }).click();
  await page.locator('.pos .revealed').last().waitFor({ timeout: 60_000 });
  await page.waitForTimeout(900);
  log(`account #${i} after claim: ${(await page.locator('.pos').innerText()).replace(/\s+/g, ' ')}`);
  await page.screenshot({ path: `${out}04-claimed-${i}.png`, fullPage: true });
}

// 8. Portfolio for account #2: Cubra balance after the payout.
await as(2, '/portfolio');
await page.locator('.bal-card.main').getByRole('button', { name: 'Reveal' }).click();
await page.locator('.bal-card.main .revealed').first().waitFor({ timeout: 60_000 });
await page.waitForTimeout(900);
log(`account #2 Cubra balance: ${(await page.locator('.bal-card.main .amt-xl').innerText()).replace(/\s+/g, ' ')}`);
await page.screenshot({ path: `${out}05-portfolio.png`, fullPage: true });

log(errors.length ? `console errors:\n  ${errors.join('\n  ')}` : 'no console errors');
await browser.close();
