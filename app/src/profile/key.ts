/**
 * The private profile key (docs/PHASE2.md §2). App only, nothing on-chain:
 * - profileKey = keccak256(signature) of a fixed EIP-191 message signed by the wallet;
 * - the profile is the account of that key: it bets, claims, withdraws and decrypts, and sends its own transactions;
 * - one-time withdrawal addresses: keccak256(profileKey ‖ "withdraw" ‖ index) as a private key.
 * Keys live in memory only. Signing the same message again recovers the profile on any device.
 */
import { encodePacked, getAddress, keccak256, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

/** secp256k1 group order: a private key must be in [1, n-1]. */
const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;

function checkKey(key: Hex): Hex {
  const k = BigInt(key);
  if (k === 0n || k >= N) throw new Error('This signature gives an unusable key. Sign again, or use a backup.');
  return key;
}

export function profileKeyFrom(signature: Hex): Hex {
  return checkKey(keccak256(signature));
}

export function addressOf(key: Hex): Address {
  return privateKeyToAccount(checkKey(key)).address;
}

/** The private key of one-time withdrawal address number `index`. */
export function oneTimeKey(profileKey: Hex, index: number): Hex {
  return checkKey(keccak256(encodePacked(['bytes32', 'string', 'uint256'], [profileKey, 'withdraw', BigInt(index)])));
}

export function oneTimeAddress(profileKey: Hex, index: number): Address {
  return addressOf(oneTimeKey(profileKey, index));
}

const ADJ = [
  'silent', 'quiet', 'hidden', 'veiled', 'misty', 'shady', 'still', 'hushed', 'velvet', 'frosted',
  'midnight', 'shadow', 'cloaked', 'dusky', 'lunar', 'stealthy', 'masked', 'secret', 'sleek', 'calm',
  'amber', 'cobalt', 'ivory', 'onyx', 'silver', 'golden', 'smoky', 'dim', 'pale', 'deep', 'soft', 'swift',
] as const;
const ANIMAL = [
  'fox', 'owl', 'lynx', 'heron', 'otter', 'raven', 'wolf', 'moth', 'hare', 'seal', 'crane', 'viper', 'mink', 'bat',
  'koi', 'puma', 'stoat', 'swift', 'wren', 'yak', 'ibis', 'orca', 'gecko', 'finch', 'panda', 'tapir', 'egret', 'marten',
  'kite', 'newt', 'lemur', 'bison',
] as const;

/** A display pseudonym from the profile address: adjective + animal + 3 hex characters (e.g. silentfox-3f2). */
export function profileName(address: Address): string {
  const h = keccak256(getAddress(address));
  const a = ADJ[parseInt(h.slice(2, 4), 16) % ADJ.length];
  const b = ANIMAL[parseInt(h.slice(4, 6), 16) % ANIMAL.length];
  return `${a}${b}-${address.slice(2, 5).toLowerCase()}`;
}
