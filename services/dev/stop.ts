// Stops the local stack started by `npm run dev:stack` (pids recorded in dev/.run/stack.json): app, keeper,
// then node. Each runs in its own process group: SIGTERM, a few seconds' grace, then SIGKILL. Then it checks
// that nothing answers on 8545 any more.
//   npm run dev:stop
import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { RUN_DIR } from '../lib/network.ts';
import { NODE_PORT, rpcChainId, stopGroup } from './local.ts';

const file = join(RUN_DIR, 'stack.json');
let rpcUrl = `http://127.0.0.1:${NODE_PORT}`;
if (!existsSync(file)) console.log('No stack record (dev/.run/stack.json): nothing of the stack to stop.');
else {
  const rec = JSON.parse(readFileSync(file, 'utf8')) as { rpcUrl: string; pids: Record<string, number> };
  const { pids } = rec;
  rpcUrl = rec.rpcUrl ?? rpcUrl;
  for (const name of ['app', 'keeper', 'node'].filter((n) => n in pids)) console.log(`${name} (pid ${pids[name]}): ${await stopGroup(pids[name])}`);
  unlinkSync(file);
}
const still = await rpcChainId(rpcUrl);
if (still !== undefined) {
  console.log(`Something still answers on ${rpcUrl} (chain ${still}) that this stack did not start; left alone.`);
  process.exit(1);
}
console.log(`${rpcUrl} is free`);
