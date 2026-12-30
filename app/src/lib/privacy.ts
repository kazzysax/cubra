/**
 * Every privacy sentence in the UI comes from here, and every sentence here comes from
 * docs/CONFIDENTIALITY.md (section in the comment). Nothing may claim more than the contracts do.
 * Phase 1, plus the Phase 2 block at the end (§5), shown only while VITE_PHASE2 is on. No Phase 3 (reveals) claims.
 */
import { PHASE2 } from '../config/phase';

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
    note: 'Counted on encrypted data. Nothing is made public, not even whether the market reached its minimum. Each bettor learns that privately when they claim.',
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

/**
 * CONFIDENTIALITY §3, failed bets. CHALLENGE M-05: "costs the same gas" is not measured yet (on the local mock an
 * over-balance bet costs less gas), so the app says only what the contract guarantees: no revert, same events.
 */
export const FAILED_BET =
  'If your Cubra balance is too small, the bet becomes an encrypted 0. It doesn’t revert and emits the same events as a real bet. Equal gas is not measured on BSC testnet yet; on the local test node the gas differs.';

/** CONFIDENTIALITY §3, settlement. */
export const SETTLEMENT = [
  'A winner’s payout is your winning stake × (all money in the market ÷ money on the winning side).',
  'The contract works out that multiplier by long division on encrypted values, a few steps per transaction. Anyone can send these steps, and they reveal nothing.',
  'Payouts are rounded down, so they never add up to more than the pool. Nobody, including the Cubra team, the oracle and the keeper, ever sees a pool size or the multiplier.',
];
export const WINNER_MATH =
  'From your own stake and payout you can work out that market’s multiplier: the ratio between the pools, not their size.';

/** CONFIDENTIALITY §4, minimum rule (sealed since H-02, docs/interfaces/CHANGES.md 2026-12-23). */
export const MINIMUM_RULE =
  'At least 3 bettors on each side, each with at least 1 cUSDC, counted on encrypted data. If not met, every bettor’s sealed payout is simply their exact stake back. Nothing is made public, not even whether the minimum was met; each bettor can decrypt that for their own market after claiming.';
/** The same rule, short, for the market page while betting is open. */
export const MINIMUM_SHORT = (n: number, stake: string) =>
  `Needs ${n} or more bettors on each side, each with at least ${stake} cUSDC. If not, every claim pays back the exact stake, sealed. Nothing is made public: each bettor learns which, privately, after claiming.`;
/** After close: the result of the minimum rule stays sealed. */
export const MINIMUM_SEALED =
  'Whether this market reached its minimum stays sealed too. Nothing is made public; each bettor learns it privately after claiming.';
/**
 * CONFIDENTIALITY §4 and §7 rule 4: shown only to the claimant, after their claim, from their own decryption of
 * minimumMetHandle. Never shown to anyone else.
 */
export const REFUNDED_MINIMUM = (n: number) => `Refunded: this market didn’t reach ${n} bettors on each side.`;
export const REFUNDED_MINIMUM_NOTE = 'Only you see this here. It’s never made public: a bettor learns it only by claiming.';
export const NEAR_MINIMUM =
  'Small markets are the weak spot: someone holding every other stake could work out yours from their own payouts. Large markets are the real protection.';
/**
 * CONFIDENTIALITY §4, very few bettors and puppet accounts (CHALLENGE M-01). ALWAYS shown in the ticket: the wallet
 * count includes wallets that bet nothing (an uncovered bet goes through as 0), so no count can show a market is
 * big enough to hide in.
 */
export const SMALL_MARKET_NOTE = 'In a market with few real bettors, your side or stake may be worked out from payouts.';
export const walletCountNote = (n: number) =>
  `${n === 1 ? '1 wallet has' : `${n} wallets have`} bet here, some possibly with nothing, so this can’t show how many real bettors there are. ${SMALL_MARKET_NOTE}`;

/** CONFIDENTIALITY §4, trust assumption. */
export const ORACLE_TRUST =
  'The Cubra oracle proposes the outcomes of team markets, can close betting early and has the final word on every challenge. An unchallenged wrong outcome also becomes final. It can’t see any stake, but you trust it to report outcomes honestly.';

/** CONFIDENTIALITY §1, user decryption. */
export const USER_DECRYPTION =
  'You sign a short-lived permit in the app. Zama’s key service re-encrypts the value to a key only this browser holds. Nobody else sees the clear value.';
/**
 * CHALLENGE M-05: the permit names the Cubra contracts and Zama's cUSDC token (chain/actions.ts), and the SDK's
 * decryption key in this browser is capped at the same lifetime (`transportKeyPairTTL`, chain/zama.ts).
 */
