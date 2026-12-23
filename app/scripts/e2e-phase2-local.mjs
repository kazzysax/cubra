/**
 * Phase 2 end to end on a local Hardhat node, through the real app (flag on, Zama SDK cleartext transport) and the
 * real relayer (services/relayer), in Chromium. Three wallets (Hardhat #2, #3, #4) each open a private profile,
 * shield and deposit into one round; the round closes; each profile claims (gas from the relayer), one bets, each
 * withdraws to a one-time address; the withdrawal round closes; the relayer pays out. Then the chain is scanned: no
 * transaction or event may name both a wallet and its profile.
 *
 *   cd contracts && npx hardhat node --network hardhatMainnet --port 8546
 *   node scripts/local-deploy.mjs http://127.0.0.1:8546 --seed --round-window=60
 *   cd ../services && npx tsx relayer/index.ts --port 8546 --listen 8591
 *   VITE_PHASE2=on VITE_RELAYER_URL=http://127.0.0.1:8591 npx vite --mode local-node --port 5174 --strictPort
 *   node scripts/e2e-phase2-local.mjs http://127.0.0.1:5174 http://127.0.0.1:8546
 */
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { getAddress, keccak256, toHex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

const require = createRequire(import.meta.url);
const { readFileSync } = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT_PATH ?? '/opt/node22/lib/node_modules/playwright');
const app = process.argv[2] ?? 'http://127.0.0.1:5174';
const rpcUrl = process.argv[3] ?? 'http://127.0.0.1:8546';
const out = join(import.meta.dirname, '..', 'screenshots');
const MESSAGE = "Cubra profile v1\n\nSign to open your private Cubra profile. This doesn't send a transaction or cost anything. Only sign this on the Cubra app.";
const WALLETS = [2, 3, 4];
const DEPOSITS = { 2: '21', 3: '23', 4: '27' };
const WITHDRAW = { 2: '10', 3: '11', 4: '12' };

let rid = 0;
async function rpc(method, params = []) {
  const r = await fetch(rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++rid, method, params }) });
  const j = await r.json();
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result;
}

const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s]`, ...a);
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true });
const page = await ctx.newPage();
page.setDefaultTimeout(90_000);
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text().slice(0, 300)}`));

const accounts = await rpc('eth_accounts');
const walletOf = (i) => getAddress(accounts[i]);
/** The app's derivation, done here from the node's own signature: keccak256(personal_sign(message)). */
async function profileOf(i) {
  const sig = await rpc('personal_sign', [toHex(MESSAGE), accounts[i]]);
  return privateKeyToAccount(keccak256(sig)).address;
}

async function as(i, path) {
  await page.goto(`${app}/`);
  await page.evaluate((n) => {
    localStorage.setItem('cubra.localAccount', String(n));
    localStorage.setItem('cubra.localAccount.on', '1');
  }, i);
  await page.goto(`${app}${path}`);
  await page.waitForLoadState('networkidle');
}

async function fail(msg) {
  const shot = join(out, `e2e-p2-fail-${Date.now()}.png`);
  await page.screenshot({ path: shot, fullPage: true }).catch(() => undefined);
  const alerts = await page.locator('.okline, .hint, [role=alert]').allInnerTexts().catch(() => []);
  throw new Error(`${msg} (${shot})\n  on screen: ${alerts.join(' | ')}\n  ${errors.slice(-5).join('\n  ')}`);
}

async function okline(scope, re, timeout = 90_000) {
  try {
    await scope.locator('.okline b', { hasText: re }).first().waitFor({ timeout });
  } catch {
    await fail(`waiting for "${re}"`);
  }
}

const step = (title) => page.locator('.mstep').filter({ has: page.getByRole('heading', { name: title }) });

async function openProfile(i) {
  await page.getByRole('button', { name: 'Open your private profile' }).first().click();
  await page.locator('.prof.on').waitFor().catch(() => fail(`profile of #${i} did not open`));
  return (await page.locator('.prof-name').innerText()).trim();
}

/** Close the open round from the UI if it's closable and the relayer hasn't closed it yet. */
async function closeIfNeeded(row) {
  const btn = row.getByRole('button', { name: 'Close round' });
  if (await btn.isVisible().catch(() => false)) await btn.click().catch(() => undefined);
}

