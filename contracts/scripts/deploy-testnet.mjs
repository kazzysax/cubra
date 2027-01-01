// One command for BSC testnet: checks the inputs, deploys CubraVault + CubraMarkets with Ignition, writes
// contracts/exports/deployments.97.json (the app and services read it) and verifies the source if a key is given.
//
//   npm run deploy:bsc-testnet -- --check   # read-only: validates the environment and the deployer balance
//   npm run deploy:bsc-testnet -- --yes     # SENDS REAL TESTNET TRANSACTIONS
//
// Environment: BSC_TESTNET_RPC_URL, BSC_TESTNET_PRIVATE_KEY (deployer), CUBRA_ADMIN_ADDRESS, CUBRA_ORACLE_ADDRESS,
// optional ETHERSCAN_API_KEY. See docs/DEPLOY_CHECKLIST.md. Nothing secret is written to disk or printed.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicClient, formatEther, getAddress, http, isAddress, parseEther, zeroAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const hardhat = join(root, 'node_modules', 'hardhat', 'dist', 'src', 'cli.js');
const DEPLOYMENT_ID = 'cubra-bsc-testnet-amm';
const MIN_BALANCE = parseEther('0.1');

// Never process.exit() here: after an RPC request Node on Windows aborts with a libuv assertion.
process.once('uncaughtException', (e) => {
  console.error(`deploy:bsc-testnet: ${e.message}`);
  process.exitCode = 1;
});
const fail = (msg) => {
  throw new Error(msg);
};
const check = process.argv.includes('--check');
if (!check && !process.argv.includes('--yes')) fail('pass --check (read-only) or --yes (sends testnet transactions)');

const need = ['BSC_TESTNET_RPC_URL', 'BSC_TESTNET_PRIVATE_KEY', 'CUBRA_ADMIN_ADDRESS', 'CUBRA_ORACLE_ADDRESS'];
const missing = need.filter((k) => !process.env[k]?.trim());
if (missing.length) fail(`missing environment variable(s): ${missing.join(', ')}`);
const address = (name) => {
  const v = process.env[name].trim();
  if (!isAddress(v) || getAddress(v) === zeroAddress) fail(`${name} is not a non-zero address`);
  return getAddress(v);
};
const admin = address('CUBRA_ADMIN_ADDRESS');
const oracle = address('CUBRA_ORACLE_ADDRESS');
const key = process.env.BSC_TESTNET_PRIVATE_KEY.trim();
if (!/^0x[0-9a-fA-F]{64}$/.test(key)) fail('BSC_TESTNET_PRIVATE_KEY is not a 0x-prefixed 32-byte hex key');
const deployer = privateKeyToAccount(key).address;

const client = createPublicClient({ transport: http(process.env.BSC_TESTNET_RPC_URL.trim()) });
const chainId = await client.getChainId();
if (chainId !== 97) fail(`the RPC serves chain ${chainId}, not BSC testnet (97)`);
const balance = await client.getBalance({ address: deployer });
console.log(`deployer ${deployer}: ${formatEther(balance)} tBNB`);
console.log(`admin    ${admin}${admin === deployer ? ' (the deployer)' : ''}`);
console.log(`oracle   ${oracle}${oracle === admin ? '  (same as admin: a single key has the final word)' : ''}`);
if (balance < MIN_BALANCE) fail(`fund the deployer with at least ${formatEther(MIN_BALANCE)} tBNB first`);
if (check) console.log('check passed; nothing was sent');
else deploy();

function deploy() {
  const dir = mkdtempSync(join(tmpdir(), 'cubra-deploy-'));
const params = join(dir, 'params.json');
writeFileSync(params, JSON.stringify({ CubraBscTestnet: { admin, oracle } }));
const run = (args, env = {}) =>
  spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } }).status === 0;
try {
  const deployed = run(
    [
      hardhat,
      'ignition',
      'deploy',
      'ignition/modules/CubraBscTestnet.ts',
      '--network',
      'bsc_testnet',
      '--parameters',
      params,
      '--deployment-id',
      DEPLOYMENT_ID,
    ],
    { HARDHAT_IGNITION_CONFIRM_DEPLOYMENT: 'false' },
  );
  if (!deployed) fail('Ignition deployment failed (rerun the same command to resume it)');
  if (!run([hardhat, 'build']) || !run([join(root, 'scripts', 'export.ts')], { CUBRA_DEPLOYMENT_ID: DEPLOYMENT_ID }))
    fail('deployed, but the export failed: run npm run export');
  if (process.env.ETHERSCAN_API_KEY && !run([hardhat, 'ignition', 'verify', DEPLOYMENT_ID]))
    console.warn(
      'deployed and exported; source verification failed, retry: npx hardhat ignition verify cubra-bsc-testnet',
    );
  console.log('done: contracts/exports/deployments.97.json');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
}
