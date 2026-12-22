import { http, createConfig, type Config } from 'wagmi';
import { bscTestnet, hardhat } from 'wagmi/chains';
import { injected } from 'wagmi/connectors/injected';
import { BSC_RPC, LOCAL_RPC, MODE } from '../config/mode';
import { localAccounts } from './localConnector';

const localChain = { ...hardhat, rpcUrls: { default: { http: [LOCAL_RPC] } } } as const;
const bscChain = { ...bscTestnet, rpcUrls: { default: { http: [BSC_RPC] } } } as const;

/**
 * Injected / EIP-6963 wallets only (MetaMask, Rabby, ...); no WalletConnect project id.
 * One chain per build: the local node in dev, BSC testnet in production.
 */
export const wagmiConfig: Config =
  MODE === 'testnet'
    ? createConfig({
        chains: [bscChain],
        connectors: [injected()],
        transports: { [bscChain.id]: http(BSC_RPC, { batch: true }) },
        multiInjectedProviderDiscovery: true,
      })
    : createConfig({
        chains: [localChain],
        connectors: MODE === 'local' ? [localAccounts(LOCAL_RPC), injected()] : [injected()],
        transports: { [localChain.id]: http(LOCAL_RPC, { batch: true }) },
        multiInjectedProviderDiscovery: MODE === 'local',
        pollingInterval: 1_000,
      });

declare module 'wagmi' {
  interface Register {
    config: typeof wagmiConfig;
  }
}
