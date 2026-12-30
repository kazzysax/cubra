// Curates the team markets (public market-data API, no key): reads selection-polymarket.json,
// reads each market live, checks it is still open, sets a close that lets the 30 day void window outlast the
// source (dates.ts; markets that cannot have one are left out), then writes curated.json (what markets:create sends) and curated.md.
// We keep only the question (our wording), dates, ids and a link.
//
//   npm run markets:curate
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { safeCloseTime } from './dates.ts';

const API = 'https://gamma-api.polymarket.com/markets';
const here = dirname(fileURLToPath(import.meta.url));

interface Pick {
  id: string;
  category: string;
  question: string;
  close: string;
  decidedBy: string;
  /** Can be decided before the close: the oracle must call closeNow. */
  early?: boolean;
  /** Latest time the source should have its result, when the source's own end date is not that. */
  resolveBy?: string;
  /** Betting may not stay open past this (start of the deciding event). Default: resolveBy. */
  latestClose?: string;
}

async function main() {
  const { markets } = JSON.parse(await readFile(join(here, 'selection-polymarket.json'), 'utf8')) as { markets: Pick[] };
  const fetchedAt = new Date().toISOString();
  const now = Math.floor(Date.now() / 1000);
  const out = [];
  const rows = [];
  for (const p of markets) {
    const url = `${API}/${p.id}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    const m = (await res.json()) as { question: string; slug: string; endDate: string; closed: boolean; active: boolean };
    if (m.closed || !m.active) throw new Error(`${p.id} is not open any more: ${m.question}`);
    const resolveBy = p.resolveBy ?? m.endDate;
    const seconds = (s: string) => Math.floor(Date.parse(s) / 1000);
    const r = safeCloseTime({ now, preferred: seconds(p.close), resolveBy: seconds(resolveBy), ...(p.latestClose ? { latestClose: seconds(p.latestClose) } : {}) });
    if ('skip' in r) {
      console.warn(`skip ${p.id} ${p.question}: ${r.skip}`);
      continue;
    }
    const close = r.closeTime;
    const closeIso = new Date(close * 1000).toISOString().replace('.000Z', 'Z');
    out.push({
      source: 'polymarket',
      sourceId: p.id,
      question: p.question,
      category: p.category,
      closeTime: close,
      closeTimeIso: closeIso,
      decidedBy: p.decidedBy,
      sourceQuestion: m.question,
      resolveBy,
      sourceEndDate: m.endDate,
      sourceUrl: url,
      sourceRef: `${p.decidedBy}. Source: ${url}`,
    });
    rows.push(`| ${out.length} | ${p.question} | ${p.category} | ${closeIso.slice(0, 10)} | ${resolveBy.slice(0, 10)} | ${p.early ? '⚠' : ''} | [${p.id}](${url}) |`);
    console.log(`ok ${p.id} closes ${closeIso}: ${p.question}`);
  }
  const about = "Team markets for Cubra, sent on chain by `npm run markets:create`. Do not edit by hand.";
  await writeFile(join(here, 'curated.json'), JSON.stringify({ about, source: 'polymarket', sourceFetchedAt: fetchedAt, markets: out }, null, 2) + '\n');
  await writeFile(
    join(here, 'curated.md'),
    [
      '# Team markets',
      '',
      `${out.length} Yes/No markets, read at ${fetchedAt}.`,
      '',
      '**⚠ can be decided before the listed close.** The oracle operator has to watch these and call `closeNow(id)` as soon as the answer is known, or later bettors could bet on a known result.',
      '',
      '| # | Question | Category | Betting closes | Result by | ⚠ | Source |',
      '|---|---|---|---|---|---|---|',
      ...rows,
      '',
    ].join('\n'),
  );
}

main().catch((e) => {
  console.error(`markets:curate: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
