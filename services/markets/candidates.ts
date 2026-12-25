// Lists Polymarket markets that could be imported, from the cache (`npm run markets:fetch`). No network access.
//
//   npm run markets:candidates                 # all live Yes/No candidates in the demo window, by Cubra category
//   npm run markets:candidates -- --cat Sports # one category
//
// A candidate is an open, plain Yes/No market whose end date is inside the window. The category is a guess from
// Polymarket's tags; set the real one in selection.json. Reword each question in Cubra's words, set `close`
// BEFORE the moment that decides the outcome, write `decidedBy`, then run `npm run markets:curate`.
import { fileURLToPath } from 'node:url';
import { isYesNo, readCache, WINDOW } from './fetch.ts';

const TAG_TO_CATEGORY: [RegExp, string][] = [
  [/^(sports?|soccer|football|basketball|nba|nfl|nhl|mlb|tennis|golf|mma|ufc|boxing|cricket|f1|formula.*|esports|epl|chess)$/i, 'Sports'],
  [/^(crypto|bitcoin|ethereum|solana|defi|memecoins?|airdrops?|tokens?)$/i, 'Crypto'],
  [/^(politics|elections?|geopolitics|world|trump|us-politics)$/i, 'Politics'],
  [/^(economy|economics|finance|business|fed|rates|inflation|stocks|commodities|macro)$/i, 'Economy'],
  [/^(culture|pop-culture|movies|music|celebrities|awards|oscars|tv|entertainment)$/i, 'Culture'],
  [/^(science|space|health|climate|nasa|spacex)$/i, 'Science'],
  [/^(tech|technology|ai|openai|apple|google|elon-musk)$/i, 'Tech'],
  [/^(weather|hurricanes?|temperature)$/i, 'Weather'],
];

export function guessCategory(e: any): string {
  for (const t of e.tags ?? []) for (const [re, c] of TAG_TO_CATEGORY) if (re.test(t.slug ?? '') || re.test(t.label ?? '')) return c;
  return '?';
}

export interface Candidate {
  id: string;
  category: string;
  question: string;
  end: string;
  event: string;
  volume: number;
}

export async function candidates(): Promise<Candidate[]> {
  const seen = new Map<string, Candidate>();
  for (const page of await readCache())
    for (const e of page.events)
      for (const m of e.markets ?? []) {
        if (seen.has(m.id) || m.closed || !m.active || !isYesNo(m) || !m.endDate) continue;
        if (m.endDate < WINDOW.min || m.endDate > WINDOW.max) continue;
        seen.set(m.id, { id: m.id, category: guessCategory(e), question: m.question, end: m.endDate, event: e.slug, volume: Number(m.volumeNum ?? 0) });
      }
  return [...seen.values()].sort((a, b) => a.category.localeCompare(b.category) || b.volume - a.volume);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const i = process.argv.indexOf('--cat');
  const only = i >= 0 ? process.argv[i + 1] : undefined;
  const list = (await candidates()).filter((c) => !only || c.category === only);
  for (const c of list) console.log(`${c.id}\t${c.category}\t${c.end}\t$${Math.round(c.volume)}\t${c.question}  [${c.event}]`);
  console.log(`${list.length} candidate(s)`);
}
