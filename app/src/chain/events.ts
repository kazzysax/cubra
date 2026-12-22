/** A tiny bus for Zama SDK lifecycle events, so the UI can show the real encryption and transaction steps. */
import type { ZamaSDKEvent } from '@zama-fhe/sdk';

type Listener = (e: ZamaSDKEvent) => void;
const listeners = new Set<Listener>();

export const zamaEvents = {
  emit(e: ZamaSDKEvent) {
    for (const l of listeners) l(e);
  },
  on(l: Listener) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};
