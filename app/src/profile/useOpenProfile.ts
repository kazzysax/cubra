/** Open the private profile with the wallet's EIP-712 signature (Phase 2, profile key v2). */
import { type Address, type Hex } from 'viem';
import { getPublicClient, signTypedData } from 'wagmi/actions';
import { wagmiConfig } from '../chain/wagmi';
import { ADDRESSES, CHAIN_ID } from '../config/mode';
import { useMe } from '../data/hooks';
import { openConnect } from '../data/ui';
import { useNavigate } from 'react-router-dom';
import { openProfile, useProfile, usesPassphrase, type ProfileOpener } from './store';

async function opener(account: Address): Promise<ProfileOpener> {
  if (!ADDRESSES.vault) throw new Error('No vault address yet. Waiting for contracts/exports.');
  return {
    chainId: CHAIN_ID,
    vault: ADDRESSES.vault,
    signer: account,
    sign: (td) => signTypedData(wagmiConfig, { account, ...td }),
    // The wallet's own code check goes to the wallet's RPC; it names only the wallet.
    check: async (k) => k.checkWalletCanOpenProfile(getPublicClient(wagmiConfig) as never, account),
    history: async (profile) => {
      const [{ chainRoundReads }, { profileClient }] = await Promise.all([import('../chain/rounds'), import('../chain/profileRpc')]);
      const [counts, nonce] = await Promise.all([chainRoundReads.counts(), profileClient().getTransactionCount({ address: profile })]);
      return { count: counts.deposit, used: nonce > 0 };
    },
  };
}

export function friendlyProfileError(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (/reject|denied|declin|cancel/i.test(m)) return 'You declined in your wallet. Nothing was signed.';
  if (/smart-contract wallets|ERC-1271|ERC-6492/i.test(m))
    return 'Smart-contract wallets can’t open a Cubra profile: its key comes from one ordinary signature. Use a regular wallet.';
  if (/does not recover to this wallet/i.test(m)) return 'Your wallet signed in a way that can’t open a profile. Use a regular wallet.';
  return m.split('\n')[0];
}

/** Open the profile from anywhere (Ticket, Portfolio): one call, errors kept in the store for the panel. */
export function useOpenProfile() {
  const me = useMe();
  const p = useProfile();
  const navigate = useNavigate();
  const needsPassphrase = usesPassphrase(me.address as Address | undefined);
  return {
    busy: p.status === 'opening',
    /** This wallet's profile was opened with a passphrase on this browser: open it from the profile panel. */
    needsPassphrase,
    open: (passphrase?: string) => {
      if (!me.address) return openConnect();
      // Without its passphrase this wallet would open a different, empty profile: ask for it on Money.
      if (needsPassphrase && passphrase === undefined) return void navigate('/money#profile');
      return opener(me.address as Hex)
        .then((o) => openProfile(me.address as Address, o, passphrase))
        .catch(() => undefined);
    },
  };
}
