// HCU guard: every Cubra transaction must stay under both FHEVM limits (20M HCU and 5M HCU depth per transaction)
// with at least 15% margin. Fails if a contract change pushes any call over 85% of either limit.
// The full table with numbers lives in contracts/HCU_REPORT.md (`npm run hcu-report`).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { TransactionReceipt } from 'viem';

import { DAY, ONE, createConnection, deployCubra, type CubraFixture } from './helpers/cubra.js';

const TX_LIMIT = 20_000_000;
const DEPTH_LIMIT = 5_000_000;
const CEILING = 0.85;

void describe('HCU limits (15% margin)', async function () {
  const connection = await createConnection();
  const { fhevm } = connection;

  async function measure(name: string, receipt: TransactionReceipt | Promise<TransactionReceipt>) {
    const r = await receipt;
    const { globalHCU, maxHCUDepth } = await fhevm.computeTransactionHCU(r.transactionHash);
    assert.ok(globalHCU <= TX_LIMIT * CEILING, `${name}: ${String(globalHCU)} HCU is over 85% of 20M`);
    assert.ok(maxHCUDepth <= DEPTH_LIMIT * CEILING, `${name}: depth ${String(maxHCUDepth)} is over 85% of 5M`);
    return { hcu: globalHCU, depth: maxHCUDepth };
  }

  /** One market end to end. `met = false`: only two NO bettors, so the sealed minimum is not met. */
  async function run(c: CubraFixture, met = true) {
    const [a, b, d, e, f, g] = c.bettors;
    for (const w of [a, b, d, e, f, g]) {
      await c.shield(w, 20n * ONE);
      await measure('deposit', c.deposit(w, 20n * ONE));
    }
    await measure('withdraw', c.withdraw(a, ONE));
    const { id } = await c.createImported(DAY);
    await measure('betHidden', c.betHidden(a, id, true, 5n * ONE));
    await measure('betHidden (second bet, same side)', c.betHidden(a, id, true, 5n * ONE));
    await measure('betHidden', c.betHidden(b, id, true, 3n * ONE));
    await measure('betPublic', c.betPublic(d, id, true, 2n * ONE));
    await measure('betHidden (more than the balance)', c.betHidden(e, id, false, 500n * ONE));
    await measure('betHidden', c.betHidden(e, id, false, 4n * ONE));
    await measure('betPublic', c.betPublic(f, id, false, ONE));
    const bettors = [a, b, d, e, f];
    if (met) {
      await measure('betHidden', c.betHidden(g, id, false, 7n * ONE));
      bettors.push(g);
    }
    assert.equal(await c.closeAndCheck(id), met); // no transaction: the market waits for its outcome at close
    await c.wait(c.markets.write.resolve([id, true], { account: c.oracle.account }));
    const calls = await c.settle(id, 1000);
    for (const [i, r] of calls.entries()) await measure(`settleStep call ${String(i + 1)}`, r);
    assert.equal(await c.metClear(id), met);
    for (const [i, w] of bettors.entries()) {
      const label = met ? 'payout' : 'refund, minimum not met';
      if (i % 2 === 0) await measure(`claim (${label})`, c.claim(w, id));
      else await measure(`claimFor by the keeper (${label})`, c.claimFor(c.keeper, id, w));
    }
    return calls.length;
  }

  void it('no fee: every transaction, including each settleStep call, is within the margin; settlement takes 5 calls', async function () {
    const c = await deployCubra(connection);
    assert.equal(await run(c), 5);
  });

  void it('with a fee: same, settlement takes 6 calls (the fee setup runs alone)', async function () {
    const c = await deployCubra(connection, { feeBps: 1000 });
    assert.equal(await run(c), 6);
  });

  void it('minimum not met: the same settlement calls and refund claims, all within the margin (with and without a fee)', async function () {
    assert.equal(await run(await deployCubra(connection), false), 5);
    assert.equal(await run(await deployCubra(connection, { feeBps: 1000 }), false), 6);
  });

  void it('timeout void from Settling (fee reversal) and the refunds after it are within the margin', async function () {
    const c = await deployCubra(connection, { feeBps: 1000 });
    const players = c.bettors.slice(0, 6);
    for (const w of players) await c.fund(w, 10n * ONE);
    const { id } = await c.createImported(DAY);
    for (const [i, w] of players.entries()) await c.betHidden(w, id, i < 3, ONE + BigInt(i));
    assert.equal(await c.closeAndCheck(id), true);
    await c.wait(c.markets.write.resolve([id, true], { account: c.oracle.account }));
    await c.wait(c.markets.write.settleStep([id, 13])); // fee setup
    await c.wait(c.markets.write.settleStep([id, 13]));
    await c.networkHelpers.time.increase(Number(30n * DAY));
    await measure('finalize (void from Settling, fee reversed)', c.wait(c.markets.write.finalize([id])));
    for (const w of players) await measure('claimFor (refund)', c.claimFor(c.keeper, id, w));
  });

  void it('a refund for a bettor on both sides of a market that missed the minimum is within the margin', async function () {
    const c = await deployCubra(connection);
    const [a] = c.bettors;
    await c.fund(a, 5n * ONE);
    const { id } = await c.createImported(DAY);
    await c.betHidden(a, id, true, 2n * ONE);
    await c.betHidden(a, id, false, ONE);
    assert.equal(await c.closeAndCheck(id), false);
    await c.resolveAndSettle(id, true);
    await measure('claim (refund, minimum not met)', c.claim(a, id));
  });

  void it('Phase 2: a round deposit, a full-round claim, a 40-slot batch claim, a withdrawal request, full-round payouts in both modes, a refund and a cancel are within the margin', async function () {
    const c = await deployCubra(connection);
    const max = Number(await c.vault.read.maxRoundSize());
    assert.equal(max, 40);
    // One slot per address per round: 40 distinct wallets and 40 distinct profiles.
    const wallets = await c.extraWallets(max);
    const profiles = await c.extraWallets(max, 100);
    const [p, d, other] = c.bettors;
    const round = await c.vault.read.depositRoundCount();
    for (const [i, w] of wallets.entries()) {
      const r = await c.depositToRound(w, c.addr(i === 0 ? p : other), ONE);
      if (i === 0) await measure('round deposit', r);
    }
    assert.ok((await c.vault.read.depositRound([round])).closed, 'a full round closes by itself');
    await measure(
      'claimDepositRound (full round)',
      c.wait(c.vault.write.claimDepositRound([round], { account: p.account })),
    );
    // P2-R-02: claimDepositRounds over 2 closed rounds of 20 slots (40 in all) costs what one full-round claim does.
    const batch: bigint[] = [];
    for (let k = 0; k < 2; k++) {
      batch.push(await c.vault.read.depositRoundCount());
      for (const [i, w] of wallets.slice(20 * k, 20 * k + 20).entries())
        await c.depositToRound(w, c.addr(i === 0 ? p : other), ONE);
      await c.networkHelpers.time.increase(Number(await c.vault.read.roundWindow()));
      await c.wait(c.vault.write.closeDepositRound());
    }
    await measure(
      'claimDepositRounds (2 rounds, 40 slots)',
      c.wait(c.vault.write.claimDepositRounds([batch], { account: p.account })),
    );
    for (const q of profiles) await c.fund(q, 2n * ONE);
    for (const toUSDC of [false, true]) {
      const wr = await c.vault.read.withdrawalRoundCount();
      for (const [i, q] of profiles.entries()) {
        const r = await c.requestWithdrawal(q, ONE, c.addr(i === 0 ? d : other), toUSDC);
        if (i === 0) await measure('requestWithdrawal', r);
      }
      await measure(
        `payOut (full round, ${toUSDC ? 'USDC' : 'cUSDC'})`,
        c.wait(c.vault.write.payOut([wr, c.addr(d)], { account: c.keeper.account })),
      );
    }
    // Stuck rounds: a refund and a cancel.
    await c.depositToRound(wallets[0], c.addr(p), ONE);
    await c.fund(profiles[0], ONE);
    await c.requestWithdrawal(profiles[0], ONE, c.addr(d), false);
    await c.networkHelpers.time.increase(Number(await c.vault.read.stuckTimeout()));
    const [, dr] = await c.vault.read.currentDepositRound();
    const [, wr] = await c.vault.read.currentWithdrawalRound([false]);
    await measure('refundDeposit', c.wait(c.vault.write.refundDeposit([dr], { account: wallets[0].account })));
    await measure('cancelWithdrawal', c.wait(c.vault.write.cancelWithdrawal([wr], { account: profiles[0].account })));
  });

  void it('16 division steps in one call exceed the real depth limit (the harness probe the step size is chosen against)', async function () {
    const c = await deployCubra(connection, { harness: true });
    const [a, b, d, e, f, g] = c.bettors;
    for (const w of [a, b, d, e, f, g]) await c.fund(w, 10n * ONE);
    const { id } = await c.createImported(DAY);
    for (const [i, w] of [a, b, d, e, f, g].entries()) await c.betHidden(w, id, i < 3, ONE + BigInt(i));
    assert.equal(await c.closeAndCheck(id), true);
    await c.wait(c.markets.write.resolve([id, false], { account: c.oracle.account }));
    await c.wait(c.markets.write.settleStep([id, 1])); // setup + 0 steps beyond it
    const harness = await c.viem.getContractAt('CubraMarketsHarness', c.markets.address);
    await c.wait(harness.write.setStepsPerTx([16]));
    // 0xfc344870 = HCUTransactionDepthLimitExceeded() from Zama's HCULimit contract.
    await assert.rejects(c.wait(c.markets.write.settleStep([id, 16])), /HCUTransactionDepthLimitExceeded|0xfc344870/);
    await c.wait(harness.write.setStepsPerTx([13]));
    await measure('settleStep (13 steps, no setup)', c.wait(c.markets.write.settleStep([id, 13])));
  });
});
