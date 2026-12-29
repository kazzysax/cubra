/**
 * Phase 2 end to end on a local Hardhat node, through the real app (flag on, Zama SDK cleartext transport) and the
 * real relayer (services/relayer), in Chromium. Three wallets (Hardhat #2, #3, #4) each open a private profile,
 * shield and deposit into one round; the round closes; each profile claims (gas from the relayer), one bets, each
 * withdraws to a one-time address; the withdrawal round closes; the relayer pays out and tops up a one-time address's
 * gas. Then #2 deposits and files a withdrawal into rounds that never fill, and takes both back once they're stuck.
 * Every request the browser sends is watched (P2-H-02): none may name both a wallet and its profile. Then the chain
 * is scanned: no transaction or event may name both a wallet and its profile.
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
const VAULT = getAddress(readFileSync(new URL('../.env.local-node.local', import.meta.url), 'utf8').match(/VITE_ADDR_VAULT=(0x[0-9a-fA-F]{40})/)[1]);
const CHAIN_ID = Number(await rpc('eth_chainId'));
// The services' profile key v2, byte for byte the app's copy (Node strips the types).
const shared = await import(new URL('../src/profile/shared/profile.ts', import.meta.url).href);
const oneTime = {};
/** The app's derivation, done here from the node's own EIP-712 signature (profile key v2). */
async function profileOf(i) {
  const td = shared.openProfileTypedData(CHAIN_ID, VAULT);
  const json = {
    types: {
      EIP712Domain: [
        { name: 'name', type: 'string' },
        { name: 'version', type: 'string' },
        { name: 'chainId', type: 'uint256' },
        { name: 'verifyingContract', type: 'address' },
      ],
      ...td.types,
    },
    domain: { ...td.domain, chainId: Number(td.domain.chainId) },
    primaryType: td.primaryType,
    message: td.message,
  };
  const sig = await rpc('eth_signTypedData_v4', [accounts[i], JSON.stringify(json)]);
  const key = await shared.profileKeyFromSignature(sig, { wallet: walletOf(i), chainId: CHAIN_ID, vault: VAULT });
  oneTime[i] = shared.withdrawalAccount(key, 0).address;
  return privateKeyToAccount(key).address;
}

/**
 * P2-H-02 proxy check: no request the browser sends names both a wallet and its profile. Bodies are kept and read at
 * the end, as a real chain's RPC would see them: a transaction's calldata through plainArgs() (below), since on this
 * node the mock "encrypted" inputs and proofs carry plain values that a real chain's ciphertexts and proofs don't.
 */
const sent = [];
page.on('request', (r) => {
  const body = r.postData() ?? '';
  if (body || r.url().includes('0x')) sent.push({ method: r.method(), url: r.url(), body });
});
function mixedRequests(profiles, plainArgs) {
  const out = [];
  const plain = (body) => {
    try {
      const j = JSON.parse(body);
      for (const m of Array.isArray(j) ? j : [j]) for (const p of m?.params ?? []) if (p && typeof p === 'object' && typeof p.data === 'string') p.data = plainArgs(p.data);
      return JSON.stringify(j);
    } catch {
      return body;
    }
  };
  for (const q of sent) {
    const text = `${q.url} ${plain(q.body)}`.toLowerCase();
    for (const i of WALLETS)
      if (text.includes(walletOf(i).slice(2).toLowerCase()) && text.includes(profiles[i].slice(2).toLowerCase())) {
        out.push(`${q.method} ${q.url} names wallet #${i} and its profile`);
        if (process.env.E2E_DUMP) require('node:fs').appendFileSync(process.env.E2E_DUMP, `#${i} ${q.url}\n${text.slice(0, 3000)}\n\n`);
      }
  }
  return out;
}

