// Building blocks of the local stack (used by dev/stack.ts, dev/warp.ts and e2e/): start a Hardhat node with
// the fhevm plugin's cleartext stack, deploy the contracts' CubraLocal Ignition module, fund the Hardhat
// test accounts, seed markets, move chain time.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createWriteStream, existsSync, openSync, readFileSync, readdirSync, readlinkSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { formatUnits, parseUnits, type Account, type Address, type PublicClient } from 'viem';
import { MarketState, cTokenAbi, erc20Abi, marketsAbi, vaultAbi } from '../lib/abi.ts';
import {
  CONTRACTS_DIR,
  LOCAL_ROLES,
  REPO_DIR,
  localRunDir,
  SERVICES_DIR,
  getNetwork,
  localAccount,
  publicClientFor,
  sdkFor,
  walletClientFor,
  type Addresses,
  type Network,
} from '../lib/network.ts';
import { chainNow, makeLogger, send, sleep, type Logger, type Sender } from '../lib/tx.ts';

export const NODE_PORT = 8545;
export const IGNITION_MODULE = 'ignition/modules/CubraLocal.ts';
export const DEPLOYMENT_ID = 'cubra-dev';
/** Shorter community windows for local demos (addresses don't change: they depend on the deployer's nonce only). */
export const LOCAL_PARAMS = join(SERVICES_DIR, 'dev', 'local-params.json');
// The JS entry point, run with this Node: the node_modules/.bin shims can't be spawned on Windows.
const HARDHAT_BIN = join(CONTRACTS_DIR, 'node_modules', 'hardhat', 'dist', 'src', 'cli.js');

export const usdc = (n: number | string) => parseUnits(String(n), 6);
export const fmtUsdc = (v: bigint) => formatUnits(v, 6);

/** chainId served at `url`, or undefined if nothing answers. */
export async function rpcChainId(url: string): Promise<number | undefined> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }),
      signal: AbortSignal.timeout(1500),
    });
    const j = (await res.json()) as { result?: string };
    return j.result ? Number(j.result) : undefined;
  } catch {
    return undefined;
  }
}

export async function rpc<T = unknown>(url: string, method: string, params: unknown[] = []): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const j = (await res.json()) as { result?: T; error?: { message: string } };
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result as T;
}

/** Starts `hardhat node` from contracts/ (the plugin deploys the cleartext FHEVM stack at the preset addresses). */
export async function startNode(log: Logger, port = NODE_PORT, detach = false): Promise<ChildProcess> {
  if (!existsSync(HARDHAT_BIN)) throw new Error(`Hardhat is not installed in contracts/ (run npm install there first)`);
  const url = `http://127.0.0.1:${port}`;
  if ((await rpcChainId(url)) !== undefined) throw new Error(`something already answers on ${url}: not starting a second node there`);
  const runDir = localRunDir(port);
  await mkdir(runDir, { recursive: true });
  // The log file is the child's own stdout, so a detached node keeps logging after this process exits.
  const fd = openSync(join(runDir, 'node.log'), 'w');
  const child = spawn(process.execPath, [HARDHAT_BIN, 'node', '--network', 'hardhatMainnet', '--port', String(port)], {
    cwd: CONTRACTS_DIR,
    stdio: ['ignore', fd, fd],
    env: { ...process.env, FORCE_COLOR: '0' },
    detached: detach,
    windowsHide: true,
  });
  const t0 = Date.now();
  while (Date.now() - t0 < 180_000) {
    if (child.exitCode !== null) throw new Error(`hardhat node exited (${child.exitCode}); see ${relative(REPO_DIR, join(runDir, 'node.log'))}`);
    if ((await rpcChainId(url)) === 31337) {
      // Make sure the node answering is ours (someone else may have taken the port in the meantime).
      const listener = pidOnPort(port);
      if (listener !== undefined && !descendsFrom(listener, child.pid!)) {
        child.kill('SIGTERM');
        throw new Error(`another process (pid ${listener}) took ${url} while our node was starting; not using it`);
      }
      log.info(`hardhat node up on ${url} after ${((Date.now() - t0) / 1000).toFixed(1)} s (pid ${child.pid})`);
      return child;
    }
    await sleep(500);
  }
  child.kill('SIGTERM');
  throw new Error('hardhat node did not start within 180 s');
}

