// Phase 2 profile keys, v3 (docs/PHASE2.md §2, §7 and §8; challenger P2-H-03, P2-R-03). Nothing here sends a transaction: a
// profile is derived from ONE wallet signature over EIP-712 typed data, kept in memory only, and recovered by
// signing again on any device.
//
//   signature        = the wallet's EIP-712 signature of OpenProfile (domain: Cubra, version 3, chainId, vault)
//   profileKey       = keccak256(r ‖ s), or keccak256(r ‖ s ‖ kdf(passphrase)) with the optional passphrase;
//                      s normalized to low-s, v ignored: the 65-byte and the 64-byte (EIP-2098) forms give the same
//                      key. Only an ECDSA signature that recovers to the wallet counts; wallets
//                      with code (ERC-1271 / ERC-6492 smart wallets) are refused, except an EIP-7702 delegation
//                      (code 0xef0100 ‖ address), whose own EOA key signs.
//   profile name     = adjective + animal + "-" + 3 hex chars of the profile address (display only)
//   withdrawal key i = keccak256(profileKey ‖ "withdraw" ‖ uint256(i))   (one-time withdrawal addresses)
//   kdf(passphrase)  = PBKDF2-HMAC-SHA256(NFKC(passphrase), salt, 600000 iterations, 32 bytes), salt =
//                      utf8("cubra-profile-passphrase-v1|" ‖ chainId ‖ "|" ‖ lowercase(vault) ‖ "|" ‖ lowercase(wallet))
//                      (WebCrypto, in browsers and Node). An empty passphrase means none.
//
// v3 (P2-R-03): the warning tells the user to check the site address in the wallet's prompt, since any site can
// ask for the same typed data; the optional passphrase means a phished signature alone doesn't give the key. Only
// the user knows the passphrase: nothing stores it (a backup notes that the profile has one, never what it is).
//
// The domain binds the key to one chain and one vault: wallets show the requesting site, the Cubra domain and the
// warning, so another site can't quietly ask for "the same signature"; a new vault means new profiles (intended:
// balances live in the vault). Custodial and MPC wallets can compute the key themselves; that is inherent to
// deriving a key from a signature.
//
// The profile key is a normal secp256k1 private key: the profile is a normal account that sends its own
// transactions, and the same key is the Zama SDK signer for its encrypted inputs (user = profile) and its user
// decryptions. The wallet signs only shield and deposit.
//
// Pure functions over viem only, so the app can import this file as is or copy it byte for byte: the typed data,
// the normalization, the word lists and the encodings below are protocol. Changing any of them changes every
// user's profile, so they are versioned and must never be edited in place.
import {
  compactSignatureToSignature,
  concat,
  hashTypedData,
  keccak256,
  numberToHex,
  parseCompactSignature,
  parseSignature,
  recoverAddress,
  serializeSignature,
  stringToHex,
  toHex,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem';
import { privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts';

/** secp256k1 group order n: a private key must be in [1, n-1]. */
export const SECP256K1_N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const HALF_N = SECP256K1_N / 2n;

// ---------------------------------------------------------------- what the wallet signs (EIP-712, key v2)

export const OPEN_PROFILE_TYPES = {
  OpenProfile: [
    { name: 'purpose', type: 'string' },
    { name: 'warning', type: 'string' },
  ],
} as const;

export const OPEN_PROFILE_MESSAGE = {
  purpose: 'Open my private Cubra profile',
  warning:
    'This signature is the key to your Cubra profile and its funds. Before you sign, check that the site address your wallet shows is the Cubra app. Never sign it for any other site.',
} as const;

/** The exact typed data for the wallet's eth_signTypedData_v4 (viem: walletClient.signTypedData({ account, ...this })). */
export function openProfileTypedData(chainId: number, vault: Address) {
  return {
    domain: { name: 'Cubra', version: '3', chainId, verifyingContract: vault },
    types: OPEN_PROFILE_TYPES,
    primaryType: 'OpenProfile' as const,
    message: OPEN_PROFILE_MESSAGE,
  };
}

export class InvalidProfileKeyError extends Error {
  constructor(what: string) {
    super(`${what} is not a usable secp256k1 key (0 or >= n). Practically never happens: sign again.`);
    this.name = 'InvalidProfileKeyError';
  }
}

export class ProfileSignatureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProfileSignatureError';
  }
}

function checkKey(k: Hex, what: string): Hex {
  const v = BigInt(k);
  if (v === 0n || v >= SECP256K1_N) throw new InvalidProfileKeyError(what);
  return k;
}

/**
 * r and low-s from a 65-byte (r ‖ s ‖ v) or 64-byte EIP-2098 (r ‖ yParityAndS) signature, with the yParity that
 * goes with low-s (flipped when s was high), so the normalized signature still recovers to the same signer.
 */
export function normalizeSignature(signature: Hex): { r: Hex; s: Hex; yParity: 0 | 1 } {
  if (!/^0x([0-9a-fA-F]{128}|[0-9a-fA-F]{130})$/.test(signature))
    throw new ProfileSignatureError(
      'expected a 65-byte or 64-byte (EIP-2098) ECDSA signature; smart-wallet signatures (ERC-1271 / ERC-6492) are not supported',
    );
  const sig = signature.length === 130 ? compactSignatureToSignature(parseCompactSignature(signature)) : parseSignature(signature);
  const r = BigInt(sig.r);
  let s = BigInt(sig.s);
  let yParity: 0 | 1 = sig.yParity === 1 ? 1 : 0;
  if (r === 0n || r >= SECP256K1_N || s === 0n || s >= SECP256K1_N) throw new ProfileSignatureError('signature r or s out of range');
  if (s > HALF_N) {
    s = SECP256K1_N - s;
    yParity = yParity === 1 ? 0 : 1;
  }
  return { r: toHex(r, { size: 32 }), s: toHex(s, { size: 32 }), yParity };
}

