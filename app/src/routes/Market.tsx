import { useState, type ReactNode } from 'react';
import { Link, useParams as useRouteParams, useSearchParams } from 'react-router-dom';
import { zeroHash, type Hex } from 'viem';
import { Dialog } from '../components/Dialog';
import { PERMIT_TTL_DAYS } from '../config/mode';
import { Field } from '../components/Field';
import { Icon } from '../components/Icon';
import { categoryIcon } from '../components/icons';
import { Identicon } from '../components/Identicon';
import { SealedTag, Dots, RevealText } from '../components/Sealed';
import { Empty, ErrorState, PageLoading } from '../components/States';
import { OkLine, Steps } from '../components/Steps';
import { Ticket, type Side } from '../components/Ticket';
import { WhoCanSeePanel } from '../components/WhoCanSee';
import { useActions } from '../data/actionsContext';
import {
  MARKETS_ADDRESS,
  isBettable,
  phaseOf,
  useDeadlines,
  useHasPosition,
  useMarket,
  useMe,
  useParams,
  usePayout,
  usePosition,
  useReveal,
  useRun,
  valueOf,
  type Phase,
} from '../data/hooks';
import { forget } from '../data/session';
import { MarketKind, MarketState, type Market, type Sealed } from '../data/types';
import { duration, formatAmount, formatClose, formatDate, shortAddress } from '../lib/format';
import { MOBILE, useMedia } from '../lib/media';
import { busyLabel, TX_STEPS } from '../lib/stages';
import { countdown, useNow } from '../lib/time';

const PHASE_TAG: Record<Phase, string> = {
  open: 'Betting open',
  closing: 'Closing soon',
  closed: 'Betting closed',
  checking: 'Minimum check',
  awaiting: 'Waiting for the outcome',
  proposed: 'Outcome proposed',
  challenged: 'Challenged',
  resolved: 'Resolved',
  settling: 'Settling',
  settled: 'Payouts open',
  voided: 'Cancelled, refunds open',
};

const Word = ({ yes }: { yes: boolean }) => <span className={yes ? 'y' : 'n'}>{yes ? 'Yes' : 'No'}</span>;

