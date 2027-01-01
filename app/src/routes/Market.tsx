import { useState, type CSSProperties, type ReactNode } from 'react';
import { Link, useParams as useRouteParams, useSearchParams } from 'react-router-dom';
import { zeroHash, type Hex } from 'viem';
import { Dialog } from '../components/Dialog';
import { PERMIT_TTL_DAYS } from '../config/mode';
import { Icon } from '../components/Icon';
import { MarketLogo } from '../components/MarketLogo';
import { StatusBadge } from '../components/StatusBadge';
import { Identicon } from '../components/Identicon';
import { SealedTag, Dots, RevealText } from '../components/Sealed';
import { Empty, ErrorState, PageLoading } from '../components/States';
import { OkLine, Steps } from '../components/Steps';
import { Ticket, type Side } from '../components/Ticket';
import { WhoCanSeePanel } from '../components/WhoCanSee';
import { BATCH_RULE, PERMIT_NOTE_FOR, REVEAL_NOTE } from '../lib/privacy';
import { useActions } from '../data/actionsContext';
import {
  MARKETS_ADDRESS,
  isRevealed,
  isBettable,
  phaseOf,
  useBatch,
  useBatches,
  useBettorCount,
  useDeadlines,
  useHasPosition,
  useMarket,
  useMe,
  useParams,
  usePayout,
  usePosition,
  useReveal,
  useReveals,
  useRun,
  useVoidReason,
  valueOf,
  type Phase,
} from '../data/hooks';
import { forget } from '../data/session';
import { ALREADY_PAID, BatchState, MarketKind, MarketState, type Clear, type Market, type Reveal, type Sealed, type VoidReason } from '../data/types';
import { cents, duration, formatAmount, formatClose, formatDate, pct, shortAddress } from '../lib/format';
import { marketArtSrc } from '../lib/marketArt';
import { MOBILE, useMedia } from '../lib/media';
import { busyLabel, TX_STEPS } from '../lib/stages';
import { countdown, useNow } from '../lib/time';

/** One sentence on why a market was cancelled. The timeout is read from the contract. */
function voidLine(why: VoidReason | null, p?: { resolutionTimeout: number }): string {
  return why ? `No outcome came within ${p ? duration(p.resolutionTimeout) : '30 days'} of close.` : 'This market was cancelled.';
}

/** Logo, question, status and the public facts: close time, category, how it settles, how many bettors. */
function MarketHead({ m, phase, now }: { m: Market; phase: Phase; now: number }) {
  const bettors = useBettorCount(m.id).data;
  return (
    <div className="mhead">
      <MarketLogo m={m} size={64} />
      <div>
        <h1 className="d-m">{m.question}</h1>
        {m.event && <p className="steel">{m.event}</p>}
        <div className="mmeta">
          <StatusBadge phase={phase} />
          <span>
            <Icon name="clock" />
            {now < m.closeTime ? 'Closes' : 'Closed'} {formatClose(m.closeTime)}
          </span>
          <i className="sep m-x" />
          <span className="m-x">{m.category}</span>
          {typeof bettors === 'number' && (
            <>
              <i className="sep" />
              <span>
                {bettors} {bettors === 1 ? 'bettor' : 'bettors'}
              </span>
            </>
          )}
          <i className="sep m-x" />
          <span className="m-x">{m.kind === MarketKind.Imported ? 'Imported, settles by oracle' : 'Community, settles by its creator'}</span>
        </div>
      </div>
    </div>
  );
}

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
  const why = useVoidReason(q.data).data ?? null;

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
        <Link to="/markets">Markets</Link>
        <Icon name="right" />
        <Link to={`/markets?cat=${encodeURIComponent(m.category)}${m.kind === MarketKind.Community ? '&tab=community' : ''}`}>{m.category}</Link>
      </nav>
      <div className="mp">
        <div className="mp-main">
          <MarketHead m={m} phase={phase} now={now} />

          <OddsPanel m={m} phase={phase} now={now} />

          <section className="panel" aria-labelledby="tlh">
            <h2 className="sr" id="tlh">
              Timeline
            </h2>
            <Timeline m={m} phase={phase} why={why} />
          </section>

          <Rules m={m} open={openRules} onToggle={setOpenRules} />
          <WhoCanSeePanel hide={hide} open={openAcc} onToggle={setOpenAcc} />
        </div>

        <aside className="mp-side" id="side" tabIndex={-1} aria-label={bettable ? 'Take a position' : 'Market status'}>
          {bettable && !mobile && (
            <div className="ticket desk">
              <Ticket market={m} side={side} setSide={setSide} hide={hide} setHide={setHide} />
            </div>
          )}
          {!bettable && <StatusCard m={m} phase={phase} now={now} why={why} />}
          <PositionCard m={m} now={now} />
          <Unveiled m={m} />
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
          <Link className="btn btn-ghost" to="/markets">
            Browse markets
          </Link>
        }
      >
        Check the link, or pick one from the list.
      </Empty>
    </div>
  );
}

