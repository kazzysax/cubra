import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { zeroHash, type Address, type Hex } from 'viem';
import { useConnection, useDisconnect } from 'wagmi';
import { chainReads, latestBlockTime } from '../chain/reads';
import { ADDRESSES, CONTRACTS_READY, IS_DEMO } from '../config/mode';
import { DEMO_ACCOUNT, DEMO_MARKETS, demoReads, demoRoundReads, onDemoChange } from '../demo/store';
import { chainRoundReads } from '../chain/rounds';
import { PHASE2 } from '../config/phase';
import { depositRoundsOf, destinationOf, lockProfile, useProfile, withdrawalsOf } from '../profile/store';
import { useActions } from './actionsContext';
import { demoConnection, remember, resetRevealedFor, useDemoConnected, useRevealed } from './session';
import type { Clear, CubraActions, CubraReads, Market, OnStage, Position, RoundReads, Sealed, Stage } from './types';
import { MarketState } from './types';
import { runs, type RunMeta } from './runs';
import { chainNow, setClockOffset } from '../lib/time';
import { contractErrorName } from '../lib/errors';

export const reads: CubraReads = IS_DEMO ? demoReads : chainReads;
/** Phase 2 round views (vault v2). */
export const roundReads: RoundReads = IS_DEMO ? demoRoundReads : chainRoundReads;
const READS_READY = IS_DEMO || CONTRACTS_READY;

/** The markets contract: stakes and payouts are its handles (the decryption request names it). */
export const MARKETS_ADDRESS = IS_DEMO ? DEMO_MARKETS : ADDRESSES.markets;

/** The connected account: the demo wallet in demo mode, the wagmi connection otherwise. */
export function useMe(): { address?: Address; isConnected: boolean; connector?: string } {
  const demo = useDemoConnected();
  const conn = useConnection();
  const address = IS_DEMO ? (demo ? DEMO_ACCOUNT : undefined) : conn.address;
  const profile = useProfile();
  // Phase 2: the profile belongs to the wallet that opened it. Another wallet, or none, locks it.
  const stale = PHASE2 && profile.status !== 'locked' && profile.wallet !== address;
  useEffect(() => {
    if (stale) lockProfile();
  }, [stale]);
  // Decrypted values belong to one wallet, chain and (Phase 2) open profile; any change wipes them.
  const prof = PHASE2 && profile.status === 'open' && !stale ? `:${profile.address}` : '';
  const owner = address ? `${address}:${IS_DEMO ? 'demo' : conn.chainId}${prof}` : undefined;
  useEffect(() => resetRevealedFor(owner), [owner]);
  return { address, isConnected: Boolean(address), connector: IS_DEMO ? 'Demo wallet' : conn.connector?.name };
}

/**
 * Who bets, claims and decrypts. Phase 1: the connected wallet. Phase 2: the open private profile of the connected
 * wallet, or nobody while it is locked (the wallet never bets).
 */
export function useActor(): Address | undefined {
  const me = useMe();
  const p = useProfile();
  if (!PHASE2) return me.address;
  return p.status === 'open' && me.address && p.wallet === me.address ? p.address : undefined;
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

/** Why a cancelled market was cancelled (public data only); null while unknown. */
export function useVoidReason(m: Market | undefined) {
  const voided = m?.state === MarketState.Voided;
  return useQuery({
    queryKey: ['cubra', 'void', m?.id.toString(), m?.settleDone],
    queryFn: () => reads.voidReason(m as Market),
    enabled: READS_READY && voided,
    staleTime: Infinity,
  });
}

/** The vault's binding (challenger C-01), read live. */
export function useVaultBinding() {
  return useQuery({ queryKey: ['cubra', 'binding'], queryFn: () => reads.vaultBinding(), enabled: READS_READY, refetchInterval: IS_DEMO ? false : 30_000 });
}

/** Distinct addresses that bet in a market (the bettorCount view); null when it can't be read (CHALLENGE M-01). */
export function useBettorCount(id: bigint | undefined) {
  return useQuery({
    queryKey: ['cubra', 'bettors', id?.toString()],
    queryFn: () => reads.bettorCount(id as bigint),
    enabled: READS_READY && id !== undefined,
    refetchInterval: IS_DEMO ? false : 15_000,
  });
}

export function useMine() {
  const address = useActor();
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
  // The keeper's claimFor can pay a position in while the page is open: keep unclaimed ones fresh.
  refetchInterval: (q: { state: { data?: Position } }) => (!IS_DEMO && q.state.data && !q.state.data.claimed ? 15_000 : false),
});

export function usePosition(id: bigint | undefined) {
  const address = useActor();
  return useQuery(positionQuery(id, address));
}

/** Positions for several markets at once (same cache as usePosition). */
export function usePositions(ids: bigint[]) {
  const address = useActor();
  return useQueries({ queries: ids.map((id) => positionQuery(id, address)) });
}