export default function MarketPage() {
  const { id: raw } = useRouteParams();
  const id = raw !== undefined && /^\d+$/.test(raw) ? BigInt(raw) : undefined;
  const [sp] = useSearchParams();
  const initialSide: Side = sp.get('side') === 'yes' ? 'yes' : sp.get('side') === 'no' ? 'no' : null;
  const q = useMarket(id);
  const mobile = useMedia(MOBILE);
  const [side, setSide] = useState<Side>(initialSide);
  const [hide, setHide] = useState(true);
  const [sheet, setSheet] = useState(() => initialSide !== null && matchMedia(MOBILE).matches);
  const [openAcc, setOpenAcc] = useState(() => !matchMedia(MOBILE).matches);
  const [openRules, setOpenRules] = useState(() => !matchMedia(MOBILE).matches);
  const now = useNow();

  if (id === undefined) return <NotFound />;
  if (q.isLoading) return <PageLoading />;
  if (q.isError) {
    return (
      <div className="wrap pb">
        <ErrorState error={q.error} retry={() => void q.refetch()} />
      </div>
    );
  }
  const m = q.data;
  if (!m) return <NotFound />;
  const phase = phaseOf(m, now);
  const bettable = isBettable(m, now);

  const openSheet = (s: Side) => {
    setSide(s);
    setHide(true);
    setSheet(true);
  };

  return (
    <div className="wrap">
      <nav className="crumbs only-d" aria-label="Breadcrumb">
        <Link to="/">Markets</Link>
        <Icon name="right" />
        <Link to={`/?cat=${encodeURIComponent(m.category)}${m.kind === MarketKind.Community ? '&tab=community' : ''}`}>{m.category}</Link>
      </nav>
      <div className="mp">
        <div className="mp-main">
          <div className="mhead">
            <span className="cat lg" title={m.category}>
              <Icon name={categoryIcon(m.category)} />
            </span>
            <div>
              <h1 className="d-m">{m.question}</h1>
              <div className="mmeta">
                <span className="tag status-tag">
                  <span className="sdot" aria-hidden="true" />
                  {PHASE_TAG[phase]}
                </span>
                <span>
                  <Icon name="clock" />
                  {now < m.closeTime ? 'Closes' : 'Closed'} {formatClose(m.closeTime)}
                </span>
                <i className="sep m-x" />
                <span className="m-x">{m.category}</span>
                <i className="sep m-x" />
                <span className="m-x">{m.kind === MarketKind.Imported ? 'Imported, settles by oracle' : 'Community, settles by its creator'}</span>
              </div>
            </div>
          </div>

          <SealedVault />

          <section className="panel" aria-labelledby="tlh">
            <h2 className="sr" id="tlh">
              Timeline
            </h2>
            <Timeline m={m} phase={phase} />
          </section>

          <Rules m={m} open={openRules} onToggle={setOpenRules} />
          <WhoCanSeePanel hide={hide} open={openAcc} onToggle={setOpenAcc} />
        </div>

        <aside className="mp-side" aria-label="Take a position">
          {bettable && !mobile && (
            <div className="ticket desk" id="ticket">
              <Ticket market={m} side={side} setSide={setSide} hide={hide} setHide={setHide} />
            </div>
          )}
          {!bettable && <StatusCard m={m} phase={phase} now={now} />}
          <PositionCard m={m} />
        </aside>
      </div>

      {bettable && mobile && (
        <>
          <div className="actbar" role="region" aria-label="Take a position">
            <div className="cap">
              <span>Take a position</span>
              <SealedTag>Side hidden by default</SealedTag>
            </div>
            <button type="button" className="sbtn yes" onClick={() => openSheet('yes')}>
              Yes
            </button>
            <button type="button" className="sbtn no" onClick={() => openSheet('no')}>
              No
            </button>
          </div>
          <Dialog open={sheet} onClose={() => setSheet(false)} title="Take a position">
            <div className="dlg-b">
              <div className="ticket in-sheet">
                <Ticket market={m} side={side} setSide={setSide} hide={hide} setHide={setHide} inSheet />
              </div>
            </div>
          </Dialog>
        </>
      )}
    </div>
  );
}

function NotFound() {
  return (
    <div className="wrap pb">
      <Empty
        title="This market doesn’t exist"
        action={
          <Link className="btn btn-ghost" to="/">
            Browse markets
          </Link>
        }
      >
        Check the link, or pick one from the list.
      </Empty>
    </div>
  );
}

/** Where a price chart would be: the pool is sealed, for everyone. */
function SealedVault() {
  const params = useParams();
  const minBettors = params.data?.minBettors ?? 3;
  const minStake = params.data ? formatAmount(params.data.minStake).replace(/\.00$/, '') : '1';
  return (
    <section className="vault" aria-labelledby="vh">
      <Field pitch={0.55} light={[0.7, 5]} horizon={0.18} ice={false} />
      <div className="vault-top">
        <div>
          <h2 id="vh">The pool is sealed.</h2>
          <p>Nobody can see the pool sizes or the odds: not the Cubra team, not the oracle, not even after settlement. Bet what you believe.</p>
          <p className="minrule">
            <Icon name="info" />
            <span>
              Runs only with {minBettors} or more bettors on each side, each with at least {minStake} cUSDC. If not, everyone is refunded and nothing is
              revealed.
            </span>
          </p>
        </div>
      </div>
      <div className="pools">
        {[true, false].map((yes) => (
          <div className="pool" key={String(yes)}>
            <div className="k">
              <span>
                <span className={yes ? 'y' : 'n'}>{yes ? 'Yes' : 'No'}</span> pool
              </span>
              <SealedTag>Nobody</SealedTag>
            </div>
            <Dots count={8} label="Sealed for everyone" />
          </div>
        ))}
      </div>
    </section>
  );
}

