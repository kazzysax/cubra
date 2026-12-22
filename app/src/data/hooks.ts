import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { zeroHash, type Address, type Hex } from 'viem';
import { useConnection, useDisconnect } from 'wagmi';
import { chainReads, latestBlockTime } from '../chain/reads';
import { ADDRESSES, CONTRACTS_READY, IS_DEMO } from '../config/mode';
import { DEMO_ACCOUNT, DEMO_MARKETS, demoReads, onDemoChange } from '../demo/store';
import { useActions } from './actionsContext';
import { demoConnection, remember, resetRevealedFor, useDemoConnected, useRevealed } from './session';
import type { Clear, CubraActions, CubraReads, Market, OnStage, Sealed, Stage } from './types';
import { MarketState } from './types';
import { chainNow, setClockOffset } from '../lib/time';

export const reads: CubraReads = IS_DEMO ? demoReads : chainReads;
const READS_READY = IS_DEMO || CONTRACTS_READY;

/** The markets contract: stakes and payouts are its handles (the decryption request names it). */
export const MARKETS_ADDRESS = IS_DEMO ? DEMO_MARKETS : ADDRESSES.markets;

/** The connected account: the demo wallet in demo mode, the wagmi connection otherwise. */
export function useMe(): { address?: Address; isConnected: boolean; connector?: string } {
  const demo = useDemoConnected();
  const conn = useConnection();
  const address = IS_DEMO ? (demo ? DEMO_ACCOUNT : undefined) : conn.address;
  useEffect(() => resetRevealedFor(address ? `${address}:${IS_DEMO ? 'demo' : conn.chainId}` : undefined), [address, conn.chainId]);
  return { address, isConnected: Boolean(address), connector: IS_DEMO ? 'Demo wallet' : conn.connector?.name };
}

export function useDisconnectMe() {
  const { mutate } = useDisconnect();
  return () => (IS_DEMO ? demoConnection.set(false) : mutate());
}

