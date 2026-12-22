// The keeper's work, one pass at a time. Decisions come from on-chain views (plus, where the RPC serves them, the
// public Bet events, to know which markets have bets), so a pass is idempotent and a restarted or duplicated
// keeper simply picks up where the chain is.
//
// Per market, by state (chain time, not wall-clock time):
//   Open, closeTime passed       -> requestMinimumCheck(id)
//   CheckRequested               -> public decryption of minimumCheckHandle(id) with Zama's KMS proof
//                                   -> finalizeMinimumCheck(id, abiEncodedClearValues, decryptionProof)
//   Resolved / Settling          -> settleStep(id, settleStepsPerTx()) until Settled (5 calls, 6 with a fee)
//   Proposed, window over        -> finalize(id)                  (housekeeping, anyone may call it)
//   AwaitingOutcome / Challenged, past voidableAfter -> finalize(id) (voids so funds are never stuck)
//   Resolved / Settling, past voidableAfter (settlement timeout, when the contracts have it) -> finalize(id)
//   Settled / Voided             -> claimFor(id, account) for every position not yet claimed, in the same pass
//                                   that settles or voids it (challenger M-02: if only winners claimed, Claimed
//                                   events would sort bettors by side). The bettor list comes from Bet events.
// The keeper holds no decryption rights: the only value it ever reads in clear is the public minimum bit.
//
// Spam resistance (challenger L-04): anyone can create community markets, so a pass does the work that moves
// money first and spends a bounded budget:
//   1. settlement of resolved markets (well inside the 30-day settlement timeout), then claims for every
//      position of settled and voided markets
//   2. finishing requested checks   3. housekeeping finalize
//   4. minimum checks of closed markets with bets (or unknown bets): imported (admin-curated) before community,
//      community ordered by number of bettors
//   5. markets known to have NO bets: at most `maxEmptyChecksPerPass` per pass (their check only voids them and
//      returns a community creator's bond; anyone can also call requestMinimumCheck themselves)
// Budgets per pass: `maxTxPerPass` transactions and `maxDecryptsPerPass` public decryptions. What doesn't fit is
// counted in `deferred` and done in a later pass, in the same order.
import type { Address, Hex, PublicClient } from 'viem';
import type { ZamaSDK } from '@zama-fhe/sdk';
import { MarketKind, MarketState, marketsAbi, stateName } from '../lib/abi.ts';
import type { BetIndex } from '../lib/bets.ts';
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
  sdk: ZamaSDK;
  log: Logger;
  /** Also finalize unchallenged community outcomes and void timed-out markets. Default true. */
  housekeeping?: boolean;
  /** Who bet where (public Bet events). Without it, or when the RPC serves no logs, bet counts are unknown and
   * closed markets are all treated as possibly having bets (still imported first, still within budget). */
  bets?: BetIndex;
  /** Most transactions per pass. Default 100. */
  maxTxPerPass?: number;
  /** Most public decryptions (relayer calls) per pass. Default 20. */
  maxDecryptsPerPass?: number;
  /** Most minimum checks per pass on markets known to have no bets. Default 2. */
  maxEmptyChecksPerPass?: number;
}

export interface PassResult {
  markets: number;
  actions: { id: bigint; action: string; tx?: Hex; detail?: string }[];
  errors: { id: bigint; action: string; reason: string }[];
  /** Work left for a later pass because the budget ran out. */
  deferred: number;
}

export type TaskKind = 'settle' | 'claims' | 'finalizeCheck' | 'housekeeping' | 'check' | 'emptyCheck';
export interface Task {
  kind: TaskKind;
  m: MarketRow;
  priority: number;
  bettors: number; // -1 when unknown
}
interface Budget {
  tx: number;
  decrypt: number;
  empty: number;
}

export class Keeper {
  private stepsPerTx: number | undefined;
  private lastError = new Map<string, string>();
  private lastDeferred = 0;
  private claimedDone = new Set<bigint>(); // settled markets whose every known position is claimed
  private claimed = new Set<string>(); // `${id}:${account}` known claimed
  private warned = new Set<string>();
  constructor(private o: KeeperOptions) {}