type TlState = 'done' | 'now' | 'todo';

function Timeline({ m, phase }: { m: Market; phase: Phase }) {
  const dl = useDeadlines(m.id);
  const order: Phase[] = ['open', 'closing', 'closed', 'checking', 'awaiting', 'proposed', 'challenged', 'resolved', 'settling', 'settled'];
  const at = order.indexOf(phase);
  const st = (from: Phase[], doneAfter: Phase): TlState => (from.includes(phase) ? 'now' : at > order.indexOf(doneAfter) ? 'done' : 'todo');
  const community = m.kind === MarketKind.Community;
  let steps: { b: string; small: ReactNode; s: TlState }[];
  if (phase === 'voided') {
    const afterCheck = (dl.data?.voidableAfter ?? 0) > 0;
    steps = [
      { b: 'Created', small: formatDate(m.createdAt), s: 'done' },
      { b: 'Betting closed', small: formatDate(m.closeTime), s: 'done' },
      afterCheck
        ? { b: 'No outcome in time', small: 'Cancelled after the timeout', s: 'done' }
        : { b: 'Minimum not met', small: 'Nothing revealed', s: 'done' },
      { b: 'Refunds open', small: 'Claim your stake back', s: 'now' },
    ];
  } else {
    steps = [
      { b: 'Created', small: formatDate(m.createdAt), s: 'done' },
      {
        b: phase === 'open' || phase === 'closing' ? 'Betting open' : 'Betting closed',
        small: `${phase === 'open' || phase === 'closing' ? 'Until' : 'At'} ${formatClose(m.closeTime).replace(/ [A-Z]{2,5}[+-]?\d*$/, '')}`,
        s: phase === 'open' || phase === 'closing' ? 'now' : 'done',
      },
      { b: 'Minimum check', small: at > order.indexOf('checking') ? 'Minimum met' : 'At close, private', s: st(['closed', 'checking'], 'checking') },
      {
        b: 'Outcome',
        small:
          at >= order.indexOf('resolved') ? (
            <>
              Resolved <Word yes={m.outcome} />
            </>
          ) : phase === 'proposed' ? (
            <>
              Proposed <Word yes={m.outcome} />
            </>
          ) : phase === 'challenged' ? (
            'Challenged, team decides'
          ) : community ? (
            'Creator proposes'
          ) : (
            'Oracle reports'
          ),
        s: st(['awaiting', 'proposed', 'challenged'], 'challenged'),
      },
      {
        b: 'Settlement',
        small: phase === 'settling' ? `Step ${m.settleDone} of ${m.settleTotal}` : 'On sealed pools',
        s: st(['resolved', 'settling'], 'settling'),
      },
      { b: 'Payouts', small: phase === 'settled' ? 'Open, claim yours' : 'Claim yours', s: phase === 'settled' ? 'now' : 'todo' },
    ];
  }
  return (
    <ol className="tl" style={phase === 'voided' ? { gridTemplateColumns: 'repeat(4,minmax(0,1fr))' } : undefined}>
      {steps.map((x) => (
        <li key={x.b} className={x.s === 'todo' ? undefined : x.s} aria-current={x.s === 'now' ? 'step' : undefined}>
          <i />
          <b>{x.b}</b>
          <small>{x.small}</small>
        </li>
      ))}
    </ol>
  );
}

/** Resolution text: "<what decides it>. Source: <url>" (imported), a bare URL, or free text (community). */
function splitResolution(raw: string): { text?: string; url?: string } {
  const s = raw.trim();
  if (/^https?:\/\/\S+$/i.test(s)) return { url: s };
  const m = /^([\s\S]*?)\s*Source:\s*(https?:\/\/\S+)\s*$/i.exec(s);
  if (m) return { text: m[1].trim() || undefined, url: m[2] };
  return { text: s };
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'source';
  }
};

