// Builds curated.json and curated.md from the hand-picked selection.json and the local Gamma cache.
//
// Usage:  npm run markets:curate              (needs `npm run markets:fetch` once; no network of its own)
//         npm run markets:curate -- --images  (also downloads each market's image once into markets/images/)
//
// Each selected id is checked against the cache: still open, a plain Yes/No market, and Cubra's close is
// in the future and no later than Polymarket's own end date. Problems are printed and the market is left out.
// Only the question (Cubra's own wording), category, dates, ids and a link are kept: no descriptions or prices.
// Images: the app only loads local images from app/public/markets/ and never a third-party URL. The Gamma API
// gives an image URL per market; it is recorded as `imageSource`, and with --images the file is downloaded once
// into services/markets/images/ (`imageFile`). `image` is left unset: copying a file into app/public/markets/
// and setting `image` is a deliberate step for whoever owns the app. Cubra is not affiliated with Polymarket.
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isYesNo, marketApiUrl, marketUrl, readCache, WINDOW } from './fetch.ts';

const here = dirname(fileURLToPath(import.meta.url));
export const IMAGES_DIR = join(here, 'images');

export interface CuratedMarket {
  source: 'polymarket';
  /** Polymarket (Gamma) market id. */
  polymarketId: string;
  /** Polymarket event slug. */
  eventSlug: string;
  question: string;
  category: string;
  /** Cubra betting close, unix seconds. Earlier than Polymarket's end when the outcome is decided by a scheduled event. */
  closeTime: number;
  closeTimeIso: string;
  /** How the outcome is decided, in Cubra's own words. */
  decidedBy: string;
  /** Set when the outcome can be decided before close (betting after the fact would be free money in a pari-mutuel pool). */
  risk?: string;
  /** Public Polymarket page for the market. */
  sourceUrl: string;
  /** Gamma API URL where the result can be read (no key): `GET /markets/{id}` (`closed`, `outcomePrices`, `umaResolutionStatus`). */
  sourceApi: string;
  sourceEndDate: string;
  /** The string passed as `sourceRef` to createImported (shown by the app as the market's resolution source). */
  sourceRef: string;
  /** Polymarket's image URL for the market (data only: never loaded in the browser). */
  imageSource?: string;
  /** Downloaded copy, relative to services/ (only with --images). */
  imageFile?: string;
  /** Local image path for the app (/markets/<file>); deliberately unset here, see the header. */
  image?: string;
}

interface Selection {
  id: string;
  category: string;
  question: string;
  close: string;
  decidedBy: string;
  risk?: string;
}

/** The app's category list (app/src/lib/categories.ts), with a copy as fallback when app/ is not there. */
async function cubraCategories(): Promise<string[]> {
  const fallback = ['Crypto', 'Politics', 'Sports', 'Economy', 'Culture', 'Science', 'Tech', 'Weather'];
  const src = await readFile(join(here, '..', '..', 'app', 'src', 'lib', 'categories.ts'), 'utf8').catch(() => '');
  const list = [...(src.match(/CATEGORIES\s*=\s*\[([^\]]*)\]/)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1]);
  return list.length ? list : fallback;
}

const iso = (t: number) => new Date(t * 1000).toISOString().replace('.000Z', 'Z');
const exists = (p: string) => stat(p).then(
  () => true,
  () => false,
);

/** Downloads `url` once into IMAGES_DIR. Only https images on Polymarket's upload host, up to 2 MB. Returns the path relative to services/. */
async function downloadImage(id: string, url: string): Promise<string | undefined> {
  const u = new URL(url);
  if (u.protocol !== 'https:' || u.hostname !== 'polymarket-upload.s3.us-east-2.amazonaws.com') {
    console.warn(`  image ${id}: host ${u.hostname} is not the expected upload host, skipped`);
    return undefined;
  }
  const res = await fetch(url, { headers: { 'user-agent': 'market-importer/0.3' } });
  const type = res.headers.get('content-type') ?? '';
  const ext = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as Record<string, string>)[type.split(';')[0]];
  if (!res.ok || !ext) {
    console.warn(`  image ${id}: HTTP ${res.status} ${type}, skipped`);
    return undefined;
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > 2_000_000) {
    console.warn(`  image ${id}: ${buf.length} bytes is over 2 MB, skipped`);
    return undefined;
  }
  await mkdir(IMAGES_DIR, { recursive: true });
  const file = `${id}.${ext}`;
  await writeFile(join(IMAGES_DIR, file), buf);
  return `markets/images/${file}`;
}

