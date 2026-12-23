/**
 * Loaded lazily. Mounts the Zama React SDK provider and hands the real actions to the app.
 * Phase 2 (VITE_PHASE2): while a private profile is open, its own signer takes over bets, claims, withdrawals and
 * decryption of its values (chain/profileChain.ts). The wallet keeps shield, deposit into a round and its own cUSDC.
 */
import { ZamaProvider } from '@zama-fhe/react-sdk';
import { useEffect, useMemo } from 'react';
import type { Hex } from 'viem';
import { ADDRESSES } from '../config/mode';
import { PHASE2, PROFILE_LOCKED } from '../config/phase';
import type { Clear, CubraActions } from '../data/types';
import { useProfile } from '../profile/store';
import { useChainActions } from './actions';
import { profileChain } from './profileChain';
import { zamaConfig } from './zama';

const locked = (): never => {
  throw new Error(PROFILE_LOCKED);
};

function Inner({ onActions }: { onActions: (a: CubraActions) => void }) {
  const base = useChainActions();
  const p = useProfile();
  const key = PHASE2 && p.status === 'open' ? p.key : undefined;
  const prof = useMemo(() => (key ? profileChain(key) : null), [key]);
  useEffect(() => () => prof?.dispose(), [prof]);
  const actions = useMemo<CubraActions>(() => {
    if (!PHASE2) return base;
    const pa = prof?.actions;
    const isWallet = (c: string) => Boolean(ADDRESSES.cusdc) && c.toLowerCase() === ADDRESSES.cusdc?.toLowerCase();
    return {
      ...base,
      bet: pa ? pa.bet : locked,
      claim: pa ? pa.claim : locked,
      claimDepositRound: pa ? pa.claimDepositRound : locked,
      requestWithdrawal: pa ? pa.requestWithdrawal : locked,
      closeWithdrawalRound: pa ? pa.closeWithdrawalRound : locked,
      // The wallet holds only cUSDC; the profile holds the Cubra balance and the positions.
      async decrypt(items, on) {
        const mine = items.filter((i) => isWallet(i.contract));
        const theirs = items.filter((i) => !isWallet(i.contract));
        if (theirs.length && !pa) locked();
        const out: Record<Hex, Clear> = {};
        if (mine.length) Object.assign(out, await base.decrypt(mine, on));
        if (theirs.length && pa) Object.assign(out, await pa.decrypt(theirs, on));
        return out;
      },
      async resetPrivate() {
        await base.resetPrivate();
        await pa?.resetPrivate();
      },
    };
  }, [base, prof]);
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
