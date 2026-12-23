// The keeper's work, one pass at a time. Every decision comes from on-chain views (no logs, no local state:
// bettorCount / bettorsOf say who bet where), so a pass is idempotent, it works on the public BSC testnet RPC
// (which refuses eth_getLogs), and a restarted or duplicated keeper simply picks up where the chain is.
//
// Since H-02 the minimum rule is sealed: closing needs no transaction (past closeTime an Open market reads as
// AwaitingOutcome), the oracle (imported) or the creator (community) gives the outcome, and EVERY resolved market
// is settled, minimum met or not; the claim then pays the winnings or, if the minimum was not met, the exact stake.
// Nothing is ever publicly decrypted, so the keeper needs no relayer, no SDK and no decryption rights at all.
//
// Phase 2: with `vault` set, a pass first closes the vault's closable deposit and withdrawal rounds (anyone may;
// lib/rounds.ts), at most 3 per pass, inside the budget. A Phase 1 vault has no rounds and is skipped.
//
// Per market, by state (chain time, not wall-clock time):
//   Resolved / Settling          -> settleStep(id, settleStepsPerTx()) until Settled (5 calls, 6 with a fee)
//   Settled / Voided             -> claimFor(id, account) for every position not yet claimed, in the same pass
//                                   that settles or voids it (challenger M-02: if only winners claimed, Claimed
//                                   events would sort bettors by side). The bettor list comes from bettorsOf.
//   Proposed, window over        -> finalize(id)                  (housekeeping, anyone may call it)
//   AwaitingOutcome / Challenged, past voidableAfter -> finalize(id) (voids so funds are never stuck)
//   Resolved / Settling, past voidableAfter (settlement timeout) -> finalize(id)
//   Open / AwaitingOutcome       -> nothing: the outcome is the oracle's or the creator's to give
//
// Spam resistance (challenger L-04): anyone can create community markets, so a pass does the work that moves
// money first and spends a bounded budget:
//   1. settlement of resolved markets with bets (imported before community, more bettors first), then claims
//      for every position of settled and voided markets, in the same pass
//   2. housekeeping finalize (unchallenged proposals, timeout voids)
//   3. settlement of resolved markets with NO bets: at most `maxEmptySettlesPerPass` per pass (nobody is owed
//      anything; settling only moves them to Settled, and they void by themselves after the settlement timeout)
// Budget per pass: `maxTxPerPass` transactions. What doesn't fit is counted in `deferred` and done in a later
// pass, in the same order.
import type { Address, Hex, PublicClient } from 'viem';
import { MarketKind, MarketState, marketsAbi, stateName } from '../lib/abi.ts';
import { bettorCount, bettorsOf } from '../lib/bets.ts';
import { closeClosableRounds, roundLabel, type ClosePolicy } from '../lib/rounds.ts';
import { chainNow, reason, send, type Logger, type Sender } from '../lib/tx.ts';

export interface MarketRow {
  id: bigint;
  kind: number;
  state: number;
  question: string;
  closeTime: bigint;
  settleDone: number;
  settleTotal: number;
}

export interface KeeperOptions {
  markets: Address;
  sender: Sender;
  log: Logger;
  /** Also finalize unchallenged community outcomes and void timed-out markets. Default true. */
  housekeeping?: boolean;
  /** Most transactions per pass. Default 100. */
  maxTxPerPass?: number;
  /** Most settlements per pass of resolved markets with no bets. Default 2. */
  maxEmptySettlesPerPass?: number;
  /** Phase 2: the vault, to close its closable deposit and withdrawal rounds (anyone may). Skipped for a Phase 1
   * vault (no rounds) or when unset. At most 3 closes per pass, counted in the budget. */
  vault?: Address;
  /** When to close a closable round (lib/rounds.ts closePolicy: target size or max wait). Default: at once. */
  closePolicy?: ClosePolicy;
}

export interface PassResult {
  markets: number;
  actions: { id: bigint; action: string; tx?: Hex; detail?: string }[];
  errors: { id: bigint; action: string; reason: string }[];
  /** Work left for a later pass because the budget ran out. */
  deferred: number;
  /** Phase 2 rounds this pass closed. */
  roundsClosed: { round: string; slots: number; tx: Hex }[];
}

export type TaskKind = 'settle' | 'claims' | 'housekeeping' | 'emptySettle';
export interface Task {
  kind: TaskKind;
  m: MarketRow;
  priority: number;
  bettors: number; // -1 when unknown
}
interface Budget {
  tx: number;
  empty: number;
}

