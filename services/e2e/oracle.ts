// Auto oracle + keeper on a local node of its own, run the way the scheduled workflow runs them: separate
// `keeper --once` and `oracle` processes, with a mock Polymarket API.   npm run e2e:oracle   (port 8791, or --port <n>)
// The keeper gets --max-tx 2, so settlement and claims have to carry over across many invocations.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { MarketState, marketsAbi, stateName } from '../lib/abi.ts';
import { LOCAL_ROLES, SERVICES_DIR, getNetwork, loadAddresses, localAccount, publicClientFor, walletClientFor } from '../lib/network.ts';
import { makeLogger, reason } from '../lib/tx.ts';
import { deployLocal, fundAccount, portOf, seedBets, startNode, usdc, warp } from '../dev/local.ts';
import { createImportedMarkets, loadCurated } from '../markets/create.ts';
import type { SourceEntry } from '../oracle/core.ts';

const log = makeLogger('e2e-oracle');
// Never inherit a real network's RPC or keys from the shell: this test is local only.
for (const k of Object.keys(process.env)) if (k.startsWith('CUBRA_')) delete process.env[k];
const portArg = process.argv.indexOf('--port');
const port = portArg >= 0 ? Number(process.argv[portArg + 1]) : 8791;
process.env.CUBRA_RPC_URL = `http://127.0.0.1:${port}`;
const net = getNetwork('local');
let failed = 0;
const check = (name: string, pass: boolean, detail = '') => {
  if (!pass) failed++;
  log.info(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`);
};

const all = await loadCurated();
const curated = all.slice(0, 4) as unknown as ((typeof all)[number] & SourceEntry)[];
/** What the mock API answers per source id; anything not set is still trading. */
const results = new Map<string, { outcomePrices: string; status: string }>();
const api = createServer((req, res) => {
  const id = req.url!.split('/').pop()!;
  const m = curated.find((c) => c.sourceId === id)!;
  const x = results.get(id);
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ id, question: m.sourceQuestion, outcomes: '["Yes", "No"]', outcomePrices: x?.outcomePrices ?? '["0.4", "0.6"]', closed: !!x, umaResolutionStatus: x?.status ?? null, umaResolutionStatuses: '[]' }));
});

function cli(script: string, args: string[]): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [join(SERVICES_DIR, 'node_modules', 'tsx', 'dist', 'cli.mjs'), script, ...args], {
      cwd: SERVICES_DIR,
      env: { ...process.env, CUBRA_POLYMARKET_API: `http://127.0.0.1:${(api.address() as AddressInfo).port}` },
    });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('close', (code) => resolve({ code: code!, out }));
  });
}
const oracle = (...a: string[]) => cli('oracle/index.ts', a);
const keeper = () => cli('keeper/index.ts', ['--once', '--max-tx', '2']);

await new Promise<void>((ok) => api.listen(0, '127.0.0.1', ok));
const node = await startNode(log, portOf(net.rpcUrl));
try {
  await deployLocal(log, net.rpcUrl);
  const publicClient = publicClientFor(net);
  const addrs = loadAddresses(net);
  const admin = localAccount(LOCAL_ROLES.admin);
  const now = (await publicClient.getBlock()).timestamp;
  await createImportedMarkets({ publicClient, walletClient: walletClientFor(net, admin), account: admin }, addrs.markets, curated, { closeTimeFor: (_, i) => now + (i < 2 ? 3600n : 864000n), log });
  for (const i of LOCAL_ROLES.bettors) await fundAccount(net, publicClient, addrs, localAccount(i), { mint: usdc(1000), shield: usdc(500), deposit: usdc(500) });
  await seedBets(net, publicClient, addrs, [0n], log);

  const market = (id: bigint) => publicClient.readContract({ address: addrs.markets, abi: marketsAbi, functionName: 'getMarket', args: [id] }) as Promise<any>;
  const states = async () => Promise.all([0n, 1n, 2n, 3n].map(async (i) => stateName(Number((await market(i)).state))));
  const nonce = () => publicClient.getTransactionCount({ address: localAccount(LOCAL_ROLES.oracle).address });

  await warp(net.rpcUrl, 3700); // markets 0 and 1 are past close; 2 and 3 are open
  results.set(curated[0].sourceId, { outcomePrices: '["1", "0"]', status: 'resolved' });
  results.set(curated[1].sourceId, { outcomePrices: '["0.5", "0.5"]', status: 'resolved' });
  results.set(curated[2].sourceId, { outcomePrices: '["0", "1"]', status: 'resolved' });

  let r = await oracle('--dry-run');
  check('dry run sends nothing', r.code === 0 && (await nonce()) === 0 && /would resolve Yes/.test(r.out) && /would closeNow and resolve No/.test(r.out), r.out.trim().split('\n').pop());
  r = await oracle();
  console.log(r.out);
  let s = await states();
  check('past close resolved, 50/50 skipped, early one closed and resolved, open one left', r.code === 0 && s.join() === 'Proposed,AwaitingOutcome,Proposed,Open', s.join());
  check('outcomes', (await market(0n)).outcome === true && (await market(2n)).outcome === false);
  const sent = await nonce();
  r = await oracle();
  check('second run is a no-op', r.code === 0 && sent === 3 && (await nonce()) === sent, `oracle sent ${await nonce()} tx`);
  r = await keeper();
  check('keeper waits for the challenge window', r.code === 0 && (await states()).join() === s.join(), `exit ${r.code}, ${(await states()).join()}`);
  if (r.code !== 0) console.log(r.out);

  await warp(net.rpcUrl, 16 * 60);
  let runs = 0;
  const position = (a: `0x${string}`) => publicClient.readContract({ address: addrs.markets, abi: marketsAbi, functionName: 'positionOf', args: [0n, a] });
  const allClaimed = async () => (await Promise.all(LOCAL_ROLES.bettors.map((i) => position(localAccount(i).address)))).every((p) => p[2]);
  const trace: string[] = [];
  while (runs < 20) {
    runs++;
    r = await keeper();
    if (r.code !== 0) console.log(r.out);
    const m = await market(0n);
    trace.push(`${stateName(Number(m.state))} ${m.settleDone}/${m.settleTotal}`);
    if (Number(m.state) === MarketState.Settled && Number((await market(2n)).state) === MarketState.Settled && (await allClaimed())) break;
  }
  log.info(`keeper invocations: ${trace.join(' | ')}`);
  s = await states();
  check('finalize, settle and claim all finish across keeper --once runs', s[0] === 'Settled' && s[2] === 'Settled' && (await allClaimed()), `${runs} runs, ${s.join()}`);
  check('the skipped market is untouched', s[1] === 'AwaitingOutcome');
} catch (e) {
  check('run', false, reason(e));
} finally {
  node.kill();
  api.close();
}
log.info(failed ? `${failed} check(s) FAILED` : 'all checks passed');
process.exitCode = failed ? 1 : 0;
