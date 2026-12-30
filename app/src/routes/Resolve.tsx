/**
 * Resolution: every market waiting for an outcome, with what each party can do now. Bonds are public USDC.
 * Creators propose community outcomes; anyone can challenge within the window; the Cubra oracle decides challenges
 * and posts imported outcomes (Team tools).
 */
import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BondCredit } from '../components/BondCredit';
import { Icon } from '../components/Icon';
import { MarketLogo } from '../components/MarketLogo';
import { Identicon } from '../components/Identicon';
import { WhoTag } from '../components/Sealed';
import { Empty, ErrorState, NotDeployed } from '../components/States';
import { OkLine, Steps } from '../components/Steps';
import { CONTRACTS_READY, ON_CHAIN } from '../config/mode';
import { useActions } from '../data/actionsContext';
import { phaseOf, useDeadlines, useMarkets, useMe, useParams, useRun, type Phase } from '../data/hooks';
import { MarketKind, type Market } from '../data/types';
import { isRetired } from '../lib/retired';
import { duration, formatAmount, formatClose, shortAddress } from '../lib/format';
import { BONDS_PUBLIC } from '../lib/privacy';
import { busyLabel, TX_STEPS } from '../lib/stages';
import { countdown, useNow } from '../lib/time';

const ACTIVE: Phase[] = ['awaiting', 'proposed', 'challenged'];
const BOND_PLAN = [
  { stage: 'approve', label: 'Approve the bond in your wallet', done: 'Bond approved' },
  { stage: 'wallet', label: 'Confirm in your wallet', done: 'Confirmed in your wallet' },
  { stage: 'confirming', label: `Recorded on ${ON_CHAIN}` },
] as const;

export default function ResolvePage() {
  const markets = useMarkets();
  const now = useNow();
  const [sp] = useSearchParams();
  const focus = sp.get('id');
  const list = (markets.data ?? [])
    .filter((m) => !isRetired(m) || String(m.id) === focus)
    .filter((m) => ACTIVE.includes(phaseOf(m, now)) || (focus !== null && String(m.id) === focus))
    .sort((a, b) => (String(a.id) === focus ? -1 : String(b.id) === focus ? 1 : a.closeTime - b.closeTime));
  const community = list.filter((m) => m.kind === MarketKind.Community);
  const imported = list.filter((m) => m.kind === MarketKind.Imported);

  return (
    <div className="wrap pb">
      <div className="ph">
        <div>
          <h1 className="d-l">Resolution</h1>
          <p className="ph-sub">Outcomes are public. Positions, pools and payouts stay sealed through all of it.</p>
        </div>
      </div>
      {!CONTRACTS_READY && <NotDeployed />}
      {markets.isError && <ErrorState error={markets.error} retry={() => void markets.refetch()} />}
      <p className="hint rs-note">
        <Icon name="info" />
        {BONDS_PUBLIC} The creator (community) or the oracle (imported) proposes; anyone can challenge within the window; the oracle decides challenges and has the final word.
      </p>
      <BondCredit />

      {/* CRITIQUE-01 m9: with nothing waiting, one empty state and no section headers. */}
      {!markets.isLoading && list.length === 0 ? (
        <Empty
          title="Nothing to resolve"
          action={
            <Link className="btn btn-ghost" to="/markets">
              Browse markets
            </Link>
          }
        >
          Markets show here once they close.
        </Empty>
      ) : (
        <>
          <h2 className="t-h sect">Community markets</h2>
          {community.length ? (
            <div className="rs-list">
              {community.map((m) => (
                <ResolveRow key={String(m.id)} m={m} now={now} focus={String(m.id) === focus} />
              ))}
            </div>
          ) : (
            !markets.isLoading && <p className="steel rs-empty">No community market is waiting for an outcome.</p>
          )}

          <h2 className="t-h sect">Imported markets</h2>
          {imported.length ? (
            <div className="rs-list">
              {imported.map((m) => (
                <ResolveRow key={String(m.id)} m={m} now={now} focus={String(m.id) === focus} />
              ))}
            </div>
          ) : (
            !markets.isLoading && <p className="steel rs-empty">No imported market is waiting for the oracle.</p>
          )}
        </>
      )}
    </div>
  );
}

