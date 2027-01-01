import type { Address, Hex } from 'viem';

/** Mirrors ICubraMarkets.MarketKind. */
export const MarketKind = { Imported: 0, Community: 1 } as const;
export type MarketKind = (typeof MarketKind)[keyof typeof MarketKind];

/**
 * Mirrors ICubraMarkets.MarketState (renumbered by H-02, docs/interfaces/CHANGES.md 2026-12-23). Close needs no
 * transaction: from closeTime the contract reports an Open market as AwaitingOutcome.
 */
export const MarketState = {
  Open: 0,
  Voided: 1,
  AwaitingOutcome: 2,
  Proposed: 3,
  Challenged: 4,
  Resolved: 5,
} as const;
export type MarketState = (typeof MarketState)[keyof typeof MarketState];

export interface Market {
  id: bigint;
  kind: MarketKind;
  state: MarketState;
  question: string;
  category: string;
  /** Imported: source reference. Community: resolution criteria. */
  resolution: string;
  creator: Address;
  createdAt: number;
  closeTime: number;
  proposedAt: number;
  outcome: boolean;
  /** YES price in basis points (5000 = 50%). */
  price: number;
  /** Batches ever opened. */
  batches: number;
  /** A batch is closed and waits for its public decryption. */
  pricing: boolean;
  /** Optional logo, a file shipped under app/public/markets/ ("/markets/<file>"). Never a third-party URL. */
  image?: string;
  /** Optional short context the question leaves out, such as the two teams of a match. */
  event?: string;
}

export interface Position {
  /** Batch index + 1 of an order not yet booked into the position, or 0. */
  pendingBatch: number;
  pendingYes: Hex;
  pendingNo: Hex;
  sharesYes: Hex;
  sharesNo: Hex;
  stakeYes: Hex;
  stakeNo: Hex;
  refund: Hex;
  claimed: boolean;
  publicYes: boolean;
  publicNo: boolean;
}

export const BatchState = { Collecting: 0, Pricing: 1, Priced: 2, Refunded: 3 } as const;

export interface Batch {
  index: number;
  openedAt: number;
  closedAt: number;
  bettors: number;
  state: number;
  openPrice: number;
  fillPrice: number;
  newPrice: number;
  totalYes: Hex;
  totalNo: Hex;
}

/** What one bettor made public. The handles are publicly decryptable. */
export interface Reveal {
  account: Address;
  side: boolean;
  amount: boolean;
  yes: Hex;
  no: Hex;
}

export interface Params {
  oracle: Address;
  /** The markets contract's owner (one wallet): creates imported markets, can replace the oracle. */
  admin: Address;
  bondToken: Address;
  creatorBond: bigint;
  challengeBond: bigint;
  challengeWindow: number;
  creatorDeadline: number;
  /** Accounts a batch needs before it can be priced. */
  minBettors: number;
  batchWindow: number;
  marketLiquidity: bigint;
  /** Seconds after close: a market still without a final outcome can then be cancelled (refunds). */
  resolutionTimeout: number;
}

/**
 * Deadlines, unix seconds; 0 when not applicable. `voidableAfter` follows the state: the resolution timeout in
 * AwaitingOutcome and Challenged, the settlement timeout in Resolved and Settling, 0 in every other state
 * (Proposed included). `proposeBy` is closeTime + creatorDeadline for community markets, 0 for imported ones.
 */
export interface Deadlines {
  proposeBy: number;
  challengeUntil: number;
  voidableAfter: number;
}

/** Why a market was cancelled: only one public timeout cancels a market, no outcome in time. */
export type VoidReason = 'resolution';

/** The vault's binding to its one markets contract (challenger C-01), read live for the Verify page. */
export interface VaultBinding {
  /** vault.markets(): the only contract that may debit or credit a Cubra balance. */
  markets: Address;
  /** vault.owner(): 0x0 once bound. */
  owner: Address;
  /** vault.pendingOwner() (Ownable2Step); undefined where the vault has no such view. */
  pendingOwner?: Address;
  /** markets.vault(): the markets contract's own vault, for the two-way check. */
  marketsVault: Address;
}

/** Handles no wallet should be able to decrypt: the current batch's totals and the market maker's book. */
export interface SealedHandles {
  batchYes: Hex;
  batchNo: Hex;
  owedYes: Hex;
  owedNo: Hex;
  collected: Hex;
}

/** A sealed value the connected account may decrypt: its handle and the contract that holds it. */
export interface Sealed {
  handle: Hex;
  contract: Address;
}

export type Clear = bigint | boolean;

/** The real steps of an action, shown as they happen. */
export type Stage =
  | 'encrypting' // encrypting in this browser (Zama SDK)
  | 'permit' // signing a short-lived decryption permit
  | 'decrypting' // KMS re-encrypts to this browser's key
  | 'approve' // ERC-20 approval transaction
  | 'wallet' // waiting for the wallet to sign and send
  | 'confirming' // waiting for the block
  | 'proof' // public decryption with KMS proof
  | 'finalizing' // the second transaction of a cash out: pays out the publicly decrypted amount
  | 'gas' // Phase 2: the relayer tops up the profile's gas
  | 'signing' // Phase 2: the profile key signs and sends, in this browser (no wallet prompt)
  | 'relayer' // Phase 2: the relayer sends it and pays the gas
  | 'done';

