// Quick end-to-end check of a CubraLocal deployment on a running `hardhat node`:
//   npm run chain            (terminal 1)
//   npm run deploy:local && npm run export
//   npx hardhat run --network localhost scripts/local-smoke.ts
// Checks the vault is bound to the exported CubraMarkets and has no owner, funds 6 local accounts, runs one
// imported market to the end (hidden and public bets, close with no transaction, resolution, settlement, the
// keeper claiming for every bettor) and prints each bettor's own decrypted payout. Then runs a market that misses
// the (sealed) minimum and checks that every claim refunds the exact stake.
// Uses Hardhat's well-known local accounts only.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { network } from 'hardhat';
import { type Address, type Hex, encodeAbiParameters, getAddress, zeroAddress } from 'viem';

const ONE = 1_000_000n;
const here = dirname(fileURLToPath(import.meta.url));
const deployment = JSON.parse(readFileSync(join(here, '..', 'exports', 'deployments.31337.json'), 'utf8')) as {
  contracts: Record<string, { address: Address }>;
};
const at = (name: string) => deployment.contracts[name].address;

const { viem, fhevm, networkHelpers } = await network.create();
const publicClient = await viem.getPublicClient();
const [admin, oracle, keeper, , , ...bettors] = await viem.getWalletClients();
const usdc = await viem.getContractAt('USDCMock', at('USDCMock'));
const cusdc = await viem.getContractAt('CUSDCMock', at('CUSDCMock'));
const vault = await viem.getContractAt('CubraVault', at('CubraVault'));
const markets = await viem.getContractAt('CubraMarkets', at('CubraMarkets'));

const boundTo = await vault.read.markets();
const vaultOwner = await vault.read.owner();
if (getAddress(boundTo) !== getAddress(markets.address) || vaultOwner !== zeroAddress) {
  throw new Error(`vault not bound as expected: markets() = ${boundTo}, owner() = ${vaultOwner}`);
}
console.log(`vault bound to CubraMarkets ${boundTo}, owner() = ${vaultOwner}`);

async function wait(hash: Promise<Hex>) {
  const r = await publicClient.waitForTransactionReceipt({ hash: await hash });
  if (r.status !== 'success') throw new Error(`reverted ${r.transactionHash}`);
  return r;
}

const players = bettors.slice(0, 6);
const sides = [true, true, true, false, false, false];
const amounts = [5n * ONE, 7n * ONE, 2n * ONE, 4n * ONE, 3n * ONE, 6n * ONE];

for (const w of players) {
  await wait(usdc.write.mint([w.account.address, 20n * ONE], { account: admin.account }));
  await wait(usdc.write.approve([cusdc.address, 20n * ONE], { account: w.account }));
  await wait(cusdc.write.wrap([w.account.address, 20n * ONE], { account: w.account }));
  const enc = await fhevm.helpers.encryptUint64({
    value: 20n * ONE,
    contractAddress: cusdc.address,
    userAddress: w.account.address,
  });
  await wait(
    cusdc.write.confidentialTransferAndCall([vault.address, enc.externalEuint64, enc.inputProof, '0x'], {
      account: w.account,
    }),
  );
}

const id = await markets.read.marketCount();
const closeTime = BigInt(await networkHelpers.time.latest()) + 600n;
await wait(
  markets.write.createImported(['Local smoke: will the test pass?', 'Testing', closeTime, 'local'], {
    account: admin.account,
  }),
);

for (const [i, w] of players.entries()) {
  if (i % 2 === 0) {
    const enc = await fhevm.client.encryptValues({
      values: [
        { type: 'ebool', value: sides[i] },
        { type: 'euint64', value: amounts[i] },
      ],
      contractAddress: markets.address,
      userAddress: w.account.address,
    });
    const [side, amount] = enc.encryptedValues as readonly Hex[];
    await wait(markets.write.betHidden([id, side, amount, enc.inputProof], { account: w.account }));
  } else {
    const enc = await fhevm.helpers.encryptUint64({
      value: amounts[i],
      contractAddress: markets.address,
      userAddress: w.account.address,
    });
    await wait(markets.write.betPublic([id, sides[i], enc.externalEuint64, enc.inputProof], { account: w.account }));
  }
}

// Close: no transaction. The market waits for its outcome at once; the minimum rule stays sealed.
await networkHelpers.time.increaseTo(closeTime);
const closed = await markets.read.getMarket([id]);
if (closed.state !== 2) throw new Error(`expected AwaitingOutcome (2) at close, got ${String(closed.state)}`);
await wait(markets.write.resolve([id, true], { account: oracle.account }));
const steps = await markets.read.settleStepsPerTx();
let calls = 0;
while ((await markets.read.getMarket([id])).state !== 7) {
  await wait(markets.write.settleStep([id, steps], { account: keeper.account }));
  calls++;
}
console.log(`settled in ${String(calls)} settleStep calls`);
// The keeper claims for everyone (claimFor), listing positions with bettorsOf (no eth_getLogs, which the public
// BSC testnet RPC refuses): who claims says nothing about who won.
const count = await markets.read.bettorCount([id]);
if (count !== BigInt(players.length))
  throw new Error(`bettorCount ${String(count)}, expected ${String(players.length)}`);
for (let offset = 0n; offset < count; offset += 4n) {
  for (const account of await markets.read.bettorsOf([id, offset, 4n])) {
    await wait(markets.write.claimFor([id, account], { account: keeper.account }));
  }
}
console.log(`keeper claimed for ${String(count)} bettors listed by bettorsOf`);
for (const [i, w] of players.entries()) {
  const payout = await fhevm.helpers.decryptUint64({
    euint64: await markets.read.payoutOf([id, w.account.address]),
    contractAddress: markets.address,
    userAddress: w.account.address,
  });
  console.log(`bettor ${String(i)} (${sides[i] ? 'YES' : 'NO'}, ${String(amounts[i])}): payout ${String(payout)}`);
}
// After their claim, each bettor (and only they) may decrypt the sealed "minimum met" bit.
const metAs = async (w: (typeof players)[number], market: bigint) =>
  fhevm.helpers.decryptBool({
    ebool: await markets.read.minimumMetHandle([market]),
    contractAddress: markets.address,
    userAddress: w.account.address,
  });
