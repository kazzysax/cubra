import { http, createConfig, type Config } from 'wagmi';
import { bscTestnet, hardhat } from 'wagmi/chains';
import { injected } from 'wagmi/connectors/injected';
import { BSC_RPC, LOCAL_RPC, MODE } from '../config/mode';
import { devConnectors } from '../dev-wallet';

const localChain = { ...hardhat, rpcUrls: { default: { http: [LOCAL_RPC] } } } as const;
const bscChain = { ...bscTestnet, rpcUrls: { default: { http: [BSC_RPC] } } } as const;

/**
 * Injected / EIP-6963 wallets only (MetaMask, Rabby, ...); no WalletConnect project id.
 * One chain per build: BSC testnet. (The local node exists only in the dev server, `--mode local-node`.)
 */
export const wagmiConfig: Config =
  !import.meta.env.DEV || MODE === 'testnet'
    ? createConfig({
        chains: [bscChain],
        connectors: [injected()],
        transports: { [bscChain.id]: http(BSC_RPC, { batch: true }) },
        multiInjectedProviderDiscovery: true,
      })
    : createConfig({
        chains: [localChain],
        connectors: [...devConnectors(LOCAL_RPC), injected()],
        transports: { [localChain.id]: http(LOCAL_RPC, { batch: true }) },
        multiInjectedProviderDiscovery: true,
        pollingInterval: 1_000,
      });

declare module 'wagmi' {
  interface Register {
    config: typeof wagmiConfig;
  }
}
