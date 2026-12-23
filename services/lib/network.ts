// Network config by chain id, clients, signer keys and contract addresses for every Cubra service.
//
// Choose the network with `--network local|bscTestnet` or CUBRA_NETWORK (default: local).
//   local       chain 31337, http://127.0.0.1:8545 (Hardhat node with the fhevm plugin's cleartext stack),
//               SDK `hardhat` preset + `cleartext()` relayer. Keys: the public Hardhat test accounts.
//   bscTestnet  chain 97, https://bsc-testnet.bnbchain.org, SDK `bscTestnet` preset + `node()` relayer
//               (Zama's testnet relayer, no API key). Keys: from a file OUTSIDE the repo or an env var.
// CUBRA_RPC_URL overrides the RPC URL (locally, `--port <n>` is a shortcut for http://127.0.0.1:<n>).
// Node's fetch needs NODE_USE_ENV_PROXY=1 behind a proxy.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createPublicClient,
  createWalletClient,
  getAddress,
  http,
  type Account,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
  type WalletClient,
} from 'viem';
import { mnemonicToAccount, privateKeyToAccount } from 'viem/accounts';
import { bscTestnet as bscTestnetViem, hardhat as hardhatViem } from 'viem/chains';
import { ZamaSDK, cleartext } from '@zama-fhe/sdk';
import { createConfig } from '@zama-fhe/sdk/viem';
import { bscTestnet as bscTestnetFhe, hardhat as hardhatFhe, type FheChain } from '@zama-fhe/sdk/chains';

const here = dirname(fileURLToPath(import.meta.url));
export const SERVICES_DIR = resolve(here, '..');
export const REPO_DIR = resolve(SERVICES_DIR, '..');
export const CONTRACTS_DIR = join(REPO_DIR, 'contracts');
/** Root of the services' local run state (git-ignored). Each chain gets its own folder below it: see runDirFor. */
export const RUN_ROOT = join(SERVICES_DIR, 'dev', '.run');
/** Run folder of the local node on `port`: dev/.run/<port>/ (each local port is its own chain). */
export const localRunDir = (port: number) => join(RUN_ROOT, String(port));
/** Run folder of a network: dev/.run/<port>/ locally, dev/.run/chain-<id>/ for a real chain. */
export function runDirFor(net: Network): string {
  return net.name === 'local' ? localRunDir(Number(new URL(net.rpcUrl).port || 8545)) : join(RUN_ROOT, `chain-${net.chainId}`);
}

/** The public Hardhat test mnemonic (local node only; these keys are published by Hardhat). */
export const HARDHAT_MNEMONIC = 'test test test test test test test test test test test junk';

/** Which Hardhat account plays which role on the local stack (CubraLocal: admin #0, oracle #1). */
/** Phase 2: the relayer's hot key (#14) and the Phase 2 e2e's wallets (#15-#19). Profiles are never Hardhat accounts:
 * they come from wallet signatures and start with no BNB (the relayer tops them up). */
export const LOCAL_ROLES = { admin: 0, oracle: 1, bettors: [2, 3, 4, 5, 6, 7], creator: 8, keeper: 9, newcomer: 10, outsider: 11, e2eKeepers: [12, 13], relayer: 14, p2Wallets: [15, 16, 17, 18, 19] } as const;

export type NetworkName = 'local' | 'bscTestnet';

export interface Network {
  name: NetworkName;
  chainId: number;
  rpcUrl: string;
  chain: Chain;
  fheChain: FheChain;
  /** Seconds between keeper passes by default. */
  pollSeconds: number;
  /** Whether the chain's time can be moved (evm_increaseTime). */
  canWarp: boolean;
}

export function networkFromArgs(argv = process.argv): NetworkName {
  const i = argv.indexOf('--network');
  const v = (i >= 0 ? argv[i + 1] : undefined) ?? process.env.CUBRA_NETWORK ?? 'local';
  if (v === 'local' || v === 'localhost' || v === 'hardhat' || v === '31337') return 'local';
  if (v === 'bscTestnet' || v === 'bsc_testnet' || v === 'bsc-testnet' || v === '97') return 'bscTestnet';
  throw new Error(`Unknown network "${v}" (use local or bscTestnet)`);
}