async function main() {
  const withImages = process.argv.includes('--images');
  const selection: { markets: Selection[] } = JSON.parse(await readFile(join(here, 'selection.json'), 'utf8'));
  const cache = await readCache();
  if (cache.length === 0) throw new Error('No cache: run `npm run markets:fetch` first');
  const CUBRA_CATEGORIES = await cubraCategories();

  const byId = new Map<string, { m: any; e: any }>();
  for (const page of cache) for (const e of page.events) for (const m of e.markets ?? []) if (!byId.has(m.id)) byId.set(m.id, { m, e });
  const fetchedAt = cache.map((c) => c.fetchedAt).sort()[0];

  const now = Math.floor(Date.now() / 1000);
  const out: CuratedMarket[] = [];
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const s of selection.markets) {
    if (seen.has(s.id)) {
      problems.push(`${s.id}: listed twice`);
      continue;
    }
    seen.add(s.id);
    const hit = byId.get(s.id);
    if (!hit) {
      problems.push(`${s.id}: not in the cache`);
      continue;
    }
    const { m, e } = hit;
    const closeTime = Math.floor(Date.parse(s.close) / 1000);
    const end = Math.floor(Date.parse(m.endDate) / 1000);
    if (!isYesNo(m)) problems.push(`${s.id}: not a Yes/No market`);
    else if (m.closed || !m.active) problems.push(`${s.id}: closed on Polymarket`);
    else if (!Number.isFinite(closeTime)) problems.push(`${s.id}: close "${s.close}" is not a date`);
    else if (!(closeTime > now)) problems.push(`${s.id}: Cubra close ${s.close} is in the past`);
    else if (closeTime > end) problems.push(`${s.id}: Cubra close ${s.close} is after Polymarket's end ${m.endDate}`);
    else if (m.endDate < WINDOW.min || m.endDate > WINDOW.max) problems.push(`${s.id}: outside the demo window`);
    else if (!CUBRA_CATEGORIES.includes(s.category)) problems.push(`${s.id}: category "${s.category}" is not one of ${CUBRA_CATEGORIES.join(', ')}`);
    else if (s.question.includes('\u2014')) problems.push(`${s.id}: question has an em dash`);
    else if (!s.decidedBy || s.decidedBy === 'TODO') problems.push(`${s.id}: decidedBy is missing`);
    else {
      const sourceUrl = marketUrl(e, m);
      const imageSource: string | undefined = m.image || e.image || undefined;
      let imageFile: string | undefined;
      if (withImages && imageSource) imageFile = await downloadImage(s.id, imageSource);
      else if (imageSource)
        for (const ext of ['jpg', 'png', 'webp']) if (await exists(join(IMAGES_DIR, `${s.id}.${ext}`))) imageFile = `markets/images/${s.id}.${ext}`;
      out.push({
        source: 'polymarket',
        polymarketId: s.id,
        eventSlug: e.slug,
        question: s.question,
        category: s.category,
        closeTime,
        closeTimeIso: iso(closeTime),
        decidedBy: s.decidedBy,
        ...(s.risk ? { risk: s.risk } : {}),
        sourceUrl,
        sourceApi: marketApiUrl(s.id),
        sourceEndDate: m.endDate,
        sourceRef: `${s.decidedBy}. Source: ${sourceUrl}`,
        ...(imageSource ? { imageSource } : {}),
        ...(imageFile ? { imageFile } : {}),
      });
    }
  }
  out.sort((a, b) => a.closeTime - b.closeTime || a.category.localeCompare(b.category) || a.polymarketId.localeCompare(b.polymarketId));

  const doc = {
    about:
      "Imported markets for Cubra. Questions and dates mirror public Polymarket markets (read from its public Gamma API, no key); betting happens in Cubra's own sealed pools and the Cubra oracle posts Polymarket's final result. Cubra is not affiliated with Polymarket. Generated by `npm run markets:curate` from selection.json; do not edit by hand.",
    source: 'polymarket',
    api: 'https://gamma-api.polymarket.com',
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
  const md = [
    '# Imported markets for review',
    '',
    `${out.length} Yes/No markets mirrored from public Polymarket markets, read from Polymarket's **public Gamma API (\`gamma-api.polymarket.com\`, no API key)** on ${fetchedAt.slice(0, 10)}. Generated by \`npm run markets:curate\` from \`selection.json\`; edit that file and rerun to change the list.`,
    '',
    '**Data source: Polymarket. Cubra is not affiliated with Polymarket.** Markets themselves run on Cubra\'s own contracts; the importer only reads questions, categories, close times and resolution info.',
    '',
    `By category: ${[...cats].map(([c, n]) => `${c} ${n}`).join(' · ')}. Betting closes: ${[...months].map(([mo, n]) => `${mo} ${n}`).join(' · ')}.`,
    '',
    "**How close times are set.** Cubra pools are pari-mutuel and sealed: betting after the answer is known would be free money. So betting closes *before* the moment that decides the outcome (the data release, the meeting, the check time), often days before Polymarket's own end date. Markets marked ⚠ can be decided on any day (a price touch, an announcement, a law signed); they close early to keep that window short, and are the ones to drop if you want zero exposure.",
    '',
    '| # | Question | Category | Betting closes | Decided by | Note | Source |',
    '|---|---|---|---|---|---|---|',
    ...out.map(
      (m, i) =>
        `| ${i + 1} | ${m.question.replace(/\|/g, '\\|')} | ${m.category} | ${fmt(m.closeTimeIso)} | ${m.decidedBy.replace(/\|/g, '\\|')} | ${m.risk ? `⚠ ${m.risk}` : ''} | [${m.polymarketId}](${m.sourceUrl}) |`,
    ),
    '',
    'Each market\'s result can be read without a key at `https://gamma-api.polymarket.com/markets/<id>` (`closed`, `outcomePrices`, `umaResolutionStatus`).',
    '',
    'Cubra is not affiliated with Polymarket. We keep only the question (in our own wording), dates, ids, a link and an image URL (`imageSource`, never loaded by the app): no descriptions or prices.',
    '',
  ].join('\n');
  await writeFile(join(here, 'curated.md'), md);

  console.log(`${out.length} markets written to curated.json and curated.md`);
  for (const [c, n] of cats) console.log(`  ${c}: ${n}`);
  if (problems.length) {
    console.log(`${problems.length} left out:`);
    for (const p of problems) console.log(`  ${p}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
