// Measures the FHE compute (HCU) of every Cubra transaction on the in-process FHEVM mock and writes
// contracts/HCU_REPORT.md. `npm run hcu-report`.
//
// HCU = Zama's homomorphic compute units. The plugin prices each FHE operation a transaction emits with Zama's
// own price table (the one the on-chain HCULimit contract uses) and computes the deepest chain of dependent
// operations. The mock also deploys Zama's HCULimit contract, which reverts a transaction over the limits, so a
// probe that crosses the limit shows up as a revert here too.

import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { type Hex, parseAbi } from 'viem';

import { DAY, ONE, State, createConnection, deployCubra } from '../test/helpers/cubra.js';

const TX_LIMIT = 20_000_000;
const DEPTH_LIMIT = 5_000_000;
const MARGIN = 0.15;

type Row = { op: string; hcu: number; depth: number; note?: string };

const here = dirname(fileURLToPath(import.meta.url));
const connection = await createConnection();
const c = await deployCubra(connection, { harness: true });
const { fhevm, viem, publicClient } = c;

async function hcu(hash: Hex) {
  const info = await fhevm.computeTransactionHCU(hash);
  return { hcu: info.globalHCU, depth: info.maxHCUDepth };
}

const rows: Row[] = [];
async function measure(op: string, hash: Hex | Promise<Hex>, note?: string) {
  const receipt = await c.wait(hash);
  const m = await hcu(receipt.transactionHash);
  rows.push({ op, ...m, note });
  return m;
}

// ---------------------------------------------------------------- limits the mock enforces
const executor = (await fhevm.getCoprocessorConfig(c.markets.address)).CoprocessorAddress;
const hcuLimitAddress = await publicClient.readContract({
  address: executor,
  abi: parseAbi(['function getHCULimitAddress() view returns (address)']),
  functionName: 'getHCULimitAddress',
});
const limitsAbi = parseAbi([
  'function getMaxHCUPerTx() view returns (uint48)',
  'function getMaxHCUDepthPerTx() view returns (uint48)',
]);
const mockTxLimit = await publicClient.readContract({
  address: hcuLimitAddress,
  abi: limitsAbi,
  functionName: 'getMaxHCUPerTx',
});
const mockDepthLimit = await publicClient.readContract({
  address: hcuLimitAddress,
  abi: limitsAbi,
  functionName: 'getMaxHCUDepthPerTx',
});

// ---------------------------------------------------------------- vault
const [b1, b2, b3, b4, b5, b6, b7] = c.bettors;
for (const b of [b1, b2, b3, b4, b5, b6, b7]) await c.shield(b, 100n * ONE);

async function depositHash(w: typeof b1, amount: bigint) {
  const enc = await fhevm.helpers.encryptUint64({
    value: amount,
    contractAddress: c.cusdc.address,
    userAddress: c.addr(w),
  });
  return c.cusdc.write.confidentialTransferAndCall([c.vault.address, enc.externalEuint64, enc.inputProof, '0x'], {
    account: w.account,
  });
}
await measure(
  'deposit: cUSDC.confidentialTransferAndCall → vault hook (first deposit)',
  depositHash(b1, 50n * ONE),
  'whole tx: token transfer + hook + refund check',
);
await measure('deposit (later deposit, same account)', depositHash(b1, 10n * ONE));
for (const b of [b2, b3, b4, b5, b6, b7]) await c.deposit(b, 60n * ONE);
{
  const enc = await fhevm.helpers.encryptUint64({
    value: 5n * ONE,
    contractAddress: c.vault.address,
    userAddress: c.addr(b7),
  });
  await measure(
    'withdraw',
    c.vault.write.withdraw([enc.externalEuint64, enc.inputProof], { account: b7.account }),
    'cUSDC transfer back, debits what the token actually sent',
  );
}