export function getNetwork(name: NetworkName = networkFromArgs()): Network {
  if (name === 'local') {
    const pi = process.argv.indexOf('--port');
    const port = pi >= 0 ? Number(process.argv[pi + 1]) : undefined;
    if (port !== undefined && !(port > 0 && port < 65536)) throw new Error(`--port needs a port number`);
    const rpcUrl = process.env.CUBRA_RPC_URL ?? `http://127.0.0.1:${port ?? 8545}`;
    return {
      name,
      chainId: 31337,
      rpcUrl,
      chain: { ...hardhatViem, rpcUrls: { default: { http: [rpcUrl] } } },
      fheChain: { ...hardhatFhe, network: rpcUrl },
      pollSeconds: 2,
      canWarp: true,
    };
  }
  const rpcUrl = process.env.CUBRA_RPC_URL ?? 'https://bsc-testnet.bnbchain.org';
  return {
    name,
    chainId: 97,
    rpcUrl,
    chain: { ...bscTestnetViem, rpcUrls: { default: { http: [rpcUrl] } } },
    fheChain: { ...bscTestnetFhe, network: rpcUrl },
    pollSeconds: 15,
    canWarp: false,
  };
}

export function publicClientFor(net: Network): PublicClient {
  return createPublicClient({ chain: net.chain, transport: http(net.rpcUrl, { retryCount: 3 }) }) as PublicClient;
}

export function walletClientFor(net: Network, account: Account): WalletClient {
  return createWalletClient({ account, chain: net.chain, transport: http(net.rpcUrl, { retryCount: 1 }) });
}

/** A Hardhat test account by index. Local node only. */
export function localAccount(index: number): Account {
  return mnemonicToAccount(HARDHAT_MNEMONIC, { addressIndex: index });
}

/**
 * The signer for a service role. Local: a Hardhat test account. Testnet: the key in the file named by
 * `<PREFIX>_KEY_FILE` (must live outside the repo; holds one 0x-prefixed key) or in `<PREFIX>_PRIVATE_KEY`.
 * The key is never printed or logged.
 */
export function roleAccount(net: Network, prefix: string, localIndex: number): Account {
  const file = process.env[`${prefix}_KEY_FILE`];
  const env = process.env[`${prefix}_PRIVATE_KEY`];
  if (!file && !env) {
    if (net.name === 'local') return localAccount(localIndex);
    throw new Error(`No key for ${prefix}: set ${prefix}_KEY_FILE (a file outside the repo) or ${prefix}_PRIVATE_KEY`);
  }
  let key: string;
  if (file) {
    const abs = resolve(file);
    const rel = relative(REPO_DIR, abs);
    if (!rel.startsWith('..') && !isAbsolute(rel)) throw new Error(`${prefix}_KEY_FILE must be outside the repository`);
    key = readFileSync(abs, 'utf8').trim();
  } else key = env!.trim();
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) throw new Error(`${prefix} key is not a 0x-prefixed 32-byte hex string`);
  return privateKeyToAccount(key as Hex);
}

/** In-memory storage for one SDK instance, so each signer's permits, keys and decrypt cache stay separate
 * (as in a browser, where each user has their own). */
export function mapStorage() {
  const m = new Map<string, unknown>();
  return {
    get: async <T = unknown>(k: string) => (m.has(k) ? (m.get(k) as T) : null),
    set: async <T = unknown>(k: string, v: T) => void m.set(k, v),
    delete: async (k: string) => void m.delete(k),
  };
}

/** A Zama SDK instance for one signer: cleartext relayer on the local node, Zama's testnet relayer on chain 97. */
export async function sdkFor(net: Network, publicClient: PublicClient, walletClient?: WalletClient): Promise<ZamaSDK> {
  const relayer =
    net.name === 'local' ? cleartext() : (await import('@zama-fhe/sdk/node')).node();
  const config = createConfig({
    chains: [net.fheChain],
    publicClient,
    ...(walletClient ? { walletClient } : {}),
    relayers: { [net.fheChain.id]: relayer },
    storage: mapStorage(),
  } as any);
  return new ZamaSDK(config);
}

// ---------------------------------------------------------------- addresses

export interface Addresses {
  markets: Address;
  vault: Address;
  cUSDC: Address;
  USDC: Address;
  acl: Address;
  /** Where the addresses came from, for logs. */
  source: string;
}