/** Stage note from `claim` when the position was already paid (by the keeper's claimFor, or another tab). */
export const ALREADY_PAID = 'already-paid';
/** Stage note from `bet` while it waits one block for a just-created market to open (L-02). */
export const MARKET_OPENING = 'market-opening';

export type OnStage = (stage: Stage, info?: { txHash?: Hex; note?: string }) => void;

export interface CubraReads {
  markets(): Promise<Market[]>;
  market(id: bigint): Promise<Market | undefined>;
  marketsOf(account: Address): Promise<bigint[]>;
  position(id: bigint, account: Address): Promise<Position>;
  payout(id: bigint, account: Address): Promise<Sealed>;
  vaultBalance(account: Address): Promise<Sealed>;
  cusdcBalance(account: Address): Promise<Sealed>;
  usdcBalance(account: Address): Promise<bigint>;
  params(): Promise<Params>;
  /** One batch of a market's orders. */
  batch(id: bigint, index: number): Promise<Batch>;
  /** What bettors in this market chose to make public. */
  reveals(id: bigint): Promise<Reveal[]>;
  deadlines(id: bigint): Promise<Deadlines>;
  /** Bonds the markets contract holds for `account` to withdraw (plain USDC, public). */
  bondCredit(account: Address): Promise<bigint>;
  sealedHandles(id: bigint): Promise<SealedHandles>;
  /** Zama ACL: may `account` decrypt `handle`? (Verify page) */
  isAllowed(handle: Hex, account: Address): Promise<boolean>;
  isPublic(handle: Hex): Promise<boolean>;
  /**
   * Distinct addresses that bet in this market, from the contract's bettorCount(id) view (participation is public,
   * the same fact as the Bet events). `null` when it can't be read.
   */
  bettorCount(id: bigint): Promise<number | null>;
  /** Why a cancelled market was cancelled, from public data; null when this RPC can't tell. */
  voidReason(m: Market): Promise<VoidReason | null>;
  vaultBinding(): Promise<VaultBinding>;
  /**
   * Public-decryption grants ever made by CubraMarkets or CubraVault (Zama ACL AllowedForDecryption events; H-02:
   * there should be none). null where the RPC doesn't serve logs.
   */
  publicGrants(): Promise<{ count: number; fromBlock: bigint } | null>;
}

/** A deposit or withdrawal round's public state (ICubraVaultRounds). Never an amount or a slot's address. */
export interface RoundInfo {
  id: bigint;
  /** Slot indices ever filled, taken-back ones included (what the slot-handle views iterate). */
  slots: number;
  /** Live slots: not refunded or cancelled. The round's real size; the one to show (vault round 2). */
  live: number;
  /** Block time of the first slot; 0 while the round has no slot yet. */
  openedAt: number;
  closed: boolean;
  /** Anyone may close it now. */
  closable: boolean;
  /** Withdrawal rounds: false pays cUSDC, true unwraps to USDC at the destination. */
  toUSDC: boolean;
  /** Stuck: not closed within the stuck timeout of its first slot, so each slot can be taken back. */
  refundable: boolean;
}

export interface RoundRules {
  /** Fewest slots before a round may be closed. */
  min: number;
  /** Most slots; a full round closes by itself. null until the vault reports it. */
  max: number | null;
  /** Seconds after the first slot before a round may be closed. */
  window: number;
  /** Seconds after the first slot after which an unclosed round's slots can be taken back. */
  stuck: number;
}

/** Phase 2 reads (docs/PHASE2.md §3). Views only, no logs. */
export interface RoundReads {
  rules(): Promise<RoundRules>;
  /** The open deposit round, or the one the next deposit opens (slots 0). */
  openDepositRound(): Promise<RoundInfo>;
  depositRound(id: bigint): Promise<RoundInfo>;
  /** The open withdrawal round of a mode, or the one the next request opens. */
  openWithdrawalRound(toUSDC: boolean): Promise<RoundInfo>;
  withdrawalRound(id: bigint): Promise<RoundInfo>;
  counts(): Promise<{ deposit: bigint; withdrawal: bigint }>;
  hasClaimedDepositRound(id: bigint, profile: Address): Promise<boolean>;
  hasBeenPaidOut(id: bigint, destination: Address): Promise<boolean>;
  /** Whether this wallet has a slot in a deposit round, and whether it was refunded (refundDeposit). */
  depositSlotOf(id: bigint, wallet: Address): Promise<{ has: boolean; back: boolean }>;
  /** Whether this profile has a slot in a withdrawal round, and whether it was cancelled (cancelWithdrawal). */
  withdrawalSlotOf(id: bigint, profile: Address): Promise<{ has: boolean; back: boolean }>;
  /** A USDC payout whose unwrap still waits for its public proof (finalize). */
  unwrapPending(id: bigint, destination: Address): Promise<boolean>;
  /** Slot handles, for the ACL check: allowed to the vault only, never public. */
  depositSlot(id: bigint, index: number): Promise<{ who: Hex; amount: Hex }>;
  withdrawalSlot(id: bigint, index: number): Promise<{ who: Hex; amount: Hex }>;
}

