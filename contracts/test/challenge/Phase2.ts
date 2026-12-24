// Regressions for the contract side of the challenger's Phase 2 review (review/challenge/FINDINGS.md, "Phase 2
// review"; docs/PHASE2.md §7 "Contracts"). Each test passes while the fix holds.
// - P2-M-05: payOut once per (round, destination); the USDC unwrap id on-chain, so anyone finalizes after a restart.
// - Flooding (P2-Info, linkage.mts part B): one slot per wallet per deposit round, one per profile per withdrawal
//   round. Sybil wallets still can (each needs its own public shield first): documented, not fixed.
// - Stuck rounds (P2-Info): refundDeposit / cancelWithdrawal after stuckTimeout on a round that never closed.
// - P2-R-02 (recheck): claimDepositRounds batches several closed rounds within the HCU limit.
// - P2-R-01 (recheck): a stuck round takes no new slots; only live slots count toward closing (stuck-refund.mts).

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { type TransactionReceipt, getAddress, parseAbi, parseEventLogs } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

import { DAY, ONE, createConnection, deployCubra, type CubraFixture } from '../helpers/cubra.js';

const WRAPPER = parseAbi([
  'event UnwrapRequested(address indexed receiver, bytes32 indexed unwrapRequestId, bytes32 amount)',
  'function unwrapAmount(bytes32 unwrapRequestId) view returns (bytes32)',
  'function unwrapRequester(bytes32 unwrapRequestId) view returns (address)',
]);

async function closeWithdrawals(c: CubraFixture, toUSDC: boolean) {
  await c.networkHelpers.time.increase(Number(await c.vault.read.roundWindow()));
  const [, id] = await c.vault.read.currentWithdrawalRound([toUSDC]);
  await c.wait(c.vault.write.closeWithdrawalRound([toUSDC]));
  return id;
}

