/** One step of the Money page: amount, the public line, the real steps of the run. Shared by Phase 1 and Phase 2. */
import { useEffect, useId, useState, type ReactNode } from 'react';
import { MODE } from '../config/mode';
import { isFirstEncryption } from '../config/zamaWorker';
import { useRun } from '../data/hooks';
import type { OnStage } from '../data/types';
import { formatAmount, parseAmount } from '../lib/format';
import { busyLabel } from '../lib/stages';
import { Icon } from './Icon';
import { SEAL_HOLD_MS, SealedTag, SealingText } from './Sealed';
import { OkLine, Steps, type StepDef } from './Steps';

export function MoneyStep({
  n,
  title,
  sub,
  who,
  max,
  maxHint,
  unit,
  label,
  gold,
  plan,
  seal,
  toast,
  done,
  check,
  act,
  ready,
  extra,
  blocked,
}: {
  n: number;
  title: string;
  sub: string;
  who: (amount: bigint | undefined) => ReactNode;
  max: bigint | undefined;
  maxHint?: string;
  unit: string;
  label: string;
  gold?: boolean;
  plan: readonly StepDef[];
  /** Encrypted in the browser like a bet: the amount seals on screen (QUALITY_BAR 8.4). */
  seal?: boolean;
  /** How this run reads in a toast if the user leaves the page mid-way (QUALITY_BAR 5.10). */
  toast: { title: string; success: string; to: string };
  done: string;
  check: (amount: bigint) => string | undefined;
  act: (amount: bigint, on: OnStage) => Promise<unknown>;
  ready: boolean;
  /** Controls shown above the amount (Phase 2 withdrawal: destination and payout mode). */
  extra?: ReactNode;
  /** Why the step can't run yet; disables it. */
  blocked?: string;
}) {
  const id = useId();
  const run = useRun();
  const [text, setText] = useState('');
  const [sent, setSent] = useState<bigint>();
  const amount = parseAmount(text);
  const bad = text !== '' && amount === undefined;
  const warn = bad ? 'Use a number with up to 6 decimals.' : amount ? check(amount) : undefined;
  const ok = run.stage === 'done' && !run.error && !run.busy;
  const [hold, setHold] = useState(false);
  const [loadingEnc, setLoadingEnc] = useState(false);
  useEffect(() => {
    if (!hold) return;
    const t = setTimeout(() => setHold(false), SEAL_HOLD_MS);
    return () => clearTimeout(t);
  }, [hold]);
  const encrypts = plan.some((p) => p.stage === 'encrypting');
  const sealView = Boolean(seal) && sent !== undefined && (run.busy || hold) && !run.error;
  const loading = loadingEnc && run.stage === 'encrypting';
  const steps = loading ? plan.map((p) => (p.stage === 'encrypting' ? { ...p, label: 'Loading encryption, once per browser' } : p)) : plan;
  const go = () => {
    if (!amount) return;
    setSent(amount);
    setLoadingEnc(encrypts && MODE === 'testnet' && isFirstEncryption());
    if (seal) {
      setHold(true);
    }
    void run.run((on) => act(amount, on), { ...toast, failure: 'That didn’t go through', toLabel: 'Open Money' }).then((fine) => fine && setText(''));
  };
  return (
    <div className="mstep">
      <div className="mstep-h">
        <span className="n" aria-hidden="true">
          {n}
        </span>
        <div>
          <h3>{title}</h3>
          <p>{sub}</p>
        </div>
      </div>
      <div className="mstep-b">
        {extra}
        <div className="mrow">
          <label className="sr" htmlFor={id}>
            {title}, amount in {unit}
          </label>
          {sealView && sent !== undefined ? (
            <div className="min sealing-on" aria-label={`${title}: amount sealed in this browser`} role="group">
              <span className="seal-v">
                <SealingText text={formatAmount(sent)} size="sm" />
              </span>
              <SealedTag>Sealed in this browser</SealedTag>
              <span className="u">{unit}</span>
            </div>
          ) : (
            <div className="min">
              <input
                id={id}
                inputMode="decimal"
                autoComplete="off"
                placeholder="0.00"
                value={text}
                disabled={run.busy}
                aria-invalid={bad || undefined}
                onChange={(e) => setText(e.target.value.replace(/[^0-9.,]/g, ''))}
              />
              <span className="u">{unit}</span>
              <button
                type="button"
                className="mx"
                aria-disabled={max === undefined}
                title={max === undefined ? maxHint : undefined}
                onClick={() => max !== undefined && setText(formatAmount(max).replace(/,/g, ''))}
              >
                Max
              </button>
            </div>
          )}
          <button
            type="button"
            className={gold ? 'btn btn-gold' : 'btn btn-ghost'}
            disabled={!amount || !ready || Boolean(blocked) || (warn !== undefined && bad)}
            aria-busy={run.busy || undefined}
            onClick={run.busy ? undefined : go}
          >
            {run.busy ? (loading ? 'Loading encryption' : busyLabel(run.stage, 'Sealing')) : label}
          </button>
        </div>
        <p className="who-line">{who(run.busy || ok ? sent : amount)}</p>
        {blocked && !run.busy && (
          <p className="hint" role="status">
            <Icon name="info" />
            {blocked}
          </p>
        )}
        {warn && !run.busy && (
          <p className="hint warn" role="status">
            <Icon name="info" />
            {warn}
          </p>
        )}
        {(run.busy || run.error) && <Steps run={run} plan={steps} />}
        {run.error && (
          <OkLine ok={false} title={run.declined ? 'You declined in your wallet' : 'That didn’t go through'}>
            {run.declined ? 'Nothing was sent.' : run.error}
          </OkLine>
        )}
        {ok && !hold && <OkLine ok title={done} />}
      </div>
    </div>
  );
}