function Rules({ m, open, onToggle }: { m: Market; open: boolean; onToggle: (o: boolean) => void }) {
  const params = useParams();
  const p = params.data;
  const minBettors = p?.minBettors ?? 3;
  const minStake = p ? formatAmount(p.minStake).replace(/\.00$/, '') : '1';
  const community = m.kind === MarketKind.Community;
  const r = splitResolution(m.resolution);
  const summary = r.text ?? 'Resolves by the source market’s result';
  return (
    <details className="panel acc" id="rules" open={open} onToggle={(e) => onToggle((e.currentTarget as HTMLDetailsElement).open)}>
      <summary>
        <div>
          <h2 className="t-h">Rules</h2>
          <small className="clamp1">{summary}</small>
        </div>
        <Icon name="chev" />
      </summary>
      <div className="body">
        <p>{r.text ?? 'Resolves Yes if the source market resolves Yes, otherwise No.'}</p>
        <p>
          Runs only with {minBettors} or more bettors on each side, each with at least {minStake} cUSDC. If not, everyone is refunded and nothing is
          revealed.
        </p>
        {community ? (
          <p className="steel">
            Community market by <span className="mono">{shortAddress(m.creator)}</span>. The creator proposes the outcome
            {p ? ` within ${duration(p.creatorDeadline)} of the minimum check` : ''}. Anyone can challenge it
            {p ? ` within ${duration(p.challengeWindow)} by posting ${formatAmount(p.challengeBond)} USDC` : ''}; the team multisig decides challenges. Bonds
            are public. <Link className="link" to={`/resolve?id=${m.id}`}>Resolution</Link>
          </p>
        ) : (
          <p className="steel">Imported from a public market. The Cubra oracle (the team multisig) posts the result. It can’t see any position.</p>
        )}
        {r.url && (
          <p className="src">
            <a className="quiet-link" href={r.url} target="_blank" rel="noreferrer noopener" title={r.url}>
              Source market
              <Icon name="ext" className="inl" />
            </a>
            <span className="steel"> · {hostOf(r.url)}</span>
          </p>
        )}
      </div>
    </details>
  );
}

