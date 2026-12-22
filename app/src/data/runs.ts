/**
 * Runs that outlive their screen (QUALITY_BAR 5.10, CRITIQUE-01 M4). Progress normally shows inside the ticket or
 * card that started it. If that component unmounts mid-run (the user navigated away), `useRun` hands the run to
 * this registry, and the one toast region in the shell (`RunToasts`) carries the remaining steps and the result.
 * Nothing here is persisted; it lives for the page session only.
 */
import type { Hex } from 'viem';
import type { Stage } from './types';

/** How a run describes itself if it ends up in a toast. Without it, only an error is shown. */
export interface RunMeta {
  /** While running, e.g. "Your sealed position". */
  title: string;
  /** On success, e.g. "Position sealed". */
  success: string;
  /** On failure, e.g. "Your position wasn’t placed". */
  failure?: string;
  /** Where to look at the result, e.g. the market page. */
  to?: string;
  toLabel?: string;
}

export interface OrphanRun {
  id: number;
  meta: RunMeta | undefined;
  stage: Stage | null;
  busy: boolean;
  error?: string;
  declined?: boolean;
  txHash?: Hex;
}

type Listener = () => void;
let seq = 0;
let list: readonly OrphanRun[] = [];
const listeners = new Set<Listener>();
const emit = () => {
  for (const l of listeners) l();
};

export const runs = {
  put(r: Omit<OrphanRun, 'id'>): number {
    const id = ++seq;
    list = [{ ...r, id }, ...list];
    emit();
    return id;
  },
  update(id: number, patch: Partial<Omit<OrphanRun, 'id'>>) {
    if (!list.some((r) => r.id === id)) return;
    list = list.map((r) => (r.id === id ? { ...r, ...patch } : r));
    emit();
  },
  dismiss(id: number) {
    list = list.filter((r) => r.id !== id);
    emit();
  },
  subscribe(l: Listener) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  snapshot: () => list,
};
