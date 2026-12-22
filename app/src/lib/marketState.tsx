import type { ReactNode } from 'react';
import type { Phase } from '../data/hooks';
import { MarketKind, type Market, type VoidReason } from '../data/types';
import { formatDateTime } from './format';

const outcome = (yes: boolean) => <span className={yes ? 'y' : 'n'}>{yes ? 'Yes' : 'No'}</span>;

/** One honest line for a market that can't take bets. Only public facts: state, outcome, deadlines, settlement progress. */
export function stateLine(
  m: Market,
  phase: Phase,
  opts: { challengeUntil?: number; voidReason?: VoidReason | null } = {},
): { left: ReactNode; right?: ReactNode; icon?: 'clock' | 'scale' | 'check'; fog?: boolean } {
  const community = m.kind === MarketKind.Community;
  switch (phase) {
    case 'closed':
    case 'checking':
      return { left: 'Closed. Checking the minimum privately.', icon: 'clock' };
    case 'awaiting':
      return { left: community ? 'Closed. Waiting for the creator.' : 'Closed. Waiting for the oracle.', icon: 'clock' };
    case 'proposed':
      return {
        left: opts.challengeUntil ? `Outcome proposed. Challenge window ends ${formatDateTime(opts.challengeUntil)}.` : 'Outcome proposed. Challenge window open.',
        icon: 'scale',
      };
    case 'challenged':
      return { left: 'Outcome challenged. The team decides.', icon: 'scale' };
    case 'resolved':
    case 'settling':
      return {
        left: <>Resolved {outcome(m.outcome)}</>,
        right: phase === 'settling' ? `Settling, step ${m.settleDone} of ${m.settleTotal}` : 'Settling next',
      };
    case 'settled':
      return { left: <>Resolved {outcome(m.outcome)}</>, right: 'Payouts open' };
    case 'voided':
      return {
        left:
          opts.voidReason === 'minimum'
            ? 'Cancelled. Minimum not met, refunds open.'
            : opts.voidReason
              ? 'Cancelled. No outcome in time, refunds open.'
              : 'Cancelled. Refunds open.',
        fog: true,
      };
    default:
      return { left: '' };
  }
}

/** Plain-text status for tables. */
export function stateText(m: Market, phase: Phase, voidReason?: VoidReason | null): string {
  const o = m.outcome ? 'Yes' : 'No';
  switch (phase) {
    case 'open':
    case 'closing':
      return 'Open';
    case 'closed':
    case 'checking':
      return 'Closed, minimum check';
    case 'awaiting':
      return 'Waiting for the outcome';
    case 'proposed':
      return `Proposed ${o}, challenge window`;
    case 'challenged':
      return 'Challenged, team decides';
    case 'resolved':
      return `Resolved ${o}, settling next`;
    case 'settling':
      return `Resolved ${o}, settling ${m.settleDone}/${m.settleTotal}`;
    case 'settled':
      return `Resolved ${o}, payouts open`;
    case 'voided':
      return voidReason === 'minimum' ? 'Minimum not met, refunds' : voidReason ? 'No outcome in time, refunds' : 'Cancelled, refunds open';
  }
}
