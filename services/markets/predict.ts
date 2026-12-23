// Predict.fun REST API adapter (read-only market data). Docs: https://dev.predict.fun (OpenAPI at
// https://dev.predict.fun/openapi/rest.json).
//
//   Mainnet  https://api.predict.fun          every request needs an API key (`x-api-key` header)
//   Testnet  https://api-testnet.predict.fun  no key needed
//
// The key is read from PREDICT_API_KEY only (never a file in the repo) and is sent only as that header: it is
// never put in a URL, a cache file or a log line. The base URL comes from --api <mainnet|testnet|url> or
// PREDICT_API_URL; without either it is mainnet when a key is set, else testnet.
//
// What we use: `GET /v1/categories` (paged with `first`/`after`, returns `cursor`) to discover open markets with
// their dates, `GET /v1/markets/{id}` for a selected market's current status and outcomes, and
// `GET /v1/categories/{slug}` for its dates. A market carries no dates of its own: its category (the event)
// has `startsAt` and `endsAt`. Cubra is not affiliated with Predict.fun.
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PREDICT_MAINNET = 'https://api.predict.fun';
export const PREDICT_TESTNET = 'https://api-testnet.predict.fun';
/** Public market page on predict.fun. Format not verified from this workspace (predict.fun itself is not reachable here). */
export const DEFAULT_WEB_MARKET_URL = 'https://predict.fun/market/{slug}';

export type PredictEnv = 'mainnet' | 'testnet' | 'custom';

export interface PredictConfig {
  base: string;
  env: PredictEnv;
  /** Sent as `x-api-key` when set. Never print it. */
  key?: string;
}

export interface PredictOutcome {
  name: string;
  /** 1 for the first outcome (Yes), 2 for the second (No). */
  indexSet: number;
  /** `WON` or `LOST` once resolved, else null. */
  status?: string | null;
}

export interface PredictMarket {
  id: number;
  title: string;
  question: string;
  /** REGISTERED, PRICE_PROPOSED, PRICE_DISPUTED, PAUSED, UNPAUSED, RESOLVED, REMOVED */
  status: string;
  /** OPEN, MATCHING_NOT_ENABLED, CANCEL_ONLY, CLOSED */
  tradingStatus: string;
  isVisible: boolean;
  outcomes: PredictOutcome[];
  categorySlug: string;
  marketVariant: string;
  resolution?: unknown;
  resolvedAt?: string | null;
}

export interface PredictCategory {
  id: number;
  slug: string;
  title: string;
  startsAt?: string | null;
  endsAt?: string | null;
  status: string;
  isVisible: boolean;
  marketVariant: string;
  seriesSlug?: string | null;
  tags?: { id: number; name: string; level?: number }[];
  resolutionProvider?: string;
  markets: PredictMarket[];
}

export const CACHE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '.cache');
export const cacheDirFor = (cfg: PredictConfig) => join(CACHE_ROOT, `predict-${cfg.env === 'custom' ? 'custom' : cfg.env}`);

/** Resolves base URL and key from argv (`--api <mainnet|testnet|url>`) and env (PREDICT_API_URL, PREDICT_API_KEY). */
export function predictConfig(argv: string[] = process.argv.slice(2), env: NodeJS.ProcessEnv = process.env): PredictConfig {
  const i = argv.indexOf('--api');
  const asked = (i >= 0 ? argv[i + 1] : undefined) ?? env.PREDICT_API_URL;
  const key = env.PREDICT_API_KEY?.trim() || undefined;
  let base: string;
  if (!asked) base = key ? PREDICT_MAINNET : PREDICT_TESTNET;
  else if (asked === 'mainnet') base = PREDICT_MAINNET;
  else if (asked === 'testnet') base = PREDICT_TESTNET;
  else if (/^https:\/\/[a-z0-9.-]+(:\d+)?\/?$/i.test(asked)) base = asked.replace(/\/$/, '');
  else throw new Error(`--api / PREDICT_API_URL must be mainnet, testnet or an https origin, got "${asked}"`);
  const envName: PredictEnv = base === PREDICT_MAINNET ? 'mainnet' : base === PREDICT_TESTNET ? 'testnet' : 'custom';
  if (envName === 'mainnet' && !key) throw new Error('The mainnet API needs a key: set PREDICT_API_KEY in your shell (not in a file in the repo), or use --api testnet');
  return { base, env: envName, ...(key ? { key } : {}) };
}

