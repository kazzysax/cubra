// The challenger's liveness findings (review/challenge/FINDINGS.md), all fixed and turned into regression tests
// (they PASS when the fix holds): H-01 for Resolved/Settling (anyone voids after settlementTimeout(), the admin may
// lower settleStepsPerTx()), H-01 for CheckRequested (gone with the H-02 fix: no public minimum check, so no KMS
// proof to wait for; a closed market waits for its outcome at once and voids resolutionTimeout() after close),
// and L-01 (an undecided challenge costs the challenger its bond).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DAY, ONE, State, createConnection, deployCubra, type CubraFixture } from '../helpers/cubra.js';

void describe('challenge: liveness and stuck funds', async function () {
  const connection = await createConnection();
  const { networkHelpers } = connection;

  async function filled(c: CubraFixture) {
    const players = c.bettors.slice(0, 6);
    for (const w of players) await c.fund(w, 10n * ONE);
    const { id } = await c.createImported(DAY);
    for (const [i, w] of players.entries()) await c.betHidden(w, id, i < 3, 2n * ONE + BigInt(i));
    return { id, players };
  }

  void it('regression H-01: if settleStep exceeds the chain’s HCU limit, the admin lowers the step size and settlement finishes', async function () {
    // The harness stands in for a deployment whose step size turned out too large for the chain (16 steps hit
    // the depth limit exactly as 13 would on a chain pricing depth about 1.21x the mock).
    const c = await deployCubra(connection, { harness: true });
    const { id, players } = await filled(c);
    assert.equal(await c.closeAndCheck(id), true);
    await c.wait(c.markets.write.resolve([id, true], { account: c.oracle.account }));
    await c.wait(c.markets.write.settleStep([id, 1])); // the setup step alone
    const harness = await c.viem.getContractAt('CubraMarketsHarness', c.markets.address);
    await c.wait(harness.write.setStepsPerTx([16]));
    const steps = await c.markets.read.settleStepsPerTx();
    await assert.rejects(
      c.wait(c.markets.write.settleStep([id, steps])),
      /HCUTransactionDepthLimitExceeded|0xfc344870/,
    );

    await c.wait(c.markets.write.setSettleStepsPerTx([13]));
    await c.settle(id, await c.markets.read.settleStepsPerTx());
    assert.equal((await c.markets.read.getMarket([id])).state, State.Settled);
    for (const w of players) await c.claim(w, id);
  });

  void it('regression H-01: a resolved market nobody can settle is voided by anyone after settlementTimeout(), every stake refunded', async function () {
    const c = await deployCubra(connection, { harness: true });
    const { id, players } = await filled(c);
    assert.equal(await c.closeAndCheck(id), true);
    await c.wait(c.markets.write.resolve([id, true], { account: c.oracle.account }));
    await c.wait(c.markets.write.settleStep([id, 1]));
    const harness = await c.viem.getContractAt('CubraMarketsHarness', c.markets.address);
    await c.wait(harness.write.setStepsPerTx([16]));
    await assert.rejects(c.wait(c.markets.write.settleStep([id, 16])), /HCUTransactionDepthLimitExceeded|0xfc344870/);

    await networkHelpers.time.increase(Number(30n * DAY));
    assert.equal((await c.markets.read.getMarket([id])).state, State.Settling);
    await c.wait(c.markets.write.finalize([id], { account: c.bettors[9].account }));
    assert.equal((await c.markets.read.getMarket([id])).state, State.Voided);
    for (const [i, w] of players.entries()) {
      await c.claimFor(c.keeper, id, w);
      assert.equal(await c.payout(w, id), 2n * ONE + BigInt(i), 'exact refund');
    }
  });

  void it('regression H-01 (CheckRequested): no step waits on a KMS proof any more; a closed market nobody resolves is voided by anyone resolutionTimeout() after close, every stake refunded', async function () {
    const c = await deployCubra(connection);
    const { id, players } = await filled(c);
    const fns = c.markets.abi.filter((x) => x.type === 'function').map((x) => x.name as string);
    for (const gone of ['requestMinimumCheck', 'finalizeMinimumCheck']) assert.equal(fns.includes(gone), false);
    const m = await c.markets.read.getMarket([id]);
    await networkHelpers.time.increaseTo(m.closeTime);
    // Closed: waiting for its outcome at once, with a public way out.
    assert.equal((await c.markets.read.getMarket([id])).state, State.AwaitingOutcome);
    const [, , voidableAfter] = await c.markets.read.deadlines([id]);
    assert.equal(voidableAfter, m.closeTime + (await c.markets.read.resolutionTimeout()));
    // The oracle never resolves (or a relayer, the KMS, anything else is down: nothing here needs them).
    await networkHelpers.time.increaseTo(voidableAfter - 2n);
    await c.viem.assertions.revertWithCustomError(c.markets.write.finalize([id]), c.markets, 'CubraTooEarly');
    await networkHelpers.time.increaseTo(voidableAfter);
    await c.wait(c.markets.write.finalize([id], { account: c.bettors[9].account }));
    assert.equal((await c.markets.read.getMarket([id])).state, State.Voided);
    for (const [i, w] of players.entries()) {
      await c.claimFor(c.keeper, id, w);
      assert.equal(await c.payout(w, id), 2n * ONE + BigInt(i), 'exact refund');
    }
  });

  void it('regression L-01: challenging a correct proposal is not free: if the oracle never decides, the void sends the challenger’s bond to the creator', async function () {
    const c = await deployCubra(connection);
    const players = c.bettors.slice(0, 6);
    for (const w of players) await c.fund(w, 10n * ONE);
    const { id } = await c.createCommunity();
    for (const [i, w] of players.entries()) await c.betHidden(w, id, i < 3, 2n * ONE);
    assert.equal(await c.closeAndCheck(id), true);
    await c.wait(c.markets.write.proposeOutcome([id, true], { account: c.creator.account }));

    const griefer = c.challenger;
    const bond = await c.markets.read.challengeBond();
    await c.wait(c.usdc.write.mint([c.addr(griefer), bond]));
    await c.wait(c.usdc.write.approve([c.markets.address, bond], { account: griefer.account }));
    const before = await c.usdc.read.balanceOf([c.addr(griefer)]);
    await c.wait(c.markets.write.challenge([id], { account: griefer.account }));
    const creatorBefore = await c.usdc.read.balanceOf([c.addr(c.creator)]);

    const [, , voidableAfter] = await c.markets.read.deadlines([id]);
    await networkHelpers.time.increaseTo(voidableAfter);
    await c.wait(c.markets.write.finalize([id]));
    assert.equal((await c.markets.read.getMarket([id])).state, State.Voided);
    assert.equal(await c.usdc.read.balanceOf([c.addr(griefer)]), before - bond, 'the griefer lost the bond');
    assert.equal(
      await c.usdc.read.balanceOf([c.addr(c.creator)]),
      creatorBefore + (await c.markets.read.creatorBond()) + bond,
      'the creator got both bonds',
    );
  });
});
