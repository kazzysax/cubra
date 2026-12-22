// Regression tests for the challenger's findings C-01 and M-03 (review/challenge/FINDINGS.md). The challenger's
// proofs of concept showed that one admin transaction (CubraVault.setMarket) gave a contract of the team's choice
// full power over every vault balance. Fixed: the vault is bound once, for good, to the single CubraMarkets contract
// (bindMarkets), and binding renounces ownership. These tests run the challenger's own attack contract
// (EvilMarket.sol) and PASS when the attack FAILS.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { getAddress, zeroAddress } from 'viem';

import { DAY, ONE, createConnection, deployCubra } from '../helpers/cubra.js';

type Evil = {
  address: `0x${string}`;
  write: Record<string, (args: unknown[], o?: unknown) => Promise<`0x${string}`>>;
  read: Record<string, (args: unknown[]) => Promise<`0x${string}`>>;
};

void describe('regression: no admin power over the vault (C-01, M-03)', async function () {
  const connection = await createConnection();

  async function deployEvil(c: Awaited<ReturnType<typeof deployCubra>>, vaultAddress: `0x${string}`) {
    return (await c.viem.deployContract(
      'EvilMarket' as never,
      [vaultAddress, c.addr(c.admin)] as never,
    )) as unknown as Evil;
  }

  void it('regression C-01: once bound, the admin cannot authorize another contract, and EvilMarket can neither read nor touch a balance', async function () {
    const c = await deployCubra(connection);
    const [victim, b2, b3, b4, b5, b6] = c.bettors;
    await c.fund(victim, 77_123_456n);
    for (const w of [b2, b3, b4, b5, b6]) await c.fund(w, 10n * ONE);
    const { id } = await c.createImported(DAY);
    await c.betHidden(victim, id, true, 10n * ONE);
    const truth = await c.vaultBalance(victim);
    assert.equal(truth, 67_123_456n);
    const handleBefore = await c.vault.read.balanceOf([c.addr(victim)]);

    const evil = await deployEvil(c, c.vault.address);
    // No setMarket any more; the one binding is taken and the vault has no owner.
    const fns = c.vault.abi.filter((x) => x.type === 'function').map((x) => x.name);
    assert.equal(fns.includes('setMarket' as never), false);
    assert.equal(await c.vault.read.owner(), zeroAddress);
    await c.viem.assertions.revertWithCustomError(
      c.vault.write.bindMarkets([evil.address]),
      c.vault,
      'OwnableUnauthorizedAccount',
    );
    assert.equal(await c.vault.read.isMarket([evil.address]), false);
    assert.equal(getAddress(await c.vault.read.markets()), getAddress(c.markets.address));

    // The probe that recovered the exact balance now reverts at the first debit.
    await c.viem.assertions.revertWithCustomError(
      evil.write.probe([c.addr(victim), 31, 8]),
      c.vault,
      'CubraVaultOnlyMarket',
    );
    assert.equal(await c.vault.read.balanceOf([c.addr(victim)]), handleBefore, 'not even the handle changed');
    assert.equal(await c.vaultBalance(victim), truth);
  });

  void it('regression C-01: nobody can mint vault balance; M-03: even an under-funded vault never debits a withdrawal it did not pay', async function () {
    const c = await deployCubra(connection);
    const [alice, bob, mallory] = c.bettors;
    const evil = await deployEvil(c, c.vault.address);
    await c.viem.assertions.revertWithCustomError(
      evil.write.mint([c.addr(mallory), 60n * ONE]),
      c.vault,
      'CubraVaultOnlyMarket',
    );

    // M-03, the challenger's scenario on a throwaway vault deliberately bound to EvilMarket (a stand-in for "the
    // vault holds less cUSDC than its balances"): the last withdrawer now keeps their balance.
    const vault2 = await c.deployVault();
    const evil2 = await deployEvil(c, vault2.address);
    await c.wait(vault2.write.bindMarkets([evil2.address]));
    await c.depositTo(vault2, alice, 50n * ONE);
    await c.depositTo(vault2, bob, 50n * ONE);
    await c.wait(evil2.write.mint([c.addr(mallory), 60n * ONE]));
    await c.withdrawFrom(vault2, mallory, 60n * ONE);
    await c.withdrawFrom(vault2, alice, 40n * ONE);
    const bobWallet = await c.cusdcBalance(bob);
    await c.withdrawFrom(vault2, bob, 50n * ONE);
    assert.equal(await c.cusdcBalance(bob), bobWallet, 'the token sent nothing');
    assert.equal(await c.balanceIn(vault2, bob), 50n * ONE, 'and Bob was not debited');
  });

  void it('regression C-01: no contract can move a user’s balance to another account', async function () {
    const c = await deployCubra(connection);
    const [victim, , , , , , thief] = c.bettors;
    await c.fund(victim, 42n * ONE);
    const evil = await deployEvil(c, c.vault.address);
    await c.viem.assertions.revertWithCustomError(
      evil.write.take([c.addr(victim), c.addr(thief), 42n * ONE]),
      c.vault,
      'CubraVaultOnlyMarket',
    );
    assert.equal(await c.vaultBalance(victim), 42n * ONE);
    assert.equal(await c.vaultBalance(thief), 0n);
  });

  void it('regression C-01: the admin cannot freeze claims or hand the vault to anyone', async function () {
    const c = await deployCubra(connection);
    const players = c.bettors.slice(0, 6);
    for (const w of players) await c.fund(w, 10n * ONE);
    const { id } = await c.createImported(DAY);
    for (const [i, w] of players.entries()) await c.betHidden(w, id, i < 3, 2n * ONE);
    assert.equal(await c.closeAndCheck(id), true);
    await c.wait(c.markets.write.resolve([id, true], { account: c.oracle.account }));
    await c.settle(id, 13);

    await c.viem.assertions.revertWithCustomError(
      c.vault.write.transferOwnership([c.addr(players[5])]),
      c.vault,
      'OwnableUnauthorizedAccount',
    );
    assert.equal(await c.vault.read.owner(), zeroAddress);
    for (const w of players) await c.claim(w, id);
    assert.equal(await c.vaultBalance(players[0]), 8n * ONE + 4n * ONE);
  });
});