void describe('Challenge: Phase 2 contract fixes', async function () {
  const connection = await createConnection();

  void it('regression P2-M-05: a third party pays a USDC destination first, the relayer restarts, and anyone still finalizes from the on-chain unwrap id', async function () {
    const c = await deployCubra(connection);
    const profiles = c.bettors.slice(0, 3);
    for (const p of profiles) await c.fund(p, 5n * ONE);
    const dest = privateKeyToAccount(generatePrivateKey()).address;
    await c.requestWithdrawal(profiles[0], 4n * ONE, dest, true);
    await c.requestWithdrawal(profiles[1], ONE, privateKeyToAccount(generatePrivateKey()).address, true);
    await c.requestWithdrawal(profiles[2], ONE, privateKeyToAccount(generatePrivateKey()).address, true);
    const round = await closeWithdrawals(c, true);

    // Someone other than the relayer pays the destination out (the destination is known, e.g. a wallet split).
    const outsider = c.bettors[9];
    await c.wait(c.vault.write.payOut([round, dest], { account: outsider.account }));
    // The relayer's own payout of the same pair now reverts instead of emitting another PaidOut and another unwrap.
    await assert.rejects(c.vault.write.payOut([round, dest], { account: c.keeper.account }), /CubraVaultAlreadyPaid/);

    // The relayer kept nothing in memory: it reads the id from the vault, then the handle from the wrapper.
    const id = await c.vault.read.unwrapRequestOf([round, dest]);
    assert.notEqual(BigInt(id), 0n);
    const read = (functionName: 'unwrapAmount' | 'unwrapRequester') =>
      c.publicClient.readContract({ address: c.cusdc.address, abi: WRAPPER, functionName, args: [id] });
    assert.equal(getAddress(await read('unwrapRequester')), getAddress(dest));
    const dec = await c.fhevm.helpers.decryptPublicUint64WithSignatures({ euint64: await read('unwrapAmount') });
    await c.wait(
      c.cusdc.write.finalizeUnwrap([id, dec.clearValue, dec.checkSignaturesArgs.decryptionProof], {
        account: c.keeper.account,
      }),
    );
    assert.equal(await c.usdc.read.balanceOf([dest]), 4n * ONE);
    assert.equal(await read('unwrapRequester'), '0x0000000000000000000000000000000000000000', 'finalized');
  });

  void it('regression P2-M-05: repeated payouts can no longer be used to probe a destination again and again', async function () {
    const c = await deployCubra(connection);
    const profiles = c.bettors.slice(0, 3);
    for (const p of profiles) await c.fund(p, 5n * ONE);
    for (const p of profiles)
      await c.requestWithdrawal(p, ONE, privateKeyToAccount(generatePrivateKey()).address, true);
    const round = await closeWithdrawals(c, true);
    const probe = privateKeyToAccount(generatePrivateKey()).address;
    const first = await c.wait(c.vault.write.payOut([round, probe]));
    assert.equal(parseEventLogs({ abi: WRAPPER, logs: first.logs, eventName: 'UnwrapRequested' }).length, 1);
    for (let i = 0; i < 3; i++) await assert.rejects(c.vault.write.payOut([round, probe]), /CubraVaultAlreadyPaid/);
  });

  void it('flooding (linkage.mts part B): one attacker wallet can add only one slot to a deposit round, one profile only one request to a withdrawal round', async function () {
    const c = await deployCubra(connection);
    const [victim, attacker, attacker2, victimProfile] = c.bettors;
    await c.depositToRound(victim, c.addr(victimProfile), 5n * ONE);
    // The PoC's attacker filled the round with two 1-micro-USDC deposits; from one wallet the second now reverts.
    await c.depositToRound(attacker, c.addr(attacker), 1n);
    await assert.rejects(c.depositToRound(attacker, c.addr(attacker), 1n), /CubraVaultAlreadyInRound/);
    const [, round] = await c.vault.read.currentDepositRound();
    assert.equal((await c.vault.read.depositRound([round])).slots, 2);
    assert.deepEqual(await c.vault.read.depositSlotOf([round, c.addr(attacker)]), [true, false]);
    // Residual (documented): a second wallet, with its own public shield, still takes a slot.
    await c.depositToRound(attacker2, c.addr(attacker2), 1n);
    assert.equal((await c.vault.read.depositRound([round])).slots, 3);

    // Withdrawal rounds: one request per profile per round (per mode).
    const p = c.bettors[5];
    await c.fund(p, 5n * ONE);
    await c.requestWithdrawal(p, ONE, c.addr(c.bettors[6]), false);
    await assert.rejects(c.requestWithdrawal(p, ONE, c.addr(c.bettors[7]), false), /CubraVaultAlreadyInRound/);
    // The other mode's round is a different round.
    await c.requestWithdrawal(p, ONE, c.addr(c.bettors[7]), true);
  });

  void describe('claimDepositRounds (P2-R-02)', function () {
    void it('claims several closed rounds in one transaction: same credit and one DepositRoundClaimed per round', async function () {
      const c = await deployCubra(connection);
      const p = c.bettors[12];
      const ids: bigint[] = [];
      for (let k = 0; k < 3; k++) {
        ids.push(await c.vault.read.depositRoundCount());
        for (let i = 0; i < 3; i++)
          await c.depositToRound(c.bettors[i], c.addr(i === k ? p : c.bettors[13]), BigInt(k + 1) * ONE);
        await c.networkHelpers.time.increase(Number(await c.vault.read.roundWindow()));
        await c.wait(c.vault.write.closeDepositRound());
      }
      const r = await c.wait(c.vault.write.claimDepositRounds([ids], { account: p.account }));
      const claimed = parseEventLogs({ abi: c.vault.abi, logs: r.logs, eventName: 'DepositRoundClaimed' });
      assert.deepEqual(
        claimed.map((e) => e.args.round),
        ids,
      );
      assert.ok(claimed.every((e) => getAddress(e.args.profile) === getAddress(c.addr(p))));
      assert.equal(await c.vaultBalance(p), 6n * ONE);
      for (const id of ids) assert.ok(await c.vault.read.hasClaimedDepositRound([id, c.addr(p)]));
      // Claiming again credits 0, as with the single claim.
      await c.wait(c.vault.write.claimDepositRounds([ids], { account: p.account }));
      assert.equal(await c.vaultBalance(p), 6n * ONE);
    });

    void it('refuses a batch above maxRoundSize() total slots, an empty batch and a round that is not closed', async function () {
      const c = await deployCubra(connection, { vaultHarness: true });
      const harness = await c.viem.getContractAt('CubraVaultHarness', c.vault.address);
      const ids: bigint[] = [];
      for (let k = 0; k < 2; k++) {
        ids.push(await c.vault.read.depositRoundCount());
        for (let i = 0; i < 3; i++) await c.depositToRound(c.bettors[i], c.addr(c.bettors[12]), ONE);
        await c.networkHelpers.time.increase(Number(await c.vault.read.roundWindow()));
        await c.wait(c.vault.write.closeDepositRound());
      }
      await c.wait(harness.write.setMaxRoundSize([5n]));
      await assert.rejects(c.vault.write.claimDepositRounds([ids]), /CubraVaultBatchTooLarge/);
      await assert.rejects(c.vault.write.claimDepositRounds([[]]), /CubraVaultBatchTooLarge/);
      await c.depositToRound(c.bettors[0], c.addr(c.bettors[12]), ONE);
      await assert.rejects(c.vault.write.claimDepositRounds([[ids[0], ids[1] + 1n]]), /CubraVaultRoundNotClosed/);
      await c.wait(harness.write.setMaxRoundSize([6n]));
      await c.wait(c.vault.write.claimDepositRounds([ids], { account: c.bettors[12].account }));
      assert.equal(await c.vaultBalance(c.bettors[12]), 6n * ONE);
    });
  });

  void describe('stuck rounds', function () {
    void it('a deposit round that never closes: after stuckTimeout each wallet takes its own deposit back as cUSDC, once; never before, never someone else’s', async function () {
      const c = await deployCubra(connection);
      const [w1, w2, p1, p2, stranger] = c.bettors;
      await c.depositToRound(w1, c.addr(p1), 3n * ONE);
      await c.depositToRound(w2, c.addr(p2), 2n * ONE);
      const [, round] = await c.vault.read.currentDepositRound();
      // Two slots: below the minimum, the round can't close.
      await c.networkHelpers.time.increase(Number(DAY) - 60);
      assert.equal((await c.vault.read.depositRound([round])).refundable, false);
      await assert.rejects(c.vault.write.refundDeposit([round], { account: w1.account }), /CubraVaultNotStuck/);
      await c.networkHelpers.time.increase(60);
      assert.equal((await c.vault.read.depositRound([round])).refundable, true);

      await assert.rejects(c.vault.write.refundDeposit([round], { account: stranger.account }), /CubraVaultNoSlot/);
      const r = await c.wait(c.vault.write.refundDeposit([round], { account: w1.account }));
      const [e] = parseEventLogs({ abi: c.vault.abi, logs: r.logs, eventName: 'DepositRefunded' });
      assert.deepEqual(Object.keys(e.args).sort(), ['round', 'wallet']);
      assert.equal(await c.cusdcBalance(w1), 3n * ONE, 'the exact deposit is back');
      await assert.rejects(c.vault.write.refundDeposit([round], { account: w1.account }), /CubraVaultNoSlot/);
      assert.deepEqual(await c.vault.read.depositSlotOf([round, c.addr(w1)]), [true, true]);
      // The refunded slot is a sealed 0 that only the vault holds, and no longer counts as live.
      const slots = await c.slotsClear('deposit', round);
      assert.equal(slots[0].amount, 0n);
      assert.ok(await c.isAllowed(slots[0].amountHandle, c.vault.address));
      for (const w of c.wallets) assert.ok(!(await c.isAllowed(slots[0].amountHandle, c.addr(w))));
      const info = await c.vault.read.depositRound([round]);
      assert.equal(info.slots, 2);
      assert.equal(info.liveSlots, 1);

      // P2-R-01: the stuck round takes no new slots. The next deposits (w1 again, and a newcomer) open a new round.
      await c.depositToRound(w1, c.addr(p1), ONE);
      await c.depositToRound(c.bettors[6], c.addr(p2), ONE);
      const [, next] = await c.vault.read.currentDepositRound();
      assert.equal(next, round + 1n);
      assert.equal((await c.vault.read.depositRound([round])).slots, 2, 'the stuck round did not grow');
      assert.equal((await c.vault.read.depositRound([next])).liveSlots, 2);
      // The stuck round never closes; it stays refundable for w2, whose deposit is still in it.
      await c.networkHelpers.time.increase(Number(DAY));
      assert.equal((await c.vault.read.depositRound([round])).closable, false);
      await assert.rejects(
        c.vault.write.claimDepositRound([round], { account: p2.account }),
        /CubraVaultRoundNotClosed/,
      );
      await c.wait(c.vault.write.refundDeposit([round], { account: w2.account }));
      assert.equal(await c.cusdcBalance(w2), 2n * ONE);
      assert.equal((await c.vault.read.depositRound([round])).liveSlots, 0);
    });

    void it('a stuck round that may still close is closed by the next deposit, which goes into a fresh round', async function () {
      const c = await deployCubra(connection);
      for (let i = 0; i < 3; i++) await c.depositToRound(c.bettors[i], c.addr(c.bettors[10 + i]), ONE);
      const [, round] = await c.vault.read.currentDepositRound();
      await c.networkHelpers.time.increase(Number(DAY));
      assert.equal((await c.vault.read.depositRound([round])).closable, true);
      const r = await c.depositToRound(c.bettors[3], c.addr(c.bettors[13]), ONE);
      const [closed] = parseEventLogs({ abi: c.vault.abi, logs: r.logs, eventName: 'DepositRoundClosed' });
      assert.equal(closed.args.round, round);
      assert.equal(closed.args.slots, 3n);
      const [, next] = await c.vault.read.currentDepositRound();
      assert.equal(next, round + 1n);
      assert.equal((await c.vault.read.depositRound([next])).slots, 1);
      await c.wait(c.vault.write.claimDepositRound([round], { account: c.bettors[10].account }));
      assert.equal(await c.vaultBalance(c.bettors[10]), ONE);
    });

    void it('regression P2-R-01 (stuck-refund.mts): two cancels and a late request no longer close a "3 slot" round holding one live request', async function () {
      const c = await deployCubra(connection);
      const [p1, p2, p3, d1, d2, d3, p4, p5] = c.bettors;
      for (const p of [p1, p2, p3, p4, p5]) await c.fund(p, 2n * ONE);
      await c.requestWithdrawal(p1, ONE, c.addr(d1), false);
      await c.requestWithdrawal(p2, ONE, c.addr(d2), false);
      const [, x0] = await c.vault.read.currentWithdrawalRound([false]);
      await c.networkHelpers.time.increase(Number(DAY));
      await c.wait(c.vault.write.cancelWithdrawal([x0], { account: p1.account }));
      await c.wait(c.vault.write.cancelWithdrawal([x0], { account: p2.account }));
      assert.equal((await c.vault.read.withdrawalRound([x0])).liveSlots, 0);

      // P3 files: it does not join the stuck round, and nothing closes with fewer than 3 live requests.
      await c.requestWithdrawal(p3, ONE, c.addr(d3), false);
      const [, x1] = await c.vault.read.currentWithdrawalRound([false]);
      assert.equal(x1, x0 + 1n);
      assert.equal((await c.vault.read.withdrawalRound([x0])).slots, 2, 'the stuck round did not grow');
      await assert.rejects(c.vault.write.closeWithdrawalRound([false]), /CubraVaultRoundNotClosable/);
      await c.networkHelpers.time.increase(Number(await c.vault.read.roundWindow()));
      await assert.rejects(c.vault.write.closeWithdrawalRound([false]), /CubraVaultRoundNotClosable/);
      await assert.rejects(c.vault.write.payOut([x0, c.addr(d3)]), /CubraVaultRoundNotClosed/);

      // It closes only with 3 live requests, and the public count says 3.
      await c.requestWithdrawal(p4, ONE, c.addr(d1), false);
      await c.requestWithdrawal(p5, ONE, c.addr(d2), false);
      const r = await c.wait(c.vault.write.closeWithdrawalRound([false]));
      const [closed] = parseEventLogs({ abi: c.vault.abi, logs: r.logs, eventName: 'WithdrawalRoundClosed' });
      assert.equal(closed.args.round, x1);
      assert.equal(closed.args.slots, 3n);
    });

    void it('a cancel in a stuck round drops it below the minimum: it can no longer close, and the next request opens a fresh round', async function () {
      const c = await deployCubra(connection);
      const [p1, p2, p3, d, p4] = c.bettors;
      for (const p of [p1, p2, p3, p4]) await c.fund(p, 2n * ONE);
      for (const p of [p1, p2, p3]) await c.requestWithdrawal(p, ONE, c.addr(d), false);
      const [, x0] = await c.vault.read.currentWithdrawalRound([false]);
      await c.networkHelpers.time.increase(Number(DAY));
      assert.equal((await c.vault.read.withdrawalRound([x0])).closable, true);
      await c.wait(c.vault.write.cancelWithdrawal([x0], { account: p1.account }));
      const info = await c.vault.read.withdrawalRound([x0]);
      assert.equal(info.closable, false);
      assert.equal(info.liveSlots, 2);
      await assert.rejects(c.vault.write.closeWithdrawalRound([false]), /CubraVaultRoundNotClosable/);
      const r = await c.requestWithdrawal(p4, ONE, c.addr(d), false);
      assert.equal(parseEventLogs({ abi: c.vault.abi, logs: r.logs, eventName: 'WithdrawalRoundClosed' }).length, 0);
      const [, x1] = await c.vault.read.currentWithdrawalRound([false]);
      assert.equal(x1, x0 + 1n);
      // The other two can still cancel.
      await c.wait(c.vault.write.cancelWithdrawal([x0], { account: p2.account }));
      assert.equal(await c.vaultBalance(p2), 2n * ONE);
    });

    void it('a withdrawal round that never closes: after stuckTimeout the profile cancels its own request back into its balance', async function () {
      const c = await deployCubra(connection);
      const [p, q, dest] = c.bettors;
      await c.fund(p, 5n * ONE);
      await c.fund(q, 5n * ONE);
      await c.requestWithdrawal(p, 4n * ONE, c.addr(dest), false);
      await c.requestWithdrawal(q, ONE, c.addr(dest), false);
      const [, round] = await c.vault.read.currentWithdrawalRound([false]);
      assert.equal(await c.vaultBalance(p), ONE);
      await assert.rejects(c.vault.write.cancelWithdrawal([round], { account: p.account }), /CubraVaultNotStuck/);
      await c.networkHelpers.time.increase(Number(DAY));
      assert.equal((await c.vault.read.withdrawalRound([round])).refundable, true);
      await assert.rejects(c.vault.write.cancelWithdrawal([round], { account: dest.account }), /CubraVaultNoSlot/);
      const r: TransactionReceipt = await c.wait(c.vault.write.cancelWithdrawal([round], { account: p.account }));
      const [e] = parseEventLogs({ abi: c.vault.abi, logs: r.logs, eventName: 'WithdrawalCancelled' });
      assert.deepEqual(Object.keys(e.args).sort(), ['profile', 'round']);
      assert.equal(await c.vaultBalance(p), 5n * ONE, 'the request is back in the balance');
      await assert.rejects(c.vault.write.cancelWithdrawal([round], { account: p.account }), /CubraVaultNoSlot/);
      assert.deepEqual(await c.vault.read.withdrawalSlotOf([round, c.addr(p)]), [true, true]);

      // q's request stays in the stuck round and q can still cancel it; the round never pays out.
      await assert.rejects(c.vault.write.payOut([round, c.addr(dest)]), /CubraVaultRoundNotClosed/);
      await c.wait(c.vault.write.cancelWithdrawal([round], { account: q.account }));
      assert.equal(await c.vaultBalance(q), 5n * ONE);
    });
  });
});