/** Demo data changes outside React Query; refetch when it does. */
export function useDemoSync() {
  const qc = useQueryClient();
  useEffect(() => (IS_DEMO ? onDemoChange(() => void qc.invalidateQueries({ queryKey: ['cubra'] })) : undefined), [qc]);
  // Follow the chain's clock (a local node can be moved ahead with evm_increaseTime).
  useEffect(() => {
    if (IS_DEMO || !CONTRACTS_READY) return;
    let live = true;
    const sync = () =>
      latestBlockTime()
        .then((t) => live && setClockOffset(t - Date.now() / 1000))
        .catch(() => undefined);
    void sync();
    const id = setInterval(sync, 10_000);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, []);
}

export function useMarkets() {
  return useQuery({ queryKey: ['cubra', 'markets'], queryFn: () => reads.markets(), enabled: READS_READY, refetchInterval: IS_DEMO ? false : 15_000 });
}

export function useMarket(id: bigint | undefined) {
  return useQuery({
    queryKey: ['cubra', 'market', id?.toString()],
    queryFn: () => reads.market(id as bigint),
    enabled: READS_READY && id !== undefined,
    refetchInterval: IS_DEMO ? false : 8_000,
  });
}

export function useParams() {
  return useQuery({ queryKey: ['cubra', 'params'], queryFn: () => reads.params(), enabled: READS_READY, staleTime: 60_000 });
}

export function useDeadlines(id: bigint | undefined, enabled = true) {
  return useQuery({
    queryKey: ['cubra', 'deadlines', id?.toString()],
    queryFn: () => reads.deadlines(id as bigint),
    enabled: enabled && READS_READY && id !== undefined,
  });
}

export function useMine() {
  const { address } = useMe();
  return useQuery({
    queryKey: ['cubra', 'mine', address],
    queryFn: () => reads.marketsOf(address as Address),
    enabled: READS_READY && Boolean(address),
  });
}

export const positionQuery = (id: bigint | undefined, address: Address | undefined) => ({
  queryKey: ['cubra', 'position', id?.toString(), address],
  queryFn: () => reads.position(id as bigint, address as Address),
  enabled: READS_READY && id !== undefined && Boolean(address),
});

export function usePosition(id: bigint | undefined) {
  const { address } = useMe();
  return useQuery(positionQuery(id, address));
}

/** Positions for several markets at once (same cache as usePosition). */
export function usePositions(ids: bigint[]) {
  const { address } = useMe();
  return useQueries({ queries: ids.map((id) => positionQuery(id, address)) });
}

export function usePayout(id: bigint | undefined, enabled = true) {
  const { address } = useMe();
  return useQuery({
    queryKey: ['cubra', 'payout', id?.toString(), address],
    queryFn: () => reads.payout(id as bigint, address as Address),
    enabled: READS_READY && enabled && id !== undefined && Boolean(address),
  });
}

export function useBalances() {
  const { address } = useMe();
  const q = useQuery({
    queryKey: ['cubra', 'balances', address],
    queryFn: async () => {
      const a = address as Address;
      const [usdc, cusdc, vault] = await Promise.all([reads.usdcBalance(a), reads.cusdcBalance(a), reads.vaultBalance(a)]);
      return { usdc, cusdc, vault };
    },
    enabled: READS_READY && Boolean(address),
    refetchInterval: IS_DEMO ? false : 10_000,
  });
  return q;
}

/** True when the user has a position in this market (from marketsOf, public in Phase 1). */
export function useHasPosition(id: bigint | undefined) {
  const mine = useMine();
  return id !== undefined && (mine.data ?? []).some((x) => x === id);
}

export interface RunState {
  stage: Stage | null;
  stages: Stage[];
  /** When each stage started (ms since epoch), for honest timings. */
  at: Partial<Record<Stage, number>>;
  txHash?: Hex;
  note?: string;
  error?: string;
  /** True when the user declined in the wallet (nothing was sent). */
  declined?: boolean;
  busy: boolean;
}

const IDLE: RunState = { stage: null, stages: [], at: {}, busy: false };

/** Name the cause and the next step. Never blames the user; never red (the UI shows these in Frost). */
export function friendlyError(e: unknown, stage?: Stage | null): string {
  const err = e as { shortMessage?: string; message?: string; name?: string; code?: number; details?: string };
  const msg = err?.shortMessage ?? err?.message ?? String(e);
  if (isDeclined(e)) return 'You declined in your wallet. Nothing was sent.';
  if (/insufficient funds/i.test(msg)) return 'Your wallet needs a little BNB for gas. Nothing was sent.';
  if (stage === 'encrypting') return 'Couldn’t seal this in your browser. Reload and try again.';
  if (stage === 'decrypting' || stage === 'permit') return 'Zama’s key network didn’t answer in time. Your values are still sealed and safe. Try again.';
  if (/HttpRequestError|fetch failed|Failed to fetch|timed? ?out|ECONNREFUSED|network/i.test(`${err?.name} ${msg}`))
    return 'The chain didn’t respond. Nothing was changed. Try again in a minute.';
  if (/revert/i.test(msg)) {
    const reason = /reverted with (?:the following )?reason:?\s*(.+)/i.exec(msg)?.[1] ?? /reason:\s*(.+)/i.exec(err?.details ?? '')?.[1];
    return `The contract refused it${reason ? `: ${reason.trim()}` : ''}. Nothing was taken.`;
  }
  return msg.split('\n')[0].slice(0, 220);
}

export function isDeclined(e: unknown): boolean {
  const err = e as { shortMessage?: string; message?: string; name?: string; code?: number; cause?: { code?: number } };
  const msg = err?.shortMessage ?? err?.message ?? '';
  return err?.code === 4001 || err?.cause?.code === 4001 || err?.name === 'UserRejectedRequestError' || err?.name === 'SigningRejectedError' || /user (rejected|denied)|rejected the request/i.test(msg);
}

/** Run one action, tracking its real stages, then refresh everything that might have changed. */
export function useRun() {
  const qc = useQueryClient();
  const [state, setState] = useState<RunState>(IDLE);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const m = useMutation({
    mutationFn: async (fn: (on: OnStage) => Promise<unknown>) => {
      const on: OnStage = (stage, info) => {
        if (!mounted.current) return;
        setState((s) => ({
          ...s,
          stage,
          stages: s.stages.includes(stage) ? s.stages : [...s.stages, stage],
          at: s.at[stage] ? s.at : { ...s.at, [stage]: Date.now() },
          txHash: info?.txHash ?? s.txHash,
          note: info?.note,
        }));
      };
      setState({ ...IDLE, busy: true, at: {} });
      return fn(on);
    },
    onSuccess: () => {
      if (mounted.current) setState((s) => ({ ...s, busy: false, stage: 'done', at: { ...s.at, done: Date.now() } }));
      void qc.invalidateQueries({ queryKey: ['cubra'] });
    },
    onError: (e) => {
      if (mounted.current) setState((s) => ({ ...s, busy: false, error: friendlyError(e, s.stage), declined: isDeclined(e) }));
      void qc.invalidateQueries({ queryKey: ['cubra'] });
    },
  });
  const { mutateAsync } = m;
  const run = useCallback((fn: (on: OnStage) => Promise<unknown>) => mutateAsync(fn).then(() => true, () => false), [mutateAsync]);
  const reset = useCallback(() => setState(IDLE), []);
  return { ...state, run, reset };
}

/** Decrypt the user's own sealed values on request. */
export function useReveal() {
  const { actions } = useActions();
  const revealed = useRevealed();
  const r = useRun();
  const { run } = r;
  const reveal = useCallback(
    (items: Sealed[]) =>
      run(async (on) => {
        const todo = items.filter((i) => i.handle !== zeroHash && !(i.handle in revealed));
        const zeros = Object.fromEntries(items.filter((i) => i.handle === zeroHash).map((i) => [i.handle, 0n])) as Record<Hex, Clear>;
        const values = todo.length ? await actions.decrypt(todo, on) : {};
        remember({ ...zeros, ...values });
        on('done');
      }),
    [actions, revealed, run],
  );
  return { reveal, revealed, ...r };
}

export function valueOf(revealed: Record<Hex, Clear>, handle: Hex | undefined): bigint | undefined {
  if (!handle) return undefined;
  if (handle === zeroHash) return 0n;
  const v = revealed[handle];
  return typeof v === 'bigint' ? v : undefined;
}

/** Display phase of a market, combining its state with the clock. */
export type Phase =
  | 'open'
  | 'closing'
  | 'closed'
  | 'checking'
  | 'voided'
  | 'awaiting'
  | 'proposed'
  | 'challenged'
  | 'resolved'
  | 'settling'
  | 'settled';

export function phaseOf(m: Market, now = chainNow()): Phase {
  switch (m.state) {
    case MarketState.Open:
      if (now >= m.closeTime) return 'closed';
      return m.closeTime - now < 86400 ? 'closing' : 'open';
    case MarketState.CheckRequested:
      return 'checking';
    case MarketState.Voided:
      return 'voided';
    case MarketState.AwaitingOutcome:
      return 'awaiting';
    case MarketState.Proposed:
      return 'proposed';
    case MarketState.Challenged:
      return 'challenged';
    case MarketState.Resolved:
      return 'resolved';
    case MarketState.Settling:
      return 'settling';
    case MarketState.Settled:
      return 'settled';
    default:
      return 'open';
  }
}

export const isBettable = (m: Market, now = chainNow()) => m.state === MarketState.Open && now < m.closeTime;

export type { CubraActions };

/** True when the connected wallet is the markets admin or the oracle (Team tools). */
export function useIsTeam(): boolean {
  const { address } = useMe();
  const p = useParams().data;
  const a = address?.toLowerCase();
  return Boolean(a && p && (a === p.admin.toLowerCase() || a === p.oracle.toLowerCase()));
}
