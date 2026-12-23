// Lists Predict.fun markets that could be imported, from the discovery cache (`npm run markets:fetch`).
//
//   npm run markets:candidates                    # same API choice as markets:fetch (testnet without a key)
//   npm run markets:candidates -- --draft         # also write .cache/predict-<env>/selection.draft.json
//   npm run markets:candidates -- --from 2026-12-29 --to 2027-02-28 --all
//
// A candidate is a live Yes/No market (first outcome "Yes", second "No"), visible, not a recurring up/down
// round, whose event ends inside the window. Grouped by Cubra category so a pick can cover many niches.
// `--all` also shows markets flagged as test data (testnet QA fixtures). No network access of its own.
//
// The draft is a starting point, never the list: rewrite each question in Cubra's words, set `close` BEFORE
// the moment that decides the outcome, write `decidedBy`, add `risk` when it can be decided on any day,
// then copy the entries you keep into selection.json and run `npm run markets:curate`.
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readDiscovery, WINDOW, type SelectionEntry } from './fetch.ts';
import { cacheDirFor, isLive, isRecurring, isYesNo, looksLikeTestData, predictConfig, type PredictCategory, type PredictEnv, type PredictMarket } from './predict.ts';

/** Cubra's categories (app/src/lib/categories.ts) from Predict.fun tag names. */
const TAG_TO_CATEGORY: [RegExp, string][] = [
  [/^(sports?|soccer|football|basketball|nba|nfl|nhl|mlb|ncaa.*|tennis|golf|mma|ufc|boxing|cricket|f1|formula.*|esports|cs2|dota.*|lol|a-league|epl)$/i, 'Sports'],
  [/^(crypto|bitcoin|btc|ethereum|eth|bnb|solana|defi|memecoins?|airdrops?|tokens?)$/i, 'Crypto'],
  [/^(politics|elections?|geopolitics|us politics|world|government|trump)$/i, 'Politics'],
  [/^(economy|economics|finance|business|fed|rates|inflation|stocks|commodities|macro)$/i, 'Economy'],
  [/^(tech|technology|ai|science & tech|apple|openai|space tech)$/i, 'Tech'],
  [/^(science|space|health|climate)$/i, 'Science'],
  [/^(weather|temperature)$/i, 'Weather'],
  [/^(culture|pop culture|entertainment|movies|music|awards|tv|celebrities|gaming|chess)$/i, 'Culture'],
];

export function cubraCategory(c: PredictCategory): string {
  const tags = [...(c.tags ?? [])].sort((a, b) => (a.level ?? 9) - (b.level ?? 9));
  for (const t of tags) for (const [re, cat] of TAG_TO_CATEGORY) if (re.test(t.name.trim())) return cat;
  if (/^SPORTS_|^ESPORTS_/.test(c.marketVariant)) return 'Sports';
  return 'Other';
}

export interface Candidate {
  market: PredictMarket;
  category: PredictCategory;
  cubraCategory: string;
  test: boolean;
}

export function candidates(pages: { body: { data: PredictCategory[] } }[], from: string, to: string, env: PredictEnv): Candidate[] {
  const out: Candidate[] = [];
  const seen = new Set<number>();
  for (const p of pages)
    for (const c of p.body.data) {
      if (isRecurring(c) || c.isVisible === false || c.status === 'RESOLVED' || c.status === 'REMOVED') continue;
      if (!c.endsAt || c.endsAt < from || c.endsAt > to) continue;
      for (const m of c.markets ?? []) {
        if (seen.has(m.id) || !isYesNo(m) || !isLive(m)) continue;
        seen.add(m.id);
        out.push({ market: m, category: c, cubraCategory: cubraCategory(c), test: looksLikeTestData(c, env) });
      }
    }
  return out.sort((a, b) => a.cubraCategory.localeCompare(b.cubraCategory) || a.category.endsAt!.localeCompare(b.category.endsAt!) || a.market.id - b.market.id);
}

/** Draft close: one hour before a scheduled start that is still ahead, else one day before the event ends. */
export function draftClose(c: PredictCategory, now = Date.now()): string {
  const start = c.startsAt ? Date.parse(c.startsAt) : NaN;
  const end = Date.parse(c.endsAt!);
  const t = Number.isFinite(start) && start > now ? start - 3600_000 : end - 86_400_000;
  return new Date(Math.floor(t / 3600_000) * 3600_000).toISOString().replace('.000Z', 'Z');
}

async function main() {
  const argv = process.argv.slice(2);
  const cfg = predictConfig(argv);
  const arg = (k: string) => (argv.indexOf(k) >= 0 ? argv[argv.indexOf(k) + 1] : undefined);
  const from = arg('--from') ? new Date(arg('--from')!).toISOString() : WINDOW.min;
  const to = arg('--to') ? new Date(arg('--to')!).toISOString() : WINDOW.max;
  const pages = await readDiscovery(cfg);
  if (pages.length === 0) throw new Error(`No ${cfg.env} discovery cache: run \`npm run markets:fetch\` first`);
  const all = candidates(pages, from, to, cfg.env);
  const shown = argv.includes('--all') ? all : all.filter((c) => !c.test);
  const events = new Set(shown.map((c) => c.category.slug));
  const scanned = pages.reduce((n, p) => n + p.body.data.length, 0);
  console.log(`${cfg.env} data read ${pages[0].fetchedAt.slice(0, 16)}Z: ${scanned} open events scanned; ${shown.length} Yes/No market(s) in ${events.size} event(s) end between ${from.slice(0, 10)} and ${to.slice(0, 10)}${all.length > shown.length ? ` (+${all.length - shown.length} flagged as test data; --all shows them)` : ''}`);
  let cat = '';
  for (const c of shown) {
    if (c.cubraCategory !== cat) console.log(`\n${(cat = c.cubraCategory)}`);
    const tags = (c.category.tags ?? []).map((t) => t.name).join(', ');
    console.log(`  ${String(c.market.id).padStart(8)}  ends ${c.category.endsAt!.slice(0, 16)}Z  starts ${(c.category.startsAt ?? '-').slice(0, 16)}  ${c.market.question}  [${c.category.slug}; ${tags}]${c.test ? '  (test data?)' : ''}`);
  }
  if (argv.includes('--draft')) {
    const draft: { api: string; note: string; markets: SelectionEntry[] } = {
      api: cfg.env,
      note: 'DRAFT from markets:candidates: rewrite each question in Cubra words, check close and decidedBy, add risk where it can be decided any day, then copy what you keep into selection.json.',
      markets: shown.map((c) => ({
        id: c.market.id,
        category: c.cubraCategory,
        question: `REWRITE: ${c.market.question}`,
        close: draftClose(c.category),
        decidedBy: 'TODO',
      })),
    };
    const p = join(cacheDirFor(cfg), 'selection.draft.json');
    await writeFile(p, JSON.stringify(draft, null, 2) + '\n');
    console.log(`\ndraft written to ${p}`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(`markets:candidates: ${(e as Error).message}`);
    process.exit(1);
  });
}