export class PredictApiError extends Error {
  constructor(
    readonly status: number,
    readonly path: string,
    message: string,
  ) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let lastRequest = 0;
/** Minimum gap between requests: keeps us near 200/min, under the documented 240-250/min. */
const GAP_MS = 300;

/** GET `path` with `query`; returns the parsed body. Waits out 429s using RateLimit-Reset (up to 3 times). */
export async function getJson<T = any>(cfg: PredictConfig, path: string, query: Record<string, string | number | undefined> = {}): Promise<{ url: string; body: T }> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined) qs.set(k, String(v));
  const url = `${cfg.base}${path}${qs.size ? `?${qs}` : ''}`;
  const headers: Record<string, string> = { accept: 'application/json', 'user-agent': 'market-importer/0.2' };
  if (cfg.key) headers['x-api-key'] = cfg.key;
  for (let attempt = 0; ; attempt++) {
    const wait = lastRequest + GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequest = Date.now();
    const res = await fetch(url, { headers });
    if (res.status === 429 && attempt < 3) {
      const reset = Number(res.headers.get('ratelimit-reset') ?? '10');
      await sleep((Number.isFinite(reset) ? reset + 1 : 10) * 1000);
      continue;
    }
    const text = await res.text();
    let body: any;
    try {
      body = JSON.parse(text);
    } catch {
      throw new PredictApiError(res.status, path, `${path}: HTTP ${res.status}, not JSON`);
    }
    if (!res.ok || body?.success === false) {
      const hint = res.status === 401 ? (cfg.key ? ' (the API key was refused)' : ' (this host needs PREDICT_API_KEY)') : '';
      throw new PredictApiError(res.status, path, `${path}: HTTP ${res.status} ${body?.error ?? ''}${hint}`.trim());
    }
    return { url, body: body as T };
  }
}

export const marketApiUrl = (cfg: PredictConfig, id: number | string) => `${cfg.base}/v1/markets/${id}`;

/**
 * The link stored with an imported market. Mainnet: the public market page (PREDICT_WEB_MARKET_URL overrides the
 * template; `{slug}` is the category slug, `{id}` the market id). Testnet has no public page we know of, so the
 * link is the market's API URL, which anyone can open without a key.
 */
export function marketLink(cfg: PredictConfig, m: { id: number | string; categorySlug: string }, env: NodeJS.ProcessEnv = process.env): string {
  if (cfg.env !== 'mainnet') return marketApiUrl(cfg, m.id);
  const tpl = env.PREDICT_WEB_MARKET_URL || DEFAULT_WEB_MARKET_URL;
  return tpl.replace('{slug}', encodeURIComponent(m.categorySlug)).replace('{id}', String(m.id));
}

/** A plain Yes/No market: first outcome "Yes", second "No" (by indexSet, as the docs advise). */
export function isYesNo(m: PredictMarket): boolean {
  const byIndex = [...(m.outcomes ?? [])].sort((a, b) => a.indexSet - b.indexSet);
  return byIndex.length === 2 && byIndex[0].indexSet === 1 && byIndex[0].name === 'Yes' && byIndex[1].indexSet === 2 && byIndex[1].name === 'No';
}

/** Accepting orders and not on the way to resolution. */
export function isLive(m: PredictMarket): boolean {
  return (m.status === 'REGISTERED' || m.status === 'UNPAUSED') && m.tradingStatus === 'OPEN' && m.isVisible !== false;
}

/** Recurring up/down rounds and other short-lived variants we never import. */
export function isRecurring(c: PredictCategory): boolean {
  return Boolean(c.seriesSlug) || c.marketVariant === 'UP_DOWN' || c.marketVariant === 'CRYPTO_UP_DOWN';
}

/**
 * Testnet carries QA fixtures next to mirrored real events; this flags the obvious ones (never trust it alone).
 * Mainnet data is never flagged: a real event can say "Test" (cricket) or "(v2)".
 */
export function looksLikeTestData(c: PredictCategory, env: PredictEnv): boolean {
  if (env === 'mainnet') return false;
  return /^(qa|auto-test|test|pr-\d+)|fixture|smoke/i.test(c.slug) || /\b(QA|fixture|test)\b/i.test(c.title) || /\(v\d+\)/.test(c.title);
}
