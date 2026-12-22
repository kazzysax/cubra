// Challenger proofs of concept: states a market can't leave. CubraMarkets' only escape hatch, finalize() after
// resolutionTimeout(), covers AwaitingOutcome and Challenged. A market stuck in CheckRequested (the KMS proof never
// comes) or in Resolved/Settling (settleStep can't run within the chain's HCU limits) keeps every stake locked
// forever. Each test PASSES when the problem is shown. Findings H-02 and L-04 in review/challenge/FINDINGS.md.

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

  void it('challenge: if settleStep ever exceeds the chain’s HCU limit, a resolved market is locked forever: no void, no claim, and the step size is a constant', async function () {
    // The harness stands in for a chain that prices HCU depth about 20% above the mock (13 steps use 4.16M of
    // the 5M depth limit; at 1.21x they would revert exactly like 16 steps do here). settleStepsPerTx() is a
    // compile-time 13 in CubraMarkets, so nobody could lower it after deployment.
    const c = await deployCubra(connection, { harness: true });
    const { id, players } = await filled(c);
    assert.equal(await c.closeAndCheck(id), true);
    await c.wait(c.markets.write.resolve([id, true], { account: c.oracle.account }));
    await c.wait(c.markets.write.settleStep([id, 1])); // the setup step alone
    const harness = await c.viem.getContractAt('CubraMarketsHarness', c.markets.address);
    await c.wait(harness.write.setStepsPerTx([16]));
    await assert.rejects(c.wait(c.markets.write.settleStep([id, 16])), /HCUTransactionDepthLimitExceeded|0xfc344870/);

    // Months later: still Settling. finalize() only voids AwaitingOutcome/Challenged; claim() needs Settled.
    await networkHelpers.time.increase(Number(365n * DAY));
    assert.equal((await c.markets.read.getMarket([id])).state, State.Settling);
    await c.viem.assertions.revertWithCustomError(c.markets.write.finalize([id]), c.markets, 'CubraWrongState');
    await c.viem.assertions.revertWithCustomError(
      c.markets.write.claim([id], { account: players[0].account }),
      c.markets,
      'CubraWrongState',
    );
  });

  void it('challenge: a market whose minimum-check proof never arrives (KMS or relayer down) stays in CheckRequested forever with every stake locked', async function () {
    const c = await deployCubra(connection);
    const { id, players } = await filled(c);
    const m = await c.markets.read.getMarket([id]);
    await networkHelpers.time.increaseTo(m.closeTime);
    await c.wait(c.markets.write.requestMinimumCheck([id], { account: c.keeper.account }));
    // No finalizeMinimumCheck: the public decryption never comes back.
    await networkHelpers.time.increase(Number(365n * DAY));
    assert.equal((await c.markets.read.getMarket([id])).state, State.CheckRequested);
    await c.viem.assertions.revertWithCustomError(c.markets.write.finalize([id]), c.markets, 'CubraWrongState');
    await c.viem.assertions.revertWithCustomError(
      c.markets.write.claim([id], { account: players[0].account }),
      c.markets,
      'CubraWrongState',
    );
    const [, , voidableAfter] = await c.markets.read.deadlines([id]);
    assert.equal(voidableAfter, 0n, 'deadlines() offers no void time either');
  });

  void it('challenge: anyone can cancel a correctly proposed community market for free if the oracle does not decide the challenge within 30 days (the challenger gets the bond back)', async function () {
    const c = await deployCubra(connection);
    const players = c.bettors.slice(0, 6);
    for (const w of players) await c.fund(w, 10n * ONE);
    const { id } = await c.createCommunity();
    for (const [i, w] of players.entries()) await c.betHidden(w, id, i < 3, 2n * ONE);
    assert.equal(await c.closeAndCheck(id), true);
    await c.wait(c.markets.write.proposeOutcome([id, true], { account: c.creator.account }));

    // The griefer (on testnet the bond token is free to mint) challenges a correct proposal.
    const griefer = c.challenger;
    const bond = await c.markets.read.challengeBond();
    await c.wait(c.usdc.write.mint([c.addr(griefer), bond]));
    await c.wait(c.usdc.write.approve([c.markets.address, bond], { account: griefer.account }));
    const before = await c.usdc.read.balanceOf([c.addr(griefer)]);
    await c.wait(c.markets.write.challenge([id], { account: griefer.account }));

    // The oracle doesn't get to it within resolutionTimeout(): anyone voids the market, bonds come back.
    const [, , voidableAfter] = await c.markets.read.deadlines([id]);
    await networkHelpers.time.increaseTo(voidableAfter);
    await c.wait(c.markets.write.finalize([id]));
    assert.equal((await c.markets.read.getMarket([id])).state, State.Voided);
    assert.equal(await c.usdc.read.balanceOf([c.addr(griefer)]), before, 'the griefer lost nothing');
  });
});
