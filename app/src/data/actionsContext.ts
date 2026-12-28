import { createContext, useContext } from 'react';
import type { CubraActions } from './types';

const notReady = (): never => {
  throw new Error('The encryption library is still loading. Try again in a moment.');
};
/** Stands in for the chain actions until the Zama SDK has loaded. */
export const loading = new Proxy({} as CubraActions, { get: () => notReady });

export const ActionsCtx = createContext<{ actions: CubraActions; ready: boolean }>({ actions: loading, ready: false });

export function useActions() {
  return useContext(ActionsCtx);
}
