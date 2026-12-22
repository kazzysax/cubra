// Quick end-to-end check of a CubraLocal deployment on a running `hardhat node`:
//   npm run chain            (terminal 1)
//   npm run deploy:local && npm run export
//   npx hardhat run --network localhost scripts/local-smoke.ts
// Funds 6 local accounts, runs one imported market to the end (hidden and public bets, minimum check with a
// KMS proof, resolution, settlement, the keeper claiming for every bettor) and prints each bettor's own decrypted
// payout. First checks the vault is bound to the exported CubraMarkets and has no owner.
// Uses Hardhat's well-known local accounts only.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { network } from 'hardhat';
import { type Address, type Hex, getAddress, zeroAddress } from 'viem';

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

await networkHelpers.time.increaseTo(closeTime);
await wait(markets.write.requestMinimumCheck([id], { account: keeper.account }));
const check = await fhevm.helpers.decryptPublicBoolWithSignatures({
  ebool: await markets.read.minimumCheckHandle([id]),
});
await wait(
  markets.write.finalizeMinimumCheck(
    [id, check.checkSignaturesArgs.abiEncodedCleartexts, check.checkSignaturesArgs.decryptionProof],
    {
      account: keeper.account,
    },
  ),
);
console.log('minimum met:', check.clearValue);
await wait(markets.write.resolve([id, true], { account: oracle.account }));
const steps = await markets.read.settleStepsPerTx();
let calls = 0;
while ((await markets.read.getMarket([id])).state !== 8) {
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
