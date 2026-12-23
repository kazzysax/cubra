import type { Phase } from '../data/hooks';
import { Icon, type IconName } from './Icon';

type Tone = 'live' | 'wait' | 'done' | 'off';

/** One badge per phase, the same on cards and the market page. Public facts only: the market's state. */
const BADGE: Record<Phase, { label: string; tone: Tone; icon?: IconName }> = {
  open: { label: 'Open', tone: 'live' },
  closing: { label: 'Closing soon', tone: 'live' },
  awaiting: { label: 'Waiting for the outcome', tone: 'wait', icon: 'clock' },
  proposed: { label: 'Proposed', tone: 'wait', icon: 'scale' },
  challenged: { label: 'Challenged', tone: 'wait', icon: 'scale' },
  resolved: { label: 'Resolved', tone: 'done', icon: 'check' },
  settling: { label: 'Settling', tone: 'done', icon: 'check' },
  settled: { label: 'Settled', tone: 'done', icon: 'check' },
  voided: { label: 'Cancelled', tone: 'off' },
};

export function StatusBadge({ phase }: { phase: Phase }) {
  const b = BADGE[phase];
  return (
    <span className={`sbadge ${b.tone}`}>
      {b.icon ? <Icon name={b.icon} /> : <i aria-hidden="true" />}
      {b.label}
    </span>
  );
}