/** The live odds, and the batch of sealed orders that moves them next. Anyone can price a ready batch. */
function OddsPanel({ m, phase, now }: { m: Market; phase: Phase; now: number }) {
  const art = marketArtSrc(m);
  const params = useParams();
  const batches = useBatches(m).data;
  const { actions, ready } = useActions();
  const r = useRun();
  const last = batches?.[batches.length - 1];
  const priced = batches?.filter((b) => b.state === BatchState.Priced).pop();
  const need = params.data?.minBettors ?? 3;
  const window = params.data?.batchWindow ?? 300;
  const live = phase === 'open' || phase === 'closing' || phase === 'awaiting';
  const waiting = last?.state === BatchState.Collecting ? last : undefined;
  const readyAt = waiting ? waiting.openedAt + window : 0;
  const canMove = live && (m.pricing || Boolean(waiting && waiting.bettors >= need && (now >= readyAt || now >= m.closeTime)));

  let line: string;
  if (!live) line = 'Last odds before the market closed to bets.';
  else if (m.pricing) line = 'A batch of bets is closed and waiting to be priced.';
  else if (!waiting) line = 'No bets waiting. The odds move when the next batch is priced.';
  else if (waiting.bettors < need) line = `${waiting.bettors} of ${need} accounts in the next batch.`;
  else if (canMove) line = `${waiting.bettors} accounts in the batch. It is ready to be priced.`;
  else line = `${waiting.bettors} accounts in the batch. It can be priced in ${countdown(readyAt, now)}.`;

  return (
    <section className="vault fx-host fx-auto" aria-labelledby="vh">
      <div className="vault-art fx-plate" aria-hidden="true">
        <img src={art.src} alt="" decoding="async" width={832} height={468} />
        {art.sealed && <img className="sl" src={art.sealed} alt="" decoding="async" width={832} height={468} />}
      </div>
      <div className="vault-top">
        <div>
          <h2 id="vh">{pct(m.price)} chance of Yes</h2>
          <p aria-live="polite">{line}</p>
          {priced && (
            <p className="minrule">
              <Icon name="info" />
              <span>
                Last batch moved Yes from {pct(priced.openPrice)} to {pct(priced.newPrice)}.
              </span>
            </p>
          )}
          {canMove && (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={r.busy || !ready}
              aria-busy={r.busy || undefined}
              onClick={() =>
                void r.run((on) => actions.moveOdds(m.id, on), {
                  title: 'Pricing the batch',
                  success: 'The odds moved',
                  to: `/market/${m.id}`,
                  toLabel: 'View market',
                })
              }
            >
              {r.busy ? busyLabel(r.stage) : 'Move the odds'}
            </button>
          )}
          {r.error && <p className="hint">{r.error}</p>}
        </div>
      </div>
      <div className="pools">
        {[true, false].map((yes) => (
          <div className="pool" key={String(yes)}>
            <div className="k">
              <span>
                <span className={yes ? 'y' : 'n'}>{yes ? 'Yes' : 'No'}</span> share
              </span>
              <span>pays 1 cUSDC</span>
            </div>
            <b className="num">{cents(yes ? m.price : 10_000 - m.price)}</b>
          </div>
        ))}
      </div>
    </section>
  );
}

