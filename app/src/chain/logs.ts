/** Public event reads, loaded on demand (chain/reads.ts `voidReason`). */
import type { Address } from 'viem';
import { getPublicClient } from 'wagmi/actions';
import { marketsAbi } from '../lib/abi';
import { wagmiConfig } from './wagmi';

/**
 * Why market `id` was cancelled, from its public events: MinimumCheckFinalized says whether the minimum was met,
 * and a Resolved event means the outcome was set before the cancellation (settlement timeout). null if the RPC
 * refuses the log query or the events aren't there.
 */
export async function voidFacts(markets: Address, id: bigint, fromBlock: bigint): Promise<{ met: boolean; resolved: boolean } | null> {
  const client = getPublicClient(wagmiConfig);
  if (!client) return null;
  try {
    const [checks, resolved] = await Promise.all([
      client.getContractEvents({ address: markets, abi: marketsAbi, eventName: 'MinimumCheckFinalized', args: { id }, fromBlock, toBlock: 'latest' }),
      client.getContractEvents({ address: markets, abi: marketsAbi, eventName: 'Resolved', args: { id }, fromBlock, toBlock: 'latest' }),
    ]);
    const check = checks.at(-1);
    if (!check) return null;
    return { met: Boolean((check.args as { met?: boolean }).met), resolved: resolved.length > 0 };
  } catch {
    return null;
  }
}
