import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Plate } from '../site/Plate';
import { Icon } from '../components/Icon';
import { categoryIcon } from '../components/icons';
import { MarketCard, MarketCardSkeleton } from '../components/MarketCard';
import { Empty, ErrorState, NotDeployed } from '../components/States';
import { CONTRACTS_READY } from '../config/mode';
import { phaseOf, useMarkets, useMine, usePositions } from '../data/hooks';
import { MarketKind, type Market } from '../data/types';
import { CATEGORIES } from '../lib/categories';
import { useNow } from '../lib/time';
import { useReveal } from '../lib/reveal';
import { artVariants } from '../lib/marketArt';
import { isRetired } from '../lib/retired';

type Sort = 'top' | 'soon' | 'new' | 'late';

/** Time sections, by how soon betting closes. Each holds open markets only and excludes the ones before it. */
const WHEN = [
  ['all', 'Any time', Infinity],
  ['day', 'Daily', 2 * 86_400],
  ['week', 'Weekly', 7 * 86_400],
  ['month', 'Monthly', 31 * 86_400],
  ['later', 'Later', Infinity],
] as const;
const whenOf = (left: number) => (left <= WHEN[1][2] ? 'day' : left <= WHEN[2][2] ? 'week' : left <= WHEN[3][2] ? 'month' : 'later');

/** Cards per page: the list can hold hundreds of markets, so the grid grows on request. */
const PAGE = 24;

/** The question without its numbers and dates: price bands and dates of one series share it. */
const series = (m: Market) => (m.event ?? '') + m.question.replace(/\$?[\d.,]+[kKmMbB%°CF]*|January|February|March|April|May|June|July|August|September|October|November|December/g, '');

/** Featured order: the categories take turns; in each, one market per series before a second one, then by closing time. */
function featured(list: Market[]): Market[] {
  const by = new Map<string, Market[]>();
  for (const m of list) by.set(m.category, [...(by.get(m.category) ?? []), m]);
  const rows = [...by.values()].map((ms) => {
    const seen = new Map<string, number>();
    const turn = new Map<Market, number>();
    ms.sort((a, b) => a.closeTime - b.closeTime);
    for (const m of ms) {
      const k = series(m);
      turn.set(m, seen.get(k) ?? 0);
      seen.set(k, (seen.get(k) ?? 0) + 1);
    }
    return ms.sort((a, b) => turn.get(a)! - turn.get(b)! || a.closeTime - b.closeTime);
  });
  const out: Market[] = [];
  for (let i = 0; out.length < list.length; i++) for (const r of rows) if (r[i]) out.push(r[i]);
  return out;
}

/** Arrow keys, Home and End move along a tab row (roving focus); the focused tab is selected, as with clicks. */
function onTabKeys(e: ReactKeyboardEvent<HTMLElement>) {
  const tabs = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role=tab]')];
  const i = tabs.indexOf(document.activeElement as HTMLButtonElement);
  if (i < 0) return;
  const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : -2;
  if (next === -2) return;
  e.preventDefault();
  const t = tabs[(next + tabs.length) % tabs.length];
  t.focus();
  t.click();
  t.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

const isLive = (m: Market, now: number) => {
  const p = phaseOf(m, now);
  return p === 'open' || p === 'closing';
};

