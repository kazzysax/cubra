// Privacy tests (CONFIDENTIALITY.md §3, §7): who can decrypt what, that nothing is ever made public, what events
// say, and that hidden choices leave no trace. Runs one full lifecycle (a market that met the minimum and one that
// did not, both resolved, settled and claimed) and then audits every ACL grant the chain recorded.

import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

import { type Address, type Hex, getAddress, parseAbi, parseEventLogs, zeroHash } from 'viem';

import { ONE, createConnection, deployCubra, type CubraFixture, type Wallet } from './helpers/cubra.js';

const ACL_EVENTS = parseAbi([
  'event Allowed(address indexed caller, address indexed account, bytes32 handle)',
  'event AllowedForDecryption(address indexed caller, bytes32[] handlesList)',
]);

void describe('Privacy', async function () {
  const connection = await createConnection();
  let c: CubraFixture;
  let fromBlock: bigint;
  let settledId: bigint;
  let unmetId: bigint;
  let players: Wallet[];
  /** Every handle an account may legitimately read: its vault balances, its stakes, its payouts, and the sealed
   * "minimum met" bit of each market it has claimed in. */
  const own = new Map<Address, Set<Hex>>();
  /** Sealed handles seen during the run: pools, counters, multiplier. */
  const sealedSeen = new Set<Hex>();
  /** The sealed "minimum met" bit of each market. */
  const metBits = new Set<Hex>();

  async function record(w: Wallet, ids: bigint[]) {
    const a = getAddress(c.addr(w));
    const set = own.get(a) ?? new Set<Hex>();
    set.add(await c.vault.read.balanceOf([a]));
    for (const id of ids) {
      const [yes, no, claimed] = await c.markets.read.positionOf([id, a]);
      set.add(yes);
      set.add(no);
      set.add(await c.markets.read.payoutOf([id, a]));
      if (claimed) set.add(await c.markets.read.minimumMetHandle([id]));
    }
    set.delete(zeroHash);
    own.set(a, set);
  }

  async function recordSealed(id: bigint) {
    const [poolYes, poolNo, qualYes, qualNo, multiplier] = await c.markets.read.sealedHandles([id]);
    for (const h of [poolYes, poolNo, qualYes, qualNo, multiplier]) if (h !== zeroHash) sealedSeen.add(h);
  }

  before(async function () {
    c = await deployCubra(connection);
    fromBlock = await c.publicClient.getBlockNumber();
    players = c.bettors.slice(0, 7);
    for (const w of players.slice(0, 6)) {
      await c.fund(w, 50n * ONE);
      await record(w, []);
    }
    // Settled market: hidden and public bets on both sides, one uncovered bet.
    settledId = (await c.createImported()).id;
    const plan: [Wallet, boolean, bigint, boolean][] = [
      [players[0], true, 10n * ONE, true],
      [players[1], true, 4n * ONE, true],
      [players[2], true, 3n * ONE, false],
      [players[3], false, 8n * ONE, true],
      [players[4], false, 2n * ONE, true],
      [players[5], false, 6n * ONE, false],
      [players[6], true, 9n * ONE, true], // never funded: bets an encrypted 0
    ];
    for (const [w, yes, amount, hidden] of plan) {
      if (hidden) await c.betHidden(w, settledId, yes, amount);
      else await c.betPublic(w, settledId, yes, amount);
      await record(w, [settledId]);
      await recordSealed(settledId);
    }
    assert.equal(await c.closeAndCheck(settledId), true); // test-only cleartext read
    await c.resolveAndSettle(settledId, true);
    await recordSealed(settledId);
    metBits.add(await c.markets.read.minimumMetHandle([settledId]));
    // Half the positions claim themselves, the keeper claims the other half (claimFor): either way the payout is
    // granted to the position's owner only.
    for (const [i, w] of players.entries()) {
      if (i % 2 === 0) await c.claim(w, settledId);
      else await c.claimFor(c.keeper, settledId, w);
      await record(w, [settledId]);
    }
    // Too few bettors: the minimum is not met, which nobody learns; resolved and settled like any market, then
    // every claim (own or the keeper's) refunds.
    unmetId = (await c.createImported()).id;
    await c.betHidden(players[0], unmetId, false, 2n * ONE);
    await record(players[0], [settledId, unmetId]);
    await c.betPublic(players[1], unmetId, true, ONE);
    await record(players[1], [settledId, unmetId]);
    await recordSealed(unmetId);
    assert.equal(await c.closeAndCheck(unmetId), false); // test-only cleartext read
    await c.resolveAndSettle(unmetId, false);
    await recordSealed(unmetId);
    metBits.add(await c.markets.read.minimumMetHandle([unmetId]));
    await c.claim(players[0], unmetId);
    await c.claimFor(c.keeper, unmetId, players[1]);
    for (const w of players.slice(0, 2)) await record(w, [settledId, unmetId]);
    // A withdrawal.
    await c.withdraw(players[0], 3n * ONE);
    await record(players[0], [settledId, unmetId]);
  });

  function team(): { name: string; address: Address }[] {
    return [
      { name: 'admin', address: getAddress(c.addr(c.admin)) },
      { name: 'oracle', address: getAddress(c.addr(c.oracle)) },
      { name: 'keeper', address: getAddress(c.addr(c.keeper)) },
      { name: 'creator', address: getAddress(c.addr(c.creator)) },
      { name: 'challenger', address: getAddress(c.addr(c.challenger)) },
    ];
  }

  function everyone(): { name: string; address: Address }[] {
    return [
      ...team(),
      ...players.map((w, i) => ({ name: `bettor ${String(i)}`, address: getAddress(c.addr(w)) })),
      { name: 'vault', address: getAddress(c.vault.address) },
      { name: 'cUSDC', address: getAddress(c.cusdc.address) },
    ];
  }

  void it('audit: every persistent ACL grant by the markets and the vault goes to the contract itself or to the owner of the data', async function () {
    const logs = await c.publicClient.getLogs({ address: c.acl, fromBlock, toBlock: 'latest' });
    const events = parseEventLogs({ abi: ACL_EVENTS, logs });
    const markets = getAddress(c.markets.address);
    const vault = getAddress(c.vault.address);
    const teamAddresses = new Set(team().map((t) => t.address));
    let checked = 0;
    for (const e of events) {
      if (e.eventName === 'Allowed') {
        const caller = getAddress(e.args.caller);
        const account = getAddress(e.args.account);
        assert.ok(!teamAddresses.has(account), `${account} (team role) was granted ${e.args.handle} by ${caller}`);
        if (caller === markets || caller === vault) {
          checked++;
          if (account === caller) continue;
          assert.ok(
            own.get(account)?.has(e.args.handle) === true,
            `${caller} granted ${account} a handle that is not theirs: ${e.args.handle}`,
          );
        }
      } else {
        assert.fail(`${e.args.caller} made ${e.args.handlesList.join(', ')} publicly decryptable`);
      }
    }
    assert.ok(checked > 100, `audited ${String(checked)} grants`);
    assert.equal(events.filter((e) => e.eventName === 'AllowedForDecryption').length, 0, 'nothing is ever public');
  });

  void it('pools, counters and the multiplier: decryptable by nobody (no bettor, creator, oracle, keeper, admin), never public', async function () {
    // 7 bets x 4 handles + the multiplier on the settled market, 2 bets on the voided one (minus unchanged sides).
    assert.ok(sealedSeen.size >= 25, `checked ${String(sealedSeen.size)} sealed handles`);
    for (const h of sealedSeen) {
      for (const who of everyone()) {
        assert.equal(await c.isAllowed(h, who.address), false, `${who.name} may decrypt sealed handle ${h}`);
      }
      assert.equal(await c.isAllowed(h, c.markets.address), true, 'the markets contract keeps computing on it');
      assert.equal(await c.isPublic(h), false, `sealed handle ${h} is publicly decryptable`);
    }
  });

  void it('a decryption request for a pool is refused, even from a bettor or the admin', async function () {
    const [poolYes] = await c.markets.read.sealedHandles([settledId]);
    for (const w of [players[0], c.admin, c.oracle]) {
      await assert.rejects(
        c.fhevm.helpers.decryptUint64({ euint64: poolYes, contractAddress: c.markets.address, userAddress: c.addr(w) }),
      );
    }
    const multiplier = (await c.markets.read.sealedHandles([settledId]))[4];
    await assert.rejects(
      c.fhevm.helpers.decryptUint128({
        euint128: multiplier,
        contractAddress: c.markets.address,
        userAddress: c.addr(c.keeper),
      }),
    );
  });

  void it('stakes and payouts: only their owner can decrypt them', async function () {
    for (const [i, w] of players.entries()) {
      const [yes, no] = await c.markets.read.positionOf([settledId, c.addr(w)]);
      const payout = await c.markets.read.payoutOf([settledId, c.addr(w)]);
      for (const h of [yes, no, payout]) {
        if (h === zeroHash) continue;
        for (const who of everyone()) {
          const isOwner = who.address === getAddress(c.addr(w));
          assert.equal(await c.isAllowed(h, who.address), isOwner, `${who.name} on bettor ${String(i)}'s handle`);
        }
      }
      // The owner decrypts; another bettor's request is refused.
      await c.decrypt64(payout, c.markets.address, w);
      const other = players[(i + 1) % players.length];
      await assert.rejects(
        c.fhevm.helpers.decryptUint64({
          euint64: payout,
          contractAddress: c.markets.address,
          userAddress: c.addr(other),
        }),
      );
      await assert.rejects(
        c.fhevm.helpers.decryptUint64({
          euint64: payout,
          contractAddress: c.markets.address,
          userAddress: c.addr(c.oracle),
        }),
      );
    }
  });

  void it('vault balances: only the account (and the vault) can decrypt them', async function () {
    for (const w of players) {
      const h = await c.vault.read.balanceOf([c.addr(w)]);
      if (h === zeroHash) continue;
      for (const who of everyone()) {
        const expected = who.address === getAddress(c.addr(w)) || who.address === getAddress(c.vault.address);
        assert.equal(await c.isAllowed(h, who.address), expected, `${who.name} on a vault balance`);
      }
      await assert.rejects(
        c.fhevm.helpers.decryptUint64({ euint64: h, contractAddress: c.vault.address, userAddress: c.addr(c.admin) }),
      );
    }
  });

  void it('no handle is ever publicly decryptable, the "minimum met" bit included', async function () {
    const all = new Set<Hex>([...sealedSeen, ...metBits, ...[...own.values()].flatMap((set) => [...set])]);
    assert.ok(all.size > 60, `checked ${String(all.size)} handles`);
    for (const h of all) assert.equal(await c.isPublic(h), false, `${h} is publicly decryptable`);
  });

  void it('"minimum met" is allowed only to the markets contract and to each account that claimed in that market', async function () {
    for (const id of [settledId, unmetId]) {
      const bit = await c.markets.read.minimumMetHandle([id]);
      assert.ok(metBits.has(bit));
      assert.equal(await c.isAllowed(bit, c.markets.address), true);
      for (const who of everyone()) {
        const claimed = (await c.markets.read.positionOf([id, who.address]))[2];
        assert.equal(
          await c.isAllowed(bit, who.address),
          claimed,
          `${who.name} on the minimum bit of market ${String(id)}`,
        );
      }
    }
    // The keeper claimed for players[1] in the unmet market: players[1] may read the bit, the keeper may not.
    assert.equal(await c.metAs(players[1], unmetId), false);
    assert.equal(await c.metAs(players[0], settledId), true);
    await assert.rejects(c.metAs(c.keeper, unmetId));
    await assert.rejects(c.metAs(players[2], unmetId), 'never bet there');
  });

  void it('events never carry amounts (ABI and emitted events)', async function () {
    const allowedInputs = new Set([
      'id',
      'account',
      'kind',
      'creator',
      'isYes',
      'outcome',
      'challenger',
      'done',
      'total',
      'market',
      'allowed',
      'oracle',
      'previousOwner',
      'newOwner',
      'markets',
      'steps',
      // Phase 2 rounds: round ids, slot counts, the depositing wallet, the profile, the payout address and mode.
      'round',
      'slots',
      'wallet',
      'profile',
      'destination',
      'toUSDC',
    ]);
    for (const abi of [c.markets.abi, c.vault.abi]) {
      for (const item of abi) {
        if (item.type !== 'event') continue;
        for (const input of item.inputs) {
          assert.ok(allowedInputs.has(input.name), `event ${item.name} has an unexpected field ${input.name}`);
        }
      }
    }
    // SettleProgress's done/total are step counts. Nothing is ever decrypted in public, so no
    // PublicDecryptionVerified either.
    assert.equal(
      c.markets.abi.some((x) => x.type === 'event' && x.name === ('PublicDecryptionVerified' as string)),
      false,
    );
    const logs = await c.publicClient.getLogs({
      address: [c.markets.address, c.vault.address],
      fromBlock,
      toBlock: 'latest',
    });
    const names = new Set(parseEventLogs({ abi: [...c.markets.abi, ...c.vault.abi], logs }).map((e) => e.eventName));
    for (const n of names) {
      assert.ok(
        [
          'MarketCreated',
          'Bet',
          'BetWithSide',
          'OutcomeProposed',
          'Resolved',
          'SettleProgress',
          'Claimed',
          'MarketVoided',
          'Deposited',
          'Withdrew',
          'MarketsBound',
          'OwnershipTransferred',
        ].includes(n),
        `unexpected event ${n}`,
      );
    }
  });

  void it('a hidden bet changes both pool handles and both counter handles (the chain cannot see which side moved)', async function () {
    // Note: calldata is not checked here. In the cleartext mock the input proof carries the cleartexts by design;
    // on the real network it carries only handles and coprocessor signatures (the ciphertext goes to the relayer).
    const { id } = await c.createImported();
    const w = players[2];
    const before = await c.markets.read.sealedHandles([id]);
    await c.betHidden(w, id, true, ONE);
    const after = await c.markets.read.sealedHandles([id]);
    for (let i = 0; i < 4; i++) assert.notEqual(after[i], before[i], `sealed handle ${String(i)} did not change`);
    // A public bet changes only its side's pool and counter.
    const b2 = await c.markets.read.sealedHandles([id]);
    await c.betPublic(players[3], id, false, ONE);
    const a2 = await c.markets.read.sealedHandles([id]);
    assert.equal(a2[0], b2[0]);
    assert.notEqual(a2[1], b2[1]);
    assert.equal(a2[2], b2[2]);
    assert.notEqual(a2[3], b2[3]);
  });

  void it('a loser claim and a winner claim, and a covered and an uncovered bet, emit the same events', async function () {
    const logs = await c.publicClient.getLogs({ address: c.markets.address, fromBlock, toBlock: 'latest' });
    const claimed = parseEventLogs({ abi: c.markets.abi, logs, eventName: 'Claimed' });
    assert.ok(claimed.length >= 9);
    for (const e of claimed) assert.deepEqual(Object.keys(e.args).sort(), ['account', 'id']);
    const bets = parseEventLogs({ abi: c.markets.abi, logs, eventName: 'Bet' });
    for (const e of bets) assert.deepEqual(Object.keys(e.args).sort(), ['account', 'id']);
  });
});
