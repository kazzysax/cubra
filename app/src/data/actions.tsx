/**
 * Actions context. In demo mode it serves the labelled demo store. On a real chain the Zama SDK is loaded
 * after first paint (it is large) by a bridge that sits beside the app, not around it, so nothing remounts.
 */
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { ActionsCtx, loading } from './actionsContext';
import { IS_DEMO } from '../config/mode';
import { demoActions } from '../demo/store';
import type { CubraActions } from './types';

const ZamaBridge = lazy(() => import('../chain/ZamaBridge'));

export function ActionsProvider({ children }: { children: ReactNode }) {
  const [actions, setActions] = useState<CubraActions | null>(IS_DEMO ? demoActions : null);
  const [start, setStart] = useState(false);
  useEffect(() => {
    if (IS_DEMO) return;
    // Load the SDK once the first screen has painted.
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(() => setStart(true), { timeout: 1200 });
    else setTimeout(() => setStart(true), 300);
  }, []);
  return (
    <ActionsCtx.Provider value={{ actions: actions ?? loading, ready: actions !== null }}>
      {children}
      {!IS_DEMO && start && (
        <Suspense fallback={null}>
          <ZamaBridge onActions={setActions} />
        </Suspense>
      )}
    </ActionsCtx.Provider>
  );
}