/** "Your position": sealed until you reveal it. Claim or refund here once the market is over. */
function PositionCard({ m }: { m: Market }) {
  const me = useMe();
  const pos = usePosition(m.id);
  const has = useHasPosition(m.id);
  const p = pos.data;
  const payout = usePayout(m.id, Boolean(p?.claimed));
  const rev = useReveal();
  const claim = useRun();
  const { actions, ready } = useActions();
  if (!me.isConnected || !p || !MARKETS_ADDRESS) return null;
  const hasStake = p.stakeYes !== zeroHash || p.stakeNo !== zeroHash;
  if (!has && !hasStake) return null;

  const contract = MARKETS_ADDRESS;
  const items: Sealed[] = [p.stakeYes, p.stakeNo].filter((h) => h !== zeroHash).map((handle) => ({ handle, contract }));
  if (p.claimed && payout.data && payout.data.handle !== zeroHash) items.push(payout.data);
  const yes = valueOf(rev.revealed, p.stakeYes);
  const no = valueOf(rev.revealed, p.stakeNo);
  const open = items.length > 0 && items.every((i) => valueOf(rev.revealed, i.handle) !== undefined);
  const pay = payout.data ? valueOf(rev.revealed, payout.data.handle) : undefined;
  const settled = m.state === MarketState.Settled;
  const voided = m.state === MarketState.Voided;
  const canClaim = (settled || voided) && !p.claimed;
  const publicSide = p.publicYes || p.publicNo;

  let sideCell: ReactNode;
  if (yes !== undefined && no !== undefined && (yes > 0n || no > 0n)) {
    const word = yes > 0n && no > 0n ? 'Both' : yes > 0n ? 'Yes' : 'No';
    sideCell = (
      <>
        <b className={word === 'Yes' ? 'y' : word === 'No' ? 'n' : undefined}>{word}</b>
        {publicSide ? <span className="t-cap">public</span> : <SealedTag>Only you</SealedTag>}
      </>
    );
  } else if (publicSide) {
    sideCell = (
      <>
        <b className={p.publicYes && !p.publicNo ? 'y' : !p.publicYes ? 'n' : undefined}>{p.publicYes && p.publicNo ? 'Both' : p.publicYes ? 'Yes' : 'No'}</b>
        <span className="t-cap">public</span>
      </>
    );
  } else sideCell = <SealedTag>Hidden, only you</SealedTag>;

  return (
    <section className="pos" aria-labelledby="ph">
      <div className="pos-h">
        <h2 className="t-h" id="ph">
          Your position
        </h2>
        {open ? (
          <button type="button" className="txtbtn" onClick={() => forget(items.map((i) => i.handle as Hex))}>
            Hide
          </button>
        ) : (
          <button type="button" className="txtbtn" disabled={rev.busy || !ready} aria-busy={rev.busy || undefined} onClick={() => void rev.reveal(items)}>
            {rev.busy ? busyLabel(rev.stage) : 'Reveal'}
          </button>
        )}
      </div>
      {yes !== undefined && no !== undefined && yes > 0n && no > 0n ? (
        <>
          <PosRow k="Stake on Yes" v={<RevealText text={formatAmount(yes)} animate />} />
          <PosRow k="Stake on No" v={<RevealText text={formatAmount(no)} animate />} />
        </>
      ) : (
        <PosRow
          k="Stake"
          v={yes !== undefined && no !== undefined ? <RevealText text={formatAmount(yes + no)} animate /> : <Dots label="Sealed. Only you can reveal it." />}
          unit={yes !== undefined}
        />
      )}
      <PosRow k="Side" v={sideCell} />
      {p.claimed && (
        <PosRow
          k={voided ? 'Refund' : 'Payout'}
          v={pay !== undefined ? <RevealText text={formatAmount(pay)} animate /> : <Dots label="Sealed. Only you can reveal it." />}
          unit={pay !== undefined}
        />
      )}
      {rev.error && <p className="hint">{rev.error}</p>}
      {rev.busy && rev.stage === 'permit' && (
        <p className="hint">The permit lets this browser read your own Cubra values. It covers Cubra only and expires in {PERMIT_TTL_DAYS === 1 ? '1 day' : `${PERMIT_TTL_DAYS} days`}. It can’t move funds.</p>
      )}
      {(canClaim || (claim.stage === 'done' && !claim.error)) && (
        <div className="pos-claim">
          {claim.stage === 'done' && !claim.error ? (
            <OkLine ok title={voided ? 'Refund claimed' : 'Payout claimed'}>
              Added to your Cubra balance, sealed. Only you can open it.
            </OkLine>
          ) : (
            <>
              <p className="t-cap">
                {voided
                  ? 'Your stake comes back to your Cubra balance, sealed.'
                  : 'Claim adds your payout to your Cubra balance, sealed. Only you will see the amount.'}
              </p>
              <button
                type="button"
                className="btn btn-gold block"
                aria-busy={claim.busy || undefined}
                disabled={!ready}
                onClick={claim.busy ? undefined : () => void claim.run((on) => actions.claim(m.id, on))}
              >
                {claim.busy ? busyLabel(claim.stage) : voided ? 'Claim refund' : 'Claim payout'}
              </button>
              {(claim.busy || claim.error) && <Steps run={claim} plan={TX_STEPS} />}
              {claim.error && <p className="hint">{claim.error}</p>}
            </>
          )}
        </div>
      )}
    </section>
  );
}

function PosRow({ k, v, unit }: { k: string; v: ReactNode; unit?: boolean }) {
  return (
    <div className="r">
      {k}
      <span className="v num">
        {v}
        {unit && <span className="u-s">cUSDC</span>}
      </span>
    </div>
  );
}

