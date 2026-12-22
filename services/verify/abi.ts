// Checks that the services' hand-written ABI fragments (lib/abi.ts) still match the contracts agent's exported
// ABIs (contracts/exports/abi/*.json): every function, event and error we use must exist there with the same
// signature. Run after any contracts change:  npm run check:abi
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { toEventSignature, toFunctionSignature, type Abi } from 'viem';
import { cTokenAbi, erc20Abi, marketsAbi, vaultAbi } from '../lib/abi.ts';
import { CONTRACTS_DIR } from '../lib/network.ts';

// "function claimFor(uint256,address)", "event Bet(uint256,address)", "error CubraWrongState(uint256,uint8)"
const key = (x: any) =>
  x.type === 'function'
    ? `function ${toFunctionSignature(x)}`
    : x.type === 'event'
      ? `event ${toEventSignature(x)}`
      : `error ${x.name}(${x.inputs.map((i: any) => i.type).join(',')})`;
const keys = (abi: Abi) => new Set((abi as any[]).filter((x) => ['function', 'event', 'error'].includes(x.type)).map(key));

let failed = 0;
for (const [mine, file] of [
  [marketsAbi, 'CubraMarkets'],
  [vaultAbi, 'CubraVault'],
  [cTokenAbi, 'CUSDCMock'],
  [erc20Abi, 'USDCMock'],
] as const) {
  const j = JSON.parse(readFileSync(join(CONTRACTS_DIR, 'exports', 'abi', `${file}.json`), 'utf8'));
  const theirs = keys(Array.isArray(j) ? j : j.abi);
  const ours = [...keys(mine as Abi)];
  const missing = ours.filter((k) => !theirs.has(k));
  failed += missing.length;
  console.log(`${file.padEnd(13)} ${missing.length ? `MISSING in exports: ${missing.join(' | ')}` : `ok (${ours.length} fragments)`}`);
}
process.exit(failed ? 1 : 0);
