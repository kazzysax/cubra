/**
 * Team tools: for the admin and oracle wallets. Plain and dense. Nothing here can read a stake,
 * a side, a pool or a payout: every action is a public call on public state.
 */
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Empty, NotDeployed } from '../components/States';
import { OkLine, Steps } from '../components/Steps';
import { CONTRACTS_READY } from '../config/mode';
import { useActions } from '../data/actionsContext';
import { phaseOf, useDeadlines, useMarkets, useMe, useParams, useRun, type Phase } from '../data/hooks';
import { MarketKind, type Market, type OnStage } from '../data/types';
import { CATEGORIES } from '../lib/categories';
import { formatClose, shortAddress } from '../lib/format';
import { busyLabel, TX_STEPS } from '../lib/stages';
import { chainNow, useNow } from '../lib/time';

export default function TeamPage() {
  const me = useMe();
  const params = useParams();
  const markets = useMarkets();
  const now = useNow();
  const p = params.data;
  const a = me.address?.toLowerCase();
  const isAdmin = Boolean(a && p && a === p.admin.toLowerCase());
  const isOracle = Boolean(a && p && a === p.oracle.toLowerCase());

  if (!isAdmin && !isOracle) {
    return (
      <div className="wrap pb">
        <div className="ph">
          <div>
            <h1 className="d-l">Team tools</h1>
          </div>
        </div>
        <Empty
          title="For the Cubra team wallets"
          action={
            <Link className="btn btn-ghost" to="/verify">
              Verify the contracts
            </Link>
          }
        >
          Connect the admin or oracle wallet to use these tools. The public steps (settlement, cancelling a timed-out market) run from each market page, for anyone.
        </Empty>
      </div>
    );
  }

  const all = markets.data ?? [];
  const by = (ph: Phase[]) => all.filter((m) => ph.includes(phaseOf(m, now)));
  const importedAwaiting = by(['awaiting']).filter((m) => m.kind === MarketKind.Imported);
  const communityAwaiting = by(['awaiting']).filter((m) => m.kind === MarketKind.Community);
  const challenged = by(['challenged']);
  const keeper = by(['resolved', 'settling']);

  return (
    <div className="wrap pb team">
      <div className="ph">
        <div>
          <h1 className="d-l">Team tools</h1>
          <p className="ph-sub">
            Connected as {[isAdmin && 'admin', isOracle && 'oracle'].filter(Boolean).join(' and ')} <span className="mono">{shortAddress(me.address)}</span>.
            Every action here is a public call; none of it can read a sealed value.
          </p>
        </div>
      </div>
      {!CONTRACTS_READY && <NotDeployed />}

      {isOracle && (
        <Panel title="Close betting early" sub="Oracle. Use it the moment an answer is known, before anyone can bet on it.">
          {by(['open', 'closing']).length ? (
            by(['open', 'closing']).map((m) => (
              <Row key={String(m.id)} m={m} sub={`Closes ${formatClose(m.closeTime)}`}>
                {(go, a) => (
                  <button type="button" className="btn btn-ghost sm" onClick={() => go((on) => a.closeNow(m.id, on))}>
                    Close betting now
                  </button>
                )}
              </Row>
            ))
          ) : (
            <p className="steel">No market is open.</p>
          )}
        </Panel>
      )}

      {isOracle && (
        <Panel title="Propose imported outcomes" sub="Oracle. After close; final after the challenge window, unless challenged.">
          {importedAwaiting.length ? (
            importedAwaiting.map((m) => (
              <Row key={String(m.id)} m={m} sub={`Closed ${formatClose(m.closeTime)}`}>
                {(go, a) => (
                  <>
                    <button type="button" className="btn btn-ghost sm" onClick={() => go((on) => a.resolve(m.id, true, on))}>
                      Propose Yes
                    </button>
                    <button type="button" className="btn btn-ghost sm" onClick={() => go((on) => a.resolve(m.id, false, on))}>
                      Propose No
                    </button>
                  </>
                )}
              </Row>
            ))
          ) : (
            <p className="steel">Nothing waiting for the oracle.</p>
          )}
        </Panel>
      )}

      {(isAdmin || isOracle) && (
        <Panel title="Decide challenges and overdue outcomes" sub="Cubra oracle. The loser of a dispute loses its bond.">
          {challenged.length + communityAwaiting.length ? (
            <>
              {challenged.map((m) => (
                <Row key={String(m.id)} m={m} sub={<>Challenged. Proposed {m.outcome ? 'Yes' : 'No'}.</>}>
                  {(go, a) => (
                    <>
                      <button type="button" className="btn btn-ghost sm" onClick={() => go((on) => a.decideChallenge(m.id, true, on))}>
                        Decide Yes
                      </button>
                      <button type="button" className="btn btn-ghost sm" onClick={() => go((on) => a.decideChallenge(m.id, false, on))}>
                        Decide No
                      </button>
                    </>
                  )}
                </Row>
              ))}
              {communityAwaiting.map((m) => (
                <OverdueRow key={String(m.id)} m={m} now={now} />
              ))}
            </>
          ) : (
            <p className="steel">No challenges and no overdue community markets.</p>
          )}
        </Panel>
      )}

      {isAdmin && <CreateImported />}

      <Panel title="Keeper steps" sub="Public. Anyone can run these; they reveal nothing.">
        {keeper.length ? (
          keeper.map((m) => <KeeperRow key={String(m.id)} m={m} now={now} steps={p?.settleStepsPerTx || 16} />)
        ) : (
          <p className="steel">No market needs a keeper step.</p>
        )}
      </Panel>
    </div>
  );
}

