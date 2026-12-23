// Phase 2 profile keys (docs/PHASE2.md §2). Nothing here touches the chain: a profile is derived from ONE wallet
// signature, kept in memory only, and recovered by signing again on any device.
//
//   profileKey      = keccak256(signature over PROFILE_MESSAGE, EIP-191 personal_sign)
//   profile name    = adjective + animal + "-" + 3 hex chars of the profile address (display only)
//   withdrawal key i = keccak256(profileKey ‖ "withdraw" ‖ uint256(i))   (one-time withdrawal addresses)
//
// The profile key is a normal secp256k1 private key: the profile is a normal account that sends its own
// transactions, and the same key is the Zama SDK signer for its encrypted inputs (user = profile) and its user
// decryptions. The wallet signs only shield and deposit.
//
// Pure functions over viem only, so the app can import this file as is (or copy it byte for byte): the message,
// the word lists and the encodings below are part of the protocol. Changing any of them changes every user's
// profile address or name, so they are versioned (`v1`) and must never be edited in place.
import { concat, keccak256, numberToHex, stringToHex, toHex, type Address, type Hex } from 'viem';
import { privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts';

/** The exact message the wallet signs (EIP-191). Byte for byte; "\n\n" is two newlines. */
export const PROFILE_MESSAGE =
  "Cubra profile v1\n\nSign to open your private Cubra profile. This doesn't send a transaction or cost anything. Only sign this on the Cubra app.";

/** secp256k1 group order n: a private key must be in [1, n-1]. */
export const SECP256K1_N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;

export class InvalidProfileKeyError extends Error {
  constructor(what: string) {
    super(`${what} is not a usable secp256k1 key (0 or >= n). Practically never happens: sign again.`);
    this.name = 'InvalidProfileKeyError';
  }
}

function checkKey(k: Hex, what: string): Hex {
  const v = BigInt(k);
  if (v === 0n || v >= SECP256K1_N) throw new InvalidProfileKeyError(what);
  return k;
}

/** A 65-byte hex signature, lowercased so two encodings of the same bytes hash the same. */
function normSig(sig: Hex): Hex {
  if (!/^0x[0-9a-fA-F]{130}$/.test(sig)) throw new Error('expected a 65-byte 0x-hex signature (r ‖ s ‖ v)');
  return sig.toLowerCase() as Hex;
}

/** profileKey = keccak256(signature). Throws InvalidProfileKeyError for 0 or >= n. */
export function profileKeyFromSignature(signature: Hex): Hex {
  return checkKey(keccak256(normSig(signature)), 'profile key');
}

/** The profile as a local viem account (sign transactions, the SDK's EIP-712 permits). */
export function profileAccount(profileKey: Hex): PrivateKeyAccount {
  return privateKeyToAccount(checkKey(profileKey, 'profile key'));
}

/**
 * Determinism check (§2): some wallets don't sign deterministically (RFC 6979). The app asks for the signature
 * twice on first use; if this returns false, recovery by signing again won't work for that wallet, so the app
 * says so and offers a key backup before any deposit.
 */
export function signaturesMatch(a: Hex, b: Hex): boolean {
  return normSig(a) === normSig(b);
}

/** Anything that can personal_sign (a viem local account, a wallet client bound to an account). */
export interface MessageSigner {
  signMessage(args: { message: string }): Promise<Hex>;
}

/** Signs PROFILE_MESSAGE twice and derives the profile. `deterministic` false: offer a key backup. */
export async function openProfile(wallet: MessageSigner): Promise<{ key: Hex; account: PrivateKeyAccount; name: string; deterministic: boolean }> {
  const s1 = await wallet.signMessage({ message: PROFILE_MESSAGE });
  const s2 = await wallet.signMessage({ message: PROFILE_MESSAGE });
  const key = profileKeyFromSignature(s1);
  const account = profileAccount(key);
  return { key, account, name: profileName(account.address), deterministic: signaturesMatch(s1, s2) };
}

// ---------------------------------------------------------------- name (display only)

/** v1 word lists: 64 each, lowercase a-z, no word is a prefix-collision of another. Never edit in place. */
// prettier-ignore
export const ADJECTIVES_V1 = [
  'silent', 'hidden', 'quiet', 'misty', 'velvet', 'shadow', 'lunar', 'amber', 'arctic', 'azure', 'brisk', 'calm',
  'cedar', 'cobalt', 'coral', 'cosmic', 'crimson', 'dusky', 'ember', 'fabled', 'frosty', 'gentle', 'gilded',
  'glassy', 'golden', 'hazel', 'hollow', 'indigo', 'ivory', 'jade', 'keen', 'lively', 'mellow', 'mossy', 'nimble',
  'noble', 'ocean', 'olive', 'onyx', 'pale', 'plush', 'polar', 'quartz', 'rapid', 'rustic', 'sable', 'sandy',
  'scarlet', 'serene', 'silver', 'sleek', 'smoky', 'solar', 'stellar', 'stormy', 'sunny', 'swift', 'tidal', 'umber',
  'vivid', 'wild', 'windy', 'woven', 'zesty',
] as const;
// prettier-ignore
export const ANIMALS_V1 = [
  'fox', 'owl', 'lynx', 'otter', 'heron', 'wolf', 'raven', 'badger', 'bison', 'crane', 'dingo', 'eagle', 'egret',
  'falcon', 'ferret', 'finch', 'gecko', 'hare', 'hawk', 'ibis', 'jackal', 'koala', 'lemur', 'marten', 'mink',
  'moose', 'newt', 'ocelot', 'orca', 'panda', 'puffin', 'quail', 'robin', 'seal', 'shrew', 'sloth', 'stoat', 'swan',
  'tapir', 'tiger', 'toad', 'trout', 'viper', 'walrus', 'wombat', 'yak', 'zebra', 'beaver', 'cobra', 'dove', 'elk',
  'gull', 'ibex', 'kiwi', 'llama', 'mole', 'narwhal', 'oriole', 'pika', 'rook', 'skink', 'tern', 'vole', 'wren',
] as const;

/**
 * Display name from the profile address: adjective + animal + "-" + the address's first 3 hex digits, e.g.
 * `silentfox-3f2` (matches the "0x3f2…" the app shows). The words come from keccak256(address bytes), so they
 * reveal nothing the address doesn't.
 */
export function profileName(address: Address): string {
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) throw new Error('expected an address');
  const h = keccak256(address.toLowerCase() as Hex);
  const a = ADJECTIVES_V1[parseInt(h.slice(2, 4), 16) % ADJECTIVES_V1.length];
  const b = ANIMALS_V1[parseInt(h.slice(4, 6), 16) % ANIMALS_V1.length];
  return `${a}${b}-${address.slice(2, 5).toLowerCase()}`;
}

// ---------------------------------------------------------------- one-time withdrawal addresses

/**
 * Private key of one-time withdrawal address `index` (0, 1, 2, ...):
 * keccak256(profileKey (32 bytes) ‖ utf8("withdraw") ‖ index as uint256 big-endian (32 bytes)).
 * The app increments the index for each withdrawal and can show and export each key.
 */
export function withdrawalKey(profileKey: Hex, index: number | bigint): Hex {
  const i = BigInt(index);
  if (i < 0n) throw new Error('withdrawal index must be >= 0');
  checkKey(profileKey, 'profile key');
  const k = keccak256(concat([toHex(BigInt(profileKey), { size: 32 }), stringToHex('withdraw'), numberToHex(i, { size: 32 })]));
  return checkKey(k, `withdrawal key ${i}`);
}

export function withdrawalAccount(profileKey: Hex, index: number | bigint): PrivateKeyAccount {
  return privateKeyToAccount(withdrawalKey(profileKey, index));
}
