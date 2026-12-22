/**
 * Deploy the Cubra local stack to a Hardhat node WITHOUT writing into contracts/ (no Ignition journal).
 * Same contracts, same order and same deployer as contracts/ignition/modules/CubraLocal.ts, so on a fresh node the
 * addresses match contracts/exports/deployments.31337.json. Reads bytecode from contracts/artifacts (read-only).
 *
 *   node scripts/local-deploy.mjs [rpc=http://127.0.0.1:8546] [--seed]
 *
 * Uses Hardhat's public test accounts (#0 admin, #1 oracle). Local only: refuses any chain id but 31337.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, getAddress, http } from 'viem';
import { mnemonicToAccount } from 'viem/accounts';
import { hardhat } from 'viem/chains';

const rpc = process.argv.find((a) => a.startsWith('http')) ?? 'http://127.0.0.1:8546';
const seed = process.argv.includes('--seed');
const art = (p) => JSON.parse(readFileSync(new URL(`../../contracts/artifacts/contracts/${p}`, import.meta.url), 'utf8'));
const exportsFile = JSON.parse(readFileSync(new URL('../../contracts/exports/deployments.31337.json', import.meta.url), 'utf8'));

const MNEMONIC = 'test test test test test test test test test test test junk'; // Hardhat's public default
const admin = mnemonicToAccount(MNEMONIC, { addressIndex: 0 });
const oracle = mnemonicToAccount(MNEMONIC, { addressIndex: 1 });
const chain = { ...hardhat, rpcUrls: { default: { http: [rpc] } } };
const pub = createPublicClient({ chain, transport: http(rpc) });
const wallet = createWalletClient({ chain, transport: http(rpc), account: admin });

if ((await pub.getChainId()) !== 31337) throw new Error('Refusing: not a local Hardhat chain');

async function deploy(path, args = []) {
  const a = art(path);
  const hash = await wallet.deployContract({ abi: a.abi, bytecode: a.bytecode, args });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== 'success') throw new Error(`${a.contractName} deploy reverted`);
  return { address: getAddress(r.contractAddress), abi: a.abi, name: a.contractName };
}

const usdc = await deploy('mocks/USDCMock.sol/USDCMock.json');
const cusdc = await deploy('mocks/CUSDCMock.sol/CUSDCMock.json', [usdc.address]);
const vault = await deploy('CubraVault.sol/CubraVault.json', [cusdc.address, admin.address]);
const markets = await deploy('CubraMarkets.sol/CubraMarkets.json', [
  {
    vault: vault.address,
    bondToken: usdc.address,
    oracle: oracle.address,
    admin: admin.address,
    creatorBond: 10_000_000n,
    challengeBond: 10_000_000n,
    challengeWindow: 86_400n,
    creatorDeadline: 172_800n,
    feeBps: 0,
  },
]);
// The vault learns its markets contract once: `bindMarkets(markets)` in the current contracts, `setMarket(markets, true)`
// in the earlier ones. Use whichever this build of the contracts has.
const binds = vault.abi.some((x) => x.type === 'function' && x.name === 'bindMarkets');
await pub.waitForTransactionReceipt({
  hash: await wallet.writeContract(
    binds
      ? { address: vault.address, abi: vault.abi, functionName: 'bindMarkets', args: [markets.address] }
      : { address: vault.address, abi: vault.abi, functionName: 'setMarket', args: [markets.address, true] },
  ),
});

for (const c of [usdc, cusdc, vault, markets]) {
  const expected = exportsFile.contracts[c.name]?.address;
  console.log(`${c.name.padEnd(13)} ${c.address}${expected && getAddress(expected) !== c.address ? `  (exports list ${expected}; the app uses this one via .env.local-node.local)` : ''}`);
}

// The app reads these in `--mode local-node` (git-ignored, this folder only).
writeFileSync(
  new URL('../.env.local-node.local', import.meta.url),
  [
    '# Written by scripts/local-deploy.mjs for this machine\'s local node. Git-ignored.',
    `VITE_LOCAL_RPC=${rpc}`,
    `VITE_ADDR_USDC=${usdc.address}`,
    `VITE_ADDR_CUSDC=${cusdc.address}`,
    `VITE_ADDR_VAULT=${vault.address}`,
    `VITE_ADDR_MARKETS=${markets.address}`,
    '',
  ].join('\n'),
);
console.log('wrote app/.env.local-node.local');

if (seed) {
  const now = Number((await pub.getBlock()).timestamp);
  const H = 3600;
  const D = 86400;
  const rows = [
    ['Will BNB close above $900 at the end of this month?', 'Crypto', 'BNB/USDT daily close on a major exchange (UTC)', now + 9 * D],
    ['Will the Fed cut rates at its next meeting?', 'Economy', 'The FOMC statement published after the meeting', now + 30 * D],
    ['Will BTC trade above $120,000 this quarter?', 'Crypto', 'Spot price on a major exchange, any time before close (UTC)', now + 40 * D],
    ['Will it rain in London tomorrow?', 'Weather', 'Met Office daily summary', now + 2 * H],
    // The e2e resolves this one and never settles it, then lets the settlement timeout cancel it (H-01).
    ['Will the city marathon record fall this weekend?', 'Sports', 'Official race results', now + 2 * H],
  ];
  for (const [q, cat, src, close] of rows) {
    const hash = await wallet.writeContract({ address: markets.address, abi: markets.abi, functionName: 'createImported', args: [q, cat, BigInt(close), src] });
    await pub.waitForTransactionReceipt({ hash });
  }
  console.log(`seeded ${rows.length} imported markets`);
}