try {
  const profiles = {};
  for (const i of WALLETS) profiles[i] = await profileOf(i);
  log('profiles derived from the node signatures:', WALLETS.map((i) => `#${i} → ${profiles[i]}`).join(', '));

  // 1. Each wallet: test USDC, open the profile (two signatures on first use), shield, deposit into round #0.
  for (const i of WALLETS) {
    await as(i, '/money');
    await page.locator('#get').click();
    await okline(page.locator('.mint-st'), /Test USDC received/);
    const name = await openProfile(i);
    const shown = (await page.locator('.prof-addr .mono').innerText()).trim();
    if (!shown.toLowerCase().startsWith(profiles[i].slice(0, 8).toLowerCase())) await fail(`#${i}: the app's profile ${shown} is not ${profiles[i]}`);
    await step('Shield USDC into cUSDC').getByRole('textbox').fill('30');
    await step('Shield USDC into cUSDC').getByRole('button', { name: 'Shield', exact: true }).click();
    await okline(step('Shield USDC into cUSDC'), /Shielded/);
    await step('Deposit into a round').getByRole('textbox').fill(DEPOSITS[i]);
    await step('Deposit into a round').getByRole('button', { name: 'Deposit', exact: true }).click();
    await okline(step('Deposit into a round'), /Deposited/);
    log(`#${i} opened ${name}, shielded 30, deposited ${DEPOSITS[i]} into round #0`);
  }

  // 2. Past the window: the round can close (the relayer closes it, or the UI does).
  const window = Number(await rpc('eth_call', [{ to: readFileSync(new URL('../.env.local-node.local', import.meta.url), 'utf8').match(/VITE_ADDR_VAULT=(0x[0-9a-fA-F]{40})/)[1], data: '0x' + keccak256(toHex('roundWindow()')).slice(2, 10) }, 'latest']));
  await rpc('evm_increaseTime', [window + 5]);
  await rpc('evm_mine');
  log(`moved the chain ${window + 5} s past the round window`);

  // 3. Each profile claims (gas from the relayer), and withdraws to a one-time address. #2 also bets and reveals.
  for (const i of WALLETS) {
    await as(i, '/money');
    await openProfile(i);
    const row = step('Claim from the round').locator('.round').filter({ hasText: 'Round #0' });
    await row.waitFor();
    await closeIfNeeded(row);
    await row.getByRole('button', { name: 'Claim', exact: true }).click({ timeout: 60_000 });
    await row.getByText('Claimed', { exact: true }).waitFor({ timeout: 120_000 }).catch(() => fail(`#${i} claim`));
    log(`#${i}'s profile claimed from round #0 (gas from the relayer)`);
    if (i === 2) {
      await page.locator('.node-p').getByRole('button', { name: 'Reveal' }).click();
      await page.locator('.node-p').getByText('21.00').waitFor().catch(() => fail('profile balance is not 21.00'));
      log('#2 profile balance revealed by the profile key: 21.00');
    }
    const wd = step('Withdraw into a round');
    await wd.getByRole('textbox').first().fill(WITHDRAW[i]);
    await wd.getByRole('button', { name: 'Withdraw', exact: true }).click();
    await okline(wd, /Filed/);
    log(`#${i}'s profile filed a withdrawal of ${WITHDRAW[i]} to a one-time address`);
  }

  // 4. A bet as the profile of #2 (market #0 is open for days).
  await as(2, '/money');
  await openProfile(2);
  await page.getByRole('link', { name: 'Markets' }).first().click();
  await page.locator('a[href="/market/0"]').first().click();
  const t = page.locator('.ticket.desk');
  await t.getByRole('radio', { name: 'Yes' }).click();
  await t.locator('input').fill('5');
  await t.getByRole('button', { name: 'Place sealed position' }).click();
  await okline(t, /Position sealed/);
  log('#2 bet 5 on market #0 as its profile');

  // 5. Past the window again; the withdrawal round closes; the relayer pays each one-time address.
  await rpc('evm_increaseTime', [window + 5]);
  await rpc('evm_mine');
  for (const i of WALLETS) {
    await as(i, '/money');
    await openProfile(i);
    const row = step('Pay out').locator('.round').filter({ hasText: 'Round #0' });
    await row.waitFor();
    await closeIfNeeded(row);
    await row.getByRole('button', { name: 'Pay out', exact: true }).click({ timeout: 60_000 });
    await row.getByRole('button', { name: 'Export key' }).waitFor({ timeout: 120_000 }).catch(() => fail(`#${i} payout`));
    log(`relayer paid #${i}'s one-time address`);
  }

  // 6. The link must appear nowhere on-chain: no transaction or Cubra event names both a wallet and its profile.
  // On this node the Zama SDK's cleartext transport stands in for FHE: an "encrypted" input and its proof carry the
  // plain value, and the mock host contracts (executor, ACL, input verifier) log it. On a real FHE chain those are
  // ciphertexts and zero-knowledge proofs. So the scan reads what a real chain shows in the clear: from, to, the
  // call's plain arguments (input proofs and the deposit's encrypted profile left out), and the events of USDC, cUSDC,
  // the vault and the markets contract.
  const addrs = Object.fromEntries(
    readFileSync(new URL('../.env.local-node.local', import.meta.url), 'utf8')
      .split('\n').filter((l) => l.startsWith('VITE_ADDR_')).map((l) => l.split('=')).map(([k, v]) => [k.slice(10).toLowerCase(), v.toLowerCase()]),
  );
  const cubra = new Set(Object.values(addrs));
  const { decodeFunctionData, decodeAbiParameters, parseAbi } = await import('viem');
  const abiOf = (n) => {
    const j = JSON.parse(readFileSync(new URL(`../../contracts/exports/abi/${n}.json`, import.meta.url), 'utf8'));
    return j.abi ?? j;
  };
  const ABIS = [abiOf('CUSDCMock'), abiOf('CubraVault'), abiOf('CubraMarkets'), abiOf('USDCMock'), parseAbi(['function confidentialTransferAndCall(address to, bytes32 amount, bytes inputProof, bytes data)'])];
  /** The call's arguments as a real chain shows them: proofs and encrypted inputs carry nothing readable there. */
  function plainArgs(input) {
    for (const abi of ABIS) {
      try {
        const { functionName, args = [] } = decodeFunctionData({ abi, data: input });
        const fn = abi.find((x) => x.type === 'function' && x.name === functionName);
        return args
          .map((a, k) => {
            const t = fn?.inputs?.[k];
            if (!t) return '';
            if (t.type === 'bytes' && /proof|data/i.test(t.name ?? '')) {
              // Deposit hook data: abi.encode(externalEaddress profile, bytes proof). The handle is a ciphertext id.
              if (/data/i.test(t.name ?? '') && a !== '0x') {
                try {
                  decodeAbiParameters([{ type: 'bytes32' }, { type: 'bytes' }], a);
                  return '';
                } catch {
                  return String(a);
                }
              }
              return '';
            }
            return typeof a === 'object' ? JSON.stringify(a, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)) : String(a);
          })
          .join(' ');
      } catch {
        /* not this ABI */
      }
    }
    return input;
  }
  const head = Number(await rpc('eth_blockNumber'));
  let txs = 0;
  for (let b = 0; b <= head; b++) {
    const block = await rpc('eth_getBlockByNumber', [toHex(b), true]);
    for (const tx of block.transactions) {
      txs++;
      const r = await rpc('eth_getTransactionReceipt', [tx.hash]);
      const logs = r.logs.filter((l) => cubra.has(l.address.toLowerCase()));
      const blob = [tx.from, tx.to ?? '', plainArgs(tx.input), ...logs.flatMap((l) => [l.address, ...l.topics, l.data])].join(' ').toLowerCase();
      for (const i of WALLETS) {
        const w = walletOf(i).slice(2).toLowerCase();
        const p = profiles[i].slice(2).toLowerCase();
        if (blob.includes(w) && blob.includes(p)) await fail(`tx ${tx.hash} names both wallet #${i} and its profile`);
      }
    }
  }
  log(`scanned ${head + 1} blocks, ${txs} transactions: no transaction or Cubra event names a wallet together with its profile`);

  if (errors.length) await fail(`console errors:\n  ${errors.join('\n  ')}`);
  log('PASS phase 2 local e2e, no console errors');
} catch (e) {
  console.error(`FAIL ${e.message}`);
  process.exitCode = 1;
} finally {
  await browser.close();
}