export const permitLife = (days: number) => (days === 1 ? '1 day' : `${days} days`);
export const PERMIT_SCOPE_FOR = (days: number) =>
  `Permits cover the Cubra contracts and your cUSDC, nothing else. The permit and the decryption key it uses in this browser last ${permitLife(days)}. They reset when you switch account or network.`;
/** The one-line permit note shown while the wallet asks for the signature. */
export const PERMIT_NOTE_FOR = (days: number) =>
  `The permit lets this browser read your own Cubra and cUSDC values. It covers nothing else and expires in ${permitLife(days)}. It can’t move funds.`;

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
/** CONFIDENTIALITY §4 timing row, for Cash out (CHALLENGE L-03): the unshield amount is public. */
export const CASH_OUT_TIP =
  'The unshield amount is public. Don’t unshield the exact amount you just withdrew, and wait a while between the two, or the withdrawal amount can be linked.';

/** CONFIDENTIALITY §3, balances. */
export const BALANCE_NEVER_PUBLIC = 'Your cUSDC and Cubra balances are encrypted. Only you can decrypt them, and they are never made public.';

/** CONFIDENTIALITY §3, bonds. */
export const BONDS_PUBLIC = 'Creator and challenger bonds are plain USDC, fixed amounts, public by design.';

/** CONFIDENTIALITY §1, the KMS. */
export const KMS_THRESHOLD =
  'Zama’s key service is a threshold network: by Zama’s design, no single operator, and not the Cubra team, holds the decryption key.';

/**
 * Challenger C-01, fixed (docs/interfaces/CHANGES.md, 2026-12-22; wording from the coordinator): the vault is
 * bound once to CubraMarkets and has no owner. Shown only next to the live checks on the Verify page that back it.
 */
export const VAULT_BINDING_INTRO =
  'Your Cubra balance lives in CubraVault. These checks read both contracts now: the vault should be bound to this CubraMarkets, and have no owner.';
export const VAULT_BINDING_WHY =
  'Why it matters: binding works once, and it gave up the vault’s ownership in the same transaction. So no one, the Cubra team included, can add another contract with access to balances. Besides your own deposits and withdrawals, only CubraMarkets can debit or credit a Cubra balance, for bets, payouts and refunds.';

/** CONFIDENTIALITY §7 rule 4 (H-02). */
export const ONLY_PUBLIC_VALUE =
  'Cubra never makes a value publicly decryptable. Nothing about a market’s bets is ever made public, not even whether it reached its minimum: only the markets contract and each bettor who has claimed can decrypt that bit, for their own market. Unshielding to USDC is public, as normal USDC always is.';

// ---------------------------------------------------------------- Phase 2 (CONFIDENTIALITY §5), behind VITE_PHASE2
// Wording follows what the code does: the profile sends its own transactions, and the relayer tops up its gas and
// sends payouts. (CONFIDENTIALITY §5 still says the relayer sends the profile's actions; flagged to the coordinator.)

