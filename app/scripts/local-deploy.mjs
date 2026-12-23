/**
 * Deploy the Cubra local stack to a Hardhat node WITHOUT writing into contracts/ (no Ignition journal).
 * Same contracts, same order and same deployer as contracts/ignition/modules/CubraLocal.ts, so on a fresh node the
 * addresses match contracts/exports/deployments.31337.json. Reads bytecode from contracts/artifacts (read-only).
 *
 *   node scripts/local-deploy.mjs [rpc=http://127.0.0.1:8546] [--seed] [--round-window=<seconds>]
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
// Vault v2/v3 (Phase 2 rounds) takes (token, admin, minRoundSize, roundWindow[, stuckTimeout]); testnet: 3, 1 h, 24 h.
// --round-window=<seconds> shortens the window for a local Phase 2 run. Vault v1 takes (token, admin).
const vaultCtor = art('CubraVault.sol/CubraVault.json').abi.find((x) => x.type === 'constructor');
const roundWindow = BigInt(process.argv.find((a) => a.startsWith('--round-window='))?.split('=')[1] ?? 3600);
// Vault v3 adds stuckTimeout (after which an unclosed round's slots can be taken back): 24 h, and above the window.
const stuckTimeout = BigInt(process.argv.find((a) => a.startsWith('--stuck-timeout='))?.split('=')[1] ?? (roundWindow >= 86400n ? roundWindow + 3600n : 86400n));
const vault = await deploy(
  'CubraVault.sol/CubraVault.json',
  vaultCtor?.inputs.length === 5
    ? [cusdc.address, admin.address, 3n, roundWindow, stuckTimeout]
    : vaultCtor?.inputs.length === 4
      ? [cusdc.address, admin.address, 3n, roundWindow]
      : [cusdc.address, admin.address],
);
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
  // Like the services' local stack: the four curated Predict.fun markets (#0-#3, all Sports, read from
  // services/markets/curated.json, read-only) and three community markets (#4-#6). Local close times: the e2e
  // bets on #1-#3, so those close in 2 h; #0 keeps a few days.
  const curated = JSON.parse(readFileSync(new URL('../../services/markets/curated.json', import.meta.url), 'utf8')).markets.slice(0, 4);
  const now = Number((await pub.getBlock()).timestamp);
  const H = 3600;
  const D = 86400;
  const closeIn = [4 * D, 2 * H, 2 * H, 2 * H];
  for (const [k, m] of curated.entries()) {
    const args = [m.question, m.category, BigInt(now + closeIn[k]), m.sourceRef];
    const hash = await wallet.writeContract({ address: markets.address, abi: markets.abi, functionName: 'createImported', args });
    await pub.waitForTransactionReceipt({ hash });
  }
  console.log(`seeded ${curated.length} imported markets from Predict.fun (#0-#${curated.length - 1})`);

  // Community markets from Hardhat account #9 (not used by the e2e), bond in USDCMock. Same seeds as services/dev.
  const creator = mnemonicToAccount(MNEMONIC, { addressIndex: 9 });
  const cw = createWalletClient({ chain, transport: http(rpc), account: creator });
  const community = [
    [
      'Will it rain in Lagos on January 1, 2027?',
      'Science',
      'Yes if a national or major weather service reports measurable rain (0.1 mm or more) at Lagos airport on Jan 1, 2027, local time.',
      2 * H,
    ],
    [
      'Will BNB trade above $1,000 at 12:00 UTC on January 15, 2027?',
      'Crypto',
      'Yes if the Binance BNB/USDT one-minute candle that closes at 12:00 UTC on Jan 15, 2027 closes above $1,000.',
      26 * H,
    ],
    [
      'Will Apple announce a foldable iPhone before April 1, 2027?',
      'Tech',
      'Yes if Apple officially announces a foldable iPhone (press release or Apple event) before Apr 1, 2027, 00:00 UTC.',
      72 * H,
    ],
  ];
  const bond = await pub.readContract({ address: markets.address, abi: markets.abi, functionName: 'creatorBond' });
  for (const [q, cat, criteria, close] of community) {
    for (const req of [
      { address: usdc.address, abi: usdc.abi, functionName: 'mint', args: [creator.address, bond] },
      { address: usdc.address, abi: usdc.abi, functionName: 'approve', args: [markets.address, bond] },
      { address: markets.address, abi: markets.abi, functionName: 'createCommunity', args: [q, cat, BigInt(now + close), criteria] },
    ]) {
      const r = await pub.waitForTransactionReceipt({ hash: await cw.writeContract(req) });
      if (r.status !== 'success') throw new Error(`${req.functionName} reverted`);
    }
  }
  console.log(`seeded ${community.length} community markets (#${curated.length}-#${curated.length + community.length - 1}) from account #9`);
}
