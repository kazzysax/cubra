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
import { MINIMUM_SEALED, MINIMUM_SHORT, PERMIT_NOTE_FOR, REFUNDED_MINIMUM, REFUNDED_MINIMUM_NOTE } from '../lib/privacy';
import { useActions } from '../data/actionsContext';
import {
  MARKETS_ADDRESS,
  bitOf,
  isRevealed,
  isBettable,
  phaseOf,
  useBettorCount,
  useDeadlines,
  useHasPosition,
  useMarket,
  useMe,
  useMinimumMet,
  useParams,
  usePayout,
  usePosition,
  useReveal,
  useRun,
  useVoidReason,
  valueOf,
  type Phase,
} from '../data/hooks';
import { forget } from '../data/session';
import { ALREADY_PAID, MarketKind, MarketState, type Market, type Sealed, type VoidReason } from '../data/types';
import { duration, formatAmount, formatClose, formatDate, shortAddress } from '../lib/format';
import { marketArtSrc } from '../lib/marketArt';
import { MOBILE, useMedia } from '../lib/media';
import { busyLabel, TX_STEPS } from '../lib/stages';
import { countdown, useNow } from '../lib/time';

/** One sentence on why a market was cancelled. `days` are the contract's timeouts, read from its views. */
function voidLine(why: VoidReason | null, p?: { resolutionTimeout: number; settlementTimeout: number }): string {
  const res = p ? duration(p.resolutionTimeout) : '30 days';
  const set = p ? duration(p.settlementTimeout) : '30 days';
  switch (why) {
    case 'resolution':
      return `No outcome came within ${res} of close.`;
    case 'settlement':
      return `The outcome was set, but settlement didn’t finish within ${set}.`;
    case 'timeout':
      return 'No final outcome came in time.';
    default:
      return 'This market was cancelled.';
  }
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

          <SealedVault m={m} phase={phase} why={why} />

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

/** Where a price chart would be: the pool is sealed, for everyone. The copy follows the market's phase. */
function SealedVault({ m, phase, why }: { m: Market; phase: Phase; why: VoidReason | null }) {
  const art = marketArtSrc(m);
  const params = useParams();
  const minBettors = params.data?.minBettors ?? 3;
  const minStake = params.data ? formatAmount(params.data.minStake).replace(/\.00$/, '') : '1';
  let last: string;
  let rule: string | null;
  if (phase === 'open' || phase === 'closing') {
    last = 'Bet what you believe.';
    rule = MINIMUM_SHORT(minBettors, minStake);
  } else if (phase === 'voided') {
    last = why
      ? 'No outcome came in time. Everyone gets their exact stake back. The pools stay sealed.'
      : 'Cancelled. Everyone gets their exact stake back. The pools stay sealed.';
    rule = null;
  } else {
    last = phase === 'settled' ? 'Settled on sealed pools. The pools stay sealed, for good.' : 'Betting is over. The pools stay sealed.';
    rule = MINIMUM_SEALED;
  }
  return (
    <section className="vault fx-host fx-auto" aria-labelledby="vh">
      <div className="vault-art fx-plate" aria-hidden="true">
        <img src={art.src} alt="" decoding="async" width={832} height={468} />
        {art.sealed && <img className="sl" src={art.sealed} alt="" decoding="async" width={832} height={468} />}
      </div>
      <div className="vault-top">
        <div>
          <h2 id="vh">The pool is sealed.</h2>
          <p>Nobody can see the pool sizes or the odds: not the Cubra team, not the oracle, not even after settlement. {last}</p>
          {rule && (
            <p className="minrule">
              <Icon name="info" />
              <span>{rule}</span>
            </p>
          )}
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

function Timeline({ m, phase, why }: { m: Market; phase: Phase; why: VoidReason | null }) {
  const order: Phase[] = ['open', 'closing', 'awaiting', 'proposed', 'challenged', 'resolved', 'settling', 'settled'];
  const at = order.indexOf(phase);
  const st = (from: Phase[], doneAfter: Phase): TlState => (from.includes(phase) ? 'now' : at > order.indexOf(doneAfter) ? 'done' : 'todo');
  const community = m.kind === MarketKind.Community;
  let steps: { b: string; small: ReactNode; s: TlState }[];
  if (phase === 'voided') {
    const cause: { b: string; small: string } =
      why === 'settlement'
        ? { b: 'No outcome in time', small: 'Settlement didn’t finish' }
        : why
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
      {
        b: 'Settlement',
        small: phase === 'settling' ? `Step ${m.settleDone} of ${m.settleTotal}` : 'On sealed pools',
        s: st(['resolved', 'settling'], 'settling'),
      },
      { b: 'Payouts', small: phase === 'settled' ? 'Open, claim yours' : 'Claim yours', s: phase === 'settled' ? 'now' : 'todo' },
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

/** Resolution text: "<what decides it>. Source: <url>" (imported), a bare URL, or free text (community). */
function splitResolution(raw: string): { text?: string; url?: string } {
  const s = raw.trim();
  if (/^https?:\/\/\S+$/i.test(s)) return { url: s };
  const m = /^([\s\S]*?)\s*Source:\s*(https?:\/\/\S+)\s*$/i.exec(s);
  if (m) return { text: m[1].trim() || undefined, url: m[2] };
  return { text: s };
}

/** The site's plain name, lowercase: "https://polymarket.com/event/…" shows as polymarket.com (the full URL is the title). */
const hostOf = (url: string) => {
  try {
    const h = new URL(url).hostname.toLowerCase();
    if (/^[\d.]+$/.test(h) || !h.includes('.')) return h;
    return h.split('.').slice(-2).join('.');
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
          Needs {minBettors} or more bettors on each side, each with at least {minStake} cUSDC. If not, every claim pays back the exact stake, sealed.
          Stakes, pool sizes and bettors per side are never made public, not even whether the market reached its minimum.
        </p>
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
            Imported from a public market. The Cubra oracle (a single team wallet) proposes the result
            {p ? `; anyone can challenge it within ${duration(p.challengeWindow)} by posting ${formatAmount(p.challengeBond)} USDC` : ''}. The oracle
            decides challenges, so it has the final word, and it can close betting early if the answer is out. It can’t see any position.{' '}
            <Link className="link" to={`/resolve?id=${m.id}`}>Resolution</Link>
          </p>
        )}
        {r.url && (
          <p className="src">
            {/* QUALITY_BAR 12 (v1.1): the plain host, lowercase, in Steel, inside the link so a screen reader hears where it goes. */}
            <a className="quiet-link" href={r.url} target="_blank" rel="noreferrer noopener" title={r.url}>
              Source market<span className="steel"> · {hostOf(r.url)}</span>
              <Icon name="ext" className="inl" />
            </a>
            {hostOf(r.url) === 'polymarket.com' && <span className="steel"> Data from Polymarket. Not affiliated.</span>}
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
  // H-02: after a claim in a settled market, only this account may decrypt the sealed "minimum met" bit.
  const metQ = useMinimumMet(m.id, Boolean(p?.claimed) && m.state === MarketState.Settled);
  const rev = useReveal();
  const params = useParams();
  const claim = useRun();
  const { actions, ready } = useActions();
  if (!me.isConnected || !p || !MARKETS_ADDRESS) return null;
  const hasStake = p.stakeYes !== zeroHash || p.stakeNo !== zeroHash;
  if (!has && !hasStake) return null;

  const contract = MARKETS_ADDRESS;
  const items: Sealed[] = [p.stakeYes, p.stakeNo].filter((h) => h !== zeroHash).map((handle) => ({ handle, contract }));
  if (p.claimed && payout.data && payout.data.handle !== zeroHash) items.push(payout.data);
  const met = metQ.data && metQ.data.handle !== zeroHash ? metQ.data : undefined;
  if (p.claimed && met) items.push(met);
  // Reveal everything in one permit and one decryption: wait for the bit's handle before offering Reveal.
  const waitingMet = metQ.isLoading;
  const yes = valueOf(rev.revealed, p.stakeYes);
  const no = valueOf(rev.revealed, p.stakeNo);
  const open = items.length > 0 && items.every((i) => isRevealed(rev.revealed, i.handle));
  const pay = payout.data ? valueOf(rev.revealed, payout.data.handle) : undefined;
  const settled = m.state === MarketState.Settled;
  const voided = m.state === MarketState.Voided;
  // Shown only here, to this account, from its own decryption. Never shown to anyone else.
  const belowMinimum = settled && p.claimed && bitOf(rev.revealed, met?.handle) === false;
  const canClaim = (settled || voided) && !p.claimed;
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
          <button
            type="button"
            className="txtbtn"
            disabled={rev.busy || !ready || waitingMet}
            aria-busy={rev.busy || undefined}
            onClick={() => void rev.reveal(items)}
          >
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
          k={voided || belowMinimum ? 'Refund' : 'Payout'}
          v={pay !== undefined ? <RevealText text={formatAmount(pay)} animate /> : <Dots label="Paid and sealed. Ready to reveal, only you can." />}
          unit={pay !== undefined}
        />
      )}
      {p.claimed && pay === undefined && !claimDone && (
        <p className="t-cap pos-note">Paid to your Cubra balance, sealed. Ready to reveal.</p>
      )}
      {belowMinimum && pay !== undefined && (
        <p className="pos-refund">
          <Icon name="lock" />
          <span>
            <b>{REFUNDED_MINIMUM(params.data?.minBettors ?? 3)}</b> {REFUNDED_MINIMUM_NOTE}
          </span>
        </p>
      )}
      {rev.error && <p className="hint">{rev.error}</p>}
      {rev.busy && rev.stage === 'permit' && (
        <p className="hint">{PERMIT_NOTE_FOR(PERMIT_TTL_DAYS)}</p>
      )}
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
                Not paid yet. {voided ? 'Claim returns your exact stake to your Cubra balance, sealed.' : 'Claim adds your payout to your Cubra balance, sealed. Only you will see the amount.'}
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
  const steps = params.data?.settleStepsPerTx || 16;
  const d = dl.data;
  const go = (title: string, success: string, fn: Parameters<typeof r.run>[0]) => () =>
    void r.run(fn, { title, success, to: `/market/${m.id}`, toLabel: 'View market' });
  const windowOver = phase === 'proposed' && Boolean(d && d.challengeUntil > 0 && now > d.challengeUntil);
  // voidableAfter follows the state: the resolution timeout (Awaiting, Challenged), the settlement timeout
  // (Resolved, Settling), and 0 elsewhere, Proposed included, so it is read only in those four phases.
  const timedOut =
    (phase === 'awaiting' || phase === 'challenged' || phase === 'resolved' || phase === 'settling') && Boolean(d && d.voidableAfter > 0 && now > d.voidableAfter);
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
    case 'settling':
      title = phase === 'resolved' ? 'Resolved' : `Settling, step ${m.settleDone} of ${m.settleTotal}`;
      line = timedOut ? (
        <>
          Resolved <Word yes={m.outcome} />, but settlement didn’t finish within {pr ? duration(pr.settlementTimeout) : '30 days'}. {refundsNote}
        </>
      ) : (
        <>
          Resolved <Word yes={m.outcome} />. Settlement divides on the sealed pools, a few steps per transaction. Anyone can run them; they reveal nothing.
        </>
      );
      action = { label: 'Run settlement steps', run: go('Running settlement steps', 'Settlement steps recorded', (on) => actions.settleStep(m.id, steps, on)) };
      break;
    case 'settled':
      title = 'Payouts open';
      line = (
        <>
          Resolved <Word yes={m.outcome} />. The pools stay sealed, for good. Each bettor is paid to their Cubra balance, sealed: a payout, or their exact
          stake if the market missed its minimum. Only they learn which. The keeper pays everyone; you can also claim your own.
        </>
      );
      break;
    case 'voided':
      title = why ? 'No outcome in time, refunds' : 'Cancelled, refunds open';
      line = `${voidLine(why, pr)} Everyone gets their exact stake back, sealed. The pools stay sealed.`;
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
