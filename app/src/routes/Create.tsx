/** Create a community market: one column, a public bond, a live preview of the card. */
import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { MarketCard } from '../components/MarketCard';
import { WhoTag } from '../components/Sealed';
import { NotDeployed } from '../components/States';
import { OkLine, Steps } from '../components/Steps';
import { CONTRACTS_READY, ON_CHAIN } from '../config/mode';
import { useActions } from '../data/actionsContext';
import { useBalances, useMe, useParams, useRun } from '../data/hooks';
import { openConnect } from '../data/ui';
import { MarketKind, MarketState, type Market } from '../data/types';
import { CATEGORIES } from '../lib/categories';
import { duration, formatAmount, formatClose } from '../lib/format';
import { BONDS_PUBLIC } from '../lib/privacy';
import { busyLabel } from '../lib/stages';
import { chainNow, useNow } from '../lib/time';

const PLAN = [
  { stage: 'approve', label: 'Approve the bond in your wallet', done: 'Bond approved' },
  { stage: 'wallet', label: 'Confirm in your wallet', done: 'Confirmed in your wallet' },
  { stage: 'confirming', label: `Recorded on ${ON_CHAIN}` },
] as const;

/** `datetime-local` value for a unix time, in this browser's zone. */
function localValue(unix: number) {
  const d = new Date(unix * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export default function CreatePage() {
  const me = useMe();
  const params = useParams();
  const bal = useBalances();
  const { actions, ready } = useActions();
  const run = useRun();
  const now = useNow();
  const uid = useId();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string>('');
  const [close, setClose] = useState(() => localValue(Math.ceil((chainNow() + 7 * 86400) / 3600) * 3600));
  const [criteria, setCriteria] = useState('');
  const [touched, setTouched] = useState(false);

  const p = params.data;
  const bond = p?.creatorBond ?? 0n;
  // The creator also backs their market's odds: it pays winners if the bets are one-sided.
  const liquidity = p?.marketLiquidity ?? 0n;
  const closeTime = close ? Math.floor(new Date(close).getTime() / 1000) : 0;
  const usdc = bal.data?.usdc;
  const errors = {
    q: q.trim().length < 10 ? 'Write the question in full, as a yes or no question.' : !q.trim().endsWith('?') ? 'End the question with a question mark.' : undefined,
    cat: cat ? undefined : 'Pick a category.',
    close: !closeTime
      ? 'Pick a close date and time.'
      : closeTime < now + 3600
        ? 'Close at least one hour from now.'
        : closeTime > now + 365 * 86400 - 600
          ? 'Close within a year from now.'
          : undefined,
    criteria: criteria.trim().length < 12 ? 'Say exactly what decides Yes, and the source you’ll use.' : undefined,
  };
  const valid = Object.values(errors).every((e) => !e);
  const shortBond = usdc !== undefined && usdc < bond + liquidity;
  const done = run.stage === 'done' && !run.error && !run.busy;

  const preview: Market = {
    id: -1n,
    kind: MarketKind.Community,
    state: MarketState.Open,
    question: q.trim() || 'Your question appears here?',
    category: cat || 'Community',
    resolution: criteria,
    creator: me.address ?? '0x0000000000000000000000000000000000000000',
    createdAt: now,
    closeTime: closeTime || now + 7 * 86400,
    proposedAt: 0,
    outcome: false,
    price: 5_000,
    batches: 0,
    pricing: false,
  };

  const submit = () => {
    setTouched(true);
    if (!valid || shortBond) return;
    void run.run((on) => actions.createCommunity(q.trim(), cat, closeTime, criteria.trim(), on), {
      title: 'Your new market',
      success: 'Market created',
      failure: 'The market wasn’t created',
      to: '/markets?tab=community',
      toLabel: 'View community markets',
    });
  };
  const err = (k: keyof typeof errors) =>
    touched && errors[k] ? (
      <p className="field-err" id={`${uid}-${k}-e`}>
        <span className="bang" aria-hidden="true">
          !
        </span>
        {errors[k]}
      </p>
    ) : null;

  return (
    <div className="wrap pb">
      <div className="create">
        <div className="ph">
          <div>
            <h1 className="d-l">Create a market</h1>
            <p className="ph-sub">Community markets settle by their creator, with a public challenge window.</p>
          </div>
        </div>
        {!CONTRACTS_READY && <NotDeployed />}

        {done ? (
          <div className="panel cr-done">
            <OkLine ok title="Market created">
              It’s open for sealed positions now. Propose the outcome after it closes.
            </OkLine>
            <div className="row2">
              <Link className="btn btn-ghost" to="/markets?tab=community">
                See community markets
              </Link>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  run.reset();
                  setQ('');
                  setCriteria('');
                  setTouched(false);
                }}
              >
                Create another
              </button>
            </div>
          </div>
        ) : (
          <form
            className="panel cform"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <div className="fld">
              <label htmlFor={`${uid}-q`}>Question</label>
              <input
                id={`${uid}-q`}
                className="inp"
                maxLength={140}
                placeholder="Will … by 31 Jan?"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                aria-invalid={(touched && Boolean(errors.q)) || undefined}
                aria-describedby={`${uid}-q-e`}
              />
              <small className="cnt">{q.length}/140</small>
              {err('q')}
            </div>
            <div className="fld two">
              <div>
                <label htmlFor={`${uid}-c`}>Category</label>
                <select id={`${uid}-c`} className="select inp" value={cat} onChange={(e) => setCat(e.target.value)} aria-describedby={`${uid}-cat-e`}>
                  <option value="">Choose</option>
                  {CATEGORIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
                {err('cat')}
              </div>
              <div>
                <label htmlFor={`${uid}-t`}>Betting closes</label>
                <input
                  id={`${uid}-t`}
                  className="inp"
                  type="datetime-local"
                  value={close}
                  min={localValue(now + 3600)}
                  onChange={(e) => setClose(e.target.value)}
                  aria-describedby={`${uid}-close-e`}
                />
                {closeTime > 0 && !errors.close && <small className="cnt">{formatClose(closeTime)}</small>}
                {err('close')}
              </div>
            </div>
            <div className="fld">
              <label htmlFor={`${uid}-r`}>Resolution criteria</label>
              <textarea
                id={`${uid}-r`}
                className="inp"
                rows={3}
                maxLength={400}
                placeholder="Resolves Yes if … according to …"
                value={criteria}
                onChange={(e) => setCriteria(e.target.value)}
                aria-describedby={`${uid}-criteria-e`}
              />
              {err('criteria')}
            </div>

            <div className="bond">
              <div className="r">
                <span>
                  Bond: <b className="num">{p ? formatAmount(bond) : '…'} USDC</b>, public. Returned to you (withdraw it on the Resolution page) if your outcome stands or the market is cancelled. You also put in {p ? formatAmount(liquidity) : '…'} USDC of liquidity, which pays winners; it is returned only if nobody ever bets.
                </span>
                <WhoTag all>Everyone</WhoTag>
              </div>
              <p>
                You propose the outcome{p ? ` within ${duration(p.creatorDeadline)} of close` : ''}. Anyone can challenge it
                {p ? ` within ${duration(p.challengeWindow)} by posting ${formatAmount(p.challengeBond)} USDC` : ''}; the Cubra oracle decides
                challenges, and the side it agrees with gets both bonds. If a challenge is still undecided {p ? duration(p.resolutionTimeout) : '30 days'} after
                close, the market can be cancelled with refunds and each bond goes back. Miss your deadline, and the Cubra oracle can post the outcome and
                keep your bond. {BONDS_PUBLIC}
              </p>
            </div>

            {shortBond && (
              <p className="hint warn">
                You need {formatAmount(bond + liquidity)} USDC in your wallet: the bond and the market’s liquidity.{' '}
                <Link className="link" to="/money#get">
                  Get test USDC
                </Link>
              </p>
            )}
            {run.error && (
              <OkLine ok={false} title={run.declined ? 'You declined in your wallet' : 'The market wasn’t created'}>
                {run.declined ? 'Nothing was sent.' : run.error}
              </OkLine>
            )}
            {me.isConnected ? (
              <button type="submit" className="btn btn-gold lg block" disabled={!ready || shortBond} aria-busy={run.busy || undefined}>
                {run.busy ? busyLabel(run.stage) : 'Create market'}
              </button>
            ) : (
              <button type="button" className="btn btn-gold lg block" onClick={openConnect}>
                Connect wallet
              </button>
            )}
            {(run.busy || run.error) && <Steps run={run} plan={PLAN} />}
          </form>
        )}

        <section className="preview" aria-label="Preview">
          <h2 className="t-cap">How it will appear</h2>
          <div className="pv" inert>
            <MarketCard m={preview} now={now} mine={false} />
          </div>
        </section>
      </div>
    </div>
  );
}
