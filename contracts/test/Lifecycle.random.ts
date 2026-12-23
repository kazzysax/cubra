// Randomized lifecycles checked against the plain BigInt reference model (test/helpers/model.ts).
// 64 seeded scenarios: random bettors, hidden and public bets, amounts around the 1 cUSDC minimum, bets the vault
// can't cover, whales, both outcomes, voided markets, imported and community resolution, with and without a fee.
// For every scenario the contracts' results (decrypted in the mock) must equal the model's, and the invariants
// must hold: payouts never exceed the pool, each winner gets at least their stake and at most rounding below the
// exact share, losers get 0, refunds are exact.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { getAddress } from 'viem';

import { DAY, ONE, State, createConnection, deployCubra, type CubraFixture, type Wallet } from './helpers/cubra.js';
import { F, MarketModel, VaultModel, rng, type Side } from './helpers/model.js';

const SCENARIOS = 64;
const FEE_EVERY = 6; // every 6th scenario runs on a deployment with feeBps = 250

type World = { c: CubraFixture; vault: VaultModel; feeBps: bigint };

void describe('Randomized lifecycles vs the reference model', async function () {
  const connection = await createConnection();
  const plain: World = { c: await deployCubra(connection), vault: new VaultModel(), feeBps: 0n };
  const withFee: World = { c: await deployCubra(connection, { feeBps: 250 }), vault: new VaultModel(), feeBps: 250n };

  const totals = {
    met: 0,
    unmet: 0,
    unmetRefundedByClaim: 0,
    timeoutVoid: 0,
    community: 0,
    fee: 0,
    insufficient: 0,
    bets: 0,
    claimFor: 0,
  };

  for (let seed = 1; seed <= SCENARIOS; seed++) {
    void it(`scenario ${String(seed)}`, async function () {
      const world = seed % FEE_EVERY === 0 ? withFee : plain;
      if (world === withFee) totals.fee++;
      await runScenario(world, seed, totals);
    });
  }

  void it('covered the interesting cases', function () {
    console.log('    randomized coverage:', totals);
    assert.ok(totals.met >= 25, 'enough markets that met the minimum');
    assert.ok(totals.unmet >= 5, 'enough markets that missed it');
    assert.ok(totals.unmetRefundedByClaim >= 5, 'enough unmet markets settled and refunded through the claim');
    assert.ok(totals.community >= 5, 'enough community markets');
    assert.ok(totals.fee >= 5, 'enough fee markets');
    assert.ok(totals.insufficient >= 10, 'enough bets the vault could not cover');
    assert.ok(totals.timeoutVoid >= 3, 'enough markets voided by the settlement timeout');
    assert.ok(totals.claimFor >= 100, 'enough claims made for someone else');
  });
});

