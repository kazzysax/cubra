// CubraVault unit tests: deposit hook (one transaction), withdraw (debits what the token really sent), the
// one-time binding to the markets contract (after which nobody controls the vault), markets-only debit/credit,
// and no reverts on encrypted conditions.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { getAddress, parseEventLogs, zeroAddress } from 'viem';

import { ONE, createConnection, deployCubra, logShape } from './helpers/cubra.js';

void describe('CubraVault', async function () {
  const connection = await createConnection();
  const { networkHelpers } = connection;
  const fixture = () => deployCubra(connection);

  void describe('deployment', function () {
    void it('stores the token, is bound to the markets contract, and has no owner left', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      assert.equal(getAddress(await c.vault.read.token()), getAddress(c.cusdc.address));
      assert.equal(getAddress(await c.vault.read.markets()), getAddress(c.markets.address));
      assert.equal(await c.vault.read.isMarket([c.markets.address]), true);
      assert.equal(await c.vault.read.isMarket([c.addr(c.keeper)]), false);
      assert.equal(await c.vault.read.isMarket([zeroAddress]), false);
      assert.equal(await c.vault.read.owner(), zeroAddress);
      assert.equal(await c.vault.read.pendingOwner(), zeroAddress);
    });

    void it('rejects a zero token', async function () {
      const [admin] = await connection.viem.getWalletClients();
      await assert.rejects(
        connection.viem.deployContract('CubraVault', [zeroAddress, admin.account.address, 3n, 3600n, 86_400n]),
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

  void describe('withdraw from an under-funded vault (M-03)', function () {
    void it('debits only what the token actually sent: a short transfer leaves the balance as it was', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [alice, bob, mallory] = c.bettors;
      // A throwaway vault bound to a test probe that can credit from nothing: a stand-in for "the vault holds less
      // cUSDC than its balances" (any future bug). The real vault is bound to CubraMarkets, which can't.
      const vault2 = await c.deployVault();
      const probe = await c.viem.deployContract('VaultProbe', [vault2.address]);
      await c.wait(vault2.write.bindMarkets([probe.address]));
      await c.depositTo(vault2, alice, 50n * ONE);
      await c.depositTo(vault2, bob, 50n * ONE);
      await c.wait(probe.write.mint([c.addr(mallory), 60n * ONE]));
      await c.withdrawFrom(vault2, mallory, 60n * ONE);
      await c.withdrawFrom(vault2, alice, 40n * ONE); // the vault now holds 0 cUSDC
      const wallet = await c.cusdcBalance(bob);
      const receipt = await c.withdrawFrom(vault2, bob, 50n * ONE);
      assert.equal(receipt.status, 'success');
      assert.equal(await c.cusdcBalance(bob), wallet, 'the token sent nothing');
      assert.equal(await c.balanceIn(vault2, bob), 50n * ONE, 'so nothing was debited');
      assert.equal(await c.balanceIn(vault2, alice), 10n * ONE);
    });
  });

  void describe('markets-only debit and credit', function () {
    void it('debit and credit revert for anyone but the bound markets contract (admin included)', async function () {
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

    void it('before the binding nobody can debit or credit', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const vault2 = await c.deployVault();
      const probe = await c.viem.deployContract('VaultProbe', [vault2.address]);
      await c.viem.assertions.revertWithCustomError(
        probe.write.mint([c.addr(c.bettors[0]), ONE]),
        vault2,
        'CubraVaultOnlyMarket',
      );
      for (const w of [c.admin, c.bettors[0]]) {
        await c.viem.assertions.revertWithCustomError(
          vault2.write.credit([c.addr(w), `0x${'33'.repeat(32)}`], { account: w.account }),
          vault2,
          'CubraVaultOnlyMarket',
        );
      }
    });

    void it('the bound markets contract must hold ACL access to the handle it passes', async function () {
      const c = await networkHelpers.loadFixture(fixture);
      const [alice] = c.bettors;
      const vault2 = await c.deployVault();
      const probe = await c.viem.deployContract('VaultProbe', [vault2.address]);
      await c.wait(vault2.write.bindMarkets([probe.address]));
      await c.depositTo(vault2, alice, 10n * ONE);
      const aliceBalance = await vault2.read.balanceOf([c.addr(alice)]);
      await c.viem.assertions.revertWithCustomError(
        probe.write.debitHandle([c.addr(alice), aliceBalance]),
        vault2,
        'CubraVaultHandleNotAllowed',
      );
      await c.viem.assertions.revertWithCustomError(
        probe.write.creditHandle([c.addr(alice), aliceBalance]),
        vault2,
        'CubraVaultHandleNotAllowed',
      );
    });
  });

  void describe('binding (C-01: one markets contract, set once, then nobody controls the vault)', function () {
    async function unbound() {
      const c = await networkHelpers.loadFixture(fixture);
      const vault2 = await c.deployVault();
      const markets2 = await c.viem.deployContract('CubraMarkets', [c.marketsParams(vault2.address)]);
      return { c, vault2, markets2 };
    }

    void it('owner only; rejects zero, a non-contract, and a markets contract made for another vault', async function () {
      const { c, vault2, markets2 } = await unbound();
      const [alice] = c.bettors;
      assert.equal(await vault2.read.markets(), zeroAddress);
      assert.equal(getAddress(await vault2.read.owner()), getAddress(c.addr(c.admin)));
      await c.viem.assertions.revertWithCustomError(
        vault2.write.bindMarkets([markets2.address], { account: alice.account }),
        vault2,
        'OwnableUnauthorizedAccount',
      );
      await c.viem.assertions.revertWithCustomError(
        vault2.write.bindMarkets([zeroAddress]),
        vault2,
        'CubraVaultZeroAddress',
      );
      await assert.rejects(vault2.write.bindMarkets([c.addr(alice)]));
      await c.viem.assertions.revertWithCustomErrorWithArgs(
        vault2.write.bindMarkets([c.markets.address]), // CubraMarkets of the fixture's vault, not this one
        vault2,
        'CubraVaultWrongMarkets',
        [getAddress(c.markets.address)],
      );
    });

    void it('binds once, emits MarketsBound, renounces ownership in the same call; nothing can change it afterwards', async function () {
      const { c, vault2, markets2 } = await unbound();
      const receipt = await c.wait(vault2.write.bindMarkets([markets2.address]));
      const ev = parseEventLogs({ abi: vault2.abi, logs: receipt.logs });
      assert.deepEqual(
        ev.map((e) => e.eventName),
        ['MarketsBound', 'OwnershipTransferred'],
      );
      assert.deepEqual(ev[0].args, { markets: getAddress(markets2.address) });
      assert.deepEqual(ev[1].args, { previousOwner: getAddress(c.addr(c.admin)), newOwner: zeroAddress });
      assert.equal(getAddress(await vault2.read.markets()), getAddress(markets2.address));
      assert.equal(await vault2.read.owner(), zeroAddress);
      // The former admin can't bind again, transfer or renounce: it has no power left.
      const other = await c.viem.deployContract('CubraMarkets', [c.marketsParams(vault2.address)]);
      await c.viem.assertions.revertWithCustomError(
        vault2.write.bindMarkets([other.address]),
        vault2,
        'OwnableUnauthorizedAccount',
      );
      await c.viem.assertions.revertWithCustomError(
        vault2.write.transferOwnership([c.addr(c.admin)]),
        vault2,
        'OwnableUnauthorizedAccount',
      );
      // And the ABI has no other way to add, swap or remove a market.
      const fns = vault2.abi.filter((x) => x.type === 'function').map((x) => x.name);
      assert.deepEqual(
        fns.filter((n) => /market/i.test(n)),
        ['bindMarkets', 'isMarket', 'markets'],
      );
    });

    void it('before the binding, ownership moves only in two steps, and renouncing is refused', async function () {
      const { c, vault2, markets2 } = await unbound();
      const [next] = c.bettors;
      await c.wait(vault2.write.transferOwnership([c.addr(next)]));
      assert.equal(getAddress(await vault2.read.owner()), getAddress(c.addr(c.admin)), 'still the admin');
      assert.equal(getAddress(await vault2.read.pendingOwner()), getAddress(c.addr(next)));
      await c.wait(vault2.write.acceptOwnership({ account: next.account }));
      assert.equal(getAddress(await vault2.read.owner()), getAddress(c.addr(next)));
      await c.viem.assertions.revertWithCustomError(
        // pure in the ABI (it always reverts): read-type in viem, refused for anyone.
        vault2.read.renounceOwnership({ account: next.account }),
        vault2,
        'CubraVaultRenounceByBinding',
      );
      await c.wait(vault2.write.bindMarkets([markets2.address], { account: next.account }));
      assert.equal(await vault2.read.owner(), zeroAddress);
    });

    void it('deposits and withdrawals work before the binding (no market can touch them)', async function () {
      const { c, vault2 } = await unbound();
      const [alice] = c.bettors;
      await c.depositTo(vault2, alice, 5n * ONE);
      await c.withdrawFrom(vault2, alice, 2n * ONE);
      assert.equal(await c.balanceIn(vault2, alice), 3n * ONE);
    });
  });
});