// ---------------------------------------------------------------- bets
const { id } = await c.createImported();
async function hiddenHash(w: typeof b1, isYes: boolean, amount: bigint) {
  const enc = await fhevm.client.encryptValues({
    values: [
      { type: 'ebool', value: isYes },
      { type: 'euint64', value: amount },
    ],
    contractAddress: c.markets.address,
    userAddress: c.addr(w),
  });
  const [side, amt] = enc.encryptedValues as readonly Hex[];
  return c.markets.write.betHidden([id, side, amt, enc.inputProof], { account: w.account });
}
async function publicHash(w: typeof b1, isYes: boolean, amount: bigint) {
  const enc = await fhevm.helpers.encryptUint64({
    value: amount,
    contractAddress: c.markets.address,
    userAddress: c.addr(w),
  });
  return c.markets.write.betPublic([id, isYes, enc.externalEuint64, enc.inputProof], { account: w.account });
}
await measure(
  'betHidden (first bet in the market)',
  hiddenHash(b1, true, 10n * ONE),
  'vault debit + both pools + both stakes + both counters',
);
await measure('betHidden (second bet, same position)', hiddenHash(b1, true, 2n * ONE));
await measure(
  'betPublic (first bet)',
  publicHash(b2, true, 5n * ONE),
  'vault debit + one pool + one stake + one counter',
);
await measure('betPublic (second bet, same position)', publicHash(b2, true, 1n * ONE));
await c.betHidden(b3, id, true, 3n * ONE);
await c.betHidden(b4, id, false, 4n * ONE);
await c.betPublic(b5, id, false, 6n * ONE);
await c.betHidden(b6, id, false, 2n * ONE);

// ---------------------------------------------------------------- close (no transaction)
// There is no minimum-check transaction: from closeTime the market waits for its outcome, and the minimum stays
// sealed (computed in the first settleStep).
await c.close(id);
await c.wait(c.markets.write.resolve([id, true], { account: c.oracle.account }));

// ---------------------------------------------------------------- settlement
const steps = await c.markets.read.settleStepsPerTx();
let call = 0;
const settleRows: Row[] = [];
while ((await c.markets.read.getMarket([id])).state !== State.Settled) {
  call++;
  const before = (await c.markets.read.getMarket([id])).settleDone;
  const receipt = await c.wait(c.markets.write.settleStep([id, steps], { account: c.keeper.account }));
  const after = (await c.markets.read.getMarket([id])).settleDone;
  const m = await hcu(receipt.transactionHash);
  const what =
    before === 0
      ? `setup (sealed minimum check, divisor) + ${String(after - before - 1)} division steps`
      : `${String(after - before)} division steps`;
  const row = { op: `settleStep call ${String(call)} (maxSteps = ${String(steps)})`, ...m, note: what };
  rows.push(row);
  settleRows.push(row);
}

// ---------------------------------------------------------------- claims
await measure(
  'claim, winner (hidden side)',
  c.markets.write.claim([id], { account: b1.account }),
  'stake × q >> 20 on euint128, vault credit',
);
await measure(
  'claim, loser (hidden side)',
  c.markets.write.claim([id], { account: b4.account }),
  'same operations, pays an encrypted 0',
);
await measure(
  'claim, loser (public side)',
  c.markets.write.claim([id], { account: b5.account }),
  'side already public',
);
await measure(
  'claimFor by the keeper, winner (hidden side)',
  c.markets.write.claimFor([id, c.addr(b3)], { account: c.keeper.account }),
  'same as claim; credits the bettor, not the keeper',
);
await measure(
  'claimFor by the keeper, loser (hidden side)',
  c.markets.write.claimFor([id, c.addr(b6)], { account: c.keeper.account }),
  'same operations, pays an encrypted 0',
);

// A market that misses the minimum: resolved and settled like any other, then every claim refunds.
{
  const unmet = await c.createImported(DAY, 'A market nobody fills');
  await c.betHidden(b1, unmet.id, true, 2n * ONE);
  await c.betHidden(b4, unmet.id, false, 3n * ONE);
  await c.close(unmet.id);
  await c.wait(c.markets.write.resolve([unmet.id, true], { account: c.oracle.account }));
  const calls = await c.settle(unmet.id, 13);
  rows.push({
    op: 'settleStep call 1, minimum not met',
    ...(await hcu(calls[0].transactionHash)),
    note: `same operations as a met market; ${String(calls.length)} calls in all`,
  });
  await measure(
    'claim, refund (minimum not met; hidden side, on the winning side)',
    c.markets.write.claim([unmet.id], { account: b1.account }),
    'select(met, winnings, stakeYes + stakeNo): same operations as a payout',
  );
  await measure(
    'claimFor by the keeper, refund (minimum not met; hidden side, losing side)',
    c.markets.write.claimFor([unmet.id, c.addr(b4)], { account: c.keeper.account }),
    'same',
  );
}

