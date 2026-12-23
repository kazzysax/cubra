// Writes contracts/exports/: the only place the app and services import contract data from.
//   exports/abi/<Name>.json          ABI of each exported contract
//   exports/abi.ts                   the same ABIs as TypeScript `as const` (for viem/wagmi typing)
//   exports/deployments.<chainId>.json  addresses per chain, from Ignition deployments, plus the git commit,
//                                    the compiler settings, the Zama host contracts of that chain, and for each
//                                    contract the exact build-info Ignition compiled it from (for source
//                                    verification: Ignition builds with the production profile, one isolated
//                                    compilation job per contract, so the metadata hash differs from
//                                    `hardhat build`'s artifacts while the executable code is identical)
// Run after `hardhat build` (npm run export does both). Read-only toward git.
//
// Which Ignition deployment is exported per chain: CUBRA_DEPLOYMENT_ID if set, else the most recently
// modified deployment folder for that chain.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const artifactsDir = join(root, 'artifacts');
const exportsDir = join(root, 'exports');
const deploymentsDir = join(root, 'ignition', 'deployments');

/** Exported contracts: name -> artifact path (relative to artifacts/). */
const CONTRACTS: Record<string, { artifact: string; note: string }> = {
  CubraVault: {
    artifact: 'contracts/CubraVault.sol/CubraVault.json',
    note: 'Vault implementation (full ABI with errors)',
  },
  CubraMarkets: {
    artifact: 'contracts/CubraMarkets.sol/CubraMarkets.json',
    note: 'Markets implementation (full ABI with errors)',
  },
  ICubraVault: { artifact: 'contracts/interfaces/ICubraVault.sol/ICubraVault.json', note: 'Shared vault interface' },
  ICubraVaultRounds: {
    artifact: 'contracts/interfaces/ICubraVaultRounds.sol/ICubraVaultRounds.json',
    note: 'Phase 2 vault interface (deposit and withdrawal rounds)',
  },
  ICubraMarkets: {
    artifact: 'contracts/interfaces/ICubraMarkets.sol/ICubraMarkets.json',
    note: 'Shared markets interface',
  },
  USDCMock: {
    artifact: 'contracts/mocks/USDCMock.sol/USDCMock.json',
    note: 'ERC-20 (6 decimals, open mint); also fits the testnet USDCMock',
  },
  CUSDCMock: {
    artifact: 'contracts/mocks/CUSDCMock.sol/CUSDCMock.json',
    note: 'OpenZeppelin ERC7984ERC20Wrapper; also fits the testnet cUSDCMock (same OpenZeppelin family)',
  },
};

/** Zama host contracts per chain (SPEC §0 for 97; @fhevm/solidity ZamaConfig for 31337). */
const ZAMA: Record<number, Record<string, string>> = {
  31337: {
    acl: '0x50157CFfD6bBFA2DECe204a89ec419c23ef5755D',
    executor: '0xe3a9105a3a932253A70F126eb1E3b589C643dD24',
    kmsVerifier: '0x901F8942346f7AB3a01F6D7613119Bca447Bb030',
  },
  97: {
    acl: '0x9Adac873Ae2f737AF011f0778305Cff0B220ac36',
    executor: '0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08',
    kmsVerifier: '0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB',
    inputVerifier: '0xDd378841F0125656b97818d9d371e1027Df4c424',
    hcuLimit: '0x7bDfa66E82659de3e47C6bc69E97B82f7142441E',
  },
};

/** The hackathon's tokens on BSC testnet (not deployed by us). */
const TESTNET_TOKENS = {
  USDCMock: '0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC',
  CUSDCMock: '0xbD875FBC6048461f703691793049Da082CeF9e78',
};

type Artifact = { contractName: string; sourceName?: string; abi: unknown[]; buildInfoId?: string };

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

function git(args: string[]): string | undefined {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return undefined;
  }
}

function compilerInfo(artifact: Artifact, buildInfoDir = join(artifactsDir, 'build-info')) {
  if (artifact.buildInfoId === undefined) return undefined;
  const path = join(buildInfoDir, `${artifact.buildInfoId}.json`);
  if (!existsSync(path)) return undefined;
  const info = readJson<{ solcLongVersion: string; input: { settings: Record<string, unknown> } }>(path);
  const s = info.input.settings;
  return {
    solc: info.solcLongVersion,
    evmVersion: s.evmVersion,
    optimizer: s.optimizer,
    viaIR: s.viaIR ?? false,
  };
}

