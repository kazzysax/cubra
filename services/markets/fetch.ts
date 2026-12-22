// Fetches candidate YES/NO markets from Polymarket's public Gamma API into a local cache.
//
// Usage:  npm run markets:fetch            (uses the cache when present)
//         npm run markets:fetch -- --refresh
//
// Gentle by design: a handful of requests (one page per query, 1.5 s apart), each cached under
// markets/.cache/ (git-ignored: raw responses include Polymarket's own descriptions, which we never copy).
// Then `npm run markets:curate` builds curated.json from the cache and markets/selection.json.
//
// Cubra is not affiliated with Polymarket. We read only public market metadata (question, dates, ids).
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const CACHE_DIR = join(here, '.cache');
const API = 'https://gamma-api.polymarket.com';

/** The demo window: markets whose own end date falls inside it. */
export const WINDOW = { min: '2026-12-27T00:00:00Z', max: '2027-03-01T00:00:00Z' };

/** Each query is one request. Top by 24 h volume, plus a few topic tags that rarely top the volume list. */
export const QUERIES: { name: string; params: Record<string, string> }[] = [
  ...[0, 100, 200, 300].map((offset) => ({
    name: `top-${offset}`,
    params: { order: 'volume24hr', ascending: 'false', limit: '100', offset: String(offset) },
  })),
  ...['science', 'tech', 'culture', 'economy', 'ai', 'space', 'weather', 'movies', 'music', 'soccer', 'nba', 'nfl', 'tennis', 'chess', 'f1'].map(
    (tag) => ({ name: `tag-${tag}`, params: { tag_slug: tag, order: 'volume', ascending: 'false', limit: '50' } }),
  ),
];

function buildUrl(params: Record<string, string>) {
  const q = new URLSearchParams({
    active: 'true',
    closed: 'false',
    archived: 'false',
    end_date_min: WINDOW.min,
    end_date_max: WINDOW.max,
    ...params,
  });
  return `${API}/events?${q}`;
}

async function exists(p: string) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

export async function readCache(): Promise<{ query: string; fetchedAt: string; events: any[] }[]> {
  const out = [];
  for (const q of QUERIES) {
    const p = join(CACHE_DIR, `${q.name}.json`);
    if (await exists(p)) out.push(JSON.parse(await readFile(p, 'utf8')));
  }
  return out;
}

async function main() {
  if (!process.env.NODE_USE_ENV_PROXY && (process.env.HTTPS_PROXY || process.env.https_proxy)) {
    console.warn('Note: a proxy is configured but NODE_USE_ENV_PROXY is not set; Node fetch may not reach the API.');
  }
  const refresh = process.argv.includes('--refresh');
  await mkdir(CACHE_DIR, { recursive: true });
  let fetched = 0;
  for (const q of QUERIES) {
    const p = join(CACHE_DIR, `${q.name}.json`);
    if (!refresh && (await exists(p))) {
      console.log(`cache  ${q.name}`);
      continue;
    }
    if (fetched > 0) await new Promise((r) => setTimeout(r, 1500));
    const url = buildUrl(q.params);
    const res = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'market-importer/0.1' } });
    fetched++;
    if (!res.ok) {
      console.warn(`fail   ${q.name}: HTTP ${res.status}`);
      continue;
    }
    const events = (await res.json()) as any[];
    await writeFile(p, JSON.stringify({ query: q.name, url, fetchedAt: new Date().toISOString(), events }));
    console.log(`fetch  ${q.name}: ${events.length} events`);
  }
  console.log(`${fetched} request(s) made; cache at ${CACHE_DIR}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
