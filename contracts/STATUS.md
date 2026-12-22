# Contracts status

> Kept up to date by the contracts agent. Other agents: read this to know what is ready.
> Last update: Dec 22, 2026, milestone 2: Phase 1 contracts complete and tested (134 passing), HCU report measured,
> local deploy + exports regenerated from the final sources. Nothing is on BSC testnet yet.

## Ready now

| What              | Where                                                                    | State                                                                                                                                         |
| ----------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `CubraVault`      | `contracts/CubraVault.sol`                                               | Implemented per `ICubraVault`. Deposit is ONE tx: `cUSDC.confidentialTransferAndCall(vault, enc, proof, "")`                                  |
| `CubraMarkets`    | `contracts/CubraMarkets.sol`                                             | Implemented per `ICubraMarkets` (hidden/public bets, minimum rule, imported + community resolution, encrypted long division, claims, refunds) |
| Local token mocks | `contracts/mocks/USDCMock.sol`, `contracts/mocks/CUSDCMock.sol`          | USDC (6 decimals, open mint) and an OpenZeppelin `ERC7984ERC20Wrapper` (rate 1), like testnet                                                 |
| Ignition modules  | `ignition/modules/CubraLocal.ts`, `ignition/modules/CubraBscTestnet.ts`  | Both deploy on the in-process network. `CubraLocal` also deployed to a local node                                                             |
| Exports           | `exports/abi/*.json`, `exports/abi.ts`, `exports/deployments.31337.json` | Final ABIs and local addresses (deterministic on a fresh `hardhat node`), with the build-info each contract was deployed from                 |
| Tests             | `test/*.ts`, `test/helpers/{cubra,model}.ts`                             | 134 passing: unit, 64 randomized scenarios vs a BigInt model, privacy/ACL audit, HCU limits                                                   |
| HCU report        | `HCU_REPORT.md` (`npm run hcu-report`)                                   | Every transaction measured; all within 15% of both limits; settlement step size 13                                                            |
| Interface changes | `docs/interfaces/CHANGES.md`                                             | All additive; read before building on new views                                                                                               |

Local addresses (fresh `npm run chain`, then `npm run deploy:local`):

| Contract     | Address                                      |
| ------------ | -------------------------------------------- |
| USDCMock     | `0x5FbDB2315678afecb367f032d93F642f64180aa3` |
| CUSDCMock    | `0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512` |
| CubraVault   | `0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0` |
| CubraMarkets | `0xCf7Ed3AccA5a467e9e704C703E8D87F634fB0Fc9` |

Admin = Hardhat account #0, oracle = account #1 (override with `--parameters`).

## How to use

```bash
cd contracts
npm install
npm run compile
npm test                      # unit + randomized + privacy + HCU tests (in-process FHEVM mock)

# local node + deploy + exports
npm run chain                 # terminal 1: hardhat node with the cleartext FHEVM stack
npm run deploy:local          # terminal 2: Ignition CubraLocal (--reset: safe after a node restart)
npm run export                # writes exports/ (ABIs + deployments.31337.json)
npx hardhat run --network localhost scripts/local-smoke.ts   # optional: one full market end to end
```

Faster demo windows locally: `npx hardhat ignition deploy --network localhost ignition/modules/CubraLocal.ts --reset --parameters <file>` with `{ "CubraLocal": { "challengeWindow": 600, "creatorDeadline": 1200 } }`.

## Facts the app and keeper need