export const P2 = {
  profileWhat:
    'Your profile bets, claims and withdraws. Your wallet only shields and deposits, and never bets. Nobody can link the two: the link exists only on this device.',
  profileKey:
    'Your browser derives it from a signature with your wallet. Nothing is sent on-chain about it, and signing the same message again recovers it on any device.',
  profileName: 'A pseudonym, shown publicly with your profile’s address.',
  profileSees: 'This name and address, each time your profile bets, claims or withdraws. Hidden: which wallet it belongs to.',
  sameSig: 'Your wallet signs the same way each time, so signing again recovers this profile on any device.',
  diffSig:
    'Your wallet gave two different signatures, so signing again won’t recover this profile. Download a backup before you deposit, and keep it safe: it is the profile’s key.',
  backupNote: 'The backup is your profile’s private key. Anyone who has it controls the profile.',
  gas: 'The Cubra relayer tops up your profile’s gas, so your wallet never funds it. It can’t decrypt anything or move funds.',
  deposit: (round: string) => `Your wallet deposited into Cubra, round #${round}`,
  depositHidden: 'The amount, and which profile it’s for. Both encrypted in your browser.',
  claim: (name: string, round: string) => `${name} claimed from round #${round}`,
  claimHidden: 'The amount, and which of the round’s deposits were yours.',
  roundHides: (n: number) => `Your deposit hides among the round’s ${n === 1 ? 'other deposit' : 'others'}.`,
  withdraw: (name: string, round: string) => `${name} filed a withdrawal in round #${round}`,
  withdrawHidden: 'The amount and the destination, both encrypted in your browser.',
  paid: (to: string, usdc: boolean) => (usdc ? `${to} received USDC from Cubra. Normal USDC is always public.` : `${to} received cUSDC from Cubra`),
  paidHidden: 'Which profile it came from.',
  paidHiddenAmount: 'The amount, and which profile it came from.',
  oneTime: 'A fresh address only you control. The relayer pays its payout, so nothing links it to your wallet.',
  stayShielded: 'Stay shielded: keep the cUSDC. Nothing is revealed until you unshield.',
  warnExact: 'Don’t withdraw exactly what you deposited. A matching amount can link your profile to your wallet.',
  warnBack: 'Don’t send from a one-time address straight back to your wallet. That links them in public.',
  // §7 fixes (P2-H-01, P2-M-01, P2-M-03): mechanics only, pending the §5 rows in docs/CONFIDENTIALITY.md.
  // §8 (P2-R-03): mechanics only, pending a §5 row in docs/CONFIDENTIALITY.md.
  siteCheck: (host: string) => `Before you sign, check that your wallet shows ${host} as the site asking. Any site can ask for this signature.`,
  passphrase:
    'Optional. It’s mixed into your profile key, so a signature alone can’t open your profile. It’s never stored or sent, and nobody can recover it: without it, this wallet opens a different, empty profile.',
  passphraseAgain: 'This wallet’s profile has a passphrase. Enter it to open the same profile.',
  claimAll: (n: number) =>
    `Your profile claims from every closed round since it was made, not only the ones your wallet used. ${n === 1 ? '1 round' : `${n} rounds`} to claim.`,
  warnSplit: 'You already filed a withdrawal to this address. Paying more than one withdrawal to one address links them to each other.',
  warnFund: 'Never send BNB to a one-time address from your wallet: that links them. Get its gas from the relayer.',
  stuck: 'This round didn’t close in time, so you can take your slot back.',
  unwrapping: 'The USDC is on its way: the unwrap waits for its public proof. Finish it here, or the relayer does.',
  warnWallet: 'This is your connected wallet. People will see it receive from Cubra. A one-time address keeps it unlinked.',
  timing: 'Wait a while between depositing and claiming, and between a result and a withdrawal. Rounds hide which deposit is yours; timing can still hint.',
  relayerPolicy:
    'The relayer sees network details such as your IP address. It doesn’t log them or tie requests together. That is a policy, not a cryptographic guarantee; use a VPN or Tor if you need more.',
} as const;

export const P2_ROUND_RULE = (min: number, max: number | null, windowS: number) => {
  const w = windowS % 3600 === 0 ? `${windowS / 3600 === 1 ? 'an hour' : `${windowS / 3600} hours`}` : `${Math.round(windowS / 60)} minutes`;
  return max ? `Closes at ${max} slots, or once it has ${min} and is ${w} old.` : `Closes once it has ${min} slots and is ${w} old.`;
};

/** CONFIDENTIALITY §5: the Phase 2 version of each market line. */
export const MARKET_ROWS_P2: SeeRow[] = !PHASE2
  ? []
  : MARKET_ROWS.map((r) =>
  r.what === 'That your wallet bet in this market'
    ? {
        what: 'That your profile bet in this market',
        who: 'everyone',
        whoLabel: 'Everyone',
        note: 'Anyone can see your profile’s name and address bet here, never your wallet: nobody can link the two. Not your side unless you show it, and never your size.',
      }
    : r,
    );

/** CONFIDENTIALITY §5: the Phase 2 money lines. */
export const MONEY_ROWS_P2: SeeRow[] = !PHASE2
  ? []
  : [
  { what: 'Your cUSDC balance and your profile’s Cubra balance', who: 'you', whoLabel: 'Only you', note: 'Never made public, in any phase.' },
  { what: 'Which wallet your profile belongs to', who: 'you', whoLabel: 'Only you, on this device', note: 'The link never goes on-chain.' },
  {
    what: 'That your wallet deposited into Cubra, and in which round',
    who: 'everyone',
    whoLabel: 'Everyone',
    note: 'The amount, and which profile it’s for, are encrypted. Your deposit hides among the round’s others.',
  },
  { what: 'That your profile claimed from a round', who: 'everyone', whoLabel: 'Everyone', note: 'The amount, and which of the round’s deposits were yours, stay hidden.' },
  {
    what: 'That your profile filed a withdrawal, and that an address was paid from a round',
    who: 'everyone',
    whoLabel: 'Everyone',
    note: 'The amount and which profile paid it stay hidden. A USDC payout is public at the destination, as normal USDC always is.',
  },
  { what: 'Shield and unshield amounts (USDC ↔ cUSDC)', who: 'everyone', whoLabel: 'Everyone', note: 'Normal USDC is always public.' },
  { what: 'Creator and challenger bonds on community markets', who: 'everyone', whoLabel: 'Everyone', note: 'Public, fixed amounts.' },
    ];
