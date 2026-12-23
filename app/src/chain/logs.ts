/** Public event reads, loaded on demand (chain/reads.ts `voidReason` and `publicGrants`). */
import type { Address } from 'viem';
import { getPublicClient } from 'wagmi/actions';
import { aclAbi, marketsAbi } from '../lib/abi';
import { wagmiConfig } from './wagmi';

/**
 * Was cancelled market `id` resolved first? A public Resolved event means the outcome was set before the
 * cancellation (the settlement timeout); none means nobody resolved in time. null if the RPC refuses the query.
 */
export async function wasResolved(markets: Address, id: bigint, fromBlock: bigint): Promise<boolean | null> {
  const client = getPublicClient(wagmiConfig);
  if (!client) return null;
  try {
    const resolved = await client.getContractEvents({ address: markets, abi: marketsAbi, eventName: 'Resolved', args: { id }, fromBlock, toBlock: 'latest' });
    return resolved.length > 0;
  } catch {
    return null;
  }
}

/**
 * How many public-decryption grants (Zama ACL AllowedForDecryption events) any of `callers` ever made. Cubra's
 * contracts make none (H-02). null if the RPC refuses the query.
 */
export async function publicGrantCount(acl: Address, callers: Address[], fromBlock: bigint): Promise<number | null> {
  const client = getPublicClient(wagmiConfig);
  if (!client) return null;
  try {
    const ev = await client.getContractEvents({ address: acl, abi: aclAbi, eventName: 'AllowedForDecryption', args: { caller: callers }, fromBlock, toBlock: 'latest' });
    return ev.length;
  } catch {
    return null;
  }
}
