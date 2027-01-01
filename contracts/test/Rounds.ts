// Phase 2: deposit rounds and withdrawal rounds (CubraVault v2, ICubraVaultRounds; docs/PHASE2.md §3).
// Wallets deposit for encrypted profiles, profiles claim and withdraw to encrypted destinations, anyone pays out.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  type Address,
  type Hex,
  type TransactionReceipt,
  decodeAbiParameters,
  getAddress,
  parseAbi,
  parseEventLogs,
  zeroAddress,
  zeroHash,
} from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

import { DAY, ONE, createConnection, deployCubra, type CubraFixture } from './helpers/cubra.js';

const HOUR = 3600n;
const ACL_EVENTS = parseAbi([
  'event Allowed(address indexed caller, address indexed account, bytes32 handle)',
  'event AllowedForDecryption(address indexed caller, bytes32[] handlesList)',
]);
const WRAPPER_EVENTS = parseAbi([
  'event UnwrapRequested(address indexed receiver, bytes32 indexed unwrapRequestId, bytes32 amount)',
]);

const fresh = () => privateKeyToAccount(generatePrivateKey()).address;

/** Every account the tests know about, to check that none of them (but the vault) holds a slot handle. */
function everyone(c: CubraFixture): Address[] {
  return [...c.wallets.map((w) => c.addr(w)), c.cusdc.address, c.usdc.address, c.markets.address].map((a) =>
    getAddress(a),
  );
}

async function assertVaultOnly(c: CubraFixture, handle: Hex, extra: Address[] = []) {
  assert.ok(await c.isAllowed(handle, c.vault.address), 'the vault holds its slot handle');
  for (const a of [...everyone(c), ...extra])
    assert.ok(!(await c.isAllowed(handle, a)), `${a} must not hold ${handle}`);
  assert.ok(!(await c.isPublic(handle)), 'a slot handle is never publicly decryptable');
}

/** Waits out the window and closes the open deposit round. */
async function closeDeposits(c: CubraFixture) {
  await c.networkHelpers.time.increase(Number(await c.vault.read.roundWindow()));
  const [open, id] = await c.vault.read.currentDepositRound();
  assert.ok(open);
  await c.wait(c.vault.write.closeDepositRound({ account: c.keeper.account }));
  return id;
}

async function closeWithdrawals(c: CubraFixture, toUSDC: boolean) {
  await c.networkHelpers.time.increase(Number(await c.vault.read.roundWindow()));
  const [open, id] = await c.vault.read.currentWithdrawalRound([toUSDC]);
  assert.ok(open);
  await c.wait(c.vault.write.closeWithdrawalRound([toUSDC], { account: c.keeper.account }));
  return id;
}

/** The relayer's USDC finalization: public-decrypt the burnt amount and finalize the wrapper's unwrap request. */
async function finalizeUnwrap(c: CubraFixture, payout: TransactionReceipt) {
  const reqs = parseEventLogs({
    abi: WRAPPER_EVENTS,
    logs: payout.logs.filter((l) => getAddress(l.address) === getAddress(c.cusdc.address)),
  });
  assert.equal(reqs.length, 1, 'the wrapper emits UnwrapRequested');
  const req = reqs[0];
  const dec = await c.fhevm.helpers.decryptPublicUint64WithSignatures({ euint64: req.args.amount });
  await c.wait(
    c.cusdc.write.finalizeUnwrap([req.args.unwrapRequestId, dec.clearValue, dec.checkSignaturesArgs.decryptionProof], {
      account: c.keeper.account,
    }),
  );
  return { receiver: req.args.receiver, amount: dec.clearValue };
}

