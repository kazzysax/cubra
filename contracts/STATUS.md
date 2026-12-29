# Contracts status

> Kept up to date by the contracts agent. Other agents: read this to know what is ready.
> Last update: Dec 24, 2026, milestone 7: the contract side of the challenger's Phase 2 recheck (PHASE2.md §8) is in:
>
> - rounds count **live** slots (refunds and cancels don't count); a round closes only with `minRoundSize` live slots;
> - a stuck round takes no new slots: the next deposit or request closes it if it may close, else opens a fresh round;
> - `claimDepositRounds(uint256[])` claims several closed rounds in one transaction (at most 40 slots in all).
>
> CubraMarkets is still unchanged. 198 passing. HCU report, local deploy and exports are regenerated. Phase 2
> stays off in the app (`VITE_PHASE2`). Nothing is on BSC testnet yet.

## What changed in milestone 7 (P2-R-01, P2-R-02; read this if you build the relayer, keeper or app)

- `DepositRoundInfo` / `WithdrawalRoundInfo` gain a last field `liveSlots`. Show it ("hides among N"). `slots` stays the
  number of slot indices (what `depositSlotHandles` / `withdrawalSlotHandles` iterate).
- `DepositRoundClosed` / `WithdrawalRoundClosed` carry the live count.
- After `stuckTimeout`, `currentDepositRound()` / `currentWithdrawalRound(mode)` move to a fresh round on the next deposit
  or request. The old round stays refundable / cancellable and never closes (unless it was closable, then it was closed).
- `claimDepositRounds(ids)`: pack ids until their total `slots` would pass `maxRoundSize()` (40). Same HCU as one
  full-round claim (77.8%). Reverts `CubraVaultBatchTooLarge(slots, max)` above that or for an empty list.
- Details: `docs/interfaces/CHANGES.md` (Dec 23 P2-R-01 entry and the Dec 24 closing entry).

## What changed in milestone 6 (Phase 2 fixes; read this if you build the relayer, keeper or app)

- **Constructor:** `CubraVault(token, admin, minRoundSize, roundWindow, stuckTimeout)`, testnet 3 / 3600 / 86400
  (Ignition parameter `stuckTimeout`, default 86400). `stuckTimeout` must be above `roundWindow` and at most 30 days.
- **One slot per address per round.** A second round deposit from the same wallet into the open round reverts
  `CubraVaultAlreadyInRound`, and the whole `confidentialTransferAndCall` reverts with it. A second request from the
  same profile in that mode's open withdrawal round reverts too. Check `depositSlotOf(round, wallet)` /
  `withdrawalSlotOf(round, profile)` first. This also holds for a slot that was refunded or cancelled.
- **payOut once:** a second `payOut(round, destination)` reverts `CubraVaultAlreadyPaid`. Use `hasBeenPaidOut` first.
- **Unwrap id on-chain:** `unwrapRequestOf(round, destination)`. To finalize, read `cUSDC.unwrapAmount(id)`,
  public-decrypt it, then call `cUSDC.finalizeUnwrap(id, cleartext, proof)`. `cUSDC.unwrapRequester(id) == 0` means
  it's done. The relayer's `/finalize` can work from chain state alone, after a restart, for anyone's payOut.
- **Stuck rounds:** `depositRound(id).refundable` / `withdrawalRound(id).refundable` is true when a round is not closed
  and `stuckTimeout()` has passed since its first slot. Then:
  - the slot's wallet calls `refundDeposit(round)` and gets its deposit back as cUSDC;
  - the slot's profile calls `cancelWithdrawal(round)` and gets the amount back in its vault balance.
  - Each works once. The slot becomes a sealed 0 and still counts toward the round's size.
  - Events: `DepositRefunded(round, wallet)` and `WithdrawalCancelled(round, profile)`.
- **Still the app's and services' job:** profiles claim every closed round (P2-H-01), the signed `/payout`, the RPC
  split, and profile key v2.

## What changed in milestone 5 (Phase 2)

- **New interface `ICubraVaultRounds`** (`contracts/interfaces/ICubraVaultRounds.sol`, full NatSpec; exported as
  `exports/abi/ICubraVaultRounds.json`). `CubraVault` implements it next to `ICubraVault`; the `CubraVault` ABI has
  both. `docs/interfaces/CHANGES.md` has the summary.
- **Constructor:** `CubraVault(token, admin, minRoundSize, roundWindow)`. Testnet values: 3 and 3600 s (Ignition
  parameters `minRoundSize`, `roundWindow` with those defaults). `maxRoundSize()` = **40**, a constant from the HCU
  measurements (`HCU_REPORT.md`, "Phase 2: round size").
- **Deposit into a round (wallet, one tx):** `cUSDC.confidentialTransferAndCall(vault, encAmount, amountProof, data)`.
  The amount is encrypted for (cUSDC, wallet), as in Phase 1. `data = abi.encode(bytes32 profileHandle, bytes
profileProof)`, with the profile address encrypted for **(contract = vault, user = cUSDC address)**. Empty data is
  a Phase 1 deposit, as before.
- **Rounds:** opened by their first slot. A round closes by itself at 40 slots. Otherwise anyone calls
  `closeDepositRound()` / `closeWithdrawalRound(toUSDC)` once `depositRound(id).closable` /
  `withdrawalRound(id).closable` is true (at least `minRoundSize()` slots, and `roundWindow()` since the first slot).
  The keeper and relayer should close closable rounds. The next slot opens a new round. Withdrawal rounds are per
  mode (one open cUSDC round, one open USDC round), with ids shared across modes.
- **Claim (profile):** `claimDepositRound(id)` after close. It credits every slot whose encrypted profile is the
  caller, with the same work whether or not anything matched. A second claim credits 0. `hasClaimedDepositRound(id,
profile)` tells the app without logs.
- **Withdraw (profile):** `requestWithdrawal(amountHandle, destinationHandle, toUSDC, proof)`. Encrypt both values in
  ONE call for (vault, profile). A request above the balance debits 0, so the app should check the decrypted balance
  first.
- **Pay out (anyone; the relayer):** `payOut(id, destination)` after close.
  - cUSDC rounds transfer the encrypted sum.
  - USDC rounds call the wrapper's `unwrap`. Read `UnwrapRequested(receiver, requestId, amountHandle)` from the
    cUSDC logs of that receipt, public-decrypt `amountHandle`, then call
    `cUSDC.finalizeUnwrap(requestId, cleartext, decryptionProof)`. The receipt holds the log, so no `eth_getLogs` is
    needed.
  - A destination with no slot gets 0. A second payout gets 0. `hasBeenPaidOut(id, destination)` reports it.
- **Gas, on the mock:** a full-round claim is about 10.7M gas and a full-round payout about 11.2M. Confirm on testnet
  and set the relayer's gas limit above it.
- **ACL:** every slot handle (`depositSlotHandles`, `withdrawalSlotHandles`) is allowed to the vault only, and nothing
  is ever made publicly decryptable except the wrapper's own unwrap amount. `verify:acl` should check both.

## What changed in milestone 4 (breaking)

- **No public minimum check.** `requestMinimumCheck`, `finalizeMinimumCheck`, `minimumCheckHandle`, the
  `MinimumCheck*` events and the `CheckRequested` state are gone. Nothing is ever made publicly decryptable, and no
  step waits on the KMS or a relayer.
- **States renumbered:** Open 0, Voided 1, AwaitingOutcome 2, Proposed 3, Challenged 4, Resolved 5, Settling 6,
  Settled 7.
- **Close needs no transaction:** from `closeTime`, a market reads as `AwaitingOutcome`. The oracle resolves imported
  markets and the creator proposes community ones (deadline `closeTime + creatorDeadline()`). Before close, both
  revert `CubraBettingStillOpen`.
- **Every market is resolved and settled, met or not.** The first `settleStep` computes the sealed `met` (same
  rule: at least 3 bettors per side with at least 1 cUSDC each). Claims then pay `select(met, winnings, exact stake)`,
  with the same operations and events either way, and a fee only when met. Voided now happens only through the
  public timeouts.
- **`minimumMetHandle(id)`:** the sealed bit. After their claim, each bettor, and nobody else, may decrypt it, so
  the app can say privately "refunded: the minimum wasn't met". It is 0 before the first `settleStep`.
- **Keeper:** after close, resolve (oracle) or wait for the creator, then settle every market, then `claimFor` every
  position from `bettorsOf`. Drop the minimum-check step.
- **App:** drop the "minimum not met / voided at close" state and the public bit. After a claim, decrypt
  `minimumMetHandle` as the user to tell a refund from a loss.

## What changed in milestone 3

- **Vault (C-01, breaking):** `setMarket` and `MarketAuthorized` are gone. The vault is bound once to the single
  CubraMarkets (`bindMarkets`, done by the Ignition modules), and binding renounces ownership: `vault.owner()` is
  `address(0)` and `vault.markets()` is the markets address, for good. Nobody, the team included, can authorize
  another contract, read or move a balance, or freeze claims. Update ABIs that list `setMarket`
  (`services/lib/abi.ts`, `app/src/lib/abi.ts`), and have `verify:acl` and the Verify page check `markets()` and
  `owner()`.
- **Withdraw (M-03):** debits what the token actually sent. Same HCU as before.
- **`claimFor(id, account)` (M-02):** anyone may call it; it credits `account`'s own vault balance and emits
  `Claimed(id, account)`. It does nothing if the position was already claimed. The keeper should call it for every
  position of every Settled or Voided market (bettors from `Bet`/`BetWithSide` events or `marketsOf`).
- **Stuck settlement (H-01):** `finalize(id)` voids a `Resolved` or `Settling` market `settlementTimeout()` (30
  days) after its outcome; everyone then gets an exact refund. The admin may lower `settleStepsPerTx()` (never
  raise it, minimum 1), so the keeper must read it on every pass. `deadlines(id).voidableAfter` now follows the
  state.
- **L-01:** a challenge the oracle never decides now costs the challenger its bond (it goes to the creator).
- **L-02:** no bet in a market's creation block (`CubraTooEarly`); betting opens from the next block.
- **L-05:** both contracts use `Ownable2Step` (`transferOwnership` nominates, `acceptOwnership` completes).
- **Bettor list (new views, no logs needed):** `bettorCount(id)` and `bettorsOf(id, offset, limit)` list every
  address that bet in a market, once each, in first-bet order. The public BSC testnet RPC refuses `eth_getLogs`, so
  the keeper should page through `bettorsOf` to `claimFor` every position, and the app can show `bettorCount`.
  Addresses only, the same as the bet events. The count includes bets the vault balance couldn't cover, so it is
  not the minimum-rule count. Bet HCU is unchanged.

## Ready now

| What              | Where                                                                    | State                                                                                                                                                |
| ----------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CubraVault`      | `contracts/CubraVault.sol`                                               | Implemented per `ICubraVault`. Deposit is ONE tx: `cUSDC.confidentialTransferAndCall(vault, enc, proof, "")`. Bound to CubraMarkets, no owner        |
| `CubraMarkets`    | `contracts/CubraMarkets.sol`                                             | Implemented per `ICubraMarkets` (hidden/public bets, sealed minimum rule, imported + community resolution, encrypted long division, claims, refunds) |
| Local token mocks | `contracts/mocks/USDCMock.sol`, `contracts/mocks/CUSDCMock.sol`          | USDC (6 decimals, open mint) and an OpenZeppelin `ERC7984ERC20Wrapper` (rate 1), like testnet                                                        |
| Ignition modules  | `ignition/modules/CubraLocal.ts`, `ignition/modules/CubraBscTestnet.ts`  | Both deploy on the in-process network. `CubraLocal` also deployed to a local node                                                                    |
| Exports           | `exports/abi/*.json`, `exports/abi.ts`, `exports/deployments.31337.json` | Final ABIs and local addresses (deterministic on a fresh `hardhat node`), with the build-info each contract was deployed from                        |
| Tests             | `test/*.ts`, `test/challenge/*`, `test/helpers/{cubra,model}.ts`         | 168 passing: unit, 64 randomized scenarios vs a BigInt model, privacy/ACL audit, HCU limits, challenger regressions and open PoCs                    |
| HCU report        | `HCU_REPORT.md` (`npm run hcu-report`)                                   | Every transaction measured; all within 15% of both limits; settlement step size 13                                                                   |
| Interface changes | `docs/interfaces/CHANGES.md`                                             | One breaking change (vault `setMarket` → `bindMarkets`); the rest additive. Read before building                                                     |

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
- **Withdraw:** encrypt for (contract = vault, user = wallet), `vault.withdraw(handle, proof)`. Sends cUSDC back; an amount above the balance sends 0 (no revert), and the balance drops only by what the token actually sent.
- **Vault trust:** `vault.markets()` is the only contract that may debit or credit, and `vault.owner()` is `address(0)` after the deploy. Show both on the Verify page.
- **Bets:** `betHidden(id, isYesHandle, amountHandle, proof)`: encrypt the ebool and the euint64 in ONE call for (contract = markets, user = wallet). `betPublic(id, isYes, amountHandle, proof)`. Not in the market's creation block (`CubraTooEarly`).
- **Market ids are 0-based**: `0 .. marketCount()-1`.
- **Close and resolution:** nothing to send at `closeTime`: the market reads `AwaitingOutcome`. Imported: the oracle calls `resolve(id, outcome)`. Community: the creator calls `proposeOutcome` before `deadlines(id).proposeBy`, then `finalize` after the challenge window. The minimum rule never shows up in public, and every market is resolved and settled.
- **Settlement (keeper):** call `settleStep(id, settleStepsPerTx())` until `state == Settled` (7); loop on the state, don't count calls, and re-read `settleStepsPerTx()` every pass (the admin may lower it). 64 steps: the first call does the setup (the sealed minimum check and the divisor, counted as 2 steps for margin) plus 11 steps, then 13 per call: **5 calls** per market with `feeBps = 0` (testnet), 6 with a fee (the fee setup runs alone). Met or not, the calls are the same. Passing a bigger `maxSteps` is safe (capped), a smaller one too. Each call is about 8.3M HCU, 83% of the 5M depth limit at most (`HCU_REPORT.md`).
- **Claims:** `claim(id)` once per position, in `Settled` (a payout, or the exact stake back if the sealed minimum wasn't met) or `Voided` (refund); a second `claim` reverts. After the claim, the account may decrypt `minimumMetHandle(id)` (user decryption, contract = markets) to tell "lost" from "refunded". **Keeper:** `claimFor(id, account)` for every position once a market is Settled or Voided (no-op if already claimed), so claims reveal nothing. List the positions with `bettorsOf(id, offset, limit)` (pages of any size up to `bettorCount(id)`), not with logs. Read `payoutOf(id, account)` and decrypt as the account.
- **Deadlines:** `deadlines(id)` → `(proposeBy, challengeUntil, voidableAfter)`. `proposeBy` = `closeTime + creatorDeadline()` for community markets. `voidableAfter` is when `finalize(id)` may void the market in its current state (AwaitingOutcome, Challenged: `closeTime + resolutionTimeout()`; Resolved, Settling: outcome + `settlementTimeout()`), else 0. The keeper may call `finalize` once it passes.
- **States:** Open 0, Voided 1, AwaitingOutcome 2, Proposed 3, Challenged 4, Resolved 5, Settling 6, Settled 7.
- **ACL check (verifiability):** `sealedHandles(id)` returns pool, counter and multiplier handles; `ACL.isAllowed(handle, x)` is false for every account except the markets contract, and `ACL.isAllowedForDecryption(handle)` is false for every handle the contracts hold: nothing is ever public. `minimumMetHandle(id)` is allowed to the markets contract and to each account that has claimed in the market, nobody else. ACL address per chain is in `exports/deployments.<chainId>.json` → `zama.acl`. `test/Privacy.ts` does this check, plus an audit of every ACL `Allowed` event in a full lifecycle; a script over real testnet logs can reuse its logic.
- **Source verification:** Ignition compiles each contract in its own isolated job (production profile), so the metadata hash at the end of the deployed bytecode differs from `artifacts/` (`hardhat build`); the executable code is identical. Verify against the build-info named per contract in `exports/deployments.<chainId>.json` → `contracts.<Name>.buildInfo`.
- **Gas/timing:** in the cleartext mock, gas varies with values (it stores cleartexts); the tests compare the sequence of FHE operations and events instead, which is what the real chain shows. A covered and an uncovered bet, and a winning and a losing claim, are identical in that sequence.
- The `CUSDCMock` and `USDCMock` ABIs also fit the testnet tokens (same OpenZeppelin functions; testnet `USDCMock.mint(address,uint256)` is open for small amounts).

## Tests (npm test, 198 passing: 196 tests plus the two helper modules the runner counts; about 8 minutes)

| File                       | What it checks                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `test/CubraVault.ts`       | 20: one-tx deposit, over-balance deposit/withdraw moves 0, operator deposit, hook only from the token, withdraw from an under-funded vault (M-03), markets-only debit/credit + ACL, the one-time binding, owner gone, two-step ownership                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `test/Rounds.ts`           | 14 (Phase 2): 5 wallets → 5 profiles over 2 rounds (one wallet funds 2 profiles, one profile is funded by 2 wallets; one slot per wallet per round) with exact totals; slot handles allowed to the vault only; claims and payouts have the same logs and HCU whether they match or miss; double claim credits 0; close rules (minimum, window, full round, next round); bad round parameters; empty data = Phase 1; copied deposit data; an uncovered round deposit is 0; reused withdrawal or bet inputs revert; round data can't be used outside a deposit; withdrawal rounds in cUSDC and USDC (unwrap finalized with the public decryption, one-time address; a second payout reverts; the unwrap id on-chain); only the profile picks the mode; full flow wallet → round → profile bets → settle → keeper claims → withdrawal round → payouts, with an audit of every ACL grant and public decryption; event fields |
| `test/CubraMarkets.ts`     | 58: parameters, creation limits, both bet kinds, no bet in the creation block, the minimum rule's counting, the sealed minimum (no public check; unmet markets resolve, settle and refund exactly through the claim; a refund looks like a payout; `met` allowed only to claimers; empty and one-sided markets; no fee when unmet; community deadline from close), both resolution paths, bonds (L-01), deadlines, timeout voids, settlement, claims, claimFor, the bettor list, admin                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `test/Lifecycle.random.ts` | 64 seeded scenarios (744 bets: 39 met the minimum, 25 missed it, of which 24 were settled and refunded through the claim, 5 timeout voids, 11 community, 10 with a fee, 250 claims made by the keeper or another bettor) vs the BigInt model; invariants: payouts ≤ pool, winner ≥ stake, rounding bound, exact refunds, each claimer decrypts the right `met`, `bettorsOf` = the distinct bettors in first-bet order                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `test/Privacy.ts`          | 10: every ACL grant in a full lifecycle (a met and an unmet market, own and keeper claims) goes to the contract or the data's owner; nothing is ever made publicly decryptable; `met` only to the contract and to claimers; nobody can decrypt pools, counters, q or others' stakes; event fields allowlist                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `test/Hcu.ts`              | 7 (Phase 2 rounds at 40 slots from 40 distinct addresses, refund and cancel included): every transaction under 85% of both limits, met and unmet, with and without a fee; 16 steps per call hit `HCUTransactionDepthLimitExceeded`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `test/challenge/*.ts`      | 17: the challenger's files. 15 regression tests (C-01 ×4 with the challenger's EvilMarket, M-03, H-01 ×3 including CheckRequested, H-02, L-01, L-02, and in `Phase2.ts`: P2-M-05 ×2 (third-party payout then finalize from the on-chain unwrap id after a restart; no repeated probing), flooding from one wallet or profile, stuck deposit refund, stuck withdrawal cancel) that pass when the fix holds; 2 PoCs for open problems (H-03, M-01) that pass while the problem exists. All run against the Phase 2 vault                                                                                                                                                                                                                                                                                                                                                                                                   |

The H-02 regression (`test/challenge/Inference.ts`) runs the challenger's market twice from the same snapshot: once with the hidden bettors on No (minimum met), once on Yes (not met). Every log of every transaction, every view and every public value is identical in both runs; only the bettors' own decryptions differ.

## Known gaps

- **Phase 2 leaks and limits** (also in the report to the coordinator):
  - **Round flooding** is limited, not removed. One slot per wallet per deposit round, and one per profile per
    withdrawal round, forces the flooder to use many addresses, each with its own public shield (or vault balance)
    and gas. A flooder with many wallets still knows which slots are theirs.
  - **Stuck rounds** are fixed: `refundDeposit` and `cancelWithdrawal` after `stuckTimeout()` (24 h on testnet).
  - **USDC payouts.** The amount paid to each USDC destination is public (by design, as any unshield). The mode of
    each request is public (`WithdrawalRequested.toUSDC`).
  - **Gas difference.** A first-ever balance or destination costs one more trivial encryption. That state is public
    anyway and does not depend on whether a slot matched.
- Checked on BSC testnet, Dec 25 (read-only): the cUSDCMock implementation (`0xc220…6795`) contains the selectors
  for `unwrap(address,address,bytes32)` (`0xe8c15fd4`), `finalizeUnwrap(bytes32,uint64,bytes)`, `wrap`,
  `confidentialTransferAndCall` (both forms), `setOperator` and `isOperator`. A live unwrap is still the real check.
- **Open:** H-03 (no way to close betting early once an outcome is known; on hold, the founder is considering an
  automatic oracle) and M-01 (puppet wallets on both sides make the minimum and can infer a lone bettor's stake from
  their own payouts; not assigned). Their PoCs in `test/challenge/` still pass.
- **What claimers learn:** every bettor who claims in a settled market may decrypt whether the minimum was met
  (founder's decision). Anyone holding a position therefore learns that one bit after settlement; nobody else does.
- **Residual trust in the deploy itself:** whoever deploys chooses the contract the vault is bound to, in the same
  deploy. Anyone can check it afterwards: `vault.markets()` must be the exported CubraMarkets (verified source),
  and `vault.owner()` must be `address(0)`.
- Nothing deployed to BSC testnet (needs the founder's key and the coordinator's go-ahead). `ignition/parameters/bsc_testnet.json` holds zero-address placeholders on purpose: the deploy reverts until `oracle` and `admin` are filled in. After the deploy, keep `ignition/deployments/chain-97/` in git (`.gitignore` already keeps it).
- HCU is measured on the mock with Zama's price table; confirm on testnet after the deploy (the mock's HCULimit enforces the same 20M/5M limits).
- The testnet cUSDCMock implementation's source could not be checked against OpenZeppelin 0.5.3 (Sourcify refused the proxy); its selectors match. A live testnet deposit is the real check.
- No fee sweep: fees (0 on testnet) accrue in an encrypted total nobody can decrypt, on purpose (a readable per-market fee would reveal the losing pool).
