/**
 * The one toast region (QUALITY_BAR 5.10). It only shows runs whose screen is gone: a bet, deposit or claim the user
 * left mid-way (data/runs.ts). Progress and errors stay until done or dismissed; success leaves after 6 s, paused
 * while hovered or focused. Bottom right on desktop, above the bars on mobile; at most 3, newest on top.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { runs, type OrphanRun } from '../data/runs';
import { busyLabel } from '../lib/stages';
import { Icon } from './Icon';
import { StepIcon, TxLink } from './Steps';

const SUCCESS_MS = 6000;
const EXIT_MS = 180;

export function RunToasts() {
  const all = useSyncExternalStore(runs.subscribe, runs.snapshot);
  // A run without a description only surfaces if it failed; its success needs no toast.
  const shown = all.filter((r) => r.meta || r.error).slice(0, 3);
  return (
    <section className="toasts" aria-label="Notifications">
      {shown.map((r) => (
        <Toast key={r.id} r={r} />
      ))}
    </section>
  );
}

function Toast({ r }: { r: OrphanRun }) {
  const ok = !r.busy && !r.error;
  const [paused, setPaused] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const close = () => {
    setLeaving(true);
    setTimeout(() => runs.dismiss(r.id), EXIT_MS);
  };
  useEffect(() => {
    if (!ok || paused) return;
    const t = setTimeout(() => {
      setLeaving(true);
      setTimeout(() => runs.dismiss(r.id), EXIT_MS);
    }, SUCCESS_MS);
    return () => clearTimeout(t);
  }, [ok, paused, r.id]);

  const title = r.busy
    ? (r.meta?.title ?? 'Still working')
    : r.error
      ? r.declined
        ? 'You declined in your wallet'
        : (r.meta?.failure ?? 'That didn’t go through')
      : (r.meta?.success ?? 'Done');
  return (
    <div
      className={leaving ? 'toast out' : 'toast'}
      role={r.error ? 'alert' : 'status'}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="h">
        <StepIcon state={r.busy ? 'now' : r.error ? 'err' : 'done'} />
        <div className="t">
          <b>{title}</b>
          {r.busy && <small>{busyLabel(r.stage)}</small>}
          {r.error && <small>{r.error}</small>}
        </div>
        {!r.busy && (
          <button type="button" className="x" aria-label="Dismiss" onClick={close}>
            <Icon name="x" />
          </button>
        )}
      </div>
      {!r.busy && (r.meta?.to || (ok && r.txHash)) && (
        <div className="acts">
          {r.meta?.to && (
            <Link className="txtbtn" to={r.meta.to} onClick={close}>
              {r.meta.toLabel ?? 'View'}
            </Link>
          )}
          {ok && r.txHash && <TxLink hash={r.txHash} />}
        </div>
      )}
    </div>
  );
}
