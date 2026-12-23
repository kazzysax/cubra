/** Open the private profile with the wallet's signature (Phase 2). */
import { keccak256, toHex, type Hex } from 'viem';
import { signMessage } from 'wagmi/actions';
import { wagmiConfig } from '../chain/wagmi';
import { IS_DEMO } from '../config/mode';
import { useMe } from '../data/hooks';
import { openConnect } from '../data/ui';
import { openProfile, useProfile } from './store';

/** The wallet's signature of the profile message. Demo: a fixed stand-in, after a short pause like a wallet. */
async function walletSign(message: string, account: `0x${string}`): Promise<Hex> {
  if (IS_DEMO) {
    await new Promise((r) => setTimeout(r, 650));
    return keccak256(toHex(`demo-wallet-signature:${account}:${message}`));
  }
  return signMessage(wagmiConfig, { account, message });
}

export function friendlyProfileError(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (/reject|denied|declin|cancel/i.test(m)) return 'You declined in your wallet. Nothing was signed.';
  return m.split('\n')[0];
}

/** Open the profile from anywhere (Ticket, Portfolio): one call, errors kept in the store for the panel. */
export function useOpenProfile() {
  const me = useMe();
  const p = useProfile();
  return {
    busy: p.status === 'opening',
    open: () => (me.address ? openProfile(me.address, (m) => walletSign(m, me.address as Hex)).catch(() => undefined) : openConnect()),
  };
}

