// Builds curated.json and curated.md from the hand-picked selection.json and the local Predict.fun cache.
//
// Usage:  npm run markets:curate        (needs `npm run markets:fetch` first; no network of its own)
//
// Each selected market is checked against the cache: a plain Yes/No market that is live on Predict.fun, not
// test data, and Cubra's close is in the future, inside the demo window, no later than the event's end, and
// before the event's scheduled start when it has one. Problems are printed and the market is left out.
// Only the question (Cubra's own wording), category, dates, Predict.fun ids and a link are kept: no
// descriptions, images, prices or branding. Cubra is not affiliated with Predict.fun.
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { candidates } from './candidates.ts';
import { readCachedCategory, readCachedMarket, readDiscovery, readSelection, WINDOW } from './fetch.ts';
import { isLive, isRecurring, isYesNo, looksLikeTestData, marketApiUrl, marketLink, PREDICT_MAINNET, PREDICT_TESTNET, type PredictConfig } from './predict.ts';

const here = dirname(fileURLToPath(import.meta.url));

export interface CuratedMarket {
  source: 'predict.fun';
  /** Which Predict.fun API the ids come from. */
  api: 'testnet' | 'mainnet';
  predictId: number;
  /** Predict.fun category (event) slug. */
  eventSlug: string;
  question: string;
  category: string;
  /** Cubra betting close, unix seconds. Before the moment that decides the outcome. */
  closeTime: number;
  closeTimeIso: string;
  /** How the outcome is decided, in Cubra's own words. */
  decidedBy: string;
  /** Set when the outcome can be decided before close (betting after the fact would be free money in a pari-mutuel pool). */
  risk?: string;
  /** Link shown with the market (testnet: the API URL; mainnet: the public market page). */
  sourceUrl: string;
  /** `GET /v1/markets/{id}`: where the result can be read (`status`, `resolution`, outcome `status`). */
  sourceApi: string;
  sourceStartDate?: string;
  sourceEndDate: string;
  /** The string passed as `sourceRef` to createImported (shown by the app as the market's resolution source). */
  sourceRef: string;
}

/** The app's category list (app/src/lib/categories.ts), with a copy as fallback when app/ is not there. */
async function cubraCategories(): Promise<string[]> {
  const fallback = ['Crypto', 'Politics', 'Sports', 'Economy', 'Culture', 'Science', 'Tech', 'Weather'];
  const src = await readFile(join(here, '..', '..', 'app', 'src', 'lib', 'categories.ts'), 'utf8').catch(() => '');
  const list = [...(src.match(/CATEGORIES\s*=\s*\[([^\]]*)\]/)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1]);
  return list.length ? list : fallback;
}

const iso = (t: number) => new Date(t * 1000).toISOString().replace('.000Z', 'Z');

