// Reproducible-build check for a Cubra deployment record. Anyone can run it; it needs no key and sends nothing.
//
//   node review/challenge/scripts/repro-check.mjs <chainId> [rpcUrl] [--solc <path to solc 0.8.27 binary>]
//   e.g. node review/challenge/scripts/repro-check.mjs 31337
//        node review/challenge/scripts/repro-check.mjs 97 https://bsc-testnet.bnbchain.org
//
// For each contract in contracts/exports/deployments.<chainId>.json:
//   1. every `project/...` source inside the named build-info is compared with the file in this checkout
//      (drift means the deployed code is not the code you are reading);
//   2. the build-info's standard-JSON input is compiled again with solc 0.8.27 (native binary that Hardhat
//      downloads, or --solc), and the runtime bytecode is compared with Ignition's artifact;
//   3. with an RPC URL, the on-chain runtime code at the recorded address is compared too, with immutable
//      slots masked (their values are set at deploy time).
// Exit 0 only if every comparison matches.
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const C = join(ROOT, 'contracts');
const [chainId, ...rest] = process.argv.slice(2);
if (!chainId) throw new Error('usage: repro-check.mjs <chainId> [rpcUrl] [--solc path]');
const solcFlag = rest.indexOf('--solc');
const solcArg = solcFlag >= 0 ? rest[solcFlag + 1] : undefined;
const rpc = rest.find((a, i) => a.startsWith('http') && (solcFlag < 0 || i !== solcFlag + 1));

function findSolc() {
  if (solcArg) return solcArg;
  const dir = join(homedir(), '.cache/hardhat-nodejs/compilers-v3/linux-amd64');
  const f = existsSync(dir) && readdirSync(dir).find((n) => n.includes('v0.8.27+commit.40a35a09') && !n.endsWith('.json'));
  if (!f) throw new Error('solc 0.8.27 not found: run `npx hardhat build` in contracts/ once, or pass --solc');
  return join(dir, f);
}
const solc = findSolc();
const sha = (s) => createHash('sha256').update(s).digest('hex').slice(0, 16);

async function rpcCode(address) {
  const r = await fetch(rpc, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getCode', params: [address, 'latest'] }),
  });
  return (await r.json()).result;
}
// Drop the CBOR metadata tail (its length is the last 2 bytes): a mismatch only there means same code, different
// metadata (for example built outside Ignition's isolated build), which BscScan "exact match" will not accept.
function stripMeta(hex) {
  const h = hex.replace(/^0x/, '');
  const len = parseInt(h.slice(-4), 16);
  return h.slice(0, h.length - 4 - len * 2);
}
function mask(hex, refs) {
  const b = Buffer.from(hex.replace(/^0x/, ''), 'hex');
  for (const list of Object.values(refs ?? {})) for (const { start, length } of list) b.fill(0, start, start + length);
  return b.toString('hex');
}

const rec = JSON.parse(readFileSync(join(C, `exports/deployments.${chainId}.json`), 'utf8'));
console.log(`deployment record chain ${rec.chainId}, git ${rec.git?.commit} dirty=${rec.git?.dirty}, solc ${rec.compiler?.solc}`);
let ok = true;
for (const [name, c] of Object.entries(rec.contracts)) {
  const bi = JSON.parse(readFileSync(join(C, c.buildInfo), 'utf8'));
  // 1. source drift
  const drift = [];
  for (const [src, { content }] of Object.entries(bi.input.sources)) {
    if (!src.startsWith('project/')) continue;
    const onDisk = join(C, src.slice('project/'.length));
    if (!existsSync(onDisk)) drift.push(`${src} (missing here)`);
    else if (readFileSync(onDisk, 'utf8') !== content) drift.push(`${src} (differs: deployed ${sha(content)} vs here ${sha(readFileSync(onDisk, 'utf8'))})`);
  }
  // 2. recompile
  const out = JSON.parse(execFileSync(solc, ['--standard-json'], { input: JSON.stringify(bi.input), maxBuffer: 1 << 28 }).toString());
  const errs = (out.errors ?? []).filter((e) => e.severity === 'error');
  const srcName = Object.values(bi.userSourceNameMap)[0];
  const compiled = out.contracts?.[srcName]?.[name]?.evm?.deployedBytecode;
  const artDir = join(C, dirname(dirname(c.buildInfo)), 'artifacts');
  const art = JSON.parse(readFileSync(join(artDir, readdirSync(artDir).find((f) => f.endsWith(`#${name}.json`))), 'utf8'));
  const sameAsArtifact = compiled && `0x${compiled.object}` === art.deployedBytecode;
  let chain = 'not checked (no RPC)';
  let sameOnChain = true;
  if (rpc) {
    const code = await rpcCode(c.address);
    sameOnChain = Boolean(code && code !== '0x' && compiled && mask(code, compiled.immutableReferences) === mask(compiled.object, compiled.immutableReferences));
    const metaOnly = !sameOnChain && code && code !== '0x' && compiled && stripMeta(mask(code, compiled.immutableReferences)) === stripMeta(mask(compiled.object, compiled.immutableReferences));
    chain = sameOnChain ? 'MATCH (immutables masked)' : `MISMATCH (${code === '0x' || !code ? 'no code at address' : metaOnly ? 'only the metadata hash differs: deployed from a different build' : 'bytecode differs'})`;
  }
  const pass = !errs.length && drift.length === 0 && sameAsArtifact && sameOnChain;
  ok &&= pass;
  console.log(`\n${pass ? 'PASS' : 'FAIL'} ${name} at ${c.address}`);
  console.log(`  sources vs this checkout: ${drift.length ? `DRIFT: ${drift.join('; ')}` : 'identical'}`);
  console.log(`  recompiled runtime vs Ignition artifact: ${errs.length ? `compile errors: ${errs[0].message}` : sameAsArtifact ? 'MATCH' : 'MISMATCH'}`);
  console.log(`  recompiled runtime vs chain: ${chain}`);
  console.log(`  build-info: ${c.buildInfo} (solc ${bi.solcLongVersion}, evm ${bi.input.settings.evmVersion}, optimizer ${JSON.stringify(bi.input.settings.optimizer)})`);
}
process.exit(ok ? 0 : 1);
