// Cubra relayer (Phase 2): pays gas so profiles never get BNB from the user's wallet, pays out closed withdrawal
// rounds (finalizing USDC unwraps), and closes closable rounds. See README.md for the no-logs policy.
//
//   npm run relayer                                  # local node 8545, listens on 127.0.0.1:8590
//   npm run relayer -- --network bscTestnet          # BSC testnet (chain 97)
//   Options: --listen <port>  --host <addr>  --port <rpc port> (local node on another port)  --verbose
//
// Key: local uses Hardhat test account #14. Testnet needs CUBRA_RELAYER_KEY_FILE (a file outside the repo
// holding one 0x key) or CUBRA_RELAYER_PRIVATE_KEY, for example from the Hardhat keystore:
//   CUBRA_RELAYER_PRIVATE_KEY="$(cd ../contracts && npx hardhat keystore get CUBRA_RELAYER_KEY)" npm run relayer -- --network bscTestnet
// A hot key with test BNB only. It is never printed or logged.
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { formatEther, type Address } from 'viem';
import type { ZamaSDK } from '@zama-fhe/sdk';
import { LOCAL_ROLES, checkDeployed, getNetwork, loadAddresses, publicClientFor, roleAccount, runDirFor, sdkFor, walletClientFor } from '../lib/network.ts';
import { closePolicy, vaultHasRounds } from '../lib/rounds.ts';
import { makeLogger, reason, setLogLevel } from '../lib/tx.ts';
import { relayerConfig } from './config.ts';
import { Relayer } from './core.ts';
import { listen, relayerServer } from './server.ts';

const argv = process.argv.slice(2);
const opt = (f: string) => (argv.indexOf(f) >= 0 ? argv[argv.indexOf(f) + 1] : undefined);

/** One relayer per (chain, key) on this machine: two with one key would clash on nonces (as for the keeper). */
function takeLock(runDir: string, address: string) {
  mkdirSync(runDir, { recursive: true });
  const file = join(runDir, `relayer-${address.toLowerCase()}.lock`);
  if (existsSync(file)) {
    const pid = Number(readFileSync(file, 'utf8').trim());
    let alive = false;
    try {
      if (pid && pid !== process.pid) {
        process.kill(pid, 0);
        alive = true;
      }
    } catch {}
    if (alive) throw new Error(`another relayer with key ${address} is already running on this chain (pid ${pid}); two with one key would clash on nonces`);
  }
  writeFileSync(file, String(process.pid));
  process.on('exit', () => {
    try {
      if (readFileSync(file, 'utf8').trim() === String(process.pid)) unlinkSync(file);
    } catch {}
  });
}

async function main() {
  if (argv.includes('--verbose')) setLogLevel('debug');
  const log = makeLogger('relayer');
  const net = getNetwork();
  const addrs = loadAddresses(net);
  const account = roleAccount(net, 'CUBRA_RELAYER', LOCAL_ROLES.relayer);
  const publicClient = publicClientFor(net);
  const walletClient = walletClientFor(net, account);
  const chainId = await publicClient.getChainId();
  if (chainId !== net.chainId) throw new Error(`RPC ${net.rpcUrl} is chain ${chainId}, expected ${net.chainId}`);
  await checkDeployed(publicClient, addrs);
  takeLock(runDirFor(net), account.address);
  const overrides: Record<string, unknown> = {};
  if (opt('--listen')) overrides.listenPort = Number(opt('--listen'));
  if (opt('--host')) overrides.listenHost = opt('--host');
  const config = relayerConfig(chainId, process.env, overrides as any);

  let sdk: Promise<ZamaSDK> | undefined;
  const relayer = new Relayer({
    sender: { publicClient, walletClient, account },
    config,
    vault: addrs.vault,
    cUSDC: addrs.cUSDC,
    refuse: [addrs.vault, addrs.markets, addrs.cUSDC, addrs.USDC, account.address] as Address[],
    sdk: () => (sdk ??= sdkFor(net, publicClient, walletClient)), // the SDK's viem config needs a wallet; public decryption signs nothing
    log,
    closePolicy: closePolicy(chainId),
  });

  const rounds = await vaultHasRounds(publicClient, addrs.vault);
  const bal = await publicClient.getBalance({ address: account.address });
  log.info(`network ${net.name} (chain ${chainId}) at ${net.rpcUrl}; vault ${addrs.vault} (addresses from ${addrs.source})`);
  log.info(`relayer ${account.address}, gas balance ${formatEther(bal)}`);
  if (!rounds) log.warn('this vault has no Phase 2 rounds: /payout answers 501 and no rounds are closed');
  if (bal < config.targetWei * 10n) log.warn('the relayer key is low on gas');

  const server = relayerServer(relayer, config);
  const port = await listen(server, config.listenPort, config.listenHost);
  relayer.start();
  log.info(`listening on http://${config.listenHost}:${port} (no IP or request logs, no cookies)`);

  let stopping = false;
  const stop = () => {
    if (stopping) process.exit(0);
    stopping = true;
    log.info('stopping');
    setTimeout(() => process.exit(0), 6000).unref();
    server.close();
    void relayer.stop().then(() => process.exit(0));
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((e) => {
  console.error(`relayer: ${reason(e)}`);
  process.exit(1);
});
