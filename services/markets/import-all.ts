// Applies the automatic "easy market" filter to every open Polymarket market in the cache
// (`npm run markets:fetch-all` first), keeps up to 50 per Cubra category, adds pictures, and writes
// imported.json + imported.md.
//
//   npm run markets:import-all                          # filter, select, fetch image URLs, download pictures, write files
//   npm run markets:import-all -- --no-images           # skip the network steps (no imageSource / imageFile)
//   npm run markets:import-all -- --list                # print every selected market per category (audit)
//   npm run markets:import-all -- --sample 40 --seed 7  # print random selected markets with their full rule text
//   npm run markets:import-all -- --rules <family> 3    # print 3 full rule texts of a family (candidates, not only selected)
//
// What "easy" means: binary Yes/No; one clear deciding source; a known moment the answer cannot be known before; and a
// betting close derived from that moment that is at least 12 hours away and not later than the moment. Nothing that can be
// decided on any day ("by <date>", "before", "reach/hit", season-long) is accepted. Anything uncertain is rejected, and
// every rejection records exactly one reason (the first check that failed). Families (each has its own template):
//   game       scheduled match whose rules state "originally scheduled for <date> at <time> ET" = the end date (+-15 min)
//   snapshot   "... above/below/between ... on <date>?" with a named data source (crypto prices, indices)
//   weather    highest/lowest temperature in a city on a date (METAR / Weather Underground)
//   monthend   a stock or index close on the final trading day of a month (Pyth / Yahoo)
//   monthavg   Ornn GPU index average over a future month (betting closes before the month starts)
//   leaderboard "best AI model at the end of <month>" checked at a stated time on a named leaderboard
//   futureperiod monthly precipitation/snowfall, global temperature rank, SpaceX launch counts for a period that has not started
//   period     a statistic for a period that has not ended yet (global temperature anomaly, GDP, CPI): close at period end
//   event      scheduled elections, awards shows, Eurovision, scheduled data releases / central-bank meetings with a date
//              stated in the rules; close before the event day starts (anywhere on Earth)
// Selection: at most 2 legs per event, at most 50 per category, spread round-robin over groups (league / asset / city /
// country / show), higher volume first, closes of 12 hours to about 6 months preferred; no padding.
// Questions are kept as Polymarket wrote them; `context` carries the event title. Cubra is not affiliated with Polymarket.
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readAll, type RawMarket } from './fetch-all.ts';
import { downloadImageByUrl } from './images.ts';
import type { CuratedMarket } from './curate.ts';

const here = dirname(fileURLToPath(import.meta.url));

export const MIN_LEAD_MS = 12 * 3600_000;
export const PREFERRED_MAX_MS = 183 * 86400_000;
export const MAX_LEGS_PER_EVENT = 2;
export const PER_CATEGORY = 50;
const CATEGORIES = ['Crypto', 'Politics', 'Sports', 'Economy', 'Culture', 'Science', 'Tech', 'Weather'] as const;
const HOUR = 3600_000;

// ---------- time helpers (US Eastern) ----------
const etFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', hourCycle: 'h23', minute: 'numeric' });
export function etParts(ms: number) {
  const o: Record<string, number> = {};
  for (const p of etFmt.formatToParts(new Date(ms))) if (p.type !== 'literal') o[p.type] = Number(p.value);
  return { y: o.year, m: o.month, d: o.day, h: o.hour, min: o.minute };
}
export function etToUtc(y: number, m: number, d: number, h = 0, min = 0): number | undefined {
  for (const off of [4, 5]) {
    const t = Date.UTC(y, m - 1, d, h + off, min);
    const p = etParts(t);
    if (p.y === y && p.m === m && p.d === d && p.h === h && p.min === min) return t;
  }
  return undefined;
}
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const monthNum = (s: string) => MONTHS.indexOf(s.toLowerCase()) + 1;
const MON = '(January|February|March|April|May|June|July|August|September|October|November|December)';
/** Close for an event on a calendar date anywhere on Earth: 14 hours before 00:00 UTC of that date (before it starts even in UTC+14). */
const dayCloseAnywhere = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) - 14 * HOUR;

// ---------- text rules ----------
const UNSAFE_TOPIC = /\b(die[sd]?|dies|death|dead|deceased|kill(ed|ing|s)?|assassinat\w*|murder\w*|shot|shooting|stabb\w*|war|invade|invasion|attack(s|ed)?|bomb\w*|missile|airstrike|terror\w*|suicide|rape|abuse|massacre|genocide|hostage|casualt\w*|fatalit\w*|execution|overdose|hospitali[sz]ed|arrest\w*|indict\w*|convict\w*|prison|jail|pregnan\w*|affair|divorce|married|wedding|dating|engaged|breakup|cheat\w*|onlyfans|nude|sex\w*)\b/i;
const UNSAFE_TAGS = new Set(['tweets-markets', 'mentions', 'mention-markets', 'youtube', 'twitch', 'tiktok', 'instagram', 'streamers', 'celebrities', 'relationships', 'dating']);
const SOFT_SOURCE = /sole discretion|at the discretion|subjective|judg(e)?ment|dispute[sd]?\b|in our opinion|reasonable determination/i;
/** "Consensus of credible reporting" is tolerated only as a stated fallback ("if ... may be used instead"), never as the primary source. */
export function consensusIsPrimary(text: string): boolean {
  if (!/credible reporting/i.test(text)) return false;
  const sentences = text.split(/(?<=[.!?])\s+|\n+/).filter((x) => /credible reporting/i.test(x));
  return sentences.some((x) => !/\b(if|may|however|otherwise|unless|in the event)\b/i.test(x) || /primary resolution source[^.]{0,80}(will be|is) (a |the )?(consensus|credible)/i.test(x));
}
/** An official, named authority for the result (used to allow elections/awards whose rules say "consensus ... or official results"). */
const OFFICIAL_RESULT = /official (results|information|data|statement|website|announcement)|\.gov\b|\.gouv\.|oscars\.org|grammy\.com|goldenglobes\.com|eurovision\.tv|criticschoice|electoral (commission|authority)|election commission|ministry of|federalreserve\.gov|bea\.gov|bls\.gov/i;
const ANY_DAY_Q = /\b(by|before|until|till|through|during|ever|any ?time|at any point|at least once|first|again|how many|in the week|week of|this week|reach(es)?|hit(s)?|dip(s)?|touch(es)?|exceed(s)?|surpass(es)?|cross(es)?)\b/i;
const ANY_DAY_DESC = /\bany\b[^.]{0,40}\bcandle\b|at any (point|time)|anytime|immediately resolve|between the creation of this market/i;
const SOURCE_NAMES = /(Binance|Coinbase|Kraken|Chainlink|Pyth|CoinGecko|CoinMarketCap|Yahoo Finance|Google Finance|Bloomberg|Nasdaq|NYSE|S&P|Cboe|CME|Ornn|LMArena|Chatbot Arena|Silver Bulletin|Bureau of Labor|BLS|Federal Reserve|FRED|EIA|NOAA|NASA|Box Office Mojo|The Numbers|Weather Underground|Wunderground|aviationweather|METAR)/i;