export class Keeper {
  private stepsPerTx: number | undefined;
  private lastError = new Map<string, string>();
  private lastDeferred = 0;
  private claimedDone = new Set<bigint>(); // settled or voided markets whose every position is claimed
  private claimed = new Set<string>(); // `${id}:${account}` known claimed
  private head?: { number: bigint; hash: Hex }; // last block seen, to notice the chain going back
  constructor(private o: KeeperOptions) {}

  /**
   * The claim caches hold market ids, which a chain that goes back (a local evm_revert after an e2e run on the
   * dev:stack node, or a reorg) reuses for other markets: forget them when the block we saw last is gone.
   */
  private async checkHead() {
    const latest = await this.publicClient.getBlock({ blockTag: 'latest' });
    const prev = this.head;
    this.head = { number: latest.number, hash: latest.hash };
    if (!prev) return;
    const same =
      latest.number === prev.number
        ? latest.hash === prev.hash
        : latest.number > prev.number && (await this.publicClient.getBlock({ blockNumber: prev.number }).catch(() => undefined))?.hash === prev.hash;
    if (same) return;
    if (this.claimed.size || this.claimedDone.size) this.o.log.info('the chain went back (revert or reorg): forgetting which positions were claimed');
    this.claimed.clear();
    this.claimedDone.clear();
  }



  get publicClient(): PublicClient {
    return this.o.sender.publicClient;
  }

  private read<T>(functionName: string, args: readonly unknown[] = []): Promise<T> {
    return this.publicClient.readContract({ address: this.o.markets, abi: marketsAbi, functionName: functionName as any, args: args as any }) as Promise<T>;
  }

  async listMarkets(): Promise<MarketRow[]> {
    const count = await this.read<bigint>('marketCount');
    const rows: MarketRow[] = [];
    const page = 50n;
    for (let off = 0n; off < count; off += page) {
      const views = await this.read<any[]>('getMarkets', [off, page]);
      for (const v of views)
        rows.push({
          id: v.id,
          kind: Number(v.kind),
          state: Number(v.state),
          question: v.question,
          closeTime: v.closeTime,
          settleDone: Number(v.settleDone),
          settleTotal: Number(v.settleTotal),
        });
    }
    return rows;
  }

  /** settleStepsPerTx(), read once per pass: the admin may lower it (setSettleStepsPerTx), so it's never cached
   * longer. If the read fails, the last value is kept (13 before any read: the contract's starting value). */
  async refreshSettleSteps(): Promise<number> {
    try {
      const v = Number(await this.read<number>('settleStepsPerTx'));
      if (this.stepsPerTx !== undefined && v !== this.stepsPerTx) this.o.log.info(`settleStepsPerTx changed: ${this.stepsPerTx} -> ${v}`);
      this.stepsPerTx = v;
    } catch (e) {
      this.o.log.warn(`settleStepsPerTx() read failed (${reason(e)}); using ${this.stepsPerTx ?? 13}`);
    }
    return this.stepsPerTx ?? 13;
  }

  /** Log a failure once per (market, action, reason); repeats go to debug so a stuck market doesn't flood the log. */
  private fail(r: PassResult, id: bigint, action: string, e: unknown) {
    const why = reason(e);
    const key = `${id}:${action}`;
    if (this.lastError.get(key) === why) this.o.log.debug(`market ${id}: ${action} still failing: ${why}`);
    else this.o.log.warn(`market ${id}: ${action} failed: ${why}`);
    this.lastError.set(key, why);
    r.errors.push({ id, action, reason: why });
  }

  private ok(r: PassResult, id: bigint, action: string, tx?: Hex, detail?: string) {
    this.lastError.delete(`${id}:${action}`);
    r.actions.push({ id, action, tx, detail });
    this.o.log.info(`market ${id}: ${action}${detail ? ` (${detail})` : ''}${tx ? ` tx ${tx}` : ''}`);
  }

