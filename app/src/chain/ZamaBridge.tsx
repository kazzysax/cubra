/**
 * Loaded lazily. Mounts the Zama React SDK provider and hands the real actions to the app.
 */
import { ZamaProvider } from '@zama-fhe/react-sdk';
import { useEffect } from 'react';
import type { CubraActions } from '../data/types';
import { useChainActions } from './actions';
import { zamaConfig } from './zama';

function Inner({ onActions }: { onActions: (a: CubraActions) => void }) {
  const actions = useChainActions();
  useEffect(() => onActions(actions), [actions, onActions]);
  return null;
}

export default function ZamaBridge({ onActions }: { onActions: (a: CubraActions) => void }) {
  return (
    <ZamaProvider config={zamaConfig}>
      <Inner onActions={onActions} />
    </ZamaProvider>
  );
}