function ResolveRow({ m, now, focus }: { m: Market; now: number; focus: boolean }) {
  const me = useMe();
  const params = useParams();
  const dl = useDeadlines(m.id);
  const { actions, ready } = useActions();
  const run = useRun();
  const phase = phaseOf(m, now);
  const p = params.data;
  const d = dl.data;
  const mine = me.address?.toLowerCase() === m.creator.toLowerCase();
  const community = m.kind === MarketKind.Community;
  const go = (f: Parameters<typeof run.run>[0]) =>
    void run.run(f, { title: 'Your resolution step', success: 'Resolution step recorded', to: `/resolve?id=${m.id}`, toLabel: 'Open resolution' });
  const ok = run.stage === 'done' && !run.error && !run.busy;

  let line: ReactNode;
  const acts: { label: string; f: Parameters<typeof run.run>[0]; bond?: boolean }[] = [];
  // voidableAfter is the resolution timeout here (Awaiting, Challenged); it is 0 while Proposed, so not read then.
  const timedOut = (phase === 'awaiting' || phase === 'challenged') && Boolean(d && d.voidableAfter > 0 && now > d.voidableAfter);
  const limit = p ? duration(p.resolutionTimeout) : '30 days';
  if (timedOut) {
    line =
      phase === 'challenged'
        ? 'The challenge wasn’t decided in time. Anyone can cancel the market: everyone gets their exact stake back, and each bond goes back to whoever posted it.'
        : `No outcome came within ${limit} of close. Anyone can cancel the market: everyone gets their exact stake back.`;
    acts.push({ label: 'Cancel with refunds', f: (on) => actions.finalize(m.id, on) });
  } else if (phase === 'awaiting') {
    if (community) {
      const overdue = d?.proposeBy && now > d.proposeBy;
      line = overdue
        ? `The creator missed the deadline (${formatClose(d.proposeBy)}). The Cubra oracle can post the outcome.`
        : `Waiting for the creator to propose${d?.proposeBy ? `, ${countdown(d.proposeBy, now)} left` : ''}.`;
      if (mine && !overdue) {
        acts.push({ label: 'Propose Yes', f: (on) => actions.proposeOutcome(m.id, true, on) });
        acts.push({ label: 'Propose No', f: (on) => actions.proposeOutcome(m.id, false, on) });
      }
    } else line = 'Waiting for the Cubra oracle to propose the result.';
  } else if (phase === 'proposed') {
    const open = d?.challengeUntil ? now < d.challengeUntil : true;
    line = (
      <>
        Proposed <b className={m.outcome ? 'y' : 'n'}>{m.outcome ? 'Yes' : 'No'}</b>.{' '}
        {open ? `Challenge window ends ${d?.challengeUntil ? `${formatClose(d.challengeUntil)} (${countdown(d.challengeUntil, now)} left)` : 'soon'}.` : 'The challenge window is over; anyone can finalize.'}
      </>
    );
    if (p && open && !(community && mine) && me.isConnected)
      acts.push({ label: `Challenge for ${formatAmount(p.challengeBond)} USDC`, f: (on) => actions.challenge(m.id, on), bond: true });
    if (!open) acts.push({ label: 'Finalize the outcome', f: (on) => actions.finalize(m.id, on) });
  } else if (phase === 'challenged') {
    line = `Challenged. The Cubra oracle decides; the side that loses the dispute loses its bond.${
      d?.voidableAfter ? ` Not decided by ${formatClose(d.voidableAfter)}: the market can be cancelled with refunds, and each bond goes back to whoever posted it.` : ''
    }`;
  } else {
    line = 'Not waiting for an outcome.';
  }

  return (
    <article className={focus ? 'rs-row focus' : 'rs-row'}>
      <MarketLogo m={m} size={40} />
      <div className="rs-b">
        <Link className="q" to={`/market/${m.id}`}>
          {m.question}
        </Link>
        <p className="rs-meta">
          {community ? (
            <>
              <Identicon address={m.creator} /> Creator <span className="mono">{shortAddress(m.creator)}</span>
              {mine && <span className="tag">You</span>}
            </>
          ) : (
            'Imported, settles by oracle'
          )}
          <i className="sep" /> Closed {formatClose(m.closeTime)}
        </p>
        <p className="rs-line">{line}</p>
        {ok && <OkLine ok title="Recorded">The new state is public on-chain.</OkLine>}
        {(run.busy || run.error) && <Steps run={run} plan={acts.find((a) => a.bond) ? BOND_PLAN : TX_STEPS} />}
        {run.error && <p className="hint">{run.error}</p>}
      </div>
      {acts.length > 0 && !ok && (
        <div className="rs-acts">
          {acts.map((a) => (
            <button key={a.label} type="button" className="btn btn-ghost sm" disabled={!ready || run.busy} onClick={() => go(a.f)}>
              {run.busy ? busyLabel(run.stage) : a.label}
            </button>
          ))}
          {acts.some((a) => a.bond) && <WhoTag all>Bond public</WhoTag>}
        </div>
      )}
    </article>
  );
}
