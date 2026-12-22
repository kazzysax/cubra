// The keeper's work, one pass at a time. Everything is decided from on-chain views (no logs, no local
// state), so a pass is idempotent and a restarted or duplicated keeper simply picks up where the chain is.
//
// Per market, by state (chain time, not wall-clock time):
//   Open, closeTime passed       -> requestMinimumCheck(id)
//   CheckRequested               -> public decryption of minimumCheckHandle(id) with Zama's KMS proof
//                                   -> finalizeMinimumCheck(id, abiEncodedClearValues, decryptionProof)
//   Resolved / Settling          -> settleStep(id, settleStepsPerTx()) until Settled
//   Proposed, window over        -> finalize(id)                  (housekeeping, anyone may call it)
//   AwaitingOutcome / Challenged, past voidableAfter -> finalize(id) (voids so funds are never stuck)
// The keeper holds no decryption rights: the only value it ever reads in clear is the public minimum bit.
import type { Address, Hex, PublicClient } from 'viem';
import type { ZamaSDK } from '@zama-fhe/sdk';
import { MarketState, marketsAbi, stateName } from '../lib/abi.ts';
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
  /** Most settleStep transactions per market per pass. Default 200 (a full settlement is 64 steps). */
  maxSettleTxPerPass?: number;
}

export interface PassResult {
  markets: number;
  actions: { id: bigint; action: string; tx?: Hex; detail?: string }[];
  errors: { id: bigint; action: string; reason: string }[];
}

export class Keeper {
  private stepsPerTx: number | undefined;
  private lastError = new Map<string, string>();
  constructor(private o: KeeperOptions) {}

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

  async settleSteps(): Promise<number> {
    if (this.stepsPerTx === undefined) {
      try {
        this.stepsPerTx = Number(await this.read<number>('settleStepsPerTx'));
      } catch {
        this.stepsPerTx = 15; // SPEC estimate; the contract caps maxSteps to its own safe size anyway
        this.o.log.warn('settleStepsPerTx() not available; using 15 steps per call');
      }
    }
    return this.stepsPerTx;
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

  async pass(): Promise<PassResult> {
    const r: PassResult = { markets: 0, actions: [], errors: [] };
    const rows = await this.listMarkets();
    r.markets = rows.length;
    for (const m of rows) {
      try {
        await this.handle(m, r);
      } catch (e) {
        this.fail(r, m.id, `handle ${stateName(m.state)}`, e);
      }
    }
    return r;
  }

  private async handle(m: MarketRow, r: PassResult) {
    const s = this.o.sender;
    const now = await chainNow(this.publicClient);
    switch (m.state) {
      case MarketState.Open: {
        if (now < m.closeTime) return;
        try {
          const { hash } = await send(s, { address: this.o.markets, abi: marketsAbi, functionName: 'requestMinimumCheck', args: [m.id] });
          this.ok(r, m.id, 'requestMinimumCheck', hash);
        } catch (e) {
          // Another keeper (anyone may run one) got there first: carry on from the state it left.
          const now = await this.stateOf(m.id);
          if (now === MarketState.CheckRequested) this.o.log.debug(`market ${m.id}: check already requested by someone else`);
          else {
            if (now === MarketState.Open) this.fail(r, m.id, 'requestMinimumCheck', e);
            return;
          }
        }
        // Fall through to finalize in the same pass.
        await this.finalizeCheck(m.id, r);
        return;
      }
      case MarketState.CheckRequested:
        await this.finalizeCheck(m.id, r);
        return;
      case MarketState.Resolved:
      case MarketState.Settling:
        await this.settle(m, r);
        return;
      case MarketState.Proposed:
      case MarketState.AwaitingOutcome:
      case MarketState.Challenged: {
        if (this.o.housekeeping === false) return;
        let d: readonly [bigint, bigint, bigint];
        try {
          d = await this.read<readonly [bigint, bigint, bigint]>('deadlines', [m.id]);
        } catch {
          return; // older contracts without deadlines(): nothing to do
        }
        const [, challengeUntil, voidableAfter] = d;
        const due =
          (m.state === MarketState.Proposed && challengeUntil > 0n && now > challengeUntil) ||
          (voidableAfter > 0n && now >= voidableAfter);
        if (!due) return;
        try {
          const { hash } = await send(s, { address: this.o.markets, abi: marketsAbi, functionName: 'finalize', args: [m.id] });
          const after = await this.read<any>('getMarket', [m.id]);
          this.ok(r, m.id, 'finalize', hash, `now ${stateName(Number(after.state))}`);
        } catch (e) {
          if ((await this.stateOf(m.id)) === m.state) this.fail(r, m.id, 'finalize', e);
          else this.o.log.debug(`market ${m.id}: finalized by someone else`);
        }
        return;
      }
      default:
        return; // Voided, Settled: nothing left for the keeper
    }
  }

  /** Public decryption of the single "minimum met" bit, then the on-chain proof check. */
  async finalizeCheck(id: bigint, r: PassResult) {
    let handle: Hex;
    try {
      handle = await this.read<Hex>('minimumCheckHandle', [id]);
    } catch (e) {
      this.fail(r, id, 'minimumCheckHandle', e);
      return;
    }
    let res: { clearValues: Record<string, unknown>; abiEncodedClearValues: Hex; decryptionProof: Hex };
    try {
      res = (await this.o.sdk.decryption.decryptPublicValuesWithProof([handle])) as any;
    } catch (e) {
      // On testnet the gateway needs a little time to see makePubliclyDecryptable; the next pass retries.
      this.fail(r, id, 'public decryption', e);
      return;
    }
    const met = Object.values(res.clearValues)[0];
    try {
      const { hash } = await send(this.o.sender, {
        address: this.o.markets,
        abi: marketsAbi,
        functionName: 'finalizeMinimumCheck',
        args: [id, res.abiEncodedClearValues, res.decryptionProof],
      });
      this.ok(r, id, 'finalizeMinimumCheck', hash, `minimum ${met ? 'met' : 'not met: voided, refunds open'}`);
    } catch (e) {
      if ((await this.stateOf(id)) === MarketState.CheckRequested) this.fail(r, id, 'finalizeMinimumCheck', e);
      else this.o.log.debug(`market ${id}: check already finalized by someone else`);
    }
  }

  private async stateOf(id: bigint): Promise<number> {
    return Number((await this.read<any>('getMarket', [id])).state);
  }

  async settle(m: MarketRow, r: PassResult) {
    const steps = await this.settleSteps();
    const cap = this.o.maxSettleTxPerPass ?? 200;
    for (let i = 0; i < cap; i++) {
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
      if (state !== MarketState.Settling && state !== MarketState.Resolved) return;
    }
  }
}