console.log('minimum met, as bettor 0 decrypts it:', await metAs(players[0], id));

// A second market that misses the minimum (two bettors): same path, every claim refunds the exact stake.
const id2 = await markets.read.marketCount();
const close2 = BigInt(await networkHelpers.time.latest()) + 600n;
await wait(
  markets.write.createImported(['Local smoke: too few bettors', 'Testing', close2, 'local'], {
    account: admin.account,
  }),
);
for (const [i, w] of players.slice(0, 2).entries()) {
  const enc = await fhevm.client.encryptValues({
    values: [
      { type: 'ebool', value: i === 0 },
      { type: 'euint64', value: amounts[i] },
    ],
    contractAddress: markets.address,
    userAddress: w.account.address,
  });
  const [side, amount] = enc.encryptedValues as readonly Hex[];
  await wait(markets.write.betHidden([id2, side, amount, enc.inputProof], { account: w.account }));
}
await networkHelpers.time.increaseTo(close2);
await wait(markets.write.resolve([id2, true], { account: oracle.account }));
while ((await markets.read.getMarket([id2])).state !== 7) {
  await wait(markets.write.settleStep([id2, await markets.read.settleStepsPerTx()], { account: keeper.account }));
}
for (const account of await markets.read.bettorsOf([id2, 0n, 10n])) {
  await wait(markets.write.claimFor([id2, account], { account: keeper.account }));
}
for (const [i, w] of players.slice(0, 2).entries()) {
  const refund = await fhevm.helpers.decryptUint64({
    euint64: await markets.read.payoutOf([id2, w.account.address]),
    contractAddress: markets.address,
    userAddress: w.account.address,
  });
  if (refund !== amounts[i]) throw new Error(`refund ${String(refund)} != stake ${String(amounts[i])}`);
  console.log(
    `unmet market, bettor ${String(i)}: refunded ${String(refund)}, minimum met (own view): ${String(await metAs(w, id2))}`,
  );
}

// ---------------------------------------------------------------- Phase 2: a deposit round and a withdrawal round
// Three wallets deposit for three profiles (one-time accounts are not needed here: any local account works), the
// round closes after its window, each profile claims, then each withdraws to a fresh destination in cUSDC.
{
  const wallets = bettors.slice(6, 9);
  const profiles = bettors.slice(9, 12);
  const dests = [bettors[12], bettors[13], bettors[14]];
  const pAmounts = [3n * ONE, 4n * ONE, 5n * ONE];
  for (const [i, w] of wallets.entries()) {
    await wait(usdc.write.mint([w.account.address, pAmounts[i]]));
    await wait(usdc.write.approve([cusdc.address, pAmounts[i]], { account: w.account }));
    await wait(cusdc.write.wrap([w.account.address, pAmounts[i]], { account: w.account }));
    const amount = await fhevm.helpers.encryptUint64({
      value: pAmounts[i],
      contractAddress: cusdc.address,
      userAddress: w.account.address,
    });
    const profile = await fhevm.helpers.encryptAddress({
      value: profiles[i].account.address,
      contractAddress: vault.address,
      userAddress: cusdc.address,
    });
    const data = encodeAbiParameters(
      [{ type: 'bytes32' }, { type: 'bytes' }],
      [profile.externalEaddress, profile.inputProof],
    );
    await wait(
      cusdc.write.confidentialTransferAndCall([vault.address, amount.externalEuint64, amount.inputProof, data], {
        account: w.account,
      }),
    );
  }
  const [, dRound] = await vault.read.currentDepositRound();
  await networkHelpers.time.increase(Number(await vault.read.roundWindow()));
  await wait(vault.write.closeDepositRound({ account: keeper.account }));
  for (const p of profiles) await wait(vault.write.claimDepositRound([dRound], { account: p.account }));
  for (const [i, p] of profiles.entries()) {
    const enc = await fhevm.client.encryptValues({
      values: [
        { type: 'euint64', value: pAmounts[i] },
        { type: 'eaddress', value: dests[i].account.address },
      ],
      contractAddress: vault.address,
      userAddress: p.account.address,
    });
    const [amountHandle, destHandle] = enc.encryptedValues as readonly Hex[];
    await wait(
      vault.write.requestWithdrawal([amountHandle, destHandle, false, enc.inputProof as Hex], { account: p.account }),
    );
  }
  const [, wRound] = await vault.read.currentWithdrawalRound([false]);
  await networkHelpers.time.increase(Number(await vault.read.roundWindow()));
  await wait(vault.write.closeWithdrawalRound([false], { account: keeper.account }));
  for (const d of dests) await wait(vault.write.payOut([wRound, d.account.address], { account: keeper.account }));
  for (const [i, d] of dests.entries()) {
    const got = await fhevm.helpers.decryptUint64({
      euint64: await cusdc.read.confidentialBalanceOf([d.account.address]),
      contractAddress: cusdc.address,
      userAddress: d.account.address,
    });
    if (got !== pAmounts[i])
      throw new Error(`destination ${String(i)} got ${String(got)}, expected ${String(pAmounts[i])}`);
    console.log(
      `phase 2: wallet ${String(i)} → round ${String(dRound)} → profile → round ${String(wRound)} → destination: ${String(got)} cUSDC`,
    );
  }
}