export interface Hit {
  family: string;
  category: string;
  /** moment the outcome is decided (ms) */
  decidingMs: number;
  closeMs: number;
  decidedBy: string;
  group: string;
  /** lower = preferred within an event */
  prio: number;
  risk?: string;
}
type FamilyResult = Hit | string | undefined; // string = rejection reason, undefined = not this family

interface Ctx {
  m: RawMarket;
  q: string;
  desc: string;
  end: number;
  now: number;
  consPrimary: boolean;
}

const GENERIC_TAGS = new Set(['sports', 'games', 'soccer', 'football', 'basketball', 'hockey', 'recurring', 'hide-from-new', 'weekly', 'daily', 'multi-strikes', 'crypto', 'crypto-prices', 'politics', 'elections', 'world', 'global-elections', 'pop-culture', 'awards', 'economy', 'tech', 'ai', 'sea']);
const firstSpecificTag = (m: RawMarket) => m.tags.find((t) => !GENERIC_TAGS.has(t)) ?? m.tags[0] ?? 'misc';

function categoryOfTags(tags: string[]): string | undefined {
  const has = (re: RegExp) => tags.some((t) => re.test(t));
  if (has(/^(crypto|crypto-prices|bitcoin|ethereum|solana|xrp|defi|memecoins?)$/)) return 'Crypto';
  if (has(/^(weather|temperature|hurricanes?)$/)) return 'Weather';
  if (has(/^(economy|economic-policy|fed|fomc|inflation|stocks|commodities|finance|gold|oil|indices|indicies|earnings|gdp)$/)) return 'Economy';
  if (has(/^(politics|elections?|trump|geopolitics|approval)$/)) return 'Politics';
  if (has(/^(tech|ai|big-tech|openai|ai-bubble)$/)) return 'Tech';
  if (has(/^(science|space|health|climate)$/)) return 'Science';
  if (has(/^(culture|pop-culture|movies|music|awards|oscars|tv)$/)) return 'Culture';
  return undefined;
}

// ---------- family: game ----------
const GAME_Q: [RegExp, number][] = [
  [/^Will .+ win on \d{4}-\d{2}-\d{2}\?$/, 0],
  [/^Will .+ win\?$/, 0],
  [/ end in a draw\?$/, 1],
  [/^Will the match end in a draw\?$/, 1],
  [/: Draw at halftime\?$/, 2],
  [/ leading at halftime\?$/, 2],
  [/both teams to score/i, 3],
  [/^Exact Margin: /, 3],
  [/^[^:]+: [A-Za-z ]+ O\/U \d+(\.\d+)?$/, 4],
  [/^Exact Score: /, 6],
];
function game(c: Ctx): FamilyResult {
  const g = /^In the upcoming .{0,160}?, originally scheduled for \w+, (\w+) (\d{1,2}), (\d{4}) at (\d{1,2}):(\d{2}) (AM|PM) ET/.exec(c.desc);
  if (!g) return undefined;
  if (c.desc.length > 3500) return 'rule-text-too-long';
  const pr = GAME_Q.find(([re]) => re.test(c.q));
  if (!pr) return 'game-question-type-not-whitelisted';
  const [, mon, d, y, hh, mm, ap] = g;
  let h = Number(hh) % 12;
  if (ap === 'PM') h += 12;
  const start = etToUtc(Number(y), monthNum(mon), Number(d), h, Number(mm));
  if (start === undefined || monthNum(mon) === 0) return 'close-unparseable';
  if (Math.abs(start - c.end) > 15 * 60_000) return 'game-start-differs-from-end-date';
  const league = c.m.tags.find((t) => !GENERIC_TAGS.has(t) && !/^(nfl|nba|nhl|mlb)$/.test(t)) ?? 'game';
  const sport = c.m.tags.find((t) => /^(nba|nfl|nhl|mlb|soccer|rugby|cricket|tennis|mma|ufc)$/.test(t)) ?? 'sport';
  return {
    family: 'game', category: 'Sports', decidingMs: start, closeMs: start - 30 * 60_000, prio: pr[1],
    group: `${sport}/${league}`,
    decidedBy: `Official final result of the match or game scheduled for ${new Date(start).toISOString().slice(0, 16).replace('T', ' ')} UTC, as defined in the market rules`,
    risk: 'If the game is cancelled or postponed beyond 48 hours Polymarket resolves 50-50 or to the last fair price, not Yes/No: the oracle must handle a void',
  };
}

