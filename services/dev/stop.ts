// Stops a local stack started by `npm run dev:stack` (pids recorded in dev/.run/<port>/stack.json): app,
// relayer, keeper, then node. Each runs in its own process group: SIGTERM, a few seconds' grace, then SIGKILL. Then it
// checks that nothing answers on that port any more.
//   npm run dev:stop                  # the stack on 8545
//   npm run dev:stop -- --port 8547   # the stack on another port
//   npm run dev:stop -- --all         # every stack recorded under dev/.run/
import { existsSync, readdirSync, readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { getNetwork, localRunDir, RUN_ROOT } from '../lib/network.ts';
import { portOf, rpcChainId, stopGroup } from './local.ts';

async function stopOne(port: number): Promise<boolean> {
  const file = join(localRunDir(port), 'stack.json');
  let rpcUrl = `http://127.0.0.1:${port}`;
  if (!existsSync(file)) console.log(`No stack record for port ${port} (dev/.run/${port}/stack.json): nothing of the stack to stop.`);
  else {
    const rec = JSON.parse(readFileSync(file, 'utf8')) as { rpcUrl?: string; pids: Record<string, number> };
    rpcUrl = rec.rpcUrl ?? rpcUrl;
    for (const name of ['app', 'relayer', 'keeper', 'node'].filter((n) => n in rec.pids)) console.log(`${name} (pid ${rec.pids[name]}): ${await stopGroup(rec.pids[name])}`);
    unlinkSync(file);
  }
  const still = await rpcChainId(rpcUrl);
  if (still !== undefined) {
    console.log(`Something still answers on ${rpcUrl} (chain ${still}) that this stack did not start; left alone.`);
    return false;
  }
  console.log(`${rpcUrl} is free`);
  return true;
}

const ports = process.argv.includes('--all')
  ? (existsSync(RUN_ROOT) ? readdirSync(RUN_ROOT) : []).filter((d) => /^\d+$/.test(d) && existsSync(join(RUN_ROOT, d, 'stack.json'))).map(Number)
  : [portOf(getNetwork('local').rpcUrl)];
if (ports.length === 0) console.log('No stack records under dev/.run/: nothing to stop.');
let ok = true;
for (const p of ports) ok = (await stopOne(p)) && ok;
process.exit(ok ? 0 : 1);
