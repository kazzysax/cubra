// When to close a closable round (P2-L-04), shared by the keeper, the relayer and the app's "Close round" button
// (docs/PHASE2.md §8). Pure TypeScript, no imports: the app copies this file byte for byte.
//
// Closing at the first possible moment makes rounds as small as minRoundSize; waiting for `targetSize` slots makes
// the anonymity set larger. `maxWaitSeconds` after the first slot the round is closed anyway (if closable), well
// before stuckTimeout. targetSize 0 = close as soon as closable (local default, so tests and demos don't wait).
// The vault still lets anyone close a closable round: this is what Cubra's own services and app do.

export interface ClosePolicy {
  targetSize: number;
  maxWaitSeconds: number;
}

/** Defaults by chain id: local (31337) at once; BSC testnet (97) and anything else at 8 slots or 6 h. */
export function closePolicyFor(chainId: number): ClosePolicy {
  return chainId === 31337 ? { targetSize: 0, maxWaitSeconds: 0 } : { targetSize: 8, maxWaitSeconds: 6 * 3600 };
}

/** Whether to close round `r` now under `policy`. The target counts live slots (not refunded or cancelled). `now` is the chain's latest block time, in seconds. */
export function shouldClose(
  r: { closable: boolean; closed: boolean; slots: number; liveSlots?: number; openedAt: bigint },
  policy: ClosePolicy,
  now: bigint,
): boolean {
  if (!r.closable || r.closed) return false;
  if (policy.targetSize === 0 || (r.liveSlots ?? r.slots) >= policy.targetSize) return true;
  return now >= r.openedAt + BigInt(policy.maxWaitSeconds);
}

/** Seconds until shouldClose turns true for a closable round (0 = now), for the app to show "closes in …". */
export function secondsUntilClose(r: { slots: number; liveSlots?: number; openedAt: bigint }, policy: ClosePolicy, now: bigint): number {
  if (policy.targetSize === 0 || (r.liveSlots ?? r.slots) >= policy.targetSize) return 0;
  const at = r.openedAt + BigInt(policy.maxWaitSeconds);
  return at > now ? Number(at - now) : 0;
}