// With a fee (not used on testnet: feeBps = 0), for reference: the fee is computed once, in the setup step.
{
  const cf = await deployCubra(connection, { feeBps: 100 });
  const players = cf.bettors.slice(0, 6);
  for (const w of players) await cf.fund(w, 20n * ONE);
  const fm = await cf.createImported();
  for (const [i, w] of players.entries()) await cf.betHidden(w, fm.id, i < 3, 2n * ONE);
  await cf.close(fm.id);
  await cf.wait(cf.markets.write.resolve([fm.id, true], { account: cf.oracle.account }));
  const settleReceipts = await cf.settle(fm.id, 13);
  const setup = await hcu(settleReceipts[0].transactionHash);
  rows.push({
    op: 'settleStep setup call, feeBps = 100 (reference only)',
    ...setup,
    note: `setup alone; ${String(settleReceipts.length)} calls in all`,
  });
  const r = await cf.claim(players[0], fm.id);
  const m = await hcu(r.transactionHash);
  rows.push({
    op: 'claim, winner, feeBps = 100 (reference only)',
    ...m,
    note: 'fee already inside q: same cost as without',
  });

  // H-01: settlement stuck after the fee setup; anyone voids after settlementTimeout(), the fee is taken back out.
  const stuck = await cf.createImported();
  for (const [i, w] of players.entries()) await cf.betHidden(w, stuck.id, i < 3, ONE);
  await cf.close(stuck.id);
  await cf.wait(cf.markets.write.resolve([stuck.id, true], { account: cf.oracle.account }));
  await cf.wait(cf.markets.write.settleStep([stuck.id, 13]));
  await cf.networkHelpers.time.increase(Number(await cf.markets.read.settlementTimeout()));
  const v = await cf.wait(cf.markets.write.finalize([stuck.id]));
  rows.push({
    op: 'finalize: void from Settling after settlementTimeout, feeBps = 100',
    ...(await hcu(v.transactionHash)),
    note: 'one sub: the fee taken back out of the encrypted total',
  });
}

// H-01 without a fee: a void from Resolved runs no FHE operation.
{
  const sm = await c.createImported();
  for (const [i, w] of [b1, b2, b3, b4, b5, b6].entries()) await c.betHidden(w, sm.id, i < 3, ONE);
  await c.close(sm.id);
  await c.wait(c.markets.write.resolve([sm.id, true], { account: c.oracle.account }));
  await c.networkHelpers.time.increase(Number(await c.markets.read.settlementTimeout()));
  await measure('finalize: void from Resolved after settlementTimeout', c.markets.write.finalize([sm.id]), 'no FHE');
  await measure(
    'claim, refund (voided by a timeout)',
    c.markets.write.claim([sm.id], { account: b1.account }),
    'stakeYes + stakeNo, vault credit (the void is public)',
  );
}

// ---------------------------------------------------------------- probe: settleStep size vs the depth limit
type Probe = { steps: number; setup: boolean; hcu?: number; depth?: number; reverted: boolean };
const probes: Probe[] = [];
const harness = c.markets as unknown as {
  write: { setStepsPerTx: (args: [number]) => Promise<Hex> };
};
async function probeMarket() {
  const pm = await c.createImported();
  for (const [i, w] of [b1, b2, b3, b4, b5, b6].entries()) await c.betHidden(w, pm.id, i < 3, 2n * ONE);
  await c.close(pm.id);
  await c.wait(c.markets.write.resolve([pm.id, false], { account: c.oracle.account }));
  return pm.id;
}
for (const n of [13, 14, 15, 16, 17]) {
  for (const setup of [false, true]) {
    const pid = await probeMarket();
    await c.wait(harness.write.setStepsPerTx([n]));
    if (!setup) {
      // Do the setup step alone first, so the measured call is n pure division steps.
      await c.wait(harness.write.setStepsPerTx([1]));
      await c.wait(c.markets.write.settleStep([pid, 1], { account: c.keeper.account }));
      await c.wait(harness.write.setStepsPerTx([n]));
    }
    try {
      const receipt = await c.wait(c.markets.write.settleStep([pid, n], { account: c.keeper.account }));
      probes.push({ steps: n, setup, ...(await hcu(receipt.transactionHash)), reverted: false });
    } catch {
      probes.push({ steps: n, setup, reverted: true });
    }
  }
}
await c.wait(harness.write.setStepsPerTx([13]));

