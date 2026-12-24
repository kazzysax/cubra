// Packing deposit-round claims into claimDepositRounds(uint256[]) batches (P2-R-02, CHANGES.md Dec 23 recheck).
// Pure TypeScript, no imports: the app copies this file byte for byte.
//
// The rounds' total `slots` per batch must be at most maxRoundSize (40), so a batch costs no more HCU than one
// full-round claim; otherwise the vault reverts CubraVaultBatchTooLarge. Ids are packed in the given order until the
// next round would push the total past the maximum. A round with more slots than the maximum can't exist (rounds
// close at maxRoundSize), but it would get a batch of its own.

export function claimBatches(rounds: readonly { id: bigint; slots: number }[], maxRoundSize: number): bigint[][] {
  const out: bigint[][] = [];
  let cur: bigint[] = [];
  let total = 0;
  for (const r of rounds) {
    if (cur.length && total + r.slots > maxRoundSize) {
      out.push(cur);
      cur = [];
      total = 0;
    }
    cur.push(r.id);
    total += r.slots;
  }
  if (cur.length) out.push(cur);
  return out;
}
