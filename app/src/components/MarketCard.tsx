import { Link } from 'react-router-dom';
import { phaseOf, useBettorCount, useParams, useVoidReason } from '../data/hooks';
import { stateLine } from '../lib/marketState';
import type { Market } from '../data/types';
import { closesIn } from '../lib/time';
import { Icon } from './Icon';
import { MarketLogo } from './MarketLogo';
import { marketArtSrc } from '../lib/marketArt';
import { StatusBadge } from './StatusBadge';

/** Where a price would be: the pools and odds are sealed, so there is no number to show. */
function SealedChip({ glitch }: { glitch?: boolean }) {
  return (
    <span className={glitch ? 'sealchip fx-glitch' : 'sealchip'} title="Pool sizes and odds are sealed">
      <Icon name="lock" />
      Sealed
    </span>
  );
}

/**
 * A market in the list: logo, question, one meta line, then Yes and No. The whole card links to the market; Yes and No
 * open it with that side picked ("Hide my side" stays on). No percentages or prices: the pools are sealed.
 */
export function MarketCard({ m, now, mine, claim, art: v }: { m: Market; now: number; mine: boolean; claim?: boolean; art?: number }) {
  const phase = phaseOf(m, now);
  const open = phase === 'open' || phase === 'closing';
  const params = useParams();
  const why = useVoidReason(m).data;
  const bettors = useBettorCount(m.id).data;
  const challengeUntil = m.proposedAt && params.data ? m.proposedAt + params.data.challengeWindow : undefined;
  const art = marketArtSrc(m, v);
  const line = open ? null : stateLine(m, phase, { challengeUntil, voidReason: why });
  return (
    <article className="mcard fx-reveal quick">
      {/* v3 header: the market's image (or category art), sealed until hover or focus. Decorative: the question says it all. */}
      <div className="mc-art fx-plate" aria-hidden="true">
        <img src={art.src} alt="" loading="lazy" decoding="async" width={832} height={468} />
        {art.sealed && <img className="sl" src={art.sealed} alt="" loading="lazy" decoding="async" width={832} height={468} />}
        <SealedChip glitch />
        <span className="mc-pool">
          Pool <i className="fx-redact" />
        </span>
      </div>
      <div className="mc-top">
        <MarketLogo m={{ id: m.id, category: m.category }} />
        <h3 className="mc-q">
          <Link to={`/market/${m.id}`}>{m.question}</Link>
        </h3>
      </div>
      <p className="mc-meta">
        <span className={m.event ? 'ev' : undefined}>{m.event ?? m.category}</span>
        <i className="sep" aria-hidden="true" />
        {open ? (
          <span className={phase === 'closing' ? 'soon' : undefined}>
            <Icon name="clock" />
            {closesIn(m.closeTime, now)}
          </span>
        ) : (
          <StatusBadge phase={phase} />
        )}
        {typeof bettors === 'number' && (
          <>
            <i className="sep" aria-hidden="true" />
            <span>
              {bettors} {bettors === 1 ? 'bettor' : 'bettors'}
            </span>
          </>
        )}
        {mine && (
          <>
            <i className="sep" aria-hidden="true" />
            <span className="mine">
              <Icon name="check" />
              Yours
            </span>
          </>
        )}
      </p>
      {open ? (
        <div className="mc-sides">
          <Link className="sbtn yes" to={`/market/${m.id}?side=yes`} aria-label={`Yes. Open the ticket for: ${m.question}`}>
            Yes
          </Link>
          <Link className="sbtn no" to={`/market/${m.id}?side=no`} aria-label={`No. Open the ticket for: ${m.question}`}>
            No
          </Link>
        </div>
      ) : (
        line && (
          <div className={line.fog ? 'mc-state fog' : 'mc-state'}>
            {line.icon && <Icon name={line.icon} />}
            <span className="grow">{line.left}</span>
            {claim ? (
              <Link className="mc-claim" to={`/market/${m.id}`} aria-label={`Claim. Open: ${m.question}`}>
                Claim
              </Link>
            ) : (
              line.right && <span className="steel">{line.right}</span>
            )}
          </div>
        )
      )}
    </article>
  );
}

export function MarketCardSkeleton() {
  return (
    <div className="mcard loading" aria-hidden="true">
      <span className="mc-art sk" />
      <div className="mc-top">
        <span className="sk" style={{ width: 46, height: 46, borderRadius: 12 }} />
        <span style={{ display: 'grid', gap: 8, paddingTop: 2 }}>
          <span className="sk" style={{ height: 14, width: '92%' }} />
          <span className="sk" style={{ height: 14, width: '64%' }} />
        </span>
      </div>
      <span className="sk" style={{ height: 10, width: 140 }} />
      <div className="mc-sides">
        <span className="sk" style={{ height: 44 }} />
        <span className="sk" style={{ height: 44 }} />
      </div>
    </div>
  );
}
