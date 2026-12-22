import { Link } from 'react-router-dom';
import { phaseOf, useDeadlines, useParams } from '../data/hooks';
import { stateLine } from '../lib/marketState';
import type { Market } from '../data/types';
import { timeLeft } from '../lib/time';
import { Icon } from './Icon';
import { categoryIcon } from './icons';
import { SealedTag } from './Sealed';

export function MarketCard({ m, now, mine }: { m: Market; now: number; mine: boolean }) {
  const phase = phaseOf(m, now);
  const open = phase === 'open' || phase === 'closing';
  const params = useParams();
  const voided = phase === 'voided';
  const dl = useDeadlines(m.id, voided);
  const challengeUntil = m.proposedAt && params.data ? m.proposedAt + params.data.challengeWindow : undefined;
  const minimumMet = voided ? (dl.data ? dl.data.voidableAfter > 0 : undefined) : undefined;
  const line = open ? null : stateLine(m, phase, { challengeUntil, minimumMet });
  const metPublic = ['awaiting', 'proposed', 'challenged', 'resolved', 'settling', 'settled'].includes(phase);
  const final = phase === 'settled' || phase === 'voided';
  return (
    <article className="mcard">
      <div className="mc-top">
        <span className="cat" title={m.category}>
          <Icon name={categoryIcon(m.category)} />
        </span>
        <h3 className="mc-q">
          <Link to={`/market/${m.id}`}>{m.question}</Link>
        </h3>
      </div>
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
            {line.right && <span className="steel">{line.right}</span>}
          </div>
        )
      )}
      <div className="mc-foot">
        <SealedTag>{final ? 'Pool sealed, for good' : 'Pool sealed'}</SealedTag>
        <span className="mc-foot-r">
          {mine && (
            <span className="mine">
              <Icon name="check" />
              Yours
            </span>
          )}
          {open ? (
            <span className={phase === 'closing' ? 'tl2 soon' : 'tl2'}>
              <Icon name="clock" />
              {timeLeft(m.closeTime, now)}
            </span>
          ) : (
            metPublic && !mine && <span>Minimum met</span>
          )}
        </span>
      </div>
    </article>
  );
}

export function MarketCardSkeleton() {
  return (
    <div className="mcard loading" aria-hidden="true">
      <div className="mc-top">
        <span className="sk" style={{ width: 40, height: 40, borderRadius: 10 }} />
        <span style={{ display: 'grid', gap: 8 }}>
          <span className="sk" style={{ height: 14, width: '92%' }} />
          <span className="sk" style={{ height: 14, width: '64%' }} />
        </span>
      </div>
      <div className="mc-sides">
        <span className="sk" style={{ height: 38 }} />
        <span className="sk" style={{ height: 38 }} />
      </div>
      <div className="mc-foot">
        <span className="sk" style={{ height: 10, width: 80 }} />
        <span className="sk" style={{ height: 10, width: 60 }} />
      </div>
    </div>
  );
}