async function main() {
  const sel = await readSelection();
  if (sel.api !== 'testnet' && sel.api !== 'mainnet') throw new Error('selection.json needs "api": "testnet" or "mainnet"');
  const cfg: PredictConfig = { base: sel.api === 'mainnet' ? PREDICT_MAINNET : PREDICT_TESTNET, env: sel.api };
  const CUBRA_CATEGORIES = await cubraCategories();

  const now = Math.floor(Date.now() / 1000);
  const out: CuratedMarket[] = [];
  const problems: string[] = [];
  const seen = new Set<number>();
  const fetchedAts: string[] = [];
  for (const s of sel.markets) {
    const id = Number(s.id);
    if (seen.has(id)) {
      problems.push(`${id}: listed twice`);
      continue;
    }
    seen.add(id);
    const cm = await readCachedMarket(cfg, id);
    if (!cm) {
      problems.push(`${id}: not in the ${sel.api} cache (run \`npm run markets:fetch -- --api ${sel.api}\`)`);
      continue;
    }
    const m = cm.body.data;
    const cc = await readCachedCategory(cfg, m.categorySlug);
    if (!cc) {
      problems.push(`${id}: its event ${m.categorySlug} is not in the cache (rerun markets:fetch)`);
      continue;
    }
    const c = cc.body.data;
    fetchedAts.push(cm.fetchedAt, cc.fetchedAt);
    const closeTime = Math.floor(Date.parse(s.close) / 1000);
    const end = c.endsAt ? Math.floor(Date.parse(c.endsAt) / 1000) : NaN;
    const start = c.startsAt ? Math.floor(Date.parse(c.startsAt) / 1000) : NaN;
    const closeIso = Number.isFinite(closeTime) ? iso(closeTime) : '';
    if (!isYesNo(m)) problems.push(`${id}: not a Yes/No market (${m.outcomes.map((o) => o.name).join('/')})`);
    else if (!isLive(m)) problems.push(`${id}: not live on Predict.fun (status ${m.status}, trading ${m.tradingStatus})`);
    else if (c.status === 'RESOLVED' || c.status === 'REMOVED' || isRecurring(c)) problems.push(`${id}: event ${c.slug} is ${isRecurring(c) ? 'a recurring round' : c.status}`);
    else if (looksLikeTestData(c, cfg.env)) problems.push(`${id}: event ${c.slug} looks like test data`);
    else if (!Number.isFinite(closeTime)) problems.push(`${id}: close "${s.close}" is not a date`);
    else if (!(closeTime > now)) problems.push(`${id}: Cubra close ${closeIso} is in the past`);
    else if (!Number.isFinite(end)) problems.push(`${id}: event ${c.slug} has no end date`);
    else if (closeTime > end) problems.push(`${id}: Cubra close ${closeIso} is after the event's end ${c.endsAt}`);
    else if (Number.isFinite(start) && start > Date.parse(cc.fetchedAt) / 1000 && closeTime > start)
      problems.push(`${id}: Cubra close ${closeIso} is after the event's scheduled start ${c.startsAt}`);
    else if (closeIso < WINDOW.min || closeIso > WINDOW.max) problems.push(`${id}: close ${closeIso} is outside the demo window`);
    else if (!CUBRA_CATEGORIES.includes(s.category)) problems.push(`${id}: category "${s.category}" is not one of ${CUBRA_CATEGORIES.join(', ')}`);
    else if (/\u2014/.test(s.question) || /^REWRITE:/.test(s.question)) problems.push(`${id}: question needs rewording (em dash or REWRITE: prefix)`);
    else if (!s.decidedBy || s.decidedBy === 'TODO') problems.push(`${id}: decidedBy is missing`);
    else {
      const sourceUrl = marketLink(cfg, m);
      out.push({
        source: 'predict.fun',
        api: sel.api,
        predictId: id,
        eventSlug: c.slug,
        question: s.question,
        category: s.category,
        closeTime,
        closeTimeIso: closeIso,
        decidedBy: s.decidedBy,
        ...(s.risk ? { risk: s.risk } : {}),
        sourceUrl,
        sourceApi: marketApiUrl(cfg, id),
        ...(c.startsAt ? { sourceStartDate: c.startsAt } : {}),
        sourceEndDate: c.endsAt!,
        sourceRef: `${s.decidedBy}. Source: ${sourceUrl}`,
      });
    }
  }
  out.sort((a, b) => a.closeTime - b.closeTime || a.category.localeCompare(b.category) || a.predictId - b.predictId);
  const fetchedAt = fetchedAts.sort()[0] ?? new Date().toISOString();

  // What the API had to choose from (from the discovery cache, when present).
  const pages = await readDiscovery(cfg);
  const pool = pages.length ? candidates(pages, WINDOW.min, WINDOW.max, cfg.env) : [];
  const real = pool.filter((c) => !c.test);
  const poolLine = pages.length
    ? `The ${sel.api} API listed ${pages.reduce((n, p) => n + p.body.data.length, 0)} open events on ${pages[0].fetchedAt.slice(0, 10)}; ${real.length} live Yes/No market(s) in ${new Set(real.map((c) => c.category.slug)).size} event(s) end in the window (${WINDOW.min.slice(0, 10)} to ${WINDOW.max.slice(0, 10)}), plus ${pool.length - real.length} that look like test data.`
    : '';

  const apiName = sel.api === 'mainnet' ? 'mainnet API (`api.predict.fun`)' : 'testnet API (`api-testnet.predict.fun`)';
  const doc = {
    about: `Imported markets for Cubra. Questions and dates mirror public Predict.fun markets from its ${sel.api} API; betting happens in Cubra's own sealed pools and the Cubra oracle posts Predict.fun's final result. Cubra is not affiliated with Predict.fun. Generated by \`npm run markets:curate\` from selection.json; do not edit by hand.`,
    source: 'predict.fun',
    api: sel.api,
    generatedAt: new Date().toISOString(),
    sourceFetchedAt: fetchedAt,
    markets: out,
  };
  await writeFile(join(here, 'curated.json'), JSON.stringify(doc, null, 2) + '\n');

  const cats = new Map<string, number>();
  for (const m of out) cats.set(m.category, (cats.get(m.category) ?? 0) + 1);
  const months = new Map<string, number>();
  for (const m of out) months.set(m.closeTimeIso.slice(0, 7), (months.get(m.closeTimeIso.slice(0, 7)) ?? 0) + 1);
  const fmt = (t: string) => t.replace('T', ' ').replace(':00Z', ' UTC');
  const testnetNote = [
    '> **Read this first: the list comes from the Predict.fun testnet and is not the demo list.** The testnet answers without a key, but it is not',
    '> a copy of the live site: it mostly carries short sports fixtures, recurring up/down rounds and QA fixtures, and many of its general',
    '> events still show as open after their end date. ' + (poolLine ? poolLine + ' ' : '') + 'So this list is far short of the 20 to 30 markets',
    '> across niches we want. The generator is ready for the mainnet key: `PREDICT_API_KEY=... npm run markets:fetch`, then',
    '> `npm run markets:candidates -- --draft`, pick and reword into `selection.json` with `"api": "mainnet"`, and `npm run markets:curate`.',
    '',
  ];
  const md = [
    '# Imported markets for review',
    '',
    `${out.length} Yes/No market(s) mirrored from public Predict.fun markets, read from its **${apiName}** on ${fetchedAt.slice(0, 10)}. Generated by \`npm run markets:curate\` from \`selection.json\`; edit that file and rerun to change the list.`,
    '',
    ...(sel.api === 'testnet' ? testnetNote : poolLine ? [poolLine, ''] : []),
    ...(out.length ? [`By category: ${[...cats].map(([c, n]) => `${c} ${n}`).join(' · ')}. Betting closes: ${[...months].map(([mo, n]) => `${mo} ${n}`).join(' · ')}.`, ''] : []),
    "**How close times are set.** Cubra pools are pari-mutuel and sealed: betting after the answer is known would be free money. So betting closes *before* the moment that decides the outcome (kick-off, the ceremony, the data release), often well before Predict.fun's own end date. Markets marked ⚠ can be decided on any day (a price touch, an announcement); they close early to keep that window short, and are the ones to drop if you want zero exposure.",
    '',
    '| # | Question | Category | Betting closes | Decided by | Note | Predict.fun |',
    '|---|---|---|---|---|---|---|',
    ...out.map(
      (m, i) =>
        `| ${i + 1} | ${m.question.replace(/\|/g, '\\|')} | ${m.category} | ${fmt(m.closeTimeIso)} | ${m.decidedBy.replace(/\|/g, '\\|')} | ${m.risk ? `⚠ ${m.risk}` : ''} | [${m.predictId}](${m.sourceUrl}) |`,
    ),
    '',
    sel.api === 'testnet'
      ? 'Links point at the market in the testnet API (anyone can open it without a key; it shows the result once resolved). Testnet has no public market page that we know of.'
      : 'Links use the public market page format `https://predict.fun/market/<event slug>` (set `PREDICT_WEB_MARKET_URL` to change it). That format could not be checked from the build workspace: open one before going live.',
    '',
    'Cubra is not affiliated with Predict.fun. We keep only the question (in our own wording), dates, ids and a link: no logos, descriptions, images or prices.',
    '',
  ].join('\n');
  await writeFile(join(here, 'curated.md'), md);

  console.log(`${out.length} market(s) from the ${sel.api} API written to curated.json and curated.md`);
  for (const [c, n] of cats) console.log(`  ${c}: ${n}`);
  if (poolLine) console.log(poolLine);
  if (out.length < 20) console.log(`Note: ${out.length} is short of the 20-30 target${sel.api === 'testnet' ? ' (testnet data; use the mainnet key)' : ''}.`);
  if (problems.length) {
    console.log(`${problems.length} left out:`);
    for (const p of problems) console.log(`  ${p}`);
  }
}

main().catch((e) => {
  console.error(`markets:curate: ${(e as Error).message}`);
  process.exit(1);
});