  private warnOnce(key: string, msg: string) {
    if (this.warned.has(key)) return;
    this.warned.add(key);
    this.o.log.warn(msg);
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

  /** Reads new Bet events now (pass() does this itself; for callers of plan()). */
  async refreshBets(): Promise<void> {
    if (this.o.bets) await this.o.bets.refresh();
  }

  /** Decides what this pass should do, most important first. Reads chain time once. */
  async plan(rows: MarketRow[]): Promise<Task[]> {
    const now = await chainNow(this.publicClient);
    const tasks: Task[] = [];
    const bettorsOf = (id: bigint) => this.o.bets?.count(id) ?? -1;
    for (const m of rows) {
      const imported = m.kind === MarketKind.Imported ? 0 : 1;
      switch (m.state) {
        case MarketState.Resolved:
        case MarketState.Settling:
          tasks.push({ kind: 'settle', m, priority: 10 + imported, bettors: bettorsOf(m.id) });
          // Settlement timeout (contracts with settlementTimeout()): only if settling never finished.
          if (this.o.housekeeping !== false) tasks.push({ kind: 'housekeeping', m, priority: 30 + imported, bettors: bettorsOf(m.id) });
          break;
        case MarketState.Settled:
        case MarketState.Voided:
          if (!this.claimedDone.has(m.id)) tasks.push({ kind: 'claims', m, priority: 15 + imported, bettors: bettorsOf(m.id) });
          break;
        case MarketState.CheckRequested:
          tasks.push({ kind: 'finalizeCheck', m, priority: 20 + imported, bettors: bettorsOf(m.id) });
          break;
        case MarketState.Proposed:
        case MarketState.AwaitingOutcome:
        case MarketState.Challenged:
          if (this.o.housekeeping !== false) tasks.push({ kind: 'housekeeping', m, priority: 30 + imported, bettors: bettorsOf(m.id) });
          break;
        case MarketState.Open: {
          if (now < m.closeTime) break;
          const n = bettorsOf(m.id);
          if (n === 0) tasks.push({ kind: 'emptyCheck', m, priority: 50 + imported, bettors: 0 });
          else tasks.push({ kind: 'check', m, priority: 40 + imported, bettors: n });
          break;
        }
        default:
          break;
      }
    }
    // Most important first; among equals, more bettors (more money waiting) first, then the oldest market.
    return tasks.sort((a, b) => a.priority - b.priority || b.bettors - a.bettors || Number(a.m.id - b.m.id));
  }

  async pass(): Promise<PassResult> {
    const r: PassResult = { markets: 0, actions: [], errors: [], deferred: 0 };
    if (this.o.bets) await this.o.bets.refresh();
    await this.refreshSettleSteps();
    const rows = await this.listMarkets();
    r.markets = rows.length;
    const budget: Budget = { tx: this.o.maxTxPerPass ?? 100, decrypt: this.o.maxDecryptsPerPass ?? 20, empty: this.o.maxEmptyChecksPerPass ?? 2 };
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
      this.o.log.info(`budget reached: ${r.deferred} task(s) left for the next pass (limits per pass: ${this.o.maxTxPerPass ?? 100} tx, ${this.o.maxDecryptsPerPass ?? 20} decryptions, ${this.o.maxEmptyChecksPerPass ?? 2} no-bet checks)`);
    this.lastDeferred = r.deferred;
    return r;
  }

  /** Whether a task can start within what is left of this pass's budget. */
  private fits(t: Task, b: Budget): boolean {
    switch (t.kind) {
      case 'settle':
      case 'housekeeping':
      case 'claims':
        return b.tx >= 1;
      case 'finalizeCheck':
        return b.tx >= 1 && b.decrypt >= 1;
      case 'check':
        return b.tx >= 2 && b.decrypt >= 1;
      case 'emptyCheck':
        return b.tx >= 2 && b.decrypt >= 1 && b.empty >= 1;
    }
  }

  private async run(t: Task, r: PassResult, b: Budget) {
    const { m } = t;
    switch (t.kind) {
      case 'settle':
        return this.settle(m, r, b);
      case 'claims':
        return this.claimAll(m, r, b);
      case 'finalizeCheck':
        return this.finalizeCheck(m.id, r, b);
      case 'housekeeping':
        return this.housekeeping(m, r, b);
      case 'emptyCheck':
        b.empty--;
      // fall through: same work, it just has its own small quota
      case 'check': {
        b.tx--;
        try {
          const { hash } = await send(this.o.sender, { address: this.o.markets, abi: marketsAbi, functionName: 'requestMinimumCheck', args: [m.id] });
          this.ok(r, m.id, 'requestMinimumCheck', hash, t.kind === 'emptyCheck' ? 'no bets: this voids it' : undefined);
        } catch (e) {
          // Another keeper (anyone may run one) got there first: carry on from the state it left.
          const now = await this.stateOf(m.id);
          if (now === MarketState.CheckRequested) this.o.log.debug(`market ${m.id}: check already requested by someone else`);
          else {
            if (now === MarketState.Open) this.fail(r, m.id, 'requestMinimumCheck', e);
            return;
          }
        }
        // Finish it in the same pass.
        return this.finalizeCheck(m.id, r, b);
      }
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

  /** Public decryption of the single "minimum met" bit, then the on-chain proof check. */
  async finalizeCheck(id: bigint, r: PassResult, b: Budget = { tx: 1, decrypt: 1, empty: 0 }) {
    if (b.tx < 1 || b.decrypt < 1) {
      r.deferred++;
      return;
    }
    let handle: Hex;
    try {
      handle = await this.read<Hex>('minimumCheckHandle', [id]);
    } catch (e) {
      this.fail(r, id, 'minimumCheckHandle', e);
      return;
    }
    b.decrypt--;
    let res: { clearValues: Record<string, unknown>; abiEncodedClearValues: Hex; decryptionProof: Hex };
    try {
      res = (await this.o.sdk.decryption.decryptPublicValuesWithProof([handle])) as any;
    } catch (e) {
      // On testnet the gateway needs a little time to see makePubliclyDecryptable; the next pass retries.
      this.fail(r, id, 'public decryption', e);
      return;
    }
    const met = Object.values(res.clearValues)[0];
    b.tx--;
    try {
      const { hash } = await send(this.o.sender, {
        address: this.o.markets,
        abi: marketsAbi,
        functionName: 'finalizeMinimumCheck',
        args: [id, res.abiEncodedClearValues, res.decryptionProof],
      });
      this.ok(r, id, 'finalizeMinimumCheck', hash, `minimum ${met ? 'met' : 'not met: voided, refunds open'}`);
      if (!met) await this.claimAll({ id } as MarketRow, r, b); // refunds for everyone in the same pass
    } catch (e) {
      if ((await this.stateOf(id)) === MarketState.CheckRequested) this.fail(r, id, 'finalizeMinimumCheck', e);
      else this.o.log.debug(`market ${id}: check already finalized by someone else`);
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
    const bettors = this.o.bets?.bettorsOf(m.id);
    if (!bettors) {
      this.warnOnce('claims-nologs', 'no bettor list (this RPC serves no logs; set CUBRA_LOGS_RPC_URL): claimFor for settled and voided markets skipped');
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
