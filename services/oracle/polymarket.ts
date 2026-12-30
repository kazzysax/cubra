// Reads Polymarket's public Gamma API and decides whether a source market has a final Yes/No result. Pure (no
// chain, no key), and it never guesses: anything that is not plainly final is a skip with a reason.
//
// Field meanings, checked against real markets on GET /markets/{id} (Dec 30, 2026):
//   outcomes, outcomePrices   JSON strings holding parallel arrays. After resolution the winner's price is "1" and
//                             the loser's "0" (253591, Trump 2024: ["Yes","No"] / ["1","0"]). A 50/50 resolution
//                             reads ["0.5","0.5"] (3149116). While trading they are live odds.
//   closed                    trading is over. NOT enough alone: some closed markets hold fractional prices.
//   active                    true even on resolved markets: ignored.
//   umaResolutionStatus       "proposed" | "disputed" (not final), "resolved" (final), or null (not resolved by
//                             UMA, or not yet: skipped here).
//   umaResolutionStatuses     JSON string: history of proposals and disputes. Can be "[]" on a resolved market.
//                             Any "disputed" in it means a human should look, even once resolved.

export const GAMMA_API = 'https://gamma-api.polymarket.com/markets';

/** The fields of a Gamma market this service reads. All untrusted. */
export interface GammaMarket {
  id?: unknown;
  question?: unknown;
  outcomes?: unknown;
  outcomePrices?: unknown;
  closed?: unknown;
  umaResolutionStatus?: unknown;
  umaResolutionStatuses?: unknown;
}

export type Verdict =
  | { final: true; outcome: boolean }
  /** `alert`: something a person should look at (dispute, 50/50, mismatch), not just "not decided yet". */
  | { final: false; reason: string; alert: boolean };

const skip = (reason: string, alert = true): Verdict => ({ final: false, reason, alert });

function stringArray(v: unknown): string[] | undefined {
  try {
    const a = JSON.parse(v as string);
    return Array.isArray(a) && a.every((x) => typeof x === 'string') ? a : undefined;
  } catch {
    return undefined;
  }
}

export function judge(m: GammaMarket, expected: { sourceId: string; sourceQuestion: string }): Verdict {
  if (!m || typeof m !== 'object') return skip('the API returned no market');
  if (String(m.id) !== expected.sourceId) return skip(`mapping mismatch: asked for ${expected.sourceId}, got id ${String(m.id)}`);
  if (m.question !== expected.sourceQuestion) return skip(`mapping mismatch: the source question is now "${String(m.question)}"`);
  const outcomes = stringArray(m.outcomes);
  if (!outcomes || outcomes.length !== 2 || outcomes[0] !== 'Yes' || outcomes[1] !== 'No') return skip(`outcomes are not ["Yes","No"]: ${String(m.outcomes)}`);
  const history = m.umaResolutionStatuses === undefined ? [] : stringArray(m.umaResolutionStatuses);
  if (!history) return skip('unreadable umaResolutionStatuses');
  const status = m.umaResolutionStatus;
  if (status === 'disputed' || history.includes('disputed')) return skip(`disputed at the source (status ${String(status)})`);
  if (status !== 'resolved') return skip(`not resolved at the source (closed=${String(m.closed)}, status ${String(status ?? null)})`, m.closed === true || status === 'proposed');
  if (m.closed !== true) return skip('status resolved but the market is not closed');
  const p = stringArray(m.outcomePrices);
  if (p?.length === 2 && p[0] === '1' && p[1] === '0') return { final: true, outcome: true };
  if (p?.length === 2 && p[0] === '0' && p[1] === '1') return { final: true, outcome: false };
  return skip(`resolved but not a clean Yes or No: outcomePrices ${String(m.outcomePrices)}`);
}

export async function fetchGammaMarket(sourceId: string, base = GAMMA_API): Promise<GammaMarket> {
  let last: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(`${base}/${sourceId}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as GammaMarket;
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
    }
  }
  throw new Error(`Polymarket API, market ${sourceId}: ${last instanceof Error ? last.message : String(last)}`);
}
