// The relayer's request protocol (docs/PHASE2.md §7, challenger P2-M-04), shared by the relayer and the app. Pure
// functions over viem only, so the app can import this file as is or copy it byte for byte.
//
// Proof of work. The relayer spends its own BNB on /gas and /payout, so a request must carry a small proof of work:
// the client asks GET /pow?route=<route>&subject=<address> for a challenge, then finds a nonce such that
//
//   keccak256(utf8("cubra-pow-v1|" + challenge + "|" + route + "|" + lowercase(subject) + "|" + decimal(nonce)))
//
// starts with `bits` zero bits. The challenge is issued and MAC'd by the relayer (expiry, difficulty, route), works
// once, and is bound to the route and subject, so a solved proof can't be reused for another address. Difficulty
// is per route (GET /config shows it): light for a signed payout, heavier for /gas and unsigned payouts.
//
// Signed payouts. /payout for destination D is cheap only when D itself signs EIP-712 typed data
//   domain { name: "Cubra", version: "2", chainId, verifyingContract: <vault> }
//   Payout(uint256 round, address destination)
// The app's one-time withdrawal key (lib/profile.ts withdrawalKey) is D's key, so it can always sign. Any other
// destination (an exchange address, a hardware wallet) pays the heavier proof of work and a tighter rate limit.
import { hashTypedData, keccak256, recoverAddress, stringToHex, type Address, type Hex } from 'viem';

export const POW_VERSION = 'cubra-pow-v1';

/** gas: POST /gas. payout: POST /payout with the destination's signature. payout-open: POST /payout without it. */
export type PowRoute = 'gas' | 'payout' | 'payout-open';
export const POW_ROUTES: readonly PowRoute[] = ['gas', 'payout', 'payout-open'];

/** What GET /pow answers. */
export interface PowChallenge {
  route: PowRoute;
  subject: Address;
  challenge: string;
  bits: number;
  /** Unix seconds. */
  expiresAt: number;
}

/** What a request carries in its `pow` field. */
export interface PowSolution {
  challenge: string;
  nonce: string;
}

export function powDigest(challenge: string, route: PowRoute, subject: Address, nonce: bigint | number | string): Hex {
  return keccak256(stringToHex(`${POW_VERSION}|${challenge}|${route}|${subject.toLowerCase()}|${BigInt(nonce).toString(10)}`));
}

export function leadingZeroBits(h: Hex): number {
  let n = 0;
  for (let i = 2; i < h.length; i++) {
    const d = parseInt(h[i], 16);
    if (d === 0) {
      n += 4;
      continue;
    }
    return n + Math.clz32(d) - 28;
  }
  return n;
}

export function checkPow(challenge: string, route: PowRoute, subject: Address, nonce: bigint | number | string, bits: number): boolean {
  if (!/^[0-9]{1,20}$/.test(String(nonce))) return false;
  return leadingZeroBits(powDigest(challenge, route, subject, nonce)) >= bits;
}

/**
 * Finds a nonce for challenge `c`. Yields to the event loop every `yieldEvery` tries, so a page stays responsive;
 * expect about 2^bits tries. Throws if it takes more than `maxTries`.
 */
export async function solvePow(c: PowChallenge, opts: { yieldEvery?: number; maxTries?: number } = {}): Promise<PowSolution> {
  const yieldEvery = opts.yieldEvery ?? 4096;
  const maxTries = opts.maxTries ?? 2 ** Math.min(c.bits + 6, 40);
  // Same bytes as powDigest, without hex round trips: utf8(prefix) ‖ utf8(decimal nonce).
  const enc = new TextEncoder();
  const prefix = enc.encode(`${POW_VERSION}|${c.challenge}|${c.route}|${c.subject.toLowerCase()}|`);
  const buf = new Uint8Array(prefix.length + 20);
  buf.set(prefix);
  for (let n = 0; n < maxTries; n++) {
    const digits = enc.encode(String(n));
    buf.set(digits, prefix.length);
    if (zeroBits(keccak256(buf.subarray(0, prefix.length + digits.length), 'bytes')) >= c.bits) return { challenge: c.challenge, nonce: String(n) };
    if (n % yieldEvery === yieldEvery - 1) await new Promise((r) => setTimeout(r, 0));
  }
  throw new Error(`no proof of work found in ${maxTries} tries`);
}

function zeroBits(h: Uint8Array): number {
  let n = 0;
  for (const b of h) {
    if (b === 0) {
      n += 8;
      continue;
    }
    return n + Math.clz32(b) - 24;
  }
  return n;
}

// ---------------------------------------------------------------- signed payouts (EIP-712)

export const PAYOUT_TYPES = {
  Payout: [
    { name: 'round', type: 'uint256' },
    { name: 'destination', type: 'address' },
  ],
} as const;

/** The typed data a destination signs for POST /payout (viem: account.signTypedData(payoutTypedData(...))). */
export function payoutTypedData(chainId: number, vault: Address, round: bigint | number, destination: Address) {
  return {
    domain: { name: 'Cubra', version: '2', chainId, verifyingContract: vault },
    types: PAYOUT_TYPES,
    primaryType: 'Payout' as const,
    message: { round: BigInt(round), destination },
  };
}

/** Whether `signature` is `destination`'s ECDSA signature of payoutTypedData(chainId, vault, round, destination). */
export async function isPayoutSignedByDestination(
  signature: Hex,
  ctx: { chainId: number; vault: Address; round: bigint | number; destination: Address },
): Promise<boolean> {
  if (!/^0x[0-9a-fA-F]{130}$/.test(signature)) return false; // 65 bytes (r ‖ s ‖ v)
  try {
    const signer = await recoverAddress({ hash: hashTypedData(payoutTypedData(ctx.chainId, ctx.vault, ctx.round, ctx.destination)), signature });
    return signer.toLowerCase() === ctx.destination.toLowerCase();
  } catch {
    return false;
  }
}
