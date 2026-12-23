// Fetches market data from Predict.fun's public REST API into a local, git-ignored cache.
//
//   npm run markets:fetch                         # testnet (no key), or mainnet when PREDICT_API_KEY is set
//   npm run markets:fetch -- --api mainnet        # needs PREDICT_API_KEY in the environment
//   npm run markets:fetch -- --refresh            # refetch even what is cached
//   npm run markets:fetch -- --no-discover        # only the markets listed in selection.json
//   npm run markets:fetch -- --max-pages 80       # discovery depth (100 categories a page; default 60)
//
// Two kinds of request, each response stored as received under markets/.cache/predict-<env>/:
//   1. discovery: every page of `GET /v1/categories?status=OPEN` (events with their markets and dates), read
//      by `npm run markets:candidates` to help pick markets;
//   2. selection: for each market id in selection.json, `GET /v1/markets/{id}` and its `GET /v1/categories/{slug}`,
//      read by `npm run markets:curate`. Only done when selection.json's `api` matches the API in use
//      (market ids differ between testnet and mainnet).
// Behind the sandbox proxy, run with NODE_USE_ENV_PROXY=1 (and NODE_EXTRA_CA_CERTS) so Node's fetch uses it.
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cacheDirFor, getJson, predictConfig, type PredictCategory, type PredictConfig, type PredictMarket } from './predict.ts';

const here = dirname(fileURLToPath(import.meta.url));

/** Cubra close times must fall in this window (the demo period). */
export const WINDOW = { min: '2026-12-27T00:00:00Z', max: '2027-03-01T00:00:00Z' };

export interface Cached<T> {
  url: string;
  fetchedAt: string;
  body: T;
}

export interface Selection {
  about?: string;
  /** Which Predict.fun API the ids belong to. */
  api: 'testnet' | 'mainnet';
  reviewed?: string;
  markets: SelectionEntry[];
}

export interface SelectionEntry {
  /** Predict.fun market id. */
  id: number;
  category: string;
  /** Cubra's own wording. */
  question: string;
  /** Cubra betting close (ISO, UTC), before the moment that decides the outcome. */
  close: string;
  /** What decides the outcome, in Cubra's own words. */
  decidedBy: string;
  /** Set when the outcome can be decided on any day before close. */
  risk?: string;
}

export async function readSelection(): Promise<Selection> {
  return JSON.parse(await readFile(join(here, 'selection.json'), 'utf8'));
}

const exists = (p: string) => stat(p).then(
  () => true,
  () => false,
);
const safeName = (s: string) => s.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
export const marketCachePath = (dir: string, id: number | string) => join(dir, `market-${safeName(String(id))}.json`);
export const categoryCachePath = (dir: string, slug: string) => join(dir, `category-${safeName(slug)}.json`);

async function readJson<T>(p: string): Promise<T | undefined> {
  return (await exists(p)) ? (JSON.parse(await readFile(p, 'utf8')) as T) : undefined;
}

/** Discovery pages for `cfg`, oldest fetch first. Empty when never fetched. */
export async function readDiscovery(cfg: PredictConfig): Promise<Cached<{ data: PredictCategory[]; cursor?: string | null }>[]> {
  const dir = cacheDirFor(cfg);
  if (!(await exists(dir))) return [];
  const files = (await readdir(dir)).filter((f) => /^categories-\d+\.json$/.test(f)).sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
  return Promise.all(files.map(async (f) => JSON.parse(await readFile(join(dir, f), 'utf8'))));
}

export async function readCachedMarket(cfg: PredictConfig, id: number | string) {
  return readJson<Cached<{ data: PredictMarket }>>(marketCachePath(cacheDirFor(cfg), id));
}
export async function readCachedCategory(cfg: PredictConfig, slug: string) {
  return readJson<Cached<{ data: PredictCategory }>>(categoryCachePath(cacheDirFor(cfg), slug));
}