export function usePayout(id: bigint | undefined, enabled = true) {
  const address = useActor();
  return useQuery({
    queryKey: ['cubra', 'payout', id?.toString(), address],
    queryFn: () => reads.payout(id as bigint, address as Address),
    enabled: READS_READY && enabled && id !== undefined && Boolean(address),
  });
}

/**
 * The sealed "minimum met" bit of a market (H-02), as a handle to reveal. Enable it only for a settled market the
 * connected account has claimed in: the claim allows that account, and only it, to decrypt the bit. Never public.
 */
export function useMinimumMet(id: bigint | undefined, enabled = true) {
  return useQuery({
    queryKey: ['cubra', 'minimumMet', id?.toString()],
    queryFn: async (): Promise<Sealed> => ({ handle: await reads.minimumMetHandle(id as bigint), contract: MARKETS_ADDRESS as Address }),
    enabled: READS_READY && enabled && id !== undefined && Boolean(MARKETS_ADDRESS),
    staleTime: Infinity,
  });
}

/** The wallet's USDC and cUSDC, and the actor's sealed Cubra balance (Phase 2: the profile's; none while locked). */
export function useBalances() {
  const { address } = useMe();
  const actor = useActor();
  const q = useQuery({
    queryKey: ['cubra', 'balances', address, actor],
    queryFn: async () => {
      const a = address as Address;
      const [usdc, cusdc, vault] = await Promise.all([reads.usdcBalance(a), reads.cusdcBalance(a), reads.vaultBalance(actor as Address)]);
      return { usdc, cusdc, vault };
    },
    enabled: READS_READY && Boolean(address) && Boolean(actor),
    refetchInterval: IS_DEMO ? false : 10_000,
  });
  return q;
}

/** Phase 2: the wallet's own USDC and cUSDC (it shields and deposits; it never holds a Cubra balance). */
export function useWalletBalances() {
  const { address } = useMe();
  return useQuery({
    queryKey: ['cubra', 'wallet', address],
    queryFn: async () => {
      const a = address as Address;
      const [usdc, cusdc] = await Promise.all([reads.usdcBalance(a), reads.cusdcBalance(a)]);
      return { usdc, cusdc };
    },
    enabled: READS_READY && Boolean(address),
    refetchInterval: IS_DEMO ? false : 10_000,
  });
}

const ROUNDS_READY = PHASE2 && READS_READY;
const roundPoll = IS_DEMO ? false : 15_000;

export function useRoundRules() {
  return useQuery({ queryKey: ['cubra', 'p2', 'rules'], queryFn: () => roundReads.rules(), enabled: ROUNDS_READY, staleTime: 60_000 });
}

export function useOpenDepositRound() {
  return useQuery({ queryKey: ['cubra', 'p2', 'dround'], queryFn: () => roundReads.openDepositRound(), enabled: ROUNDS_READY, refetchInterval: roundPoll });
}

export function useOpenWithdrawalRound(toUSDC: boolean) {
  return useQuery({
    queryKey: ['cubra', 'p2', 'wround', toUSDC],
    queryFn: () => roundReads.openWithdrawalRound(toUSDC),
    enabled: ROUNDS_READY,
    refetchInterval: roundPoll,
  });
}

/** Deposit rounds this browser deposited into from the connected wallet, with their state and the profile's claim. */
export function useMyDepositRounds() {
  const { address } = useMe();
  const actor = useActor();
  return useQuery({
    queryKey: ['cubra', 'p2', 'mydep', address, actor],
    queryFn: async () => {
      const ids = depositRoundsOf(address as Address);
      return Promise.all(
        ids.map(async (id) => {
          const [r, claimed] = await Promise.all([roundReads.depositRound(id), actor ? roundReads.hasClaimedDepositRound(id, actor) : Promise.resolve(false)]);
          return { ...r, claimed };
        }),
      );
    },
    enabled: ROUNDS_READY && Boolean(address),
    refetchInterval: roundPoll,
  });
}

