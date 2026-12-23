/** The real steps of each Money action, as the UI lists them. */
import { ON_CHAIN } from '../config/mode';
import type { StepDef } from '../components/Steps';

export const TEST_MINT = 100_000_000n; // 100 USDC: the testnet mock mints small amounts

export const SEAL = { stage: 'encrypting', label: 'Seal the amount', done: 'Amount sealed' } as const;
export const WALLET = { stage: 'wallet', label: 'Confirm in your wallet', done: 'Confirmed in your wallet' } as const;
export const REC = { stage: 'confirming', label: `Recorded on ${ON_CHAIN}` } as const;

export const PLANS: Record<'shield' | 'deposit' | 'withdraw' | 'unshield', readonly StepDef[]> = {
  shield: [WALLET, REC],
  deposit: [SEAL, WALLET, REC],
  withdraw: [SEAL, WALLET, REC],
  unshield: [
    SEAL,
    WALLET,
    REC,
    { stage: 'proof', label: 'Get the public proof of the amount', done: 'Public proof ready' },
    { stage: 'finalizing', label: 'Confirm the USDC payout', done: 'USDC paid out' },
  ],
};

