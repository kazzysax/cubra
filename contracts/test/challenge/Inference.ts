// Challenger proofs of concept: what an observer or another bettor can work out WITHOUT decrypting anything they
// aren't allowed to, and integrity problems with time (review/challenge/FINDINGS.md).
// Still OPEN, kept as the challenger wrote them ("challenge: …", PASS while the problem exists): H-03 (no early
// close; the founder is considering an automatic oracle instead) and M-01 (puppet wallets). Fixed and turned into
// regression tests (PASS when the fix holds): H-02 (the minimum is sealed: no public value exists to combine with
// the shown sides) and L-02 (no bet in the creation block).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { type Hex, getAddress, parseAbi, parseEventLogs, zeroHash } from 'viem';

import { DAY, HOUR, ONE, State, createConnection, deployCubra, type Wallet } from '../helpers/cubra.js';

void describe('challenge: inference and market integrity', async function () {
  const connection = await createConnection();
  const { networkHelpers } = connection;

  void it('regression H-02: an observer of every event, view and public value sees exactly the same chain whether the hidden bettors made the minimum or not', async function () {
    // The challenger's market: three bettors show Yes, three hide their side. World A: the hidden three are on No,
    // so the minimum is met. World B: they are on Yes too, so No has nobody and the minimum is not met. Before the
    // fix the public "minimum met" bit told them apart, and with it every hidden side. Now both worlds must look
    // the same to anyone without a decryption right.
    const c = await deployCubra(connection);
    const players = c.bettors.slice(0, 6);
    for (const w of players) await c.fund(w, 20n * ONE);
    const start = await networkHelpers.takeSnapshot();
    const acl = parseAbi([
      'event Allowed(address indexed caller, address indexed account, bytes32 handle)',
      'event AllowedForDecryption(address indexed caller, bytes32[] handlesList)',
    ]);
    const decodable = [...c.markets.abi, ...c.vault.abi, ...acl];

    async function world(hiddenYes: boolean) {
      const fromBlock = (await c.publicClient.getBlockNumber()) + 1n;
      const { id } = await c.createImported(DAY);
      for (const w of players.slice(0, 3)) await c.betPublic(w, id, true, 2n * ONE);
      for (const w of players.slice(3)) await c.betHidden(w, id, hiddenYes, 3n * ONE);
      await c.resolveAndSettle(id, true);
      for (const w of players) await c.claimFor(c.keeper, id, w); // the keeper claims for everyone

      // Everything public. Logs: our contracts' events decoded (none carries a handle), the ACL's grants without
      // the (opaque) handle, and every other log (the FHE executor's) by shape: its data is handles and constants.
      const logs = await c.publicClient.getLogs({ fromBlock, toBlock: 'latest' });
      const seen = logs.map((l) => {
        const decoded = parseEventLogs({ abi: decodable, logs: [l] });
        const where = getAddress(l.address);
        if (decoded.length === 0)
          return `${where}:${l.topics[0] ?? ''}:${String(l.topics.length)}:${String(l.data.length)}`;
        const e = decoded[0];
        const { handle: _h, ...args } = e.args as Record<string, unknown>;
        return `${where}:${e.eventName}:${JSON.stringify(args, (_k, v: unknown) => (typeof v === 'bigint' ? String(v) : v))}`;
      });
      assert.ok(!seen.some((x) => x.includes('AllowedForDecryption')), 'nothing was made publicly decryptable');
      const m = await c.markets.read.getMarket([id]);
      const views = {
        market: [m.state, m.kind, m.outcome, m.settleDone, m.settleTotal, m.question, m.creator],
        deadlines: (await c.markets.read.deadlines([id])).map((x) => (x === 0n ? 0n : x - m.closeTime)),
        bettors: await c.markets.read.bettorsOf([id, 0n, 100n]),
        count: await c.markets.read.bettorCount([id]),
        positions: await Promise.all(
          players.map(async (w) => (await c.markets.read.positionOf([id, c.addr(w)])).slice(2)),
        ),
      };
      // Every handle anyone could look up is publicly decryptable by nobody.
      const [poolYes, poolNo, qualYes, qualNo, q] = await c.markets.read.sealedHandles([id]);
      const met = await c.markets.read.minimumMetHandle([id]);
      for (const h of [poolYes, poolNo, qualYes, qualNo, q, met]) assert.equal(await c.isPublic(h), false);
      // Ground truth (test-only cleartext reads and each owner's own decryption): the worlds really differ.
      const truth = { met: await c.metClear(id), payouts: [] as bigint[] };
      for (const w of players) truth.payouts.push(await c.payout(w, id));
      return { observed: { seen, views }, truth };
    }

    const a = await world(false);
    await start.restore();
    const b = await world(true);
    assert.equal(a.truth.met, true);
    assert.equal(b.truth.met, false);
    assert.deepEqual(
      a.truth.payouts,
      [5n, 5n, 5n, 0n, 0n, 0n].map((x) => x * ONE - (x === 0n ? 0n : 0n)),
    );
    assert.deepEqual(
      b.truth.payouts,
      [2n, 2n, 2n, 3n, 3n, 3n].map((x) => x * ONE),
    );
    assert.ok(a.observed.seen.length > 100, `compared ${String(a.observed.seen.length)} logs`);
    assert.deepEqual(b.observed, a.observed, 'the same public chain in both worlds');
    // And no event in the ABI can carry the bit any more.
    for (const item of c.markets.abi) {
      if (item.type === 'event')
        assert.ok(!item.inputs.some((i) => (i.name as string) === 'met'), `${item.name} has a met field`);
    }
  });

  void it('challenge: three puppet wallets betting on both sides satisfy the minimum rule and learn a lone real bettor’s hidden side and exact stake', async function () {
    const c = await deployCubra(connection);
    const [alice, p1, p2, p3] = c.bettors;
    const A = 37_654_321n; // Alice's stake: hidden side, hidden amount
    await c.fund(alice, 50n * ONE);
    for (const w of [p1, p2, p3]) await c.fund(w, 60n * ONE);
    const { id } = await c.createImported(DAY);
    await c.betHidden(alice, id, true, A);
    // Mallory's puppets bet on both sides, so each counts once on Yes and once on No.
    const puppetYes = new Map<Wallet, bigint>([
      [p1, ONE],
      [p2, ONE],
      [p3, 50n * ONE],
    ]);
    for (const [w, y] of puppetYes) {
      await c.betHidden(w, id, true, y);
      await c.betHidden(w, id, false, ONE);
    }
    // Premise only (test-only cleartext read): the puppets make the sealed minimum hold.
    assert.equal(await c.closeAndCheck(id), true, 'minimum met: 4 bettors on Yes, 3 on No (the same three wallets)');
    await c.wait(c.markets.write.resolve([id, true], { account: c.oracle.account }));
    await c.settle(id, 13);
    for (const w of [p1, p2, p3]) await c.claim(w, id);

    // Mallory knows her own stakes and decrypts her own payouts. Nothing else.
    const Y = [...puppetYes.values()].reduce((a, b) => a + b, 0n);
    const N = 3n * ONE;
    const big = await c.payout(p3, id); // floor(50 cUSDC * q / 2^20)
    const r = Number(big) / Number(50n * ONE); // ≈ (A + Y + N) / (W), W = winning pool
    // If Alice were on No: r = (A + Y + N) / Y >= (Y + N) / Y; here r is below that, so Alice is on Yes and
    // r = (A + Y + N) / (A + Y)  =>  A = N / (r - 1) - Y.
    assert.ok(r < Number(Y + N) / Number(Y), 'side deduced: Alice is on Yes');
    const estimate = Number(N) / (r - 1) - Number(Y);
    const error = Math.abs(estimate - Number(A));
    assert.ok(
      error < 1_000,
      `Alice's stake recovered to within ${error.toFixed(0)} micro-cUSDC (${(estimate / 1e6).toFixed(6)} vs 37.654321)`,
    );
  });

  void it('challenge: once an outcome is known before closeTime, a late bettor takes the losers’ money and nobody can close the market early', async function () {
    const c = await deployCubra(connection);
    const players = c.bettors.slice(0, 6);
    const late = c.bettors[6];
    for (const w of players) await c.fund(w, 10n * ONE);
    await c.fund(late, 100n * ONE);
    const { id, closeTime } = await c.createImported(DAY);
    for (const [i, w] of players.entries()) await c.betHidden(w, id, i < 3, 5n * ONE);

    // The event happens (Yes) an hour before close. The oracle can't act while the market is Open...
    await networkHelpers.time.increaseTo(closeTime - HOUR);
    await c.viem.assertions.revertWithCustomError(
      c.markets.write.resolve([id, true], { account: c.oracle.account }),
      c.markets,
      'CubraBettingStillOpen', // was CubraWrongState before the H-02 fix; the PoC is otherwise unchanged
    );
    // ...and the contract has no function to stop betting early.
    const names = new Set(c.markets.abi.filter((x) => x.type === 'function').map((x) => (x as { name: string }).name));
    for (const n of ['closeEarly', 'closeNow', 'setCloseTime', 'pause', 'haltBetting', 'cancel'])
      assert.equal(names.has(n), false);

    // A late bettor who knows the result bets 100 on Yes, a minute before close, side hidden.
    await networkHelpers.time.increaseTo(closeTime - 60n);
    await c.betHidden(late, id, true, 100n * ONE);
    assert.equal(await c.closeAndCheck(id), true);
    await c.wait(c.markets.write.resolve([id, true], { account: c.oracle.account }));
    await c.settle(id, 13);
    await c.claim(late, id);
    await c.claim(players[0], id);
    const latePayout = await c.payout(late, id);
    const honestPayout = await c.payout(players[0], id);
    // Without the late bet each honest Yes bettor would get 10 (2x). With it: 5 x 130 / 115 = 5.65.
    assert.ok(latePayout > 113n * ONE, `late bettor: 100 -> ${String(latePayout)}`);
    assert.ok(honestPayout < 6n * ONE, `honest Yes bettor: 5 -> ${String(honestPayout)} instead of 10`);
  });

  void it('regression L-02: a bet in the market’s creation block is refused, so a pool handle is never a bettor’s stake handle', async function () {
    const c = await deployCubra(connection);
    const [b1, b2] = c.bettors;
    await c.fund(b1, 10n * ONE);
    await c.fund(b2, 10n * ONE);
    const id = await c.markets.read.marketCount();
    const closeTime = (await c.now()) + DAY;
    const enc = await c.fhevm.client.encryptValues({
      values: [
        { type: 'ebool', value: true },
        { type: 'euint64', value: 4n * ONE },
      ],
      contractAddress: c.markets.address,
      userAddress: c.addr(b1),
    });
    const [yesHandle, amountHandle] = enc.encryptedValues as readonly Hex[];

    await connection.provider.request({ method: 'evm_setAutomine', params: [false] });
    let h1: Hex, h2: Hex;
    try {
      h1 = await c.markets.write.createImported(['Same block?', 'Test', closeTime, 'x'], { gas: 3_000_000n });
      h2 = await c.markets.write.betHidden([id, yesHandle, amountHandle, enc.inputProof], {
        account: b1.account,
        gas: 12_000_000n,
      });
      await networkHelpers.mine();
    } finally {
      await connection.provider.request({ method: 'evm_setAutomine', params: [true] });
    }
    const r1 = await c.publicClient.getTransactionReceipt({ hash: h1 });
    const r2 = await c.publicClient.getTransactionReceipt({ hash: h2 });
    assert.equal(r1.blockNumber, r2.blockNumber, 'one block');
    assert.equal(r1.status, 'success');
    assert.equal(r2.status, 'reverted', 'the same-block bet is refused (CubraTooEarly)');
    const [stakeYes] = await c.markets.read.positionOf([id, c.addr(b1)]);
    assert.equal(stakeYes, zeroHash, 'no position was opened');

    // From the next block on, the first bettor's stake and the pool are different handles, and the pool is
    // allowed to nobody but the markets contract.
    await c.betHidden(b1, id, true, 4n * ONE);
    const [poolYes, poolNo] = await c.markets.read.sealedHandles([id]);
    const [yes, no] = await c.markets.read.positionOf([id, c.addr(b1)]);
    assert.notEqual(poolYes, yes);
    assert.notEqual(poolNo, no);
    assert.equal(await c.isAllowed(poolYes, c.addr(b1)), false);
    assert.equal(await c.isAllowed(poolNo, c.addr(b1)), false);
    assert.equal(await c.decrypt64(yes, c.markets.address, b1), 4n * ONE);
    await c.betHidden(b2, id, false, ONE);
    assert.equal((await c.markets.read.getMarket([id])).state, State.Open);
  });
});
