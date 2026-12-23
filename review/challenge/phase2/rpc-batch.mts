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
import { openProfileTypedData, profileAccount, profileKeyFromSignature } from '../../../services/lib/profile.ts';

const appDir = new URL('../../../app/', import.meta.url);
const wagmi = await import(pathToFileURL(new URL('node_modules/wagmi/dist/esm/exports/index.js', appDir).pathname).href);
const actions = await import(pathToFileURL(new URL('node_modules/wagmi/dist/esm/exports/actions.js', appDir).pathname).href);
const { parseAbi, createPublicClient, http } = createRequire(new URL('package.json', appDir))('viem') as typeof import('viem');

const net = getNetwork('local');
const upstream = net.rpcUrl;
const port = Number(new URL(upstream).port) + 1;
const seen: string[] = [];
const seenP: string[] = [];
const mk = (log: string[]) => createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const body = Buffer.concat(chunks).toString();
  log.push(body);
  const r = await fetch(upstream, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
  res.writeHead(r.status, { 'content-type': 'application/json' });
  res.end(await r.text());
});
const serverP = mk(seenP);
await new Promise<void>((ok) => serverP.listen(port + 1, '127.0.0.1', ok));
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
const P = profileAccount(await profileKeyFromSignature(await W.signTypedData(openProfileTypedData(31337, VAULT)), { wallet: W.address, chainId: 31337, vault: VAULT })).address;

const a = W.address;
const usdcAbi = parseAbi(['function balanceOf(address) view returns (uint256)']);
const cAbi = parseAbi(['function confidentialBalanceOf(address) view returns (bytes32)']);
// OLD pattern (49a15f0 useBalances): all three on wagmi's batched transport. Control: must link.
await Promise.all([
  actions.readContract(config, { address: USDC, abi: usdcAbi, functionName: 'balanceOf', args: [a] }),
  actions.readContract(config, { address: CUSDC, abi: cAbi, functionName: 'confidentialBalanceOf', args: [a] }),
  actions.readContract(config, { address: VAULT, abi: usdcAbi, functionName: 'balanceOf', args: [P] }),
]);
const oldN = seen.length;
// NEW pattern (f97b632 hooks.ts:187-203 + chain/profileRpc.ts): wallet reads on wagmi; the profile's read on its own
// viem client (http(PROFILE_RPC, { batch: false }), multicall off) after 400-2000 ms.
const pClient = createPublicClient({ chain, transport: http(`http://127.0.0.1:${port + 1}`, { batch: false }), batch: { multicall: false } });
const t0 = Date.now();
await Promise.all([
  actions.readContract(config, { address: USDC, abi: usdcAbi, functionName: 'balanceOf', args: [a] }),
  actions.readContract(config, { address: CUSDC, abi: cAbi, functionName: 'confidentialBalanceOf', args: [a] }),
  new Promise((r) => setTimeout(r, 400 + Math.random() * 1600)).then(() => pClient.readContract({ address: VAULT, abi: usdcAbi, functionName: 'balanceOf', args: [P] })),
]);
const dt = Date.now() - t0;
server.close();
serverP.close();
const has = (body: string, x: Address) => body.toLowerCase().includes(x.slice(2).toLowerCase());
const oldBoth = seen.slice(0, oldN).filter((b) => has(b, W.address) && has(b, P)).length;
const newW = seen.slice(oldN), all = [...newW, ...seenP];
const newBoth = all.filter((b) => has(b, W.address) && has(b, P)).length;
console.log(`old pattern: ${oldN} request(s), ${oldBoth} name wallet and profile together`);
console.log(`new pattern: wallet host got ${newW.length} request(s) (profile named: ${newW.some((b) => has(b, P))}); profile host got ${seenP.length} (wallet named: ${seenP.some((b) => has(b, W.address))}); ${newBoth} request(s) name both; the two hosts saw them ${dt} ms apart, from one IP`);
process.exit(oldBoth > 0 && newBoth === 0 ? 0 : 1);
