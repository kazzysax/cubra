/**
 * Contract exports published by the contracts agent in `contracts/exports/`:
 * ABIs as JSON and `deployments.<chainId>.json` with addresses. The app imports ABIs and addresses only from
 * there. The folder may not exist yet: the glob below then matches nothing and the app falls back to
 * `parseAbi` against the interface files (see `lib/abi.ts`) and to the known BSC testnet token addresses.
 */
import { getAddress, isAddress, type Abi, type Address } from 'viem';

// Local-node addresses (chain 31337) are read by the dev server only, never bundled into a build.
const published = import.meta.glob(['../../../contracts/exports/**/*.json', '!../../../contracts/exports/deployments.31337.json'], {
  eager: true,
  import: 'default',
}) as Record<string, unknown>;
const local = import.meta.env.DEV
  ? (import.meta.glob('../../../contracts/exports/deployments.31337.json', { eager: true, import: 'default' }) as Record<string, unknown>)
  : {};
const files = { ...published, ...local };

const base = (path: string) => path.split('/').pop() ?? path;

export type ContractKey = 'markets' | 'vault' | 'cusdc' | 'usdc' | 'acl';

export interface Deployment {
  chainId: number;
  addresses: Partial<Record<ContractKey, Address>>;
  /** Everything named in the file, for the Verify page. */
  all: { name: string; address: Address }[];
  commit?: string;
  compiler?: string;
  source: string;
}

/** Map a contract name from a deployments file to the role the app needs. */
function keyFor(name: string): ContractKey | undefined {
  const n = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (n.includes('market')) return 'markets';
  if (n.includes('vault')) return 'vault';
  if (n === 'acl' || n.endsWith('acl')) return 'acl';
  if (/^(c|confidential|w)usdc/.test(n) || n.includes('cusdc')) return 'cusdc';
  if (n.includes('usdc')) return 'usdc';
  return undefined;
}

function collect(obj: unknown, prefix = '', out: { name: string; address: Address }[] = []) {
  if (!obj || typeof obj !== 'object') return out;
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (typeof v === 'string' && isAddress(v)) out.push({ name: prefix ? `${prefix}.${k}` : k, address: getAddress(v) });
    else if (v && typeof v === 'object' && 'address' in v && typeof (v as { address: unknown }).address === 'string') {
      const a = (v as { address: string }).address;
      if (isAddress(a)) out.push({ name: k, address: getAddress(a) });
    } else if (v && typeof v === 'object' && !Array.isArray(v) && k !== 'abi') collect(v, k, out);
  }
  return out;
}

function readString(obj: Record<string, unknown>, keys: string[]): string | undefined {
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'string') return v;
    if (v && typeof v === 'object') {
      const inner = readString(v as Record<string, unknown>, ['version', 'solc', 'hash', 'sha', 'commit']);
      if (inner) return inner;
    }
  }
  return undefined;
}

const deployments: Record<number, Deployment> = {};
for (const [path, json] of Object.entries(files)) {
  const m = /^deployments\.(\d+)\.json$/.exec(base(path));
  if (!m || !json || typeof json !== 'object') continue;
  const chainId = Number(m[1]);
  const all = collect(json);
  const addresses: Deployment['addresses'] = {};
  for (const { name, address } of all) {
    const key = keyFor(name.split('.').pop() ?? name);
    if (key && !addresses[key]) addresses[key] = address;
  }
  const o = json as Record<string, unknown>;
  deployments[chainId] = {
    chainId,
    addresses,
    all,
    commit: readString(o, ['commit', 'gitCommit', 'git']),
    compiler: readString(o, ['compiler', 'solc', 'solcVersion']),
    source: `contracts/exports/${base(path)}`,
  };
}

/** ABIs by contract name, from any JSON file in exports that is an ABI array or has an `abi` field. */
const abis: Record<string, Abi> = {};
for (const [path, json] of Object.entries(files)) {
  const name = base(path).replace(/\.json$/, '').replace(/\.abi$/i, '');
  if (Array.isArray(json)) abis[name] = json as Abi;
  else if (json && typeof json === 'object' && Array.isArray((json as { abi?: unknown }).abi))
    abis[name] = (json as { abi: Abi }).abi;
}

export function deploymentFor(chainId: number): Deployment | undefined {
  return deployments[chainId];
}

/** Find an exported ABI whose file name matches one of the patterns (case-insensitive). */
export function exportedAbi(...patterns: RegExp[]): Abi | undefined {
  for (const p of patterns) {
    const hit = Object.keys(abis).find((n) => p.test(n));
    if (hit) return abis[hit];
  }
  return undefined;
}

export const exportsInfo = {
  fileCount: Object.keys(files).length,
  abiNames: Object.keys(abis),
  chains: Object.keys(deployments).map(Number),
};
