// The market maker: batched, encrypted orders; one price move per batch; shares that pay 1 cUSDC; refunds; reveals;
// and what stays unreadable. Runs on the FHEVM mock.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { type Hex, getAddress, parseAbi, parseEventLogs, zeroHash } from 'viem';

import {
  BatchState,
  DAY,
  LIQUIDITY,
  ONE,
  State,
  createConnection,
  deployCubra,
  type CubraFixture,
  type Wallet,
} from './helpers/cubra.js';

const ACL_EVENTS = parseAbi([
  'event Allowed(address indexed caller, address indexed account, bytes32 handle)',
  'event AllowedForDecryption(address indexed caller, bytes32[] handlesList)',
]);

/** The largest noise on one side: under 2^26 shares at the batch's opening price. */
const noiseMax = (price: number) => ((1n << 26n) * BigInt(price)) / 10_000n;
const shares = (amount: bigint, price: number) => (amount * 10_000n) / BigInt(price);

void describe('CubraMarkets', async function () {
  const connection = await createConnection();

  async function funded(n = 6, each = 100n * ONE) {
    const c = await deployCubra(connection);
    const players = c.bettors.slice(0, n);
    for (const w of players) await c.fund(w, each);
    return { c, players };
  }

  async function orders(c: CubraFixture, id: bigint, plan: [Wallet, boolean, bigint][]) {
    for (const [w, yes, amount] of plan) await c.betHidden(w, id, yes, amount);
  }

  void it('a batch needs three accounts and its window; then the odds move once and everyone fills at one price', async function () {
    const { c, players } = await funded();
    const [a, b, d] = players;
    const { id } = await c.createImported();
    await c.networkHelpers.mine();
    await orders(c, id, [
      [a, true, 60n * ONE],
      [b, true, 40n * ONE],
    ]);
    await c.networkHelpers.time.increase(301);
    await c.viem.assertions.revertWithCustomError(c.markets.write.closeBatch([id]), c.markets, 'CubraBatchNotReady');
    assert.equal((await c.markets.read.getMarket([id])).price, 5_000, 'nothing moved');

    await c.betHidden(d, id, false, 20n * ONE);
    const { batch, totalYes, totalNo } = await c.fillBatch(id);
    // The published totals are the real ones plus the market maker's noise, never less.
    assert.ok(totalYes >= 100n * ONE && totalYes < 100n * ONE + noiseMax(5_000));
    assert.ok(totalNo >= 20n * ONE && totalNo < 20n * ONE + noiseMax(5_000));
    assert.equal(batch.state, BatchState.Priced);
    assert.equal(batch.openPrice, 5_000);
    assert.ok(batch.fillPrice > 5_000, 'more YES demand than NO raises the price');
    assert.equal(batch.newPrice, 2 * batch.fillPrice - 5_000);
    assert.equal((await c.markets.read.getMarket([id])).price, batch.newPrice);

    // Winners are paid one cUSDC a share; the loser gets nothing.
    await c.close(id);
    await c.resolveFinal(id, true);
    for (const w of [a, b, d]) await c.claim(w, id);
    assert.equal(await c.vaultBalance(a), 40n * ONE + shares(60n * ONE, batch.fillPrice));
    assert.equal(await c.vaultBalance(b), 60n * ONE + shares(40n * ONE, batch.fillPrice));
    assert.equal(await c.vaultBalance(d), 80n * ONE);
    await c.viem.assertions.revertWithCustomError(
      c.markets.write.claim([id], { account: a.account }),
      c.markets,
      'CubraAlreadyClaimed',
    );
  });

  void it('orders in later batches add up, and buying both sides in turn makes no sure profit', async function () {
    const { c, players } = await funded(3, 500n * ONE);
    const [a, b, d] = players;
    const { id } = await c.createImported(10n * DAY);
    await c.networkHelpers.mine();
    await orders(c, id, [
      [a, true, 200n * ONE],
      [b, true, ONE],
      [d, false, ONE],
    ]);
    const first = await c.fillBatch(id);
    await orders(c, id, [
      [a, false, 200n * ONE],
      [b, true, ONE],
      [d, false, ONE],
    ]);
    const second = await c.fillBatch(id);
    assert.equal(second.batch.openPrice, first.batch.newPrice);
    assert.ok(second.batch.newPrice < first.batch.newPrice);
    const p = await c.position(a, id);
    assert.equal(p.sharesYes, shares(200n * ONE, first.batch.fillPrice), 'booked when the account ordered again');
    assert.equal(p.pendingBatch, 2);
    await c.close(id);
    await c.resolveFinal(id, true);
    await c.claim(a, id);
    // a paid 400 for both sides; whichever wins, a gets back less than 400 plus the noise's small drift.
    const no = shares(200n * ONE, 10_000 - second.batch.fillPrice);
    const yes = p.sharesYes;
    assert.ok((yes < no ? yes : no) < 420n * ONE);
    assert.equal(await c.vaultBalance(a), 100n * ONE + yes);
  });

  void it('an order that waits can be taken back, and a batch that never fills is refunded with the claim', async function () {
    const { c, players } = await funded();
    const [a, b] = players;
    const { id } = await c.createImported();
    await c.networkHelpers.mine();
    await orders(c, id, [
      [a, true, 30n * ONE],
      [b, false, 25n * ONE],
    ]);
    await c.wait(c.markets.write.cancelOrder([id], { account: a.account }));
    assert.equal(await c.vaultBalance(a), 100n * ONE);
    await c.viem.assertions.revertWithCustomError(
      c.markets.write.cancelOrder([id], { account: a.account }),
      c.markets,
      'CubraNoOrder',
    );
    await c.close(id);
    await c.resolveFinal(id, true);
    assert.equal((await c.markets.read.getBatch([id, 0n])).state, BatchState.Refunded);
    await c.claim(b, id);
    assert.equal(await c.vaultBalance(b), 100n * ONE);
    assert.equal((await c.markets.read.getMarket([id])).state, State.Resolved);
  });

  void it('closing early refunds orders that were not yet closed for pricing', async function () {
    const { c, players } = await funded();
    const [a, b, d] = players;
    const { id } = await c.createImported();
    await c.networkHelpers.mine();
    await orders(c, id, [
      [a, true, 10n * ONE],
      [b, true, 10n * ONE],
      [d, false, 10n * ONE],
    ]);
    await c.wait(c.markets.write.closeNow([id], { account: c.oracle.account }));
    assert.equal((await c.markets.read.getBatch([id, 0n])).state, BatchState.Refunded);
    await c.resolveFinal(id, true);
    for (const w of [a, b, d]) {
      await c.claim(w, id);
      assert.equal(await c.vaultBalance(w), 100n * ONE);
    }
  });

  void it('a batch the market maker cannot back is refunded in each position', async function () {
    const c = await deployCubra(connection, { marketLiquidity: ONE });
    const players = c.bettors.slice(0, 3);
    for (const w of players) await c.fund(w, 400n * ONE);
    const { id } = await c.createImported(DAY, 'Long shot?', 500);
    await c.networkHelpers.mine();
    for (const w of players) await c.betHidden(w, id, true, 300n * ONE);
    await c.fillBatch(id);
    await c.close(id);
    await c.resolveFinal(id, true);
    for (const w of players) {
      await c.claim(w, id);
      assert.equal(await c.vaultBalance(w), 400n * ONE);
    }
  });

  void it('a voided market returns every stake', async function () {
    const { c, players } = await funded();
    const [a, b, d] = players;
    const { id } = await c.createImported();
    await c.networkHelpers.mine();
    await orders(c, id, [
      [a, true, 10n * ONE],
      [b, true, 20n * ONE],
      [d, false, 30n * ONE],
    ]);
    await c.fillBatch(id);
    await c.betHidden(a, id, false, 5n * ONE);
    await c.networkHelpers.time.increase(32n * DAY);
    await c.wait(c.markets.write.finalize([id]));
    for (const w of [a, b, d]) {
      await c.claim(w, id);
      assert.equal(await c.vaultBalance(w), 100n * ONE);
    }
  });

  void it('a bettor can reveal side and amount; everything else stays readable by its owner alone', async function () {
    const { c, players } = await funded();
    const [a, b, d] = players;
    const start = await c.publicClient.getBlockNumber();
    const { id } = await c.createImported();
    await c.networkHelpers.mine();
    await orders(c, id, [
      [a, true, 10n * ONE],
      [b, true, 20n * ONE],
      [d, false, 30n * ONE],
    ]);
    const { batch } = await c.fillBatch(id);
    await c.wait(c.markets.write.reveal([id, true, true], { account: a.account }));
    const shown = await c.markets.read.revealOf([id, c.addr(a)]);
    const dec = await c.fhevm.client.decryptPublicValuesWithSignatures({ encryptedValues: [shown.yes, shown.no] });
    assert.deepEqual(
      dec.clearValues.map((v) => BigInt(v.value as bigint)),
      [10n * ONE, 0n],
    );

    const logs = await c.publicClient.getLogs({ address: c.acl, fromBlock: start });
    const acl = parseEventLogs({ abi: ACL_EVENTS, logs });
    const publicHandles = new Set(
      acl.flatMap((e) => (e.eventName === 'AllowedForDecryption' ? [...e.args.handlesList] : [])),
    );
    assert.deepEqual(publicHandles, new Set([batch.totalYes, batch.totalNo, shown.yes, shown.no]));

    const [batchYes, batchNo, owedYes, owedNo, collected] = await c.markets.read.sealedHandles([id]);
    for (const h of [batchYes, batchNo, owedYes, owedNo, collected] as Hex[]) {
      assert.notEqual(h, zeroHash);
      for (const w of [a, b, d, c.admin, c.oracle, c.keeper]) {
        assert.equal(await c.isAllowed(h, getAddress(c.addr(w))), false, 'nobody may read the book');
      }
    }
    const theirs = await c.markets.read.positionOf([id, c.addr(b)]);
    assert.equal(await c.isAllowed(theirs.pendingYes, getAddress(c.addr(a))), false);
    assert.equal(await c.isAllowed(theirs.pendingYes, getAddress(c.addr(b))), true);
  });

  void it('team markets need liquidity; a community creator backs their own and gets it back if unused', async function () {
    const c = await deployCubra(connection, { freeLiquidity: 0n });
    const [a] = c.bettors;
    await c.fund(a, 10n * ONE);
    const team = await c.createImported();
    await c.networkHelpers.mine();
    await c.viem.assertions.revertWithCustomError(
      c.betHidden(a, team.id, true, ONE) as Promise<never>,
      c.markets,
      'CubraNoLiquidity',
    );
    const mine = await c.createCommunity();
    await c.close(mine.id);
    await c.wait(c.markets.write.proposeOutcome([mine.id, true], { account: c.creator.account }));
    await c.networkHelpers.time.increase(DAY);
    await c.wait(c.markets.write.finalize([mine.id]));
    assert.equal(await c.markets.read.bondCreditOf([c.addr(c.creator)]), LIQUIDITY + 10n * ONE);
  });
});
