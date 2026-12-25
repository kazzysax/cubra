# Deploying Cubra to BSC testnet (chain 97)

Nothing is deployed yet. This is the exact order, and what only the founder can provide.

## What the founder provides

| Item | Where it goes | Note |
|---|---|---|
| Deployer key with about 0.2 tBNB | Hardhat keystore on the founder's machine: `npx hardhat keystore set BSC_TESTNET_PRIVATE_KEY` | Never in chat, never in the repo |
| RPC URL | `npx hardhat keystore set BSC_TESTNET_RPC_URL` (public: `https://bsc-testnet.bnbchain.org`) | A log-capable RPC is better for `verify:acl` |
| BscScan (Etherscan v2) API key | `npx hardhat keystore set ETHERSCAN_API_KEY` | For source verification |
| `admin` address | `contracts/ignition/parameters/bsc_testnet.json` | Owns the markets (two-step transfer); creates imported markets. A multisig is better than the deployer |
| `oracle` address | same file | Resolves markets. A plain address on testnet; the team multisig later |
| Keeper key file | outside the repo, `CUBRA_KEEPER_KEY_FILE` | About 0.5 tBNB, it pays for settlement |

The vault has no owner after deploy (`bindMarkets` renounces it). The deployer holds no power afterwards.

## Checked already (no keys needed)

- The Ignition module `CubraBscTestnet` deploys and binds on the in-process chain (vault, markets, `bindMarkets`).
- Chain 97 matches what the tests assumed (`review/challenge/scripts/testnet-readonly.mts`, Dec 25): Zama host versions
  ACL v0.5.0, executor v0.6.0, KMS v0.4.0, input verifier v0.2.0, HCU limit v0.5.0; 20M HCU per transaction and 5M depth;
  KMS 13 signers with threshold 7; relayer answers CORS preflights.
- The hackathon's USDCMock and cUSDCMock are live, 6 decimals, rate 1. The cUSDCMock implementation has every function we call.
- The public RPC refuses `eth_getLogs`. Nothing in the contracts, keeper or app needs logs.

## Order

1. Clean, pushed tree: `git status --porcelain` prints nothing. Tag it.
2. Fill `oracle` and `admin` in `contracts/ignition/parameters/bsc_testnet.json` (zero addresses revert on purpose). Commit.
3. `cd contracts && npm test && npm run lint` (green).
4. `npm run deploy:bsc-testnet`, then `npm run export` (writes `exports/deployments.97.json`).
5. Commit `ignition/deployments/chain-97/` and `exports/deployments.97.json`: they let anyone verify the deploy.
6. `node ../review/challenge/scripts/repro-check.mjs 97 "$RPC"` then `npx hardhat ignition verify chain-97 --network bsc_testnet`.
7. Read back: `vault.markets()` is the markets contract, `vault.owner()` is zero, `markets.owner()` is the admin, `markets.oracle()` is the oracle.
8. Run the rest of `review/challenge/TESTNET_PLAN.md` (T-2 live deposit, T-3 public decryption, T-7 keeper, T-9 full lifecycle).
9. `cd app && npm run build:testnet` (it reads `deployments.97.json`), then update the public site.

Defaults used: creator and challenge bond 10 USDC, challenge window 24 h, creator deadline 48 h, fee 0, rounds of 3 slots, 1 h window, 24 h stuck timeout.
