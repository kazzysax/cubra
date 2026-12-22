// Read-only checks against BSC testnet that anyone can run today, before Cubra is deployed there.
// No key, no transaction. Uses viem from services/node_modules.
//
//   cd services && NODE_USE_ENV_PROXY=1 npx tsx ../review/challenge/scripts/testnet-readonly.mts
//   (optional) CUBRA_RPC_URL=<another BSC testnet RPC>
//
// Prints: chain and block; whether the RPC serves eth_getLogs; Zama host contract versions on chain 97 next to the
// versions the local mock (the hardhat plugin) runs, so HCU prices and ACL rules can be compared; the HCU limits;
// the KMS signer set and threshold (the "threshold network" claim); the coprocessor signers; cUSDCMock's proxy
// implementation, admin and owner (who could change the token Cubra depends on); and the Zama relayer's CORS answer
// for a browser origin.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const req = createRequire(new URL('../../../services/package.json', import.meta.url));
const { createPublicClient, http, parseAbi, getAddress } = req('viem') as typeof import('viem');

const RPC = process.env.CUBRA_RPC_URL ?? 'https://bsc-testnet.bnbchain.org';
const c = createPublicClient({ transport: http(RPC, { retryCount: 2 }) });

const Z = {
  acl: '0x9Adac873Ae2f737AF011f0778305Cff0B220ac36',
  executor: '0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08',
  kmsVerifier: '0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB',
  inputVerifier: '0xDd378841F0125656b97818d9d371e1027Df4c424',
  hcuLimit: '0x7bDfa66E82659de3e47C6bc69E97B82f7142441E',
} as const;
const CUSDC = '0xbD875FBC6048461f703691793049Da082CeF9e78';
const USDC = '0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC';
const IMPL_SLOT = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
const ADMIN_SLOT = '0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103';

const out: Record<string, unknown> = {};
async function read<T>(label: string, address: string, sig: string, args: unknown[] = []): Promise<T | undefined> {
  try {
    const abi = parseAbi([sig]);
    const r = (await c.readContract({ address: address as `0x${string}`, abi, functionName: (abi[0] as { name: string }).name, args } as never)) as T;
    out[label] = typeof r === 'bigint' ? r.toString() : r;
    return r;
  } catch (e) {
    out[label] = `ERR ${String((e as Error).message).split('\n')[0].slice(0, 100)}`;
    return undefined;
  }
}
const slotAddr = async (a: string, slot: string) => {
  const v = await c.getStorageAt({ address: a as `0x${string}`, slot: slot as `0x${string}` });
  return v && v !== '0x' ? getAddress(`0x${v.slice(-40)}`) : undefined;
};

out.rpc = RPC;
out.chainId = await c.getChainId();
out.block = (await c.getBlockNumber()).toString();
try {
  await c.getLogs({ address: Z.acl as `0x${string}`, fromBlock: BigInt(out.block as string) - 10n, toBlock: 'latest' });
  out.getLogs = 'served';
} catch (e) {
  out.getLogs = `refused: ${String((e as Error).message).split('\n')[0].slice(0, 80)}`;
}

for (const [k, a] of Object.entries(Z)) {
  await read(`${k}.version`, a, 'function getVersion() view returns (string)');
  out[`${k}.implementation`] = await slotAddr(a, IMPL_SLOT);
}
await read('hcu.maxPerTx', Z.hcuLimit, 'function getMaxHCUPerTx() view returns (uint256)');
await read('hcu.maxDepthPerTx', Z.hcuLimit, 'function getMaxHCUDepthPerTx() view returns (uint256)');
await read('hcu.globalCapPerBlock', Z.hcuLimit, 'function getGlobalHCUCapPerBlock() view returns (uint256)');
await read('acl.owner', Z.acl, 'function owner() view returns (address)');
await read('executor.hcuLimitAddress', Z.executor, 'function getHCULimitAddress() view returns (address)');
const signers = await read<readonly string[]>('kms.signers', Z.kmsVerifier, 'function getKmsSigners() view returns (address[])');
await read('kms.threshold', Z.kmsVerifier, 'function getThreshold() view returns (uint256)');
if (signers) out['kms.signerCount'] = signers.length;
const cop = await read<readonly string[]>('inputVerifier.coprocessorSigners', Z.inputVerifier, 'function getCoprocessorSigners() view returns (address[])');
await read('inputVerifier.threshold', Z.inputVerifier, 'function getThreshold() view returns (uint256)');
if (cop) out['inputVerifier.signerCount'] = cop.length;

