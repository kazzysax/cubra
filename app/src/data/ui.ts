/** Small UI state shared across the app: the connect dialog. */
import { useSyncExternalStore } from 'react';

let open = false;
const ls = new Set<() => void>();
const sub = (l: () => void) => {
  ls.add(l);
  return () => void ls.delete(l);
};
export function setConnectOpen(v: boolean) {
  open = v;
  for (const l of ls) l();
}
export const openConnect = () => setConnectOpen(true);
export function useConnectOpen() {
  return useSyncExternalStore(sub, () => open);
}
