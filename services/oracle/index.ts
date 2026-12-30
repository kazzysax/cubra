// Cubra auto oracle: one run, then exit (schedule it; see .github/workflows/oracle-keeper.yml and core.ts).
//
//   npm run oracle -- --network bscTestnet --dry-run   # read only; needs no key
//   npm run oracle:once -- --network bscTestnet        # sends closeNow / resolve
//
// Keys: local uses Hardhat account #1; testnet needs CUBRA_ORACLE_KEY_FILE or CUBRA_ORACLE_PRIVATE_KEY.
// Exit code 1 if a market could not be checked or a transaction failed; skips are not failures.
import type { Account } from 'viem';
import { marketsAbi } from '../lib/abi.ts';
import { LOCAL_ROLES, getNetwork, loadAddresses, publicClientFor, roleAccount, walletClientFor } from '../lib/network.ts';
import { makeLogger, reason } from '../lib/tx.ts';
import { loadCurated } from '../markets/create.ts';
import { runOracle, type SourceEntry } from './core.ts';
import { GAMMA_API, fetchGammaMarket } from './polymarket.ts';

async function main() {
  const log = makeLogger('oracle');
  const net = getNetwork();
  const dryRun = process.argv.includes('--dry-run');
  const addrs = loadAddresses(net);
  const publicClient = publicClientFor(net);
  const chainId = await publicClient.getChainId();
  if (chainId !== net.chainId) throw new Error(`the RPC is chain ${chainId}, expected ${net.chainId}`);
  let account: Account;
  if (dryRun) {
    // Nothing is signed: stand in with the on-chain oracle's address.
    const address = await publicClient.readContract({ address: addrs.markets, abi: marketsAbi, functionName: 'oracle' });
    account = { address, type: 'json-rpc' } as Account;
  } else account = roleAccount(net, 'CUBRA_ORACLE', LOCAL_ROLES.oracle);
  // A different API is only ever accepted on the local test chain.
  const api = net.name === 'local' ? (process.env.CUBRA_POLYMARKET_API ?? GAMMA_API) : GAMMA_API;
  log.info(`network ${net.name} (chain ${net.chainId}), markets ${addrs.markets}, oracle ${account.address}${dryRun ? ' (dry run)' : ''}`);
  const r = await runOracle({
    markets: addrs.markets,
    sender: { publicClient, walletClient: walletClientFor(net, account), account },
    log,
    sources: (await loadCurated()) as unknown as SourceEntry[], // the Polymarket curation's fields
    fetchMarket: (id) => fetchGammaMarket(id, api),
    dryRun,
  });
  log.info(`run done: ${r.checked} market(s) checked, ${r.actions.length} ${dryRun ? 'action(s) would be sent' : 'action(s)'}, ${r.skipped.length} skipped, ${r.errors.length} error(s)`);
  process.exitCode = r.errors.length ? 1 : 0;
}

main().catch((e) => {
  console.error(`oracle: ${reason(e)}`);
  process.exitCode = 1;
});