- **Deposit:** encrypt the amount for (contract = cUSDC, user = wallet), then `cUSDC.confidentialTransferAndCall(vault, handle, proof, "0x")`. No operator needed. Checked: OpenZeppelin 0.5.3 grants the vault ACL access to the amount in the hook, and the testnet cUSDCMock implementation contains that function's selector.
- **Withdraw:** encrypt for (contract = vault, user = wallet), `vault.withdraw(handle, proof)`. Sends cUSDC back; an amount above the balance sends 0 (no revert).
- **Bets:** `betHidden(id, isYesHandle, amountHandle, proof)`: encrypt the ebool and the euint64 in ONE call for (contract = markets, user = wallet). `betPublic(id, isYes, amountHandle, proof)`.
- **Market ids are 0-based**: `0 .. marketCount()-1`.
- **Minimum check (keeper):** after `closeTime`, `requestMinimumCheck(id)`; public-decrypt `minimumCheckHandle(id)`; `finalizeMinimumCheck(id, abiEncodedCleartexts, decryptionProof)`.
- **Settlement (keeper):** call `settleStep(id, settleStepsPerTx())` until `state == Settled` (8); loop on the state, don't count calls. 64 steps, 13 per call: **5 calls** per market with `feeBps = 0` (testnet), 6 with a fee (the fee setup runs alone). Passing a bigger `maxSteps` is safe (capped). Each call is about 8.3M HCU, 83% of the 5M depth limit at most (`HCU_REPORT.md`).
- **Claims:** `claim(id)` once per position, in `Settled` (payout) or `Voided` (refund). Read `payoutOf(id, account)` and decrypt as the account.
- **Deadlines (community):** `deadlines(id)` → `(proposeBy, challengeUntil, voidableAfter)`.
- **States:** Open 0, CheckRequested 1, Voided 2, AwaitingOutcome 3, Proposed 4, Challenged 5, Resolved 6, Settling 7, Settled 8.
- **ACL check (verifiability):** `sealedHandles(id)` returns pool, counter and multiplier handles; `ACL.isAllowed(handle, x)` is false for every account except the markets contract, and `ACL.isAllowedForDecryption(handle)` is false. Only `minimumCheckHandle(id)` is ever publicly decryptable. ACL address per chain is in `exports/deployments.<chainId>.json` → `zama.acl`. `test/Privacy.ts` does this check, plus an audit of every ACL `Allowed` event in a full lifecycle; a script over real testnet logs can reuse its logic.
- **Source verification:** Ignition compiles each contract in its own isolated job (production profile), so the metadata hash at the end of the deployed bytecode differs from `artifacts/` (`hardhat build`); the executable code is identical. Verify against the build-info named per contract in `exports/deployments.<chainId>.json` → `contracts.<Name>.buildInfo`.
- **Gas/timing:** in the cleartext mock, gas varies with values (it stores cleartexts); the tests compare the sequence of FHE operations and events instead, which is what the real chain shows. A covered and an uncovered bet, and a winning and a losing claim, are identical in that sequence.
- The `CUSDCMock` and `USDCMock` ABIs also fit the testnet tokens (same OpenZeppelin functions; testnet `USDCMock.mint(address,uint256)` is open for small amounts).

## Tests (npm test, 134 passing, about 3 minutes)

| File                       | What it checks                                                                                                                                                                                                               |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `test/CubraVault.ts`       | 16: one-tx deposit credits exactly what moved, over-balance deposit/withdraw moves 0 without reverting, operator deposit credits `from`, hook only from the token, debit/credit market-only + ACL, admin                     |
| `test/CubraMarkets.ts`     | 38: parameters, creation limits, both bet kinds, minimum rule edge cases, check request/finalize incl. forged and swapped proofs, both resolution paths, bonds, deadlines, 30-day void, settlement, claims, fee              |
| `test/Lifecycle.random.ts` | 64 seeded scenarios (744 bets: 39 settled, 25 voided, 11 community, 10 with a fee, 55 uncovered bets) vs the BigInt model; invariants: payouts ≤ pool, winner ≥ stake, rounding bound, exact refunds                         |
| `test/Privacy.ts`          | 9: every ACL grant in a full lifecycle goes to the contract or the data's owner; nobody (team roles, other bettors) can decrypt pools, counters, q or others' stakes; only the minimum bit is public; event fields allowlist |
| `test/Hcu.ts`              | 4: every transaction under 85% of both limits (with and without a fee); 16 steps per call hit `HCUTransactionDepthLimitExceeded`                                                                                             |

## Known gaps

- Nothing deployed to BSC testnet (needs the founder's key and the coordinator's go-ahead). `ignition/parameters/bsc_testnet.json` holds zero-address placeholders on purpose: the deploy reverts until `oracle` and `admin` are filled in. After the deploy, keep `ignition/deployments/chain-97/` in git (`.gitignore` already keeps it).
- HCU is measured on the mock with Zama's price table; confirm on testnet after the deploy (the mock's HCULimit enforces the same 20M/5M limits).
- The testnet cUSDCMock implementation's source could not be checked against OpenZeppelin 0.5.3 (Sourcify refused the proxy); its selectors match. A live testnet deposit is the real check.
- No fee sweep: fees (0 on testnet) accrue in an encrypted total nobody can decrypt, on purpose (a readable per-market fee would reveal the losing pool).
- Phase 2 (forwarder, rounds) is not built; `HCU_REPORT.md` has the per-entry round-claim cost to size it.
