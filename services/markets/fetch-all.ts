// Pages through ALL open Polymarket markets on the public Gamma API (no key) into a local cache.
//
//   npm run markets:fetch-all                 # resumes from the cached cursor; stops when the API has no more
//   npm run markets:fetch-all -- --restart    # start over
//   npm run markets:fetch-all -- --max-pages 50
//
// Uses `GET /markets/keyset?active=true&closed=false&archived=false&include_tag=true&limit=100&after_cursor=...`
// (offset paging stops at 20000: "use /markets/keyset for deeper pagination"; the page size is capped at 100).
// Each market is stored reduced (only the fields the filter reads) as one line of
// markets/.cache/polymarket-all/markets.jsonl (git-ignored). Gap between requests: 400 ms; 429s are waited out.
// Cubra is not affiliated with Polymarket. Behind the sandbox proxy set NODE_USE_ENV_PROXY=1.
import { appendFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { API } from './fetch.ts';

const here = dirname(fileURLToPath(import.meta.url));
export const ALL_DIR = join(here, '.cache', 'polymarket-all');
const DATA = join(ALL_DIR, 'markets.jsonl');
const STATE = join(ALL_DIR, 'state.json');

export interface RawMarket {
  id: string;
  question: string;
  slug: string;
  description: string;
  resolutionSource: string;
  outcomes: string;
  outcomePrices: string;
  endDate?: string;
  startDate?: string;
  active: boolean;
  closed: boolean;
  acceptingOrders?: boolean;
  enableOrderBook?: boolean;
  negRisk?: boolean;
  groupItemTitle?: string;
  umaResolutionStatuses?: string;
  volumeNum?: number;
  event?: { id: string; slug: string; title: string; description?: string; negRisk?: boolean; nMarkets?: number };
  tags: string[];
}

function reduce(m: any): RawMarket {
  const e = m.events?.[0];
  return {
    id: String(m.id),
    question: m.question ?? '',
    slug: m.slug ?? '',
    description: m.description ?? '',
    resolutionSource: m.resolutionSource ?? '',
    outcomes: m.outcomes ?? '',
    outcomePrices: m.outcomePrices ?? '',
    endDate: m.endDate,
    startDate: m.startDate,
    active: Boolean(m.active),
    closed: Boolean(m.closed),
    acceptingOrders: m.acceptingOrders,
    enableOrderBook: m.enableOrderBook,
    negRisk: m.negRisk,
    groupItemTitle: m.groupItemTitle,
    umaResolutionStatuses: m.umaResolutionStatuses,
    volumeNum: m.volumeNum,
    event: e ? { id: String(e.id), slug: e.slug, title: e.title, description: e.description, negRisk: e.negRisk ?? e.enableNegRisk } : undefined,
    tags: (m.tags ?? []).map((t: any) => String(t.slug)),
  };
}

export async function readAll(): Promise<RawMarket[]> {
  const txt = await readFile(DATA, 'utf8').catch(() => '');
  return txt.split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const argv = process.argv.slice(2);
  const mp = argv.indexOf('--max-pages');
  const maxPages = mp >= 0 ? Number(argv[mp + 1]) : Infinity;
  await mkdir(ALL_DIR, { recursive: true });
  if (argv.includes('--restart')) {
    await rm(DATA, { force: true });
    await rm(STATE, { force: true });
  }
  const state: { cursor?: string; pages: number; markets: number; done: boolean; startedAt: string; finishedAt?: string; stoppedBy?: string } = JSON.parse(
    await readFile(STATE, 'utf8').catch(() => 'null'),
  ) ?? { pages: 0, markets: 0, done: false, startedAt: new Date().toISOString() };
  if (state.done) {
    console.log(`already complete: ${state.markets} open markets in ${state.pages} pages (${state.finishedAt}); --restart to refetch`);
    return;
  }
  let n = 0;
  while (n < maxPages) {
    const q = new URLSearchParams({ active: 'true', closed: 'false', archived: 'false', include_tag: 'true', limit: '100' });
    if (state.cursor) q.set('after_cursor', state.cursor);
    let res: Response | undefined;
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        res = await fetch(`${API}/markets/keyset?${q}`, { headers: { accept: 'application/json', 'user-agent': 'market-importer/0.3' } });
      } catch (e) {
        await sleep(3000 * (attempt + 1));
        continue;
      }
      if (res.status === 429 || res.status >= 500) {
        await sleep(5000 * (attempt + 1));
        continue;
      }
      break;
    }
    if (!res || !res.ok) {
      state.stoppedBy = `HTTP ${res?.status ?? 'network error'}`;
      await writeFile(STATE, JSON.stringify(state));
      console.error(`stopped at page ${state.pages + 1}: ${state.stoppedBy} (rerun to resume)`);
      process.exit(1);
    }
    const body = (await res.json()) as { markets: any[]; next_cursor?: string | null };
    const rows = (body.markets ?? []).map(reduce);
    if (rows.length) await appendFile(DATA, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
    state.pages++;
    state.markets += rows.length;
    state.cursor = body.next_cursor ?? undefined;
    n++;
    if (state.pages % 20 === 0) console.log(`page ${state.pages}: ${state.markets} markets`);
    if (!state.cursor || rows.length === 0) {
      state.done = true;
      state.finishedAt = new Date().toISOString();
      await writeFile(STATE, JSON.stringify(state));
      break;
    }
    await writeFile(STATE, JSON.stringify(state));
    await sleep(400);
  }
  console.log(`${state.done ? 'complete' : 'paused'}: ${state.markets} open markets in ${state.pages} pages`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