export interface CubraActions {
  mintUsdc(amount: bigint, on: OnStage): Promise<void>;
  shield(amount: bigint, on: OnStage): Promise<void>;
  deposit(amount: bigint, on: OnStage): Promise<void>;
  withdraw(amount: bigint, on: OnStage): Promise<void>;
  unshield(amount: bigint, on: OnStage): Promise<void>;
  bet(id: bigint, isYes: boolean, amount: bigint, hideSide: boolean, on: OnStage): Promise<void>;
  /**
   * Claim the connected account's payout or refund. Reads `claimed` first: the keeper claims for every position
   * after settlement (claimFor), and `claim` reverts on a claimed position. Already claimed: no transaction, and
   * the last stage carries the note ALREADY_PAID.
   */
  claim(id: bigint, on: OnStage): Promise<void>;
  createCommunity(q: string, category: string, closeTime: number, criteria: string, on: OnStage): Promise<void>;
  createImported(q: string, category: string, closeTime: number, sourceRef: string, openPrice: number, on: OnStage): Promise<void>;
  proposeOutcome(id: bigint, outcome: boolean, on: OnStage): Promise<void>;
  challenge(id: bigint, on: OnStage): Promise<void>;
  finalize(id: bigint, on: OnStage): Promise<void>;
  decideChallenge(id: bigint, outcome: boolean, on: OnStage): Promise<void>;
  resolve(id: bigint, outcome: boolean, on: OnStage): Promise<void>;
  resolveOverdue(id: bigint, outcome: boolean, on: OnStage): Promise<void>;
  /** Oracle only: end betting on an open market now. */
  closeNow(id: bigint, on: OnStage): Promise<void>;
  /** Send the connected account its credited bonds. */
  withdrawBonds(on: OnStage): Promise<void>;
  /** Take back an order whose batch hasn't been closed for pricing. */
  cancelOrder(id: bigint, on: OnStage): Promise<void>;
  /** Anyone: close the ready batch if needed, get Zama's public decryption of its totals, and move the odds. */
  moveOdds(id: bigint, on: OnStage): Promise<void>;
  /** Make your own side, amount or both public. Never your wallet. */
  reveal(id: bigint, side: boolean, amount: boolean, on: OnStage): Promise<void>;
  /** Public decryption of values their owners made public. */
  publicValues(handles: Hex[]): Promise<Record<Hex, Clear>>;
  /** User decryption of the connected account's own values. Asks for a permit signature when needed. */
  decrypt(items: Sealed[], on: OnStage): Promise<Record<Hex, Clear>>;
  /** Drop this browser's decryption permits for the connected account (the next Reveal asks to sign again). */
  resetPrivate(): Promise<void>;

  // Phase 2 (behind VITE_PHASE2). The wallet signs only shield and depositToRound; the open profile signs the rest.
  /** Wallet: deposit into the open deposit round for `profile` (encrypted). Returns the round it joined. */
  depositToRound(amount: bigint, profile: Address, on: OnStage): Promise<bigint>;
  /** Anyone: close the open deposit round once it is closable. */
  closeDepositRound(on: OnStage): Promise<void>;
  /** Profile: claim from a closed deposit round. */
  claimDepositRound(round: bigint, on: OnStage): Promise<void>;
  /** Several closed deposit rounds in one transaction (vault round 2); their total slots at most maxRoundSize. */
  claimDepositRounds(rounds: bigint[], on: OnStage): Promise<void>;
  /** Profile: file a withdrawal (amount and destination encrypted together). Returns the round it joined. */
  requestWithdrawal(amount: bigint, destination: Address, toUSDC: boolean, on: OnStage): Promise<bigint>;
  /** Anyone: close the open withdrawal round of a mode once it is closable. */
  closeWithdrawalRound(toUSDC: boolean, on: OnStage): Promise<void>;
  /** The relayer: pay a destination out of a closed withdrawal round (it pays the gas). */
  payOut(round: bigint, destination: Address, on: OnStage): Promise<void>;
  /** Wallet, after the stuck timeout of a round that never closed: its deposit back as cUSDC. */
  refundDeposit(round: bigint, on: OnStage): Promise<void>;
  /** Profile, after the stuck timeout of a round that never closed: its request back into the Cubra balance. */
  cancelWithdrawal(round: bigint, on: OnStage): Promise<void>;
  /** The relayer finishes a USDC payout's unwrap (POST /finalize), whoever paid it out. */
  finishPayout(round: bigint, destination: Address, on: OnStage): Promise<void>;
  /** The relayer tops up a one-time address's gas (to move what it was paid), never the wallet. */
  oneTimeGas(round: bigint, destination: Address, on: OnStage): Promise<void>;
}