// ---------------------------------------------------------------- Phase 2: rounds at the real size
// Every Phase 2 transaction on the real vault (maxRoundSize() slots). One slot per address per round, so the
// round is filled by distinct (impersonated) wallets and profiles.
{
  const MAX = Number(await c.vault.read.maxRoundSize());
  const wallets = await c.extraWallets(MAX);
  const profiles = await c.extraWallets(MAX, 100);
  const [claimer, dest, other] = [b2, b3, b4];
  for (const q of profiles) await c.fund(q, 3n * ONE);
  const dRound = await c.vault.read.depositRoundCount();
  for (const [i, w] of wallets.entries()) {
    const r = await c.depositToRound(w, c.addr(i === 0 ? claimer : other), ONE);
    if (i === 0) {
      rows.push({
        op: 'round deposit: cUSDC.confidentialTransferAndCall → vault hook (Phase 2 data)',
        ...(await hcu(r.transactionHash)),
        note: 'whole tx: token transfer + encrypted profile input + vault-only copy of the amount',
      });
    }
  }
  await measure(
    `claimDepositRound, full round (${String(MAX)} slots)`,
    c.vault.write.claimDepositRound([dRound], { account: claimer.account }),
    'per slot: eq on eaddress, 2 selects; pairwise sum; balance add',
  );
  {
    // A round that closes by the window instead (3 slots), and its close call.
    for (const w of wallets.slice(0, 3)) await c.depositToRound(w, c.addr(other), ONE);
    await c.networkHelpers.time.increase(Number(await c.vault.read.roundWindow()));
    await measure('closeDepositRound (window passed)', c.vault.write.closeDepositRound(), 'no FHE');
  }
  {
    // claimDepositRounds (P2-R-02): two closed rounds of half the size, MAX slots in all, in one transaction.
    const batch: bigint[] = [];
    for (let k = 0; k < 2; k++) {
      batch.push(await c.vault.read.depositRoundCount());
      for (const [i, w] of wallets.slice((k * MAX) / 2, ((k + 1) * MAX) / 2).entries())
        await c.depositToRound(w, c.addr(i === 0 ? claimer : other), ONE);
      await c.networkHelpers.time.increase(Number(await c.vault.read.roundWindow()));
      await c.wait(c.vault.write.closeDepositRound());
    }
    await measure(
      `claimDepositRounds, 2 rounds (${String(MAX)} slots in all)`,
      c.vault.write.claimDepositRounds([batch], { account: claimer.account }),
      'same scan as one full-round claim, one tree over both rounds; batches are capped at maxRoundSize() slots',
    );
  }
  for (const toUSDC of [false, true]) {
    const wRound = await c.vault.read.withdrawalRoundCount();
    for (const [i, q] of profiles.entries()) {
      const r = await c.requestWithdrawal(q, ONE, i === 0 ? c.addr(dest) : c.addr(b5), toUSDC);
      if (i === 0 && !toUSDC) {
        rows.push({
          op: 'requestWithdrawal',
          ...(await hcu(r.transactionHash)),
          note: 'two encrypted inputs, select(balance >= amount, amount, 0), balance sub',
        });
      }
    }
    const pay = await c.wait(c.vault.write.payOut([wRound, c.addr(dest)], { account: c.keeper.account }));
    rows.push({
      op: `payOut, full round (${String(MAX)} slots), ${toUSDC ? 'USDC (unwrap)' : 'cUSDC'}`,
      ...(await hcu(pay.transactionHash)),
      note: toUSDC
        ? 'same scan + wrapper burn; the burnt amount is made public by the wrapper; stores the unwrap id'
        : 'same scan as a claim + cUSDC transfer to the destination',
    });
  }
  {
    // Stuck rounds: one deposit and one request that never close, taken back after stuckTimeout().
    await c.depositToRound(wallets[5], c.addr(other), ONE);
    await c.requestWithdrawal(profiles[5], ONE, c.addr(dest), false);
    const [, dr] = await c.vault.read.currentDepositRound();
    const [, wr] = await c.vault.read.currentWithdrawalRound([false]);
    await c.networkHelpers.time.increase(Number(await c.vault.read.stuckTimeout()));
    await measure(
      'refundDeposit (stuck round)',
      c.vault.write.refundDeposit([dr], { account: wallets[5].account }),
      'cUSDC transfer of the slot back to the wallet',
    );
    await measure(
      'cancelWithdrawal (stuck round)',
      c.vault.write.cancelWithdrawal([wr], { account: profiles[5].account }),
      'one add back into the profile balance',
    );
  }
}

