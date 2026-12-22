// Who bet in which market, from the markets contract's views bettorCount(id) / bettorsOf(id, offset, limit): every
// address that bet, once each, in first-bet order. In Phase 1 that a wallet bet is public anyway (the Bet events
// show it; docs/CONFIDENTIALITY.md §3); no amount and no hidden side is in there. Views only, so this works on the
// public BSC testnet RPC, which refuses eth_getLogs.
//
// Also the log helpers verify:acl needs for the ACL's own events (those have no view): CUBRA_LOGS_RPC_URL points
// log reads (and only those) at any RPC that serves them.
import { createPublicClient, getAddress, http, type Address, type PublicClient } from 'viem';
import { marketsAbi } from './abi.ts';
import type { Network } from './network.ts';

/** Number of distinct bettors of market `id`. */
export async function bettorCount(client: PublicClient, markets: Address, id: bigint): Promise<number> {
  return Number(await client.readContract({ address: markets, abi: marketsAbi, functionName: 'bettorCount', args: [id] }));
}

/** All bettors of market `id`, paging through bettorsOf up to bettorCount. */
export async function bettorsOf(client: PublicClient, markets: Address, id: bigint, page = 200): Promise<Address[]> {
  const n = BigInt(await bettorCount(client, markets, id));
  const out: Address[] = [];
  for (let off = 0n; off < n; off += BigInt(page)) {
    const got = (await client.readContract({ address: markets, abi: marketsAbi, functionName: 'bettorsOf', args: [id, off, BigInt(page)] })) as readonly Address[];
    out.push(...got.map((a) => getAddress(a)));
    if (got.length === 0) break; // defensive: never loop on an empty page
  }
  return out;
}

/** The client to read logs with: CUBRA_LOGS_RPC_URL if set, else the network's own RPC. */
export function logsClientFor(net: Network, fallback: PublicClient): PublicClient {
  const url = process.env.CUBRA_LOGS_RPC_URL;
  return url ? (createPublicClient({ chain: net.chain, transport: http(url, { retryCount: 2 }) }) as PublicClient) : fallback;
}

/**
 * All logs matching `filter` from `fromBlock` to the latest block, read in chunks. Throws if the RPC refuses logs.
 * `filter` is what viem's getLogs takes (address, event or events, args).
 */
export async function scanLogs(client: PublicClient, filter: Record<string, unknown>, fromBlock = 0n, chunk = 5_000n): Promise<any[]> {
  const latest = await client.getBlockNumber({ cacheTime: 0 }); // viem caches it 4 s by default
  const out: any[] = [];
  for (let from = fromBlock; from <= latest; from += chunk) {
    const to = from + chunk - 1n < latest ? from + chunk - 1n : latest;
    out.push(...(await client.getLogs({ ...(filter as any), fromBlock: from, toBlock: to })));
  }
  return out;
}
