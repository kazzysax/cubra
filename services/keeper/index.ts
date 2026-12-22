// Cubra keeper: runs the public, permissionless steps that move markets along (see core.ts).
//
//   npm run keeper                          # local node (chain 31337), every 2 s
//   npm run keeper -- --network bscTestnet  # BSC testnet (chain 97), every 15 s
//   npm run keeper:once                     # one pass, then exit (exit code 1 if any step failed)
//
// Options: --interval <seconds>, --no-housekeeping, --verbose, and per-pass limits (challenger L-04):
//   --max-tx <n> (default 100 local, 25 testnet), --max-decrypts <n> (20 / 5), --max-empty <n> (2 / 1: minimum
//   checks of markets with no bets), --from-block <n> (where to start reading Bet events; CUBRA_FROM_BLOCK).
// Order of work in a pass: settlement, finishing checks, housekeeping, then checks of closed markets with bets
// (imported before community, more bettors first), then a few markets with no bets. See core.ts.
//
// Several keepers at once are HARMLESS by design: every step is guarded by the contract's state machine
// (requestMinimumCheck only while Open, finalizeMinimumCheck only once for the stored handle, settleStep
// advances a counter, finalize moves the state on), and each transaction is simulated before it is sent.
// A keeper that loses a race sees the new state, logs it at debug level and carries on; the worst case is
// one reverted transaction's gas. What would NOT be harmless is two keepers sharing ONE key (nonce clashes),
// so that is made IMPOSSIBLE on one machine: a lock file per chain and keeper address
// (dev/.run/<port>/keeper-<address>.lock locally, dev/.run/chain-<id>/keeper-<address>.lock on a real chain).
// Different keys need no coordination at all.
// Keys: local uses Hardhat test account #9. Testnet needs CUBRA_KEEPER_KEY_FILE (a file outside the repo
// holding one 0x key) or CUBRA_KEEPER_PRIVATE_KEY. The key is never logged. The keeper needs gas only:
// it holds no decryption rights and no funds in Cubra.
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { formatEther } from 'viem';
import { getNetwork, loadAddresses, publicClientFor, roleAccount, sdkFor, walletClientFor, LOCAL_ROLES, runDirFor } from '../lib/network.ts';
import { makeLogger, reason, setLogLevel, sleep } from '../lib/tx.ts';
import { Keeper } from './core.ts';
import { BetIndex, logsClientFor } from '../lib/bets.ts';

const argv = process.argv.slice(2);
const flag = (f: string) => argv.includes(f);
const opt = (f: string) => (argv.indexOf(f) >= 0 ? argv[argv.indexOf(f) + 1] : undefined);

/** One keeper per (chain, key) on this machine: a second one with the same key would clash on nonces. */
function takeLock(runDir: string, chainId: number, address: string) {
  mkdirSync(runDir, { recursive: true });
  const file = join(runDir, `keeper-${address.toLowerCase()}.lock`);
  if (existsSync(file)) {
    const pid = Number(readFileSync(file, 'utf8').trim());
    let alive = false;
    try {
      if (pid && pid !== process.pid) {
        process.kill(pid, 0);
        alive = true;
      }
    } catch {}
    if (alive)
      throw new Error(`another keeper with key ${address} is already running on chain ${chainId} (pid ${pid}); two keepers with one key would clash on nonces. Stop it, or give this one its own key (any number of keepers with different keys is fine).`);
  }
  writeFileSync(file, String(process.pid));
  process.on('exit', () => {
    try {
      if (readFileSync(file, 'utf8').trim() === String(process.pid)) unlinkSync(file);
    } catch {}
  });
}

async function main() {
  if (flag('--verbose')) setLogLevel('debug');
  const log = makeLogger('keeper');
  const net = getNetwork();
  const addrs = loadAddresses(net);
  const account = roleAccount(net, 'CUBRA_KEEPER', LOCAL_ROLES.keeper);
  const publicClient = publicClientFor(net);
  const walletClient = walletClientFor(net, account);
  const chainId = await publicClient.getChainId();
  if (chainId !== net.chainId) throw new Error(`RPC ${net.rpcUrl} is chain ${chainId}, expected ${net.chainId}`);
  takeLock(runDirFor(net), chainId, account.address); // per local port, or per real chain
  const sdk = await sdkFor(net, publicClient, walletClient);
  // Which markets have bets, from public Bet events (skips spam markets with none). On an RPC without logs
  // (public BSC testnet) bet counts are unknown: set CUBRA_LOGS_RPC_URL to an RPC that serves them.
  const fromBlock = BigInt(opt('--from-block') ?? process.env.CUBRA_FROM_BLOCK ?? '0');
  const bets = new BetIndex(logsClientFor(net, publicClient), addrs.markets, fromBlock);
  const local = net.name === 'local';
  const num = (f: string, d: number) => {
    const v = Number(opt(f) ?? d);
    if (!Number.isFinite(v) || v < 0) throw new Error(`${f} needs a number`);
    return v;
  };
  const keeper = new Keeper({
    markets: addrs.markets,
    sender: { publicClient, walletClient, account },
    sdk,
    log,
    housekeeping: !flag('--no-housekeeping'),
    bets,
    maxTxPerPass: num('--max-tx', local ? 100 : 25),
    maxDecryptsPerPass: num('--max-decrypts', local ? 20 : 5),
    maxEmptyChecksPerPass: num('--max-empty', local ? 2 : 1),
  });

  const bal = await publicClient.getBalance({ address: account.address });
  log.info(`network ${net.name} (chain ${net.chainId}) at ${net.rpcUrl}, markets ${addrs.markets} (addresses from ${addrs.source})`);
  log.info(`keeper ${account.address}, gas balance ${formatEther(bal)}`);
  if (bal === 0n) log.warn('keeper has no gas: transactions will fail');
  if (!(await bets.refresh())) log.warn(`no logs from this RPC (${bets.why}): bet counts unknown, so markets without bets can't be skipped; set CUBRA_LOGS_RPC_URL to an RPC that serves eth_getLogs`);

  if (flag('--once')) {
    const r = await keeper.pass();
    log.info(`pass done: ${r.markets} market(s), ${r.actions.length} action(s), ${r.errors.length} error(s)`);
    sdk.terminate();
    process.exit(r.errors.length ? 1 : 0);
  }

  const interval = Number(opt('--interval') ?? net.pollSeconds) * 1000;
  // Stop between passes; if a pass is stuck (say the node went away mid-pass), exit anyway after 5 s.
  // Leaving a step half-done is safe: every step is a single transaction and the next keeper redoes the pass.
  let stopping = false;
  const stop = () => {
    if (stopping) process.exit(0);
    stopping = true;
    log.info('stopping (at the end of this pass, or in 5 s at the latest)');
    setTimeout(() => {
      sdk.terminate();
      process.exit(0);
    }, 5000).unref();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  log.info(`polling every ${interval / 1000} s`);
  while (!stopping) {
    try {
      const r = await keeper.pass();
      if (r.actions.length || r.errors.length)
        log.info(`pass: ${r.markets} market(s), ${r.actions.length} action(s), ${r.errors.length} error(s)`);
    } catch (e) {
      log.error(`pass failed: ${reason(e)}`); // RPC hiccup: try again next interval
    }
    for (let t = 0; t < interval && !stopping; t += 250) await sleep(250);
  }
  sdk.terminate();
  process.exit(0);
}

main().catch((e) => {
  console.error(`keeper: ${reason(e)}`);
  process.exit(1);
});