// Round size probe on the harness vault (settable cap): claim and payout cost by round size.
type RoundRow = { n: number; claim?: Row; payC?: Row; payU?: Row };
const roundRows: RoundRow[] = [];
{
  const ph = await deployCubra(connection, { vaultHarness: true, minRoundSize: 2n, roundWindow: 0n });
  const cap = await ph.viem.getContractAt('CubraVaultHarness', ph.vault.address);
  const [p, d, other] = ph.bettors;
  const sizes = [8, 16, 24, 32, 40, 42, 43, 44, 48];
  const N = Math.max(...sizes);
  const wallets = await ph.extraWallets(N);
  const profiles = await ph.extraWallets(N, 100);
  for (const q of profiles) await ph.fund(q, BigInt(2 * sizes.length));
  const tryHcu = async (hash: Promise<Hex>) => {
    try {
      const r = await ph.wait(hash);
      const info = await ph.fhevm.computeTransactionHCU(r.transactionHash);
      return { op: '', hcu: info.globalHCU, depth: info.maxHCUDepth };
    } catch {
      return undefined;
    }
  };
  for (const n of sizes) {
    await ph.wait(cap.write.setMaxRoundSize([BigInt(n)]));
    const dr = await ph.vault.read.depositRoundCount();
    for (let i = 0; i < n; i++) await ph.depositToRound(wallets[i], ph.addr(i === 0 ? p : other), ONE);
    const row: RoundRow = { n, claim: await tryHcu(ph.vault.write.claimDepositRound([dr], { account: p.account })) };
    for (const toUSDC of [false, true]) {
      const wr = await ph.vault.read.withdrawalRoundCount();
      for (let i = 0; i < n; i++) await ph.requestWithdrawal(profiles[i], 1n, ph.addr(i === 0 ? d : other), toUSDC);
      const m = await tryHcu(ph.vault.write.payOut([wr, ph.addr(d)], { account: ph.keeper.account }));
      if (toUSDC) row.payU = m;
      else row.payC = m;
    }
    roundRows.push(row);
  }
}

// ---------------------------------------------------------------- write the report
const pct = (v: number, limit: number) => `${((100 * v) / limit).toFixed(1)}%`;
const fmt = (v: number) => v.toLocaleString('en-US');
const ok = (r: { hcu: number; depth: number }) =>
  r.hcu <= TX_LIMIT * (1 - MARGIN) && r.depth <= DEPTH_LIMIT * (1 - MARGIN) ? 'yes' : '**NO**';

const pure = probes.filter((p) => !p.setup && !p.reverted);
const perStepDepth =
  pure.length >= 2
    ? ((pure[pure.length - 1].depth ?? 0) - (pure[0].depth ?? 0)) / (pure[pure.length - 1].steps - pure[0].steps)
    : NaN;
