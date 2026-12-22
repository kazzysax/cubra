/**
 * Session-only state: the demo wallet connection and the values this browser has decrypted.
 * Decrypted values live in memory only and are wiped when the account or network changes
 * (CONFIDENTIALITY section 4: private state resets on account or chain switch).
 */
import { useSyncExternalStore } from 'react';
import type { Hex } from 'viem';
import type { Clear } from './types';

type L = () => void;

function store<T>(initial: T) {
  let value = initial;
  const ls = new Set<L>();
  return {
    get: () => value,
    set(v: T) {
      value = v;
      for (const l of ls) l();
    },
    sub(l: L) {
      ls.add(l);
      return () => void ls.delete(l);
    },
  };
}

const DEMO_KEY = 'cubra.demo.connected';
export const demoConnection = store<boolean>(globalThis.sessionStorage?.getItem(DEMO_KEY) === '1');
demoConnection.sub(() => {
  if (demoConnection.get()) sessionStorage.setItem(DEMO_KEY, '1');
  else sessionStorage.removeItem(DEMO_KEY);
});

export function useDemoConnected() {
  return useSyncExternalStore(demoConnection.sub, demoConnection.get);
}

/** handle -> clear value, for the current account only. */
export const revealed = store<Record<Hex, Clear>>({});
let owner = '';

export function resetRevealedFor(account: string | undefined) {
  const key = account ?? '';
  if (key !== owner) {
    owner = key;
    revealed.set({});
  }
}

export function useRevealed() {
  return useSyncExternalStore(revealed.sub, revealed.get);
}

export function remember(values: Record<Hex, Clear>) {
  revealed.set({ ...revealed.get(), ...values });
}

export function forget(handles: Hex[]) {
  const next = { ...revealed.get() };
  for (const h of handles) delete next[h];
  revealed.set(next);
}
