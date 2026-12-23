// Plain TypeScript BigInt reference model of one Cubra market and of the vault balances it touches.
// It knows nothing about FHE: the randomized tests run the same actions on the contracts (decrypting in the mock)
// and on this model, and compare. Rules modelled (SPEC §2, CONFIDENTIALITY §3–4):
// - a bet debits min-or-zero: the full amount if the vault balance covers it, else 0;
// - a bettor is counted once per side, the first time their stake on that side reaches MIN_STAKE;
// - minimum met = counted(YES) >= 3 AND counted(NO) >= 3, else the market is voided and everyone is refunded;
// - q = floor((total - fee) * 2^20 / winning), fee = floor((total - winning) * feeBps / 10000);
// - payout = floor(stakeOnWinningSide * q / 2^20); refund = stakeYes + stakeNo.

export const MIN_STAKE = 1_000_000n;
export const MIN_BETTORS = 3n;
export const F = 20n;

export type Side = 'yes' | 'no';

export class VaultModel {
  readonly balances = new Map<string, bigint>();

  balance(account: string): bigint {
    return this.balances.get(account) ?? 0n;
  }

  deposit(account: string, amount: bigint) {
    this.balances.set(account, this.balance(account) + amount);
  }

  /** Debits the amount if covered, else 0. Returns what was debited. */
  debit(account: string, amount: bigint): bigint {
    const bal = this.balance(account);
    const debited = amount <= bal ? amount : 0n;
    this.balances.set(account, bal - debited);
    return debited;
  }

  credit(account: string, amount: bigint) {
    this.deposit(account, amount);
  }
}

type Position = { yes: bigint; no: bigint; countedYes: boolean; countedNo: boolean; claimed: boolean };

export class MarketModel {
  readonly positions = new Map<string, Position>();
  poolYes = 0n;
  poolNo = 0n;
  qualYes = 0n;
  qualNo = 0n;

  constructor(
    readonly vault: VaultModel,
    readonly feeBps = 0n,
  ) {}

  position(account: string): Position {
    let p = this.positions.get(account);
    if (p === undefined) {
      p = { yes: 0n, no: 0n, countedYes: false, countedNo: false, claimed: false };
      this.positions.set(account, p);
    }
    return p;
  }

  bet(account: string, side: Side, amount: bigint): bigint {
    const debited = this.vault.debit(account, amount);
    const p = this.position(account);
    if (side === 'yes') {
      this.poolYes += debited;
      p.yes += debited;
      if (!p.countedYes && p.yes >= MIN_STAKE) {
        p.countedYes = true;
        this.qualYes += 1n;
      }
    } else {
      this.poolNo += debited;
      p.no += debited;
      if (!p.countedNo && p.no >= MIN_STAKE) {
        p.countedNo = true;
        this.qualNo += 1n;
      }
    }
    return debited;
  }

  get total(): bigint {
    return this.poolYes + this.poolNo;
  }

  minimumMet(): boolean {
    return this.qualYes >= MIN_BETTORS && this.qualNo >= MIN_BETTORS;
  }

  winningPool(outcome: boolean): bigint {
    return outcome ? this.poolYes : this.poolNo;
  }

  /** The fee on winnings, taken only when the minimum is met. */
  fee(outcome: boolean): bigint {
    if (!this.minimumMet()) return 0n;
    return ((this.total - this.winningPool(outcome)) * this.feeBps) / 10_000n;
  }

  multiplier(outcome: boolean): bigint {
    const winning = this.winningPool(outcome);
    if (winning === 0n) throw new Error('model: no winning stake (cannot happen when the minimum is met)');
    return ((this.total - this.fee(outcome)) << F) / winning;
  }

  payout(account: string, outcome: boolean): bigint {
    const p = this.position(account);
    const stake = outcome ? p.yes : p.no;
    return (stake * this.multiplier(outcome)) >> F;
  }

  /** The exact (real-number) winnings share, floored: what a winner would get with infinite precision. */
  idealPayout(account: string, outcome: boolean): bigint {
    const p = this.position(account);
    const stake = outcome ? p.yes : p.no;
    return (stake * (this.total - this.fee(outcome))) / this.winningPool(outcome);
  }

  refund(account: string): bigint {
    const p = this.position(account);
    return p.yes + p.no;
  }

  /** What a claim in a Settled market credits: the payout when the minimum is met, else the exact stake back. */
  settledClaim(account: string, outcome: boolean): bigint {
    return this.minimumMet() ? this.payout(account, outcome) : this.refund(account);
  }
}

/** Small deterministic PRNG (mulberry32) so failures replay with the same seed. */
export function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    bool: (p = 0.5) => next() < p,
    pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)],
  };
}