const perStepHcu =
  pure.length >= 2
    ? ((pure[pure.length - 1].hcu ?? 0) - (pure[0].hcu ?? 0)) / (pure[pure.length - 1].steps - pure[0].steps)
    : NaN;

const fits = (r?: Row) => r !== undefined && r.hcu <= TX_LIMIT * (1 - MARGIN) && r.depth <= DEPTH_LIMIT * (1 - MARGIN);
const largestFit = Math.max(
  0,
  ...roundRows.filter((r) => fits(r.claim) && fits(r.payC) && fits(r.payU)).map((r) => r.n),
);
const lines: string[] = [];
lines.push('# HCU report (Cubra contracts, Phase 1 and Phase 2)');
lines.push('');
lines.push(
  `> Generated by \`npm run hcu-report\` (contracts/scripts/hcu-report.ts) on ${new Date().toISOString().slice(0, 10)}. Do not edit by hand.`,
);
lines.push(
  '> Measured on the in-process FHEVM mock with `@fhevm/hardhat-plugin-v3` (`fhevm.computeTransactionHCU`): every FHE',
);
lines.push(
  "> operation a transaction emits, priced with Zama's own HCU table, plus the deepest chain of dependent operations.",
);
lines.push('');
lines.push('## Limits');
lines.push('');
lines.push(
  "| Limit | BSC testnet (SPEC §0, FHEVM v0.14.1) | Enforced by the mock's HCULimit | Our ceiling (15% margin) |",
);
lines.push('|---|---|---|---|');
lines.push(
  `| HCU per transaction | ${fmt(TX_LIMIT)} | ${fmt(Number(mockTxLimit))} | ${fmt(TX_LIMIT * (1 - MARGIN))} |`,
);
lines.push(
  `| HCU depth per transaction | ${fmt(DEPTH_LIMIT)} | ${fmt(Number(mockDepthLimit))} | ${fmt(DEPTH_LIMIT * (1 - MARGIN))} |`,
);
lines.push('');
lines.push('## Every transaction');
lines.push('');
lines.push('| Operation | HCU | % of 20M | Depth | % of 5M | Within 15% margin | Note |');
lines.push('|---|---:|---:|---:|---:|---|---|');
for (const r of rows) {
  lines.push(
    `| ${r.op} | ${fmt(r.hcu)} | ${pct(r.hcu, TX_LIMIT)} | ${fmt(r.depth)} | ${pct(r.depth, DEPTH_LIMIT)} | ${ok(r)} | ${r.note ?? ''} |`,
  );
}
lines.push('');
lines.push('## Settlement step size');
lines.push('');
lines.push(
  `Chosen: **${String(steps)} steps per \`settleStep\` call** (\`settleStepsPerTx()\`). Settlement is 64 steps (1 setup + 63 quotient bits), so a market settles in **${String(settleRows.length)} calls**. The admin can only lower this size (\`setSettleStepsPerTx\`, minimum 1) if Zama's limits or prices change, and anyone can void a market that is not settled within \`settlementTimeout()\` (30 days), so stakes never stay locked in settlement.`,
);
lines.push('');
lines.push(
  `Each division step (shift, compare, subtract, select, quotient bit) costs about **${fmt(Math.round(perStepHcu))} HCU** and adds about **${fmt(Math.round(perStepDepth))} HCU of depth** (the remainder chain: subtract, then select). Depth is the binding limit: ${String(steps)} steps stay under 4,250,000 (85% of 5M), 14 would not.`,
);
lines.push('');
lines.push(
  'Probe (test harness with a larger step size; "setup" = the call that also does the setup step, which takes the place of 2 division steps, so it runs setup + (n − 2) steps):',
);
lines.push('');
lines.push('| Steps in the call | Includes setup | HCU | Depth | % of 5M depth | Result on the mock |');
lines.push('|---:|---|---:|---:|---:|---|');
for (const p of probes) {
  lines.push(
    `| ${String(p.steps)} | ${p.setup ? 'yes' : 'no'} | ${p.hcu === undefined ? '' : fmt(p.hcu)} | ${p.depth === undefined ? '' : fmt(p.depth)} | ${p.depth === undefined ? '' : pct(p.depth, DEPTH_LIMIT)} | ${p.reverted ? 'reverted (over the limit)' : 'ok'} |`,
  );
}
lines.push('');
lines.push(
  'Why 63 quotient bits: when the minimum rule holds, the winning pool is at least 3 × 1 cUSDC = 3,000,000 ≥ 2^21, and the total pool is cUSDC, so below 2^64. Then q = total · 2^20 / winning < 2^84 / 2^21 = 2^63. Fewer bits would give a wrong multiplier for very lopsided markets; the step count is the same for every market, so it reveals nothing. When the minimum is not met the divisor is select(met, winning, 1) = 1: the division still runs the same 63 steps, q is never used (every claim refunds), and nothing overflows (stake × q < 2^127).',
);
lines.push('');
lines.push('## Phase 2: round size');
lines.push('');
lines.push(
  'Every slot of a round is scanned by each claim and each payout (same work whether or not it matches): per slot `FHE.eq` on the encrypted address (scalar, against the caller or the destination), two `FHE.select` (take the match, zero it in the slot), then a pairwise (tree) sum, so depth grows with log2 of the slots and the HCU total binds. Measured on the vault itself (`contracts/testing/CubraVaultHarness.sol` only lifts the size cap).',
);
lines.push('');
lines.push(
  '| Slots | claimDepositRound HCU | depth | payOut cUSDC HCU | depth | payOut USDC HCU | depth | All within 15% margin |',
);
lines.push('|---:|---:|---:|---:|---:|---:|---:|---|');
const cell = (r?: Row) =>
  r === undefined ? 'reverted | ' : `${fmt(r.hcu)} (${pct(r.hcu, TX_LIMIT)}) | ${fmt(r.depth)}`;
