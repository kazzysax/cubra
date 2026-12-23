// Moves time on the local node (never on a real network) so markets close, windows end, deadlines pass.
//
//   npm run dev:warp -- 2h               # +2 hours (s, m, h, d units; plain number = seconds)
//   npm run dev:warp -- --close-next     # just past the next open market's close time
//   npm run dev:warp -- --close <id>     # just past market <id>'s close time
//   npm run dev:warp -- --list           # show markets, states and close times (no warp)
// A market past its close reads as AwaitingOutcome at once (no transaction, H-02); then `npm run dev:resolve`
// gives the outcome and the keeper settles and claims.
import { MarketState, marketsAbi, stateName } from '../lib/abi.ts';
import { getNetwork, loadAddresses, publicClientFor } from '../lib/network.ts';
import { chainNow, reason } from '../lib/tx.ts';
import { warp, warpTo } from './local.ts';

const argv = process.argv.slice(2);

function parseDuration(s: string): number {
  const m = /^(\d+(?:\.\d+)?)(s|m|h|d)?$/.exec(s.trim());
  if (!m) throw new Error(`Not a duration: ${s} (try 90, 15m, 2h, 3d)`);
  return Math.round(Number(m[1]) * { s: 1, m: 60, h: 3600, d: 86400 }[(m[2] ?? 's') as 's']);
}

const fmt = (t: bigint) => new Date(Number(t) * 1000).toISOString().replace('.000Z', 'Z');

async function main() {
  if (argv.includes('--help') || argv.length === 0) {
    console.log('usage: npm run dev:warp -- <duration> | --close-next | --close <id> | --list');
    return;
  }
  const net = getNetwork('local');
  const publicClient = publicClientFor(net);
  if ((await publicClient.getChainId()) !== 31337) throw new Error('dev:warp only runs against the local node (chain 31337)');
  const addrs = loadAddresses(net);
  const count = (await publicClient.readContract({ address: addrs.markets, abi: marketsAbi, functionName: 'marketCount' })) as bigint;
  const markets = count ? ((await publicClient.readContract({ address: addrs.markets, abi: marketsAbi, functionName: 'getMarkets', args: [0n, count] })) as any[]) : [];
  const before = await chainNow(publicClient);

  if (argv.includes('--list')) {
    console.log(`chain time ${fmt(before)}`);
    for (const m of markets)
      console.log(`#${String(m.id).padStart(3)} ${stateName(Number(m.state)).padEnd(15)} closes ${fmt(m.closeTime)}${m.closeTime <= before ? ' (closed)' : ''}  ${m.question}`);
    return;
  }

  let after: bigint;
  const ci = argv.indexOf('--close');
  if (argv.includes('--close-next')) {
    const next = markets.filter((m) => Number(m.state) === MarketState.Open && m.closeTime > before).sort((a, b) => Number(a.closeTime - b.closeTime))[0];
    if (!next) throw new Error('No open market with a future close time');
    after = await warpTo(net.rpcUrl, publicClient, next.closeTime + 1n);
    console.log(`market #${next.id} is now closed: ${next.question}`);
  } else if (ci >= 0) {
    const m = markets.find((x) => x.id === BigInt(argv[ci + 1]));
    if (!m) throw new Error(`No market #${argv[ci + 1]}`);
    after = await warpTo(net.rpcUrl, publicClient, m.closeTime + 1n);
    console.log(`market #${m.id} is now closed: ${m.question}`);
  } else {
    await warp(net.rpcUrl, parseDuration(argv[0]));
    after = await chainNow(publicClient);
  }
  const closed = markets.filter((m) => m.closeTime > before && m.closeTime <= after);
  console.log(`chain time ${fmt(before)} -> ${fmt(after)}; ${closed.length} market(s) closed in between`);
}

main().catch((e) => {
  console.error(`dev:warp: ${reason(e)}`);
  process.exit(1);
});