function run(cmd: string, args: string[], opts: { cwd: string; logFile: string; input?: string; env?: NodeJS.ProcessEnv }): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: opts.cwd, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, FORCE_COLOR: '0', ...opts.env } });
    let buf = '';
    const out = createWriteStream(opts.logFile);
    child.stdout!.on('data', (d) => {
      buf += d;
      out.write(d);
    });
    child.stderr!.on('data', (d) => {
      buf += d;
      out.write(d);
    });
    if (opts.input) child.stdin!.write(opts.input);
    child.stdin!.end();
    child.on('error', reject);
    child.on('close', (code) => {
      out.end();
      if (code === 0) resolve(buf);
      else reject(new Error(`${args.join(' ')} exited with ${code}; see ${relative(REPO_DIR, opts.logFile)}\n${buf.split('\n').slice(-15).join('\n')}`));
    });
  });
}

/**
 * Deploys the contracts agent's CubraLocal Ignition module to the local node and records the addresses in
 * dev/.run/<port>/deployments.31337.json (what every local service on that port reads first). Ignition keeps its own journal in
 * contracts/ignition/deployments/cubra-dev-<port>/ (git-ignored); --reset because each stack run is a fresh chain.
 */
/** The port of a local RPC URL (default 8545). */
export const portOf = (url: string) => Number(new URL(url).port || NODE_PORT);

/**
 * Deploys CubraLocal onto the node at `rpcUrl` (Hardhat's `localhost` network, pointed there with
 * CUBRA_LOCAL_RPC_URL). Refuses a node whose account #0 has already sent transactions: that node isn't one we
 * just started (or it has been used), and the addresses would not match contracts/exports.
 */
