/** P2-L-01: `profile/useOpenProfile` in a flag-off build (see ./store.ts). */
import type * as Real from '../useOpenProfile';

export const friendlyProfileError: typeof Real.friendlyProfileError = () => '';
export const useOpenProfile: typeof Real.useOpenProfile = () => ({ busy: false, needsPassphrase: false, open: () => undefined });
