/** The real steps of an action, shown as they happen. The eclipse ring fills along its path; it never spins. */
import type { ReactNode } from 'react';
import type { Hex } from 'viem';
import { explorerTx } from '../config/mode';
import type { RunState } from '../data/hooks';
import type { Stage } from '../data/types';
import { shortHandle } from '../lib/format';
import { STAGE_LABEL } from '../lib/stages';
import { Icon } from './Icon';

export function EclProg() {
  return (
    <svg className="ecl-prog" viewBox="0 0 18 18" aria-hidden="true">
      <circle className="bg" cx="9" cy="9" r="7" />
      <circle className="fg" cx="9" cy="9" r="7" />
    </svg>
  );
}

export function StepIcon({ state }: { state: 'done' | 'now' | 'todo' | 'err' }) {
  return (
    <span className="st-ic">
      {state === 'done' ? (
        <span className="ok">
          <Icon name="check" />
        </span>
      ) : state === 'now' ? (
        <EclProg />
      ) : state === 'err' ? (
        <span className="err">!</span>
      ) : (
        <span className="ring" />
      )}
    </span>
  );
}

export interface StepDef {
  stage: Stage;
  /** Label while pending or running. */
  label: string;
  /** Label once done (defaults to `label`). */
  done?: string;
}

const secs = (ms: number) => `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;

/**
 * `plan` lists the steps this action normally takes, so the user sees the honest path before it starts.
 * Steps the SDK reports that are not in the plan (a permit signature, a USDC approval) are inserted as they happen.
 */
export function Steps({ run, plan }: { run: RunState; plan: readonly StepDef[] }) {
  const order: StepDef[] = [...plan];
  for (const s of run.stages) {
    if (s === 'done' || order.some((p) => p.stage === s)) continue;
    const firstTodo = order.findIndex((p) => !run.stages.includes(p.stage));
    order.splice(firstTodo === -1 ? order.length : firstTodo, 0, { stage: s, label: STAGE_LABEL[s] });
  }
  const finished = run.stage === 'done' && !run.error;
  const starts = order.map((p) => run.at[p.stage]);
  return (
    <div className="steps" role="status" aria-live="polite">
      {order.map((p, i) => {
        const reached = run.stages.includes(p.stage);
        const isNow = run.busy && run.stage === p.stage;
        const failed = Boolean(run.error) && run.stage === p.stage;
        const done = !isNow && !failed && (finished || (reached && run.stages.indexOf(p.stage) < run.stages.length - 1));
        const state = failed ? 'err' : isNow ? 'now' : done ? 'done' : 'todo';
        const start = starts[i];
        const end = starts.slice(i + 1).find((x) => x !== undefined) ?? run.at.done;
        const showTx = p.stage === 'confirming' && run.txHash;
        return (
          <div key={p.stage} className={`step ${state === 'done' ? 'done' : state === 'now' || state === 'err' ? 'now' : ''}`}>
            <StepIcon state={state} />
            <span>{done ? (p.done ?? p.label) : p.label}</span>
            {showTx ? <TxLink hash={run.txHash as Hex} /> : <span className="t2">{done && start && end ? secs(end - start) : ''}</span>}
          </div>
        );
      })}
    </div>
  );
}

export function TxLink({ hash }: { hash: Hex }) {
  const url = explorerTx(hash);
  if (!url)
    return (
      <span className="t2 mono" title={hash}>
        {shortHandle(hash)}
      </span>
    );
  return (
    <a className="t2 mono txl" href={url} target="_blank" rel="noreferrer" title="View on BscScan">
      {shortHandle(hash)}
      <Icon name="ext" />
    </a>
  );
}

/** One-line outcome: a done check or an outline "!" with a title and a line under it. */
export function OkLine({ ok, title, children }: { ok: boolean; title: string; children?: ReactNode }) {
  return (
    <div className="okline" role={ok ? 'status' : 'alert'}>
      <StepIcon state={ok ? 'done' : 'err'} />
      <div>
        <b>{title}</b>
        {children && <small>{children}</small>}
      </div>
    </div>
  );
}