/** When betting is over: where the market stands, and the public steps anyone can run. */
function StatusCard({ m, phase, now }: { m: Market; phase: Phase; now: number }) {
  const { actions, ready } = useActions();
  const params = useParams();
  const dl = useDeadlines(m.id);
  const r = useRun();
  const community = m.kind === MarketKind.Community;
  const steps = params.data?.settleStepsPerTx || 16;
  const d = dl.data;
  const canFinalize = (phase === 'proposed' && d && d.challengeUntil > 0 && now > d.challengeUntil) || (d && d.voidableAfter > 0 && now > d.voidableAfter && (phase === 'awaiting' || phase === 'challenged'));

  let title: string;
  let line: ReactNode;
  let action: { label: string; run: () => void } | null = null;
  let link: { to: string; label: string } | null = null;
  switch (phase) {
    case 'closed':
      title = 'Betting closed';
      line = 'Next: the minimum check, run on sealed counters. Anyone can start it.';
      action = { label: 'Start the minimum check', run: () => void r.run((on) => actions.requestMinimumCheck(m.id, on)) };
      break;
    case 'checking':
      title = 'Checking the minimum';
      line = 'Only one bit is made public: minimum met or not met. Anyone can finish the check with its proof.';
      action = { label: 'Finish the minimum check', run: () => void r.run((on) => actions.finalizeMinimumCheck(m.id, on)) };
      break;
    case 'awaiting':
      title = 'Waiting for the outcome';
      line = community
        ? `The creator proposes the outcome${d?.proposeBy ? ` by ${formatClose(d.proposeBy)}` : ''}.`
        : 'The Cubra oracle (the team multisig) posts the result. It can’t see any position.';
      if (community) link = { to: `/resolve?id=${m.id}`, label: 'Open resolution' };
      break;
    case 'proposed':
      title = 'Outcome proposed';
      line = (
        <>
          The creator proposed <Word yes={m.outcome} />.{' '}
          {d?.challengeUntil && now < d.challengeUntil ? `Anyone can challenge for ${countdown(d.challengeUntil, now)} more.` : 'The challenge window is over.'}
        </>
      );
      link = { to: `/resolve?id=${m.id}`, label: 'Open resolution' };
      break;
    case 'challenged':
      title = 'Challenged';
      line = 'The team multisig decides the outcome. The loser of the dispute loses its bond.';
      link = { to: `/resolve?id=${m.id}`, label: 'Open resolution' };
      break;
    case 'resolved':
    case 'settling':
      title = phase === 'resolved' ? 'Resolved' : `Settling, step ${m.settleDone} of ${m.settleTotal}`;
      line = (
        <>
          Resolved <Word yes={m.outcome} />. Settlement divides on the sealed pools, a few steps per transaction. Anyone can run them; they reveal nothing.
        </>
      );
      action = { label: 'Run settlement steps', run: () => void r.run((on) => actions.settleStep(m.id, steps, on)) };
      break;
    case 'settled':
      title = 'Payouts open';
      line = (
        <>
          Resolved <Word yes={m.outcome} />. The pools stay sealed, for good. Winners claim their sealed payout.
        </>
      );
      break;
    case 'voided':
      title = 'Cancelled, refunds open';
      line = 'Nothing was revealed. Everyone can claim their stake back, sealed.';
      break;
    default:
      title = '';
      line = '';
  }
  if (canFinalize) action = { label: 'Finalize the outcome', run: () => void r.run((on) => actions.finalize(m.id, on)) };

  return (
    <div className="ticket status">
      <div className="th">
        <h2 className="t-h">{title}</h2>
        {community && <Identicon address={m.creator} />}
      </div>
      <p className="st-line">{line}</p>
      {action && (
        <>
          <button type="button" className="btn btn-ghost block" disabled={r.busy || !ready} aria-busy={r.busy || undefined} onClick={action.run}>
            {r.busy ? busyLabel(r.stage) : action.label}
          </button>
          {(r.busy || r.error || r.stage === 'done') && <Steps run={r} plan={TX_STEPS} />}
          {r.error && <p className="hint">{r.error}</p>}
        </>
      )}
      {link && (
        <Link className="btn btn-ghost block" to={link.to}>
          {link.label}
        </Link>
      )}
    </div>
  );
}