async function as(i, path) {
  await page.goto(`${app}/markets`);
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
  log('profiles derived from the node signatures (key v3):', WALLETS.map((i) => `#${i} → ${profiles[i]}`).join(', '));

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
  const view = async (sig) => Number(await rpc('eth_call', [{ to: VAULT, data: '0x' + keccak256(toHex(sig)).slice(2, 10) }, 'latest']));
  const window = await view('roundWindow()');
  const stuck = await view('stuckTimeout()');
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
    // P2-H-01: one button claims every closed round since the profile was made.
    await step('Claim from the round').locator('.claim-all').getByRole('button', { name: 'Claim', exact: true }).click({ timeout: 60_000 });
    await row.getByText('Claimed', { exact: true }).waitFor({ timeout: 120_000 }).catch(() => fail(`#${i} claim`));
    log(`#${i}'s profile claimed every closed round (#0), gas from the relayer`);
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
    log(`relayer paid #${i}'s one-time address (signed by its one-time key)`);
    if (i === 2) {
      // P2-M-03: the one-time address gets its gas from the relayer, never from the wallet.
      const gasBefore = BigInt(await rpc('eth_getBalance', [oneTime[2], 'latest']));
      await row.getByRole('button', { name: 'Get gas' }).click();
      await row.locator('button[aria-busy]').waitFor({ timeout: 10_000 }).catch(() => undefined);
      await row.locator('button[aria-busy]').waitFor({ state: 'detached', timeout: 600_000 });
      const gasAfter = BigInt(await rpc('eth_getBalance', [oneTime[2], 'latest']));
      if (await row.locator('.hint').count()) await fail(`Get gas: ${await row.locator('.hint').innerText()}`);
      if (gasAfter <= gasBefore) await fail(`one-time address ${oneTime[2]} got no gas`);
      log(`relayer topped up #2's one-time address ${oneTime[2]}: ${gasBefore} → ${gasAfter} wei`);
    }
  }

  // 5b. Stuck rounds (vault v3): #2 deposits into a round that never fills and files a withdrawal into one, then
  // takes both back after stuckTimeout ("Get it back").
  await as(2, '/money');
  await openProfile(2);
  await step('Deposit into a round').getByRole('textbox').fill('3');
  await step('Deposit into a round').getByRole('button', { name: 'Deposit', exact: true }).click();
  await okline(step('Deposit into a round'), /Deposited/);
  const wd2 = step('Withdraw into a round');
  await wd2.getByRole('textbox').first().fill('2');
  await wd2.getByRole('button', { name: 'Withdraw', exact: true }).click();
  await okline(wd2, /Filed/);
  await rpc('evm_increaseTime', [stuck + window + 5]);
  await rpc('evm_mine');
  await as(2, '/money');
  await openProfile(2);
  const d1 = step('Claim from the round').locator('.round').filter({ hasText: 'Round #1' });
  await d1.getByRole('button', { name: 'Get it back' }).click({ timeout: 60_000 });
  await d1.getByText('Taken back', { exact: true }).waitFor({ timeout: 120_000 }).catch(() => fail('#2 refundDeposit'));
  const w1 = step('Pay out').locator('.round').filter({ hasText: 'Round #1' });
  await w1.getByRole('button', { name: 'Get it back' }).click({ timeout: 60_000 });
  await w1.getByText('Taken back', { exact: true }).waitFor({ timeout: 120_000 }).catch(() => fail('#2 cancelWithdrawal'));
  log(`after ${stuck} s stuck: #2's wallet took its deposit back, its profile took its withdrawal back`);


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
  const mixed = mixedRequests(profiles, plainArgs);
  if (mixed.length) await fail(`requests mixing a wallet and its profile:\n  ${mixed.join('\n  ')}`);
  log(`watched ${sent.length} browser requests: none names a wallet together with its profile`);

  const head = Number(await rpc('eth_blockNumber'));
  let txs = 0;
  let batchClaims = 0;
  const batchSel = keccak256(toHex('claimDepositRounds(uint256[])')).slice(0, 10);
  for (let b = 0; b <= head; b++) {
    const block = await rpc('eth_getBlockByNumber', [toHex(b), true]);
    for (const tx of block.transactions) {
      txs++;
      if (tx.input.startsWith(batchSel)) batchClaims++;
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
  // P2-R-02: each profile's claim went through claimDepositRounds (no fallback to single claims).
  if (batchClaims < WALLETS.length) await fail(`expected ${WALLETS.length} claimDepositRounds transactions, found ${batchClaims}`);
  log(`${batchClaims} claims sent as claimDepositRounds batches`);

  if (errors.length) await fail(`console errors:\n  ${errors.join('\n  ')}`);
  log('PASS phase 2 local e2e, no console errors');
} catch (e) {
  console.error(`FAIL ${e.message}`);
  process.exitCode = 1;
} finally {
  await browser.close();
}