export async function deployLocal(log: Logger, rpcUrl: string, opts: { allowUsedChain?: boolean } = {}): Promise<Record<string, Address>> {
  if (!existsSync(join(CONTRACTS_DIR, IGNITION_MODULE)))
    throw new Error(`contracts/${IGNITION_MODULE} not found: the contracts agent has not published the local deploy module yet`);
  const nonce = Number(await rpc<string>(rpcUrl, 'eth_getTransactionCount', [localAccount(0).address, 'latest']));
  if (nonce > 0) {
    const msg = `the node on ${rpcUrl} is not fresh: account #0 has already sent ${nonce} transaction(s)`;
    if (!opts.allowUsedChain) throw new Error(`${msg}, so it is not a node this stack just started. Not deploying onto it: restart it fresh, or pass --reuse.`);
    log.warn(`${msg}; deploying anyway (--reuse). Addresses will differ from contracts/exports, which the app reads.`);
  }
  const runDir = localRunDir(portOf(rpcUrl));
  await mkdir(runDir, { recursive: true });
  const t0 = Date.now();
  const deploymentId = `${DEPLOYMENT_ID}-${portOf(rpcUrl)}`;
  const args = ['ignition', 'deploy', IGNITION_MODULE, '--network', 'localhost', '--deployment-id', deploymentId, '--reset'];
  if (existsSync(LOCAL_PARAMS)) args.push('--parameters', LOCAL_PARAMS);
  await run(process.execPath, [HARDHAT_BIN, ...args], {
    cwd: CONTRACTS_DIR,
    logFile: join(runDir, 'deploy.log'),
    input: 'y\n',
    env: { HARDHAT_IGNITION_CONFIRM_DEPLOYMENT: 'false', HARDHAT_IGNITION_CONFIRM_RESET: 'false', CUBRA_LOCAL_RPC_URL: rpcUrl },
  });
  const file = join(CONTRACTS_DIR, 'ignition', 'deployments', deploymentId, 'deployed_addresses.json');
  const deployed = JSON.parse(readFileSync(file, 'utf8')) as Record<string, Address>;
  const record = { chainId: 31337, rpcUrl, deployedAt: new Date().toISOString(), module: IGNITION_MODULE, deploymentId, contracts: deployed };
  await writeFile(join(runDir, 'deployments.31337.json'), JSON.stringify(record, null, 2) + '\n');
  log.info(`deployed ${Object.keys(deployed).length} contracts in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  return deployed;
}

export interface Funding {
  /** Plain test USDC minted to each account. */
  mint: bigint;
  /** Of that, shielded into cUSDC. */
  shield: bigint;
  /** Of the cUSDC, deposited into the Cubra vault (0 to skip). */
  deposit: bigint;
}

/** Mint USDCMock, shield to cUSDC (SDK WrappedToken.shield) and deposit into the vault (SDK confidentialTransferAndCall). */
export async function fundAccount(net: Network, publicClient: PublicClient, addrs: Addresses, account: Account, f: Funding): Promise<void> {
  const walletClient = walletClientFor(net, account);
  const s: Sender = { publicClient, walletClient, account };
  await send(s, { address: addrs.USDC, abi: erc20Abi, functionName: 'mint', args: [account.address, f.mint] });
  if (f.shield === 0n) return;
  const sdk = await sdkFor(net, publicClient, walletClient);
  try {
    await sdk.createWrappedToken(addrs.cUSDC).shield(f.shield);
    if (f.deposit > 0n) await sdk.createToken(addrs.cUSDC).confidentialTransferAndCall(addrs.vault, f.deposit, '0x', { skipBalanceCheck: true });
  } finally {
    sdk.terminate();
  }
}

/** Adds `seconds` to chain time and mines a block. */
export async function warp(rpcUrl: string, seconds: number | bigint): Promise<void> {
  await rpc(rpcUrl, 'evm_increaseTime', [Number(seconds)]);
  await rpc(rpcUrl, 'evm_mine', []);
}

/** Sets the next block's timestamp to `t` (if in the future) and mines it. */
export async function warpTo(rpcUrl: string, publicClient: PublicClient, t: bigint): Promise<bigint> {
  const now = await chainNow(publicClient);
  if (t > now) {
    await rpc(rpcUrl, 'evm_setNextBlockTimestamp', [Number(t)]);
    await rpc(rpcUrl, 'evm_mine', []);
  }
  return chainNow(publicClient);
}

export const COMMUNITY_SEEDS = [
  {
    question: 'Will it rain in Lagos on January 1, 2027?',
    category: 'Science',
    criteria: 'Yes if a national or major weather service reports measurable rain (0.1 mm or more) at Lagos airport on Jan 1, 2027, local time.',
    closeInHours: 2,
  },
  {
    question: 'Will BNB trade above $1,000 at 12:00 UTC on January 15, 2027?',
    category: 'Crypto',
    criteria: 'Yes if the Binance BNB/USDT one-minute candle that closes at 12:00 UTC on Jan 15, 2027 closes above $1,000.',
    closeInHours: 26,
  },
  {
    question: 'Will Apple announce a foldable iPhone before April 1, 2027?',
    category: 'Tech',
    criteria: 'Yes if Apple officially announces a foldable iPhone (press release or Apple event) before Apr 1, 2027, 00:00 UTC.',
    closeInHours: 72,
  },
];

/** Creates the demo community markets from `creator` (approves the USDCMock bond first). Skips any already there. */
export async function seedCommunity(net: Network, publicClient: PublicClient, addrs: Addresses, creator: Account, log: Logger) {
  const s: Sender = { publicClient, walletClient: walletClientFor(net, creator), account: creator };
  // The creator pays the bond and backs the market's liquidity themselves.
  const bond =
    ((await publicClient.readContract({ address: addrs.markets, abi: marketsAbi, functionName: 'creatorBond' })) as bigint) +
    ((await publicClient.readContract({ address: addrs.markets, abi: marketsAbi, functionName: 'marketLiquidity' })) as bigint);
  const have = new Set<string>();
  const count = (await publicClient.readContract({ address: addrs.markets, abi: marketsAbi, functionName: 'marketCount' })) as bigint;
  for (let off = 0n; off < count; off += 50n)
    for (const v of (await publicClient.readContract({ address: addrs.markets, abi: marketsAbi, functionName: 'getMarkets', args: [off, 50n] })) as any[])
      have.add(v.question);
  const now = await chainNow(publicClient);
  const ids: bigint[] = [];
  for (const c of COMMUNITY_SEEDS) {
    if (have.has(c.question)) continue;
    if (bond > 0n) {
      await send(s, { address: addrs.USDC, abi: erc20Abi, functionName: 'mint', args: [creator.address, bond] });
      await send(s, { address: addrs.USDC, abi: erc20Abi, functionName: 'approve', args: [addrs.markets, bond] });
    }
    await send(s, {
      address: addrs.markets,
      abi: marketsAbi,
      functionName: 'createCommunity',
      args: [c.question, c.category, now + BigInt(c.closeInHours * 3600), c.criteria],
    });
    const id = ((await publicClient.readContract({ address: addrs.markets, abi: marketsAbi, functionName: 'marketCount' })) as bigint) - 1n;
    ids.push(id);
    log.info(`created community #${id} [${c.category}] ${c.question} (bond ${fmtUsdc(bond)} USDCMock)`);
  }
  return ids;
}

