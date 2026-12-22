// Who bet in which market, from the markets contract's public Bet / BetWithSide events. In Phase 1 that a wallet
// bet is public anyway (docs/CONFIDENTIALITY.md §3); no event carries an amount, and a side appears only when the
// bettor chose to show it. Read incrementally, in block chunks, so a long-running keeper stays cheap.
//
// The public BSC testnet RPC refuses eth_getLogs. Then `supported` is false and callers fall back (the keeper treats
// bet counts as unknown; verify:acl says what it could not check). CUBRA_LOGS_RPC_URL points these reads (and only
// these) at any RPC that serves logs.
import { createPublicClient, getAddress, http, type Address, type PublicClient } from 'viem';
import { marketsAbi } from './abi.ts';
import type { Network } from './network.ts';
import { reason } from './tx.ts';

const BET_EVENTS = marketsAbi.filter((x: any) => x.type === 'event' && (x.name === 'Bet' || x.name === 'BetWithSide'));

/** The client to read logs with: CUBRA_LOGS_RPC_URL if set, else the network's own RPC. */
export function logsClientFor(net: Network, fallback: PublicClient): PublicClient {
  const url = process.env.CUBRA_LOGS_RPC_URL;
  return url ? (createPublicClient({ chain: net.chain, transport: http(url, { retryCount: 2 }) }) as PublicClient) : fallback;
}

export class BetIndex {
  /** False once the RPC has refused logs before any read worked: the index stays empty and says so. */
  supported = true;
  /** Why logs are unavailable, for messages. */
  why = '';
  private next: bigint;
  private worked = false;
  private bettors = new Map<bigint, Set<Address>>();

  constructor(
    private client: PublicClient,
    private markets: Address,
    fromBlock = 0n,
    private chunk = 5_000n,
  ) {
    this.next = fromBlock;
  }

  /** Reads new events up to the latest block. Returns false if logs are unavailable. */
  async refresh(): Promise<boolean> {
    if (!this.supported) return false;
    try {
      const latest = await this.client.getBlockNumber({ cacheTime: 0 }); // viem caches it 4 s by default
      while (this.next <= latest) {
        const to = this.next + this.chunk - 1n < latest ? this.next + this.chunk - 1n : latest;
        const logs = await this.client.getLogs({ address: this.markets, events: BET_EVENTS as any, fromBlock: this.next, toBlock: to });
        for (const l of logs as any[]) {
          const set = this.bettors.get(l.args.id) ?? new Set<Address>();
          set.add(getAddress(l.args.account));
          this.bettors.set(l.args.id, set);
        }
        this.next = to + 1n;
        this.worked = true;
      }
      return true;
    } catch (e) {
      // Refused from the start: this RPC serves no logs. Failing later: a hiccup, retried on the next refresh.
      if (!this.worked) {
        this.supported = false;
        this.why = reason(e).slice(0, 120);
      }
      return this.worked;
    }
  }

  /** Distinct bettors of a market, or undefined when logs are unavailable. */
  bettorsOf(id: bigint): Set<Address> | undefined {
    return this.supported ? (this.bettors.get(id) ?? new Set()) : undefined;
  }

  count(id: bigint): number | undefined {
    return this.bettorsOf(id)?.size;
  }
}

/**
 * All logs matching `filter` from `fromBlock` to the latest block, read in chunks. Throws if the RPC refuses logs.
 * `filter` is what viem's getLogs takes (address, event or events, args).
 */
export async function scanLogs(client: PublicClient, filter: Record<string, unknown>, fromBlock = 0n, chunk = 5_000n): Promise<any[]> {
  const latest = await client.getBlockNumber({ cacheTime: 0 });
  const out: any[] = [];
  for (let from = fromBlock; from <= latest; from += chunk) {
    const to = from + chunk - 1n < latest ? from + chunk - 1n : latest;
    out.push(...(await client.getLogs({ ...(filter as any), fromBlock: from, toBlock: to })));
  }
  return out;
}