export const PASSPHRASE_KDF = { name: 'PBKDF2', hash: 'SHA-256', iterations: 600_000, salt: 'cubra-profile-passphrase-v1' } as const;

/** kdf(passphrase) above, or undefined for no passphrase (empty after NFKC). 32 bytes. */
export async function passphraseKdf(passphrase: string | undefined, ctx: { wallet: Address; chainId: number; vault: Address }): Promise<Hex | undefined> {
  const p = (passphrase ?? '').normalize('NFKC');
  if (p === '') return undefined;
  const enc = new TextEncoder();
  const salt = enc.encode(`${PASSPHRASE_KDF.salt}|${ctx.chainId}|${ctx.vault.toLowerCase()}|${ctx.wallet.toLowerCase()}`);
  const subtle = globalThis.crypto.subtle;
  const base = await subtle.importKey('raw', enc.encode(p), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle.deriveBits({ name: 'PBKDF2', hash: PASSPHRASE_KDF.hash, salt, iterations: PASSPHRASE_KDF.iterations }, base, 256);
  return toHex(new Uint8Array(bits));
}

/**
 * profileKey from the wallet's signature of openProfileTypedData(chainId, vault), with the optional passphrase.
 * Throws ProfileSignatureError unless the normalized signature recovers to `wallet` by ECDSA, InvalidProfileKeyError
 * for a key of 0 or >= n. Call checkWalletCanOpenProfile first, to refuse smart wallets with a clear message.
 */
export async function profileKeyFromSignature(
  signature: Hex,
  ctx: { wallet: Address; chainId: number; vault: Address; passphrase?: string },
): Promise<Hex> {
  const { r, s, yParity } = normalizeSignature(signature);
  const hash = hashTypedData(openProfileTypedData(ctx.chainId, ctx.vault));
  const signer = await recoverAddress({ hash, signature: serializeSignature({ r, s, yParity }) });
  if (signer.toLowerCase() !== ctx.wallet.toLowerCase())
    throw new ProfileSignatureError('the signature does not recover to this wallet by ECDSA (smart-wallet and ERC-6492 signatures are not supported)');
  const kdf = await passphraseKdf(ctx.passphrase, ctx);
  return checkKey(keccak256(kdf ? concat([r, s, kdf]) : concat([r, s])), 'profile key');
}

/** EIP-7702 delegation designator: 0xef0100 ‖ 20-byte address (23 bytes). */
export function isEip7702Delegation(code: Hex | undefined): boolean {
  return !!code && /^0xef0100[0-9a-fA-F]{40}$/.test(code);
}

/**
 * Refuses wallets with code: ERC-1271 / ERC-6492 smart wallets don't sign with one ECDSA key, so the profile key
 * could be neither recovered nor kept secret. An EIP-7702 delegated EOA signs with its own key: accepted.
 */
export async function checkWalletCanOpenProfile(client: Pick<PublicClient, 'getCode'>, wallet: Address): Promise<void> {
  const code = await client.getCode({ address: wallet });
  if (!code || code === '0x' || isEip7702Delegation(code)) return;
  throw new ProfileSignatureError(
    'smart-contract wallets (ERC-1271 / ERC-6492) cannot open a Cubra profile: use a regular wallet (EOA) or an EIP-7702 account',
  );
}

/** The profile as a local viem account (sign transactions, the SDK's EIP-712 permits). */
export function profileAccount(profileKey: Hex): PrivateKeyAccount {
  return privateKeyToAccount(checkKey(profileKey, 'profile key'));
}

/** Anything that can eth_signTypedData_v4 for `address`: a viem local account, or a small adapter over a wallet client. */
export interface TypedDataSigner {
  address: Address;
  signTypedData(typedData: ReturnType<typeof openProfileTypedData>): Promise<Hex>;
}

/**
 * Opens the profile: checks the wallet has no code (or is a 7702 delegation), asks for the signature twice and
 * derives the key from each. `deterministic` false means recovery by signing again won't work for this wallet: the
 * app says so and offers the key backup before any deposit (§2).
 */
export async function openProfile(
  wallet: TypedDataSigner,
  ctx: { chainId: number; vault: Address; client: Pick<PublicClient, 'getCode'>; passphrase?: string },
): Promise<{ key: Hex; account: PrivateKeyAccount; name: string; deterministic: boolean }> {
  await checkWalletCanOpenProfile(ctx.client, wallet.address);
  const td = openProfileTypedData(ctx.chainId, ctx.vault);
  const at = { wallet: wallet.address, chainId: ctx.chainId, vault: ctx.vault, passphrase: ctx.passphrase };
  const k1 = await profileKeyFromSignature(await wallet.signTypedData(td), at);
  const k2 = await profileKeyFromSignature(await wallet.signTypedData(td), at);
  const account = profileAccount(k1);
  return { key: k1, account, name: profileName(account.address), deterministic: k1 === k2 };
}

// ---------------------------------------------------------------- name (display only)

/** Word lists (unchanged by key v2): 64 each, lowercase a-z. The app copies them verbatim (P2-L-02). Never edit in place. */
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