// cUSDCMock: who can change the token Cubra holds every user's money in?
out['cUSDC.implementation'] = await slotAddr(CUSDC, IMPL_SLOT);
out['cUSDC.proxyAdminSlot'] = await slotAddr(CUSDC, ADMIN_SLOT);
await read('cUSDC.owner', CUSDC, 'function owner() view returns (address)');
await read('cUSDC.underlying', CUSDC, 'function underlying() view returns (address)');
await read('cUSDC.rate', CUSDC, 'function rate() view returns (uint256)');
const impl = out['cUSDC.implementation'] as string | undefined;
if (impl) {
  const code = (await c.getCode({ address: impl as `0x${string}` })) ?? '0x';
  out['cUSDC.impl.has upgradeToAndCall (UUPS)'] = code.includes('4f1ef286');
  out['cUSDC.impl.has confidentialTransferAndCall'] = code.includes('de642119');
}
const ownerAddr = out['cUSDC.owner'] as string | undefined;
if (ownerAddr && !ownerAddr.startsWith('ERR')) {
  const code = (await c.getCode({ address: ownerAddr as `0x${string}` })) ?? '0x';
  out['cUSDC.owner.isContract'] = code !== '0x' && code.length > 2;
}
await read('USDC.totalSupply', USDC, 'function totalSupply() view returns (uint256)');

// Local mock versions (what the tests and HCU report ran on), from the installed plugin sources.
const src = (f: string) => {
  try {
    const s = readFileSync(new URL(`../../../contracts/node_modules/@fhevm/host-contracts-cleartext/src/contracts/${f}`, import.meta.url), 'utf8');
    const v = (k: string) => s.match(new RegExp(`${k}_VERSION = (\\d+)`))?.[1];
    return `v${v('MAJOR')}.${v('MINOR')}.${v('PATCH')}`;
  } catch {
    return 'n/a';
  }
};
out['mock.versions'] = {
  ACL: src('ACL.sol'),
  FHEVMExecutor: src('FHEVMExecutor.sol'),
  KMSVerifier: src('KMSVerifier.sol'),
  InputVerifier: src('InputVerifier.sol'),
  HCULimit: src('HCULimit.sol'),
};

// Zama relayer: CORS for a browser origin (the app calls it from the browser on testnet).
for (const path of ['v2/keyurl', 'v2/input-proof', 'v2/public-decrypt', 'v2/user-decrypt']) {
  try {
    const r = await fetch(`https://relayer.testnet.zama.org/${path}`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://example.com', 'Access-Control-Request-Method': path === 'v2/keyurl' ? 'GET' : 'POST', 'Access-Control-Request-Headers': 'content-type' },
    });
    out[`relayer.${path}.preflight`] = `${r.status} allow-origin=${r.headers.get('access-control-allow-origin') ?? '-'} allow-headers=${r.headers.get('access-control-allow-headers') ?? '-'}`;
  } catch (e) {
    out[`relayer.${path}.preflight`] = `ERR ${String((e as Error).message).slice(0, 80)}`;
  }
}
try {
  const t0 = Date.now();
  const r = await fetch('https://relayer.testnet.zama.org/v2/keyurl', { headers: { Origin: 'https://example.com' } });
  out['relayer.keyurl.GET'] = `${r.status} in ${Date.now() - t0} ms, allow-origin=${r.headers.get('access-control-allow-origin') ?? '-'}`;
} catch (e) {
  out['relayer.keyurl.GET'] = `ERR ${String((e as Error).message).slice(0, 80)}`;
}

console.log(JSON.stringify(out, null, 2));
