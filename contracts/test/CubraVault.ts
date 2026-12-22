// CubraVault unit tests: deposit hook (one transaction), withdraw, market-only debit/credit, admin, and no
// reverts on encrypted conditions.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { getAddress, parseEventLogs, zeroAddress } from 'viem';

import { ONE, createConnection, deployCubra, logShape } from './helpers/cubra.js';

void describe('CubraVault', async function () {
  const connection = await createConnection();
  const { networkHelpers } = connection;
  const fixture = () => deployCubra(connection);

  void describe('deployment', function () {
    void it('stores the token and the admin, authorizes the markets contract', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      assert.equal(getAddress(await c.vault.read.token()), getAddress(c.cusdc.address));
      assert.equal(getAddress(await c.vault.read.owner()), getAddress(c.addr(c.admin)));
      assert.equal(await c.vault.read.isMarket([c.markets.address]), true);
      assert.equal(await c.vault.read.isMarket([c.addr(c.keeper)]), false);
    });

    void it('rejects a zero token', async function () {
      const [admin] = await connection.viem.getWalletClients();
      await assert.rejects(
        connection.viem.deployContract('CubraVault', [zeroAddress, admin.account.address]),
        /CubraVaultZeroAddress/,
      );
    });
  });

  void describe('deposit (cUSDC.confidentialTransferAndCall)', function () {
    void it('credits exactly the amount that moved, in one wallet transaction', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [alice] = c.bettors;
      await c.shield(alice, 100n * ONE);
      const receipt = await c.deposit(alice, 40n * ONE);
      assert.equal(await c.vaultBalance(alice), 40n * ONE);
      assert.equal(await c.cusdcBalance(alice), 60n * ONE);
      // The vault really holds the tokens (test-only cleartext read: nobody may decrypt the vault's cUSDC).
      const held = await c.fhevm.cleartextDb.readUint64({
        euint64: await c.cusdc.read.confidentialBalanceOf([c.vault.address]),
      });
      assert.equal(held, 40n * ONE);
      // Deposited(account) and nothing else from the vault: no amount.
      const ev = c.events(receipt);
      assert.deepEqual(
        ev.map((e) => e.eventName),
        ['Deposited'],
      );
      assert.deepEqual(ev[0].args, { account: getAddress(c.addr(alice)) });
    });

    void it('accumulates several deposits', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [alice] = c.bettors;
      await c.shield(alice, 10n * ONE);
      await c.deposit(alice, 3n * ONE);
      await c.deposit(alice, 4n * ONE);
      assert.equal(await c.vaultBalance(alice), 7n * ONE);
    });

    void it('a deposit above the cUSDC balance moves and credits 0, without reverting', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [alice] = c.bettors;
      await c.shield(alice, 5n * ONE);
      const receipt = await c.deposit(alice, 6n * ONE);
      assert.equal(receipt.status, 'success');
      assert.equal(await c.vaultBalance(alice), 0n);
      assert.equal(await c.cusdcBalance(alice), 5n * ONE);
    });

    void it('credits `from` when an operator deposits on its behalf', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [alice, operator] = c.bettors;
      await c.shield(alice, 10n * ONE);
      const until = Number(await c.now()) + 3600;
      await c.wait(c.cusdc.write.setOperator([c.addr(operator), until], { account: alice.account }));
      const enc = await c.fhevm.helpers.encryptUint64({
        value: 2n * ONE,
        contractAddress: c.cusdc.address,
        userAddress: c.addr(operator),
      });
      await c.wait(
        c.cusdc.write.confidentialTransferFromAndCall(
          [c.addr(alice), c.vault.address, enc.externalEuint64, enc.inputProof, '0x'],
          {
            account: operator.account,
          },
        ),
      );
      assert.equal(await c.vaultBalance(alice), 2n * ONE);
      assert.equal(
        await c.vault.read.balanceOf([c.addr(operator)]),
        '0x0000000000000000000000000000000000000000000000000000000000000000',
      );
    });

    void it('the hook rejects any caller but the token', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [alice] = c.bettors;
      await c.viem.assertions.revertWithCustomErrorWithArgs(
        c.vault.write.onConfidentialTransferReceived([c.addr(alice), c.addr(alice), `0x${'11'.repeat(32)}`, '0x'], {
          account: alice.account,
        }),
        c.vault,
        'CubraVaultOnlyToken',
        [getAddress(c.addr(alice))],
      );
    });

    void it('a transfer-and-call from another confidential token reverts (no credit, no stuck tokens)', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [alice] = c.bettors;
      const other = await c.viem.deployContract('CUSDCMock', [c.usdc.address]);
      await c.wait(c.usdc.write.mint([c.addr(alice), ONE]));
      await c.wait(c.usdc.write.approve([other.address, ONE], { account: alice.account }));
      await c.wait(other.write.wrap([c.addr(alice), ONE], { account: alice.account }));
      const enc = await c.fhevm.helpers.encryptUint64({
        value: ONE,
        contractAddress: other.address,
        userAddress: c.addr(alice),
      });
      await c.viem.assertions.revertWithCustomError(
        other.write.confidentialTransferAndCall([c.vault.address, enc.externalEuint64, enc.inputProof, '0x'], {
          account: alice.account,
        }),
        c.vault,
        'CubraVaultOnlyToken',
      );
    });
  });

  void describe('withdraw', function () {
    void it('sends cUSDC back and debits the balance', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [alice] = c.bettors;
      await c.fund(alice, 10n * ONE);
      const receipt = await c.withdraw(alice, 4n * ONE);
      assert.equal(await c.vaultBalance(alice), 6n * ONE);
      assert.equal(await c.cusdcBalance(alice), 4n * ONE);
      const ev = c.events(receipt);
      assert.deepEqual(
        ev.map((e) => e.eventName),
        ['Withdrew'],
      );
      assert.deepEqual(ev[0].args, { account: getAddress(c.addr(alice)) });
    });

    void it('withdrawing more than the balance sends 0, does not revert, and looks the same', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [alice, bob] = c.bettors;
      await c.fund(alice, 10n * ONE);
      await c.fund(bob, 10n * ONE);
      const ok = await c.withdraw(alice, 3n * ONE);
      const tooMuch = await c.withdraw(bob, 11n * ONE);
      assert.equal(tooMuch.status, 'success');
      assert.equal(await c.vaultBalance(bob), 10n * ONE);
      assert.equal(await c.cusdcBalance(bob), 0n);
      // Same events and the same sequence of FHE operations (executor events) as a covered withdrawal: nothing
      // in the transaction tells them apart. (Gas is not compared: the cleartext mock stores each result's
      // cleartext on-chain, so its gas depends on values; the real executor never sees values.)
      assert.deepEqual(logShape(tooMuch), logShape(ok));
      assert.deepEqual(
        c.events(tooMuch).map((e) => e.eventName),
        c.events(ok).map((e) => e.eventName),
      );
    });

    void it('an input encrypted for another user is rejected', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [alice, bob] = c.bettors;
      await c.fund(alice, 10n * ONE);
      const enc = await c.fhevm.helpers.encryptUint64({
        value: ONE,
        contractAddress: c.vault.address,
        userAddress: c.addr(alice),
      });
      await assert.rejects(
        c.vault.write.withdraw([enc.externalEuint64, enc.inputProof], { account: bob.account }),
        /InvalidSigner/,
      );
    });

    void it('an account with no balance withdraws 0', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [alice] = c.bettors;
      const receipt = await c.withdraw(alice, ONE);
      assert.equal(receipt.status, 'success');
      assert.equal(await c.vaultBalance(alice), 0n);
    });
  });

  void describe('market-only debit and credit', function () {
    void it('debit and credit revert for anyone but an authorized market', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [alice] = c.bettors;
      const h = `0x${'22'.repeat(32)}` as const;
      for (const w of [alice, c.admin, c.oracle, c.keeper]) {
        await c.viem.assertions.revertWithCustomError(
          c.vault.write.debit([c.addr(alice), h], { account: w.account }),
          c.vault,
          'CubraVaultOnlyMarket',
        );
        await c.viem.assertions.revertWithCustomError(
          c.vault.write.credit([c.addr(alice), h], { account: w.account }),
          c.vault,
          'CubraVaultOnlyMarket',
        );
      }
    });

    void it('an authorized market must hold ACL access to the handle it passes', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [alice, mallory] = c.bettors;
      await c.fund(alice, 10n * ONE);
      // The admin authorizes a rogue address; it still can't move Alice's balance with her handle.
      await c.wait(c.vault.write.setMarket([c.addr(mallory), true]));
      const aliceBalance = await c.vault.read.balanceOf([c.addr(alice)]);
      await c.viem.assertions.revertWithCustomError(
        c.vault.write.debit([c.addr(alice), aliceBalance], { account: mallory.account }),
        c.vault,
        'CubraVaultHandleNotAllowed',
      );
      await c.viem.assertions.revertWithCustomError(
        c.vault.write.credit([c.addr(mallory), aliceBalance], { account: mallory.account }),
        c.vault,
        'CubraVaultHandleNotAllowed',
      );
    });
  });

  void describe('admin', function () {
    void it('setMarket: owner only, emits MarketAuthorized, rejects zero, can revoke', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [alice] = c.bettors;
      await c.viem.assertions.revertWithCustomError(
        c.vault.write.setMarket([c.addr(alice), true], { account: alice.account }),
        c.vault,
        'OwnableUnauthorizedAccount',
      );
      await c.viem.assertions.revertWithCustomError(
        c.vault.write.setMarket([zeroAddress, true]),
        c.vault,
        'CubraVaultZeroAddress',
      );
      const receipt = await c.wait(c.vault.write.setMarket([c.markets.address, false]));
      const ev = parseEventLogs({ abi: c.vault.abi, logs: receipt.logs, eventName: 'MarketAuthorized' });
      assert.deepEqual(ev[0].args, { market: getAddress(c.markets.address), allowed: false });
      assert.equal(await c.vault.read.isMarket([c.markets.address]), false);
    });

    void it('a revoked market can no longer take bets', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [alice] = c.bettors;
      await c.fund(alice, 10n * ONE);
      const { id } = await c.createImported();
      await c.wait(c.vault.write.setMarket([c.markets.address, false]));
      await assert.rejects(c.betHidden(alice, id, true, ONE));
    });
  });
});
