import { ON_CHAIN } from '../config/mode';
import { PHASE2 } from '../config/phase';
import type { Stage } from '../data/types';

/** What each real step of an action is called when it shows up without a label from the caller. */
export const STAGE_LABEL: Record<Stage, string> = {
  encrypting: 'Seal in your browser',
  permit: 'Sign in your wallet to open',
  decrypting: 'Open for this browser only',
  approve: 'Approve USDC',
  wallet: 'Confirm in your wallet',
  confirming: `Recorded on ${ON_CHAIN}`,
  proof: 'Get the public proof',
  finalizing: 'USDC paid out',
  // Phase 2 stages (empty with the flag off, so the build carries none of their copy).
  gas: PHASE2 ? 'Relayer tops up your profile’s gas' : '',
  signing: PHASE2 ? 'Your profile signs in this browser' : '',
  relayer: PHASE2 ? 'The relayer sends it' : '',
  done: 'Done',
};

/** The usual two steps of a plain transaction. */
export const TX_STEPS = [
  { stage: 'wallet', label: 'Confirm in your wallet', done: 'Confirmed in your wallet' },
  { stage: 'confirming', label: `Recorded on ${ON_CHAIN}` },
] as const satisfies readonly { stage: Stage; label: string; done?: string }[];

/** The gold button's label while busy: it tracks the step. */
export function busyLabel(stage: Stage | null, encrypting = 'Encrypting'): string {
  switch (stage) {
    case 'encrypting':
      return encrypting;
    case 'permit':
      return 'Sign in your wallet';
    case 'decrypting':
      return 'Opening';
    case 'approve':
      return 'Approve in your wallet';
    case 'wallet':
      return 'Confirm in your wallet';
    case 'confirming':
      return `Recording on ${ON_CHAIN}`;
    case 'proof':
      return 'Getting the public proof';
    case 'finalizing':
      return 'Paying out USDC';
    case 'gas':
      return PHASE2 ? 'Getting gas' : '';
    case 'signing':
      return PHASE2 ? 'Profile signing' : '';
    case 'relayer':
      return PHASE2 ? 'Relayer sending' : '';
    default:
      return 'Starting';
  }
}
