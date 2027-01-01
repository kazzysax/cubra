import { buildModule } from '@nomicfoundation/hardhat-ignition/modules';

// BSC testnet (chain 97). Uses the hackathon's existing tokens; deploys only CubraVault and CubraMarkets.
// Required parameters: `oracle` (team multisig or a plain address on testnet) and `admin`.
//   { "CubraBscTestnet": { "oracle": "0x…", "admin": "0x…" } }
// The deployer owns the vault only until it binds the vault to the markets: bindMarkets renounces ownership, so the
// vault has no owner afterwards (nobody can change its market or touch a balance). `admin` owns the markets
// (two-step ownership).
// NOT to be run against BSC testnet without the coordinator's go-ahead (SPEC §1).
export const TESTNET_USDC_MOCK = '0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC';
export const TESTNET_CUSDC_MOCK = '0xbD875FBC6048461f703691793049Da082CeF9e78';

export default buildModule('CubraBscTestnet', (m) => {
  const deployer = m.getAccount(0);
  const oracle = m.getParameter<string>('oracle');
  const admin = m.getParameter<string>('admin');
  const usdc = m.getParameter<string>('usdc', TESTNET_USDC_MOCK);
  const cusdc = m.getParameter<string>('cusdc', TESTNET_CUSDC_MOCK);

  const creatorBond = m.getParameter('creatorBond', 10_000_000n); // 10 USDCMock (6 decimals)
  const challengeBond = m.getParameter('challengeBond', 10_000_000n);
  const challengeWindow = m.getParameter('challengeWindow', 86_400n); // 24 h
  const creatorDeadline = m.getParameter('creatorDeadline', 172_800n); // 48 h
  // The market maker (docs/CONFIDENTIALITY.md): batches of 5 minutes, 2,000 shares of depth, 1,000 USDC per market.
  const batchWindow = m.getParameter('batchWindow', 300n);
  const marketDepth = m.getParameter('marketDepth', 2_000_000_000n);
  const marketLiquidity = m.getParameter('marketLiquidity', 1_000_000_000n);

  const minRoundSize = m.getParameter('minRoundSize', 3n); // Phase 2 rounds (founder may change)
  const roundWindow = m.getParameter('roundWindow', 3_600n); // 1 h
  const stuckTimeout = m.getParameter('stuckTimeout', 86_400n); // 24 h: unclosed rounds can be taken back
  const vault = m.contract('CubraVault', [cusdc, deployer, minRoundSize, roundWindow, stuckTimeout]);
  const markets = m.contract('CubraMarkets', [
    {
      vault,
      bondToken: usdc,
      oracle,
      admin,
      creatorBond,
      challengeBond,
      challengeWindow,
      creatorDeadline,
      batchWindow,
      marketDepth,
      marketLiquidity,
    },
  ]);
  m.call(vault, 'bindMarkets', [markets]);

  return { vault, markets };
});
