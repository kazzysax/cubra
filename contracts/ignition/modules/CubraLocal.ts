import { buildModule } from '@nomicfoundation/hardhat-ignition/modules';

// Local stack for chain 31337 (in-process network or `hardhat node`): USDCMock -> CUSDCMock (OpenZeppelin
// ERC-7984 wrapper, like the testnet cUSDCMock) -> CubraVault -> CubraMarkets, then the vault is bound to the markets
// for good (bindMarkets also renounces the vault's ownership: afterwards nobody controls the vault).
// Defaults mirror the testnet parameters (SPEC §2.2); override them with --parameters for a faster demo, e.g.
//   { "CubraLocal": { "challengeWindow": 600, "creatorDeadline": 1200 } }
// Account 0 is the admin; account 1 is the oracle unless `oracle` is given.
export default buildModule('CubraLocal', (m) => {
  const admin = m.getAccount(0);
  const oracle = m.getParameter('oracle', m.getAccount(1));

  const creatorBond = m.getParameter('creatorBond', 10_000_000n); // 10 USDC (6 decimals)
  const challengeBond = m.getParameter('challengeBond', 10_000_000n);
  const challengeWindow = m.getParameter('challengeWindow', 86_400n); // 24 h
  const creatorDeadline = m.getParameter('creatorDeadline', 172_800n); // 48 h
  // The market maker (docs/CONFIDENTIALITY.md): batches of 5 minutes, 2,000 shares of depth, 1,000 USDC per market.
  const batchWindow = m.getParameter('batchWindow', 300n);
  const marketDepth = m.getParameter('marketDepth', 2_000_000_000n);
  const marketLiquidity = m.getParameter('marketLiquidity', 1_000_000_000n);

  const usdc = m.contract('USDCMock');
  const cusdc = m.contract('CUSDCMock', [usdc]);
  const minRoundSize = m.getParameter('minRoundSize', 3n); // Phase 2 rounds
  const roundWindow = m.getParameter('roundWindow', 3_600n); // 1 h
  const stuckTimeout = m.getParameter('stuckTimeout', 86_400n); // 24 h: unclosed rounds can be taken back
  const vault = m.contract('CubraVault', [cusdc, admin, minRoundSize, roundWindow, stuckTimeout]);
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

  return { usdc, cusdc, vault, markets };
});
