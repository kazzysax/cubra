/**
 * The open private profile (docs/PHASE2.md §2), in memory only. It is never written to storage: signing the profile
 * message again recovers it. What this browser keeps in localStorage, under tags that are hashes and never an
 * address: whether this wallet signs the same way twice, the next one-time address index, and the rounds this
 * browser still has to claim or pay out (round numbers, a one-time address index or a typed destination).
 */
import { useSyncExternalStore } from 'react';
import { getAddress, isAddress, isHex, type Address, type Hex } from 'viem';
import { localTag } from './tags';

/** Key derivation (secp256k1) loads with the first profile open, never with the app. */
type KeyMod = typeof import('./key');
let K: KeyMod | undefined;
const loadKey = async (): Promise<KeyMod> => (K ??= await import('./key'));

export type Determinism = 'unknown' | 'same' | 'differs';

export interface ProfileState {
  status: 'locked' | 'opening' | 'open';
  /** The wallet that opened it. A wallet change locks the profile. */
  wallet?: Address;
  key?: Hex;
  address?: Address;
  name?: string;
  /** Does this wallet give the same signature twice? Checked on first use (PHASE2 §2). */
  determinism: Determinism;
  /** A backup was downloaded or the profile was opened from one, in this session. */
  backedUp: boolean;
  /** Opened with a passphrase mixed into the key (P2-R-03). The passphrase itself is never kept. */
  passphrase?: boolean;
  /** How many signatures the current open is waiting for (1 or 2), for the panel's copy. */
  signing?: 1 | 2;
  error?: string;
}

const LOCKED: ProfileState = { status: 'locked', determinism: 'unknown', backedUp: false };
let state: ProfileState = LOCKED;
const ls = new Set<() => void>();
function set(next: ProfileState) {
  state = next;
  for (const l of ls) l();
}
const sub = (l: () => void) => {
  ls.add(l);
  return () => void ls.delete(l);
};
export const profileState = () => state;

export function useProfile(): ProfileState {
  return useSyncExternalStore(sub, profileState);
}

const get = (k: string) => globalThis.localStorage?.getItem(k) ?? null;
const put = (k: string, v: string) => globalThis.localStorage?.setItem(k, v);

// Key v2 is bound to (chain, vault): a new vault means a new profile, so the flags are per wallet and per vault.
const detKey = (wallet: Address) => `cubra.p2.det2.${localTag(wallet, 'det2')}`;
export function determinismOf(wallet: Address): Determinism {
  const v = get(detKey(wallet));
  return v === 'same' || v === 'differs' ? v : 'unknown';
}

function opened(k: KeyMod, wallet: Address, key: Hex, determinism: Determinism, backedUp: boolean, passphrase = false) {
  const address = k.addressOf(key);
  // Revealed values reset with the actor: useMe keys them by wallet, chain and open profile.
  set({ status: 'open', wallet, key, address, name: k.profileName(address), determinism, backedUp, passphrase });
}

const ppKey = (wallet: Address) => `cubra.p2.pp.${localTag(wallet, 'pp')}`;
/** This browser opened this wallet's profile with a passphrase before (the fact only, never the passphrase). */
export function usesPassphrase(wallet: Address | undefined): boolean {
  return wallet !== undefined && get(ppKey(wallet)) === '1';
}

/** How the wallet signs, and what the chain says (the caller knows the mode: demo, local or testnet). */
export interface ProfileOpener {
  chainId: number;
  vault: Address;
  /** The address the signature must recover to (the wallet; demo: its stand-in signer). */
  signer: Address;
  /** eth_signTypedData_v4 of the OpenProfile typed data. */
  sign: (typedData: ReturnType<KeyMod['openProfileTypedData']>) => Promise<Hex>;
  /** Refuses smart-contract wallets (ERC-1271 / ERC-6492); EIP-7702 delegations pass. */
  check?: (k: KeyMod) => Promise<void>;
  /** The deposit round count now, and whether this profile has sent a transaction (a profile in use, being recovered). */
  history?: (profile: Address) => Promise<{ count: bigint; used: boolean }>;
}

/**
 * Open the profile with the wallet's EIP-712 OpenProfile signature (key v2). On this wallet's first use, ask twice:
 * some wallets don't sign deterministically, and then signing again would not recover the same profile.
 */