/** What bettors chose to show: side, amount or both. Their wallet is already public; the rest stays sealed. */
function Unveiled({ m }: { m: Market }) {
  const list = useReveals(m.id).data;
  const { actions, ready } = useActions();
  const [values, setValues] = useState<Record<Hex, Clear>>({});
  const r = useRun();
  if (!list || list.length === 0) return null;
  const handles = list.flatMap((x) => [x.yes, x.no]).filter((h) => h !== zeroHash);
  const opened = handles.every((h) => h in values);
  const text = (x: Reveal): string => {
    const yes = values[x.yes];
    const no = x.no === zeroHash ? undefined : values[x.no];
    if (x.side && x.amount) {
      return [
        typeof yes === 'bigint' && yes > 0n ? `${formatAmount(yes)} on Yes` : '',
        typeof no === 'bigint' && no > 0n ? `${formatAmount(no)} on No` : '',
      ]
        .filter(Boolean)
        .join(', ');
    }
    if (x.amount) return typeof yes === 'bigint' ? `${formatAmount(yes)} cUSDC` : '';
    return yes && no ? 'Yes and No' : yes ? 'Yes' : no ? 'No' : '';
  };
  return (
    <section className="pos" aria-labelledby="uh">
      <div className="pos-h">
        <h2 className="t-h" id="uh">
          Unveiled by bettors
        </h2>
        {!opened && (
          <button
            type="button"
            className="txtbtn"
            disabled={r.busy || !ready}
            onClick={() =>
              void r.run(async (on) => {
                setValues(await actions.publicValues(handles));
                on('done');
              })
            }
          >
            {r.busy ? 'Opening…' : 'Show'}
          </button>
        )}
      </div>
      {list.map((x) => (
        <div className="r" key={x.account}>
          <span className="mono">{shortAddress(x.account)}</span>
          <span className="v num">{opened ? text(x) || 'Nothing' : x.side && x.amount ? 'Side and amount' : x.side ? 'Side' : 'Amount'}</span>
        </div>
      ))}
      {r.error && <p className="hint">{r.error}</p>}
    </section>
  );
}

type TlState = 'done' | 'now' | 'todo';