void describe('Phase 2 rounds (CubraVault v2)', async function () {
  const connection = await createConnection();

  void describe('deposit rounds', function () {
    void it('5 wallets fund 5 profiles (one wallet funds 2 profiles, one profile is funded by 2 wallets): each profile gets exactly its total; slot handles are the vault’s only', async function () {
      const c = await deployCubra(connection);
      const wallets = c.bettors.slice(0, 5);
      const profiles = c.bettors.slice(5, 10);
      // Rounds of [wallet index, profile index, amount]. One slot per wallet per round, so wallet 0 funds its two
      // profiles in two rounds; profile 2 is funded by wallets 1 and 2 in the same round.
      const rounds: [number, number, bigint][][] = [
        [
          [0, 0, 2n * ONE],
          [1, 2, 4n * ONE],
          [2, 2, 5n * ONE],
          [3, 3, 6n * ONE],
        ],
        [
          [0, 1, 3n * ONE],
          [4, 4, 7n * ONE],
          [1, 1, 1n * ONE],
        ],
      ];
      const receipts: TransactionReceipt[] = [];
      const ids: bigint[] = [];
      for (const plan of rounds) {
        for (const [wi, pi, amount] of plan)
          receipts.push(await c.depositToRound(wallets[wi], c.addr(profiles[pi]), amount));
        const round = await closeDeposits(c);
        ids.push(round);
        const info = await c.vault.read.depositRound([round]);
        assert.equal(info.slots, plan.length);
        assert.ok(info.closed);
        // The slots hold what was deposited, for whom (test-only cleartext read), and only the vault holds them.
        const before = await c.slotsClear('deposit', round);
        assert.deepEqual(
          before.map((x) => [x.who, x.amount]),
          plan.map(([, pi, amount]) => [getAddress(c.addr(profiles[pi])), amount]),
        );
        for (const x of before) {
          await assertVaultOnly(c, x.whoHandle);
          await assertVaultOnly(c, x.amountHandle);
        }
      }
      assert.deepEqual(ids, [0n, 1n]);

      // Wallets never got a Phase 1 credit.
      for (const w of wallets) assert.equal(await c.vaultBalance(w), 0n);

      // Every profile claims every closed round (as the app should: P2-H-01).
      for (const round of ids)
        for (const p of profiles)
          receipts.push(await c.wait(c.vault.write.claimDepositRound([round], { account: p.account })));
      const expected = [2n, 4n, 9n, 6n, 7n].map((x) => x * ONE);
      for (const [i, p] of profiles.entries())
        assert.equal(await c.vaultBalance(p), expected[i], `profile ${String(i)}`);

      for (const round of ids) {
        for (const x of await c.slotsClear('deposit', round)) {
          assert.equal(x.amount, 0n, 'every slot is claimed');
          await assertVaultOnly(c, x.whoHandle);
          await assertVaultOnly(c, x.amountHandle);
        }
      }

      // Events name the wallet or the profile, never both and never an amount.
      for (const r of receipts) {
        for (const e of c.events(r)) {
          if (e.eventName === 'DepositedToRound') assert.deepEqual(Object.keys(e.args).sort(), ['round', 'wallet']);
          if (e.eventName === 'DepositRoundClaimed') assert.deepEqual(Object.keys(e.args).sort(), ['profile', 'round']);
        }
      }
    });

    void it('claims run the same operations and events whether or not anything matched; a second claim credits 0', async function () {
      const c = await deployCubra(connection);
      const [w1, w2, w3, p, q, stranger] = c.bettors;
      await c.depositToRound(w1, c.addr(p), 2n * ONE);
      await c.depositToRound(w2, c.addr(q), 3n * ONE);
      await c.depositToRound(w3, c.addr(q), 4n * ONE);
      const round = await closeDeposits(c);

      const shape = (r: TransactionReceipt) =>
        r.logs.map(
          (l) => `${getAddress(l.address)}:${l.topics[0] ?? ''}:${String(l.topics.length)}:${String(l.data.length)}`,
        );
      // Compare claims by accounts in the same public state: a never-set balance is substituted with a trivial 0
      // (one more operation), whether or not the round matches; that state is public anyway (no balance yet).
      const matched = await c.wait(c.vault.write.claimDepositRound([round], { account: p.account }));
      const none = await c.wait(c.vault.write.claimDepositRound([round], { account: stranger.account }));
      const again = await c.wait(c.vault.write.claimDepositRound([round], { account: p.account }));
      const noneAgain = await c.wait(c.vault.write.claimDepositRound([round], { account: stranger.account }));
      assert.deepEqual(shape(none), shape(matched));
      assert.deepEqual(shape(noneAgain), shape(again));
      const ops = async (r: TransactionReceipt) => (await c.fhevm.computeTransactionHCU(r.transactionHash)).globalHCU;
      assert.equal(await ops(none), await ops(matched));
      assert.equal(await ops(noneAgain), await ops(again));

      assert.equal(await c.vaultBalance(p), 2n * ONE, 'the second claim credited 0');
      assert.equal(await c.vaultBalance(stranger), 0n);
      assert.ok(await c.vault.read.hasClaimedDepositRound([round, c.addr(stranger)]));
      await c.wait(c.vault.write.claimDepositRound([round], { account: q.account }));
      assert.equal(await c.vaultBalance(q), 7n * ONE);
    });

    void it('close rules: minimum slots and window, anyone closes, a full round closes by itself, the next deposit opens a new round', async function () {
      const c = await deployCubra(connection, { vaultHarness: true });
      const harness = await c.viem.getContractAt('CubraVaultHarness', c.vault.address);
      const ws = c.bettors.slice(0, 4);
      const p = c.bettors[9];
      assert.equal(await c.vault.read.minRoundSize(), 3n);
      assert.equal(await c.vault.read.roundWindow(), HOUR);
      assert.equal(await c.vault.read.stuckTimeout(), DAY);
      assert.deepEqual(await c.vault.read.currentDepositRound(), [false, 0n]);

      // No open round.
      await assert.rejects(c.vault.write.closeDepositRound(), /CubraVaultRoundNotClosable/);
      await c.depositToRound(ws[0], c.addr(p), ONE);
      const opened = (await c.vault.read.depositRound([0n])).openedAt;
      assert.equal(opened, await c.now());
      await c.depositToRound(ws[1], c.addr(p), ONE);
      // Two slots, window passed: still too few.
      await c.networkHelpers.time.increase(Number(HOUR));
      assert.equal((await c.vault.read.depositRound([0n])).closable, false);
      await assert.rejects(c.vault.write.closeDepositRound(), /CubraVaultRoundNotClosable/);
      // Claims wait for the close.
      await assert.rejects(c.vault.write.claimDepositRound([0n], { account: p.account }), /CubraVaultRoundNotClosed/);
      await assert.rejects(c.vault.write.claimDepositRound([7n], { account: p.account }), /CubraVaultRoundNotClosed/);
      await c.depositToRound(ws[2], c.addr(p), ONE);
      assert.equal((await c.vault.read.depositRound([0n])).closable, true);
      const r = await c.wait(c.vault.write.closeDepositRound({ account: c.bettors[9].account }));
      const [closed] = parseEventLogs({ abi: c.vault.abi, logs: r.logs, eventName: 'DepositRoundClosed' });
      assert.equal(closed.args.round, 0n);
      assert.equal(closed.args.slots, 3n);
      await assert.rejects(c.vault.write.closeDepositRound(), /CubraVaultRoundNotClosable/);
      assert.deepEqual(await c.vault.read.currentDepositRound(), [false, 0n]);

      // Three slots but the window has not passed: not closable. The same wallets may deposit again in a new round.
      await c.depositToRound(ws[0], c.addr(p), ONE);
      assert.deepEqual(await c.vault.read.currentDepositRound(), [true, 1n]);
      await c.depositToRound(ws[1], c.addr(p), ONE);
      await c.depositToRound(ws[2], c.addr(p), ONE);
      await c.networkHelpers.time.increase(Number(HOUR) - 10);
      await assert.rejects(c.vault.write.closeDepositRound(), /CubraVaultRoundNotClosable/);

      // A full round closes by itself in the deposit that fills it (cap lowered to 4 on the harness).
      await c.wait(harness.write.setMaxRoundSize([4n]));
      const fill = await c.depositToRound(ws[3], c.addr(p), ONE);
      const names = c.events(fill).map((e) => e.eventName);
      assert.deepEqual(names, ['DepositedToRound', 'DepositRoundClosed']);
      assert.ok((await c.vault.read.depositRound([1n])).closed);
      assert.deepEqual(await c.vault.read.currentDepositRound(), [false, 0n]);
      await c.depositToRound(ws[0], c.addr(p), ONE);
      assert.deepEqual(await c.vault.read.currentDepositRound(), [true, 2n]);
      assert.equal(await c.vault.read.depositRoundCount(), 3n);
      // A round that does not exist reads as zero.
      assert.deepEqual(await c.vault.read.depositRound([9n]), {
        slots: 0,
        openedAt: 0n,
        closed: false,
        closable: false,
        refundable: false,
        liveSlots: 0,
      });
    });

    void it('the real vault caps rounds at maxRoundSize() = 40, and rejects bad round parameters', async function () {
      const c = await deployCubra(connection);
      assert.equal(await c.vault.read.maxRoundSize(), 40n);
      const deploy = (min: bigint, window: bigint, stuck = DAY) =>
        c.viem.deployContract('CubraVault', [c.cusdc.address, c.addr(c.admin), min, window, stuck]);
      await assert.rejects(deploy(1n, HOUR), /CubraVaultBadRoundParams/);
      await assert.rejects(deploy(41n, HOUR), /CubraVaultBadRoundParams/);
      await assert.rejects(deploy(3n, 30n * DAY + 1n), /CubraVaultBadRoundParams/);
      await assert.rejects(deploy(3n, HOUR, HOUR), /CubraVaultBadRoundParams/, 'stuckTimeout must exceed the window');
      await assert.rejects(deploy(3n, HOUR, 30n * DAY + 1n), /CubraVaultBadRoundParams/);
      await deploy(2n, 0n, 1n);
      await deploy(40n, 30n * DAY - 1n, 30n * DAY);
    });

    void it('an empty hook data is still a Phase 1 deposit (the wallet is credited, no round)', async function () {
      const c = await deployCubra(connection);
      const [w] = c.bettors;
      await c.fund(w, 5n * ONE);
      assert.equal(await c.vaultBalance(w), 5n * ONE);
      assert.equal(await c.vault.read.depositRoundCount(), 0n);
    });

    void it('copying another deposit’s data only credits that profile with the copier’s own money', async function () {
      const c = await deployCubra(connection);
      const [victimWallet, attacker, w3, victimProfile, attackerProfile] = c.bettors;
      const victimTx = await c.depositToRound(victimWallet, c.addr(victimProfile), 4n * ONE);
      // The attacker reads the victim's calldata and reuses its round data in a deposit of their own.
      const tx = await c.publicClient.getTransaction({ hash: victimTx.transactionHash });
      const [, , , copied] = decodeAbiParameters(
        [{ type: 'address' }, { type: 'bytes32' }, { type: 'bytes' }, { type: 'bytes' }],
        `0x${tx.input.slice(10)}`,
      );
      await c.depositToRound(attacker, c.addr(attackerProfile), 1n * ONE, copied);
      await c.depositToRound(w3, c.addr(attackerProfile), 1n * ONE);
      const round = await closeDeposits(c);
      await c.wait(c.vault.write.claimDepositRound([round], { account: victimProfile.account }));
      await c.wait(c.vault.write.claimDepositRound([round], { account: attackerProfile.account }));
      assert.equal(await c.vaultBalance(victimProfile), 5n * ONE, 'the victim profile got the copier’s deposit too');
      assert.equal(await c.vaultBalance(attackerProfile), 1n * ONE);
    });

    void it('a wallet without enough cUSDC deposits an encrypted 0 into the round', async function () {
      const c = await deployCubra(connection);
      const [w, w2, w3, p] = c.bettors;
      const enc = await c.fhevm.helpers.encryptUint64({
        value: 9n * ONE,
        contractAddress: c.cusdc.address,
        userAddress: c.addr(w),
      });
      await c.shield(w, ONE);
      await c.wait(
        c.cusdc.write.confidentialTransferAndCall(
          [c.vault.address, enc.externalEuint64, enc.inputProof, await c.roundData(c.addr(p))],
          { account: w.account },
        ),
      );
      await c.depositToRound(w2, c.addr(c.bettors[8]), ONE);
      await c.depositToRound(w3, c.addr(c.bettors[8]), ONE);
      const round = await closeDeposits(c);
      await c.wait(c.vault.write.claimDepositRound([round], { account: p.account }));
      assert.equal(await c.vaultBalance(p), 0n);
      assert.equal(await c.cusdcBalance(w), ONE, 'the wallet kept its cUSDC');
    });
  });

  void describe('inputs are bound to their sender', function () {
    void it('another profile cannot reuse a withdrawal request’s inputs, and round data cannot be used outside a deposit', async function () {
      const c = await deployCubra(connection);
      const [p, q] = c.bettors;
      await c.fund(p, 5n * ONE);
      await c.fund(q, 5n * ONE);
      const i = await c.withdrawalInputs(p, ONE, c.addr(p));
      await assert.rejects(
        c.vault.write.requestWithdrawal([i.amountHandle, i.destinationHandle, false, i.inputProof], {
          account: q.account,
        }),
      );
      // A round deposit's profile ciphertext is bound to (vault, cUSDC): no profile can send it.
      const enc = await c.fhevm.helpers.encryptAddress({
        value: c.addr(q),
        contractAddress: c.vault.address,
        userAddress: c.cusdc.address,
      });
      const own = await c.withdrawalInputs(q, ONE, c.addr(q));
      await assert.rejects(
        c.vault.write.requestWithdrawal([own.amountHandle, enc.externalEaddress, false, enc.inputProof], {
          account: q.account,
        }),
      );
      // The owner's own inputs work.
      await c.wait(
        c.vault.write.requestWithdrawal([i.amountHandle, i.destinationHandle, false, i.inputProof], {
          account: p.account,
        }),
      );
    });

    void it('a bettor cannot reuse another profile’s bet inputs (Phase 1 binding, unchanged)', async function () {
      const c = await deployCubra(connection);
      const [p, q] = c.bettors;
      await c.fund(p, 5n * ONE);
      await c.fund(q, 5n * ONE);
      const { id } = await c.createImported();
      await c.networkHelpers.mine();
      const enc = await c.fhevm.client.encryptValues({
        values: [
          { type: 'ebool', value: true },
          { type: 'euint64', value: ONE },
        ],
        contractAddress: c.markets.address,
        userAddress: c.addr(p),
      });
      const [side, amount] = enc.encryptedValues as readonly Hex[];
      await assert.rejects(
        c.markets.write.betHidden([id, side, amount, enc.inputProof as Hex], { account: q.account }),
      );
    });
  });

  void describe('withdrawal rounds', function () {
    async function funded() {
      const c = await deployCubra(connection);
      const profiles = c.bettors.slice(0, 4);
      for (const p of profiles) await c.fund(p, 10n * ONE);
      return { c, profiles };
    }

    void it('cUSDC mode: each destination is paid exactly its requests; a wrong address gets 0; a second payout reverts (P2-M-05)', async function () {
      const { c, profiles } = await funded();
      const [d1, d2, wrong, wrong2] = c.bettors.slice(4, 8);
      const receipts = [
        await c.requestWithdrawal(profiles[0], 2n * ONE, c.addr(d1), false),
        await c.requestWithdrawal(profiles[1], 3n * ONE, c.addr(d2), false),
        await c.requestWithdrawal(profiles[2], 4n * ONE, c.addr(d1), false), // two profiles, one destination
        await c.requestWithdrawal(profiles[3], 50n * ONE, c.addr(d2), false), // above its balance: debits 0
      ];
      for (const r of receipts) {
        const [e] = parseEventLogs({ abi: c.vault.abi, logs: r.logs, eventName: 'WithdrawalRequested' });
        assert.deepEqual(Object.keys(e.args).sort(), ['profile', 'round', 'toUSDC']);
        assert.equal(e.args.toUSDC, false);
      }
      assert.equal(await c.vaultBalance(profiles[0]), 8n * ONE);
      assert.equal(await c.vaultBalance(profiles[3]), 10n * ONE, 'a request above the balance debits 0');

      await assert.rejects(c.vault.write.payOut([0n, c.addr(d1)]), /CubraVaultRoundNotClosed/);
      const round = await closeWithdrawals(c, false);
      const info = await c.vault.read.withdrawalRound([round]);
      assert.equal(info.toUSDC, false);
      assert.equal(info.slots, 4);
      for (const s of await c.slotsClear('withdrawal', round)) {
        await assertVaultOnly(c, s.whoHandle);
        await assertVaultOnly(c, s.amountHandle);
      }

      const relayer = c.keeper;
      const p1 = await c.wait(c.vault.write.payOut([round, c.addr(d1)], { account: relayer.account }));
      const p0 = await c.wait(c.vault.write.payOut([round, c.addr(wrong)], { account: relayer.account }));
      // Each (round, destination) is paid once: a repeat reverts, so it emits nothing and costs the caller only gas.
      await assert.rejects(
        c.vault.write.payOut([round, c.addr(d1)], { account: relayer.account }),
        /CubraVaultAlreadyPaid/,
      );
      await assert.rejects(c.vault.write.payOut([round, c.addr(wrong)]), /CubraVaultAlreadyPaid/);
      // Destinations that already hold cUSDC (public): a match and a miss again cost the same.
      await c.shield(d2, ONE);
      await c.shield(wrong2, ONE);
      const p2 = await c.wait(c.vault.write.payOut([round, c.addr(d2)], { account: c.bettors[9].account }));
      const p3 = await c.wait(c.vault.write.payOut([round, c.addr(wrong2)], { account: relayer.account }));
      assert.equal(await c.cusdcBalance(d1), 6n * ONE);
      assert.equal(await c.cusdcBalance(d2), 4n * ONE, '3 paid out + 1 shielded before');
      assert.equal(await c.cusdcBalance(wrong), 0n, 'a non-destination is paid 0');
      assert.equal(await c.cusdcBalance(wrong2), ONE);
      const hcu = async (r: TransactionReceipt) => (await c.fhevm.computeTransactionHCU(r.transactionHash)).globalHCU;
      // Same destination state (no cUSDC yet / some cUSDC already, both public): same work, match or miss.
      assert.equal(await hcu(p0), await hcu(p1), 'same work for a match and a miss');
      assert.equal(await hcu(p3), await hcu(p2));
      assert.ok(await c.vault.read.hasBeenPaidOut([round, c.addr(wrong)]));
      assert.equal(await c.vault.read.unwrapRequestOf([round, c.addr(d1)]), zeroHash, 'no unwrap in a cUSDC round');
      for (const s of await c.slotsClear('withdrawal', round)) assert.equal(s.amount, 0n);
      await assert.rejects(c.vault.write.payOut([round, zeroAddress]), /CubraVaultZeroAddress/);
      await assert.rejects(c.vault.write.payOut([round, c.vault.address]), /CubraVaultZeroAddress/);
    });

    void it('USDC mode: the payout unwraps, the relayer finalizes with the public decryption, USDC reaches a one-time address', async function () {
      const { c, profiles } = await funded();
      const oneTime = fresh();
      const other = fresh();
      await c.requestWithdrawal(profiles[0], 3n * ONE, oneTime, true);
      await c.requestWithdrawal(profiles[1], 2n * ONE, other, true);
      await c.requestWithdrawal(profiles[2], 1n * ONE, oneTime, true);
      // A cUSDC request from the same profile goes to a separate round of the other mode.
      await c.requestWithdrawal(profiles[3], 1n * ONE, oneTime, false);
      const [usdcOpen, usdcRound] = await c.vault.read.currentWithdrawalRound([true]);
      const [cusdcOpen, cusdcRound] = await c.vault.read.currentWithdrawalRound([false]);
      assert.ok(usdcOpen && cusdcOpen);
      assert.notEqual(usdcRound, cusdcRound);
      assert.equal((await c.vault.read.withdrawalRound([usdcRound])).slots, 3);

      const round = await closeWithdrawals(c, true);
      assert.equal(round, usdcRound);
      const r = await c.wait(c.vault.write.payOut([round, oneTime], { account: c.keeper.account }));
      const [e] = parseEventLogs({ abi: c.vault.abi, logs: r.logs, eventName: 'PaidOut' });
      assert.equal(e.args.toUSDC, true);
      const fin = await finalizeUnwrap(c, r);
      assert.equal(getAddress(fin.receiver), getAddress(oneTime));
      assert.equal(fin.amount, 4n * ONE);
      assert.equal(await c.usdc.read.balanceOf([oneTime]), 4n * ONE);

      // A non-destination: a public 0 (the amount of any unwrap is public), nothing moves.
      const stranger = fresh();
      const z = await c.wait(c.vault.write.payOut([round, stranger], { account: c.keeper.account }));
      assert.equal((await finalizeUnwrap(c, z)).amount, 0n);
      assert.equal(await c.usdc.read.balanceOf([stranger]), 0n);
      // A second payout to the same address reverts; the unwrap id is on-chain.
      await assert.rejects(
        c.vault.write.payOut([round, oneTime], { account: c.keeper.account }),
        /CubraVaultAlreadyPaid/,
      );
      const [req] = parseEventLogs({ abi: WRAPPER_EVENTS, logs: r.logs });
      assert.equal(await c.vault.read.unwrapRequestOf([round, oneTime]), req.args.unwrapRequestId);
      const o = await c.wait(c.vault.write.payOut([round, other], { account: c.keeper.account }));
      assert.equal((await finalizeUnwrap(c, o)).amount, 2n * ONE);
    });

    void it('only the profile chooses the mode: payOut has no mode, and the round’s mode is fixed when it opens', async function () {
      const { c, profiles } = await funded();
      const payOut = c.vault.abi.find((x) => x.type === 'function' && x.name === 'payOut');
      assert.ok(payOut !== undefined);
      assert.deepEqual(
        payOut.inputs.map((i) => i.type),
        ['uint256', 'address'],
      );
      const setters = c.vault.abi.filter(
        (x) => x.type === 'function' && x.stateMutability !== 'view' && x.inputs.some((i) => i.type === 'bool'),
      );
      assert.deepEqual(setters.map((x) => (x.type === 'function' ? x.name : '')).sort(), [
        'closeWithdrawalRound',
        'requestWithdrawal',
      ]);
      for (const p of profiles.slice(0, 3)) await c.requestWithdrawal(p, ONE, c.addr(c.bettors[6]), false);
      const round = await closeWithdrawals(c, false);
      // Whoever triggers the payout, a cUSDC round pays cUSDC: no unwrap request.
      const r = await c.wait(c.vault.write.payOut([round, c.addr(c.bettors[6])], { account: c.bettors[7].account }));
      assert.equal(parseEventLogs({ abi: WRAPPER_EVENTS, logs: r.logs }).length, 0, 'a cUSDC round never unwraps');
      assert.equal(await c.cusdcBalance(c.bettors[6]), 3n * ONE);
    });
  });

  void describe('full Phase 2 flow and ACL audit', function () {
    void it('wallets → deposit round → profiles bet → batch priced → keeper claims → withdrawal round → payout to one-time addresses; every grant audited', async function () {
      const c = await deployCubra(connection);
      const startBlock = await c.publicClient.getBlockNumber();
      const wallets = c.bettors.slice(0, 6);
      const profiles = c.bettors.slice(6, 12);
      const oneTime = c.bettors.slice(12, 15); // one-time addresses that can sign (to decrypt what they receive)
      const usdcOneTime = [fresh(), fresh(), fresh()];
      const amounts = [5n, 7n, 2n, 4n, 3n, 6n].map((x) => x * ONE);
      const sides = [true, true, true, false, false, false];

      // In: every wallet deposits for one profile; the round closes after the window.
      for (const [i, w] of wallets.entries()) await c.depositToRound(w, c.addr(profiles[i]), amounts[i]);
      const dRound = await closeDeposits(c);
      for (const p of profiles) await c.wait(c.vault.write.claimDepositRound([dRound], { account: p.account }));
      for (const [i, p] of profiles.entries()) assert.equal(await c.vaultBalance(p), amounts[i]);

      // Profiles order, the batch is priced, the keeper claims for every bettor from bettorsOf.
      const { id } = await c.createImported();
      await c.networkHelpers.mine();
      for (const [i, p] of profiles.entries()) await c.betHidden(p, id, sides[i], amounts[i]);
      const { batch } = await c.fillBatch(id);
      await c.close(id);
      await c.resolveFinal(id, true);
      const listed = await c.markets.read.bettorsOf([id, 0n, 50n]);
      assert.deepEqual(
        listed.map((a) => getAddress(a)),
        profiles.map((p) => getAddress(c.addr(p))),
      );
      for (const a of listed) await c.wait(c.markets.write.claimFor([id, a], { account: c.keeper.account }));
      const balances = await Promise.all(profiles.map((p) => c.vaultBalance(p)));
      // Winners get a share per cUSDC / price; losers have 0.
      assert.equal(
        balances.slice(3).reduce((a, b) => a + b, 0n),
        0n,
      );
      const won = balances.slice(0, 3);
      assert.deepEqual(
        won,
        amounts.slice(0, 3).map((a) => (a * 10_000n) / BigInt(batch.fillPrice)),
      );

      // Out: the three winners withdraw everything, two to one-time cUSDC addresses, one in USDC.
      await c.requestWithdrawal(profiles[0], won[0], c.addr(oneTime[0]), false);
      await c.requestWithdrawal(profiles[1], won[1], c.addr(oneTime[1]), false);
      await c.requestWithdrawal(profiles[3], ONE, c.addr(oneTime[2]), false); // a loser asks for 1: debits 0
      await c.requestWithdrawal(profiles[2], won[2], usdcOneTime[0], true);
      await c.requestWithdrawal(profiles[4], ONE, usdcOneTime[1], true); // 0 again
      await c.requestWithdrawal(profiles[5], ONE, usdcOneTime[2], true);
      const cRound = await closeWithdrawals(c, false);
      const uRound = await closeWithdrawals(c, true);
      for (const d of oneTime) await c.wait(c.vault.write.payOut([cRound, c.addr(d)], { account: c.keeper.account }));
      const unwrapped: bigint[] = [];
      for (const d of usdcOneTime) {
        const r = await c.wait(c.vault.write.payOut([uRound, d], { account: c.keeper.account }));
        unwrapped.push((await finalizeUnwrap(c, r)).amount);
      }
      assert.equal(await c.cusdcBalance(oneTime[0]), won[0]);
      assert.equal(await c.cusdcBalance(oneTime[1]), won[1]);
      assert.equal(await c.cusdcBalance(oneTime[2]), 0n);
      assert.deepEqual(unwrapped, [won[2], 0n, 0n]);
      assert.equal(await c.usdc.read.balanceOf([usdcOneTime[0]]), won[2]);
      for (const p of profiles.slice(0, 3)) assert.equal(await c.vaultBalance(p), 0n);

      // ---- ACL audit over every log since the fixture: who was granted what.
      const logs = await c.publicClient.getLogs({ address: c.acl, fromBlock: startBlock });
      const acl = parseEventLogs({ abi: ACL_EVENTS, logs });
      // The slots' current handles: granted to the vault, and to nobody else.
      const slotHandles = new Set<Hex>();
      for (const [kind, round] of [
        ['deposit', dRound],
        ['withdrawal', cRound],
        ['withdrawal', uRound],
      ] as const) {
        for (const s of await c.slotsClear(kind, round)) {
          slotHandles.add(s.whoHandle);
          slotHandles.add(s.amountHandle);
        }
      }
      const grants = new Map<Hex, Set<Address>>();
      for (const e of acl) {
        if (e.eventName !== 'Allowed') continue;
        const set = grants.get(e.args.handle) ?? new Set<Address>();
        set.add(getAddress(e.args.account));
        grants.set(e.args.handle, set);
      }
      for (const h of slotHandles) {
        assert.deepEqual([...(grants.get(h) ?? [])], [getAddress(c.vault.address)], `slot handle ${h}`);
        await assertVaultOnly(c, h);
      }
      // Every grant the vault ever made (every slot version, every balance) went to the vault itself or to a
      // profile (its own balance). Never to a depositing wallet, a destination, the relayer or the admin.
      for (const e of acl) {
        if (e.eventName !== 'Allowed' || getAddress(e.args.caller) !== getAddress(c.vault.address)) continue;
        const who = getAddress(e.args.account);
        const ok = who === getAddress(c.vault.address) || profiles.some((p) => getAddress(c.addr(p)) === who);
        assert.ok(ok, `the vault granted ${e.args.handle} to ${who}`);
      }
      // Public decryption: only the wrapper's unwrap amounts, one per USDC payout.
      const publicHandles = acl.flatMap((e) => (e.eventName === 'AllowedForDecryption' ? [...e.args.handlesList] : []));
      const unwrapLogs = parseEventLogs({
        abi: WRAPPER_EVENTS,
        logs: await c.publicClient.getLogs({ address: c.cusdc.address, fromBlock: startBlock }),
      });
      // ... and the priced batch's two noisy totals, by the markets contract.
      const marketTotals = [batch.totalYes, batch.totalNo];
      assert.equal(publicHandles.length, usdcOneTime.length + marketTotals.length);
      assert.deepEqual(new Set(publicHandles), new Set([...marketTotals, ...unwrapLogs.map((u) => u.args.amount)]));
      const publicCallers = acl
        .filter((e) => e.eventName === 'AllowedForDecryption')
        .map((e) => getAddress(e.args.caller));
      assert.ok(
        publicCallers.every((a) => a === getAddress(c.cusdc.address) || a === getAddress(c.markets.address)),
        'only the wrapper and the markets contract make anything public',
      );

      // No transaction or event names both a wallet and its profile.
      const vaultEvents = parseEventLogs({
        abi: c.vault.abi,
        logs: await c.publicClient.getLogs({ address: c.vault.address, fromBlock: startBlock }),
      });
      for (const e of vaultEvents) {
        const named = Object.values(e.args).filter((v): v is Address => typeof v === 'string' && v.startsWith('0x'));
        const ws = named.filter((a) => wallets.some((w) => getAddress(c.addr(w)) === getAddress(a)));
        const ps = named.filter((a) => profiles.some((w) => getAddress(c.addr(w)) === getAddress(a)));
        assert.ok(ws.length === 0 || ps.length === 0, `${e.eventName} names a wallet and a profile`);
      }
    });
  });

  void describe('the vault events never carry an amount', function () {
    void it('Phase 2 events hold round ids, slot counts, addresses and the mode only', async function () {
      const c = await deployCubra(connection);
      const want: Record<string, string[]> = {
        DepositedToRound: ['uint256', 'address'],
        DepositRoundClosed: ['uint256', 'uint256'],
        DepositRoundClaimed: ['uint256', 'address'],
        WithdrawalRequested: ['uint256', 'address', 'bool'],
        WithdrawalRoundClosed: ['uint256', 'uint256'],
        PaidOut: ['uint256', 'address', 'bool'],
      };
      for (const [name, types] of Object.entries(want)) {
        const e = c.vault.abi.find((x) => x.type === 'event' && x.name === name);
        assert.ok(e !== undefined, name);
        assert.deepEqual(
          e.inputs.map((i) => i.type),
          types,
          name,
        );
      }
    });
  });
});
