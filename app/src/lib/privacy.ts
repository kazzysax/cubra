/**
 * Every privacy sentence in the UI comes from here, and every sentence here comes from
 * docs/CONFIDENTIALITY.md (section in the comment). Nothing may claim more than the contracts do.
 * Phase 1 only: no Phase 2 (profiles, rounds) or Phase 3 (reveals) claims.
 */

export type Who = 'you' | 'nobody' | 'everyone' | 'you-or-everyone';

export interface SeeRow {
  what: string;
  who: Who;
  whoLabel: string;
  note: string;
}

/** CONFIDENTIALITY §3, the Phase 1 table, worded for a market page. */
export const MARKET_ROWS: SeeRow[] = [
  { what: 'Your stake', who: 'you', whoLabel: 'Only you', note: 'Encrypted in your browser before sending. Never revealed to anyone else.' },
  {
    what: 'Your side',
    who: 'you-or-everyone',
    whoLabel: 'Only you, unless you show it',
    note: 'Hidden by default. If you choose to show it, everyone sees it.',
  },
  { what: 'Your payout', who: 'you', whoLabel: 'Only you', note: 'Computed on encrypted data. You can decrypt it after you claim.' },
  {
    what: 'Yes and No pool sizes',
    who: 'nobody',
    whoLabel: 'Nobody, ever',
    note: 'Settlement divides on encrypted data, so they never need decrypting.',
  },
  {
    what: 'The payout multiplier',
    who: 'nobody',
    whoLabel: 'Nobody',
    note: 'Stays encrypted. It is only used to compute each winner’s encrypted payout.',
  },
  {
    what: 'How many bettors are on each side',
    who: 'nobody',
    whoLabel: 'Nobody',
    note: 'Counted on encrypted data. Only “minimum met” or “not met” is made public, at close.',
  },
  {
    what: 'That your wallet bet in this market',
    who: 'everyone',
    whoLabel: 'Everyone',
    note: 'Anyone can see that your wallet bet here. Not your side unless you show it, and never your size.',
  },
  { what: 'Question, category, close time, outcome', who: 'everyone', whoLabel: 'Everyone', note: 'Always public.' },
];

/** CONFIDENTIALITY §3, "Who can NOT decrypt". */
export const CANNOT_DECRYPT =
  'Other bettors, the market creator, the oracle, the keeper, the Cubra team, block explorers and indexers cannot decrypt your stake, balance, hidden side or payout. The contract computes on them, but only you can read them.';

/** CONFIDENTIALITY §3, hidden vs shown side. */
export const SIDE_HIDDEN =
  'Your side is an encrypted yes or no. Your amount goes to one pool and an encrypted 0 to the other, so both pools change and nobody can tell which side you took.';
export const SIDE_SHOWN = 'Your side will appear in the bet’s public event and adds only to that pool. Your amount stays encrypted.';
/** One-line versions for the ticket switch (same section). */
export const SIDE_HIDDEN_SHORT = 'Only you can see which side you took.';
export const SIDE_SHOWN_SHORT = 'Everyone will see your side. Your amount stays sealed.';

/** CONFIDENTIALITY §3, failed bets. */
export const FAILED_BET =
  'If your Cubra balance is too small, the bet becomes an encrypted 0. It looks exactly like a real bet and costs the same gas, so it reveals nothing about your balance.';

/** CONFIDENTIALITY §3, settlement. */
export const SETTLEMENT = [
  'A winner’s payout is your winning stake × (all money in the market ÷ money on the winning side).',
  'The contract works out that multiplier by long division on encrypted values, a few steps per transaction. Anyone can send these steps, and they reveal nothing.',
  'Payouts are rounded down, so they never add up to more than the pool. Nobody, including the Cubra team, the oracle and the keeper, ever sees a pool size or the multiplier.',
];
export const WINNER_MATH =
  'From your own stake and payout you can work out that market’s multiplier: the ratio between the pools, not their size.';

/** CONFIDENTIALITY §4, minimum rule. */
export const MINIMUM_RULE =
  'At least 3 bettors on each side, each with at least 1 cUSDC, counted on encrypted data. If not met at close, the market is cancelled and everyone is refunded, with nothing revealed.';
export const NEAR_MINIMUM =
  'Small markets are the weak spot: someone holding every other stake could work out yours from their own payouts. Large markets are the real protection.';

/** CONFIDENTIALITY §4, trust assumption. */
export const ORACLE_TRUST =
  'The Cubra team multisig posts imported outcomes and decides challenged community outcomes. It can’t see any stake, but you trust it to report outcomes honestly.';

/** CONFIDENTIALITY §1, user decryption. */
export const USER_DECRYPTION =
  'You sign a short-lived permit in the app. Zama’s key service re-encrypts the value to a key only this browser holds. Nobody else sees the clear value.';
export const PERMIT_SCOPE = 'Permits are scoped to Cubra contracts and short-lived. They reset when you switch account or network.';

/** CONFIDENTIALITY §3 and §4: what the public sees for each money action. */
export const MONEY_PUBLIC = {
  mint: 'Public: your wallet received test USDC, and how much. Normal USDC is always public.',
  shield: 'Public: your wallet shielded this amount of USDC. Normal USDC is always public.',
  deposit: 'Public: your wallet deposited into Cubra. The amount is encrypted in your browser.',
  withdraw: 'Public: your wallet withdrew from Cubra. The amount stays encrypted.',
  unshield: 'Public: your wallet received this amount of USDC. Normal USDC is always public.',
} as const;
export const TIMING_TIP =
  'Timing between shield, deposit and bet can link amounts. Shield ahead of time, and don’t bet the exact amount you just shielded.';

/** CONFIDENTIALITY §3, balances. */
export const BALANCE_NEVER_PUBLIC = 'Your cUSDC and Cubra balances are encrypted. Only you can decrypt them, and they are never made public.';

/** CONFIDENTIALITY §3, bonds. */
export const BONDS_PUBLIC = 'Creator and challenger bonds are plain USDC, fixed amounts, public by design.';

/** CONFIDENTIALITY §1, the KMS. */
export const KMS_THRESHOLD =
  'Zama’s key service is a threshold network: by Zama’s design, no single operator, and not the Cubra team, holds the decryption key.';

/** CONFIDENTIALITY §7 rule 4. */
export const ONLY_PUBLIC_VALUE = 'The only value ever made public is each market’s “minimum met” bit, at close.';
