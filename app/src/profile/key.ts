/**
 * Profile key v3 (docs/PHASE2.md §2, §7 and §8; P2-H-03, P2-R-03), lazy-loaded with the first profile open. The protocol itself
 * (typed data, signature normalization, word lists, one-time keys) is ./shared/profile.ts, a byte-for-byte copy of
 * services/lib/profile.ts: the app and the services must derive the same keys and names.
 */
import type { Address, Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { profileAccount, profileKeyFromSignature, withdrawalKey } from './shared/profile';

export { checkWalletCanOpenProfile, openProfileTypedData, profileName } from './shared/profile';
export { payoutTypedData, solvePow, type PowChallenge } from './shared/relayerProtocol';

/** profileKey = keccak256(r ‖ low-s [‖ kdf(passphrase)]) of the wallet's EIP-712 OpenProfile signature; only an ECDSA signature by `wallet` counts. */
export const profileKeyFrom = (signature: Hex, ctx: { wallet: Address; chainId: number; vault: Address; passphrase?: string }) =>
  profileKeyFromSignature(signature, ctx);

export const addressOf = (key: Hex): Address => profileAccount(key).address;

/** The private key of one-time withdrawal address number `index`. */
export const oneTimeKey = (profileKey: Hex, index: number): Hex => withdrawalKey(profileKey, index);

export const oneTimeAddress = (profileKey: Hex, index: number): Address => privateKeyToAccount(oneTimeKey(profileKey, index)).address;