// ---------- family: snapshot ("... on <date>?") ----------
function snapshot(c: Ctx): FamilyResult {
  const dm = new RegExp(`\\bon ${MON} (\\d{1,2})(?:st|nd|rd|th)?(?:, (\\d{4}))?\\s*\\?$`).exec(c.q);
  if (!dm || /temperature in/i.test(c.q)) return undefined;
  if (ANY_DAY_Q.test(c.q) || ANY_DAY_DESC.test(c.desc)) return 'can-be-decided-any-day';
  if (c.desc.length > 2500) return 'rule-text-too-long';
  const src = SOURCE_NAMES.exec(c.desc + ' ' + c.m.resolutionSource)?.[1];
  if (!src) return 'no-named-deciding-source';
  const endEt = etParts(c.end - 60_000);
  const mon = monthNum(dm[1]);
  const day = Number(dm[2]);
  const year = dm[3] ? Number(dm[3]) : endEt.y;
  if (endEt.y !== year || endEt.m !== mon || endEt.d !== day) return 'date-in-question-differs-from-end-date';
  const startOfDay = etToUtc(year, mon, day, 0, 0);
  if (startOfDay === undefined) return 'close-unparseable';
  const tagCat = categoryOfTags(c.m.tags);
  const category = /Ornn/.test(c.q) ? 'Tech' : tagCat;
  if (!category) return 'category-unknown';
  if (/net worth|richest|wealthiest|billionaire/i.test(c.q)) return 'about-a-private-person-wealth';
  const asset = /Ornn (\w+)/.exec(c.q)?.[1] ?? /price of (\w+)/i.exec(c.q)?.[1] ?? firstSpecificTag(c.m);
  return { family: 'snapshot', category, decidingMs: startOfDay, closeMs: startOfDay, prio: 0, group: `${asset}`, decidedBy: `The value on ${dm[1]} ${day}, ${year} (Eastern time) as read from ${src}, per the market rules` };
}

// ---------- family: weather ----------
function weather(c: Ctx): FamilyResult {
  const w = new RegExp(`^Will the (highest|lowest) temperature in (.+?) be .+ on ${MON} (\\d{1,2})\\?$`).exec(c.q);
  if (!w) return undefined;
  if (c.desc.length > 5000) return 'rule-text-too-long';
  if (!SOURCE_NAMES.test(c.desc + ' ' + c.m.resolutionSource)) return 'no-named-deciding-source';
  const endY = new Date(c.end).getUTCFullYear();
  const mon = monthNum(w[3]);
  const day = Number(w[4]);
  const dateMs = Date.UTC(endY, mon - 1, day);
  if (Math.abs(dateMs - Date.UTC(new Date(c.end).getUTCFullYear(), new Date(c.end).getUTCMonth(), new Date(c.end).getUTCDate())) > 36 * HOUR) return 'date-in-question-differs-from-end-date';
  return {
    family: 'weather', category: 'Weather', decidingMs: dateMs, closeMs: dayCloseAnywhere(endY, mon, day), prio: 0, group: w[2],
    decidedBy: `The ${w[1]} temperature reported for ${w[2]} on ${w[3]} ${day}, ${endY} (local date), from the station named in the rules`,
  };
}

// ---------- family: monthend (stocks / indices) ----------
function monthend(c: Ctx): FamilyResult {
  const q = /^Will .+ close (above|below|at|between)? ?.*(end of|in) (January|February|March|April|May|June|July|August|September|October|November|December)\?$/.exec(c.q);
  if (!q || !/final trading day of/i.test(c.desc)) return undefined;
  if (/\b(hit|reach|dip)\b/i.test(c.q)) return 'can-be-decided-any-day';
  if (c.desc.length > 5000) return 'rule-text-too-long';
  const src = SOURCE_NAMES.exec(c.desc + ' ' + c.m.resolutionSource)?.[1];
  if (!src) return 'no-named-deciding-source';
  const e = etParts(c.end - 60_000);
  const ds = /final trading day of (\w+) (\d{4})/i.exec(c.desc);
  if (!ds || monthNum(ds[1]) !== e.m || Number(ds[2]) !== e.y) return 'date-in-question-differs-from-end-date';
  const startOfDay = etToUtc(e.y, e.m, e.d, 0, 0);
  if (startOfDay === undefined) return 'close-unparseable';
  return { family: 'monthend', category: 'Economy', decidingMs: c.end, closeMs: startOfDay, prio: 0, group: `${c.m.tags[0] ?? 'stock'}`, decidedBy: `The official close on the final trading day of ${ds[1]} ${ds[2]} as read from ${src}, per the market rules` };
}

// ---------- family: monthavg (Ornn monthly average) ----------
function monthavg(c: Ctx): FamilyResult {
  const a = new RegExp(`^Will the average Ornn (\\w+) rental price in ${MON} (\\d{4}) be (above|below|between|at least|less than) `).exec(c.q);
  if (!a) return undefined;
  if (c.desc.length > 3500) return 'rule-text-too-long';
  const mon = monthNum(a[2]);
  const year = Number(a[3]);
  const periodStart = etToUtc(year, mon, 1, 0, 0);
  if (periodStart === undefined) return 'close-unparseable';
  if (!/arithmetic mean of the finalized daily/i.test(c.desc)) return 'rule-text-unrecognised';
  return { family: 'monthavg', category: 'Tech', decidingMs: periodStart, closeMs: periodStart, prio: 1, group: `Ornn-${a[1]}`, decidedBy: `The mean of Ornn's finalized daily ${a[1]} index values for ${a[2]} ${year}; betting closes before the month starts` };
}

