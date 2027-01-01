/**
 * Loaded lazily. Mounts the Zama React SDK provider and hands the real actions to the app.
 * Phase 2 (VITE_PHASE2): while a private profile is open, its own signer takes over bets, claims, withdrawals and
 * decryption of its values (chain/profileChain.ts). The wallet keeps shield, deposit into a round and its own cUSDC.
 */
import { ZamaProvider } from '@zama-fhe/react-sdk';
import { useEffect, useMemo, useState } from 'react';
import type { Hex } from 'viem';
import { ADDRESSES } from '../config/mode';
import { PHASE2, PROFILE_LOCKED } from '../config/phase';
import type { Clear, CubraActions } from '../data/types';
import type { ProfileActions } from './profileChain';
import { useProfile } from '../profile/store';
import { onRightChain, useChainActions } from './actions';
import { zamaConfig } from './zama';

const locked = (): never => {
  throw new Error(PROFILE_LOCKED);
};

function Inner({ onActions }: { onActions: (a: CubraActions) => void }) {
  const raw = useChainActions();
  const base = useMemo(() => onRightChain(raw), [raw]);
  const p = useProfile();
  const key = PHASE2 && p.status === 'open' ? p.key : undefined;
  // The profile's signer and client load only when a profile opens (P2-L-01): none of it is in a flag-off build.
  const [prof, setProf] = useState<{ key: Hex; actions: ProfileActions; dispose: () => void } | null>(null);
  useEffect(() => {
    if (!PHASE2 || !key) return;
    let alive = true;
    let made: { actions: ProfileActions; dispose: () => void } | undefined;
    void import('./profileChain').then((m) => {
      if (!alive) return;
      made = m.profileChain(key);
      setProf({ key, ...made });
    });
    return () => {
      alive = false;
      made?.dispose();
    };
  }, [key]);
  const actions = useMemo<CubraActions>(() => {
    if (!PHASE2) return base;
    const pa = prof && prof.key === key ? prof.actions : undefined;
    const isWallet = (c: string) => Boolean(ADDRESSES.cusdc) && c.toLowerCase() === ADDRESSES.cusdc?.toLowerCase();
    return {
      ...base,
      bet: pa ? pa.bet : locked,
      claim: pa ? pa.claim : locked,
      cancelOrder: pa ? pa.cancelOrder : locked,
      reveal: pa ? pa.reveal : locked,
      claimDepositRound: pa ? pa.claimDepositRound : locked,
      claimDepositRounds: pa ? pa.claimDepositRounds : locked,
      requestWithdrawal: pa ? pa.requestWithdrawal : locked,
      closeWithdrawalRound: pa ? pa.closeWithdrawalRound : locked,
      cancelWithdrawal: pa ? pa.cancelWithdrawal : locked,
      // The wallet holds only cUSDC; the profile holds the Cubra balance and the positions.
      async decrypt(items, on) {
        const mine = items.filter((i) => isWallet(i.contract));
        const theirs = items.filter((i) => !isWallet(i.contract));
        if (theirs.length && !pa) locked();
        const out: Record<Hex, Clear> = {};
        if (mine.length) Object.assign(out, await base.decrypt(mine, on));
        // P2-H-02: wallet and profile decrypts go to Zama's relayer as separate requests, spaced apart at random.
        if (mine.length && theirs.length) await new Promise((r) => setTimeout(r, 1500 + Math.random() * 2500));
        if (theirs.length && pa) Object.assign(out, await pa.decrypt(theirs, on));
        return out;
      },
      async resetPrivate() {
        await base.resetPrivate();
        await pa?.resetPrivate();
      },
    };
  }, [base, prof, key]);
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
