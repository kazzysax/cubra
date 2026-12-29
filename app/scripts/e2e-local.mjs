/* global document */
/**
 * Phase 1 end to end on a local Hardhat node, through the real app (Zama SDK, cleartext transport) in Chromium.
 * Six Hardhat test accounts each get test USDC, shield, deposit and bet (hidden and public); time is moved past
 * close (close needs no transaction); settlement and claims run from the app's own buttons. The oracle's `resolve`
 * is a plain public call, sent here from the node's unlocked account #1. Markets (seeded by local-deploy --seed):
 * - A (#2): six bettors, 3 a side, so the minimum is met: payouts.
 * - B (#3): one bettor a side, below the minimum (H-02). It resolves and settles like any market and looks the same
 *   to everyone; each claim pays back the exact stake, and only a bettor who has claimed sees, privately,
 *   "Refunded: this market didn't reach 3 bettors on each side".
 * - C (#1): resolved and never settled; 31 days later "Cancel with refunds" voids it (settlement timeout).
 * Also covered: the keeper's claimFor (sent here from account #8, as the keeper service would): "Paid to your Cubra
 * balance", no Claim button, and a claimFor that lands while the Claim button is on screen (no transaction sent);
 * the Verify page's live checks (vault binding C-01, nothing publicly decryptable, the minimum bit's ACL); and a bet
 * right after a market is created (L-02: betting opens one block later).
 *
 *   node scripts/local-deploy.mjs http://127.0.0.1:8546 --seed      # fresh contracts + .env.local-node.local
 *   npx vite --port 5174 --strictPort --mode local-node              # the app on the local node
 *   node scripts/e2e-local.mjs [appUrl=http://localhost:5174] [rpc=http://127.0.0.1:8546] [marketA=2]
 */
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH ?? '/opt/node22/lib/node_modules/playwright');

const app = process.argv[2] ?? 'http://localhost:5174';
const rpcUrl = process.argv[3] ?? 'http://127.0.0.1:8546';
const MARKET = process.argv[4] ?? '2'; // A: the minimum is met
const MARKET_B = String(Number(MARKET) + 1); // B: below the minimum, refunds through the normal claim
const MARKET_C = String(Number(MARKET) - 1); // C: resolved, never settled, cancelled by the settlement timeout
const SEEDED = 7; // local-deploy --seed: imported #0-#3, community #4-#6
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
  await page.goto(`${app}/markets`);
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

async function bet(market, side, hidden, amount) {
  await page.goto(`${app}/market/${market}`);
  const t = page.locator('.ticket.desk');
  await t.getByRole('radio', { name: side }).click();
  const sw = t.getByRole('switch');
  if ((await sw.getAttribute('aria-checked')) === 'true' && !hidden) await sw.click();
  await t.locator('input').fill(amount);
  await t.getByRole('button', { name: 'Place sealed position' }).click();
  await okline(t, /Position sealed/);
}

const KEEPER = '0x23618e81E3f5cdF7f54C3d65f7FBc0aBf5B21E8f'; // Hardhat account #8, unlocked on the node
const claimForData = async (id, account) => {
  const { encodeFunctionData, parseAbi } = await import('viem');
  return encodeFunctionData({ abi: parseAbi(['function claimFor(uint256 id, address account)']), functionName: 'claimFor', args: [BigInt(id), account] });
};
const ACCOUNTS = await rpc('eth_accounts');
async function keeperClaimFor(id, i) {
  const tx = await rpc('eth_sendTransaction', [{ from: KEEPER, to: env.VITE_ADDR_MARKETS, data: await claimForData(id, ACCOUNTS[i]) }]);
  const rec = await rpc('eth_getTransactionReceipt', [tx]);
  log(`keeper (#8) claimFor(market ${id}, account #${i}): status ${rec?.status}`);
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
  if (i === 2) {
    // CHALLENGE M-01: a market with few wallets says so in the ticket.
    await t.locator('.hint.few', { hasText: /Few wallets have bet here so far/ }).waitFor({ timeout: 20_000 });
    log('few-bettors note shown in the ticket');
  }
  if (i === 7) {
    // CRITIQUE-01 M4: leave the page right after placing; the toast region must carry the result.
    await page.waitForFunction(() => {
      const b = document.querySelector('.ticket.desk .btn-gold');
      return b && !b.disabled && b.textContent.includes('Place sealed position');
    });
    await page.evaluate(() => {
      document.querySelector('.ticket.desk .btn-gold')?.click();
      document.querySelector('.nav a[href="/markets"]')?.click();
    });
    const toast = page.locator('.toasts .toast', { hasText: /Position sealed/ });
    await toast.waitFor({ timeout: 60_000 });
    await page.screenshot({ path: `${out}01b-toast-after-leaving.png` });
    await toast.waitFor({ state: 'detached', timeout: 15_000 });
    log(`account #${i}: bet ${amount} on ${side} placed after leaving the page; toast shown, then dismissed itself`);
  } else {
    await t.getByRole('button', { name: 'Place sealed position' }).click();
    await okline(t, /Position sealed/);
    log(`account #${i}: bet ${amount} on ${side}, side ${hidden ? 'hidden' : 'public'}`);
    if (i === 2) await page.screenshot({ path: `${out}01-bet-placed.png`, fullPage: true });
  }
  // B gets one bettor on each side (below the minimum); C two small bets.
  for (const [mk, who, amt] of [
    [MARKET_B, 2, '2'],
    [MARKET_B, 5, '3'],
    [MARKET_C, 2, '1'],
    [MARKET_C, 6, '1'],
  ]) {
    if (who !== i) continue;
    await bet(mk, side, true, amt);
    log(`account #${i}: bet ${amt} on ${side} in market ${mk}, side hidden`);
  }
}

