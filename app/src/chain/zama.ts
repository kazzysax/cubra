/**
 * Zama SDK config, built from the wagmi config (`@zama-fhe/react-sdk/wagmi`).
 * Local node: the SDK's `hardhat` preset with the cleartext transport (no FHE infrastructure, same API).
 * BSC testnet: the SDK's `bscTestnet` preset with the browser transport; encryption runs in a Web Worker.
 */
import { cleartext, type ZamaConfig } from '@zama-fhe/sdk';
import { createConfig } from '@zama-fhe/react-sdk/wagmi';
import { bscTestnet, hardhat } from '@zama-fhe/sdk/chains';
import { web } from '@zama-fhe/sdk/web';
import { BSC_RPC, LOCAL_RPC, MODE, PERMIT_TTL_DAYS } from '../config/mode';
import { zamaEvents } from './events';
import { wagmiConfig } from './wagmi';

const common = {
  wagmiConfig,
  // CONFIDENTIALITY section 4: permits are scoped to Cubra contracts and short-lived;
  // private state resets on account or chain switch.
  permitTTL: PERMIT_TTL_DAYS,
  clearCredentialsOnWalletChange: true,
  telemetry: 'off' as const,
  onEvent: (e: Parameters<typeof zamaEvents.emit>[0]) => zamaEvents.emit(e),
};

function build(): ZamaConfig {
  if (MODE === 'testnet') {
    const chain = { ...bscTestnet, network: BSC_RPC };
    return createConfig({ ...common, chains: [chain], relayers: { [chain.id]: web(import.meta.env.DEV ? { offloadWorker: '/zama/encrypt.worker.js' } : {}) } });
  }
  const chain = { ...hardhat, network: LOCAL_RPC };
  return createConfig({ ...common, chains: [chain], relayers: { [chain.id]: cleartext() } });
}

export const zamaConfig: ZamaConfig = build();
