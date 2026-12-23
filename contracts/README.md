# Cubra contracts

Smart contracts for Cubra (Phase 1 markets, Phase 2 private deposits and withdrawals), a private prediction market on BNB Chain built with Zama FHEVM (v0.14.1 on BSC
testnet). Hardhat 3, viem, `node:test`, Ignition and [`@fhevm/hardhat-plugin-v3`](https://www.npmjs.com/package/@fhevm/hardhat-plugin-v3),
started from Zama's `fhevm-hardhat-template`.

- `contracts/CubraVault.sol`: holds cUSDC, keeps an encrypted balance per account. Deposit is one transaction
  (`cUSDC.confidentialTransferAndCall` into the vault's hook). The deploy binds it once to the single CubraMarkets
  (`bindMarkets`), which also renounces its ownership: afterwards `vault.markets()` is fixed and `vault.owner()` is
  `address(0)`, so nobody can authorize another contract over balances. Phase 2 (`ICubraVaultRounds`): deposit
  rounds (a wallet deposits for an encrypted profile address; the profile claims, matched on encrypted data) and
  withdrawal rounds (a profile withdraws to an encrypted destination; anyone pays each destination out, in cUSDC or
  unwrapped to USDC), so nobody can link a wallet to its profile or a profile to its payout address.
- `contracts/CubraMarkets.sol`: markets with hidden or public bets, a sealed minimum rule (3 bettors per side with at
  least 1 cUSDC each, kept encrypted: a market that misses it refunds every position through the claim, and nothing
  is ever made public), imported and community resolution with USDC bonds, a
  resumable encrypted long division for the payout multiplier, and claims (losers get an encrypted 0; anyone, such as
  the keeper, may claim for any position with `claimFor`). A market whose settlement never finishes can be voided by
  anyone after 30 days, with exact refunds.
- `contracts/interfaces/`: the shared interfaces the app and services build on (changes logged in
  `../docs/interfaces/CHANGES.md`).
- `contracts/mocks/`: local USDC and cUSDC (OpenZeppelin `ERC7984ERC20Wrapper`), like the hackathon's testnet tokens.
- `contracts/testing/`: test-only contracts (settlement step-size harness, a probe standing in for a markets
  contract on throwaway vaults, a vault with a settable round-size cap for the HCU probe). Never deployed by the Ignition modules.
- `test/challenge/`: the challenger's files: regression tests for the findings fixed so far, and proofs of concept
  for the ones still open (they pass while the problem exists).

What is ready, addresses and facts for the app and keeper: [`STATUS.md`](STATUS.md). FHE cost of every call:
[`HCU_REPORT.md`](HCU_REPORT.md).

## Requirements

Node.js 22.23.4 or later.

## Install, build, test

```bash
npm install
npm run compile
npm test          # unit, randomized (64 scenarios vs a BigInt reference model), privacy/ACL, HCU limits, challenge
npm run lint      # ESLint + Prettier
npm run build:ts  # type-check
```

## Local node, deploy, exports

```bash
npm run chain                 # terminal 1: hardhat node with the cleartext FHEVM stack
npm run deploy:local          # terminal 2: Ignition module CubraLocal (--reset: safe after a node restart)
npm run export                # writes exports/ (ABIs + deployments.31337.json)
npx hardhat run --network localhost scripts/local-smoke.ts   # optional: one full market end to end
```

If port 8545 is taken by another node, start yours on another port and point `localhost` at it:
`npx hardhat node --network hardhatMainnet --port 8547`, then prefix the commands with
`CUBRA_LOCAL_RPC_URL=http://127.0.0.1:8547`. A fresh node gives the addresses in `STATUS.md` (account #0's nonce must
be 0 before the deploy).

## BSC testnet (not deployed yet)

Needs the founder's deployer key and the coordinator's go-ahead. Keys live in the Hardhat keystore, never in the repo:

```bash
npx hardhat keystore set BSC_TESTNET_RPC_URL
npx hardhat keystore set BSC_TESTNET_PRIVATE_KEY
npx hardhat keystore set ETHERSCAN_API_KEY      # for verification
```

Fill `oracle` and `admin` in `ignition/parameters/bsc_testnet.json` (zero addresses on purpose: the deploy reverts
until they are set), then `npm run deploy:bsc-testnet` and `npm run export`. The module uses the hackathon's
existing USDCMock and cUSDCMock. Keep the resulting `ignition/deployments/chain-97/` folder in git (`.gitignore`
keeps it, and ignores local deployments): its journal and build-info let anyone check and verify the deployment.

## Scripts

| Script                       | Description                                                      |
| ---------------------------- | ---------------------------------------------------------------- |
| `npm run compile`            | Compile contracts                                                |
| `npm test`                   | Run all tests                                                    |
| `npm run lint`               | ESLint and Prettier checks                                       |
| `npm run build:ts`           | Type-check TypeScript                                            |
| `npm run chain`              | Local Hardhat node with the FHEVM mock                           |
| `npm run deploy:local`       | Deploy `CubraLocal` to the local node                            |
| `npm run deploy:bsc-testnet` | Deploy `CubraBscTestnet` (needs keystore entries and parameters) |
| `npm run export`             | Build, then write `exports/` (ABIs, addresses, build-info links) |
| `npm run hcu-report`         | Measure every transaction's HCU and write `HCU_REPORT.md`        |
| `npm run verify:bsc-testnet` | Verify a testnet contract (`-- <ADDRESS> <constructor args>`)    |
| `npm run clean`              | Remove build and deployment output                               |

## License

[BSD-3-Clause-Clear](LICENSE)