export function MarketsPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'community' ? 'community' : 'imported';
  const cat = params.get('cat') ?? 'All';
  const when = WHEN.find(([k]) => k === params.get('when'))?.[0] ?? 'all';
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('top');
  const now = useNow();
  const markets = useMarkets();
  const mine = useMine();
  const search = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const mineSet = useMemo(() => new Set((mine.data ?? []).map(String)), [mine.data]);
  // "Claim" on a card: your settled or cancelled markets with a position not yet claimed (public flags only).
  const done = (markets.data ?? []).filter((m) => mineSet.has(String(m.id)) && ['settled', 'voided'].includes(phaseOf(m, now)));
  const positions = usePositions(done.map((m) => m.id));
  const claimable = new Set(done.filter((_, i) => positions[i]?.data && !positions[i].data.claimed).map((m) => String(m.id)));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !/input|textarea|select/i.test(t.tagName) && !t.isContentEditable) {
        e.preventDefault();
        search.current?.focus();
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  const set = (k: string, v: string | null) => {
    const next = new URLSearchParams(params);
    if (v === null) next.delete(k);
    else next.set(k, v);
    setParams(next, { replace: true });
  };

  const kind = tab === 'community' ? MarketKind.Community : MarketKind.Imported;
  const all = (markets.data ?? []).filter((m) => !isRetired(m));
  const count = (k: MarketKind) => (markets.isSuccess ? all.filter((m) => m.kind === k).length : undefined);
  const ofKind = all.filter((m) => m.kind === kind);
  const cats = [...CATEGORIES, ...new Set(ofKind.map((m) => m.category).filter((c) => !(CATEGORIES as readonly string[]).includes(c)))];
  const needle = q.trim().toLowerCase();
  const matching = ofKind
    .filter((m) => cat === 'All' || m.category === cat)
    .filter((m) => when === 'all' || (isLive(m, now) && whenOf(m.closeTime - now) === when))
    .filter((m) => !needle || m.question.toLowerCase().includes(needle) || m.category.toLowerCase().includes(needle) || m.event?.toLowerCase().includes(needle))
    .sort((a, b) => {
      const la = isLive(a, now);
      const lb = isLive(b, now);
      if (la !== lb) return la ? -1 : 1;
      if (sort === 'new') return Number(b.createdAt - a.createdAt) || Number(b.id - a.id);
      if (sort === 'late') return b.closeTime - a.closeTime;
      return la ? a.closeTime - b.closeTime : b.closeTime - a.closeTime;
    });

  const list = sort === 'top' ? [...featured(matching.filter((m) => isLive(m, now))), ...matching.filter((m) => !isLive(m, now))] : matching;
  // How many cards are shown, for these filters only: any change of filter starts again at one page.
  const view = `${tab}|${cat}|${when}|${sort}|${needle}`;
  const [more, setMore] = useState({ view, n: PAGE });
  const shown = more.view === view ? more.n : PAGE;
  const page = list.slice(0, shown);

  const variants = artVariants(page);
  // Cards reveal on first load only; after a tab, category or search change they are simply shown (CRITIQUE-02 m4).
  useReveal(gridRef, [markets.isLoading]);
  return (
    <>
      {/* CRITIQUE-02 M9: a slim header. The landing already made the pitch; markets start high on the page. */}
      <section className="mhero" aria-labelledby="hero-h">
        <div className="wrap mhero-in">
          <div>
            <h1 id="hero-h" className="d-l">
              Markets
            </h1>
            <div className="facts">
              <span className="tag ice">
                <span className="dot" aria-hidden="true" />
                Stakes sealed
              </span>
              <span className="tag ice">
                <span className="dot" aria-hidden="true" />
                Sides hidden by default
              </span>
              <span className="tag ice">
                <span className="dot" aria-hidden="true" />
                Pools never revealed
              </span>
              <Link className="tag line" to="/verify#how">
                How it works
                <Icon name="right" />
              </Link>
            </div>
          </div>
<div className="mhero-art fx-host fx-auto" aria-hidden="true">
            <Plate name="eye" w={1300} h={660} eager />
          </div>
        </div>
      </section>

      <section className="wrap" aria-labelledby="mk-h">
        <div className="controls">
          <h2 id="mk-h" className="sr">All markets</h2>
          <div className="srcseg" role="tablist" aria-label="Market source" onKeyDown={onTabKeys}>
            {(
              [
                ['imported', 'Cubra', 'globe', MarketKind.Imported],
                ['community', 'Community', 'community', MarketKind.Community],
              ] as const
            ).map(([key, label, icon, k]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                aria-controls="mk-grid"
                tabIndex={tab === key ? 0 : -1}
                onClick={() => set('tab', key === 'imported' ? null : key)}
              >
                <Icon name={icon} />
                {label}
                {count(k) !== undefined && <span className="cnt">{count(k)?.toLocaleString('en-US')}</span>}
              </button>
            ))}
          </div>
          <span className="grow" />
          <label className="search">
            <Icon name="search" />
            <span className="sr">Search markets</span>
            <input ref={search} type="search" placeholder="Search markets" value={q} onChange={(e) => setQ(e.target.value)} />
            {q ? (
              <button
                type="button"
                className="clr"
                aria-label="Clear search"
                onClick={() => {
                  setQ('');
                  search.current?.focus();
                }}
              >
                <Icon name="x" />
              </button>
            ) : (
              <kbd aria-hidden="true">/</kbd>
            )}
          </label>
          <label className="select">
            <span className="steel only-d">Sort</span>
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort markets">
              <option value="top">Featured</option>
              <option value="soon">Closing soon</option>
              <option value="late">Closing last</option>
              <option value="new">Newest</option>
            </select>
            <Icon name="chev" />
          </label>
        </div>
        <div className="cattabs" role="tablist" aria-label="Category" onKeyDown={onTabKeys}>
          {['All', ...cats].map((c) => (
            <button
              key={c}
              type="button"
              role="tab"
              className="cattab"
              aria-selected={cat === c}
              aria-controls="mk-grid"
              tabIndex={cat === c || (c === 'All' && !cats.includes(cat)) ? 0 : -1}
              onClick={() => set('cat', c === 'All' ? null : c)}
            >
              <Icon name={c === 'All' ? 'grid' : categoryIcon(c)} />
              {c}
            </button>
          ))}
        </div>

        <div className="cattabs" role="tablist" aria-label="Closes" onKeyDown={onTabKeys}>
          {WHEN.map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="tab"
              className="cattab"
              aria-selected={when === k}
              aria-controls="mk-grid"
              tabIndex={when === k ? 0 : -1}
              onClick={() => set('when', k === 'all' ? null : k)}
            >
              <Icon name="clock" />
              {label}
            </button>
          ))}
        </div>

        {!CONTRACTS_READY && <NotDeployed />}
        {markets.isError && <ErrorState error={markets.error} retry={() => void markets.refetch()} />}

        <div className="grid" id="mk-grid" ref={gridRef} aria-busy={markets.isLoading}>
          {markets.isLoading
            ? Array.from({ length: 8 }, (_, i) => <MarketCardSkeleton key={i} />)
            : page.map((m) => <MarketCard key={String(m.id)} m={m} now={now} mine={mineSet.has(String(m.id))} claim={claimable.has(String(m.id))} art={variants.get(String(m.id))} />)}
        </div>
        {!markets.isLoading && list.length > page.length && (
          <div className="mk-more">
            <button type="button" className="btn btn-ghost" onClick={() => setMore({ view, n: shown + PAGE })}>
              Show more
            </button>
            <p className="steel" role="status">
              {page.length} of {list.length.toLocaleString('en-US')}
            </p>
          </div>
        )}
        {!markets.isLoading && markets.isSuccess && list.length === 0 && (
          <Empty
            title={
              ofKind.length === 0 ? (tab === 'community' ? 'No community markets yet' : 'No markets yet') : needle ? `No markets match “${q.trim()}”` : 'Nothing matches'
            }
            action={
              ofKind.length === 0 ? (
                tab === 'community' ? (
                  <Link className="btn btn-ghost" to="/create">
                    Create a market
                  </Link>
                ) : undefined
              ) : (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    setQ('');
                    const next = new URLSearchParams(params);
                    next.delete('cat');
                    next.delete('when');
                    setParams(next, { replace: true });
                  }}
                >
                  {needle ? 'Clear search' : 'Clear filters'}
                </button>
              )
            }
          >
            {ofKind.length === 0
              ? tab === 'community'
                ? 'Anyone can ask a question. Creating one needs a bond, returned when the market resolves cleanly.'
                : 'The team adds questions here. Check back soon.'
              : 'Try another time, category or search.'}
          </Empty>
        )}
      </section>
    </>
  );
}