/**
 * Local close times: the earliest curated close moves to now + 20 min and the others keep their real distance
 * from it, compressed (never stretched) so the last closes within 14 days. Order kept.
 */
export function localCloseTimes(curated: { closeTime: number }[], now: bigint): bigint[] {
  if (curated.length === 0) return [];
  const min = Math.min(...curated.map((m) => m.closeTime));
  const max = Math.max(...curated.map((m) => m.closeTime));
  const first = 20 * 60;
  const span = 14 * 24 * 3600 - first;
  const scale = max - min > span ? span / (max - min) : 1;
  return curated.map((m) => now + BigInt(first + Math.round((m.closeTime - min) * scale)));
}

/**
 * Demo bets so the app has live positions to show: on each market in `ids`, the six local bettors bet (3 per side), mostly hidden, one public bet per market. Amounts are fixed per (market, bettor), so a
 * rerun gives the same picture. Each bettor encrypts with their own SDK instance, as in the app.
 */
export async function seedBets(net: Network, publicClient: PublicClient, addrs: Addresses, ids: bigint[], log: Logger): Promise<number> {
  const bettors = LOCAL_ROLES.bettors.map((i) => localAccount(i));
  const sdks = await Promise.all(bettors.map((a) => sdkFor(net, publicClient, walletClientFor(net, a))));
  let n = 0;
  await rpc(net.rpcUrl, 'evm_mine', []); // bets open from the block after a market's creation (CubraTooEarly)
  try {
    for (const id of ids) {
      for (const [k, account] of bettors.entries()) {
        const s: Sender = { publicClient, walletClient: walletClientFor(net, account), account };
        const isYes = (k + Number(id)) % 2 === 0;
        const amount = usdc(5 + ((Number(id) * 7 + k * 13) % 40));
        const hidden = k !== Number(id) % bettors.length;
        const enc = hidden
          ? await sdks[k].encrypt({ values: [{ type: 'ebool', value: isYes }, { type: 'euint64', value: amount }], contractAddress: addrs.markets, userAddress: account.address })
          : await sdks[k].encrypt({ values: [{ type: 'euint64', value: amount }], contractAddress: addrs.markets, userAddress: account.address });
        if (hidden) await send(s, { address: addrs.markets, abi: marketsAbi, functionName: 'betHidden', args: [id, enc.encryptedValues[0], enc.encryptedValues[1], enc.inputProof] });
        else await send(s, { address: addrs.markets, abi: marketsAbi, functionName: 'betPublic', args: [id, isYes, enc.encryptedValues[0], enc.inputProof] });
        n++;
      }
    }
  } finally {
    for (const sdk of sdks) sdk.terminate();
  }
  log.info(`placed ${n} demo bets on market(s) ${ids.map(String).join(', ')} from accounts #${LOCAL_ROLES.bettors.join(', #')} (one batch each, one public)`);
  return n;
}

const groupAlive = (pid: number) => {
  try {
    process.kill(-pid, 0);
    return true;
  } catch {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  }
};
const signal = (pid: number, sig: NodeJS.Signals) => {
  if (process.platform === 'win32') {
    // No process groups on Windows: end this PID and its children (by PID, never by image name).
    spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    return;
  }
  try {
    process.kill(-pid, sig); // the whole process group (npm/tsx wrappers and their node children)
  } catch {
    try {
      process.kill(pid, sig);
    } catch {}
  }
};

/**
 * Stops a child started in its own process group (detached): SIGTERM to the group, wait up to `graceMs`,
 * then SIGKILL whatever is left. Returns what happened. Never touches a process outside that group.
 */