type Actions = ReturnType<typeof useActions>['actions'];
type Go = (f: (on: OnStage) => Promise<void>) => void;

function Panel({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return (
    <section className="panel tpanel">
      <header>
        <h2 className="t-h">{title}</h2>
        <small>{sub}</small>
      </header>
      <div className="tp-b">{children}</div>
    </section>
  );
}

function Row({ m, sub, children }: { m: Market; sub: ReactNode; children: (go: Go, a: Actions) => ReactNode }) {
  const run = useRun();
  const { actions, ready } = useActions();
  const ok = run.stage === 'done' && !run.error && !run.busy;
  return (
    <div className="trow">
      <div className="tr-b">
        <Link className="q" to={`/market/${m.id}`}>
          <span className="mono">#{String(m.id)}</span> {m.question}
        </Link>
        <small>{sub}</small>
        {(run.busy || run.error) && <Steps run={run} plan={TX_STEPS} />}
        {run.error && <p className="hint">{run.error}</p>}
      </div>
      <div className="tr-a">
        {ok ? (
          <OkLine ok title="Recorded" />
        ) : run.busy ? (
          <span className="steel">{busyLabel(run.stage)}</span>
        ) : (
          <fieldset disabled={!ready} className="tr-btns">
            {children((f) => void run.run(f, { title: 'Team action', success: 'Team action recorded', to: '/team', toLabel: 'Open Team tools' }), actions)}
          </fieldset>
        )}
      </div>
    </div>
  );
}

function OverdueRow({ m, now }: { m: Market; now: number }) {
  const dl = useDeadlines(m.id);
  const by = dl.data?.proposeBy ?? 0;
  if (!by || now <= by) return null;
  return (
    <Row m={m} sub={`The creator missed the deadline, ${formatClose(by)}.`}>
      {(go, a) => (
        <>
          <button type="button" className="btn btn-ghost sm" onClick={() => go((on) => a.resolveOverdue(m.id, true, on))}>
            Resolve Yes
          </button>
          <button type="button" className="btn btn-ghost sm" onClick={() => go((on) => a.resolveOverdue(m.id, false, on))}>
            Resolve No
          </button>
        </>
      )}
    </Row>
  );
}

function KeeperRow({ m, now, steps }: { m: Market; now: number; steps: number }) {
  const phase = phaseOf(m, now);
  const settling = phase === 'resolved' || phase === 'settling';
  const dl = useDeadlines(m.id, settling);
  // H-01: past the settlement timeout, finalize cancels the market with exact refunds (the keeper service does this too).
  const timedOut = settling && Boolean(dl.data && dl.data.voidableAfter > 0 && now > dl.data.voidableAfter);
  const label = timedOut ? 'Cancel with refunds' : `Run settlement steps (${m.settleDone} of ${m.settleTotal})`;
  return (
    <Row
      m={m}
      sub={
        timedOut ? `Resolved ${m.outcome ? 'Yes' : 'No'}. Settlement didn’t finish in time.` : `Resolved ${m.outcome ? 'Yes' : 'No'}. Settlement.`
      }
    >
      {(go, a) => (
        <button
          type="button"
          className="btn btn-ghost sm"
          onClick={() =>
            go((on) => (timedOut ? a.finalize(m.id, on) : a.settleStep(m.id, steps, on)))
          }
        >
          {label}
        </button>
      )}
    </Row>
  );
}

function CreateImported() {
  const { actions, ready } = useActions();
  const run = useRun();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string>(CATEGORIES[0]);
  const [close, setClose] = useState('');
  const [src, setSrc] = useState('');
  const closeTime = close ? Math.floor(new Date(close).getTime() / 1000) : 0;
  const valid = q.trim().endsWith('?') && q.trim().length >= 10 && closeTime > chainNow() + 600 && src.trim().length > 3;
  const ok = run.stage === 'done' && !run.error && !run.busy;
  return (
    <section className="panel tpanel">
      <header>
        <h2 className="t-h">Import a market</h2>
        <small>Admin. The question is copied from a public market; the oracle posts its result.</small>
      </header>
      <form
        className="tp-b tform"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid)
            void run.run((on) => actions.createImported(q.trim(), cat, closeTime, src.trim(), on), {
              title: 'Importing a market',
              success: 'Market imported',
              to: '/markets',
              toLabel: 'Browse markets',
            });
        }}
      >
        <label>
          Question
          <input className="inp" value={q} maxLength={140} onChange={(e) => setQ(e.target.value)} placeholder="Will … ?" />
        </label>
        <label>
          Category
          <select className="select inp" value={cat} onChange={(e) => setCat(e.target.value)}>
            {CATEGORIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>
          Betting closes
          <input className="inp" type="datetime-local" value={close} onChange={(e) => setClose(e.target.value)} />
        </label>
        <label className="wide">
          Source market (URL or reference)
          <input className="inp" value={src} onChange={(e) => setSrc(e.target.value)} placeholder="https://…" />
        </label>
        <div className="wide tf-a">
          <button type="submit" className="btn btn-gold sm" disabled={!valid || !ready || run.busy} aria-busy={run.busy || undefined}>
            {run.busy ? busyLabel(run.stage) : 'Import market'}
          </button>
          {ok && <OkLine ok title="Market imported" />}
          {run.error && <p className="hint">{run.error}</p>}
        </div>
        {(run.busy || run.error) && (
          <div className="wide">
            <Steps run={run} plan={TX_STEPS} />
          </div>
        )}
        <p className="wide hint">
          <Icon name="info" />
          Imported markets carry no bond. The Cubra oracle, a single wallet, is trusted to post outcomes honestly; it can’t see any position.
        </p>
      </form>
    </section>
  );
}