for (const r of roundRows) {
  lines.push(
    `| ${String(r.n)} | ${cell(r.claim)} | ${cell(r.payC)} | ${cell(r.payU)} | ${fits(r.claim) && fits(r.payC) && fits(r.payU) ? 'yes' : 'no'} |`,
  );
}
lines.push('');
lines.push(
  `Chosen: **maxRoundSize = ${String(await c.vault.read.maxRoundSize())}** (a constant in CubraVault). The largest measured size within the margin is ${String(largestFit)}; 40 keeps a few percent more room for differences between the mock and the testnet coprocessor and is a round number for the app. A full round closes by itself; otherwise anyone closes it once it has \`minRoundSize()\` slots (testnet 3) and \`roundWindow()\` (testnet 1 hour) has passed.`,
);
lines.push('');
lines.push('## Notes');
lines.push('');
lines.push(
  "- The mock computes on cleartexts but emits the same FHE operations, and the plugin prices them with the same table as the on-chain HCULimit contract. Confirm on BSC testnet after deployment (the challenger's Zama integration run).",
);
lines.push(
  '- The minimum rule is sealed: there is no minimum-check transaction any more (no public decryption, no KMS proof). The first `settleStep` computes `met` = qualYes ≥ 3 AND qualNo ≥ 3 (two scalar compares and an `and`) and the divisor select(met, winning, 1); the setup is about one division step deep, but it is counted as 2 so the first call (setup + 11 steps) keeps a wide margin, and settlement still takes 5 calls. Every claim in a settled market runs the same operations: winnings, the refund stakeYes + stakeNo, a select on `met`, and an ACL grant of `met` to the account.',
);
lines.push(
  '- Fee: testnet uses `feeBps = 0`. A non-zero fee is taken from winnings only, and only when the minimum is met: once per market, in the settlement setup step, fee = select(met, (total − winning pool) × feeBps / 10,000, 0) (scalar multiply, division by a plaintext constant), and the multiplier is computed on total − fee. Claims cost the same with or without a fee. With a fee the setup step runs alone in its call, so settlement takes one more call. Fees accrue in an encrypted total nobody can decrypt; Phase 1 has no fee sweep on purpose (a readable per-market fee would reveal the losing pool).',
);
lines.push('');

writeFileSync(join(here, '..', 'HCU_REPORT.md'), lines.join('\n'));
console.log(lines.join('\n'));
