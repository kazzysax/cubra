// Phase 2 PoC (FINDINGS P2-02): the app hands its RPC provider the wallet <-> profile link in one HTTP request.
// LOCAL node only. Run after linkage.mts on the same node (it reuses that stack's addresses):
//
//   cd services && npx tsx ../review/challenge/phase2/rpc-batch.mts --port 8600
//
// It starts a logging pass-through proxy on port+1 (what an RPC operator sees), builds a wagmi config exactly like
// app/src/chain/wagmi.ts (http(RPC, { batch: true })), and runs the queryFn of useBalances()
// (app/src/data/hooks.ts:186-197, mounted by Wallet.tsx and Ticket.tsx, refetched every 10 s): the wallet's USDC and
// cUSDC balances and the PROFILE's vault balance in one Promise.all. Exit 0 when a single HTTP body names both.
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import type { Address } from 'viem';
import { getNetwork, localAccount } from '../../../services/lib/network.ts';
import { PROFILE_MESSAGE, profileAccount, profileKeyFromSignature } from '../../../services/lib/profile.ts';

const appDir = new URL('../../../app/', import.meta.url);
const wagmi = await import(pathToFileURL(new URL('node_modules/wagmi/dist/esm/exports/index.js', appDir).pathname).href);
const actions = await import(pathToFileURL(new URL('node_modules/wagmi/dist/esm/exports/actions.js', appDir).pathname).href);
const { parseAbi } = createRequire(new URL('package.json', appDir))('viem') as typeof import('viem');

const net = getNetwork('local');
const upstream = net.rpcUrl;
const port = Number(new URL(upstream).port) + 1;
const seen: string[] = [];
const server = createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const body = Buffer.concat(chunks).toString();
  seen.push(body);
  const r = await fetch(upstream, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
  res.writeHead(r.status, { 'content-type': 'application/json' });
  res.end(await r.text());
});
await new Promise<void>((ok) => server.listen(port, '127.0.0.1', ok));

const chain = { ...net.chain, rpcUrls: { default: { http: [`http://127.0.0.1:${port}`] } } };
const config = wagmi.createConfig({ chains: [chain], transports: { [chain.id]: wagmi.http(`http://127.0.0.1:${port}`, { batch: true }) } });

// The linkage.mts stack (deterministic addresses: account #0's first deploys on a fresh node).
const USDC = '0x5FbDB2315678afecb367f032d93F642f64180aa3' as Address;
const CUSDC = '0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512' as Address;
const VAULT = '0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0' as Address;
const W = localAccount(2);
const P = profileAccount(profileKeyFromSignature(await W.signMessage({ message: PROFILE_MESSAGE }))).address;

// app/src/data/hooks.ts useBalances() queryFn, with app/src/chain/reads.ts usdcBalance / cusdcBalance / vaultBalance
const a = W.address;
await Promise.all([
  actions.readContract(config, { address: USDC, abi: parseAbi(['function balanceOf(address) view returns (uint256)']), functionName: 'balanceOf', args: [a] }),
  actions.readContract(config, { address: CUSDC, abi: parseAbi(['function confidentialBalanceOf(address) view returns (bytes32)']), functionName: 'confidentialBalanceOf', args: [a] }),
  actions.readContract(config, { address: VAULT, abi: parseAbi(['function balanceOf(address) view returns (bytes32)']), functionName: 'balanceOf', args: [P] }),
]);
server.close();

const has = (body: string, x: Address) => body.toLowerCase().includes(x.slice(2).toLowerCase());
const both = seen.filter((b) => has(b, W.address) && has(b, P));
console.log(`RPC operator saw ${seen.length} HTTP request(s); ${both.length} of them name wallet ${W.address} and its profile ${P} together`);
if (both[0]) console.log(both[0].length > 900 ? `${both[0].slice(0, 900)}…` : both[0]);
process.exit(both.length ? 0 : 1);