// ---------- family: leaderboard ----------
function leaderboard(c: Ctx): FamilyResult {
  if (!/^Will .+ (have|be) the (best|top|#\d|second-best|third-best) .*(model|AI|lab|company).* at the end of /i.test(c.q)) return undefined;
  const ck = new RegExp(`checked on ${MON} (\\d{1,2}), (\\d{4}), (\\d{1,2}):(\\d{2}) (AM|PM) ET`).exec(c.desc);
  if (!ck) return 'check-time-not-stated';
  if (c.desc.length > 3000) return 'rule-text-too-long';
  if (!/lmarena|arena/i.test(c.desc)) return 'no-named-deciding-source';
  const mon = monthNum(ck[1]);
  const day = Number(ck[2]);
  const year = Number(ck[3]);
  let h = Number(ck[4]) % 12;
  if (ck[6] === 'PM') h += 12;
  const at = etToUtc(year, mon, day, h, Number(ck[5]));
  const dayStart = etToUtc(year, mon, day, 0, 0);
  if (at === undefined || dayStart === undefined) return 'close-unparseable';
  return { family: 'leaderboard', category: 'Tech', decidingMs: at, closeMs: dayStart, prio: 0, group: /Code Arena|WebDev/i.test(c.desc) ? 'webdev' : 'text-arena', decidedBy: `The ranking on the named leaderboard (LMArena) when checked on ${ck[1]} ${day}, ${year}, ${ck[4]}:${ck[5]} ${ck[6]} ET, per the market rules` };
}

// ---------- family: period (statistic for a period that has not ended) ----------
function period(c: Ctx): FamilyResult {
  const gt = new RegExp(`^Will global temperature increase .* in ${MON} (\\d{4})\\?$`).exec(c.q);
  if (gt) {
    if (c.desc.length > 3000) return 'rule-text-too-long';
    const mon = monthNum(gt[1]);
    const nextStart = etToUtc(mon === 12 ? Number(gt[2]) + 1 : Number(gt[2]), mon === 12 ? 1 : mon + 1, 1, 0, 0);
    if (nextStart === undefined) return 'close-unparseable';
    if (!/NASA|GISS|Copernicus|NOAA/i.test(c.desc)) return 'no-named-deciding-source';
    const monthStart = etToUtc(Number(gt[2]), mon, 1, 0, 0);
    if (monthStart === undefined) return 'close-unparseable';
    return { family: 'period', category: 'Weather', decidingMs: nextStart, closeMs: monthStart, prio: 0, group: 'global-temp', decidedBy: `The ${gt[1]} ${gt[2]} global temperature anomaly published by the named agency after the month ends; betting closes before the month starts` };
  }
  return undefined;
}


// ---------- family: futureperiod (a statistic for a period that has not started: close before it starts) ----------
function futureperiod(c: Ctx): FamilyResult {
  let category: string | undefined;
  let start: number | undefined;
  let label = '';
  let group = '';
  const monthStart = (mon: number, yearGiven?: number) => {
    const years = yearGiven ? [yearGiven] : [new Date(c.now).getUTCFullYear(), new Date(c.now).getUTCFullYear() + 1];
    for (const y of years) {
      const t = etToUtc(y, mon, 1, 0, 0);
      if (t !== undefined && t >= c.now + MIN_LEAD_MS && t <= c.end) return { t, y };
    }
    return undefined;
  };
  let m = new RegExp(`^Will (.+?) have .*(precipitation|snowfall).* in ${MON}(?: (\\d{4}))?\\?$`).exec(c.q);
  if (m) {
    const ms = monthStart(monthNum(m[3]), m[4] ? Number(m[4]) : undefined);
    if (!ms) return 'period-start-not-derivable';
    if (!/NOAA|Meteorolog|JMA|weather\.gov|Environment Canada|DWD|Met Office/i.test(c.desc + c.m.resolutionSource)) return 'no-named-deciding-source';
    category = 'Weather';
    start = ms.t;
    label = `${m[2]} total in ${m[1]} for ${m[3]} ${ms.y}`;
    group = m[1];
  } else if ((m = new RegExp(`^Will ${MON} (\\d{4}) be the .* hottest on record\\?$`).exec(c.q))) {
    const t = etToUtc(Number(m[2]), monthNum(m[1]), 1, 0, 0);
    if (t === undefined || t < c.now + MIN_LEAD_MS) return 'period-start-not-derivable';
    if (!/NASA|GISS|Copernicus|NOAA/i.test(c.desc)) return 'no-named-deciding-source';
    category = 'Weather';
    start = t;
    label = `global temperature rank for ${m[1]} ${m[2]}`;
    group = 'global-temp';
  } else if ((m = /^Will (SpaceX) (report|have) .*launches.* in (?:Q([1-4]) )?(\d{4})\?$/.exec(c.q))) {
    const y = Number(m[4]);
    const t = etToUtc(y, m[3] ? (Number(m[3]) - 1) * 3 + 1 : 1, 1, 0, 0);
    if (t === undefined || t < c.now + MIN_LEAD_MS) return 'period-start-not-derivable';
    if (!/spacex\.com|earnings materials|official/i.test(c.desc + c.m.resolutionSource)) return 'no-named-deciding-source';
    category = 'Science';
    start = t;
    label = `SpaceX launch count for ${m[3] ? `Q${m[3]} ` : ''}${y}`;
    group = 'spacex-launches';
  } else if ((m = /^Will (\d+(?:-\d+)?|\d+\+) SpaceX Starship launches successfully reach Space in (\d{4})\?$/.exec(c.q))) {
    const t = etToUtc(Number(m[2]), 1, 1, 0, 0);
    if (t === undefined || t < c.now + MIN_LEAD_MS) return 'period-start-not-derivable';
    category = 'Science';
    start = t;
    label = `Starship launches reaching space in ${m[2]}`;
    group = 'starship';
  }
  if (category === undefined || start === undefined) return undefined;
  if (c.desc.length > 4000) return 'rule-text-too-long';
  if (ANY_DAY_Q.test(c.q.replace(/successfully reach Space/i, ''))) return 'can-be-decided-any-day';
  return { family: 'futureperiod', category, decidingMs: start, closeMs: start, prio: 0, group, decidedBy: `The reported ${label}, published after the period ends; betting closes before the period starts`, risk: 'Polymarket may resolve some brackets early when a bracket is already exceeded; our close is before the period starts, so the answer is not known at close' };
}

// ---------- family: event (scheduled elections, awards, releases, meetings) ----------
const EVENT_Q: [RegExp, string, string][] = [
  [/\bwin\b.*\b(election|primary|runoff|referendum|seats|most votes|first round)\b/i, 'Politics', 'election'],
  [/\badvance to the runoff\b/i, 'Politics', 'election'],
  [/\bwin (Best |the public vote|.* (Award|Prize))|\bcome in \d+(st|nd|rd|th) place at\b|\bwin the public vote\b|\bwin Eurovision|\bwin .* at the \d+(st|nd|rd|th) (Annual )?(GRAMMY|Golden Globes|Critics Choice|Academy|BAFTA|Emmy)/i, 'Culture', 'award'],
  [/\bwin Best\b/i, 'Culture', 'award'],
  [/\bwin\b.* at the .*(Awards?|GRAMMY|Golden Globes|Oscars?|BAFTA|Emmys?)\b/i, 'Culture', 'award'],
  [/\bbe nominated for .* at the .*(Academy Awards|Golden Globes|GRAMMY|BAFTA|Emmys?)/i, 'Culture', 'award'],
  [/\bwin (the )?.*(Cover Night|Sanremo)/i, 'Culture', 'award'],
  [/GDP growth in Q\d \d{4}/i, 'Economy', 'release'],
  [/Fed .*(interest rates|rate).* (after|at) the .* meeting/i, 'Economy', 'release'],
];
const EVENT_BLOCK = /\b(by|before|nominee|next|announce\w*|attend|host|sing|commercial|played|appear|hold exactly|remain|resign|impeach\w*|leave|out as)\b/i;
function event(c: Ctx): FamilyResult {
  const kind = EVENT_Q.find(([re]) => re.test(c.q));
  if (!kind) return undefined;
  if (EVENT_BLOCK.test(c.q)) return 'can-be-decided-any-day';
  if (c.desc.length > 4500) return 'rule-text-too-long';
  if (c.consPrimary && !OFFICIAL_RESULT.test(c.desc + ' ' + c.m.resolutionSource)) return 'consensus-of-reporting-is-primary-source';
  const re = new RegExp(`(?:scheduled (?:to take place |to be held |to occur |to be announced |for )?|will (?:take place|be held|occur|air|be released|be announced) |takes place |released? (?:on )?|announced on |and the ceremony for |the ceremony (?:is |will be )?(?:scheduled )?(?:for|on) )(?:on |in )?(?:\\w+, )?${MON} (\\d{1,2})(?:-\\d{1,2})?(?:, (\\d{4}))?`, 'gi');
  const endEt = etParts(c.end - 60_000);
  let best: number | undefined;
  for (const m of c.desc.matchAll(re)) {
    const y = m[3] ? Number(m[3]) : endEt.y;
    const ms = Date.UTC(y, monthNum(m[1]) - 1, Number(m[2]));
    if (ms - 14 * HOUR < c.now + MIN_LEAD_MS) continue; // a past date (e.g. nominations) is not the deciding moment
    if (best === undefined || ms < best) best = ms;
  }
  if (best === undefined) return 'event-date-not-stated';
  const closeMs = best - 14 * HOUR;
  const endDay = Date.UTC(endEt.y, endEt.m - 1, endEt.d);
  if (best > endDay + 36 * HOUR) return 'event-date-after-end-date';
  if (endDay - best > 200 * 86400_000) return 'event-date-far-before-end-date';
  const country = c.m.tags.find((t) => !GENERIC_TAGS.has(t) && !/^(politics|elections|main-election|primaries|world-elections|global-elections|us-politics)$/.test(t)) ?? 'event';
  return {
    family: `event-${kind[2]}`, category: kind[1], decidingMs: best, closeMs, prio: /Eurovision|public vote|place at/.test(c.q) ? 2 : 0, group: country,
    decidedBy: `The official result, as defined in the market rules. Betting closes before the first date in the schedule, ${new Date(best).toISOString().slice(0, 10)}`,
    risk: 'Event date taken from the rule text; if the event is moved the Polymarket market stays open past our close',
  };
}

const FAMILIES = [game, snapshot, weather, monthend, monthavg, leaderboard, period, futureperiod, event];

export interface Rejection {
  id: string;
  reason: string;
}

/** Decide one market. Returns a Hit or a single rejection reason. */
export function judge(m: RawMarket, now: number): Hit | string {
  if (m.outcomes !== '["Yes", "No"]') return 'not-binary-yes-no';
  if (!m.active || m.closed) return 'not-open';
  if (m.acceptingOrders !== true) return 'not-accepting-orders';
  if (m.enableOrderBook !== true) return 'no-order-book';
  const end = m.endDate ? Date.parse(m.endDate) : NaN;
  if (!Number.isFinite(end)) return 'no-end-date';
  if (end < now + MIN_LEAD_MS) return 'end-date-passed-or-too-soon';
  const q = m.question;
  const desc = m.description;
  if (m.tags.some((t) => UNSAFE_TAGS.has(t))) return 'unsafe-topic-tag';
  if (UNSAFE_TOPIC.test(q) || UNSAFE_TOPIC.test(desc.slice(0, 700))) return 'unsafe-topic-words';
  if (SOFT_SOURCE.test(desc) || SOFT_SOURCE.test(m.resolutionSource)) return 'soft-source-or-discretion';
  if (m.groupItemTitle && /^other$/i.test(m.groupItemTitle)) return 'other-leg';
  const ctx: Ctx = { m, q, desc, end, now, consPrimary: consensusIsPrimary(desc) };
  for (const fam of FAMILIES) {
    const r = fam(ctx);
    if (r === undefined) continue;
    if (typeof r === 'string') return r;
    if (ctx.consPrimary && !r.family.startsWith('event')) return 'consensus-of-reporting-is-primary-source';
    if (r.closeMs < now + MIN_LEAD_MS) return 'close-too-soon';
    if (r.closeMs > r.decidingMs) return 'close-after-deciding-moment';
    return r;
  }
  return ctx.consPrimary ? 'consensus-of-reporting-is-primary-source' : 'no-recognised-single-moment-rule';
}

// ---------- output ----------
interface Selected {
  m: RawMarket;
  hit: Hit;
}
const iso = (ms: number) => new Date(ms).toISOString().replace('.000Z', 'Z');
const eventUrl = (m: RawMarket) => `https://polymarket.com/event/${m.event?.slug ?? m.slug}${m.event && m.event.slug !== m.slug && m.negRisk ? `/${m.slug}` : ''}`;

export type ImportedMarket = CuratedMarket;

export function toCurated(s: Selected): ImportedMarket {
  const { m, hit } = s;
  const sourceUrl = eventUrl(m);
  return {
    source: 'polymarket',
    polymarketId: m.id,
    eventSlug: m.event?.slug ?? m.slug,
    question: m.question,
    ...(m.event?.title ? { context: m.event.title } : {}),
    category: hit.category,
    closeTime: Math.floor(hit.closeMs / 1000),
    closeTimeIso: iso(hit.closeMs),
    decidedBy: hit.decidedBy,
    ...(hit.risk ? { risk: hit.risk } : {}),
    sourceUrl,
    sourceApi: `https://gamma-api.polymarket.com/markets/${m.id}`,
    sourceEndDate: m.endDate!,
    sourceRef: `${hit.decidedBy}. Source: ${sourceUrl}`,
  };
}

/** Up to PER_CATEGORY per category: <=2 legs per event, round-robin over groups, higher volume first, preferred close window first. */
export function select(passed: Selected[], now: number): { chosen: Selected[]; capped: number } {
  let capped = 0;
  const byCat = new Map<string, Selected[]>();
  for (const s of passed) byCat.set(s.hit.category, [...(byCat.get(s.hit.category) ?? []), s]);
  const chosen: Selected[] = [];
  for (const [, list] of byCat) {
    // legs per event
    const byEvent = new Map<string, Selected[]>();
    for (const s of list) byEvent.set(s.m.event?.id ?? s.m.id, [...(byEvent.get(s.m.event?.id ?? s.m.id) ?? []), s]);
    const kept: Selected[] = [];
    for (const legs of byEvent.values()) {
      legs.sort((a, b) => a.hit.prio - b.hit.prio || (b.m.volumeNum ?? 0) - (a.m.volumeNum ?? 0) || a.m.id.localeCompare(b.m.id));
      kept.push(...legs.slice(0, MAX_LEGS_PER_EVENT));
      capped += Math.max(0, legs.length - MAX_LEGS_PER_EVENT);
    }
    // groups, tier by preferred window, round-robin
    const tier = (s: Selected) => (s.hit.closeMs - now <= PREFERRED_MAX_MS ? 0 : 1);
    const groups = new Map<string, Selected[]>();
    for (const s of kept) groups.set(`${s.hit.family}|${s.hit.group}`, [...(groups.get(`${s.hit.family}|${s.hit.group}`) ?? []), s]);
    for (const g of groups.values()) g.sort((a, b) => tier(a) - tier(b) || a.hit.prio - b.hit.prio || (b.m.volumeNum ?? 0) - (a.m.volumeNum ?? 0) || a.m.id.localeCompare(b.m.id));
    const order = [...groups.values()].sort((a, b) => tier(a[0]) - tier(b[0]) || (b[0].m.volumeNum ?? 0) - (a[0].m.volumeNum ?? 0) || a[0].m.id.localeCompare(b[0].m.id));
    // never take two legs of one event consecutively from the same group beyond the cap (cap already applied)
    const pick: Selected[] = [];
    let progress = true;
    while (pick.length < PER_CATEGORY && progress) {
      progress = false;
      for (const g of order) {
        if (pick.length >= PER_CATEGORY) break;
        const s = g.shift();
        if (s) {
          pick.push(s);
          progress = true;
        }
      }
    }
    chosen.push(...pick);
  }
  chosen.sort((a, b) => a.hit.category.localeCompare(b.hit.category) || a.hit.closeMs - b.hit.closeMs || a.m.id.localeCompare(b.m.id));
  return { chosen, capped };
}

function mulberry(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Image URLs for the chosen ids (market image, else event image) via GET /markets?id=...&id=... in batches of 50. */
async function imageUrls(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 50) {
    const q = new URLSearchParams();
    for (const id of ids.slice(i, i + 50)) q.append('id', id);
    q.set('limit', '50');
    const res = await fetch(`https://gamma-api.polymarket.com/markets?${q}`, { headers: { accept: 'application/json', 'user-agent': 'market-importer/0.4' } });
    if (!res.ok) throw new Error(`images: HTTP ${res.status}`);
    for (const m of (await res.json()) as any[]) {
      const url = m.image || m.events?.[0]?.image;
      if (url) out.set(String(m.id), url);
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  return out;
}

async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const res: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (next < items.length) {
        const i = next++;
        res[i] = await fn(items[i]);
      }
    }),
  );
  return res;
}

