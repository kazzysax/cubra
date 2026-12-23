// CubraMarkets unit tests: every function and state transition, permissions, deadlines, bonds, settlement and
// claims. Privacy (ACL, events, public values) has its own file: Privacy.ts.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { getAddress, parseEventLogs, zeroAddress, zeroHash } from 'viem';

import {
  DAY,
  HOUR,
  Kind,
  ONE,
  State,
  createConnection,
  deployCubra,
  logShape,
  type CubraFixture,
  type Wallet,
} from './helpers/cubra.js';

const NEVER = 2n ** 63n;

void describe('CubraMarkets', async function () {
  const connection = await createConnection();
  const { networkHelpers, viem } = connection;

  async function funded() {
    const c = await deployCubra(connection);
    for (const w of c.bettors.slice(0, 8)) await c.fund(w, 100n * ONE);
    return c;
  }
  const fixture = () => funded();

  /** A market with 3 YES and 3 NO bettors (hidden and public), minimum met, still open. */
  async function filledMarket(c: CubraFixture, community = false) {
    const m = community ? await c.createCommunity() : await c.createImported();
    const [b1, b2, b3, b4, b5, b6] = c.bettors;
    await c.betHidden(b1, m.id, true, 10n * ONE);
    await c.betHidden(b2, m.id, true, 20n * ONE);
    await c.betPublic(b3, m.id, true, 5n * ONE);
    await c.betHidden(b4, m.id, false, 7n * ONE);
    await c.betHidden(b5, m.id, false, 3n * ONE);
    await c.betPublic(b6, m.id, false, 2n * ONE);
    return m;
  }

  async function awaitingMarket(c: CubraFixture, community = false) {
    const m = await filledMarket(c, community);
    assert.equal(await c.closeAndCheck(m.id), true);
    return m;
  }

  // ================================================================ deployment

  void describe('deployment and parameters', function () {
    void it('exposes every parameter', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const m = c.markets;
      assert.equal(getAddress(await m.read.vault()), getAddress(c.vault.address));
      assert.equal(getAddress(await m.read.oracle()), getAddress(c.addr(c.oracle)));
      assert.equal(getAddress(await m.read.owner()), getAddress(c.addr(c.admin)));
      assert.equal(getAddress(await m.read.bondToken()), getAddress(c.usdc.address));
      assert.equal(await m.read.creatorBond(), 10n * ONE);
      assert.equal(await m.read.challengeBond(), 10n * ONE);
      assert.equal(await m.read.challengeWindow(), DAY);
      assert.equal(await m.read.creatorDeadline(), 2n * DAY);
      assert.equal(await m.read.feeBps(), 0);
      assert.equal(await m.read.minBettors(), 3);
      assert.equal(await m.read.minStake(), ONE);
      assert.equal(await m.read.settleStepsPerTx(), 13);
      assert.equal(await m.read.resolutionTimeout(), 30n * DAY);
      assert.equal(await m.read.settlementTimeout(), 30n * DAY);
      assert.equal(await m.read.pendingOwner(), zeroAddress);
      assert.equal(await m.read.marketCount(), 0n);
    });

    void it('rejects bad parameters', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const base = {
        vault: c.vault.address,
        bondToken: c.usdc.address,
        oracle: c.addr(c.oracle),
        admin: c.addr(c.admin),
        creatorBond: ONE,
        challengeBond: ONE,
        challengeWindow: DAY,
        creatorDeadline: DAY,
        feeBps: 0,
      };
      for (const bad of [
        { vault: zeroAddress },
        { bondToken: zeroAddress },
        { oracle: zeroAddress },
        { challengeWindow: 0n },
        { creatorDeadline: 0n },
        { feeBps: 1001 },
      ]) {
        await assert.rejects(viem.deployContract('CubraMarkets', [{ ...base, ...bad }]), /CubraInvalidParameter/);
      }
      await assert.rejects(
        viem.deployContract('CubraMarkets', [{ ...base, admin: zeroAddress }]),
        /OwnableInvalidOwner/,
      );
    });
  });

  // ================================================================ creating markets

  void describe('creating markets', function () {
    void it('createImported: admin only, 0-based ids, stored as given', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const close = (await c.now()) + DAY;
      await viem.assertions.revertWithCustomError(
        c.markets.write.createImported(['Q?', 'Sports', close, 'src'], { account: c.oracle.account }),
        c.markets,
        'OwnableUnauthorizedAccount',
      );
      const receipt = await c.wait(
        c.markets.write.createImported(['Will X win?', 'Sports', close, 'https://polymarket.com/event/x']),
      );
      const ev = parseEventLogs({ abi: c.markets.abi, logs: receipt.logs, eventName: 'MarketCreated' });
      assert.deepEqual(ev[0].args, { id: 0n, kind: Kind.Imported, creator: getAddress(c.addr(c.admin)) });
      const m = await c.markets.read.getMarket([0n]);
      assert.equal(m.id, 0n);
      assert.equal(m.kind, Kind.Imported);
      assert.equal(m.state, State.Open);
      assert.equal(m.question, 'Will X win?');
      assert.equal(m.category, 'Sports');
      assert.equal(m.resolution, 'https://polymarket.com/event/x');
      assert.equal(getAddress(m.creator), getAddress(c.addr(c.admin)));
      assert.equal(m.closeTime, close);
      assert.ok(m.createdAt > 0n);
      assert.equal(m.proposedAt, 0n);
      assert.equal(m.settleDone, 0);
      assert.equal(m.settleTotal, 64);
      assert.equal(await c.markets.read.marketCount(), 1n);
    });

    void it('createCommunity: anyone, pulls the creator bond', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const before = await c.usdc.read.balanceOf([c.markets.address]);
      const { id } = await c.createCommunity(c.creator);
      assert.equal(await c.usdc.read.balanceOf([c.markets.address]), before + 10n * ONE);
      const m = await c.markets.read.getMarket([id]);
      assert.equal(m.kind, Kind.Community);
      assert.equal(getAddress(m.creator), getAddress(c.addr(c.creator)));
    });

    void it('createCommunity without an approved bond reverts', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [alice] = c.bettors;
      await assert.rejects(
        c.markets.write.createCommunity(['Q?', 'Misc', (await c.now()) + DAY, 'criteria'], { account: alice.account }),
        /ERC20InsufficientAllowance|ERC20InsufficientBalance/,
      );
    });

    void it('rejects a past close time, an empty or oversized question, oversized category or criteria', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const now = await c.now();
      for (const args of [
        ['Q?', 'C', now, 'r'],
        ['', 'C', now + DAY, 'r'],
        ['x'.repeat(513), 'C', now + DAY, 'r'],
        ['Q?', 'c'.repeat(65), now + DAY, 'r'],
        ['Q?', 'C', now + DAY, 'r'.repeat(2049)],
      ] as const) {
        await viem.assertions.revertWithCustomError(
          c.markets.write.createImported([...args]),
          c.markets,
          'CubraInvalidParameter',
        );
      }
    });

    void it('getMarket reverts on an unknown id; getMarkets pages and clamps', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      await viem.assertions.revertWithCustomError(c.markets.read.getMarket([0n]), c.markets, 'CubraUnknownMarket');
      for (let i = 0; i < 5; i++) await c.createImported(DAY, `Question ${String(i)}`);
      assert.deepEqual(
        (await c.markets.read.getMarkets([0n, 2n])).map((m) => m.id),
        [0n, 1n],
      );
      assert.deepEqual(
        (await c.markets.read.getMarkets([3n, 10n])).map((m) => m.id),
        [3n, 4n],
      );
      assert.deepEqual(await c.markets.read.getMarkets([5n, 10n]), []);
      assert.deepEqual(await c.markets.read.getMarkets([0n, 0n]), []);
      assert.equal((await c.markets.read.getMarkets([0n, 2n ** 255n])).length, 5);
    });
  });

  // ================================================================ betting

  void describe('betting', function () {
    void it('betHidden: debits the vault, adds to the chosen side, emits Bet without a side', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [alice] = c.bettors;
      const { id } = await c.createImported();
      const receipt = await c.betHidden(alice, id, false, 7n * ONE);
      assert.equal(await c.vaultBalance(alice), 93n * ONE);
      const s = await c.stakes(alice, id);
      assert.deepEqual(s, { yes: 0n, no: 7n * ONE, claimed: false, publicYes: false, publicNo: false });
      const ev = c.events(receipt).filter((e) => getAddress(e.address) === getAddress(c.markets.address));
      assert.deepEqual(
        ev.map((e) => [e.eventName, e.args]),
        [['Bet', { id, account: getAddress(c.addr(alice)) }]],
      );
      const sealed = await c.sealedClear(id);
      assert.equal(sealed.poolYes, 0n);
      assert.equal(sealed.poolNo, 7n * ONE);
    });

    void it('betPublic: adds to that side only, emits BetWithSide, sets the public flag', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [alice] = c.bettors;
      const { id } = await c.createImported();
      const receipt = await c.betPublic(alice, id, true, 4n * ONE);
      const s = await c.stakes(alice, id);
      assert.deepEqual(s, { yes: 4n * ONE, no: 0n, claimed: false, publicYes: true, publicNo: false });
      const ev = c.events(receipt).filter((e) => getAddress(e.address) === getAddress(c.markets.address));
      assert.deepEqual(
        ev.map((e) => [e.eventName, e.args]),
        [['BetWithSide', { id, account: getAddress(c.addr(alice)), isYes: true }]],
      );
      await c.betPublic(alice, id, false, ONE);
      assert.equal((await c.stakes(alice, id)).publicNo, true);
    });

    void it('several bets on both sides accumulate per position; marketsOf lists a market once', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [alice] = c.bettors;
      const a = await c.createImported();
      const b = await c.createImported();
      await c.betHidden(alice, a.id, true, 2n * ONE);
      await c.betHidden(alice, a.id, false, 3n * ONE);
      await c.betPublic(alice, a.id, true, ONE);
      await c.betHidden(alice, b.id, true, ONE);
      const s = await c.stakes(alice, a.id);
      assert.equal(s.yes, 3n * ONE);
      assert.equal(s.no, 3n * ONE);
      assert.deepEqual(await c.markets.read.marketsOf([c.addr(alice)]), [a.id, b.id]);
      assert.deepEqual(await c.markets.read.marketsOf([c.addr(c.keeper)]), []);
    });

    void it('a bet above the vault balance bets 0, does not revert, and looks like any other bet', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [alice, bob] = c.bettors;
      const { id } = await c.createImported();
      const covered = await c.betHidden(alice, id, true, 5n * ONE);
      const uncovered = await c.betHidden(bob, id, true, 500n * ONE);
      assert.equal(uncovered.status, 'success');
      assert.equal((await c.stakes(bob, id)).yes, 0n);
      assert.equal(await c.vaultBalance(bob), 100n * ONE);
      assert.equal((await c.sealedClear(id)).poolYes, 5n * ONE);
      // Same code path: same events and the same FHE operations, in the same order.
      assert.deepEqual(logShape(uncovered), logShape(covered));
    });

    void it('rejects bets after close, on unknown markets, and once the market moved on', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [alice] = c.bettors;
      const { id, closeTime } = await c.createImported(HOUR);
      await networkHelpers.time.increaseTo(closeTime);
      await assert.rejects(c.betHidden(alice, id, true, ONE), /CubraBettingClosed/);
      await assert.rejects(c.betPublic(alice, id, true, ONE), /CubraBettingClosed/);
      await assert.rejects(c.betHidden(alice, 99n, true, ONE), /CubraUnknownMarket/);
    });

    void it("no bet in the market's creation block (L-02); the next block is fine", async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [alice] = c.bettors;
      const id = await c.markets.read.marketCount();
      const enc = await c.fhevm.helpers.encryptUint64({
        value: ONE,
        contractAddress: c.markets.address,
        userAddress: c.addr(alice),
      });
      await connection.provider.request({ method: 'evm_setAutomine', params: [false] });
      let create: `0x${string}`, bet: `0x${string}`;
      try {
        create = await c.markets.write.createImported(['Same block?', 'Test', (await c.now()) + DAY, 'x'], {
          gas: 3_000_000n,
        });
        // Against the pending block (which holds the create): the bet is refused for being too early.
        await assert.rejects(
          c.publicClient.simulateContract({
            address: c.markets.address,
            abi: c.markets.abi,
            functionName: 'betPublic',
            args: [id, true, enc.externalEuint64, enc.inputProof],
            account: alice.account,
            blockTag: 'pending',
          }),
          /CubraTooEarly/,
        );
        bet = await c.markets.write.betPublic([id, true, enc.externalEuint64, enc.inputProof], {
          account: alice.account,
          gas: 8_000_000n,
        });
        await networkHelpers.mine();
      } finally {
        await connection.provider.request({ method: 'evm_setAutomine', params: [true] });
      }
      const r1 = await c.publicClient.getTransactionReceipt({ hash: create });
      const r2 = await c.publicClient.getTransactionReceipt({ hash: bet });
      assert.equal(r1.blockNumber, r2.blockNumber);
      assert.equal(r1.status, 'success');
      assert.equal(r2.status, 'reverted');
      assert.equal(await c.markets.read.bettorCount([id]), 0n, 'the refused bet listed nobody');
      await c.betPublic(alice, id, true, ONE);
      assert.equal((await c.stakes(alice, id)).yes, ONE);
      assert.deepEqual(await c.markets.read.bettorsOf([id, 0n, 5n]), [getAddress(c.addr(alice))]);
    });

    void it('inputs are bound to the markets contract and the sender', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [alice, bob] = c.bettors;
      const { id } = await c.createImported();
      const enc = await c.fhevm.helpers.encryptUint64({
        value: ONE,
        contractAddress: c.markets.address,
        userAddress: c.addr(alice),
      });
      await assert.rejects(
        c.markets.write.betPublic([id, true, enc.externalEuint64, enc.inputProof], { account: bob.account }),
        /InvalidSigner/,
      );
      const forVault = await c.fhevm.helpers.encryptUint64({
        value: ONE,
        contractAddress: c.vault.address,
        userAddress: c.addr(alice),
      });
      await assert.rejects(
        c.markets.write.betPublic([id, true, forVault.externalEuint64, forVault.inputProof], {
          account: alice.account,
        }),
        /InvalidSigner/,
      );
    });
  });

  // ================================================================ minimum rule

  void describe('minimum rule (3 bettors per side, each with at least 1 cUSDC)', function () {
    async function check(c: CubraFixture, bets: [Wallet, boolean, bigint, boolean?][]) {
      const { id } = await c.createImported();
      for (const [w, yes, amount, isPublic] of bets) {
        if (isPublic === true) await c.betPublic(w, id, yes, amount);
        else await c.betHidden(w, id, yes, amount);
      }
      const met = await c.closeAndCheck(id); // test-only cleartext read: nobody else can know
      const sealed = await c.sealedClear(id);
      return { id, met, qualYes: sealed.qualYes, qualNo: sealed.qualNo };
    }

    void it('met with exactly 3 + 3 at exactly 1 cUSDC', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [a, b, d, e, f, g] = c.bettors;
      const r = await check(c, [
        [a, true, ONE],
        [b, true, ONE, true],
        [d, true, ONE],
        [e, false, ONE],
        [f, false, ONE, true],
        [g, false, ONE],
      ]);
      assert.deepEqual([r.met, r.qualYes, r.qualNo], [true, 3, 3]);
      assert.equal((await c.markets.read.getMarket([r.id])).state, State.AwaitingOutcome);
    });

    void it('not met when one bettor is below 1 cUSDC', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [a, b, d, e, f, g] = c.bettors;
      const r = await check(c, [
        [a, true, ONE],
        [b, true, ONE],
        [d, true, ONE],
        [e, false, ONE],
        [f, false, ONE],
        [g, false, ONE - 1n],
      ]);
      assert.deepEqual([r.met, r.qualYes, r.qualNo], [false, 3, 2]);
      // Nothing changes in public: the market waits for its outcome like any other.
      assert.equal((await c.markets.read.getMarket([r.id])).state, State.AwaitingOutcome);
    });

    void it('a bettor is counted once per side, however many bets; small bets count once they add up', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [a, b, d] = c.bettors;
      const r = await check(c, [
        [a, true, ONE],
        [a, true, ONE],
        [a, true, 5n * ONE, true],
        [b, true, ONE / 2n],
        [b, true, ONE / 2n],
        [d, false, ONE / 2n],
      ]);
      assert.deepEqual([r.met, r.qualYes, r.qualNo], [false, 2, 0]);
    });

    void it('a hidden bettor with 1 cUSDC on each side counts on both sides', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [a, b, d] = c.bettors;
      const r = await check(c, [
        [a, true, ONE],
        [a, false, ONE],
        [b, true, ONE],
        [b, false, ONE],
        [d, true, ONE],
        [d, false, 2n * ONE],
      ]);
      assert.deepEqual([r.met, r.qualYes, r.qualNo], [true, 3, 3]);
    });

    void it('an uncovered bet (encrypted 0) never counts', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [a, b, d, e, f] = c.bettors;
      const broke = c.bettors[10]; // never funded
      const r = await check(c, [
        [a, true, ONE],
        [b, true, ONE],
        [broke, true, 50n * ONE],
        [d, false, ONE],
        [e, false, ONE],
        [f, false, ONE],
      ]);
      assert.deepEqual([r.met, r.qualYes, r.qualNo], [false, 2, 3]);
    });

    void it('a market with no bets: not met (it still waits for its outcome)', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const r = await check(c, []);
      assert.deepEqual([r.met, r.qualYes, r.qualNo], [false, 0, 0]);
    });
  });

  // ================================================================ sealed minimum (H-02)

  void describe('the minimum stays sealed: no public check, an unmet market refunds through the claim (H-02)', function () {
    /** 3 YES bettors but only 2 NO bettors: the minimum is not met. */
    async function unmetMarket(c: CubraFixture, community = false) {
      const m = community ? await c.createCommunity() : await c.createImported();
      const [b1, b2, b3, b4, b5] = c.bettors;
      await c.betHidden(b1, m.id, true, 10n * ONE);
      await c.betHidden(b2, m.id, true, 20n * ONE);
      await c.betPublic(b3, m.id, true, 5n * ONE);
      await c.betHidden(b4, m.id, false, 7n * ONE);
      await c.betHidden(b5, m.id, false, 3n * ONE);
      return m;
    }

    void it('there is no public check: after close every market waits for its outcome at once, met or not', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const met = await filledMarket(c);
      const unmet = await unmetMarket(c);
      await viem.assertions.revertWithCustomError(
        c.markets.write.resolve([unmet.id, true], { account: c.oracle.account }),
        c.markets,
        'CubraBettingStillOpen',
      );
      await c.close(unmet.id);
      for (const id of [met.id, unmet.id]) {
        assert.equal((await c.markets.read.getMarket([id])).state, State.AwaitingOutcome, 'no transaction needed');
        assert.equal(await c.markets.read.minimumMetHandle([id]), zeroHash, 'not computed before settlement');
      }
      assert.equal(await c.minimumClear(met.id), true);
      assert.equal(await c.minimumClear(unmet.id), false);
      const names = c.markets.abi.map((x) => ('name' in x ? x.name : '')).join(' ');
      for (const gone of ['requestMinimumCheck', 'finalizeMinimumCheck', 'minimumCheckHandle', 'MinimumCheck']) {
        assert.equal(names.includes(gone), false, `${gone} is gone`);
      }
    });

    void it('not met: resolution and settlement run as usual, then every claim refunds the exact stake, winners and losers alike', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const { id } = await unmetMarket(c);
      const receipts = await c.resolveAndSettle(id, true);
      assert.equal(receipts.length, 5, 'same 5 settlement calls as a met market');
      assert.equal(await c.metClear(id), false);
      const stakes = [10n, 20n, 5n, 7n, 3n].map((x) => x * ONE);
      for (const [i, w] of c.bettors.slice(0, 5).entries()) {
        const receipt = await c.claim(w, id);
        assert.deepEqual(
          parseEventLogs({ abi: c.markets.abi, logs: receipt.logs }).map((e) => [e.eventName, e.args]),
          [['Claimed', { id, account: getAddress(c.addr(w)) }]],
        );
        assert.equal(await c.payout(w, id), stakes[i]);
        assert.equal(await c.vaultBalance(w), 100n * ONE, 'back to where it started');
      }
    });

    void it('a refund is credited exactly like a payout: same FHE operations and events in settlement and in every claim', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const met = await filledMarket(c);
      const unmet = await unmetMarket(c);
      const s1 = await c.resolveAndSettle(met.id, true);
      const s2 = await c.resolveAndSettle(unmet.id, true);
      assert.deepEqual(s2.map(logShape), s1.map(logShape), 'settlement calls look the same');
      // b1 hidden YES: a winner in the met market, a refund in the unmet one; b4 hidden NO: a loser vs a refund.
      for (const w of [c.bettors[0], c.bettors[3], c.bettors[2]]) {
        const paid = await c.claim(w, met.id);
        const refunded = await c.claim(w, unmet.id);
        assert.deepEqual(logShape(refunded), logShape(paid));
      }
      assert.equal(await c.payout(c.bettors[3], met.id), 0n);
      assert.equal(await c.payout(c.bettors[3], unmet.id), 7n * ONE);
    });

    void it('met is allowed to the contract and, from its claim on, to each claiming account only; never public', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const met = await filledMarket(c);
      const unmet = await unmetMarket(c);
      await c.resolveAndSettle(met.id, false);
      await c.resolveAndSettle(unmet.id, false);
      const [b1, b2, b3] = c.bettors;
      const everyone = [c.admin, c.oracle, c.keeper, c.creator, c.challenger, ...c.bettors];
      for (const id of [met.id, unmet.id]) {
        const h = await c.markets.read.minimumMetHandle([id]);
        assert.notEqual(h, zeroHash);
        assert.equal(await c.isPublic(h), false, 'never publicly decryptable');
        assert.equal(await c.isAllowed(h, c.markets.address), true);
        for (const w of everyone) assert.equal(await c.isAllowed(h, c.addr(w)), false, 'nobody before a claim');
        await assert.rejects(c.metAs(b1, id), 'not decryptable before the claim');

        await c.claim(b1, id);
        await c.claimFor(c.keeper, id, b2);
        assert.equal(await c.isAllowed(h, c.addr(b1)), true);
        assert.equal(await c.isAllowed(h, c.addr(b2)), true, 'claimFor allows the account');
        assert.equal(await c.isAllowed(h, c.addr(c.keeper)), false, 'never the caller');
        assert.equal(await c.isAllowed(h, c.addr(b3)), false, 'not yet claimed');
        for (const w of [c.admin, c.oracle, c.creator]) assert.equal(await c.isAllowed(h, c.addr(w)), false);
      }
      // Each claimer's own app can tell a refund from a loss, privately.
      assert.equal(await c.metAs(b1, met.id), true);
      assert.equal(await c.metAs(b1, unmet.id), false);
      assert.equal(await c.metAs(b2, unmet.id), false);
    });

    void it('a market with no bets, or bets on one side only, still resolves and settles (divides by 1), and refunds exactly', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const empty = await c.createImported();
      await c.resolveAndSettle(empty.id, true);
      assert.equal((await c.markets.read.getMarket([empty.id])).state, State.Settled);
      assert.equal(await c.metClear(empty.id), false);

      const oneSided = await c.createImported();
      for (const w of c.bettors.slice(0, 3)) await c.betHidden(w, oneSided.id, true, 2n * ONE);
      await c.resolveAndSettle(oneSided.id, false); // the winning pool is empty
      assert.equal(await c.metClear(oneSided.id), false);
      for (const w of c.bettors.slice(0, 3)) {
        await c.claimFor(c.keeper, oneSided.id, w);
        assert.equal(await c.payout(w, oneSided.id), 2n * ONE);
      }
    });

    void it('with a fee: no fee at all when the minimum is not met; refunds stay exact', async function () {
      const c = await deployCubra(connection, { feeBps: 500, harness: true });
      for (const w of c.bettors.slice(0, 6)) await c.fund(w, 100n * ONE);
      const harness = await c.viem.getContractAt('CubraMarketsHarness', c.markets.address);
      const fees = async () => c.fhevm.cleartextDb.readUint64({ euint64: await harness.read.feesAccruedHandle() });
      const unmet = await unmetMarket(c);
      const receipts = await c.resolveAndSettle(unmet.id, true);
      assert.equal(receipts.length, 6, 'with a fee the setup runs alone, met or not');
      assert.equal(await fees(), 0n, 'no fee taken');
      for (const [i, w] of c.bettors.slice(0, 5).entries()) {
        await c.claim(w, unmet.id);
        assert.equal(await c.payout(w, unmet.id), [10n, 20n, 5n, 7n, 3n][i] * ONE);
      }
      const met = await filledMarket(c);
      await c.resolveAndSettle(met.id, true);
      assert.equal(await fees(), ((47n - 35n) * ONE * 500n) / 10_000n, 'met: the fee on winnings, as before');
    });

    void it('community: the propose deadline counts from closeTime; an unmet market resolves as usual and the creator bond comes back', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const { id, closeTime } = await unmetMarket(c, true);
      assert.equal((await c.markets.read.deadlines([id]))[0], closeTime + 2n * DAY, 'known from creation');
      await viem.assertions.revertWithCustomError(
        c.markets.write.proposeOutcome([id, true], { account: c.creator.account }),
        c.markets,
        'CubraBettingStillOpen',
      );
      await c.close(id);
      await c.wait(c.markets.write.proposeOutcome([id, true], { account: c.creator.account }));
      await networkHelpers.time.increase(Number(DAY));
      const before = await c.usdc.read.balanceOf([c.addr(c.creator)]);
      await c.wait(c.markets.write.finalize([id]));
      assert.equal(await c.usdc.read.balanceOf([c.addr(c.creator)]), before + 10n * ONE);
      await c.settle(id, 13);
      for (const [i, w] of c.bettors.slice(0, 5).entries()) {
        await c.claimFor(c.keeper, id, w);
        assert.equal(await c.payout(w, id), [10n, 20n, 5n, 7n, 3n][i] * ONE);
      }
    });
  });

  // ================================================================ imported resolution

  void describe('imported resolution', function () {
    void it('resolve: oracle only, imported only, AwaitingOutcome only', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const open = await c.createImported();
      await viem.assertions.revertWithCustomError(
        c.markets.write.resolve([open.id, true], { account: c.oracle.account }),
        c.markets,
        'CubraBettingStillOpen',
      );
      const { id } = await awaitingMarket(c);
      for (const w of [c.admin, c.keeper, c.bettors[0]]) {
        await viem.assertions.revertWithCustomError(
          c.markets.write.resolve([id, true], { account: w.account }),
          c.markets,
          'CubraNotOracle',
        );
      }
      const receipt = await c.wait(c.markets.write.resolve([id, false], { account: c.oracle.account }));
      const ev = parseEventLogs({ abi: c.markets.abi, logs: receipt.logs, eventName: 'Resolved' });
      assert.deepEqual(ev[0].args, { id, outcome: false });
      const m = await c.markets.read.getMarket([id]);
      assert.equal(m.state, State.Resolved);
      assert.equal(m.outcome, false);
      await viem.assertions.revertWithCustomError(
        c.markets.write.resolve([id, true], { account: c.oracle.account }),
        c.markets,
        'CubraWrongState',
      );
      const community = await awaitingMarket(c, true);
      await viem.assertions.revertWithCustomError(
        c.markets.write.resolve([community.id, true], { account: c.oracle.account }),
        c.markets,
        'CubraWrongKind',
      );
    });
  });

  // ================================================================ community resolution

  void describe('community resolution', function () {
    void it('propose: creator only, community only, before the deadline; deadlines view', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const { id } = await awaitingMarket(c, true);
      const [proposeBy, challengeUntil, voidableAfter] = await c.markets.read.deadlines([id]);
      const { closeTime } = await c.markets.read.getMarket([id]);
      assert.equal(proposeBy, closeTime + 2n * DAY, 'counts from close');
      assert.equal(challengeUntil, 0n);
      assert.equal(voidableAfter, closeTime + 30n * DAY);
      await viem.assertions.revertWithCustomError(
        c.markets.write.proposeOutcome([id, true], { account: c.oracle.account }),
        c.markets,
        'CubraNotCreator',
      );
      const receipt = await c.wait(c.markets.write.proposeOutcome([id, true], { account: c.creator.account }));
      const ev = parseEventLogs({ abi: c.markets.abi, logs: receipt.logs, eventName: 'OutcomeProposed' });
      assert.deepEqual(ev[0].args, { id, outcome: true });
      const m = await c.markets.read.getMarket([id]);
      assert.equal(m.state, State.Proposed);
      assert.equal(m.outcome, true);
      assert.ok(m.proposedAt > 0n);
      assert.equal((await c.markets.read.deadlines([id]))[1], m.proposedAt + DAY);
      const imported = await awaitingMarket(c);
      await viem.assertions.revertWithCustomError(
        c.markets.write.proposeOutcome([imported.id, true], { account: c.admin.account }),
        c.markets,
        'CubraWrongKind',
      );
    });

    void it('propose after the deadline reverts; the oracle resolves overdue and the bond goes to the admin', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const { id } = await awaitingMarket(c, true);
      await viem.assertions.revertWithCustomError(
        c.markets.write.resolveOverdue([id, true], { account: c.oracle.account }),
        c.markets,
        'CubraTooEarly',
      );
      await networkHelpers.time.increase(Number(2n * DAY));
      await viem.assertions.revertWithCustomError(
        c.markets.write.proposeOutcome([id, true], { account: c.creator.account }),
        c.markets,
        'CubraDeadlinePassed',
      );
      await viem.assertions.revertWithCustomError(
        c.markets.write.resolveOverdue([id, true], { account: c.keeper.account }),
        c.markets,
        'CubraNotOracle',
      );
      const before = await c.usdc.read.balanceOf([c.addr(c.admin)]);
      await c.wait(c.markets.write.resolveOverdue([id, false], { account: c.oracle.account }));
      assert.equal(await c.usdc.read.balanceOf([c.addr(c.admin)]), before + 10n * ONE);
      const m = await c.markets.read.getMarket([id]);
      assert.equal(m.state, State.Resolved);
      assert.equal(m.outcome, false);
    });

    void it('unchallenged: finalize after the window resolves and returns the creator bond', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const { id } = await awaitingMarket(c, true);
      await c.wait(c.markets.write.proposeOutcome([id, false], { account: c.creator.account }));
      await viem.assertions.revertWithCustomError(c.markets.write.finalize([id]), c.markets, 'CubraTooEarly');
      await networkHelpers.time.increase(Number(DAY));
      const before = await c.usdc.read.balanceOf([c.addr(c.creator)]);
      const receipt = await c.wait(c.markets.write.finalize([id], { account: c.bettors[0].account }));
      assert.equal(await c.usdc.read.balanceOf([c.addr(c.creator)]), before + 10n * ONE);
      const ev = parseEventLogs({ abi: c.markets.abi, logs: receipt.logs, eventName: 'Resolved' });
      assert.deepEqual(ev[0].args, { id, outcome: false });
      assert.equal((await c.markets.read.getMarket([id])).state, State.Resolved);
    });

    async function challenged(c: CubraFixture, proposed: boolean) {
      const { id } = await awaitingMarket(c, true);
      await c.wait(c.markets.write.proposeOutcome([id, proposed], { account: c.creator.account }));
      await c.wait(c.usdc.write.mint([c.addr(c.challenger), 10n * ONE]));
      await c.wait(c.usdc.write.approve([c.markets.address, 10n * ONE], { account: c.challenger.account }));
      const receipt = await c.wait(c.markets.write.challenge([id], { account: c.challenger.account }));
      const ev = parseEventLogs({ abi: c.markets.abi, logs: receipt.logs, eventName: 'Challenged' });
      assert.deepEqual(ev[0].args, { id, challenger: getAddress(c.addr(c.challenger)) });
      assert.equal((await c.markets.read.getMarket([id])).state, State.Challenged);
      return id;
    }

    void it('challenge: anyone but the creator, during the window, pulls the bond, once', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const { id } = await awaitingMarket(c, true);
      await viem.assertions.revertWithCustomError(c.markets.write.challenge([id]), c.markets, 'CubraWrongState');
      await c.wait(c.markets.write.proposeOutcome([id, true], { account: c.creator.account }));
      await viem.assertions.revertWithCustomError(
        c.markets.write.challenge([id], { account: c.creator.account }),
        c.markets,
        'CubraCreatorCannotChallenge',
      );
      await assert.rejects(c.markets.write.challenge([id], { account: c.challenger.account }), /ERC20Insufficient/);
      await networkHelpers.time.increase(Number(DAY));
      await viem.assertions.revertWithCustomError(
        c.markets.write.challenge([id], { account: c.challenger.account }),
        c.markets,
        'CubraDeadlinePassed',
      );
      const second = await challenged(c, true);
      await viem.assertions.revertWithCustomError(
        c.markets.write.challenge([second], { account: c.bettors[0].account }),
        c.markets,
        'CubraWrongState',
      );
      await viem.assertions.revertWithCustomError(c.markets.write.finalize([second]), c.markets, 'CubraTooEarly');
    });

    void it('decideChallenge for the creator: creator gets both bonds', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const id = await challenged(c, true);
      await viem.assertions.revertWithCustomError(
        c.markets.write.decideChallenge([id, true], { account: c.admin.account }),
        c.markets,
        'CubraNotOracle',
      );
      const before = await c.usdc.read.balanceOf([c.addr(c.creator)]);
      await c.wait(c.markets.write.decideChallenge([id, true], { account: c.oracle.account }));
      assert.equal(await c.usdc.read.balanceOf([c.addr(c.creator)]), before + 20n * ONE);
      const m = await c.markets.read.getMarket([id]);
      assert.equal(m.state, State.Resolved);
      assert.equal(m.outcome, true);
    });

    void it('decideChallenge for the challenger: challenger gets both bonds, outcome flips', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const id = await challenged(c, true);
      const before = await c.usdc.read.balanceOf([c.addr(c.challenger)]);
      await c.wait(c.markets.write.decideChallenge([id, false], { account: c.oracle.account }));
      assert.equal(await c.usdc.read.balanceOf([c.addr(c.challenger)]), before + 20n * ONE);
      assert.equal((await c.markets.read.getMarket([id])).outcome, false);
      await viem.assertions.revertWithCustomError(
        c.markets.write.decideChallenge([id, false], { account: c.oracle.account }),
        c.markets,
        'CubraWrongState',
      );
    });

    void it('nobody resolves for 30 days: finalize voids; an undecided challenge costs the challenger its bond (L-01)', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const id = await challenged(c, true);
      const imported = await awaitingMarket(c);
      await viem.assertions.revertWithCustomError(c.markets.write.finalize([imported.id]), c.markets, 'CubraTooEarly');
      await networkHelpers.time.increase(Number(30n * DAY));
      const creatorBefore = await c.usdc.read.balanceOf([c.addr(c.creator)]);
      const challengerBefore = await c.usdc.read.balanceOf([c.addr(c.challenger)]);
      const receipt = await c.wait(c.markets.write.finalize([id]));
      assert.deepEqual(
        parseEventLogs({ abi: c.markets.abi, logs: receipt.logs }).map((e) => e.eventName),
        ['MarketVoided'],
      );
      // The proposal stood unrefuted: the creator gets both bonds, the challenger nothing.
      assert.equal(await c.usdc.read.balanceOf([c.addr(c.creator)]), creatorBefore + 20n * ONE);
      assert.equal(await c.usdc.read.balanceOf([c.addr(c.challenger)]), challengerBefore);
      assert.equal(await c.usdc.read.balanceOf([c.markets.address]), 0n, 'no bond left behind');
      await c.wait(c.markets.write.finalize([imported.id]));
      assert.equal((await c.markets.read.getMarket([imported.id])).state, State.Voided);
      // Everyone gets their stake back.
      const [b1] = c.bettors;
      await c.claim(b1, imported.id);
      assert.equal(await c.payout(b1, imported.id), 10n * ONE);
      await viem.assertions.revertWithCustomError(
        c.markets.write.finalize([imported.id]),
        c.markets,
        'CubraWrongState',
      );
    });
  });

  // ================================================================ settlement

  void describe('settlement', function () {
    void it('settleStep: only once resolved, maxSteps > 0, at most settleStepsPerTx per call, reports progress', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const { id } = await awaitingMarket(c);
      await viem.assertions.revertWithCustomError(c.markets.write.settleStep([id, 13]), c.markets, 'CubraWrongState');
      await c.wait(c.markets.write.resolve([id, true], { account: c.oracle.account }));
      await viem.assertions.revertWithCustomError(c.markets.write.settleStep([id, 0]), c.markets, 'CubraZeroSteps');
      const first = await c.wait(c.markets.write.settleStep([id, 1_000_000], { account: c.bettors[7].account }));
      const ev = parseEventLogs({ abi: c.markets.abi, logs: first.logs, eventName: 'SettleProgress' });
      // The first call: the setup (the sealed minimum check and the divisor, counted as 2 steps) + 11 steps.
      assert.deepEqual(ev[0].args, { id, done: 12, total: 64 });
      let m = await c.markets.read.getMarket([id]);
      assert.equal(m.state, State.Settling);
      assert.equal(m.settleDone, 12);
      await c.wait(c.markets.write.settleStep([id, 2]));
      assert.equal((await c.markets.read.getMarket([id])).settleDone, 14);
      const done = [14];
      while ((await c.markets.read.getMarket([id])).state !== State.Settled) {
        await c.wait(c.markets.write.settleStep([id, 13]));
        done.push((await c.markets.read.getMarket([id])).settleDone);
      }
      assert.deepEqual(done, [14, 27, 40, 53, 64]);
      m = await c.markets.read.getMarket([id]);
      assert.equal(m.settleDone, 64);
      await viem.assertions.revertWithCustomError(c.markets.write.settleStep([id, 13]), c.markets, 'CubraWrongState');
      // q = floor(47 * 2^20 / 35)
      assert.equal((await c.sealedClear(id)).multiplier, (47n << 20n) / 35n);
    });

    void it('extreme pool: 2^63 units on the losing side, the minimum on the winning side, still exact', async function () {
      const c = await deployCubra(connection);
      const [w1, w2, w3, l1, l2, l3] = c.bettors;
      const huge = 2n ** 63n;
      for (const w of [w1, w2, w3, l2, l3]) await c.fund(w, ONE);
      await c.fund(l1, huge);
      const { id } = await c.createImported();
      for (const w of [w1, w2, w3]) await c.betHidden(w, id, true, ONE);
      await c.betHidden(l1, id, false, huge);
      await c.betHidden(l2, id, false, ONE);
      await c.betPublic(l3, id, false, ONE);
      assert.equal(await c.closeAndCheck(id), true);
      await c.wait(c.markets.write.resolve([id, true], { account: c.oracle.account }));
      await c.settle(id, 13);
      const total = huge + 5n * ONE;
      const q = (total << 20n) / (3n * ONE);
      assert.equal((await c.sealedClear(id)).multiplier, q);
      assert.ok(q < NEVER);
      let paid = 0n;
      for (const w of [w1, w2, w3]) {
        await c.claim(w, id);
        const p = await c.payout(w, id);
        assert.equal(p, (ONE * q) >> 20n);
        paid += p;
      }
      assert.ok(paid <= total);
      assert.ok(total - paid < 10n, 'dust only');
    });
  });

  // ================================================================ claims

  void describe('claims', function () {
    async function settled(c: CubraFixture, outcome: boolean) {
      const { id } = await awaitingMarket(c);
      await c.wait(c.markets.write.resolve([id, outcome], { account: c.oracle.account }));
      await c.settle(id, 13);
      return id;
    }

    void it('reverts before settlement, without a position, and on a second claim', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const { id } = await awaitingMarket(c);
      const [b1] = c.bettors;
      await viem.assertions.revertWithCustomError(
        c.markets.write.claim([id], { account: b1.account }),
        c.markets,
        'CubraWrongState',
      );
      await c.wait(c.markets.write.resolve([id, true], { account: c.oracle.account }));
      await viem.assertions.revertWithCustomError(
        c.markets.write.claim([id], { account: b1.account }),
        c.markets,
        'CubraWrongState',
      );
      await c.settle(id, 13);
      await viem.assertions.revertWithCustomError(
        c.markets.write.claim([id], { account: c.keeper.account }),
        c.markets,
        'CubraNoPosition',
      );
      await c.claim(b1, id);
      await viem.assertions.revertWithCustomError(
        c.markets.write.claim([id], { account: b1.account }),
        c.markets,
        'CubraAlreadyClaimed',
      );
    });

    void it('winners get floor(stake * q / 2^20) into the vault, losers an encrypted 0, same events', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const id = await settled(c, true);
      const q = (47n << 20n) / 35n;
      const [b1, b2, b3, b4, b5, b6] = c.bettors;
      const stakes = new Map<Wallet, bigint>([
        [b1, 10n * ONE],
        [b2, 20n * ONE],
        [b3, 5n * ONE],
        [b4, 0n],
        [b5, 0n],
        [b6, 0n],
      ]);
      let paid = 0n;
      for (const [w, stake] of stakes) {
        const before = await c.vaultBalance(w);
        const receipt = await c.claim(w, id);
        const ev = c.events(receipt).filter((e) => getAddress(e.address) === getAddress(c.markets.address));
        assert.deepEqual(
          ev.map((e) => [e.eventName, e.args]),
          [['Claimed', { id, account: getAddress(c.addr(w)) }]],
        );
        const p = await c.payout(w, id);
        assert.equal(p, (stake * q) >> 20n);
        assert.equal(await c.vaultBalance(w), before + p);
        assert.equal((await c.stakes(w, id)).claimed, true);
        paid += p;
      }
      assert.ok(paid <= 47n * ONE);
      // A hidden-side winner and a hidden-side loser run the same code path.
      const c2 = await networkHelpers.loadFixture(fixture);
      const id2 = await settled(c2, false);
      const winner = await c2.claim(c2.bettors[3], id2); // hidden NO, wins
      const loser = await c2.claim(c2.bettors[0], id2); // hidden YES, loses
      assert.deepEqual(logShape(loser), logShape(winner));
    });

    void it('minimum not met: refunds stakeYes + stakeNo exactly, including a bettor on both sides', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const { id } = await c.createImported();
      const [a, b] = c.bettors;
      await c.betHidden(a, id, true, 3n * ONE);
      await c.betHidden(a, id, false, 2n * ONE);
      await c.betPublic(b, id, true, ONE / 3n);
      assert.equal(await c.closeAndCheck(id), false);
      await c.resolveAndSettle(id, true);
      await c.claim(a, id);
      await c.claim(b, id);
      assert.equal(await c.payout(a, id), 5n * ONE);
      assert.equal(await c.payout(b, id), ONE / 3n);
      assert.equal(await c.vaultBalance(a), 100n * ONE);
      assert.equal(await c.vaultBalance(b), 100n * ONE);
    });

    void it('with a fee: winners pay feeBps of their winnings, never of their stake', async function () {
      const c = await deployCubra(connection, { feeBps: 500 });
      const [b1, b2, b3, b4, b5, b6] = c.bettors;
      for (const w of [b1, b2, b3, b4, b5, b6]) await c.fund(w, 50n * ONE);
      const { id } = await c.createImported();
      for (const [i, w] of [b1, b2, b3, b4, b5, b6].entries()) await c.betHidden(w, id, i < 3, BigInt(i + 1) * ONE);
      assert.equal(await c.closeAndCheck(id), true);
      await c.wait(c.markets.write.resolve([id, true], { account: c.oracle.account }));
      const receipts = await c.settle(id, 13);
      assert.equal(receipts.length, 6, 'setup runs alone when there is a fee');
      const total = 21n * ONE;
      const winning = 6n * ONE;
      const fee = ((total - winning) * 500n) / 10_000n;
      const q = ((total - fee) << 20n) / winning;
      assert.equal((await c.sealedClear(id)).multiplier, q);
      for (const [i, w] of [b1, b2, b3].entries()) {
        await c.claim(w, id);
        const stake = BigInt(i + 1) * ONE;
        const p = await c.payout(w, id);
        assert.equal(p, (stake * q) >> 20n);
        assert.ok(p > stake);
        const winnings = (stake * (total - winning)) / winning;
        assert.ok(p <= stake + winnings - (winnings * 500n) / 10_000n);
      }
    });
  });

  // ================================================================ bettor list (no eth_getLogs needed)

  void describe('bettorCount and bettorsOf: who bet, once each, in first-bet order', function () {
    const MAX = 2n ** 256n - 1n;

    void it('a repeat bettor is counted once, on either side and with either bet kind; markets keep separate lists', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [a, b, d] = c.bettors;
      const { id } = await c.createImported();
      const other = await c.createImported(DAY, 'Another market');
      assert.equal(await c.markets.read.bettorCount([id]), 0n);
      assert.deepEqual(await c.markets.read.bettorsOf([id, 0n, 10n]), []);

      await c.betHidden(a, id, true, 2n * ONE);
      await c.betPublic(b, id, false, ONE);
      await c.betHidden(a, id, false, ONE); // same bettor, other side
      await c.betPublic(a, id, true, ONE); // same bettor, public bet
      await c.betHidden(d, id, true, ONE);
      await c.betPublic(b, id, false, ONE);
      await c.betHidden(d, other.id, false, ONE);

      assert.equal(await c.markets.read.bettorCount([id]), 3n);
      assert.deepEqual(
        await c.markets.read.bettorsOf([id, 0n, 10n]),
        [a, b, d].map((w) => getAddress(c.addr(w))),
      );
      assert.equal(await c.markets.read.bettorCount([other.id]), 1n);
      assert.deepEqual(await c.markets.read.bettorsOf([other.id, 0n, 10n]), [getAddress(c.addr(d))]);
    });

    void it('pagination edges: limit 0, partial last page, offset at and past the end, a limit that would overflow', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const players = c.bettors.slice(0, 5);
      const { id } = await c.createImported();
      for (const w of players) await c.betPublic(w, id, true, ONE);
      const all = players.map((w) => getAddress(c.addr(w)));
      const page = (offset: bigint, limit: bigint) => c.markets.read.bettorsOf([id, offset, limit]);
      assert.deepEqual(await page(0n, 0n), []);
      assert.deepEqual(await page(0n, 2n), all.slice(0, 2));
      assert.deepEqual(await page(2n, 2n), all.slice(2, 4));
      assert.deepEqual(await page(4n, 2n), all.slice(4), 'last page is shorter');
      assert.deepEqual(await page(4n, 1n), all.slice(4));
      assert.deepEqual(await page(0n, 5n), all);
      assert.deepEqual(await page(0n, 6n), all);
      assert.deepEqual(await page(5n, 1n), [], 'offset == count');
      assert.deepEqual(await page(6n, 3n), [], 'offset past the end');
      assert.deepEqual(await page(MAX, MAX), []);
      assert.deepEqual(await page(1n, MAX), all.slice(1), 'offset + limit would overflow: capped, no revert');
      // Paging through in steps of 2 gives every bettor exactly once.
      const walked: string[] = [];
      for (let o = 0n; o < (await c.markets.read.bettorCount([id])); o += 2n) walked.push(...(await page(o, 2n)));
      assert.deepEqual(walked, all);
    });

    void it('the same addresses as the bet events, nothing more: no side or amount; uncovered bets are listed like their events', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [a, b] = c.bettors;
      const broke = c.bettors[9]; // never funded: the bet goes through with an encrypted 0
      const { id } = await c.createImported();
      const receipts = [
        await c.betHidden(a, id, true, 3n * ONE),
        await c.betHidden(broke, id, false, 50n * ONE),
        await c.betPublic(b, id, true, ONE),
        await c.betHidden(a, id, true, ONE),
      ];
      const fromEvents = receipts.flatMap((r) =>
        parseEventLogs({ abi: c.markets.abi, logs: r.logs })
          .filter((e) => e.eventName === 'Bet' || e.eventName === 'BetWithSide')
          .map((e) => getAddress((e.args as { account: string }).account)),
      );
      assert.deepEqual(await c.markets.read.bettorsOf([id, 0n, 100n]), [...new Set(fromEvents)]);
      assert.equal(await c.vaultBalance(broke), 0n);
      assert.equal((await c.stakes(broke, id)).no, 0n);

      // The ABI: an address list and a count, never a side, a stake or a handle.
      for (const name of ['bettorCount', 'bettorsOf']) {
        const fn = c.markets.abi.find((x) => x.type === 'function' && x.name === name);
        assert.ok(fn?.type === 'function');
        assert.equal(fn.stateMutability, 'view');
        assert.deepEqual(
          fn.outputs.map((o) => o.type),
          [name === 'bettorCount' ? 'uint256' : 'address[]'],
        );
      }
    });

    void it('a bet refused after close adds nobody (creation block: see L-02 in betting); an unknown market reverts', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [a] = c.bettors;
      const { id } = await c.createImported(HOUR);
      const m = await c.markets.read.getMarket([id]);
      await networkHelpers.time.increaseTo(m.closeTime);
      const enc = await c.fhevm.helpers.encryptUint64({
        value: ONE,
        contractAddress: c.markets.address,
        userAddress: c.addr(a),
      });
      await viem.assertions.revertWithCustomError(
        c.markets.write.betPublic([id, true, enc.externalEuint64, enc.inputProof], { account: a.account }),
        c.markets,
        'CubraBettingClosed',
      );
      assert.equal(await c.markets.read.bettorCount([id]), 0n);
      const unknown = await c.markets.read.marketCount();
      await viem.assertions.revertWithCustomError(
        c.markets.read.bettorCount([unknown]),
        c.markets,
        'CubraUnknownMarket',
      );
      await viem.assertions.revertWithCustomError(
        c.markets.read.bettorsOf([unknown, 0n, 1n]),
        c.markets,
        'CubraUnknownMarket',
      );
    });

    void it('a keeper can claimFor every position from bettorsOf alone, no logs', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const { id } = await awaitingMarket(c);
      await c.wait(c.markets.write.resolve([id, true], { account: c.oracle.account }));
      await c.settle(id, 13);
      const count = await c.markets.read.bettorCount([id]);
      for (let o = 0n; o < count; o += 4n) {
        for (const account of await c.markets.read.bettorsOf([id, o, 4n])) {
          await c.wait(c.markets.write.claimFor([id, account], { account: c.keeper.account }));
        }
      }
      for (const w of c.bettors.slice(0, 6)) assert.equal((await c.stakes(w, id)).claimed, true);
    });
  });

  // ================================================================ timeout void after resolution (H-01)

  void describe('settlement never finishes: anyone voids after settlementTimeout (H-01)', function () {
    async function resolved(c: CubraFixture, community = false) {
      const { id } = await awaitingMarket(c, community);
      if (community) {
        await c.wait(c.markets.write.proposeOutcome([id, true], { account: c.creator.account }));
        await networkHelpers.time.increase(Number(DAY));
        await c.wait(c.markets.write.finalize([id]));
      } else {
        await c.wait(c.markets.write.resolve([id, true], { account: c.oracle.account }));
      }
      assert.equal((await c.markets.read.getMarket([id])).state, State.Resolved);
      return id;
    }

    async function refundsExact(c: CubraFixture, id: bigint) {
      const stakes = [10n, 20n, 5n, 7n, 3n, 2n].map((x) => x * ONE);
      for (const [i, w] of c.bettors.slice(0, 6).entries()) {
        const before = await c.vaultBalance(w);
        await c.claimFor(c.keeper, id, w);
        assert.equal(await c.payout(w, id), stakes[i]);
        assert.equal(await c.vaultBalance(w), before + stakes[i]);
      }
    }

    void it('from Resolved: too early before the timeout, then Voided and every stake refunded exactly', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const id = await resolved(c);
      const m = await c.markets.read.getMarket([id]);
      const [, , voidableAfter] = await c.markets.read.deadlines([id]);
      assert.ok(voidableAfter > m.createdAt, 'voidableAfter is set while Resolved');
      await networkHelpers.time.increaseTo(voidableAfter - 2n);
      await viem.assertions.revertWithCustomError(c.markets.write.finalize([id]), c.markets, 'CubraTooEarly');
      await networkHelpers.time.increaseTo(voidableAfter);
      const receipt = await c.wait(c.markets.write.finalize([id], { account: c.bettors[9].account }));
      assert.deepEqual(
        parseEventLogs({ abi: c.markets.abi, logs: receipt.logs }).map((e) => e.eventName),
        ['MarketVoided'],
      );
      assert.equal((await c.markets.read.getMarket([id])).state, State.Voided);
      assert.equal((await c.markets.read.deadlines([id]))[2], 0n);
      await viem.assertions.revertWithCustomError(c.markets.write.settleStep([id, 13]), c.markets, 'CubraWrongState');
      await refundsExact(c, id);
    });

    void it('from Settling (settleStep stuck mid-way): Voided and refunded; a Settled market can never be voided', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const id = await resolved(c);
      await c.wait(c.markets.write.settleStep([id, 13]));
      await c.wait(c.markets.write.settleStep([id, 13]));
      assert.equal((await c.markets.read.getMarket([id])).state, State.Settling);
      await networkHelpers.time.increase(Number(30n * DAY));
      await c.wait(c.markets.write.finalize([id]));
      assert.equal((await c.markets.read.getMarket([id])).state, State.Voided);
      await refundsExact(c, id);

      const other = await resolved(c);
      await c.settle(other, 13);
      await networkHelpers.time.increase(Number(31n * DAY));
      await viem.assertions.revertWithCustomError(c.markets.write.finalize([other]), c.markets, 'CubraWrongState');
    });

    void it('community market: bonds were paid at resolution and are not paid again by the void', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const id = await resolved(c, true);
      assert.equal(await c.usdc.read.balanceOf([c.markets.address]), 0n, 'creator bond already returned');
      const creatorBefore = await c.usdc.read.balanceOf([c.addr(c.creator)]);
      await networkHelpers.time.increase(Number(30n * DAY));
      await c.wait(c.markets.write.finalize([id]));
      assert.equal(await c.usdc.read.balanceOf([c.addr(c.creator)]), creatorBefore);
      await refundsExact(c, id);
    });

    void it('with a fee: a void after the setup step takes the fee back out of the accrued total', async function () {
      const c = await deployCubra(connection, { feeBps: 500, harness: true });
      for (const w of c.bettors.slice(0, 6)) await c.fund(w, 100n * ONE);
      const { id } = await filledMarket(c);
      assert.equal(await c.closeAndCheck(id), true);
      await c.wait(c.markets.write.resolve([id, true], { account: c.oracle.account }));
      const harness = await c.viem.getContractAt('CubraMarketsHarness', c.markets.address);
      await c.wait(c.markets.write.settleStep([id, 13])); // the fee setup runs alone
      const fee = ((47n - 35n) * ONE * 500n) / 10_000n;
      assert.equal(await c.fhevm.cleartextDb.readUint64({ euint64: await harness.read.feesAccruedHandle() }), fee);
      await networkHelpers.time.increase(Number(30n * DAY));
      await c.wait(c.markets.write.finalize([id]));
      assert.equal(await c.fhevm.cleartextDb.readUint64({ euint64: await harness.read.feesAccruedHandle() }), 0n);
      await refundsExact(c, id);
    });

    void it('deadlines().voidableAfter follows the state: resolution timeout, then settlement timeout, then 0', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const { id } = await filledMarket(c);
      assert.equal((await c.markets.read.deadlines([id]))[2], 0n, 'Open');
      assert.equal(await c.closeAndCheck(id), true);
      const awaiting = (await c.markets.read.deadlines([id]))[2];
      assert.equal(awaiting, (await c.now()) + 30n * DAY);
      await networkHelpers.time.increase(Number(HOUR));
      await c.wait(c.markets.write.resolve([id, true], { account: c.oracle.account }));
      assert.equal((await c.markets.read.deadlines([id]))[2], (await c.now()) + 30n * DAY, 'Resolved');
      await c.settle(id, 13);
      assert.equal((await c.markets.read.deadlines([id]))[2], 0n, 'Settled');
    });
  });

  // ================================================================ claimFor (M-02)

  void describe('claimFor: anyone claims for anyone, the payout goes to the account (M-02)', function () {
    async function settledMarket(c: CubraFixture) {
      const { id } = await awaitingMarket(c);
      await c.wait(c.markets.write.resolve([id, true], { account: c.oracle.account }));
      await c.settle(id, 13);
      return id;
    }

    void it('credits the account, never the caller, with exactly what claim would; emits Claimed(id, account)', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const id = await settledMarket(c);
      const q = (47n << 20n) / 35n;
      const [b1, , , b4] = c.bettors;
      const keeperBefore = await c.vaultBalance(c.keeper);
      for (const [w, stake] of [
        [b1, 10n * ONE],
        [b4, 0n],
      ] as const) {
        const before = await c.vaultBalance(w);
        const receipt = await c.claimFor(c.keeper, id, w);
        const ev = parseEventLogs({ abi: c.markets.abi, logs: receipt.logs });
        assert.deepEqual(
          ev.map((e) => [e.eventName, e.args]),
          [['Claimed', { id, account: getAddress(c.addr(w)) }]],
        );
        assert.equal(await c.payout(w, id), (stake * q) >> 20n);
        assert.equal(await c.vaultBalance(w), before + ((stake * q) >> 20n));
        assert.equal((await c.stakes(w, id)).claimed, true);
      }
      assert.equal(await c.vaultBalance(c.keeper), keeperBefore, 'the caller gets nothing');
      assert.deepEqual(await c.markets.read.marketsOf([c.addr(c.keeper)]), []);
    });

    void it('idempotent with claim: claimFor after either is a no-op, claim after claimFor reverts, never a second credit', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const id = await settledMarket(c);
      const [b1, b2] = c.bettors;
      await c.claimFor(c.keeper, id, b1);
      const after1 = await c.vaultBalance(b1);
      const noop = await c.claimFor(c.bettors[9], id, b1);
      assert.equal(noop.logs.length, 0, 'nothing happens, nothing is emitted');
      await viem.assertions.revertWithCustomError(
        c.markets.write.claim([id], { account: b1.account }),
        c.markets,
        'CubraAlreadyClaimed',
      );
      assert.equal(await c.vaultBalance(b1), after1);

      await c.claim(b2, id);
      const after2 = await c.vaultBalance(b2);
      await c.claimFor(c.keeper, id, b2);
      assert.equal(await c.vaultBalance(b2), after2);
    });

    void it('reverts without a position or before settlement; refunds an unmet market the same way', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const { id } = await awaitingMarket(c);
      await viem.assertions.revertWithCustomError(
        c.markets.write.claimFor([id, c.addr(c.bettors[0])], { account: c.keeper.account }),
        c.markets,
        'CubraWrongState',
      );
      await viem.assertions.revertWithCustomError(
        c.markets.write.claimFor([id, c.addr(c.keeper)], { account: c.keeper.account }),
        c.markets,
        'CubraNoPosition',
      );
      const unmet = await c.createImported();
      await c.betHidden(c.bettors[0], unmet.id, false, 4n * ONE);
      assert.equal(await c.closeAndCheck(unmet.id), false);
      await c.resolveAndSettle(unmet.id, true);
      await c.claimFor(c.keeper, unmet.id, c.bettors[0]);
      assert.equal(await c.payout(c.bettors[0], unmet.id), 4n * ONE);
    });

    void it('a keeper claim and a bettor claim run the same code path (same FHE operations and events)', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const id = await settledMarket(c);
      const own = await c.claim(c.bettors[0], id); // hidden YES, wins
      const keeper = await c.claimFor(c.keeper, id, c.bettors[3]); // hidden NO, loses
      assert.deepEqual(logShape(keeper), logShape(own));
    });
  });

  // ================================================================ admin

  void describe('admin', function () {
    void it('setOracle: owner only, rejects zero, emits OracleChanged, hands over the oracle role', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [newOracle] = c.bettors;
      await viem.assertions.revertWithCustomError(
        c.markets.write.setOracle([c.addr(newOracle)], { account: c.oracle.account }),
        c.markets,
        'OwnableUnauthorizedAccount',
      );
      await viem.assertions.revertWithCustomError(
        c.markets.write.setOracle([zeroAddress]),
        c.markets,
        'CubraInvalidParameter',
      );
      await viem.assertions.emitWithArgs(c.markets.write.setOracle([c.addr(newOracle)]), c.markets, 'OracleChanged', [
        getAddress(c.addr(newOracle)),
      ]);
      const { id } = await awaitingMarket(c);
      await viem.assertions.revertWithCustomError(
        c.markets.write.resolve([id, true], { account: c.oracle.account }),
        c.markets,
        'CubraNotOracle',
      );
      await c.wait(c.markets.write.resolve([id, true], { account: newOracle.account }));
    });

    void it('setSettleStepsPerTx: owner only, only lower, never 0; settleStep follows it (H-01)', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      await viem.assertions.revertWithCustomError(
        c.markets.write.setSettleStepsPerTx([5], { account: c.oracle.account }),
        c.markets,
        'OwnableUnauthorizedAccount',
      );
      for (const bad of [0, 14, 100]) {
        await viem.assertions.revertWithCustomError(
          c.markets.write.setSettleStepsPerTx([bad]),
          c.markets,
          'CubraInvalidParameter',
        );
      }
      await viem.assertions.emitWithArgs(
        c.markets.write.setSettleStepsPerTx([5]),
        c.markets,
        'SettleStepsPerTxChanged',
        [5],
      );
      assert.equal(await c.markets.read.settleStepsPerTx(), 5);
      await viem.assertions.revertWithCustomError(
        c.markets.write.setSettleStepsPerTx([6]),
        c.markets,
        'CubraInvalidParameter',
      );
      await c.wait(c.markets.write.setSettleStepsPerTx([1]));
      const { id } = await awaitingMarket(c);
      await c.wait(c.markets.write.resolve([id, false], { account: c.oracle.account }));
      await c.wait(c.markets.write.settleStep([id, 13]));
      assert.equal((await c.markets.read.getMarket([id])).settleDone, 1);
      const calls = await c.settle(id, 13);
      assert.equal(calls.length, 63, 'one step per call, still finishes');
      assert.equal((await c.sealedClear(id)).multiplier, (47n << 20n) / 12n);
    });

    void it('ownership moves in two steps (Ownable2Step): the new owner must accept (L-05)', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [next] = c.bettors;
      await c.wait(c.markets.write.transferOwnership([c.addr(next)]));
      assert.equal(getAddress(await c.markets.read.owner()), getAddress(c.addr(c.admin)));
      assert.equal(getAddress(await c.markets.read.pendingOwner()), getAddress(c.addr(next)));
      await viem.assertions.revertWithCustomError(
        c.markets.write.acceptOwnership({ account: c.oracle.account }),
        c.markets,
        'OwnableUnauthorizedAccount',
      );
      await c.wait(c.markets.write.acceptOwnership({ account: next.account }));
      assert.equal(getAddress(await c.markets.read.owner()), getAddress(c.addr(next)));
      await viem.assertions.revertWithCustomError(
        c.markets.write.setOracle([c.addr(next)]),
        c.markets,
        'OwnableUnauthorizedAccount',
      );
    });
  });
});