/** Withdrawals this browser filed for the open profile, with their round state and payout. */
export function useMyWithdrawals() {
  const actor = useActor();
  return useQuery({
    queryKey: ['cubra', 'p2', 'mywd', actor],
    queryFn: async () =>
      Promise.all(
        withdrawalsOf(actor as Address).map(async (w) => {
          const id = BigInt(w.round);
          const to = destinationOf(w);
          const [round, paid] = await Promise.all([roundReads.withdrawalRound(id), to ? roundReads.hasBeenPaidOut(id, to) : Promise.resolve(false)]);
          return { w, to, round, paid };
        }),
      ),
    enabled: ROUNDS_READY && Boolean(actor),
    refetchInterval: roundPoll,
  });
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

/** Contract errors the app can name (the exported ABIs carry them, so viem decodes the revert). */
const NAMED: Record<string, string> = {
  CubraAlreadyClaimed: 'Already claimed: it’s in your Cubra balance, sealed.',
  CubraTooEarly: 'Too early for this step. Nothing was taken.',
  CubraBettingClosed: 'Betting has closed on this market. Nothing was taken.',
  CubraDeadlinePassed: 'The deadline for this step has passed. Nothing was taken.',
  CubraWrongState: 'The market moved on before this landed. Nothing was taken.',
  CubraNoPosition: 'This wallet has no position in this market.',
  CubraNotCreator: 'Only the market’s creator can do this. Nothing was taken.',
  CubraNotOracle: 'Only the oracle can do this. Nothing was taken.',
  OwnableUnauthorizedAccount: 'Only the team multisig can do this. Nothing was taken.',
  CubraCreatorCannotChallenge: 'A creator can’t challenge their own outcome.',
};

/** Name the cause and the next step. Never blames the user; never red (the UI shows these in Frost). */
export function friendlyError(e: unknown, stage?: Stage | null): string {
  const err = e as { shortMessage?: string; message?: string; name?: string; code?: number; details?: string };
  const msg = err?.shortMessage ?? err?.message ?? String(e);
  if (isDeclined(e)) return 'You declined in your wallet. Nothing was sent.';
  const named = contractErrorName(e);
  if (named && NAMED[named]) return NAMED[named];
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

interface Live {
  meta: RunMeta | undefined;
  stage: Stage | null;
  txHash?: Hex;
  busy: boolean;
  /** Set once the run was handed to the toast registry. */
  orphan: number | null;
}

/**
 * Run one action, tracking its real stages, then refresh everything that might have changed.
 * If the component unmounts mid-run, the run is handed to the toast registry (data/runs.ts), so its result or
 * error still reaches the user (QUALITY_BAR 5.10). `meta` names it in that toast; without it only an error shows.
 */
export function useRun() {
  const qc = useQueryClient();
  const [state, setState] = useState<RunState>(IDLE);
  const mounted = useRef(true);
  const live = useRef<Live>({ meta: undefined, stage: null, busy: false, orphan: null });
  useEffect(() => {
    mounted.current = true;
    const l = live.current;
    return () => {
      mounted.current = false;
      if (l.busy && l.orphan === null) l.orphan = runs.put({ meta: l.meta, stage: l.stage, busy: true, txHash: l.txHash });
    };
  }, []);
  const m = useMutation({
    mutationFn: async ({ fn, meta }: { fn: (on: OnStage) => Promise<unknown>; meta?: RunMeta }) => {
      const l = live.current;
      l.meta = meta;
      // The run may start after an immediate navigation already unmounted the component: hand it over now.
      if (!mounted.current && l.orphan === null) l.orphan = runs.put({ meta, stage: null, busy: true });
      const on: OnStage = (stage, info) => {
        l.stage = stage;
        if (info?.txHash) l.txHash = info.txHash;
        if (!mounted.current) {
          if (l.orphan !== null) runs.update(l.orphan, { stage, txHash: l.txHash });
          return;
        }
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
      try {
        const out = await fn(on);
        l.busy = false;
        if (mounted.current) setState((s) => ({ ...s, busy: false, stage: 'done', at: { ...s.at, done: Date.now() } }));
        else if (l.orphan !== null) {
          if (l.meta) runs.update(l.orphan, { busy: false, stage: 'done' });
          else runs.dismiss(l.orphan);
        }
        return out;
      } catch (e) {
        l.busy = false;
        const error = friendlyError(e, l.stage);
        const declined = isDeclined(e);
        if (mounted.current) setState((s) => ({ ...s, busy: false, error, declined }));
        else if (l.orphan !== null) runs.update(l.orphan, { busy: false, error, declined });
        throw e;
      } finally {
        void qc.invalidateQueries({ queryKey: ['cubra'] });
      }
    },
  });
  const { mutateAsync } = m;
  const run = useCallback(
    (fn: (on: OnStage) => Promise<unknown>, meta?: RunMeta) => {
      // Mark busy synchronously, in the click handler, so an unmount right after the click still hands the run over.
      Object.assign(live.current, { meta, stage: null, txHash: undefined, busy: true, orphan: null });
      return mutateAsync({ fn, meta }).then(
        () => true,
        () => false,
      );
    },
    [mutateAsync],
  );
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

/** Has this browser decrypted `handle` (any type)? The zero handle counts as known. */
export function isRevealed(revealed: Record<Hex, Clear>, handle: Hex): boolean {
  return handle === zeroHash || handle in revealed;
}

/** A revealed encrypted bool (ebool), if this browser has decrypted it. */
export function bitOf(revealed: Record<Hex, Clear>, handle: Hex | undefined): boolean | undefined {
  if (!handle || handle === zeroHash) return undefined;
  const v = revealed[handle];
  return typeof v === 'boolean' ? v : typeof v === 'bigint' ? v !== 0n : undefined;
}

/** Display phase of a market, combining its state with the clock. */
export type Phase =
  | 'open'
  | 'closing'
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
      // Close needs no transaction (H-02): from closeTime the contract itself reports AwaitingOutcome.
      if (now >= m.closeTime) return 'awaiting';
      return m.closeTime - now < 86400 ? 'closing' : 'open';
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