export async function stopGroup(pid: number | undefined, graceMs = 6000): Promise<'stopped' | 'killed' | 'not running'> {
  if (!pid || !groupAlive(pid)) return 'not running';
  signal(pid, 'SIGTERM');
  for (let t = 0; t < graceMs; t += 100) {
    if (!groupAlive(pid)) return 'stopped';
    await sleep(100);
  }
  signal(pid, 'SIGKILL');
  for (let t = 0; t < 2000 && groupAlive(pid); t += 100) await sleep(100);
  return 'killed';
}

/** True if the node answering on `rpcUrl` is the one `npm run dev:stack` started (dev/.run/<port>/stack.json, pid alive). */
export function isOurStackNode(rpcUrl: string): boolean {
  try {
    const st = JSON.parse(readFileSync(join(localRunDir(portOf(rpcUrl)), 'stack.json'), 'utf8')) as { rpcUrl: string; pids: Record<string, number> };
    if (st.rpcUrl !== rpcUrl || !st.pids.node) return false;
    process.kill(st.pids.node, 0);
    return true;
  } catch {
    return false;
  }
}

/** Whether `pid` is `ancestor` or one of its descendants (Linux /proc; true when it can't tell). */
export function descendsFrom(pid: number, ancestor: number): boolean {
  try {
    for (let p = pid, i = 0; p > 1 && i < 64; i++) {
      if (p === ancestor) return true;
      const stat = readFileSync(`/proc/${p}/stat`, 'utf8');
      p = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]); // field 4: ppid
    }
    return false;
  } catch {
    return true;
  }
}

/** The pid listening on a TCP port, if /proc shows it (Linux only; for clearer messages, never to stop it). */
export function pidOnPort(port: number): number | undefined {
  try {
    const hex = port.toString(16).toUpperCase().padStart(4, '0');
    const inodes = new Set<string>();
    for (const f of ['/proc/net/tcp', '/proc/net/tcp6'].filter((x) => existsSync(x)))
      for (const line of readFileSync(f, 'utf8').split('\n').slice(1)) {
        const c = line.trim().split(/\s+/);
        if (c[1]?.endsWith(`:${hex}`) && c[3] === '0A') inodes.add(c[9]);
      }
    for (const pid of readdirSync('/proc').filter((d) => /^\d+$/.test(d)))
      try {
        for (const fd of readdirSync(`/proc/${pid}/fd`)) {
          const l = readlinkSync(`/proc/${pid}/fd/${fd}`);
          const m = /^socket:\[(\d+)\]$/.exec(l);
          if (m && inodes.has(m[1])) return Number(pid);
        }
      } catch {}
  } catch {}
  return undefined;
}

/** Imported markets: the oracle proposes each outcome, the challenge window passes unchallenged, then finalize. */
export async function resolveImported(rpcUrl: string, publicClient: PublicClient, oracle: Sender, markets: Address, ids: readonly bigint[], outcome: boolean): Promise<void> {
  for (const id of ids) await send(oracle, { address: markets, abi: marketsAbi, functionName: 'resolve', args: [id, outcome] });
  let until = 0n;
  for (const id of ids) {
    const d = (await publicClient.readContract({ address: markets, abi: marketsAbi, functionName: 'deadlines', args: [id] })) as readonly [bigint, bigint, bigint];
    if (d[1] > until) until = d[1];
  }
  await warpTo(rpcUrl, publicClient, until + 1n);
  for (const id of ids) {
    const m = (await publicClient.readContract({ address: markets, abi: marketsAbi, functionName: 'getMarket', args: [id] })) as { state: number };
    if (Number(m.state) !== MarketState.Proposed) continue; // a running keeper finalized it first
    try {
      await send(oracle, { address: markets, abi: marketsAbi, functionName: 'finalize', args: [id] });
    } catch (e) {
      const now = (await publicClient.readContract({ address: markets, abi: marketsAbi, functionName: 'getMarket', args: [id] })) as { state: number };
      if (Number(now.state) === MarketState.Proposed) throw e;
    }
  }
}

export const localLog = (tag = 'dev') => makeLogger(tag);
export { getNetwork, localAccount, publicClientFor, vaultAbi, cTokenAbi };
