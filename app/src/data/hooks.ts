import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { zeroHash, type Address, type Hex } from 'viem';
import { useConnection, useDisconnect } from 'wagmi';
import { chainReads, latestBlockTime } from '../chain/reads';
import { ADDRESSES, CONTRACTS_READY } from '../config/mode';
import { PHASE2 } from '../config/phase';
import { depositRoundsOf, destinationOf, firstRound, lockProfile, nextFreeOneTime, nextOneTimeIndex, useProfile, withdrawalsOf } from '../profile/store';
import { useActions } from './actionsContext';
import { remember, resetRevealedFor, useRevealed } from './session';
import type { Clear, CubraActions, CubraReads, Market, OnStage, Position, RoundReads, Sealed, Stage } from './types';
import { MarketState } from './types';
import { runs, type RunMeta } from './runs';
import { chainNow, setClockOffset } from '../lib/time';
import { contractErrorName } from '../lib/errors';

export const reads: CubraReads = chainReads;
/** Phase 2 round views, loaded only when Phase 2 asks for them (P2-L-01). */
export const loadRoundReads = async (): Promise<RoundReads> => (await import('../chain/rounds')).chainRoundReads;

/** P2-H-02: polls with random jitter, so the wallet's and the profile's requests don't line up in time. */
const jittered = (ms: number) => () => Math.round(ms * (0.7 + Math.random() * 0.6));
const READS_READY = CONTRACTS_READY;

/** The markets contract: stakes and payouts are its handles (the decryption request names it). */
export const MARKETS_ADDRESS = ADDRESSES.markets;

/** The connected account. */
export function useMe(): { address?: Address; isConnected: boolean; connector?: string } {
  const conn = useConnection();
  const address = conn.address;
  const profile = useProfile();
  // Phase 2: the profile belongs to the wallet that opened it. Another wallet, or none, locks it.
  const stale = PHASE2 && profile.status !== 'locked' && profile.wallet !== address;
  useEffect(() => {
    if (stale) lockProfile();
  }, [stale]);
  // Decrypted values belong to one wallet, chain and (Phase 2) open profile; any change wipes them.
  const prof = PHASE2 && profile.status === 'open' && !stale ? `:${profile.address}` : '';
  const owner = address ? `${address}:${conn.chainId}${prof}` : undefined;
  useEffect(() => resetRevealedFor(owner), [owner]);
  return { address, isConnected: Boolean(address), connector: conn.connector?.name };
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
  return () => mutate();
}

