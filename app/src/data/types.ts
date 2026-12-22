import type { Address, Hex } from 'viem';

/** Mirrors ICubraMarkets.MarketKind. */
export const MarketKind = { Imported: 0, Community: 1 } as const;
export type MarketKind = (typeof MarketKind)[keyof typeof MarketKind];

/** Mirrors ICubraMarkets.MarketState. */
export const MarketState = {
  Open: 0,
  CheckRequested: 1,
  Voided: 2,
  AwaitingOutcome: 3,
  Proposed: 4,
  Challenged: 5,
  Resolved: 6,
  Settling: 7,
  Settled: 8,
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
  settleDone: number;
  settleTotal: number;
}

export interface Position {
  stakeYes: Hex;
  stakeNo: Hex;
  claimed: boolean;
  publicYes: boolean;
  publicNo: boolean;
}

export interface Params {
  oracle: Address;
  /** The markets contract's owner (team multisig): creates imported markets, decides challenges. */
  admin: Address;
  bondToken: Address;
  creatorBond: bigint;
  challengeBond: bigint;
  challengeWindow: number;
  creatorDeadline: number;
  feeBps: number;
  minBettors: number;
  minStake: bigint;
  settleStepsPerTx: number;
  resolutionTimeout: number;
}

/** Community deadlines, unix seconds; 0 when not applicable. */
export interface Deadlines {
  proposeBy: number;
  challengeUntil: number;
  voidableAfter: number;
}

/** Handles nobody may decrypt (pools, qualifying counters, multiplier). For the public ACL check. */
export interface SealedHandles {
  poolYes: Hex;
  poolNo: Hex;
  qualYes: Hex;
  qualNo: Hex;
  multiplier: Hex;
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
  | 'done';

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
  minimumCheck(id: bigint): Promise<Hex>;
  deadlines(id: bigint): Promise<Deadlines>;
  sealedHandles(id: bigint): Promise<SealedHandles>;
  /** Zama ACL: may `account` decrypt `handle`? (Verify page) */
  isAllowed(handle: Hex, account: Address): Promise<boolean>;
  isPublic(handle: Hex): Promise<boolean>;
}

export interface CubraActions {
  mintUsdc(amount: bigint, on: OnStage): Promise<void>;
  shield(amount: bigint, on: OnStage): Promise<void>;
  deposit(amount: bigint, on: OnStage): Promise<void>;
  withdraw(amount: bigint, on: OnStage): Promise<void>;
  unshield(amount: bigint, on: OnStage): Promise<void>;
  bet(id: bigint, isYes: boolean, amount: bigint, hideSide: boolean, on: OnStage): Promise<void>;
  claim(id: bigint, on: OnStage): Promise<void>;
  createCommunity(q: string, category: string, closeTime: number, criteria: string, on: OnStage): Promise<void>;
  createImported(q: string, category: string, closeTime: number, sourceRef: string, on: OnStage): Promise<void>;
  proposeOutcome(id: bigint, outcome: boolean, on: OnStage): Promise<void>;
  challenge(id: bigint, on: OnStage): Promise<void>;
  finalize(id: bigint, on: OnStage): Promise<void>;
  decideChallenge(id: bigint, outcome: boolean, on: OnStage): Promise<void>;
  resolve(id: bigint, outcome: boolean, on: OnStage): Promise<void>;
  resolveOverdue(id: bigint, outcome: boolean, on: OnStage): Promise<void>;
  requestMinimumCheck(id: bigint, on: OnStage): Promise<void>;
  finalizeMinimumCheck(id: bigint, on: OnStage): Promise<void>;
  settleStep(id: bigint, maxSteps: number, on: OnStage): Promise<void>;
  /** User decryption of the connected account's own values. Asks for a permit signature when needed. */
  decrypt(items: Sealed[], on: OnStage): Promise<Record<Hex, Clear>>;
  /** Drop this browser's decryption permits for the connected account (the next Reveal asks to sign again). */
  resetPrivate(): Promise<void>;
}
