// Regression tests for the Dec 25 review: each one is a reviewer PoC that must no longer reproduce, or the new
// behaviour that replaces it.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DAY, ONE, State, createConnection, deployCubra, type CubraFixture } from '../helpers/cubra.js';

void describe('review fixes', async function () {
  const connection = await createConnection();
  const { networkHelpers, viem } = connection;

  async function fixture() {
    const c = await deployCubra(connection);
    for (const w of c.bettors.slice(0, 3)) await c.fund(w, 100n * ONE);
    return c;
  }
  const state = async (c: CubraFixture, id: bigint) => (await c.markets.read.getMarket([id])).state;
  type MarketsError = Extract<CubraFixture['markets']['abi'][number], { type: 'error' }>['name'];
  const reverts = (p: Promise<unknown>, c: CubraFixture, error: MarketsError) =>
    viem.assertions.revertWithCustomError(p as Promise<`0x${string}`>, c.markets, error);

  async function challenge(c: CubraFixture, id: bigint) {
    const bond = await c.markets.read.challengeBond();
    await c.wait(c.usdc.write.mint([c.addr(c.challenger), bond]));
    await c.wait(c.usdc.write.approve([c.markets.address, bond], { account: c.challenger.account }));
    await c.wait(c.markets.write.challenge([id], { account: c.challenger.account }));
    return bond;
  }

  void it('H-03: the oracle can close betting early; nobody else can, and only while open', async function () {
    const c = await networkHelpers.loadFixture(fixture);
    const { id, closeTime } = await c.createImported();
    await networkHelpers.mine();
    await c.betHidden(c.bettors[0], id, true, 10n * ONE);
    await reverts(c.markets.write.closeNow([id], { account: c.admin.account }), c, 'CubraNotOracle');
    await c.wait(c.markets.write.closeNow([id], { account: c.oracle.account }));
    assert.ok((await c.markets.read.getMarket([id])).closeTime < closeTime);
    assert.equal(await state(c, id), State.AwaitingOutcome);
    await assert.rejects(c.betPublic(c.bettors[1], id, true, ONE), /CubraBettingClosed|reverted/);
    await reverts(c.markets.write.closeNow([id], { account: c.oracle.account }), c, 'CubraWrongState');
  });

  void it('R2: an imported outcome is a proposal; it can be challenged and the oracle replaced before it is final', async function () {
    const c = await networkHelpers.loadFixture(fixture);
    const { id, closeTime } = await c.createImported();
    await networkHelpers.time.increaseTo(closeTime);
    await c.wait(c.markets.write.resolve([id, false], { account: c.oracle.account }));
    assert.equal(await state(c, id), State.Proposed);
    await reverts(c.markets.write.settleStep([id, 13]), c, 'CubraWrongState');
    await reverts(c.markets.write.finalize([id]), c, 'CubraTooEarly');
    const bond = await challenge(c, id);
    await c.wait(c.markets.write.setOracle([c.addr(c.keeper)], { account: c.admin.account }));
    await c.wait(c.markets.write.decideChallenge([id, true], { account: c.keeper.account }));
    assert.equal((await c.markets.read.getMarket([id])).outcome, true);
    assert.equal(await c.markets.read.bondCreditOf([c.addr(c.challenger)]), bond, 'own bond back, no creator bond');
  });

  void it('imported: a failed challenge forfeits the bond to the admin, never touching other bonds', async function () {
    const c = await networkHelpers.loadFixture(fixture);
    await c.createCommunity(); // another market's creator bond sits in the contract
    const { id, closeTime } = await c.createImported();
    await networkHelpers.time.increaseTo(closeTime);
    await c.wait(c.markets.write.resolve([id, true], { account: c.oracle.account }));
    const bond = await challenge(c, id);
    await c.wait(c.markets.write.decideChallenge([id, true], { account: c.oracle.account }));
    assert.equal(await c.markets.read.bondCreditOf([c.addr(c.admin)]), bond);
    assert.equal(await c.markets.read.bondCreditOf([c.addr(c.challenger)]), 0n);
    await c.wait(c.markets.write.withdrawBonds({ account: c.admin.account }));
    assert.equal(await c.usdc.read.balanceOf([c.markets.address]), await c.markets.read.creatorBond());
  });

  void it('R3: oracle silence returns each bond to its owner', async function () {
    const c = await networkHelpers.loadFixture(fixture);
    const { id, closeTime } = await c.createCommunity();
    await networkHelpers.time.increaseTo(closeTime);
    await c.wait(c.markets.write.proposeOutcome([id, true], { account: c.creator.account }));
    const bond = await challenge(c, id);
    await networkHelpers.time.increaseTo(closeTime + 30n * DAY);
    await c.wait(c.markets.write.finalize([id]));
    assert.equal(await c.markets.read.bondCreditOf([c.addr(c.creator)]), await c.markets.read.creatorBond());
    assert.equal(await c.markets.read.bondCreditOf([c.addr(c.challenger)]), bond);
  });

  void it('a late challenge cannot be voided before the oracle has had 7 days', async function () {
    const c = await networkHelpers.loadFixture(fixture);
    const { id, closeTime } = await c.createImported();
    await networkHelpers.time.increaseTo(closeTime + 30n * DAY - 100n);
    await c.wait(c.markets.write.resolve([id, true], { account: c.oracle.account }));
    await challenge(c, id);
    await networkHelpers.time.increase(7n * DAY);
    await reverts(c.markets.write.finalize([id]), c, 'CubraTooEarly');
    await networkHelpers.time.increase(2n * DAY);
    await c.wait(c.markets.write.finalize([id]));
    assert.equal(await state(c, id), State.Voided);
  });

  void it('R4: a market cannot stay open for more than a year', async function () {
    const c = await networkHelpers.loadFixture(fixture);
    await assert.rejects(c.createCommunity(c.creator, 36_500n * DAY), /CubraInvalidParameter/);
    await assert.rejects(c.createImported(366n * DAY), /CubraInvalidParameter/);
    await c.createImported(364n * DAY);
  });

  void it('bonds are credited, not pushed, and can be withdrawn once', async function () {
    const c = await networkHelpers.loadFixture(fixture);
    const { id, closeTime } = await c.createCommunity();
    await networkHelpers.time.increaseTo(closeTime);
    await c.wait(c.markets.write.proposeOutcome([id, true], { account: c.creator.account }));
    await networkHelpers.time.increase(DAY);
    const creator = c.addr(c.creator);
    const before = await c.usdc.read.balanceOf([creator]);
    await c.wait(c.markets.write.finalize([id]));
    assert.equal(await c.usdc.read.balanceOf([creator]), before, 'nothing pushed');
    await c.wait(c.markets.write.withdrawBonds({ account: c.creator.account }));
    assert.equal(await c.usdc.read.balanceOf([creator]), before + (await c.markets.read.creatorBond()));
    await reverts(c.markets.write.withdrawBonds({ account: c.creator.account }), c, 'CubraNoBondCredit');
  });

  void it('R5: ownership of the markets cannot be renounced', async function () {
    const c = await networkHelpers.loadFixture(fixture);
    await reverts(c.markets.read.renounceOwnership({ account: c.admin.account }), c, 'CubraRenounceDisabled');
  });
});
