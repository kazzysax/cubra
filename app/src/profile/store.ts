/**
 * The open private profile (docs/PHASE2.md §2), in memory only. It is never written to storage: signing the profile
 * message again recovers it. What this browser keeps in localStorage, under tags that are hashes and never an
 * address: whether this wallet signs the same way twice, the next one-time address index, and the rounds this
 * browser still has to claim or pay out (round numbers, a one-time address index or a typed destination).
 */
import { useSyncExternalStore } from 'react';
import { getAddress, isAddress, isHex, type Address, type Hex } from 'viem';
import { localTag, PROFILE_MESSAGE } from './tags';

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

export function determinismOf(wallet: Address): Determinism {
  const v = get(`cubra.p2.det.${localTag(wallet, 'det')}`);
  return v === 'same' || v === 'differs' ? v : 'unknown';
}

function opened(k: KeyMod, wallet: Address, key: Hex, determinism: Determinism, backedUp: boolean) {
  const address = k.addressOf(key);
  // Revealed values reset with the actor: useMe keys them by wallet, chain and open profile.
  set({ status: 'open', wallet, key, address, name: k.profileName(address), determinism, backedUp });
}

/**
 * Open the profile with the wallet's signature of PROFILE_MESSAGE. On this wallet's first use, ask twice: some
 * wallets don't sign deterministically, and then signing again would not recover the same profile.
 */
export async function openProfile(wallet: Address, sign: (message: string) => Promise<Hex>): Promise<void> {
  const known = determinismOf(wallet);
  try {
    set({ ...LOCKED, status: 'opening', wallet, determinism: known, signing: 1 });
    const k = await loadKey();
    const first = await sign(PROFILE_MESSAGE);
    let det = known;
    if (det === 'unknown') {
      set({ ...state, signing: 2 });
      const second = await sign(PROFILE_MESSAGE);
      det = first.toLowerCase() === second.toLowerCase() ? 'same' : 'differs';
      put(`cubra.p2.det.${localTag(wallet, 'det')}`, det);
    }
    opened(k, wallet, k.profileKeyFrom(first), det, false);
  } catch (e) {
    set({ ...LOCKED, wallet, determinism: known, error: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}

export function lockProfile() {
  set(LOCKED);
}

/** The backup file: the profile key itself. Whoever holds it controls the profile. */
export function backupFile(): { name: string; text: string } {
  if (state.status !== 'open' || !state.key || !state.address) throw new Error('Open your profile first.');
  set({ ...state, backedUp: true });
  const text = JSON.stringify({ kind: 'cubra-profile', v: 1, address: state.address, key: state.key, nextOneTime: nextOneTimeIndex() }, null, 2);
  return { name: `cubra-profile-${state.name}.json`, text };
}

export async function openFromBackup(wallet: Address, text: string) {
  const k = await loadKey();
  let parsed: { kind?: string; key?: string; address?: string; nextOneTime?: number };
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
  opened(k, wallet, key, determinismOf(wallet), true);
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