const KEYS: Record<Exclude<keyof Addresses, 'source' | 'acl'>, string[]> = {
  markets: ['CubraMarkets', 'markets', 'Markets'],
  vault: ['CubraVault', 'vault', 'Vault'],
  cUSDC: ['cUSDC', 'CUSDCMock', 'cUSDCMock', 'ConfidentialUSDC', 'token'],
  USDC: ['USDC', 'USDCMock', 'underlying', 'bondToken'],
};

/** Finds `name` in a flat or nested deployments object (`{CubraMarkets: "0x.."}`, `{contracts: {CubraMarkets: {address}}}`, or Ignition's `Module#CubraMarkets`). */
function pick(obj: any, names: string[]): string | undefined {
  if (!obj || typeof obj !== 'object') return undefined;
  for (const [k, v] of Object.entries(obj)) {
    const short = k.includes('#') ? k.split('#').pop()! : k;
    if (names.includes(short)) {
      if (typeof v === 'string' && /^0x[0-9a-fA-F]{40}$/.test(v)) return v;
      if (v && typeof v === 'object' && typeof (v as any).address === 'string') return (v as any).address;
    }
  }
  for (const v of Object.values(obj)) {
    if (v && typeof v === 'object') {
      const r = pick(v, names);
      if (r) return r;
    }
  }
  return undefined;
}

/** Where a deployment record may live, most trusted first. */
export function deploymentFiles(net: Network): string[] {
  const exportsFile = join(CONTRACTS_DIR, 'exports', `deployments.${net.chainId}.json`);
  // Local: the record of the stack this machine started on this port (dev/.run/<port>) wins over exports.
  return net.name === 'local' ? [join(runDirFor(net), `deployments.${net.chainId}.json`), exportsFile] : [exportsFile];
}

/**
 * Contract addresses. All four come from ONE place, in order of preference: env (CUBRA_MARKETS, CUBRA_VAULT,
 * CUBRA_CUSDC, CUBRA_USDC; any missing one falls back to the file), then the first deployment record that
 * names the markets contract (see deploymentFiles). On testnet the hackathon's USDCMock and cUSDCMock are
 * the defaults. Call checkDeployed() to confirm there is code at each address.
 */
export function loadAddresses(net: Network): Addresses {
  const candidates = deploymentFiles(net);
  const found: Partial<Record<keyof typeof KEYS, Address>> = {};
  let source = '';
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    const doc = JSON.parse(readFileSync(file, 'utf8'));
    if (!pick(doc, KEYS.markets)) continue;
    for (const k of Object.keys(KEYS) as (keyof typeof KEYS)[]) {
      const a = pick(doc, KEYS[k]);
      if (a) found[k] = getAddress(a);
    }
    source = relative(REPO_DIR, file);
    break;
  }
  const env: Record<keyof typeof KEYS, string | undefined> = {
    markets: process.env.CUBRA_MARKETS,
    vault: process.env.CUBRA_VAULT,
    cUSDC: process.env.CUBRA_CUSDC,
    USDC: process.env.CUBRA_USDC,
  };
  for (const k of Object.keys(env) as (keyof typeof KEYS)[]) {
    if (env[k]) {
      found[k] = getAddress(env[k]!);
      source = source ? `env + ${source}` : 'env';
    }
  }
  if (net.name === 'bscTestnet') {
    found.cUSDC ??= '0xbD875FBC6048461f703691793049Da082CeF9e78';
    found.USDC ??= '0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC';
  }
  const missing = (['markets', 'vault', 'cUSDC', 'USDC'] as const).filter((k) => !found[k]);
  if (missing.length)
    throw new Error(
      `Missing contract address(es) for chain ${net.chainId}: ${missing.join(', ')}. Looked in env and ${candidates.map((c) => relative(REPO_DIR, c)).join(', ')}` +
        (net.name === 'local' ? '. Start the local stack first: npm run dev:stack' : ''),
    );
  return { ...(found as Record<keyof typeof KEYS, Address>), acl: getAddress(net.fheChain.aclContractAddress), source };
}

/** Throws if any address has no code (for example a record left over from an earlier local node). */
export async function checkDeployed(publicClient: PublicClient, a: Addresses): Promise<void> {
  for (const k of ['markets', 'vault', 'cUSDC', 'USDC'] as const) {
    const code = await publicClient.getCode({ address: a[k] });
    if (!code || code === '0x') throw new Error(`No contract at ${k} ${a[k]} (from ${a.source}): is the record stale?`);
  }
}
