// One oracle run over the imported markets. Every decision comes from chain views plus the source's final result,
// so a run is idempotent: a market already proposed or resolved is left alone.
//
//   Open (betting)      source final -> closeNow(id), then resolve(id, outcome)   (decided early)
//   AwaitingOutcome     source final -> resolve(id, outcome)
//   Challenged          nothing: only a person decides a challenge
//   Proposed and later  nothing: the keeper finalizes after the challenge window and settles
//
// resolve() only PROPOSES: anyone can challenge within challengeWindow().
import type { Address, Hex } from 'viem';
import { MarketKind, MarketState, marketsAbi, stateName } from '../lib/abi.ts';
import { chainNow, reason, send, type Logger, type Sender } from '../lib/tx.ts';
import { judge, type GammaMarket } from './polymarket.ts';

/** The fields of a markets/curated.json entry that pin a Cubra market to its source. */
export interface SourceEntry {
  sourceId: string;
  question: string;
  sourceQuestion: string;
  sourceRef: string;
}

export interface OracleOptions {
  markets: Address;
  sender: Sender;
  log: Logger;
  sources: SourceEntry[];
  fetchMarket: (sourceId: string) => Promise<GammaMarket>;
  /** Read and report only: send nothing. */
  dryRun?: boolean;
}

export interface OracleResult {
  checked: number;
  /** Sent, or with dryRun the ones that would be sent. */
  actions: { id: bigint; action: 'closeNow' | 'resolve'; outcome?: boolean; tx?: Hex }[];
  skipped: { id: bigint; reason: string }[];
  errors: { id: bigint; reason: string }[];
}

/**
 * The curated entry for an on-chain market: its question AND its sourceRef must both match exactly. Where the
 * sourceRef carries a URL (older markets), it must also end in the entry's sourceId. Anything else is no mapping.
 */
export function findSource(m: { question: string; resolution: string }, sources: SourceEntry[]): SourceEntry | undefined {
  const hits = sources.filter(
    (s) => /^\d+$/.test(s.sourceId) && s.question === m.question && s.sourceRef === m.resolution && (!/https?:\/\//.test(s.sourceRef) || s.sourceRef.endsWith(`/markets/${s.sourceId}`)),
  );
  return hits.length === 1 ? hits[0] : undefined;
}

/** Warn this long before an undecided market can be voided (refunds). */
const VOID_WARNING = 7n * 24n * 3600n;

export async function runOracle(o: OracleOptions): Promise<OracleResult> {
  const r: OracleResult = { checked: 0, actions: [], skipped: [], errors: [] };
  const client = o.sender.publicClient;
  const read = <T>(functionName: string, args: readonly unknown[] = []) =>
    client.readContract({ address: o.markets, abi: marketsAbi, functionName: functionName as any, args: args as any }) as Promise<T>;

  const onChainOracle = await read<Address>('oracle');
  if (onChainOracle.toLowerCase() !== o.sender.account.address.toLowerCase())
    throw new Error(`${o.sender.account.address} is not the oracle of ${o.markets} (the oracle is ${onChainOracle})`);

  const count = await read<bigint>('marketCount');
  const rows: any[] = [];
  for (let off = 0n; off < count; off += 50n) rows.push(...(await read<any[]>('getMarkets', [off, 50n])));

  const note = (id: bigint, why: string, alert: boolean) => {
    r.skipped.push({ id, reason: why });
    (alert ? o.log.warn : o.log.info)(`market ${id}: skipped: ${why}`);
  };

  for (const m of rows) {
    if (Number(m.kind) !== MarketKind.Imported) continue;
    const id = m.id as bigint;
    const state = Number(m.state);
    if (state === MarketState.Challenged) {
      note(id, 'challenged: a person must call decideChallenge (never automatic)', true);
      continue;
    }
    if (state !== MarketState.Open && state !== MarketState.AwaitingOutcome) continue;
    r.checked++;
    try {
      const source = findSource(m, o.sources);
      if (!source) {
        note(id, 'mapping mismatch: no curated entry has this question and sourceRef', true);
        continue;
      }
      const v = judge(await o.fetchMarket(source.sourceId), source);
      if (!v.final) {
        note(id, v.reason, v.alert);
        if (state === MarketState.AwaitingOutcome) {
          const [, , voidableAfter] = await read<readonly [bigint, bigint, bigint]>('deadlines', [id]);
          if (voidableAfter > 0n && (await chainNow(client)) + VOID_WARNING >= voidableAfter)
            o.log.warn(`market ${id}: can be voided (refunds) from ${new Date(Number(voidableAfter) * 1000).toISOString()} unless it is resolved first`);
        }
        continue;
      }
      const word = v.outcome ? 'Yes' : 'No';
      const why = `source ${source.sourceId} resolved ${word}`;
      if (o.dryRun) {
        if (state === MarketState.Open) r.actions.push({ id, action: 'closeNow' });
        r.actions.push({ id, action: 'resolve', outcome: v.outcome });
        o.log.info(`market ${id}: would ${state === MarketState.Open ? 'closeNow and ' : ''}resolve ${word} (${why}; dry run)`);
        continue;
      }
      if (state === MarketState.Open) {
        const { hash } = await send(o.sender, { address: o.markets, abi: marketsAbi, functionName: 'closeNow', args: [id] });
        r.actions.push({ id, action: 'closeNow', tx: hash });
        o.log.info(`market ${id}: closed early (${why}) tx ${hash}`);
      }
      const { hash } = await send(o.sender, { address: o.markets, abi: marketsAbi, functionName: 'resolve', args: [id, v.outcome] });
      r.actions.push({ id, action: 'resolve', outcome: v.outcome, tx: hash });
      o.log.info(`market ${id}: proposed ${word} (${why}) tx ${hash}`);
    } catch (e) {
      // Someone else (another run, a person) may have moved it on; only report if it still needs us.
      const now = await read<any>('getMarket', [id]).then((x) => Number(x.state), () => undefined);
      if (now !== undefined && now !== MarketState.Open && now !== MarketState.AwaitingOutcome) o.log.info(`market ${id}: already ${stateName(now)}`);
      else {
        r.errors.push({ id, reason: reason(e) });
        o.log.error(`market ${id}: ${reason(e)}`);
      }
    }
  }
  return r;
}
