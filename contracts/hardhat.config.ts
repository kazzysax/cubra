import fhevmPlugin from '@fhevm/hardhat-plugin-v3';
import hardhatToolboxViemPlugin from '@nomicfoundation/hardhat-toolbox-viem';
import { configVariable, defineConfig } from 'hardhat/config';

import cubraTasks from './tasks/index.js';

// One compiler setting for tests, local deploys and testnet deploys, so the bytecode the tests
// exercise is the bytecode that gets deployed and verified. Recorded in exports/deployments.<chainId>.json.
const compilerSettings = {
  version: '0.8.27',
  settings: {
    evmVersion: 'cancun',
    optimizer: { enabled: true, runs: 200 },
  },
} as const;

export default defineConfig({
  plugins: [hardhatToolboxViemPlugin, fhevmPlugin, cubraTasks],
  solidity: {
    profiles: {
      default: compilerSettings,
      production: compilerSettings,
    },
  },
  networks: {
    hardhatMainnet: {
      type: 'edr-simulated',
      chainType: 'l1',
    },
    localhost: {
      type: 'http',
      chainType: 'l1',
      chainId: 31337,
      // Override when several local nodes run side by side, e.g. CUBRA_LOCAL_RPC_URL=http://127.0.0.1:8547
      url: process.env.CUBRA_LOCAL_RPC_URL ?? 'http://127.0.0.1:8545',
    },
    // BSC testnet (chain 97). Nothing is deployed here without the coordinator's go-ahead.
    // Secrets come from the Hardhat keystore, never from the repo:
    //   npx hardhat keystore set BSC_TESTNET_RPC_URL
    //   npx hardhat keystore set BSC_TESTNET_PRIVATE_KEY
    bsc_testnet: {
      type: 'http',
      chainType: 'l1',
      chainId: 97,
      url: configVariable('BSC_TESTNET_RPC_URL'),
      accounts: [configVariable('BSC_TESTNET_PRIVATE_KEY')],
    },
  },
  verify: {
    etherscan: {
      // Etherscan API v2 key (covers BscScan).
      apiKey: configVariable('ETHERSCAN_API_KEY'),
    },
  },
});