function main() {
  mkdirSync(join(exportsDir, 'abi'), { recursive: true });

  // ---------------------------------------------------------------- ABIs
  const artifacts: Record<string, Artifact> = {};
  for (const [name, { artifact }] of Object.entries(CONTRACTS)) {
    const path = join(artifactsDir, artifact);
    if (!existsSync(path)) throw new Error(`Missing artifact ${artifact}: run \`npx hardhat build\` first.`);
    artifacts[name] = readJson<Artifact>(path);
    writeFileSync(join(exportsDir, 'abi', `${name}.json`), JSON.stringify(artifacts[name].abi, null, 2) + '\n');
  }

  const ts = [
    '// Generated by contracts/scripts/export.ts. Do not edit: run `npm run export` in contracts/.',
    '// ABIs as const for viem/wagmi type inference.',
    '',
    ...Object.entries(CONTRACTS).flatMap(([name, { note }]) => [
      `/** ${note}. */`,
      `export const ${name}Abi = ${JSON.stringify(artifacts[name].abi, null, 2)} as const;`,
      '',
    ]),
  ].join('\n');
  writeFileSync(join(exportsDir, 'abi.ts'), ts);

  // ---------------------------------------------------------------- deployments
  const commit = git(['rev-parse', 'HEAD']);
  const dirty = git(['status', '--porcelain', '--', '.']);
  const compiler = compilerInfo(artifacts.CubraMarkets);

  const byChain = new Map<number, { id: string; dir: string; mtime: number }[]>();
  if (existsSync(deploymentsDir)) {
    for (const id of readdirSync(deploymentsDir)) {
      const dir = join(deploymentsDir, id);
      const journal = join(dir, 'journal.jsonl');
      if (!existsSync(join(dir, 'deployed_addresses.json')) || !existsSync(journal)) continue;
      const first = readFileSync(journal, 'utf8')
        .split('\n')
        .find((line) => line.includes('DEPLOYMENT_INITIALIZE'));
      if (first === undefined) continue;
      const chainId = (JSON.parse(first) as { chainId?: number }).chainId;
      if (chainId === undefined) continue;
      const list = byChain.get(chainId) ?? [];
      list.push({ id, dir, mtime: statSync(join(dir, 'deployed_addresses.json')).mtimeMs });
      byChain.set(chainId, list);
    }
  }

  const written: string[] = [];
  for (const [chainId, list] of byChain) {
    const wanted = process.env.CUBRA_DEPLOYMENT_ID;
    const chosen = list.find((d) => d.id === wanted) ?? list.sort((a, b) => b.mtime - a.mtime)[0];
    const addresses = readJson<Record<string, string>>(join(chosen.dir, 'deployed_addresses.json'));
    type Entry = { address: string; abi: string; module: string; sourceName?: string; buildInfo?: string };
    const contracts: Record<string, Entry> = {};
    let deployedCompiler: ReturnType<typeof compilerInfo>;
    for (const [futureId, address] of Object.entries(addresses)) {
      const [module, name] = futureId.split('#');
      if (!(name in CONTRACTS)) continue;
      contracts[name] = { address, abi: `abi/${name}.json`, module };
      const deployedArtifact = join(chosen.dir, 'artifacts', `${futureId}.json`);
      if (existsSync(deployedArtifact)) {
        const a = readJson<Artifact>(deployedArtifact);
        contracts[name].sourceName = a.sourceName;
        if (a.buildInfoId !== undefined) {
          contracts[name].buildInfo = `ignition/deployments/${chosen.id}/build-info/${a.buildInfoId}.json`;
          deployedCompiler ??= compilerInfo(a, join(chosen.dir, 'build-info'));
        }
      }
    }
    if (chainId === 97) {
      for (const [name, address] of Object.entries(TESTNET_TOKENS)) {
        contracts[name] ??= { address, abi: `abi/${name}.json`, module: 'external (hackathon token)' };
      }
    }
    const out = {
      chainId,
      deploymentId: chosen.id,
      generatedAt: new Date().toISOString(),
      git: { commit: commit ?? null, dirty: dirty === undefined ? null : dirty.length > 0 },
      compiler: deployedCompiler ?? compiler,
      contracts,
      zama: ZAMA[chainId] ?? null,
    };
    const file = join(exportsDir, `deployments.${chainId}.json`);
    writeFileSync(file, JSON.stringify(out, null, 2) + '\n');
    written.push(`deployments.${chainId}.json (${chosen.id})`);
  }

  console.log(`exports/abi: ${Object.keys(CONTRACTS).join(', ')}`);
  console.log(`exports/abi.ts written`);
  console.log(written.length > 0 ? `exports/${written.join(', ')}` : 'no Ignition deployments found: ABIs only');
}

main();
