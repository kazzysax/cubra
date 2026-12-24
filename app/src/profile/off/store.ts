/**
 * P2-L-01: what `profile/store` is in a flag-off build (VITE_PHASE2 not "on"; vite.config.ts swaps it in). No
 * profile ever opens, nothing is read or written, and no Phase 2 code or string ships. Typed against the real
 * module, so the two can't drift apart.
 */
import type * as Real from '../store';

const LOCKED: Real.ProfileState = { status: 'locked', determinism: 'unknown', backedUp: false };
const none = () => undefined;
const off = (): never => {
  throw new Error('Not available.');
};

export type { Determinism, PendingWithdrawal, ProfileOpener, ProfileState } from '../store';
export const profileState: typeof Real.profileState = () => LOCKED;
export const useProfile: typeof Real.useProfile = () => LOCKED;
export const determinismOf: typeof Real.determinismOf = () => 'unknown';
export const openProfile: typeof Real.openProfile = off;
export const firstRound: typeof Real.firstRound = () => 0n;
export const lockProfile: typeof Real.lockProfile = none;
export const backupFile: typeof Real.backupFile = off;
export const openFromBackup: typeof Real.openFromBackup = off;
export const nextOneTimeIndex: typeof Real.nextOneTimeIndex = () => 0;
export const peekOneTime: typeof Real.peekOneTime = none;
export const nextFreeOneTime: typeof Real.nextFreeOneTime = async () => undefined;
export const oneTimeKeyOf: typeof Real.oneTimeKeyOf = none;
export const keyModule: typeof Real.keyModule = none as typeof Real.keyModule;
export const spendOneTime: typeof Real.spendOneTime = none;
export const oneTimeAddressAt: typeof Real.oneTimeAddressAt = none;
export const oneTimeKeyFile: typeof Real.oneTimeKeyFile = none;
export const depositRoundsOf: typeof Real.depositRoundsOf = () => [];
export const noteDepositRound: typeof Real.noteDepositRound = none;
export const withdrawalsOf: typeof Real.withdrawalsOf = () => [];
export const noteWithdrawal: typeof Real.noteWithdrawal = none;
export const destinationOf: typeof Real.destinationOf = none;
export const usesPassphrase: typeof Real.usesPassphrase = () => false;
