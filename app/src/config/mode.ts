/**
 * Which data the app runs on. One config change switches it: `VITE_CUBRA_MODE` in `.env`
 * (or `npm run dev:demo`, `dev:local`, `build:testnet`).
 */
import { getAddress, type Address } from 'viem';
import { deploymentFor, type Deployment } from './exports';

export type CubraMode = 'demo' | 'local' | 'testnet';

const raw = String(import.meta.env.VITE_CUBRA_MODE ?? 'auto').toLowerCase();

function resolve(): CubraMode {
  if (raw === 'demo' || raw === 'local' || raw === 'testnet') return raw;
  return deploymentFor(31337) ? 'local' : 'demo';
}

export const MODE: CubraMode = resolve();
export const IS_DEMO = MODE === 'demo';
export const CHAIN_ID = MODE === 'testnet' ? 97 : 31337;

export const LOCAL_RPC = String(import.meta.env.VITE_LOCAL_RPC ?? 'http://127.0.0.1:8545');
export const BSC_RPC = String(import.meta.env.VITE_BSC_RPC ?? 'https://bsc-testnet.bnbchain.org');
/**
 * Where to start reading public events, used only to tell which timeout cancelled a market (chain/reads.ts
 * voidReason) and to count public-decryption grants on the Verify page (publicGrants; there should be none).
 * The local node has every block; on testnet set VITE_LOGS_FROM_BLOCK to the markets contract's deploy block and use
 * an RPC that serves eth_getLogs. Unset on testnet: the app says "No outcome in time", and the Verify page points to
 * the command-line check for the grants.
 * (The few-bettors note no longer needs logs: it reads the contract's bettorCount(id) view.)
 */
const logsFrom = import.meta.env.VITE_LOGS_FROM_BLOCK as string | undefined;
export const LOGS_FROM_BLOCK: bigint | undefined = logsFrom && /^\d+$/.test(logsFrom) ? BigInt(logsFrom) : MODE === 'local' ? 0n : undefined;

/** The hackathon's own tokens on BSC testnet (SPEC section 0). Used when no deployments.97.json exists yet. */
const BSC_TESTNET_TOKENS = {
  usdc: getAddress('0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC'),
  cusdc: getAddress('0xbD875FBC6048461f703691793049Da082CeF9e78'),
};

/** Zama protocol contracts (SPEC section 0 for chain 97; the SDK's hardhat preset for 31337). */
export const ZAMA_CONTRACTS: Record<number, { name: string; address: Address }[]> = {
  97: [
    { name: 'ACL', address: '0x9Adac873Ae2f737AF011f0778305Cff0B220ac36' },
    { name: 'KMS verifier', address: '0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB' },
    { name: 'Input verifier', address: '0xDd378841F0125656b97818d9d371e1027Df4c424' },
    { name: 'FHEVM executor', address: '0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08' },
    { name: 'HCU limit', address: '0x7bDfa66E82659de3e47C6bc69E97B82f7142441E' },
  ],
  31337: [
    { name: 'ACL', address: '0x50157CFfD6bBFA2DECe204a89ec419c23ef5755D' },
    { name: 'KMS verifier', address: '0x901F8942346f7AB3a01F6D7613119Bca447Bb030' },
    { name: 'Input verifier', address: '0x36772142b74871f255CbD7A3e89B401d3e45825f' },
    { name: 'FHEVM executor', address: '0xe3a9105a3a932253A70F126eb1E3b589C643dD24' },
  ],
};

export interface CubraAddresses {
  markets?: Address;
  vault?: Address;
  cusdc?: Address;
  usdc?: Address;
  acl: Address;
}

export const deployment: Deployment | undefined = IS_DEMO ? undefined : deploymentFor(CHAIN_ID);

/**
 * Optional per-machine overrides (`VITE_ADDR_*`), for a local node whose addresses differ from the exports file,
 * e.g. written by `scripts/local-deploy.mjs` into `.env.local-node.local` (git-ignored). Never used in demo mode.
 */
// Read one by one (static keys): a dynamic `import.meta.env[...]` makes Vite inline every VITE_* variable of the
// build into the bundle, a local relayer URL included (P2-L-01).
const OVERRIDES: Record<string, string | undefined> = {
  MARKETS: import.meta.env.VITE_ADDR_MARKETS,
  VAULT: import.meta.env.VITE_ADDR_VAULT,
  CUSDC: import.meta.env.VITE_ADDR_CUSDC,
  USDC: import.meta.env.VITE_ADDR_USDC,
};
function override(name: keyof typeof OVERRIDES & string): Address | undefined {
  const v = OVERRIDES[name];
  return !IS_DEMO && v && /^0x[0-9a-fA-F]{40}$/.test(v) ? getAddress(v) : undefined;
}

export const ADDRESS_SOURCE = override('MARKETS') ? '.env (VITE_ADDR_*)' : deployment?.source;

export const ADDRESSES: CubraAddresses = {
  markets: override('MARKETS') ?? deployment?.addresses.markets,
  vault: override('VAULT') ?? deployment?.addresses.vault,
  cusdc: override('CUSDC') ?? deployment?.addresses.cusdc ?? (CHAIN_ID === 97 ? BSC_TESTNET_TOKENS.cusdc : undefined),
  usdc: override('USDC') ?? deployment?.addresses.usdc ?? (CHAIN_ID === 97 ? BSC_TESTNET_TOKENS.usdc : undefined),
  acl: deployment?.addresses.acl ?? ZAMA_CONTRACTS[CHAIN_ID][0].address,
};

/** True when every contract the app writes to has an address. */
export const CONTRACTS_READY = Boolean(ADDRESSES.markets && ADDRESSES.vault && ADDRESSES.cusdc && ADDRESSES.usdc);

export const EXPLORER: Record<number, string | undefined> = {
  97: 'https://testnet.bscscan.com',
  31337: undefined,
};

export function explorerAddress(address: string): string | undefined {
  const base = EXPLORER[CHAIN_ID];
  return base ? `${base}/address/${address}` : undefined;
}

export function explorerTx(hash: string): string | undefined {
  const base = EXPLORER[CHAIN_ID];
  return base ? `${base}/tx/${hash}` : undefined;
}

export const MODE_LABEL: Record<CubraMode, string> = {
  demo: 'Demo data',
  local: 'Local node',
  testnet: 'BSC testnet',
};

/** Where transactions are recorded, for step labels ("Recorded on BNB Chain"). */
export const CHAIN_NAME: Record<CubraMode, string> = {
  demo: 'the demo ledger',
  local: 'the local node',
  testnet: 'BNB Chain',
};
export const ON_CHAIN = CHAIN_NAME[MODE];

/**
 * Decryption permits: they name the Cubra contracts and cUSDC (chain/actions.ts) and last this many days. The SDK's
 * transport key pair in IndexedDB is capped to the same lifetime (chain/zama.ts, CHALLENGE M-05).
 */
export const PERMIT_TTL_DAYS = 1;
