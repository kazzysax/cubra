// Challenger proofs of concept: what an observer or another bettor can work out WITHOUT decrypting anything they
// aren't allowed to, and integrity problems with time (review/challenge/FINDINGS.md).
// Still OPEN, kept as the challenger wrote them ("challenge: …", PASS while the problem exists): H-02 (the public
// minimum bit plus shown sides) and H-03 (no early close), both on hold for the founder's decision; M-01 (puppet
// wallets). Fixed and turned into a regression test (PASSES when the fix holds): L-02 (no bet in the creation
// block).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { type Hex, getAddress, zeroHash } from 'viem';

import { DAY, HOUR, ONE, State, createConnection, deployCubra, type Wallet } from '../helpers/cubra.js';

void describe('challenge: inference and market integrity', async function () {
  const connection = await createConnection();
  const { networkHelpers } = connection;

  void it('challenge: the public "minimum met" bit plus the shown sides tells everyone the side of every hidden bettor', async function () {
    const c = await deployCubra(connection);
    const players = c.bettors.slice(0, 6);
    for (const w of players) await c.fund(w, 20n * ONE);
    const fromBlock = await c.publicClient.getBlockNumber();
    const { id } = await c.createImported(DAY);
    // Three bettors show Yes. Three keep their side hidden (the app's default); all three are on No.
    for (const w of players.slice(0, 3)) await c.betPublic(w, id, true, 2n * ONE);
    for (const w of players.slice(3)) await c.betHidden(w, id, false, 3n * ONE);
    assert.equal(await c.closeAndCheck(id), true);

    // An observer with public data only: Bet / BetWithSide events and the public minimum bit.
    const events = await c.publicClient.getContractEvents({
      address: c.markets.address,
      abi: c.markets.abi,
      fromBlock,
    });
    const shown = new Map<string, boolean>();
    const hidden = new Set<string>();
    let met: boolean | undefined;
    for (const e of events as unknown as { eventName: string; args: Record<string, unknown> }[]) {
      if (e.eventName === 'BetWithSide' && e.args.id === id)
        shown.set(getAddress(e.args.account as string), e.args.isYes as boolean);
      if (e.eventName === 'Bet' && e.args.id === id) hidden.add(getAddress(e.args.account as string));
      if (e.eventName === 'MinimumCheckFinalized' && e.args.id === id) met = e.args.met as boolean;
    }
    for (const a of shown.keys()) hidden.delete(a);
    const shownNo = [...shown.values()].filter((y) => !y).length;
    // "met" means at least 3 bettors with >= 1 cUSDC on No. None showed No, and only 3 wallets are hidden:
    assert.equal(met, true);
    assert.equal(hidden.size, 3);
    assert.equal(shownNo, 0);
    // The rule an observer applies: if the minimum is met and the hidden wallets are exactly the bettors still
    // needed on one side, every one of them is on that side.
    const needNo = 3 - shownNo;
    const deducedNo = hidden.size === needNo ? [...hidden] : [];
    assert.equal(deducedNo.length, 3, 'the observer concludes every hidden bettor is on No, with at least 1 cUSDC');

    // Ground truth from the mock's cleartext store: the deduction is right.
    for (const w of players.slice(3)) {
      const [yes, no] = await c.markets.read.positionOf([id, c.addr(w)]);
      assert.equal(await c.fhevm.cleartextDb.readUint64({ euint64: yes }), 0n);
      assert.ok((await c.fhevm.cleartextDb.readUint64({ euint64: no })) >= ONE);
      assert.ok(deducedNo.includes(getAddress(c.addr(w))));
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
      'CubraWrongState',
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
