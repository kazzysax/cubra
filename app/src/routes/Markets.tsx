import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import eclipse from '../assets/cubra-mark-glow-transparent.svg';
import { Field } from '../components/Field';
import { Icon } from '../components/Icon';
import { categoryIcon } from '../components/icons';
import { MarketCard, MarketCardSkeleton } from '../components/MarketCard';
import { Empty, ErrorState, NotDeployed } from '../components/States';
import { CONTRACTS_READY, IS_DEMO } from '../config/mode';
import { phaseOf, useMarkets, useMine } from '../data/hooks';
import { MarketKind, type Market } from '../data/types';
import { CATEGORIES } from '../lib/categories';
import { useNow } from '../lib/time';

type Sort = 'soon' | 'new' | 'late';

const isLive = (m: Market, now: number) => {
  const p = phaseOf(m, now);
  return p === 'open' || p === 'closing';
};

export function MarketsPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'community' ? 'community' : 'imported';
  const cat = params.get('cat') ?? 'All';
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('soon');
  const now = useNow();
  const markets = useMarkets();
  const mine = useMine();
  const search = useRef<HTMLInputElement>(null);
  const mineSet = useMemo(() => new Set((mine.data ?? []).map(String)), [mine.data]);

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
  const all = markets.data ?? [];
  const ofKind = all.filter((m) => m.kind === kind);
  const cats = [...CATEGORIES, ...new Set(ofKind.map((m) => m.category).filter((c) => !(CATEGORIES as readonly string[]).includes(c)))];
  const needle = q.trim().toLowerCase();
  const list = ofKind
    .filter((m) => cat === 'All' || m.category === cat)
    .filter((m) => !needle || m.question.toLowerCase().includes(needle) || m.category.toLowerCase().includes(needle))
    .sort((a, b) => {
      const la = isLive(a, now);
      const lb = isLive(b, now);
      if (la !== lb) return la ? -1 : 1;
      if (sort === 'new') return Number(b.createdAt - a.createdAt) || Number(b.id - a.id);
      if (sort === 'late') return b.closeTime - a.closeTime;
      return la ? a.closeTime - b.closeTime : b.closeTime - a.closeTime;
    });

  return (
    <>
      <section className="hero" aria-labelledby="hero-h">
        <Field pitch={0.5} light={[0.62, 5.5]} horizon={0.24} ice={false} />
        <div className="wrap hero-in">
          <div>
            <h1 id="hero-h" className="d-xl">
              Predict in private.
            </h1>
            <p>
              Your stake, balance and payout are sealed with Zama FHE. Your side stays hidden unless you choose to show it. Pool sizes are never
              revealed.
            </p>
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
          <img className="ecl" src={eclipse} alt="" width={210} height={210} />
        </div>
      </section>

      <section className="wrap" aria-labelledby="mk-h">
        <div className="controls">
          <h2 id="mk-h">Markets</h2>
          <div className="seg" role="tablist" aria-label="Market source">
            <button type="button" role="tab" aria-selected={tab === 'imported'} onClick={() => set('tab', null)}>
              Imported
            </button>
            <button type="button" role="tab" aria-selected={tab === 'community'} onClick={() => set('tab', 'community')}>
              Community
            </button>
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
              <option value="soon">Closing soon</option>
              <option value="late">Closing last</option>
              <option value="new">Newest</option>
            </select>
            <Icon name="chev" />
          </label>
        </div>
        <div className="chips" role="group" aria-label="Category">
          {['All', ...cats].map((c) => (
            <button key={c} type="button" className="chip" aria-pressed={cat === c} onClick={() => set('cat', c === 'All' ? null : c)}>
              {c !== 'All' && <Icon name={categoryIcon(c)} />}
              {c}
            </button>
          ))}
        </div>

        {!IS_DEMO && !CONTRACTS_READY && <NotDeployed />}
        {markets.isError && <ErrorState error={markets.error} retry={() => void markets.refetch()} />}

        <div className="grid" aria-busy={markets.isLoading}>
          {markets.isLoading
            ? Array.from({ length: 8 }, (_, i) => <MarketCardSkeleton key={i} />)
            : list.map((m) => <MarketCard key={String(m.id)} m={m} now={now} mine={mineSet.has(String(m.id))} />)}
        </div>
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
                    set('cat', null);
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
                : 'The team imports questions here. Check back soon.'
              : 'Try another category or search.'}
          </Empty>
        )}
      </section>
    </>
  );
}
