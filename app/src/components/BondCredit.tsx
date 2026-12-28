/** Bonds are credited, not pushed: shows what the connected account can withdraw, if anything. */
import { useActions } from '../data/actionsContext';
import { useBondCredit, useRun } from '../data/hooks';
import { formatAmount } from '../lib/format';
import { busyLabel, TX_STEPS } from '../lib/stages';
import { Steps } from './Steps';

export function BondCredit() {
  const credit = useBondCredit();
  const { actions, ready } = useActions();
  const run = useRun();
  if (!credit.data && !run.busy && !run.error) return null;
  return (
    <div className="panel trow">
      <div className="tr-b">
        <b>{formatAmount(credit.data ?? 0n)} USDC in bonds to withdraw</b>
        <small>Returned or won bonds wait in the markets contract until you take them. Public, plain USDC.</small>
        {(run.busy || run.error) && <Steps run={run} plan={TX_STEPS} />}
        {run.error && <p className="hint">{run.error}</p>}
      </div>
      <div className="tr-a">
        <button
          type="button"
          className="btn btn-gold sm"
          disabled={!ready || run.busy || !credit.data}
          onClick={() => void run.run((on) => actions.withdrawBonds(on), { title: 'Bond withdrawal', success: 'Bonds sent to your wallet', to: '/resolve', toLabel: 'Resolution' })}
        >
          {run.busy ? busyLabel(run.stage) : 'Withdraw bonds'}
        </button>
      </div>
    </div>
  );
}