function Timeline({ m, phase, why }: { m: Market; phase: Phase; why: VoidReason | null }) {
  const order: Phase[] = ['open', 'closing', 'awaiting', 'proposed', 'challenged', 'resolved'];
  const at = order.indexOf(phase);
  const st = (from: Phase[], doneAfter: Phase): TlState => (from.includes(phase) ? 'now' : at > order.indexOf(doneAfter) ? 'done' : 'todo');
  const community = m.kind === MarketKind.Community;
  let steps: { b: string; small: ReactNode; s: TlState }[];
  if (phase === 'voided') {
    const cause: { b: string; small: string } = why
      ? { b: 'No outcome in time', small: 'Cancelled after the timeout' }
      : { b: 'Cancelled', small: 'Refunds for everyone' };
    steps = [
      { b: 'Created', small: formatDate(m.createdAt), s: 'done' },
      { b: 'Betting closed', small: formatDate(m.closeTime), s: 'done' },
      { ...cause, s: 'done' },
      { b: 'Refunds open', small: 'Exact stakes, sealed', s: 'now' },
    ];
  } else {
    steps = [
      { b: 'Created', small: formatDate(m.createdAt), s: 'done' },
      {
        b: phase === 'open' || phase === 'closing' ? 'Betting open' : 'Betting closed',
        small: `${phase === 'open' || phase === 'closing' ? 'Until' : 'At'} ${formatClose(m.closeTime).replace(/ [A-Z]{2,5}[+-]?\d*$/, '')}`,
        s: phase === 'open' || phase === 'closing' ? 'now' : 'done',
      },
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
      { b: 'Payouts', small: phase === 'resolved' ? 'Open, claim yours' : 'Claim yours', s: phase === 'resolved' ? 'now' : 'todo' },
    ];
  }
  return (
    <ol className="tl" style={{ '--n': steps.length } as CSSProperties}>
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

/** Resolution text: "<what decides it>. Source: <url>", a bare URL, or free text. A link is shown on community markets only. */
function splitResolution(raw: string): { text?: string; url?: string } {
  const s = raw.trim();
  if (/^https?:\/\/\S+$/i.test(s)) return { url: s };
  const m = /^([\s\S]*?)\s*Source:\s*(https?:\/\/\S+)\s*$/i.exec(s);
  if (m) return { text: m[1].trim() || undefined, url: m[2] };
  return { text: s };
}

function Rules({ m, open, onToggle }: { m: Market; open: boolean; onToggle: (o: boolean) => void }) {
  const params = useParams();
  const p = params.data;
  const community = m.kind === MarketKind.Community;
  const r = splitResolution(m.resolution);
  const summary = r.text ?? 'Resolves by the official result';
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
        <p>{r.text ?? 'Resolves Yes if the official result is Yes, otherwise No.'}</p>
        <p>{BATCH_RULE(p?.minBettors ?? 3, duration(p?.batchWindow ?? 300))}</p>
        {community ? (
          <p className="steel">
            Community market by <span className="mono">{shortAddress(m.creator)}</span>. The creator proposes the outcome
            {p ? ` within ${duration(p.creatorDeadline)} of close` : ''}. Anyone can challenge it
            {p ? ` within ${duration(p.challengeWindow)} by posting ${formatAmount(p.challengeBond)} USDC` : ''}; the Cubra oracle decides challenges, and
            the side it agrees with gets both bonds. If a challenge is never decided, the market can be cancelled with
            refunds (no sooner than {p ? duration(p.resolutionTimeout) : '30 days'} after close) and each bond goes back. Bonds are public and are
            withdrawn from the Resolution page. <Link className="link" to={`/resolve?id=${m.id}`}>Resolution</Link>
          </p>
        ) : (
          <p className="steel">
            Added by the Cubra team. The Cubra oracle (a single team wallet) proposes the result
            {p ? `; anyone can challenge it within ${duration(p.challengeWindow)} by posting ${formatAmount(p.challengeBond)} USDC` : ''}. The oracle
            decides challenges, so it has the final word, and it can close betting early if the answer is out. It can’t see any position.{' '}
            <Link className="link" to={`/resolve?id=${m.id}`}>Resolution</Link>
          </p>
        )}
        {community && r.url && (
          <p className="src">
            <a className="quiet-link" href={r.url} target="_blank" rel="noreferrer noopener" title={r.url}>
              Source
              <Icon name="ext" className="inl" />
            </a>
          </p>
        )}
      </div>
    </details>
  );
}

/** "Your position": sealed until you reveal it. Take back a waiting order, unveil, claim or refund here. */
function PositionCard({ m, now }: { m: Market; now: number }) {
  const me = useMe();
  const pos = usePosition(m.id);
  const has = useHasPosition(m.id);
  const p = pos.data;
  const payout = usePayout(m.id, Boolean(p?.claimed));
  const batch = useBatch(m.id, p && p.pendingBatch > 0 ? p.pendingBatch - 1 : undefined).data;
  const rev = useReveal();
  const claim = useRun();
  const act = useRun();
  const { actions, ready } = useActions();
  if (!me.isConnected || !p || !MARKETS_ADDRESS) return null;
  const pending = p.pendingBatch > 0;
  const hasStake = pending || p.stakeYes !== zeroHash || p.stakeNo !== zeroHash || p.refund !== zeroHash;
  if (!has && !hasStake) return null;

  const contract = MARKETS_ADDRESS;
  const items: Sealed[] = [p.stakeYes, p.stakeNo, p.pendingYes, p.pendingNo, p.sharesYes, p.sharesNo, p.refund]
    .filter((h) => h !== zeroHash)
    .map((handle) => ({ handle, contract }));
  if (p.claimed && payout.data && payout.data.handle !== zeroHash) items.push(payout.data);
  const open = items.length > 0 && items.every((i) => isRevealed(rev.revealed, i.handle));
  const v = (h: Hex) => (pending || h !== zeroHash ? valueOf(rev.revealed, h) : 0n);
  const sum = (a: Hex, b: Hex) => {
    const x = v(a);
    const y = v(b);
    return x !== undefined && y !== undefined ? x + y : undefined;
  };
  // An order in a priced batch is booked into the position on its next action; count it here already.
  const filled = pending && batch?.state === BatchState.Priced ? batch : undefined;
  const yes = sum(p.stakeYes, p.pendingYes);
  const no = sum(p.stakeNo, p.pendingNo);
  const shares = (booked: Hex, order: Hex, price: number) => {
    const s = v(booked);
    const o = filled ? v(order) : 0n;
    return s !== undefined && o !== undefined ? s + (o * 10_000n) / BigInt(price) : undefined;
  };
  const winYes = filled ? shares(p.sharesYes, p.pendingYes, filled.fillPrice) : v(p.sharesYes);
  const winNo = filled ? shares(p.sharesNo, p.pendingNo, 10_000 - filled.fillPrice) : v(p.sharesNo);
  const refund = p.refund === zeroHash ? 0n : valueOf(rev.revealed, p.refund);
  const pay = payout.data ? valueOf(rev.revealed, payout.data.handle) : undefined;
  const resolved = m.state === MarketState.Resolved;
  const voided = m.state === MarketState.Voided;
  const canClaim = (resolved || voided) && !p.claimed;
  const publicSide = p.publicYes || p.publicNo;
  // The keeper claims for every position (claimFor), so it can be paid in before this click lands: then no tx.
  const claimDone = claim.stage === 'done' && !claim.error;
  const alreadyPaid = claimDone && claim.note === ALREADY_PAID;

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

  // A waiting order can be taken back until its batch is closed for pricing (after the close, only a thin one).
  const need = 3;
  const canCancel =
    pending &&
    batch !== undefined &&
    (batch.state === BatchState.Refunded || (batch.state === BatchState.Collecting && (now < m.closeTime || batch.bettors < need)));
  const orderLine = !pending
    ? null
    : batch?.state === BatchState.Collecting
      ? 'Your order is waiting for its batch. It gets the price the whole batch gets.'
      : batch?.state === BatchState.Pricing
        ? 'Your order’s batch is being priced.'
        : filled
          ? `Your order filled: Yes at ${cents(filled.fillPrice)}, No at ${cents(10_000 - filled.fillPrice)}.`
          : batch
            ? 'Your order wasn’t filled. Take it back, or claim it when the market ends.'
            : null;
  const run = (title: string, success: string, fn: Parameters<typeof act.run>[0]) => () =>
    void act.run(fn, { title, success, to: `/market/${m.id}`, toLabel: 'View market' });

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
      {winYes !== undefined && winYes > 0n && <PosRow k="Pays if Yes wins" v={<RevealText text={formatAmount(winYes)} animate />} unit />}
      {winNo !== undefined && winNo > 0n && <PosRow k="Pays if No wins" v={<RevealText text={formatAmount(winNo)} animate />} unit />}
      {refund !== undefined && refund > 0n && <PosRow k="Returned unfilled" v={<RevealText text={formatAmount(refund)} animate />} unit />}
      {p.claimed && (
        <PosRow
          k={voided ? 'Refund' : 'Payout'}
          v={pay !== undefined ? <RevealText text={formatAmount(pay)} animate /> : <Dots label="Paid and sealed. Ready to reveal, only you can." />}
          unit={pay !== undefined}
        />
      )}
      {!p.claimed && orderLine && <p className="t-cap pos-note">{orderLine}</p>}
      {p.claimed && pay === undefined && !claimDone && <p className="t-cap pos-note">Paid to your Cubra balance, sealed. Ready to reveal.</p>}
      {rev.error && <p className="hint">{rev.error}</p>}
      {rev.busy && rev.stage === 'permit' && <p className="hint">{PERMIT_NOTE_FOR(PERMIT_TTL_DAYS)}</p>}

      <div className="pos-claim">
          {canCancel && !canClaim && (
            <button type="button" className="btn btn-ghost block" disabled={act.busy || !ready} onClick={run('Taking back your order', 'Order returned', (on) => actions.cancelOrder(m.id, on))}>
              {act.busy ? busyLabel(act.stage) : 'Take the order back'}
            </button>
          )}
          <p className="t-cap">{REVEAL_NOTE}</p>
          <div className="row2">
            {(
              [
                ['Unveil side', true, false],
                ['Unveil amount', false, true],
              ] as const
            ).map(([label, side, amount]) => (
              <button
                key={label}
                type="button"
                className="btn btn-ghost block"
                disabled={act.busy || !ready}
                onClick={run(label, 'Unveiled', (on) => actions.reveal(m.id, side, amount, on))}
              >
                {label}
              </button>
            ))}
          </div>
          <button type="button" className="btn btn-ghost block" disabled={act.busy || !ready} onClick={run('Unveiling side and amount', 'Unveiled', (on) => actions.reveal(m.id, true, true, on))}>
            Unveil both
          </button>
          {(act.busy || act.error || act.stage === 'done') && <Steps run={act} plan={TX_STEPS} />}
          {act.error && <p className="hint">{act.error}</p>}
      </div>
      {(canClaim || claimDone) && (
        <div className="pos-claim">
          {claimDone ? (
            <OkLine ok title="Paid to your Cubra balance">
              {alreadyPaid ? 'It was claimed for you first, so nothing was sent. ' : 'Sealed. '}
              {pay === undefined ? 'Reveal it above; only you can.' : 'Only you can open it.'}
            </OkLine>
          ) : (
            <>
              <p className="t-cap">
                Not paid yet. {voided ? 'Claim returns your stake to your Cubra balance, sealed.' : 'Claim adds your payout to your Cubra balance, sealed. Only you will see the amount.'}
              </p>
              <button
                type="button"
                className="btn btn-gold block"
                aria-busy={claim.busy || undefined}
                disabled={!ready}
                onClick={
                  claim.busy
                    ? undefined
                    : () =>
                        void claim.run((on) => actions.claim(m.id, on), {
                          title: voided ? 'Your refund' : 'Your payout',
                          success: 'Paid to your Cubra balance',
                          failure: 'The claim didn’t go through',
                          to: `/market/${m.id}`,
                          toLabel: 'View market',
                        })
                }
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
function StatusCard({ m, phase, now, why }: { m: Market; phase: Phase; now: number; why: VoidReason | null }) {
  const { actions, ready } = useActions();
  const params = useParams();
  const dl = useDeadlines(m.id);
  const r = useRun();
  const community = m.kind === MarketKind.Community;
  const d = dl.data;
  const go = (title: string, success: string, fn: Parameters<typeof r.run>[0]) => () =>
    void r.run(fn, { title, success, to: `/market/${m.id}`, toLabel: 'View market' });
  const windowOver = phase === 'proposed' && Boolean(d && d.challengeUntil > 0 && now > d.challengeUntil);
  // voidableAfter is the resolution timeout in Awaiting and Challenged, and 0 elsewhere.
  const timedOut = (phase === 'awaiting' || phase === 'challenged') && Boolean(d && d.voidableAfter > 0 && now > d.voidableAfter);
  const pr = params.data;
  const refundsNote = 'Anyone can now cancel it: everyone gets their exact stake back, sealed.';

  let title: string;
  let line: ReactNode;
  let action: { label: string; run: () => void } | null = null;
  let link: { to: string; label: string } | null = null;
  switch (phase) {
    case 'awaiting':
      title = 'Waiting for the outcome';
      line = timedOut
        ? `No outcome came within ${pr ? duration(pr.resolutionTimeout) : '30 days'} of close. ${refundsNote}`
        : community
          ? `The creator proposes the outcome${d?.proposeBy ? ` by ${formatClose(d.proposeBy)}` : ''}.`
          : 'The Cubra oracle (a single team wallet) posts the result. It can’t see any position.';
      if (community) link = { to: `/resolve?id=${m.id}`, label: 'Open resolution' };
      break;
    case 'proposed':
      title = 'Outcome proposed';
      line = (
        <>
          {community ? (
            <>
              The creator{' '}
              <span className="who-in">
                <Identicon address={m.creator} size={16} />
                <span className="mono">{shortAddress(m.creator)}</span>
              </span>
            </>
          ) : (
            'The oracle'
          )}{' '}
          proposed <Word yes={m.outcome} />.{' '}
          {d?.challengeUntil && now < d.challengeUntil ? `Anyone can challenge for ${countdown(d.challengeUntil, now)} more.` : 'The challenge window is over.'}
        </>
      );
      link = { to: `/resolve?id=${m.id}`, label: 'Open resolution' };
      break;
    case 'challenged':
      title = 'Challenged';
      line = timedOut
        ? `The challenge wasn’t decided in time. ${refundsNote} Each bond goes back to whoever posted it.`
        : `The Cubra oracle decides the outcome. The loser of the dispute loses its bond.${d?.voidableAfter ? ` If it isn’t decided by ${formatClose(d.voidableAfter)}, the market can be cancelled with refunds and each bond goes back to whoever posted it.` : ''}`;
      link = { to: `/resolve?id=${m.id}`, label: 'Open resolution' };
      break;
    case 'resolved':
      title = 'Payouts open';
      line = (
        <>
          Resolved <Word yes={m.outcome} />. Each winning share pays 1 cUSDC, sealed, to the bettor’s Cubra balance. The keeper pays everyone; you can
          also claim your own.
        </>
      );
      break;
    case 'voided':
      title = why ? 'No outcome in time, refunds' : 'Cancelled, refunds open';
      line = `${voidLine(why, pr)} Everyone gets their stake back, sealed.`;
      break;
    default:
      title = '';
      line = '';
  }
  if (windowOver) action = { label: 'Finalize the outcome', run: go('Finalizing the outcome', 'Outcome finalized', (on) => actions.finalize(m.id, on)) };
  // The keeper does this too; finalize() voids a timed-out market, so every bettor can take their stake back.
  if (timedOut) action = { label: 'Cancel with refunds', run: go('Cancelling with refunds', 'Cancelled, refunds open', (on) => actions.finalize(m.id, on)) };

  return (
    <div className="ticket status">
      <div className="th">
        <h2 className="t-h">{title}</h2>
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