  /** Decides what this pass should do, most important first. */
  async plan(rows: MarketRow[]): Promise<Task[]> {
    const tasks: Task[] = [];
    for (const m of rows) {
      const imported = m.kind === MarketKind.Imported ? 0 : 1;
      switch (m.state) {
        case MarketState.Resolved:
        case MarketState.Settling:
          tasks.push({ kind: 'settle', m, priority: 10 + imported, bettors: -1 });
          // Settlement timeout: only if settling never finished.
          if (this.o.housekeeping !== false) tasks.push({ kind: 'housekeeping', m, priority: 30 + imported, bettors: -1 });
          break;
        case MarketState.Settled:
        case MarketState.Voided:
          if (!this.claimedDone.has(m.id)) tasks.push({ kind: 'claims', m, priority: 15 + imported, bettors: -1 });
          break;
        case MarketState.Proposed:
        case MarketState.AwaitingOutcome:
        case MarketState.Challenged:
          if (this.o.housekeeping !== false) tasks.push({ kind: 'housekeeping', m, priority: 30 + imported, bettors: -1 });
          break;
        default:
          break; // Open (betting) or AwaitingOutcome before any deadline: nothing for a keeper to do
      }
    }
    // bettorCount(id) for each market with a task (a few reads at a time). A resolved market with none is an
    // emptySettle: nobody is owed anything, so it comes last and has its own small quota. If the read fails, it
    // counts as unknown and is settled normally.
    for (let i = 0; i < tasks.length; i += 10)
      await Promise.all(
        tasks.slice(i, i + 10).map(async (t) => {
          t.bettors = await bettorCount(this.publicClient, this.o.markets, t.m.id).catch(() => -1);
          if (t.kind === 'settle' && t.bettors === 0) {
            t.kind = 'emptySettle';
            t.priority += 40;
          }
        }),
      );
    // Most important first; among equals, more bettors (more money waiting) first, then the oldest market.
    return tasks.sort((a, b) => a.priority - b.priority || b.bettors - a.bettors || Number(a.m.id - b.m.id));
  }

  async pass(): Promise<PassResult> {
    const r: PassResult = { markets: 0, actions: [], errors: [], deferred: 0, roundsClosed: [] };
    await this.checkHead();
    await this.refreshSettleSteps();
    const rows = await this.listMarkets();
    r.markets = rows.length;
    const budget: Budget = { tx: this.o.maxTxPerPass ?? 100, empty: this.o.maxEmptySettlesPerPass ?? 2 };
    if (this.o.vault) await this.closeRounds(r, budget);
    for (const t of await this.plan(rows)) {
      if (!this.fits(t, budget)) {
        r.deferred++;
        continue;
      }
      try {
        await this.run(t, r, budget);
      } catch (e) {
        this.fail(r, t.m.id, `${t.kind} (${stateName(t.m.state)})`, e);
      }
    }
    if (r.deferred && r.deferred !== this.lastDeferred)
      this.o.log.info(`budget reached: ${r.deferred} task(s) left for the next pass (limits per pass: ${this.o.maxTxPerPass ?? 100} tx, ${this.o.maxEmptySettlesPerPass ?? 2} settlements of markets with no bets)`);
    this.lastDeferred = r.deferred;
    return r;
  }

  /** Phase 2: close the closable rounds (deposit, cUSDC and USDC withdrawal) the close policy allows, first, within the budget. */
  private async closeRounds(r: PassResult, b: Budget) {
    try {
      const res = await closeClosableRounds(this.o.sender, this.o.vault!, this.o.log, Math.min(3, b.tx), this.o.closePolicy);
      b.tx -= res.closed.length;
      for (const c of res.closed) r.roundsClosed.push({ round: roundLabel(c.round), slots: c.round.slots, tx: c.tx });
      for (const e of res.errors) this.fail(r, e.round.id, `close ${roundLabel(e.round)}`, new Error(e.reason));
    } catch (e) {
      this.fail(r, -1n, 'read rounds', e);
    }
  }

  /** Whether a task can start within what is left of this pass's budget. */
  private fits(t: Task, b: Budget): boolean {
    switch (t.kind) {
      case 'settle':
      case 'housekeeping':
      case 'claims':
        return b.tx >= 1;
      case 'emptySettle':
        return b.tx >= 1 && b.empty >= 1;
    }
  }

  private async run(t: Task, r: PassResult, b: Budget) {
    const { m } = t;
    switch (t.kind) {
      case 'settle':
        return this.settle(m, r, b);
      case 'claims':
        return this.claimAll(m, r, b);
      case 'housekeeping':
        return this.housekeeping(m, r, b);
      case 'emptySettle':
        b.empty--;
        return this.settle(m, r, b);
    }
  }

