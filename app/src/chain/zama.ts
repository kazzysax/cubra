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

/** The FHE chain preset and transport for this mode (shared with the Phase 2 profile SDK, chain/profileChain.ts). */
export function fheTarget() {
  if (!import.meta.env.DEV || MODE === 'testnet') {
    const chain = { ...bscTestnet, network: BSC_RPC };
    return { chain, relayer: web({ offloadWorker: ZAMA_WORKER_URL }) };
  }
  return { chain: { ...hardhat, network: LOCAL_RPC }, relayer: cleartext() };
}

/** The options both SDKs share: short-lived permits, no telemetry, the app's event bus. */
export const zamaCommon = {
  transportKeyPairTTL: common.transportKeyPairTTL,
  permitTTL: common.permitTTL,
  telemetry: common.telemetry,
  onEvent: common.onEvent,
};

function build(): ZamaConfig {
  const { chain, relayer } = fheTarget();
  // One chain per build; the preset union widens the key type, so name it as the config expects.
  return createConfig({ ...common, chains: [chain], relayers: { [chain.id]: relayer } as never });
}

export const zamaConfig: ZamaConfig = build();