async function save(p: string, url: string, body: unknown) {
  await writeFile(p, JSON.stringify({ url, fetchedAt: new Date().toISOString(), body }));
}

async function main() {
  const argv = process.argv.slice(2);
  if (!process.env.NODE_USE_ENV_PROXY && (process.env.HTTPS_PROXY || process.env.https_proxy)) {
    console.warn('Note: a proxy is configured but NODE_USE_ENV_PROXY is not set; Node fetch may not reach the API.');
  }
  const cfg = predictConfig(argv);
  const refresh = argv.includes('--refresh');
  const mp = argv.indexOf('--max-pages');
  const maxPages = mp >= 0 ? Number(argv[mp + 1]) : 60;
  const dir = cacheDirFor(cfg);
  await mkdir(dir, { recursive: true });
  console.log(`Predict.fun ${cfg.env} API ${cfg.base}${cfg.key ? ' (with API key)' : ''}; cache ${dir}`);
  let requests = 0;

  // 1. Discovery
  if (!argv.includes('--no-discover')) {
    const have = await readDiscovery(cfg);
    if (have.length && !refresh) console.log(`cache  discovery: ${have.length} page(s) from ${have[0].fetchedAt.slice(0, 16)}Z (--refresh to refetch)`);
    else {
      let after: string | undefined;
      let total = 0;
      let page = 0;
      for (; page < maxPages; page++) {
        const { url, body } = await getJson<{ data: PredictCategory[]; cursor?: string | null }>(cfg, '/v1/categories', { status: 'OPEN', sort: 'VOLUME', first: 100, after });
        requests++;
        await save(join(dir, `categories-${page + 1}.json`), url, body);
        total += body.data.length;
        if (!body.cursor || body.data.length === 0) {
          page++;
          break;
        }
        after = body.cursor;
        if (page + 1 === maxPages) console.warn(`stopped after ${maxPages} pages; more remain (raise --max-pages)`);
      }
      // drop pages left from an earlier, longer run
      for (const f of await readdir(dir)) {
        const n = f.match(/^categories-(\d+)\.json$/);
        if (n && Number(n[1]) > page) await rm(join(dir, f));
      }
      console.log(`fetch  discovery: ${total} open categories in ${page} page(s)`);
    }
  }

  // 2. Selection
  const sel = await readSelection();
  if (sel.api !== cfg.env) {
    console.log(`selection.json lists ${sel.api} market ids; skipping the per-market fetch on ${cfg.env}`);
  } else {
    let fetched = 0;
    let failed = 0;
    const slugs = new Set<string>();
    for (const s of sel.markets) {
      const mPath = marketCachePath(dir, s.id);
      let market = (await readJson<Cached<{ data: PredictMarket }>>(mPath))?.body.data;
      if (!market || refresh) {
        try {
          const { url, body } = await getJson<{ data: PredictMarket }>(cfg, `/v1/markets/${encodeURIComponent(String(s.id))}`);
          requests++;
          fetched++;
          await save(mPath, url, body);
          market = body.data;
        } catch (e) {
          failed++;
          console.warn(`fail   market ${s.id}: ${(e as Error).message}`);
          continue;
        }
      }
      slugs.add(market.categorySlug);
    }
    for (const slug of slugs) {
      const cPath = categoryCachePath(dir, slug);
      if (!refresh && (await exists(cPath))) continue;
      try {
        const { url, body } = await getJson<{ data: PredictCategory }>(cfg, `/v1/categories/${encodeURIComponent(slug)}`);
        requests++;
        fetched++;
        await save(cPath, url, body);
      } catch (e) {
        failed++;
        console.warn(`fail   category ${slug}: ${(e as Error).message}`);
      }
    }
    console.log(`fetch  selection: ${sel.markets.length} market(s) in ${slugs.size} event(s); ${fetched} fetched, ${failed} failed`);
  }
  console.log(`${requests} request(s) made`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(`markets:fetch: ${(e as Error).message}`);
    process.exit(1);
  });
}