async function runScenario(world: World, seed: number, totals: Record<string, number>) {
  const { c, vault } = world;
  const r = rng(seed * 7919);
  const pool = c.bettors; // 15 wallets
  const count = r.int(3, Math.min(12, pool.length));
  const shuffled = [...pool].sort(() => r.next() - 0.5);
  const players = shuffled.slice(0, count);
  const aimForMinimum = r.bool(0.75);
  const whale = r.bool(0.15);
  const community = r.bool(0.2);

  // ---- fund: some bettors top up, some don't (their bets may then be uncovered)
  for (const w of players) {
    if (r.bool(0.85)) {
      const amount =
        whale && r.bool(0.3)
          ? BigInt(r.int(1, 1_000_000)) * 1_000n * ONE
          : BigInt(r.int(0, 80)) * ONE + BigInt(r.int(0, 999_999));
      if (amount > 0n) {
        await c.fund(w, amount);
        vault.deposit(c.addr(w), amount);
      }
    }
  }

  // ---- market
  const market = community ? await c.createCommunity(c.creator, DAY) : await c.createImported(DAY);
  const id = market.id;
  const m = new MarketModel(vault, world.feeBps);
  if (community) totals.community++;

  // ---- bets
  const plan: { w: Wallet; side: Side; amount: bigint; hidden: boolean }[] = [];
  if (aimForMinimum) {
    // At least 3 well-funded bettors per side, if we have them.
    players.slice(0, 6).forEach((w, i) => {
      plan.push({
        w,
        side: i % 2 === 0 ? 'yes' : 'no',
        amount: ONE + BigInt(r.int(0, 3_000_000)),
        hidden: r.bool(0.7),
      });
    });
  }
  const extra = r.int(1, count * 2);
  for (let i = 0; i < extra; i++) {
    const w = r.pick(players);
    const kind = r.int(0, 9);
    let amount: bigint;
    if (kind === 0)
      amount = ONE; // exactly the minimum
    else if (kind === 1)
      amount = ONE - 1n; // just below
    else if (kind === 2)
      amount = BigInt(r.int(1, 999_999)); // dust
    else if (kind === 3)
      amount = 10_000n * ONE * BigInt(r.int(1, 100)); // likely more than the balance
    else amount = BigInt(r.int(0, 30)) * ONE + BigInt(r.int(0, 999_999));
    plan.push({ w, side: r.bool() ? 'yes' : 'no', amount, hidden: r.bool(0.65) });
  }
  for (const b of plan) {
    const balanceBefore = vault.balance(c.addr(b.w));
    if (b.hidden) await c.betHidden(b.w, id, b.side === 'yes', b.amount);
    else await c.betPublic(b.w, id, b.side === 'yes', b.amount);
    const debited = m.bet(c.addr(b.w), b.side, b.amount);
    totals.bets++;
    if (debited === 0n && b.amount > 0n && b.amount > balanceBefore) totals.insufficient++;
  }

  // ---- sealed state equals the model (test-only cleartext read)
  const sealed = await c.sealedClear(id);
  assert.equal(sealed.poolYes, m.poolYes, `seed ${String(seed)}: poolYes`);
  assert.equal(sealed.poolNo, m.poolNo, `seed ${String(seed)}: poolNo`);
  assert.equal(BigInt(sealed.qualYes), m.qualYes, `seed ${String(seed)}: qualYes`);
  assert.equal(BigInt(sealed.qualNo), m.qualNo, `seed ${String(seed)}: qualNo`);

  // ---- each bettor's own stakes, decrypted as that bettor
  const bettors = [...new Set(plan.map((b) => b.w))];
  // The public bettor list: each address once, in first-bet order (a Set keeps insertion order), paged.
  assert.equal(await c.markets.read.bettorCount([id]), BigInt(bettors.length), `seed ${String(seed)}: bettorCount`);
  const pageSize = BigInt(rng(seed * 15_485_863).int(1, 8)); // own stream: the scenarios stay as they were
  const listed: string[] = [];
  for (let o = 0n; o < BigInt(bettors.length); o += pageSize) {
    listed.push(...(await c.markets.read.bettorsOf([id, o, pageSize])));
  }
  assert.deepEqual(
    listed,
    bettors.map((w) => getAddress(c.addr(w))),
    `seed ${String(seed)}: bettorsOf`,
  );
  for (const w of bettors) {
    const s = await c.stakes(w, id);
    const p = m.position(c.addr(w));
    assert.equal(s.yes, p.yes, `seed ${String(seed)}: stakeYes`);
    assert.equal(s.no, p.no, `seed ${String(seed)}: stakeNo`);
  }

  // ---- close: the market waits for its outcome at once; the minimum stays sealed (test-only cleartext read)
  const met = await c.closeAndCheck(id);
  assert.equal(met, m.minimumMet(), `seed ${String(seed)}: minimum`);
  assert.equal((await c.markets.read.getMarket([id])).state, State.AwaitingOutcome, 'met or not');
  const outcome = r.bool();
  // Decisions added with the H-01/M-02 fixes draw from their own stream, so the scenarios above stay as they were.
  const r2 = rng(seed * 104_729);
  // Settlement never finishes: voided after settlementTimeout(). Kept rare: user-decryption permits last at most
  // 365 days from the wall clock, so the whole run must stay within a year of chain time (5 of 64 scenarios).
  const stuck = r2.bool(0.06);
  let settled = false;
  if (met) totals.met++;
  else totals.unmet++;
  // Every market is resolved and settled, met or not.
  if (community) {
    await c.wait(c.markets.write.proposeOutcome([id, outcome], { account: c.creator.account }));
    await c.networkHelpers.time.increase(Number(DAY));
    await c.wait(c.markets.write.finalize([id]));
  } else {
    await c.wait(c.markets.write.resolve([id, outcome], { account: c.oracle.account }));
  }
  if (stuck) {
    totals.timeoutVoid++;
    if (r2.bool()) await c.wait(c.markets.write.settleStep([id, 13])); // stuck mid-way, or before the first step
    await c.networkHelpers.time.increase(Number(await c.markets.read.settlementTimeout()));
    await c.wait(c.markets.write.finalize([id]));
    assert.equal((await c.markets.read.getMarket([id])).state, State.Voided);
  } else {
    await c.settle(id, 13);
    assert.equal((await c.markets.read.getMarket([id])).state, State.Settled);
    assert.equal(await c.metClear(id), met, `seed ${String(seed)}: sealed met`);
    if (met) {
      const q = (await c.sealedClear(id)).multiplier;
      assert.equal(q, m.multiplier(outcome), `seed ${String(seed)}: multiplier`);
      assert.ok(q >= 1n << F, 'q >= 2^20');
      assert.ok(q < 1n << 63n, 'q < 2^63');
    } else {
      totals.unmetRefundedByClaim++;
    }
    settled = true;
  }

  // ---- claims
  let paid = 0n;
  for (const w of bettors) {
    const a = c.addr(w);
    // The bettor claims, or the keeper (or anyone) claims for them: the payout goes to the bettor either way.
    const who = r2.int(0, 2);
    if (who === 0) await c.claim(w, id);
    else await c.claimFor(who === 1 ? c.keeper : r2.pick(bettors), id, w);
    if (who !== 0) totals.claimFor++;
    const got = await c.payout(w, id);
    if (settled && met) {
      const expected = m.settledClaim(a, outcome);
      assert.equal(got, expected, `seed ${String(seed)}: payout`);
      const p = m.position(a);
      const stake = outcome ? p.yes : p.no;
      assert.ok(got >= stake, `seed ${String(seed)}: a winner gets at least their stake`);
      const ideal = m.idealPayout(a, outcome);
      assert.ok(got <= ideal, `seed ${String(seed)}: never above the exact share`);
      assert.ok(ideal - got <= (stake >> F) + 1n, `seed ${String(seed)}: rounding loss within stake/2^20 + 1`);
      if (stake === 0n) assert.equal(got, 0n, 'a loser gets an encrypted 0');
      vault.credit(a, got);
    } else {
      // Settled without the minimum (a refund through the same claim), or voided by a timeout.
      assert.equal(got, m.refund(a), `seed ${String(seed)}: refund`);
      if (settled) assert.equal(got, m.settledClaim(a, outcome));
      vault.credit(a, got);
    }
    // The claimer may read the sealed "minimum met" bit of a settled market (and nobody else may).
    if (settled) assert.equal(await c.metAs(w, id), met, `seed ${String(seed)}: met as the claimer`);
    paid += got;
    assert.equal(await c.vaultBalance(w), vault.balance(a), `seed ${String(seed)}: vault balance`);
  }
  if (settled && met) {
    assert.ok(paid + m.fee(outcome) <= m.total, `seed ${String(seed)}: payouts + fee <= pool`);
  } else {
    assert.equal(paid, m.total, `seed ${String(seed)}: refunds are exact`);
  }

  // ---- double claim is blocked: claimFor is a no-op, claim reverts, balances unchanged
  const noop = await c.claimFor(c.keeper, id, bettors[0]);
  assert.equal(noop.logs.length, 0, `seed ${String(seed)}: a second claimFor does nothing`);
  assert.equal(await c.vaultBalance(bettors[0]), vault.balance(c.addr(bettors[0])));
  await c.viem.assertions.revertWithCustomError(
    c.markets.write.claim([id], { account: bettors[0].account }),
    c.markets,
    'CubraAlreadyClaimed',
  );
}
