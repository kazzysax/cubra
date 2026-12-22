// Local demo helper: decide a market's outcome the way the real roles would, on the local node only.
//   npm run dev:resolve -- <id> yes|no
// Imported market: the oracle (Hardhat #1) calls resolve. The keeper then settles it; bettors claim in the app.
// Community market: its creator (Hardhat #8 for the seeded ones) proposes; after the challenge window
// (15 min locally: npm run dev:warp -- 16m) the keeper finalizes and settles.
// The market must be AwaitingOutcome: warp past its close first and let the keeper run the minimum check.
import { MarketKind, MarketState, marketsAbi, stateName } from '../lib/abi.ts';
import { LOCAL_ROLES, getNetwork, loadAddresses, localAccount, publicClientFor, walletClientFor } from '../lib/network.ts';
import { reason, send } from '../lib/tx.ts';

async function main() {
  const [idArg, outArg] = process.argv.slice(2);
  if (idArg === undefined || !/^(yes|no)$/i.test(outArg ?? '')) {
    console.log('usage: npm run dev:resolve -- <market id> yes|no');
    process.exit(1);
  }
  const id = BigInt(idArg);
  const outcome = outArg.toLowerCase() === 'yes';
  const net = getNetwork('local');
  const publicClient = publicClientFor(net);
  if ((await publicClient.getChainId()) !== 31337) throw new Error('dev:resolve only runs against the local node (chain 31337)');
  const addrs = loadAddresses(net);
  const m = (await publicClient.readContract({ address: addrs.markets, abi: marketsAbi, functionName: 'getMarket', args: [id] })) as any;
  if (Number(m.state) !== MarketState.AwaitingOutcome)
    throw new Error(`market #${id} is ${stateName(Number(m.state))}, not AwaitingOutcome${Number(m.state) === MarketState.Open ? ` (npm run dev:warp -- --close ${id}, then wait for the keeper)` : ''}`);

  if (Number(m.kind) === MarketKind.Imported) {
    const oracle = localAccount(LOCAL_ROLES.oracle);
    await send({ publicClient, walletClient: walletClientFor(net, oracle), account: oracle }, { address: addrs.markets, abi: marketsAbi, functionName: 'resolve', args: [id, outcome] });
    console.log(`#${id} resolved ${outcome ? 'Yes' : 'No'} by the oracle ${oracle.address}; the keeper settles it next.`);
  } else {
    const creator = localAccount(LOCAL_ROLES.creator);
    if (creator.address.toLowerCase() !== String(m.creator).toLowerCase()) throw new Error(`market #${id} was created by ${m.creator}, not the local creator account #${LOCAL_ROLES.creator}`);
    await send({ publicClient, walletClient: walletClientFor(net, creator), account: creator }, { address: addrs.markets, abi: marketsAbi, functionName: 'proposeOutcome', args: [id, outcome] });
    const window = (await publicClient.readContract({ address: addrs.markets, abi: marketsAbi, functionName: 'challengeWindow' })) as bigint;
    console.log(`#${id}: creator proposed ${outcome ? 'Yes' : 'No'}. Challenge window ${window / 60n} min; then the keeper finalizes and settles (npm run dev:warp -- ${window / 60n + 1n}m).`);
  }
}

main().catch((e) => {
  console.error(`dev:resolve: ${reason(e)}`);
  process.exit(1);
});