  private async housekeeping(m: MarketRow, r: PassResult, b: Budget) {
    let d: readonly [bigint, bigint, bigint];
    try {
      d = await this.read<readonly [bigint, bigint, bigint]>('deadlines', [m.id]);
    } catch {
      return; // older contracts without deadlines(): nothing to do
    }
    const now = await chainNow(this.publicClient);
    const [, challengeUntil, voidableAfter] = d;
    // Resolved / Settling: settlement earlier in this pass usually finished it; only a stuck one is voided.
    if ((m.state === MarketState.Resolved || m.state === MarketState.Settling) && (voidableAfter === 0n || now < voidableAfter)) return;
    if (m.state === MarketState.Resolved || m.state === MarketState.Settling) {
      const st = await this.stateOf(m.id);
      if (st !== MarketState.Resolved && st !== MarketState.Settling) return;
    }
    const due = (m.state === MarketState.Proposed && challengeUntil > 0n && now > challengeUntil) || (voidableAfter > 0n && now >= voidableAfter);
    if (!due) return;
    b.tx--;
    try {
      const { hash } = await send(this.o.sender, { address: this.o.markets, abi: marketsAbi, functionName: 'finalize', args: [m.id] });
      const after = await this.read<any>('getMarket', [m.id]);
      const state = Number(after.state);
      this.ok(r, m.id, 'finalize', hash, `now ${stateName(state)}`);
      // Carry on in the same pass: settle a resolved market, or claim the refunds of a voided one.
      if (state === MarketState.Resolved) return this.settle({ ...m, state }, r, b);
      if (state === MarketState.Voided) return this.claimAll({ ...m, state }, r, b);
    } catch (e) {
      if ((await this.stateOf(m.id)) === m.state) this.fail(r, m.id, 'finalize', e);
      else this.o.log.debug(`market ${m.id}: finalized by someone else`);
    }
  }

  private async stateOf(id: bigint): Promise<number> {
    return Number((await this.read<any>('getMarket', [id])).state);
  }

  /**
   * claimFor every position of a settled or voided market that isn't claimed yet, winners and losers alike, so a
   * Claimed event doesn't single out winners (M-02), and refunds reach everyone. A position already claimed by its
   * owner is skipped; claimFor itself does
   * nothing on a claimed position, so racing keepers or users cost gas but never fail.
   */
  async claimAll(m: MarketRow, r: PassResult, b: Budget) {
    let bettors: Address[];
    try {
      bettors = await bettorsOf(this.publicClient, this.o.markets, m.id); // pages through bettorsOf up to bettorCount
    } catch (e) {
      this.fail(r, m.id, 'bettorsOf', e);
      return;
    }
    let left = 0;
    for (const a of bettors) {
      const k = `${m.id}:${a}`;
      if (this.claimed.has(k)) continue;
      const [, , claimed] = await this.read<readonly [Hex, Hex, boolean, boolean, boolean]>('positionOf', [m.id, a]);
      if (claimed) {
        this.claimed.add(k);
        continue;
      }
      if (b.tx < 1) {
        left++;
        continue;
      }
      b.tx--;
      try {
        const { hash } = await send(this.o.sender, { address: this.o.markets, abi: marketsAbi, functionName: 'claimFor', args: [m.id, a] });
        this.claimed.add(k);
        this.ok(r, m.id, 'claimFor', hash, a);
      } catch (e) {
        left++;
        this.fail(r, m.id, `claimFor ${a}`, e);
      }
    }
    if (left) r.deferred++;
    else this.claimedDone.add(m.id);
  }

  /** settleStep until Settled (however many calls that takes: 5, or 6 with a fee), within the tx budget. */
  async settle(m: MarketRow, r: PassResult, b: Budget) {
    const steps = this.stepsPerTx ?? (await this.refreshSettleSteps());
    while (b.tx > 0) {
      b.tx--;
      let hash: Hex;
      try {
        ({ hash } = await send(this.o.sender, { address: this.o.markets, abi: marketsAbi, functionName: 'settleStep', args: [m.id, steps] }));
      } catch (e) {
        const now = await this.stateOf(m.id);
        if (now === MarketState.Settling || now === MarketState.Resolved) this.fail(r, m.id, 'settleStep', e);
        else this.o.log.debug(`market ${m.id}: settled by someone else`);
        return;
      }
      const v = await this.read<any>('getMarket', [m.id]);
      const state = Number(v.state);
      this.ok(r, m.id, 'settleStep', hash, `${v.settleDone}/${v.settleTotal} ${stateName(state)}`);
      // Claim for every position at once, so no early claim by a winner stands out (M-02).
      if (state === MarketState.Settled) return this.claimAll({ ...m, state }, r, b);
      if (state !== MarketState.Settling && state !== MarketState.Resolved) return;
    }
    r.deferred++; // budget ran out mid-settlement: the next pass continues
  }
}
