/**
 * Zama SDK config, built from the wagmi config (`@zama-fhe/react-sdk/wagmi`).
 * Local node: the SDK's `hardhat` preset with the cleartext transport (no FHE infrastructure, same API).
 * BSC testnet: the SDK's `bscTestnet` preset with the browser transport; encryption runs in a Web Worker whose URL
 * the app owns (src/config/zamaWorker.ts), so it can be prefetched on intent and cached as an immutable asset.
 */
import { cleartext, type ZamaConfig } from '@zama-fhe/sdk';
import { createConfig } from '@zama-fhe/react-sdk/wagmi';
import { bscTestnet, hardhat } from '@zama-fhe/sdk/chains';
import { web } from '@zama-fhe/sdk/web';
import { BSC_RPC, LOCAL_RPC, MODE, PERMIT_TTL_DAYS } from '../config/mode';
import { markEncrypted, ZAMA_WORKER_URL } from '../config/zamaWorker';
import { zamaEvents } from './events';
import { wagmiConfig } from './wagmi';

const common = {
  wagmiConfig,
  // CONFIDENTIALITY section 4: permits name the Cubra contracts and cUSDC only and are short-lived; private state
  // resets on account or chain switch. The SDK keeps an ML-KEM transport key pair in IndexedDB (default 30 days);
  // CHALLENGE M-05: cap it to the permit's lifetime so nothing outlives the permit.
  transportKeyPairTTL: PERMIT_TTL_DAYS * 86_400,
  permitTTL: PERMIT_TTL_DAYS,
  clearCredentialsOnWalletChange: true,
  telemetry: 'off' as const,
  onEvent: (e: Parameters<typeof zamaEvents.emit>[0]) => {
    if (e.type === 'encrypt:end') markEncrypted();
    zamaEvents.emit(e);
  },
};

function build(): ZamaConfig {
  if (MODE === 'testnet') {
    const chain = { ...bscTestnet, network: BSC_RPC };
    return createConfig({ ...common, chains: [chain], relayers: { [chain.id]: web({ offloadWorker: ZAMA_WORKER_URL }) } });
  }
  const chain = { ...hardhat, network: LOCAL_RPC };
  return createConfig({ ...common, chains: [chain], relayers: { [chain.id]: cleartext() } });
}

export const zamaConfig: ZamaConfig = build();