export async function openProfile(wallet: Address, o: ProfileOpener, passphrase?: string): Promise<void> {
  const known = determinismOf(wallet);
  const withPassphrase = (passphrase ?? '').normalize('NFKC') !== '';
  try {
    set({ ...LOCKED, status: 'opening', wallet, determinism: known, signing: 1 });
    const k = await loadKey();
    await o.check?.(k);
    const td = k.openProfileTypedData(o.chainId, o.vault);
    const ctx = { wallet: o.signer, chainId: o.chainId, vault: o.vault, passphrase };
    const key = await k.profileKeyFrom(await o.sign(td), ctx);
    let det = known;
    if (det === 'unknown') {
      set({ ...state, signing: 2 });
      // Compared after normalization: the 65-byte and 64-byte forms of one signature give one key.
      det = (await k.profileKeyFrom(await o.sign(td), ctx)) === key ? 'same' : 'differs';
      put(detKey(wallet), det);
    }
    const address = k.addressOf(key);
    if (firstRoundOf(address) === undefined && o.history) {
      // P2-H-01: claims start at the profile's first round. A brand-new profile starts at the current round; a
      // profile already in use (recovered on this device) starts at round 0.
      const h = await o.history(address).catch(() => undefined);
      // The latest round (count - 1) is included: it may be the open one the wallet deposits into next. P2-R-04: a
      // new profile starts 1 to 5 rounds earlier still, at random (those credit 0), so its first claim doesn't
      // point at wallets whose first deposit is in that round.
      if (h) {
        const early = BigInt(1 + (globalThis.crypto.getRandomValues(new Uint8Array(1))[0] % 5));
        const start = h.count - 1n - early;
        put(firstKey(address), (known === 'unknown' && !h.used && start > 0n ? start : 0n).toString());
      }
    }
    // Only the fact is kept, under a hashed tag, so the app asks for the passphrase next time.
    if (withPassphrase) put(ppKey(wallet), '1');
    opened(k, wallet, key, det, false, withPassphrase);
  } catch (e) {
    set({ ...LOCKED, wallet, determinism: known, error: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}

// ---------------------------------------------------------------- the first deposit round to claim from (P2-H-01)

const firstKey = (profile: Address) => `cubra.p2.first.${localTag(profile, 'first')}`;
function firstRoundOf(profile: Address): bigint | undefined {
  const v = get(firstKey(profile));
  return v !== null && /^\d+$/.test(v) ? BigInt(v) : undefined;
}
/** The first deposit round this profile claims from: every closed round since it is claimed, not just the wallet's. */
export function firstRound(): bigint {
  return (state.address && firstRoundOf(state.address)) ?? 0n;
}

export function lockProfile() {
  set(LOCKED);
}

/** The backup file: the profile key itself. Whoever holds it controls the profile. */
export function backupFile(): { name: string; text: string } {
  if (state.status !== 'open' || !state.key || !state.address) throw new Error('Open your profile first.');
  set({ ...state, backedUp: true });
  const text = JSON.stringify(
    {
      kind: 'cubra-profile',
      v: 3,
      address: state.address,
      key: state.key,
      nextOneTime: nextOneTimeIndex(),
      firstRound: firstRound().toString(),
      // That the profile has a passphrase, never the passphrase: the key above already includes it.
      passphrase: Boolean(state.passphrase),
    },
    null,
    2,
  );
  return { name: `cubra-profile-${state.name}.json`, text };
}

export async function openFromBackup(wallet: Address, text: string) {
  const k = await loadKey();
  let parsed: { kind?: string; key?: string; address?: string; nextOneTime?: number; firstRound?: string; passphrase?: boolean };
  try {
    parsed = JSON.parse(text) as typeof parsed;
  } catch {
    throw new Error('That file isn’t a Cubra profile backup.');
  }
  const key = parsed.key;
  if (parsed.kind !== 'cubra-profile' || !key || !isHex(key) || key.length !== 66) throw new Error('That file isn’t a Cubra profile backup.');
  const address = k.addressOf(key);
  if (parsed.address && isAddress(parsed.address) && getAddress(parsed.address) !== address) throw new Error('That backup is damaged: its key and address don’t match.');
  if (typeof parsed.nextOneTime === 'number' && parsed.nextOneTime > nextOneTimeIndexFor(address)) put(otKey(address), String(parsed.nextOneTime));
  // A recovery claims from the backup's first round, or from round 0.
  if (firstRoundOf(address) === undefined) put(firstKey(address), /^\d+$/.test(parsed.firstRound ?? '') ? String(parsed.firstRound) : '0');
  if (parsed.passphrase === true) put(ppKey(wallet), '1');
  opened(k, wallet, key, determinismOf(wallet), true, parsed.passphrase === true);
}

// ---------------------------------------------------------------- one-time withdrawal addresses

const otKey = (profile: Address) => `cubra.p2.ot.${localTag(profile, 'ot')}`;
function nextOneTimeIndexFor(profile: Address): number {
  const n = Number(get(otKey(profile)) ?? '0');
  return Number.isInteger(n) && n >= 0 ? n : 0;
}
export function nextOneTimeIndex(): number {
  return state.address ? nextOneTimeIndexFor(state.address) : 0;
}

/** The next unused one-time address, without using it up. */
export function peekOneTime(): { index: number; address: Address } | undefined {
  if (state.status !== 'open' || !state.key || !K) return undefined;
  const index = nextOneTimeIndex();
  return { index, address: K.oneTimeAddress(state.key, index) };
}

/**
 * P2-M-02: the next one-time address nobody has used on-chain. `used` asks the chain (nonce, cUSDC balance, USDC
 * balance); used ones are skipped for good. At most 20 skips, then the last one is offered (practically never).
 */
export async function nextFreeOneTime(used: (a: Address) => Promise<boolean>): Promise<{ index: number; address: Address } | undefined> {
  for (let i = 0; i < 20; i++) {
    const p = peekOneTime();
    if (!p || !(await used(p.address).catch(() => false))) return p;
    spendOneTime(p.index);
  }
  return peekOneTime();
}

/** The key of a one-time address this profile made (to sign its payout request, or export it). */
export function oneTimeKeyOf(address: Address): Hex | undefined {
  if (!state.key || !K) return undefined;
  const last = nextOneTimeIndex() + 2;
  for (let i = 0; i <= last; i++) if (K.oneTimeAddress(state.key, i) === getAddress(address)) return K.oneTimeKey(state.key, i);
  return undefined;
}

/** The key module, once a profile has opened (one-time payout signatures, proof of work). */
export const keyModule = () => K;

/** Use up one-time address `index` (after a withdrawal names it). */
export function spendOneTime(index: number) {
  if (state.address && index >= nextOneTimeIndex()) put(otKey(state.address), String(index + 1));
}

export function oneTimeAddressAt(index: number): Address | undefined {
  return state.key && K ? K.oneTimeAddress(state.key, index) : undefined;
}

/** The private key of one-time address `index`, for export: whoever holds it controls that address. */
export function oneTimeKeyFile(index: number): { name: string; text: string } | undefined {
  if (!state.key || !K) return undefined;
  const address = K.oneTimeAddress(state.key, index);
  return {
    name: `cubra-one-time-${address.slice(2, 8).toLowerCase()}.json`,
    text: JSON.stringify({ kind: 'cubra-one-time', address, key: K.oneTimeKey(state.key, index) }, null, 2),
  };
}

// ---------------------------------------------------------------- what this browser still has to claim or pay out

export interface PendingWithdrawal {
  round: string;
  toUSDC: boolean;
  /** A one-time address index, or a typed destination. */
  index?: number;
  to?: Address;
}

const depKey = (wallet: Address) => `cubra.p2.dep.${localTag(wallet, 'dep')}`;
const wdKey = (profile: Address) => `cubra.p2.wd.${localTag(profile, 'wd')}`;
const read = <T>(k: string): T[] => {
  try {
    const v = JSON.parse(get(k) ?? '[]') as unknown;
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    return [];
  }
};

/** Deposit rounds this wallet put money into, from this browser. */
export function depositRoundsOf(wallet: Address): bigint[] {
  return read<string>(depKey(wallet)).map((r) => BigInt(r));
}
export function noteDepositRound(wallet: Address, round: bigint) {
  const all = new Set(read<string>(depKey(wallet)));
  all.add(round.toString());
  put(depKey(wallet), JSON.stringify([...all]));
  for (const l of ls) l();
}

export function withdrawalsOf(profile: Address): PendingWithdrawal[] {
  return read<PendingWithdrawal>(wdKey(profile));
}
export function noteWithdrawal(profile: Address, w: PendingWithdrawal) {
  put(wdKey(profile), JSON.stringify([...withdrawalsOf(profile), w]));
  for (const l of ls) l();
}
export function destinationOf(w: PendingWithdrawal): Address | undefined {
  return w.to ?? (w.index !== undefined ? oneTimeAddressAt(w.index) : undefined);
}
