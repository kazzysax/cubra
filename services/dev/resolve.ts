// Local demo helper: decide a market's outcome the way the real roles would, on the local node only.
//   npm run dev:resolve -- <id> yes|no
//   npm run dev:resolve -- --all-closed yes|no     # every closed market still waiting for an outcome
// Imported market: the oracle (Hardhat #1) calls resolve, which proposes; after the challenge window the keeper
// finalizes, settles and claims for every bettor.
// Community market: its creator (Hardhat #8 for the seeded ones) proposes; after the challenge window
// (15 min locally: npm run dev:warp -- 16m) the keeper finalizes and settles. Past the creator's deadline the
// oracle resolves it instead (resolveOverdue; the creator's bond goes to the treasury).
// The market must be AwaitingOutcome, which it is as soon as its close time has passed (no transaction needed).
// Every market needs an outcome, those without bets too (otherwise they void 30 days after close): --all-closed
// does them all at once.
import type { PublicClient } from 'viem';
import { MarketKind, MarketState, marketsAbi, stateName } from '../lib/abi.ts';
import { LOCAL_ROLES, getNetwork, loadAddresses, localAccount, publicClientFor, walletClientFor, type Network } from '../lib/network.ts';
import { chainNow, reason, send } from '../lib/tx.ts';

async function decide(net: Network, publicClient: PublicClient, markets: `0x${string}`, m: any, outcome: boolean): Promise<string> {
  const id = m.id as bigint;
  const word = outcome ? 'Yes' : 'No';
  const oracle = localAccount(LOCAL_ROLES.oracle);
  const asOracle = { publicClient, walletClient: walletClientFor(net, oracle), account: oracle };
  if (Number(m.kind) === MarketKind.Imported) {
    await send(asOracle, { address: markets, abi: marketsAbi, functionName: 'resolve', args: [id, outcome] });
    const w = (await publicClient.readContract({ address: markets, abi: marketsAbi, functionName: 'challengeWindow' })) as bigint;
    return `#${id}: oracle ${oracle.address} proposed ${word}. Challenge window ${w / 60n} min; then the keeper finalizes and settles (npm run dev:warp -- ${w / 60n + 1n}m).`;
  }
  const [proposeBy] = (await publicClient.readContract({ address: markets, abi: marketsAbi, functionName: 'deadlines', args: [id] })) as readonly [bigint, bigint, bigint];
  if (proposeBy > 0n && (await chainNow(publicClient)) >= proposeBy) {
    await send(asOracle, { address: markets, abi: marketsAbi, functionName: 'resolveOverdue', args: [id, outcome] });
    return `#${id}: the creator missed the deadline; resolved ${word} by the oracle (resolveOverdue); the keeper settles it next.`;
  }
  const creator = localAccount(LOCAL_ROLES.creator);
  if (creator.address.toLowerCase() !== String(m.creator).toLowerCase()) throw new Error(`market #${id} was created by ${m.creator}, not the local creator account #${LOCAL_ROLES.creator}`);
  await send({ publicClient, walletClient: walletClientFor(net, creator), account: creator }, { address: markets, abi: marketsAbi, functionName: 'proposeOutcome', args: [id, outcome] });
  const window = (await publicClient.readContract({ address: markets, abi: marketsAbi, functionName: 'challengeWindow' })) as bigint;
  return `#${id}: creator proposed ${word}. Challenge window ${window / 60n} min; then the keeper finalizes and settles (npm run dev:warp -- ${window / 60n + 1n}m).`;
}

async function main() {
  const argv = process.argv.slice(2);
  const all = argv[0] === '--all-closed';
  const [idArg, outArg] = all ? [undefined, argv[1]] : argv;
  if ((!all && idArg === undefined) || !/^(yes|no)$/i.test(outArg ?? '')) {
    console.log('usage: npm run dev:resolve -- <market id> yes|no   |   npm run dev:resolve -- --all-closed yes|no');
    process.exit(1);
  }
  const outcome = outArg!.toLowerCase() === 'yes';
  const net = getNetwork('local');
  const publicClient = publicClientFor(net);
  if ((await publicClient.getChainId()) !== 31337) throw new Error('dev:resolve only runs against the local node (chain 31337)');
  const addrs = loadAddresses(net);

  if (all) {
    const count = (await publicClient.readContract({ address: addrs.markets, abi: marketsAbi, functionName: 'marketCount' })) as bigint;
    const list = count ? ((await publicClient.readContract({ address: addrs.markets, abi: marketsAbi, functionName: 'getMarkets', args: [0n, count] })) as any[]) : [];
    const waiting = list.filter((m) => Number(m.state) === MarketState.AwaitingOutcome);
    if (!waiting.length) console.log('no closed market is waiting for an outcome');
    let failed = 0;
    for (const m of waiting) {
      try {
        console.log(await decide(net, publicClient, addrs.markets, m, outcome));
      } catch (e) {
        failed++;
        console.log(`#${m.id}: ${reason(e)}`);
      }
    }
    if (failed) process.exit(1);
    return;
  }

  const id = BigInt(idArg!);
  const m = (await publicClient.readContract({ address: addrs.markets, abi: marketsAbi, functionName: 'getMarket', args: [id] })) as any;
  if (Number(m.state) !== MarketState.AwaitingOutcome)
    throw new Error(`market #${id} is ${stateName(Number(m.state))}, not AwaitingOutcome${Number(m.state) === MarketState.Open ? ` (betting is open: npm run dev:warp -- --close ${id})` : ''}`);
  console.log(await decide(net, publicClient, addrs.markets, m, outcome));
}

main().catch((e) => {
  console.error(`dev:resolve: ${reason(e)}`);
  process.exit(1);
});