async function main() {
  const argv = process.argv.slice(2);
  const arg = (n: string) => (argv.indexOf(n) >= 0 ? argv[argv.indexOf(n) + 1] : undefined);
  const all = await readAll();
  if (!all.length) throw new Error('No cache: run `npm run markets:fetch-all` first');
  const state = JSON.parse(await readFile(join(here, '.cache', 'polymarket-all', 'state.json'), 'utf8').catch(() => '{}'));
  const now = Date.now();

  if (argv.includes('--rules')) {
    const fam = arg('--rules')!;
    const n = Number(argv[argv.indexOf('--rules') + 2] ?? 3);
    const rnd = mulberry(5);
    const pool2: { m: RawMarket; h: Hit }[] = [];
    for (const m of all) {
      const r = judge(m, now);
      if (typeof r !== 'string' && r.family.startsWith(fam)) pool2.push({ m, h: r });
    }
    const maxLen = Math.max(...pool2.map((x) => x.m.description.length));
    console.log(`${pool2.length} candidates in family ${fam}; longest rule text ${maxLen} chars`);
    for (let k = 0; k < n && pool2.length; k++) {
      const x = pool2.splice(Math.floor(rnd() * pool2.length), 1)[0];
      console.log(`\n=== ${x.m.id} ${x.m.question} | end ${x.m.endDate} | close ${iso(x.h.closeMs)} | src ${x.m.resolutionSource} | tags ${x.m.tags.slice(0, 6)}\n${x.m.description}`);
    }
    return;
  }

  const reasons = new Map<string, number>();
  const passed: Selected[] = [];
  const famCandidates = new Map<string, number>();
  for (const m of all) {
    const r = judge(m, now);
    if (typeof r === 'string') reasons.set(r, (reasons.get(r) ?? 0) + 1);
    else {
      passed.push({ m, hit: r });
      famCandidates.set(r.family, (famCandidates.get(r.family) ?? 0) + 1);
    }
  }
  const { chosen, capped } = select(passed, now);
  if (capped) reasons.set('event-leg-cap', capped);
  const notSelected = passed.length - chosen.length - capped;
  if (notSelected > 0) reasons.set('category-already-has-50', notSelected);

  if (argv.includes('--list')) {
    let cat = '';
    for (const s of chosen) {
      if (s.hit.category !== cat) {
        cat = s.hit.category;
        console.log(`\n##### ${cat}`);
      }
      console.log(`${s.m.id}\t${s.hit.family}\tclose ${iso(s.hit.closeMs).slice(0, 16)}\tend ${s.m.endDate?.slice(0, 16)}\t${s.m.question}  [${s.m.event?.title ?? ''}]`);
    }
    return;
  }
  if (argv.includes('--sample')) {
    const n = Number(arg('--sample') ?? 40);
    const rnd = mulberry(Number(arg('--seed') ?? 1));
    const p = [...chosen];
    for (let i = p.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [p[i], p[j]] = [p[j], p[i]];
    }
    for (const [i, s] of p.slice(0, n).entries()) {
      console.log(`\n=== ${i + 1}/${n} id ${s.m.id} [${s.hit.family}/${s.hit.category}] ${s.m.question}`);
      console.log(`end ${s.m.endDate}  close ${iso(s.hit.closeMs)}  src: ${s.m.resolutionSource || '-'}`);
      console.log(s.m.description.replace(/\n+/g, ' ¶ '));
    }
    return;
  }

  const out = chosen.map(toCurated);
  // pictures
  let downloaded = 0;
  let missing = 0;
  let totalBytes = 0;
  const skipReasons = new Map<string, number>();
  let uniqueFiles = 0;
  if (!argv.includes('--no-images')) {
    const urls = await imageUrls(out.map((x) => x.polymarketId));
    const unique = [...new Set(urls.values())];
    const results = new Map<string, Awaited<ReturnType<typeof downloadImageByUrl>>>();
    await pool(unique, 4, async (u) => {
      try {
        results.set(u, await downloadImageByUrl(u));
      } catch (e) {
        results.set(u, { skipped: `error:${(e as Error).message.slice(0, 40)}` });
      }
    });
    const seenFile = new Set<string>();
    for (const x of out) {
      const u = urls.get(x.polymarketId);
      if (!u) {
        missing++;
        skipReasons.set('no-image-url', (skipReasons.get('no-image-url') ?? 0) + 1);
        continue;
      }
      x.imageSource = u;
      const r = results.get(u)!;
      if (r.file) {
        x.imageFile = r.file;
        downloaded++;
        if (!seenFile.has(r.file)) {
          seenFile.add(r.file);
          totalBytes += r.bytes ?? 0;
        }
      } else {
        missing++;
        skipReasons.set(r.skipped ?? 'unknown', (skipReasons.get(r.skipped ?? 'unknown') ?? 0) + 1);
      }
    }
    uniqueFiles = seenFile.size;
  }

  const doc = {
    about:
      "Imported markets for Cubra, produced automatically by `npm run markets:import-all` (rules in markets/import-all.ts and imported.md) from Polymarket's public Gamma API (no key). Same fields as curated.json plus `context` (event title). Up to 50 per category; never padded. Questions are Polymarket's own wording. `imageSource` is a URL (data only, never loaded by the app); `imageFile` is a local copy under services/markets/images/ (`image` is unset: copying into app/public/markets/ is for the app side). Betting happens in Cubra's own sealed pools. Cubra is not affiliated with Polymarket. Do not edit by hand.",
    source: 'polymarket',
    api: 'https://gamma-api.polymarket.com',
    generatedAt: new Date(now).toISOString(),
    sourceFetchedAt: state.finishedAt ?? state.startedAt ?? null,
    totalOpenInCache: all.length,
    markets: out,
  };
  const json = JSON.stringify(doc, null, 1) + '\n';
  await writeFile(join(here, 'imported.json'), json);

  const cats = new Map<string, number>();
  const fams = new Map<string, number>();
  const famByCat = new Map<string, Map<string, number>>();
  for (const s of chosen) {
    cats.set(s.hit.category, (cats.get(s.hit.category) ?? 0) + 1);
    fams.set(s.hit.family, (fams.get(s.hit.family) ?? 0) + 1);
    const mm = famByCat.get(s.hit.category) ?? new Map<string, number>();
    mm.set(s.hit.family, (mm.get(s.hit.family) ?? 0) + 1);
    famByCat.set(s.hit.category, mm);
  }
  const candByCat = new Map<string, number>();
  for (const s of passed) candByCat.set(s.hit.category, (candByCat.get(s.hit.category) ?? 0) + 1);
  const sortedReasons = [...reasons].sort((a, b) => b[1] - a[1]);
  const md = [
    '# Auto-imported markets (easy ones, up to 50 per category)',
    '',
    `Generated by \`npm run markets:import-all\` on ${new Date(now).toISOString().slice(0, 16)}Z from ${all.length} open Polymarket markets (public Gamma API, no key; Cubra is not affiliated with Polymarket). **${chosen.length} selected.** \`curated.json\` stays the small hand-picked on-chain set; this list is separate. A category is never padded: if fewer than 50 are truly easy, the real count is shown.`,
    '',
    '## Selected by category',
    '',
    '| Category | Selected | Easy candidates before the per-event cap and the 50 limit | Families |',
    '|---|---|---|---|',
    ...CATEGORIES.map((c) => `| ${c} | ${cats.get(c) ?? 0} | ${candByCat.get(c) ?? 0} | ${[...(famByCat.get(c) ?? [])].map(([f, n]) => `${f} ${n}`).join(', ') || '-'} |`),
    '',
    ...(!argv.includes('--no-images') ? [`Pictures: ${downloaded} markets have an \`imageFile\` (${uniqueFiles} unique files, ${(totalBytes / 1024 / 1024).toFixed(1)} MB in \`markets/images/\`, git-ignored); ${missing} without a picture${missing ? ` (${[...skipReasons].map(([r, n]) => `${r} ${n}`).join(', ')})` : ''}.`, ''] : []),
    '## The rule',
    '',
    '1. **Basic:** binary Yes/No, active, not closed, accepting orders, order book on, end date at least 12 hours away.',
    '2. **Safety:** no deaths, violence, arrests or private individuals (topic words, tags, net worth); no discretionary, subjective or disputed wording; "consensus of credible reporting" only as a stated fallback (for elections and awards also only when an official result source is named); per-family rule-length limits.',
    '3. **One recognised family with a known deciding moment**, and a close derived from it that is at least 12 hours away and never later than that moment:',
    '   - **game:** scheduled match, rules state "originally scheduled for <date> at <time> ET" equal to the end date (+-15 min); win, draw, halftime, both teams to score, exact margin, player stat lines, exact score. Close 30 min before the start.',
    '   - **snapshot:** "above / below / between ... on <date>?" with a named source (exchange, index, published statistic); the end date falls on that ET date. Close 00:00 ET that day.',
    '   - **weather:** highest/lowest temperature in a city on a date (METAR / Weather Underground). Close 14 h before 00:00 UTC of that date (before the local day starts anywhere).',
    '   - **monthend:** a stock or index close on the final trading day of a month. Close 00:00 ET that day.',
    '   - **monthavg:** the Ornn GPU index average for a future month. Close before the month starts.',
    '   - **leaderboard:** "best AI model at the end of <month>" with a stated check time on LMArena. Close 00:00 ET of the check day.',
    '   - **period / futureperiod:** a statistic for a month or year that has not started (global temperature anomaly, monthly precipitation or snowfall at a named station, SpaceX launch counts). Close before the period starts, so a known month-to-date value never reaches the bettors.',
    '   - **event-election / event-award / event-release:** scheduled elections, awards shows, Eurovision, GDP releases and Fed meetings whose date is stated in the rules. Close 14 h before 00:00 UTC of the (earliest stated) event date.',
    '   - Everything else is rejected: "by <date>", "before", "reach/hit", season-long markets and anything decidable on any day, or where no close can be derived.',
    '4. **Selection:** at most 2 legs per event (win/draw before exact scores), up to 50 per category, round-robin over groups (league, asset, city, country, show), higher volume first, closes within about 6 months before later ones.',
    '',
    'Bias is to precision. Questions are kept in Polymarket\'s wording; `context` is the event title; `decidedBy` is generated from the family. Results are read through `sourceApi` (keyless).',
    '',
    '## Rejections by reason (whole cache)',
    '',
    '| Reason | Markets |',
    '|---|---|',
    ...sortedReasons.map(([r, n]) => `| ${r} | ${n} |`),
    '',
  ].join('\n');
  await writeFile(join(here, 'imported.md'), md);
  console.log(`${all.length} open markets read; ${chosen.length} selected; imported.json ${(json.length / 1024).toFixed(0)} KiB`);
  for (const c of CATEGORIES) console.log(`  ${c}: ${cats.get(c) ?? 0} (candidates ${candByCat.get(c) ?? 0})`);
  console.log(`  families: ${[...fams].map(([f, n]) => `${f} ${n}`).join(', ')}`);
  if (!argv.includes('--no-images')) console.log(`  pictures: ${downloaded} with file (${uniqueFiles} unique, ${(totalBytes / 1024 / 1024).toFixed(1)} MB), ${missing} without ${[...skipReasons].map(([r, n]) => `${r}:${n}`).join(' ')}`);
  for (const [r, n] of sortedReasons.slice(0, 14)) console.log(`  reject ${r}: ${n}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