async function keeper(label, done, market = MARKET) {
  await page.goto(`${app}/market/${market}`);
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

// 4. Close needs no transaction (H-02): the contract itself reports the market as waiting for the outcome, and
// nothing about the minimum shows anywhere.
for (const mk of [MARKET, MARKET_B]) {
  await as(2, `/market/${mk}`);
  await page.locator('.ticket.status h2', { hasText: 'Waiting for the outcome' }).waitFor({ timeout: 20_000 });
  const tl = await page.locator('.tl').innerText();
  if (/minimum/i.test(tl)) throw new Error(`market ${mk}: the timeline still mentions the minimum: ${tl}`);
  const body = await page.locator('main').innerText();
  if (/Minimum met|Minimum not met|minimum check/i.test(body)) throw new Error(`market ${mk}: a public minimum line is shown`);
  log(`market ${mk} after close, no transaction: ${(await page.locator('.ticket.status').innerText()).replace(/\s+/g, ' ').slice(0, 120)}`);
}
}

// 5. Oracle (account #1) reports Yes: a public call, no encrypted input.
const { encodeFunctionData, parseAbi } = await import('viem');
for (const mk of [MARKET, MARKET_B, MARKET_C]) {
  await page.goto(`${app}/market/${mk}`);
  const status = await page.locator('.ticket.status h2').innerText();
  if (!/Waiting for the outcome/.test(status)) continue;
  const data = encodeFunctionData({ abi: parseAbi(['function resolve(uint256 id, bool outcome)']), functionName: 'resolve', args: [BigInt(mk), true] });
  const tx = await rpc('eth_sendTransaction', [{ from: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8', to: env.VITE_ADDR_MARKETS, data }]);
  const rec = await rpc('eth_getTransactionReceipt', [tx]);
  log(`oracle resolved market ${mk} Yes (status ${rec?.status})`);
}

// 6. Settlement steps from the app until "Payouts open", for A and for B (every market settles, met or not).
for (const mk of [MARKET, MARKET_B]) {
  for (let k = 0; k < 10; k++) {
    await page.goto(`${app}/market/${mk}`);
    const title = await page.locator('.ticket.status h2').innerText();
    if (/Payouts open/.test(title)) break;
    await keeper('Run settlement steps', `market ${mk}: ${title}`, mk);
  }
}
await page.goto(`${app}/market/${MARKET}`);
await page.screenshot({ path: `${out}03-settled.png`, fullPage: true });
// B looks like any settled market: same card, nothing about the minimum.
const cardOf = async (mk) => {
  await page.goto(`${app}/market/${mk}`);
  await page.locator('.ticket.status h2', { hasText: 'Payouts open' }).waitFor({ timeout: 20_000 });
  return (await page.locator('.ticket.status').innerText()).replace(/\s+/g, ' ').replace(/Resolved (Yes|No)/, 'Resolved X');
};
const [cardA, cardB] = [await cardOf(MARKET), await cardOf(MARKET_B)];
if (cardA !== cardB) throw new Error(`settled cards differ between a met and a below-minimum market:\n  A: ${cardA}\n  B: ${cardB}`);
log(`market ${MARKET_B} (below the minimum) settled; its public status card is the same as market ${MARKET}'s`);

// 6b. The keeper pays a winner (#4) with claimFor: the position says so, with no Claim button, and reveals.
await keeperClaimFor(MARKET, 4);
await as(4, `/market/${MARKET}`);
await page.locator('.pos .pos-note', { hasText: /Paid to your Cubra balance/ }).waitFor({ timeout: 20_000 });
if (await page.locator('.pos').getByRole('button', { name: /Claim/ }).count()) throw new Error('claimed by the keeper, but a Claim button is shown');
await page.screenshot({ path: `${out}03b-paid-by-keeper.png`, fullPage: true });
await page.locator('.pos').getByRole('button', { name: 'Reveal' }).click();
await page.locator('.pos .revealed').last().waitFor({ timeout: 60_000 });
await page.locator('.pos').getByRole('button', { name: 'Hide' }).waitFor({ timeout: 20_000 });
await page.waitForTimeout(900);
log(`account #4 (paid by the keeper): ${(await page.locator('.pos').innerText()).replace(/\s+/g, ' ')}`);

// 6c. The keeper's claimFor lands while #3's Claim button is on screen: the click sends nothing and says so.
await as(3, `/market/${MARKET}`);
const btn3 = page.locator('.pos').getByRole('button', { name: 'Claim payout' });
await btn3.waitFor({ timeout: 20_000 });
await keeperClaimFor(MARKET, 3);
const nonce3 = await rpc('eth_getTransactionCount', [ACCOUNTS[3], 'latest']);
await btn3.click();
await okline(page.locator('.pos'), /Paid to your Cubra balance/);
const said = await page.locator('.pos .okline').innerText();
if (!/claimed for you first/.test(said)) throw new Error(`expected the already-paid note, got: ${said}`);
if ((await rpc('eth_getTransactionCount', [ACCOUNTS[3], 'latest'])) !== nonce3) throw new Error('a transaction was sent for an already-claimed position');
log(`account #3: Claim clicked after the keeper paid it: "${said.replace(/\s+/g, ' ')}", no transaction sent`);
await page.screenshot({ path: `${out}03c-claim-after-keeper.png`, fullPage: true });

// 7. Claim and reveal the payout (account #2, a winner); then a loser (#5) claims an encrypted 0.
for (const i of [2, 5]) {
  await as(i, `/market/${MARKET}`);
  const claimBtn = page.locator('.pos').getByRole('button', { name: 'Claim payout' });
  if (await claimBtn.count()) {
    await claimBtn.click();
    await okline(page.locator('.pos'), /Paid to your Cubra balance/);
    log(`account #${i}: claimed`);
    await page.reload();
  } else log(`account #${i}: already claimed`);
  await page.locator('.pos').getByRole('button', { name: 'Reveal' }).click();
  await page.locator('.pos .revealed').last().waitFor({ timeout: 60_000 });
  await page.waitForTimeout(900);
  // Everything revealed in one go, the sealed minimum bit included (it stays private: nothing is shown for it here).
  await page.locator('.pos').getByRole('button', { name: 'Hide' }).waitFor({ timeout: 20_000 });
  log(`account #${i} after claim: ${(await page.locator('.pos').innerText()).replace(/\s+/g, ' ')}`);
  if (await page.locator('.pos-refund').count()) throw new Error(`account #${i}: a refund note in a market that met the minimum`);
  await page.screenshot({ path: `${out}04-claimed-${i}.png`, fullPage: true });
}

// 7b. Market B, below the minimum: #2 claims, #5 is paid by the keeper. After the claim each can decrypt the sealed
// "minimum met" bit (only their own access) and sees, privately, the refund line with their exact stake.
await keeperClaimFor(MARKET_B, 5);
for (const [i, stake] of [
  [2, '2.00'],
  [5, '3.00'],
]) {
  await as(i, `/market/${MARKET_B}`);
  const claimBtn = page.locator('.pos').getByRole('button', { name: 'Claim payout' });
  if (await claimBtn.count()) {
    await claimBtn.click();
    await okline(page.locator('.pos'), /Paid to your Cubra balance/);
    log(`account #${i}: claimed in market ${MARKET_B}`);
    await page.reload();
  } else log(`account #${i}: already paid in market ${MARKET_B} (keeper)`);
  await page.locator('.pos').getByRole('button', { name: 'Reveal' }).click();
  await page.locator('.pos-refund', { hasText: 'Refunded: this market didn’t reach 3 bettors on each side.' }).waitFor({ timeout: 60_000 });
  await page.locator('.pos').getByRole('button', { name: 'Hide' }).waitFor({ timeout: 20_000 });
  await page.waitForTimeout(900);
  const pos = (await page.locator('.pos').innerText()).replace(/\s+/g, ' ');
  if (!pos.includes(`Refund ${stake}`)) throw new Error(`account #${i}: expected "Refund ${stake}", got: ${pos}`);
  log(`account #${i} in market ${MARKET_B}: ${pos}`);
  if (i === 2) await page.screenshot({ path: `${out}04b-refund-minimum-${i}.png`, fullPage: true });
}
// Someone without a claim there (#3) sees nothing about it.
await as(3, `/market/${MARKET_B}`);
await page.locator('.ticket.status h2', { hasText: 'Payouts open' }).waitFor({ timeout: 20_000 });
if (/didn’t reach|Refunded:/.test(await page.locator('main').innerText())) throw new Error('the refund line is visible to an account that did not claim');
log(`account #3 (no position in market ${MARKET_B}): no refund line, nothing about the minimum`);

// 8. Portfolio for account #2: Cubra balance after the payout.
await as(2, '/portfolio');
await page.locator('.bal-card.main').getByRole('button', { name: 'Reveal' }).click();
await page.locator('.bal-card.main .revealed').first().waitFor({ timeout: 60_000 });
await page.waitForTimeout(900);
log(`account #2 Cubra balance: ${(await page.locator('.bal-card.main .amt-xl').innerText()).replace(/\s+/g, ' ')}`);
await page.getByRole('tab', { name: /Settled/ }).click();
const rowB = page.locator('tbody tr', { has: page.locator(`a[href="/market/${MARKET_B}"]`) });
if (await rowB.getByRole('button', { name: 'Reveal' }).count()) await rowB.getByRole('button', { name: 'Reveal' }).click();
await rowB.locator('td[data-k="Status"]', { hasText: 'Refunded: minimum not met' }).waitFor({ timeout: 60_000 });
await page.waitForTimeout(1200); // let the reveal animation settle
log(`portfolio row, market ${MARKET_B}: ${(await rowB.innerText()).replace(/\s+/g, ' ')}`);
await page.screenshot({ path: `${out}05-portfolio.png`, fullPage: true });

// 9. Settlement timeout (H-01): market C was resolved and never settled. 31 days later anyone can cancel it.
await rpc('evm_increaseTime', [31 * 86400]);
await rpc('evm_mine');
log(`node time moved 31 days ahead (past the settlement timeout of market ${MARKET_C})`);
// A decryption permit's lifetime is checked against block time, and the SDK dates new permits by the browser's
// clock. After jumping the node a month ahead, move the browser's clock to the chain's (real chains need nothing).
const chainTs = Number((await rpc('eth_getBlockByNumber', ['latest', false])).timestamp);
await page.clock.install({ time: new Date((chainTs - 60) * 1000) });
log('browser clock set to the chain time, so new permits are dated like the chain');
await as(2, `/market/${MARKET_C}`);
await keeper('Cancel with refunds', 'finalize voids a market whose settlement never finished', MARKET_C);
await page.goto(`${app}/market/${MARKET_C}`);
await page.locator('.ticket.status h2', { hasText: 'No outcome in time, refunds' }).waitFor({ timeout: 20_000 });
await page.locator('.tl', { hasText: 'Settlement didn’t finish' }).waitFor({ timeout: 20_000 });
log(`market ${MARKET_C}: ${(await page.locator('.ticket.status').innerText()).replace(/\s+/g, ' ')}`);
await page.locator('.pos').getByRole('button', { name: 'Claim refund' }).click();
await okline(page.locator('.pos'), /Paid to your Cubra balance/);
await page.reload();
await page.locator('.pos').getByRole('button', { name: 'Reveal' }).click();
await page.locator('.pos .revealed').last().waitFor({ timeout: 60_000 });
await page.waitForTimeout(900);
log(`account #2 refund in market ${MARKET_C}: ${(await page.locator('.pos').innerText()).replace(/\s+/g, ' ')}`);
if (await page.locator('.pos-refund').count()) throw new Error('a timeout refund must not show the minimum line');
await page.screenshot({ path: `${out}06-timeout-refund.png`, fullPage: true });

// 10. Verify: the vault is bound to this CubraMarkets and has no owner (C-01), read live.
await page.goto(`${app}/verify#binding`);
await page.locator('.vbind .vres').first().waitFor({ timeout: 20_000 });
const results = await page.locator('.vbind tbody tr').allInnerTexts();
log(`vault binding:\n  ${results.map((r) => r.replace(/\s+/g, ' ')).join('\n  ')}`);
if (!results.length || !results.every((r) => /Pass/.test(r))) throw new Error('a vault binding check did not pass');
await page.locator('#binding').screenshot({ path: `${out}07-vault-binding.png` });

// 10b. Verify: no sealed value of any market is publicly decryptable (views + the ACL's public-grant events).
await page.locator('#public').getByRole('button', { name: /Check all/ }).click();
const pubsum = page.locator('#public .pubsum');
await pubsum.waitFor({ timeout: 60_000 });
const pubText = (await page.locator('#public').innerText()).replace(/\s+/g, ' ');
log(`nothing public: ${(await pubsum.innerText()).replace(/\s+/g, ' ')}`);
if (!/^Pass: none of the \d+ sealed values in \d+ markets/.test((await pubsum.innerText()).trim())) throw new Error(`nothing-public check: ${pubText}`);
const grants = /AllowedForDecryption events, from block \d+\): (\d+)/.exec(pubText);
if (!grants || grants[1] !== '0') throw new Error(`expected 0 public-decryption grants, got: ${pubText}`);
log(`public-decryption grants by the Cubra contracts: ${grants[1]}`);
await page.locator('#public').screenshot({ path: `${out}07b-nothing-public.png` });

// 10c. The ACL check on market B as #2 (who claimed there): the minimum bit is allowed to #2, to nobody else, and
// is not public.
await page.locator('#acl-m').selectOption(MARKET_B);
await page.getByRole('button', { name: 'Run the ACL check' }).click();
const acl = page.locator('.acl-out');
await acl.filter({ hasText: 'RESULT' }).waitFor({ timeout: 60_000 });
const aclText = await acl.innerText();
const metLine = aclText.split('\n').find((l) => l.startsWith('minimum met (bit)')) ?? '';
log(`ACL, market ${MARKET_B}: ${metLine.replace(/\s+/g, ' ')}`);
if (!/public: no/.test(metLine) || !/you: yes, has claimed/.test(metLine) || /YES/.test(metLine) || !/RESULT {2}no wallet/.test(aclText))
  throw new Error(`ACL check on market ${MARKET_B}:\n${aclText}`);

// 11. L-02: a market created a moment ago takes bets from the next block.
const now = Number((await rpc('eth_getBlockByNumber', ['latest', false])).timestamp);
const create = encodeFunctionData({
  abi: parseAbi(['function createImported(string question, string category, uint64 closeTime, string sourceRef) returns (uint256)']),
  functionName: 'createImported',
  args: ['Will the e2e market open one block later?', 'Tech', BigInt(now + 86400), 'This test'],
});
const ctx0 = await rpc('eth_sendTransaction', [{ from: ACCOUNTS[0], to: env.VITE_ADDR_MARKETS, data: create }]);
await rpc('eth_getTransactionReceipt', [ctx0]);
const created = String(SEEDED);
await page.goto(`${app}/market/${created}`);
const t5 = page.locator('.ticket.desk');
await t5.getByRole('radio', { name: 'Yes' }).click();
await t5.locator('input').fill('1');
const blockBefore = await rpc('eth_blockNumber');
await t5.getByRole('button', { name: 'Place sealed position' }).click();
const opening = await t5
  .getByRole('button', { name: 'Market opens in a moment' })
  .waitFor({ timeout: 20_000 })
  .then(() => true)
  .catch(() => false);
log(`market ${created}: right after creating, the ticket ${opening ? 'said "Market opens in a moment"' : 'did not wait (the bet simulated fine)'}`);
if (opening) {
  // A quiet local node mines no block on its own: the app waits a few seconds, then asks to try again.
  await t5.locator('.okline b', { hasText: /Market opens in a moment/ }).waitFor({ timeout: 30_000 });
  log(`calm note: ${(await t5.locator('.okline').innerText()).replace(/\s+/g, ' ')}`);
  await page.screenshot({ path: `${out}08-market-opening.png`, fullPage: true });
  if ((await rpc('eth_blockNumber')) !== blockBefore) throw new Error('a block was mined while waiting: nothing should have been sent');
  await rpc('evm_mine');
  await t5.getByRole('button', { name: 'Try again' }).click();
}
await okline(t5, /Position sealed/);
log(`market ${created}: bet placed one block after creation`);

log(errors.length ? `console errors:\n  ${errors.join('\n  ')}` : 'no console errors');
await browser.close();