/** Follow the chain's clock. */
export function useChainClock() {
  useEffect(() => {
    if (!CONTRACTS_READY) return;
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
  return useQuery({ queryKey: ['cubra', 'markets'], queryFn: () => reads.markets(), enabled: READS_READY, refetchInterval: 15_000 });
}

export function useMarket(id: bigint | undefined) {
  return useQuery({
    queryKey: ['cubra', 'market', id?.toString()],
    queryFn: () => reads.market(id as bigint),
    enabled: READS_READY && id !== undefined,
    refetchInterval: 8_000,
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
    queryKey: ['cubra', 'void', m?.id.toString()],
    queryFn: () => reads.voidReason(m as Market),
    enabled: READS_READY && voided,
    staleTime: Infinity,
  });
}

/** The latest batches of a market (newest last): the waiting one and the odds history. */
export function useBatches(m: Market | undefined, last = 6) {
  return useQuery({
    queryKey: ['cubra', 'batches', m?.id.toString(), m?.batches, m?.pricing],
    queryFn: () => {
      const n = (m as Market).batches;
      const from = Math.max(0, n - last);
      return Promise.all(Array.from({ length: n - from }, (_, i) => reads.batch((m as Market).id, from + i)));
    },
    enabled: READS_READY && m !== undefined,
    refetchInterval: 8_000,
  });
}

/** One batch, such as the one your order waits in. */
export function useBatch(id: bigint, index: number | undefined) {
  return useQuery({
    queryKey: ['cubra', 'batch', id.toString(), index],
    queryFn: () => reads.batch(id, index as number),
    enabled: READS_READY && index !== undefined && index >= 0,
    refetchInterval: 8_000,
  });
}

/** What bettors in this market made public. */
export function useReveals(id: bigint) {
  return useQuery({
    queryKey: ['cubra', 'reveals', id.toString()],
    queryFn: () => reads.reveals(id),
    enabled: READS_READY,
    refetchInterval: 15_000,
  });
}

/** Bonds the connected account can withdraw from the markets contract. */
export function useBondCredit() {
  const { address } = useMe();
  return useQuery({
    queryKey: ['cubra', 'bondCredit', address],
    queryFn: () => reads.bondCredit(address as Address),
    enabled: READS_READY && Boolean(address),
    refetchInterval: 15_000,
  });
}

/** The vault's binding (challenger C-01), read live. */
export function useVaultBinding() {
  return useQuery({ queryKey: ['cubra', 'binding'], queryFn: () => reads.vaultBinding(), enabled: READS_READY, refetchInterval: 30_000 });
}

/** Distinct addresses that bet in a market (the bettorCount view); null when it can't be read (CHALLENGE M-01). */
export function useBettorCount(id: bigint | undefined) {
  return useQuery({
    queryKey: ['cubra', 'bettors', id?.toString()],
    queryFn: () => reads.bettorCount(id as bigint),
    enabled: READS_READY && id !== undefined,
    refetchInterval: 15_000,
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
  refetchInterval: (q: { state: { data?: Position } }) => (q.state.data && !q.state.data.claimed ? Math.round(15_000 * (0.7 + Math.random() * 0.6)) : false),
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

/** The wallet's USDC and cUSDC, and the actor's sealed Cubra balance (Phase 2: the profile's; none while locked). */
export function useBalances() {
  const { address } = useMe();
  const actor = useActor();
  const q = useQuery({
    queryKey: ['cubra', 'balances', address, actor],
    queryFn: async () => {
      const a = address as Address;
      // Phase 2: the profile's balance is read on its own client, a moment apart from the wallet's (P2-H-02).
      const vaultQ = PHASE2 ? new Promise((r) => setTimeout(r, 400 + Math.random() * 1600)).then(() => reads.vaultBalance(actor as Address)) : reads.vaultBalance(actor as Address);
      const [usdc, cusdc, vault] = await Promise.all([reads.usdcBalance(a), reads.cusdcBalance(a), vaultQ]);
      return { usdc, cusdc, vault };
    },
    enabled: READS_READY && Boolean(address) && Boolean(actor),
    refetchInterval: 10_000,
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
    refetchInterval: 10_000,
  });
}

const ROUNDS_READY = PHASE2 && READS_READY;
const roundPoll = jittered(15_000);

export function useRoundRules() {
  return useQuery({ queryKey: ['cubra', 'p2', 'rules'], queryFn: async () => (await loadRoundReads()).rules(), enabled: ROUNDS_READY, staleTime: 60_000 });
}

export function useOpenDepositRound() {
  return useQuery({ queryKey: ['cubra', 'p2', 'dround'], queryFn: async () => (await loadRoundReads()).openDepositRound(), enabled: ROUNDS_READY, refetchInterval: roundPoll });
}

export function useOpenWithdrawalRound(toUSDC: boolean) {
  return useQuery({
    queryKey: ['cubra', 'p2', 'wround', toUSDC],
    queryFn: async () => (await loadRoundReads()).openWithdrawalRound(toUSDC),
    enabled: ROUNDS_READY,
    refetchInterval: roundPoll,
  });
}

/**
 * P2-H-01: the deposit rounds to claim. The profile claims EVERY closed round since its first one (recorded when it
 * was made; round 0 after a recovery), not only those its wallet put money into: claiming only those would point
 * at the wallet's rounds. `mine`: rounds this browser's wallet deposited into, shown as rows (with "Get it back"
 * if a round got stuck).
 */
export function useMyDepositRounds() {
  const { address } = useMe();
  const actor = useActor();
  return useQuery({
    queryKey: ['cubra', 'p2', 'mydep', address, actor],
    queryFn: async () => {
      const rr = await loadRoundReads();
      const { deposit } = await rr.counts();
      const from = actor ? firstRound() : deposit;
      const all: bigint[] = [];
      for (let id = from; id < deposit; id++) all.push(id);
      const infos = await Promise.all(all.map((id) => rr.depositRound(id)));
      const closedInfos = infos.filter((r) => r.closed);
      const closed = closedInfos.map((r) => r.id);
      const claimed = new Set<string>();
      if (actor)
        for (const id of closed) {
          // One request per round, on the profile's client, never batched with the wallet's.
          if (await rr.hasClaimedDepositRound(id, actor)) claimed.add(id.toString());
        }
      // With each round's total slots, for packing claimDepositRounds batches (at most maxRoundSize slots each).
      const toClaim = closedInfos.filter((r) => !claimed.has(r.id.toString())).map((r) => ({ id: r.id, slots: r.slots }));
      const mine = await Promise.all(
        depositRoundsOf(address as Address).map(async (id) => {
          const [r, slot] = await Promise.all([rr.depositRound(id), rr.depositSlotOf(id, address as Address)]);
          const done = claimed.has(id.toString()) || (id < from && actor !== undefined && r.closed && (await rr.hasClaimedDepositRound(id, actor)));
          return { ...r, claimed: done, back: slot.back, hasSlot: slot.has };
        }),
      );
      return { mine, toClaim, from };
    },
    enabled: ROUNDS_READY && Boolean(address),
    refetchInterval: roundPoll,
  });
}

/** Withdrawals this browser filed for the open profile, with their round state, payout and unwrap. */
export function useMyWithdrawals() {
  const actor = useActor();
  return useQuery({
    queryKey: ['cubra', 'p2', 'mywd', actor],
    queryFn: async () => {
      const rr = await loadRoundReads();
      return Promise.all(
        withdrawalsOf(actor as Address).map(async (w) => {
          const id = BigInt(w.round);
          const to = destinationOf(w);
          const [round, paid, slot] = await Promise.all([
            rr.withdrawalRound(id),
            to ? rr.hasBeenPaidOut(id, to) : Promise.resolve(false),
            rr.withdrawalSlotOf(id, actor as Address),
          ]);
          const unwrapping = paid && round.toUSDC && to ? await rr.unwrapPending(id, to).catch(() => false) : false;
          return { w, to, round, paid, unwrapping, cancelled: slot.back };
        }),
      );
    },
    enabled: ROUNDS_READY && Boolean(actor),
    refetchInterval: roundPoll,
  });
}

/** P2-M-02: the next one-time address nobody has used on-chain (used ones are skipped). */
export function useFreeOneTime() {
  const actor = useActor();
  return useQuery({
    queryKey: ['cubra', 'p2', 'ot', actor, nextOneTimeIndex()],
    queryFn: async () => {
      const used = (await import('../chain/profileRpc')).oneTimeUsed;
      return (await nextFreeOneTime(used)) ?? null;
    },
    enabled: ROUNDS_READY && Boolean(actor),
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
  CubraStillPricing: 'Your earlier order is being priced right now. Try again in a minute. Nothing was taken.',
  CubraBatchNotReady: 'This batch isn’t ready yet: it needs 3 accounts and a few minutes. Nothing was taken.',
  CubraNoOrder: 'There is no waiting order to take back.',
  CubraNoLiquidity: 'The market maker is out of test liquidity for new markets. Nothing was taken.',
  CubraTooEarly: 'Too early for this step. Nothing was taken.',
  CubraBettingClosed: 'Betting has closed on this market. Nothing was taken.',
  CubraDeadlinePassed: 'The deadline for this step has passed. Nothing was taken.',
  CubraWrongState: 'The market moved on before this landed. Nothing was taken.',
  CubraNoPosition: 'This wallet has no position in this market.',
  CubraNotCreator: 'Only the market’s creator can do this. Nothing was taken.',
  CubraNotOracle: 'Only the oracle can do this. Nothing was taken.',
  OwnableUnauthorizedAccount: 'Only the Cubra admin or oracle wallet can do this. Nothing was taken.',
  CubraCreatorCannotChallenge: 'A creator can’t challenge their own outcome.',
  CubraNoBondCredit: 'There is no bond to withdraw. Nothing was taken.',
  // Phase 2 rounds (vault v3)
  CubraVaultAlreadyInRound: 'This wallet already has a deposit in the open round. Wait for the next round. Nothing was taken.',
  CubraVaultAlreadyPaid: 'Already paid out from this round.',
  CubraVaultRoundNotClosed: 'This round hasn’t closed yet. Nothing was taken.',
  CubraVaultRoundNotClosable: 'This round can’t close yet. Nothing was taken.',
  CubraVaultNotStuck: 'Not yet: a round can be taken back only once it’s stuck. Nothing was taken.',
  CubraVaultNoSlot: 'Nothing to take back from this round: no slot, or already taken back.',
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
export type Phase = 'open' | 'closing' | 'voided' | 'awaiting' | 'proposed' | 'challenged' | 'resolved';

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
