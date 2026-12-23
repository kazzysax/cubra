# Cubra: challenger findings

By the challenger agent, Dec 22, 2026. Scope: `contracts/` (CubraVault, CubraMarkets, mocks), `services/` (keeper, e2e, verify:acl), `app/`, and their dependencies. The yardstick is `docs/CONFIDENTIALITY.md`: "If code and this doc disagree, that is a bug."

Every finding below comes with a PoC test I ran, a script I ran, or a file:line reference. The PoC tests are in `contracts/test/challenge/`, run with `npm test`, and are named `challenge: …`. Each one **passes when the problem is real**. Builders' code was not changed.

| Id | Severity | Title |
|---|---|---|
| C-01 | Critical | The vault owner can authorize any contract as a "market". That contract can read any user's exact balance, move it, mint balance from nothing, or freeze claims |
| H-01 | High | No way out of `CheckRequested`, `Resolved` or `Settling`: a KMS or HCU failure locks every stake forever |
| H-02 | High | The public "minimum met" bit, combined with shown sides, tells everyone the side of hidden bettors |
| H-03 | High | Betting stays open after an outcome is known, and no one can close a market early |
| M-01 | Medium | Puppet wallets defeat the minimum rule cheaply. The "app warns near the minimum" claim is not implemented |
| M-02 | Medium | Only winners have a reason to claim, so the set of claimers reveals hidden sides after settlement |
| M-03 | Medium | `withdraw` ignores the amount the token actually transferred |
| M-04 | Medium | `verify:acl` proves less than it says |
| M-05 | Medium | UI and doc privacy sentences that the code does not back up |
| L-01 | Low | Free force-void of a correctly proposed community market when the oracle is slow |
| L-02 | Low | Same-block handle collision: the first bettor is ACL-allowed on the pool handles |
| L-03 | Low | Cash out does not warn that unshielding what you just withdrew makes the withdrawal amount public |
| L-04 | Low | Keeper spam: unlimited cheap community markets, and the keeper acts on every one |
| L-05 | Low | Instant, single-step admin and oracle changes; forfeited bonds go to the admin |
| L-06 | Low | The deployment record is not reproducible as written (dirty tree, older commit) |
| L-07 | Low | `services` local runs share one run record across ports |
| I-01…I-08 | Info | Dependency pins, bundle, Zama upgradeability, license, UI glitches, mock gas |

---

## C-01 · Critical · The vault owner can make any contract a "market" and read, move, mint or freeze anyone's balance

**Where:**
- `contracts/contracts/CubraVault.sol:115-119`: `setMarket` is `onlyOwner`, takes effect instantly, and has no timelock and no user consent.
- `CubraVault.sol:100-105`: `debit` debits any account the market names.
- `CubraVault.sol:109-112`: `credit` credits any amount the market holds ACL access to.
- `contracts/ignition/modules/CubraBscTestnet.ts:28-29`: one-step `transferOwnership` (Ownable, not Ownable2Step).

**What's wrong.** `debit(account, amount)` returns `select(balance >= amount, amount, 0)` and grants the caller transient access to the result. An authorized market can therefore compare the result with what it asked for, `FHE.eq(got, ask)`, and learn whether `balance >= ask`. It then credits the amount back, so the balance is unchanged. Asking bit by bit, from the top bit down, recovers the exact balance: 32 bits in 4 transactions in the PoC, which covers balances up to 4,294 cUSDC; all 64 bits take 8. `FHE.allow` then hands the result to any address.

The same authorization also lets that market:
- `credit(anyone, asEuint64(X))`: mint balance from nothing, which `withdraw` then pays out of everyone else's cUSDC;
- `debit(victim) → credit(attacker)`: move anyone's balance.

De-authorizing the real markets contract freezes every bet and claim.

Learned balances taken before and after a bet or claim give exact stakes and payouts. Payouts combined with outcomes give pools and sides.

The `MarketAuthorized` event is the only trace. The ACL check on the victim's balance handle stays clean, because the victim gets a new balance handle that only they are allowed on.

**This contradicts:**
- CONFIDENTIALITY §2: the Cubra team "holds no decryption rights";
- §3: balances are "Never made public, in any phase";
- the "Who can NOT decrypt" line, which lists "the Cubra team";
- §7 rule 6;
- `app/src/lib/privacy.ts:54-55` (`CANNOT_DECRYPT`);
- `app/src/components/WhoCanSee.tsx:52` ("The Cubra team … can't decrypt any of it").

**Reproduction.** `contracts/test/challenge/AdminPower.ts` (uses `test/challenge/EvilMarket.sol`):
- `challenge: a market the admin authorizes learns any user's exact vault balance and hands it to a team address, leaving the balance unchanged and the ACL check on the balance handle clean`. The victim's 67,123,456 is recovered exactly in 4 probe txs plus a reveal.
- `challenge: a market the admin authorizes mints vault balance from nothing; withdraw pays it out of other users' cUSDC and the last user to withdraw silently gets 0`.
- `challenge: a market the admin authorizes moves any user's whole balance to another account`.
- `challenge: the admin can freeze every claim and bet by de-authorizing the markets contract (stakes stay locked)`.

I also ran it against a live local stack, the same deployment the app uses, with `review/challenge/scripts/admin-attack-local.mts`:
1. The admin deployed EvilMarket and called `setMarket(EvilMarket, true)`.
2. It probed bettor #2 in 4 txs plus a reveal (365 ms).
3. The admin decrypted **25000000**, which matched bettor #2's own decryption exactly.
4. The admin called `setMarket(EvilMarket, false)`.

`npm run verify:acl -- --port 8562` afterwards still printed **`30/30 checks OK across 4 market(s)`**, exit 0. See M-04.

**Suggested fix.** In order of preference:
1. Make the market set immutable. Pass the markets address to the vault's constructor (deploy with CREATE2 or a precomputed address), or allow one `setMarket` call and then lock it forever (`marketsLocked = true`, emitted). Then `transferOwnership` to `address(0)` or drop Ownable from the vault.
2. If more markets contracts are needed later, put `setMarket` behind a public timelock of at least 7 days, longer than any withdrawal takes. Users can then leave before a new market goes live. Show pending authorizations on the Verify page.
3. Per-user opt-in, like ERC-7984 operators: a market can debit only accounts that approved it.

Whatever you choose, use Ownable2Step everywhere.

Until it is fixed, the UI and the doc must say plainly: "the vault owner can authorize contracts that can read and move balances". Add an `isMarket` / `MarketAuthorized` check to `verify:acl` and to the Verify page (see VERIFY.md).

---

## H-01 · High · No exit from `CheckRequested`, `Resolved` or `Settling`: stakes can be locked forever

**Where:**
- `contracts/contracts/CubraMarkets.sol:386-398`: `finalize` handles only `Proposed`, `AwaitingOutcome` and `Challenged`.
- `CubraMarkets.sol:305-342`: `requestMinimumCheck` / `finalizeMinimumCheck`.
- `CubraMarkets.sol:443-447, 500-502`: the step budget is `min(maxSteps, 13)`, and `_settleStepsPerTx()` is a hard-coded constant.

**What's wrong.**
- **Minimum check.** Once `requestMinimumCheck` runs, the market can only move on with a KMS-signed proof. If the KMS or relayer never answers (an outage, a key rotation, a deprecated relayer endpoint), the market stays in `CheckRequested` and `voidableAfter` is 0.
- **Settlement.** One step of 13 costs about 4.16M HCU depth, 83% of the 5M per-tx depth limit (`contracts/HCU_REPORT.md`). The limit lives in Zama's upgradeable `HCULimit` (testnet implementation `0x420e…0d58`, owner `0xE3c1…8d17`), and mainnet limits are not published. If the limit drops, or the HCU price of `select`, `ge` or `sub` on euint128 rises by about 20%, every `settleStep` reverts and there is no fallback.

In both cases nothing can void or claim, and stakes stay locked.

**Reproduction.** `contracts/test/challenge/Liveness.ts`:
- `challenge: if settleStep ever exceeds the chain's HCU limit, a resolved market is locked forever: no void, no claim, and the step size is a constant`. The harness sets 16 steps, standing in for a chain that charges about 1.21× depth. After 365 days the market is still `Settling`, and `finalize` and `claim` revert with `CubraWrongState`.
- `challenge: a market whose minimum-check proof never arrives (KMS or relayer down) stays in CheckRequested forever with every stake locked`.

**Suggested fix.**
- Honor `maxSteps` as given, with an upper cap of 64 and no lower clamp. The keeper can then fall back to 6, 3 or 1 steps per tx when an estimate fails. If a cap is needed, make it admin-settable with a floor of 1. Lowering it does not hurt anyone.
- Add a universal timeout. If a market is in `CheckRequested`, `Resolved` or `Settling` for more than N days (for example 14), `finalize` voids it and everyone is refunded their encrypted stakes. Refunds need no division and stay cheap.
- Test both paths.

---

## H-02 · High · The public "minimum met" bit plus shown sides reveals hidden sides

**Where:**
- `CubraMarkets.sol:305-342`: the bit;
- `CubraMarkets.sol:248-265`: `BetWithSide` events;
- `CubraMarkets.sol:222-245`: `Bet` events. Participation is public.

**What's wrong.** Everyone can see three things:
1. who bet (every `Bet` / `BetWithSide`);
2. which bettors showed which side;
3. at close, whether at least 3 qualifying bettors are on each side.

A bettor who only ever showed Yes cannot count on No. So if `met` is true and exactly `3 − shownNo` accounts have hidden bets, all of them must be on No. Each must also hold at least 1 cUSDC on No. Similar constraints follow when the result is "not met".

This is certain, not statistical. It breaks CONFIDENTIALITY §3 "Your side … hidden by default" and the bet copy "nobody can tell which side you took" (CONFIDENTIALITY.md:52). The leak is not listed in §4.

**Reproduction.** `contracts/test/challenge/Inference.ts`: `challenge: the public "minimum met" bit plus the shown sides tells everyone the side of every hidden bettor`. There are three public Yes and three hidden bettors. An observer using only events and the bit deduces that all three hidden bettors are on No, and the cleartext DB confirms it.

**Suggested fix.**
- Document it in §4 now.
- In the ticket, warn when a market has few hidden bettors: "with only N hidden bettors, your side may be deducible".
- Pick at least one structural fix:
  - count only hidden bets toward the minimum;
  - require the minimum among hidden bettors, for example 3 hidden bettors on each side or N hidden bettors in total;
  - or stop revealing the bit and void on an encrypted `select` instead. Payouts can be computed as `select(met, payout, refund)`, so the bit never needs to be public. This also removes the only public value.

---

## H-03 · High · Betting stays open after the outcome is known, and no one can close early

**Where:**
- `CubraMarkets.sol:267-271`: betting is open until `closeTime`.
- `CubraMarkets.sol:347`: `resolve` requires `AwaitingOutcome`, which needs a minimum check, which needs `closeTime`.
- The ABI has no `closeNow` or `pause`.
- `services/markets/curated.md`: 10 of the curated markets are marked "⚠ Can be decided on any day".

**What's wrong.** If the outcome becomes known before `closeTime` (BTC touches $50k, a leader leaves office), anyone can bet the known side until close. Pools are sealed, so honest bettors cannot even see it happening. The late bettor takes the losers' money and dilutes honest winners.

**Reproduction.** `Inference.ts`: `challenge: once an outcome is known before closeTime, a late bettor takes the losers' money and nobody can close the market early`:
- `resolve` reverts while the market is Open;
- there is no early-close function in the ABI;
- a late 100 cUSDC on Yes is paid more than 113;
- an honest Yes bettor's 10 cUSDC payout falls below 6.

**Suggested fix.**
- Add `closeNow(id)`, callable by the oracle and by the creator for community markets. It sets `closeTime = block.timestamp`, so bets placed after the event are refused. The oracle service should call it the moment an "any day" event resolves.
- Stronger option: add `outcomeTime` and refund bets placed after it (`settle` sums only `stake[t <= outcomeTime]`). This needs encrypted per-bet timestamps, so keep it for later.
- Until then, drop or shorten the 10 ⚠ markets.

---

## M-01 · Medium · Puppet wallets beat the minimum rule; the promised warning does not exist

**Where:**
- `CubraMarkets.sol:286-300`: a wallet counts once per side, so one wallet betting on both sides counts on both.
- `docs/CONFIDENTIALITY.md:71`: "the app warns on markets close to the minimum".
- `app/src/lib/privacy.ts:81-82`: `NEAR_MINIMUM` is generic text shown only on the Verify page. No market page or ticket warns.

**What's wrong.** Three puppet wallets, each betting 1 on Yes and 1 on No, already make "3 per side" true. One puppet adds a large Yes stake. With a single real bettor, that puppet's payout gives away the real bettor's side, and their stake to within 0.001 cUSDC.

The rule costs the attacker about 6 cUSDC, and most of it comes back as winnings.

**Reproduction.** `Inference.ts`: `challenge: three puppet wallets betting on both sides satisfy the minimum rule and learn a lone real bettor's hidden side and exact stake`. Alice's 37.654321 on her hidden side is recovered from the 50-cUSDC puppet's payout:
- `r < (Y+N)/Y` tells the side;
- `A = N/(r−1) − Y` gives the stake within 1,000 micro.

**Suggested fix.**
- Participation is already public, so show the number of distinct bettor addresses per market (from events, or a `bettorCount` view).
- Warn in the ticket below a threshold, for example fewer than 10 wallets: "small market: with few bettors your stake can be worked out".
- Change the doc to describe what the app actually does.
- Optional: count a wallet only on the side where it has more stake, so one wallet cannot satisfy both sides. This is FHE-computable at close, at extra HCU cost.

---

## M-02 · Medium · Only winners claim, so the claimers reveal the hidden sides

**Where:**
- `CubraMarkets.sol:507-528`: `claim` is per-user and emits `Claimed(id, account)`.
- `contracts/contracts/interfaces/ICubraMarkets.sol`: the docstring says "a claim does not reveal who won".
- `app/src/routes/Market.tsx:462-464`: "Claim payout" is offered to every position, losers included.

**What's wrong.** The contract does the same work for winners and losers, so a single claim reveals nothing. But a loser who claims pays gas to receive an encrypted 0. Rational losers do not claim, and the app does not ask them to. After settlement, `Claimed` events plus the public outcome sort bettors into likely winners and likely losers. That reveals hidden sides after the fact, and it gets more accurate over time.

**Reproduction.** Code reading. The event at `CubraMarkets.sol:527`, the UI flow at `Market.tsx:462-464`, and the e2e run where all six bettors claim, which is not what real users do.

**Suggested fix.**
- Add permissionless `claimFor(id, account)`, which credits only the account's own vault balance. The keeper then calls it for every position in a settled market, so claim events carry no information.
- Or settle positions in batches inside `settleStep`.
- Until then, say in §4 that "whether you claim can hint at whether you won".

---

## M-03 · Medium · `withdraw` ignores the amount the token actually transferred

**Where:** `contracts/contracts/CubraVault.sol:84-93`. `_token.confidentialTransfer(msg.sender, sent)` returns the amount actually transferred, which is 0 if the vault's cUSDC is short. The vault drops that return value, and the user's balance has already been reduced by `sent`.

**What's wrong.** If the vault is ever insolvent (C-01 minting, or any future bug), a withdrawing user loses their balance and receives nothing, with no error. Zama's guidance is to credit or debit what a transfer returns.

**Reproduction.** `AdminPower.ts`: `challenge: … the last user to withdraw silently gets 0`. Bob's vault balance goes to 0 and his wallet is unchanged.

**Suggested fix.**
```solidity
euint64 transferred = _token.confidentialTransfer(msg.sender, sent);
_setBalance(msg.sender, FHE.add(_balances[msg.sender], FHE.sub(sent, transferred)));
```
`FHE.sub(sent, transferred)` is 0 when the transfer is whole. Grant transient access on `transferred` as needed. Add a test with an under-funded vault.

---

## M-04 · Medium · `verify:acl` proves less than it claims

**Where:**
- `services/verify/acl.ts:1-14`: the header says pools, counters and the multiplier are "decryptable by NOBODY".
- `acl.ts:54-75`: the parties checked are admin, oracle, keeper, creator, vault and bettors from events or `--accounts`.
- `acl.ts:106`: the minimum bit is always reported OK.
- `contracts/contracts/CubraMarkets.sol:611-617`: `sealedHandles` does not expose the divisor, the remainder or the per-position counted flags.

**What's wrong.** `ACL.isAllowed(handle, X)` is checked only for the chosen list of X. A grant to any other address is invisible: a team wallet, a contract, or the EvilMarket from C-01. The tool does not scan ACL `Allowed` events. It does not check vault balances. It does not check `isMarket` or `MarketAuthorized`, which would expose C-01. It cannot see some sealed handles at all.

On testnet, the public RPC refuses `eth_getLogs`, which I confirmed read-only ("Request exceeds defined limit"). Bettors must then be passed by hand.

**Reproduction.** On my local stack, after the C-01 live attack, `npm run verify:acl -- --port 8562` printed `30/30 checks OK across 4 market(s)` and exited 0.

**Suggested fix.**
- Scan the ACL contract's `Allowed(caller, account, handle)` events (or `AllowedForDecryption`) for every sealed handle of every market. Use an RPC that serves logs, or BscScan's logs API with a user-supplied key, and flag any account that is not the owner of that data.
- Add vault checks:
  - `isMarket` for every `MarketAuthorized` address ever emitted;
  - `owner()`;
  - that no address other than the user is allowed on a sample of balance handles.
- Expose `divisor`, `remainder` and the counted flags in a view.
- Change the wording to "not decryptable by any of these N addresses", and list them.

---

## M-05 · Medium · Privacy sentences that the code does not back up

**Where and what:**
- **"costs the same gas"**
  - Where: `docs/CONFIDENTIALITY.md:54`; `app/src/lib/privacy.ts:66-67` (`FAILED_BET`).
  - Problem: on the local mock, an over-balance bet costs 159,182 less execution gas (8 × 19,900 for zero cleartexts stored by the mock). A hidden Yes and a hidden No differ by 27,900. On testnet the executor stores no values, so the gas should be equal, but nobody has measured it. My smoke script measures it (TESTNET_PLAN T-4).
  - Fix: keep the sentence only after T-4 passes on chain 97. Add "on BSC testnet; the local mock's gas differs".
- **"the Cubra team … can't decrypt"**
  - Where: `privacy.ts:54-55`, `WhoCanSee.tsx:52`, CONFIDENTIALITY §2 and §3.
  - Problem: false while C-01 stands.
  - Fix: fix C-01, or state the owner power.
- **"Permits are scoped to Cubra contracts and short-lived"**
  - Where: `privacy.ts:91`, CONFIDENTIALITY.md:74.
  - Problem: the permit also covers cUSDC, which is Zama's token, not a Cubra contract (`app/src/chain/actions.ts:194`). The permit lasts 1 day (`app/src/config/mode.ts`), but the SDK's ML-KEM transport key pair kept in IndexedDB lasts the SDK default of 30 days, because `transportKeyPairTTL` is not set in `app/src/chain/zama.ts:14-20`.
  - Fix: say "Cubra contracts and cUSDC", and set `transportKeyPairTTL: 86400`.
- **"the app warns on markets close to the minimum"**
  - Where: CONFIDENTIALITY.md:71.
  - Problem: not implemented (M-01).
  - Fix: build it or reword.
- **Hidden sides, "nobody can tell which side you took"**
  - Where: CONFIDENTIALITY.md:52.
  - Problem: not true near the minimum (H-02) or after claims (M-02).
  - Fix: add both to §4.

---

## L-01 · Low · Free force-void of a correctly proposed community market

**Where:** `CubraMarkets.sol:364-398`. `challenge` posts the bond and moves the market to `Challenged`. If the oracle has not decided within `RESOLUTION_TIMEOUT` (30 days), `finalize` voids the market and returns **every** bond, the challenger's included.

**What's wrong.** A challenger can wrongly challenge a correct proposal at no cost. If the oracle is slow, the market is cancelled and the challenger gets their bond back. On testnet, bonds are free to mint.

**Reproduction.** `Liveness.ts`: `challenge: anyone can cancel a correctly proposed community market for free if the oracle does not decide the challenge within 30 days (the challenger gets the bond back)`.

**Fix.** On a timeout void from `Challenged`, send the challenger's bond to the creator (whose proposal stood unrefuted), or keep it. Alternatively, have the oracle service alert on every challenge.

## L-02 · Low · Same-block handle collision gives the first bettor ACL on the pool handles

**Where:** FHEVM handle derivation is deterministic per block: `keccak(op, inputs, …, blockhash(n−1), timestamp)`, with no caller and no nonce. `CubraMarkets.sol:183-217` initializes pools to `asEuint64(0)`, and the first bet computes `add(zero, amt)` for both the pool and the stake.

**What's wrong.** When a market is created and first bet on in the same block, `poolYes == stakeYes` (the same handle). The first bettor is ACL-allowed on the pool handle and can grant it onward. The value is only that bettor's own stake, and the next bet moves the pool to a fresh handle. So nothing secret leaks, but a correct auditor sees "pool allowed to a bettor".

**Reproduction.** `Inference.ts`: `challenge: when a market is created and first bet in the same block, the first bettor is ACL-allowed on both pool handles (deterministic handles), so the public ACL check reports a pool as decryptable`.

**Fix.** The collision happens because the pool's zero and the stake's zero are both `asEuint64(0)` in the same block, so they get the same handle. The simplest fix is to refuse bets in the creation block: store `createdBlock` and require `block.number > createdBlock`. It is public and cheap. Otherwise, teach verify:acl that a pool handle equal to the bettor's own stake handle is this expected edge case.

## L-03 · Low · Cash out does not warn that it links the hidden withdrawal to the public unshield

**Where:** `app/src/routes/Money.tsx:224-273`. Withdraw ("Amount Sealed") is followed immediately by Unshield, and the unshield amount is public. `TIMING_TIP` is shown only under "Add funds".

**What's wrong.** Unshielding exactly what you just withdrew makes the "sealed" withdrawal amount public, and with it the change in your Cubra balance.

**Fix.** Show the timing tip under Cash out too ("don't unshield the exact amount you just withdrew, and wait a while"), and pre-fill nothing.

## L-04 · Low · Keeper spam

**Where:** `services/keeper/core.ts`. Each pass reads every market with `getMarkets` and acts on each one. `createCommunity` is open to anyone who posts the bond, which costs nothing on testnet.

**What's wrong.** Thousands of empty community markets make the keeper:
- scan all of them;
- send `requestMinimumCheck` for each at close;
- fetch a public decryption for each.

That drains keeper gas and delays real markets.

**Fix.** Skip markets with no bets (the minimum is certain to be unmet: void cheaply, or let anyone void with no FHE). Prioritize curated markets, and cap per-pass work.

## L-05 · Low · Instant single-step admin powers

**Where:**
- `CubraMarkets.sol:540`: `setOracle`, instant;
- `CubraMarkets.sol:402-407`: `resolveOverdue` sends the creator bond to `owner()`;
- both contracts use `Ownable`, not `Ownable2Step`.

**What's wrong.** The oracle can be swapped instantly and resolves any imported market arbitrarily. That is a disclosed trust assumption (`ORACLE_TRUST`). The team also benefits from forfeited bonds. A mistyped `transferOwnership` is permanent.

**Fix.**
- Use Ownable2Step.
- Put a timelock on `setOracle`.
- Send forfeited bonds to the market's bettors' fee pot or burn them, not to the admin.
- Make the oracle a published multisig, and show its threshold on the Verify page.

## L-06 · Low · The deployment record is not reproducible as written

**Where:** `contracts/exports/deployments.31337.json`. `git.commit` is `9d27e29…`, and `dirty: true`.

**What's wrong.** The commit it names predates the contracts it describes, and "dirty" means the sources were uncommitted. A stranger cannot check out the code that was deployed.

On the positive side, `review/challenge/scripts/repro-check.mjs 31337` shows the build-info sources are identical to the current checkout, and recompiling them reproduces Ignition's runtime bytecode exactly, for all 4 contracts. That made it possible to test that the tool catches a wrong build. Contracts deployed from `artifacts/` instead of Ignition's build show `MISMATCH (only the metadata hash differs)` for USDCMock and CubraMarkets.

**Fix.** Deploy testnet from a clean, committed, tagged tree, then run `npm run export` so the record names a real commit with `dirty: false`. Publish the tag.

## L-07 · Low · Services share one local run record across ports

**Where:** `services/dev/local.ts`.
- `startNode` opens `services/dev/.run/node.log` with `'w'`.
- `deployLocal` rewrites `dev/.run/deployments.31337.json`, which `lib/network.ts:193-197` prefers over exports for every local port.

**What's wrong.** `npm run e2e -- --port 8561` truncated the log of another agent's dev:stack (8550) and rewrote the shared record. The addresses were the same, but `rpcUrl` changed to 8561.

**Fix.** Key the files by port, e.g. `dev/.run/<port>/…`.

## Info

- **I-01 · Dependencies.**
  - Pre-release SDK pinned exactly: `@zama-fhe/sdk` and `@zama-fhe/react-sdk` `4.0.0-alpha.20` (`app/package.json:26-27`, `services/package.json:26`), which pulls `@fhevm/sdk` 0.14.8.
  - Caret ranges in `contracts/package.json:57-58` (`@fhevm/hardhat-plugin-v3 ^0.14.1`, `@fhevm/sdk ^0.14.9`); the lockfile pins them.
  - Every lockfile entry resolves to `registry.npmjs.org`. Install scripts come only from `esbuild` and the optional `fsevents`.
  - Before mainnet, move to a stable SDK line (3.10.0 encrypted fine on chain 97 in research), or record why the alpha is required.
- **I-02 · Bundle.**
  - `app/dist` is 12 MB. About 9 MB of it is WASM assets and the encrypt worker: two `tfhe` builds (v1.5.3 and v1.6.2) and three `tkms` builds (v0.13.10, v0.13.20-0, v0.14.3).
  - These come from `@fhevm/sdk`, which chooses the version matching the network, and they load lazily (the `index` chunk references none). There is only one copy of each SDK package.
  - Fine for a demo. For mainnet, consider serving only the version chain 56 uses.
- **I-03 · Zama trust base** (read live from chain 97, `review/challenge/scripts/testnet-readonly.mts`):
  - ACL, FHEVMExecutor, KMSVerifier, InputVerifier and HCULimit are all ERC-1967 proxies.
  - The ACL owner is `0xE3c1b892…8d17`, itself a proxy contract.
  - cUSDCMock `0xbD87…9e78`, which will hold every Cubra deposit, is a UUPS proxy with the same owner.
  - So Zama's owner can upgrade the token and the ACL. That is fine to rely on, but say it in CONFIDENTIALITY §1. On mainnet, a different cUSDC applies.
- **I-04 · Mock = testnet versions.**
  - Testnet runs ACL v0.5.0, FHEVMExecutor v0.6.0, KMSVerifier v0.4.0, InputVerifier v0.2.0 and HCULimit v0.5.0. The local plugin runs the same versions, so HCU prices should match HCU_REPORT.
  - Limits: 20,000,000 HCU per tx, 5,000,000 depth.
  - The global per-block cap is 2^48−1, in effect none. On mainnet a real block cap would let anyone crowd out settlement in a block. The HCULimit whitelist exists for that.
- **I-05 · Mock gas leaks values.** The local mock stores cleartexts, so its gas depends on values (see M-05). Never use local gas to support a privacy claim.
- **I-06 · License.** `contracts/package.json` says `BSD-3-Clause-Clear`; the `.sol` files say `SPDX MIT`. Pick one.
- **I-07 · Stuck value by design.** Rounding dust and fees stay in the markets contract with no sweep. Say so, or add a sweep to a fixed address.
- **I-08 · UI.** During the app e2e, one settlement click showed a stale "step 13 of 64" before it refreshed (seen once, not reproduced).

Already checked and fine:
- every public decryption is checked with `FHE.checkSignatures` against the stored handle, and state moves on so it cannot be replayed (`CubraMarkets.sol:321-342`);
- the deposit hook accepts only the token (`CubraVault.sol:64-79`);
- no revert or branch on an encrypted value;
- every app input is encrypted for the right contract and user: bets for markets, withdraw for the vault (`app/src/chain/actions.ts`);
- the local connector is never in the testnet build;
- `telemetry: 'off'`;
- no analytics, console logging of values, or URL leaks in `app/src`;
- revealed values stay in memory only (`app/src/data/session.ts`);
- the keeper key comes from a file outside the repo or the env and is never logged (`services/lib/network.ts:106-126`);
- the keeper simulates before sending and holds a lock per chain and key;
- testnet deploy parameters that are zero revert (Ownable zero owner, `oracle == 0`).

---

## What the team can do to users (as deployed today)

| Who | Can | Users see it? |
|---|---|---|
| **Vault owner** (admin key) | Read any user's exact Cubra balance, and from it stakes and payouts. Move any balance to any account. Mint balance and drain the vault's cUSDC. Freeze every bet and claim. All through `setMarket` (C-01) | Only a `MarketAuthorized(market, true)` event. The ACL on the user's own handle looks clean |
| **Markets owner** (admin) | Replace the oracle instantly (`setOracle`). Import any market. Collect forfeited creator bonds | `OracleChanged` and `MarketCreated` events |
| **Oracle** (team multisig) | Resolve any imported market either way. Decide every challenge. Let a challenged market time out into a void. Cannot close a market early, even when it should (H-03) | The outcome event, which is public |
| **Keeper** (anyone) | Only delay: it cannot forge a minimum bit or a settlement step. If it stops, anyone can run the steps. A KMS outage or an HCU change locks markets with no way out (H-01) | Nothing to see |
| **Zama** (protocol owner) | Upgrade the ACL, executor, KMS verifier, HCU limits and the cUSDCMock that holds the funds (I-03). The KMS threshold, 7 of 13 on testnet, decrypts only what the ACL allows | On-chain upgrade events |
| **Anyone** | Deduce hidden sides near the minimum (H-02) or from claims (M-02). Run puppets to learn a lone bettor's stake (M-01). Bet after a known outcome (H-03) | — |

---

# Phase 2 review (Dec 23): rounds, profile, relayer

The question I was asked: can anyone link a wallet to its profile, or a profile to its withdrawal address, using chain data, the relayer, the app or timing, beyond the leaks CONFIDENTIALITY §5 already lists?

**Answer: yes.** Three of the links work without any of the listed leaks, and the PoCs below demonstrate them:
- the app makes each profile claim exactly the rounds its wallet deposited into;
- the app sends the wallet's and the profile's balance reads to its RPC provider together, in one HTTP request;
- the "split withdrawal" mode can be traced back to the profile.

These leaks are already listed in §5 and are not reported again here: round flooding, no cancel for stuck rounds, address(0) or vault destinations, public USDC amounts and modes, the unverified `unwrap(address,address,bytes32)` on testnet, and relayer IP metadata.

**What I reviewed:**
- `CubraVault.sol` (rounds), `services/relayer/{config,core,server}.ts`, `services/lib/{profile,rounds}.ts`, `services/e2e/phase2.ts` (read only), and the verify:acl Phase 2 part;
- in the app: `src/profile/*`, `src/chain/{profileChain,relayer,rounds,actions,ZamaBridge,wagmi}.ts`, `src/data/hooks.ts`, `src/routes/MoneyPhase2.tsx` and the Phase 2 part of `Verify.tsx`.

**What I ran:** all on my own node on 8600, after checking that account #0 had nonce 0. The node has been stopped.
- `review/challenge/phase2/linkage.mts`: real contracts and the SDK's cleartext transport; an observer that reads only public events.
- `review/challenge/phase2/rpc-batch.mts`: the app's wagmi transport, behind a logging proxy on port 8601.
- A testnet-mode, flag-off build of the app into the scratchpad (nothing was written in `app/`).

**How to reproduce:**
```
# in contracts/: ./node_modules/.bin/hardhat node --network hardhatMainnet --port 8600   (fresh node)
cd services
npx tsx ../review/challenge/phase2/linkage.mts --port 8600    # exit 0: every link the observer draws is correct
npx tsx ../review/challenge/phase2/rpc-batch.mts --port 8600  # exit 0: one HTTP body names the wallet and its profile
```

---

## P2-H-01 · High · The profile claims exactly its wallet's rounds, so intersecting rounds names the wallet

**Where:**
- `app/src/routes/MoneyPhase2.tsx`: `noteDepositRound(me.address, id)` after each deposit;
- `ClaimStep` lists `useMyDepositRounds()`, which is `depositRoundsOf(wallet)` in `app/src/data/hooks.ts:236-250`, and offers a Claim button for each of those rounds only.

**What is public:**
- `DepositedToRound(round, wallet)` and `DepositRoundClaimed(round, profile)` are public events.
- With the app, a profile's claimed rounds are exactly its wallet's deposit rounds. The depositor sets of those rounds therefore all contain the wallet.
- Intersecting the depositor sets over a profile's claimed rounds shrinks the candidates fast. A top-up (a second deposit to the same profile) is enough with rounds of 3.
- More generally, the subset test "this wallet's deposit rounds ⊆ this profile's claimed rounds" holds for the real pair and for few others. It holds even for users who deposit only once, which leaves them with the round's set at most.
- §5 says "the profile's claim can't be matched to any one of them". That is true for a single round only.

**Reproduction** (`linkage.mts`, part A):
- Rounds of 3 (the testnet minimum). W1 funds P1 twice, as people do when they top up, among 4 other users.
- The observer, using events only, prints `P1 claimed rounds 0, 1 -> candidate wallets {W1}` and `LINKED P1: W1 (correct)`.
- Part B shows that with flooding (already listed) the link takes one round: the attacker adds two deposits of 1 micro-USDC, and `real ones {W6}; real claimers {P6}` gives `LINKED P6 -> wallet: W6`.

**Fix (cheap, no contract change):**
- The profile claims every closed round since it was created that it has not claimed yet, not only its wallet's rounds.
- A claim of a round you have no deposit in credits 0, emits the same event, and is harmless (the e2e already checks that a double claim credits 0).
- The app can show "claiming N rounds so your wallet's rounds don't stand out". The relayer already pays the gas.
- At the very least, claim a random set of extra closed rounds of the same size as the real one.
- **Contract option:** `claimDepositRoundFor(round, profile)`, callable by anyone and crediting only `profile`, so the keeper claims every round for every known profile. Claimers then reveal nothing. HCU cost is one claim per profile per round; measure it with Hcu.ts.
- Also: do not close at the first closable moment (see P2-L-04), and say in §5 that several deposits to one profile shrink its set.

## P2-H-02 · High · The app sends the wallet ↔ profile link to its RPC provider in one HTTP request, every 10 s

**Where:**
- `app/src/chain/wagmi.ts` uses `http(BSC_RPC, { batch: true })`.
- `app/src/data/hooks.ts:186-197`, `useBalances()`, runs `Promise.all([usdcBalance(wallet), cusdcBalance(wallet), vaultBalance(profile)])`. It is mounted by `Wallet.tsx` (header) and `Ticket.tsx`, refetches every 10 s, and is also used on Money, Portfolio and Create.
- viem batches these calls into **one JSON-RPC POST** that holds the wallet's and the profile's addresses.
- Other code paths do the same:
  - `useMyDepositRounds()` sends the wallet's round list with `hasClaimedDepositRound(id, profile)`;
  - `Verify.tsx:473-496` sends `isAllowed(h, wallet)` and `isAllowed(h, profile)` in one `Promise.all`;
  - the profile's own transactions go from `profileChain.ts` (its own `http(BSC_RPC)`) to the same RPC, from the same IP.
- The Zama relayer sees the same link. In `ZamaBridge.tsx`, `decrypt` sends the wallet's and the profile's user-decrypt requests back to back from one browser.
- §5 lists only the Cubra relayer's metadata. The RPC operator (`bsc-testnet.bnbchain.org` by default) and Zama's relayer are not mentioned, and for them "we don't log IPs" isn't even a policy we control.

**Reproduction:** `rpc-batch.mts` prints `RPC operator saw 1 HTTP request(s); 1 of them name wallet 0x3C44… and its profile 0x99d8… together`, followed by the batch body: three `eth_call`s, two for the wallet (USDC and cUSDC) and one for the profile (vault `balanceOf`).

**Fix:**
- Never read wallet and profile data in the same query, transport or batch.
- Give the profile its own client with `batch: false` and, where possible, a **different RPC URL** (a second public BSC testnet endpoint). Route all profile reads (balances, positions, rounds, ACL checks) through that client, not through wagmi.
- Split `useBalances` into a wallet query and a profile query with different timers (jitter).
- In Verify, check the wallet and the profile in separate runs.
- Add "your RPC provider and Zama's relayer see requests from both your wallet and your profile; use a VPN or Tor, or your own RPC" to the §5 table.
- An e2e can assert the split: record the app's RPC bodies through a proxy and fail if any body names both addresses.

## P2-H-03 · High · The profile key is one unscoped `personal_sign`: any site can ask for it, and it is the same on every chain

**Where:**
- `services/lib/profile.ts` and `app/src/profile/key.ts` compute `profileKey = keccak256(signature)` over a fixed EIP-191 text.
- The text has no domain, chain id or vault address, and says "This doesn't send a transaction or cost anything".

**Risks:**
1. **Phishing equals full theft and deanonymization.**
   - Any website, or a fake "Cubra" site, can ask for the same signature. Wallets cannot warn: it is not EIP-4361 or EIP-712, so there is no origin check.
   - With the key, the phisher controls the profile (withdraws its balance anywhere) and derives every one-time key (`keccak(profileKey‖"withdraw"‖i)`).
   - The text tells users that signing is harmless.
2. **Same profile everywhere.** The same address and key exist on every chain and every future deployment. A testnet profile that is ever linked (H-01, H-02) stays linked on mainnet.
3. **No signature normalization.**
   - The app hashes the raw bytes (`key.ts`: any length). Services lowercases and requires 65 bytes. Neither normalizes `v` (27/28 vs 0/1) or low-`s`.
   - The same seed in another wallet app, a hardware path, or a smart-wallet signature (ERC-1271 or 6492, arbitrary length) gives a different key. The "sign twice" determinism check passes in one session, but the profile is lost on recovery unless the user kept the backup file.
   - Custodial and MPC wallets (embedded wallets) can compute the key themselves.

**Fix:**
- Sign EIP-712 typed data `{ app: "Cubra", purpose: "profile", chainId, vault, version }`, which wallets show with the requesting origin, or use an EIP-4361 message with `domain`.
- Change the text to say "Anyone with this signature controls your Cubra profile. Only sign on <domain>."
- Before hashing, parse with viem `parseSignature`, require 65 bytes, normalize `s` to low-s, and hash `r ‖ s ‖ yParity`. Refuse ERC-1271 or 6492 signatures for key derivation.
- Document that custodial wallets can derive the key.

## P2-M-01 · Medium · "Split withdrawal (same address)" links the profile to that address after two rounds

**Where:** §5 offers splitting to your own wallet. Each split is a `WithdrawalRequested(round, profile)` and a `PaidOut(round, wallet)`.

**What is public:** an observer intersects the requester sets of the rounds that paid the address. §5 says only "people see your wallet receiving from Cubra". That understates it: they see **which profile** paid it.

**Reproduction:** `linkage.mts`, part C. P1 pays W1 in two cUSDC rounds of 3, each time among other profiles paying one-time addresses. The output is `W1 was paid in withdrawal rounds 0, 1 -> candidate profiles {P1}` and `LINKED W1 <- profile: P1 (correct)`.

**Fix:**
- Make each split go to a new one-time address. Only one split should ever pay a reused address, and the app can enforce that by checking `hasBeenPaidOut` on earlier rounds before allowing the address.
- Otherwise warn in the UI: "after two splits to the same address, people can tell which profile paid it".
- Update §5.

## P2-M-02 · Medium · One-time addresses restart at index 0 on a new device: the "recover by signing again" path reuses addresses

**Where:**
- `app/src/profile/store.ts:119-138`: `nextOneTimeIndexFor` comes from `localStorage` only and defaults to 0. Only the backup file carries `nextOneTime`.
- §5 says you can "recover it on any device by signing the same message again". After such a recovery, or after clearing site data, or with two tabs or devices filing at once, the next withdrawal reuses one-time address 0 (then 1, …).

**What is public:** two withdrawals paid to one address are linked to each other, and with P2-M-01 to the profile. The funds are safe, because the same key controls the address.

**Fix:** before using index `i`, skip it if the address has any on-chain trace: nonce > 0, a non-zero cUSDC handle, a non-zero USDC balance, or `hasBeenPaidOut` true for any round this browser knows. These are cheap view calls; send them through the profile's own transport (H-02). Also reserve the index before sending, not after.

## P2-M-03 · Medium · The app gives one-time addresses no way to pay gas, so users will fund them from their wallet

**Where:**
- `MoneyPhase2.tsx:497` says "a one-time address needs nothing from you". `PayRow` offers "Export key to move the funds".
- The app never asks the relayer for gas for a one-time address: `requestGas` is called only for the profile, in `profileChain.ts:64`.
- Moving cUSDC or USDC from the address needs tBNB. The obvious source is the user's wallet, and that is a public wallet → one-time address transfer, which links them.
- `P2.warnBack` warns only about the opposite direction (one-time address → wallet).

**Fix:**
- Let the app request `/gas` for the one-time address, with a delay or jitter relative to the profile's own requests.
- Better: offer a "move to a new address" or "unshield to an address" action, signed by the one-time key, sent by the relayer.
- Add the warning "Don't send BNB from your wallet to a one-time address".

## P2-M-04 · Medium · Anyone can burn the relayer's payout and gas budgets for free, forcing users to wait or link

**Where:** `services/relayer/core.ts:195-220` and `config.ts:73-78`.

**What an attacker can do:**
- `/payout` accepts any `destination`. The relayer pays for each `payOut`, a full loop of `eq` and `select` over up to 40 slots.
- It refuses a round after `slots + 2` payouts (`core.ts:213`) and stops for the day after 200 (`:215`).
- An attacker who posts `slots + 2` random destinations as soon as a round closes blocks every real payout of that round through the relayer. About 5 rounds of 40 exhaust the day.
- The 429 message suggests that "the destination can call payOut itself". A one-time address has no gas, and funding it links (P2-M-03).
- `/gas` caps at 3 top-ups per address but 0.5 tBNB per day globally, so about 100 fresh addresses drain it and profiles can't claim or bet.
- CORS is `*` and there is no authentication.

**Fix:**
- `/payout` takes a signature from the destination over `(chainId, vault, round)`. The app can make it because it derives the one-time key; for a wallet destination, the wallet signs.
- Only one payout per (round, destination).
- Persist the counters (`payoutsPerRound` is lost on restart).
- `/gas`: a signature from the address, proof of work or a captcha, and a per-IP token bucket that is enforced but not logged.
- Keep a reserve of the daily budget for addresses that have already appeared on chain.

## P2-M-05 · Medium · USDC rounds: a third-party `payOut` leaves the unwrap unfinalized, and anyone can test destinations

**Where:**
- `CubraVault.payOut` (`:319-335`) can be called by anyone, for any destination, and again and again. It sets `_paid` but never checks it.
- The relayer finalizes only the unwraps that its own `payOut` requested: `pendingUnwraps` is filled from its own receipts (`core.ts:228-233`) and kept only in memory.

**What can go wrong:**
1. **A stuck unwrap.** If anyone else calls `payOut(R, D)` first in a USDC round, the relayer's `/payout` answers 409 "already paid", and nobody finalizes. D's USDC waits in cUSDC's pending unwrap until someone calls `finalizeUnwrap` with a KMS proof. The app has no button for that, and D has no gas.
   - Two cases cause this: (a) the destination is known, which is the case for wallet splits; (b) the relayer restarts (`pendingUnwraps` is lost) while unwraps are pending, which hits everyone.
2. **A membership test.** In USDC mode the burnt sum is made publicly decryptable. A call for a candidate address therefore reveals 0 or the amount, which answers "was this address a destination in round R?".
   - This goes beyond the listed "public USDC amounts": a probe on a non-destination costs one transaction, and a real cUSDC payout looks the same as a stranger's.
3. **Repeated calls.** Each emits another `PaidOut` and, in USDC mode, another unwrap of 0.

**Fix:**
- In `payOut`, add `require(!_paid[roundId][destination])`.
- Store the unwrap request id per (round, destination) in a view, so the relayer (or anyone) can finalize from chain state after a restart.
- Add a `/finalize` route in the relayer and a "finish payout" button in the app.
- Consider letting only the relayer or the destination trigger USDC-mode payouts: either `msg.sender == destination`, or an EIP-712 signature from the destination.

## P2-L-01 · Low · The flag-off build still ships Phase 2 code, and `.env` points testnet builds at a local relayer

**Where:**
- A testnet-mode build with `VITE_PHASE2=off`, made into the scratchpad, does drop the Phase 2 copy. These strings are absent: "Cubra profile v1", "Claim from the round", "Split withdrawal", "Deposit into a round".
- It still ships the Phase 2 code:
  - the profile key module (`key-*.js` with `profileKeyFrom`);
  - the profile store (`cubra.p2.det.` keys and the determinism check);
  - the relayer client (`/payout`) in `ZamaBridge-*.js`;
  - the round ABIs (`DepositedToRound`, `claimDepositRound`, `requestWithdrawal`).
- This contradicts `app/src/config/phase.ts`, which says "a deployed build doesn't show the reveal in its JavaScript either".
- `app/.env:12` sets `VITE_RELAYER_URL=http://127.0.0.1:8590` for every mode. The testnet bundle inlines it, bypassing `phase.ts`'s "No default on testnet". A testnet build made with the flag on would POST profile addresses to whatever listens on the user's localhost:8590.
- I found no Phase 2 request that fires with the flag off: the round queries are gated by `PHASE2 && READS_READY`. I checked this in the code only, not in a browser.

**Fix:**
- Load Phase 2 modules with `if (PHASE2) await import(...)`. Keep the round ABIs and the relayer client out of shared modules.
- Move `VITE_RELAYER_URL` from `.env` to `.env.local-node`.
- In the build script, add a grep that fails a flag-off build if it contains `claimDepositRound` or `/payout`.

## P2-L-02 · Low · The app and services derive different profile names

**Where:**
- `services/lib/profile.ts` uses 64×64 word lists (`ADJECTIVES_V1`, `ANIMALS_V1`) and says the "word lists are part of the protocol".
- `app/src/profile/key.ts` uses different 32×32 lists.

**Effect:** the same profile has one name in the app and another in keeper, relayer or e2e output. Support or "verify my profile" flows will disagree.

**Fix:** share one list. Better, make the app import `services/lib/profile.ts` as the file itself says it can.

## P2-L-03 · Low · The deposit round id is guessed when the receipt has no logs

**Where:** in `app/src/chain/actions.ts:163-179`, if the receipt has no logs, `depositToRound` records `open.slots > 0 ? open.id : open.id - 1n`, read after the transaction.

**Effect:** a round that auto-closed at 40, or another deposit landing in between, gives the wrong round. The profile then never claims its real round from this device, and the money waits.

**Fix:** decode `DepositedToRound` from the receipt, or read `currentDepositRound` in the block before the transaction and recheck after it. If the id can't be determined, show "find my round" instead of guessing.

## P2-L-04 · Low · Rounds close at the first moment they can, so sets stay near the minimum

**Where:**
- The keeper and relayer `tick` close any closable round.
- `/payout` also closes any closable round (`core.ts:205`), so any POST, a junk one included, closes it.
- `_closable` requires the minimum (3) once the 1 h window has passed.

**Effect:** on a quiet testnet, every round is about 3. That makes H-01 and the listed flooding cheaper.

**Fix:**
- Raise `minRoundSize` (≥ 8 on testnet).
- Close at a target size, or after a longer maximum wait (for example 24 h) for rounds below the target.
- Do not let `/payout` close rounds.

## P2-Info

- **Input reuse.**
  - The deposit `data` (the profile as eaddress) is bound to (vault, user = cUSDC), because the hook's caller is the token. Any wallet can replay a victim's `data` from public calldata, but that only credits the victim's profile with the attacker's money. I found no leak.
  - Withdrawal and bet inputs are bound to the profile.
  - The deposit's `own = FHE.add(amount, 0)` handle can be recomputed by its depositor only, and it is their own data.
- **The cheap fix for stuck rounds and flooding** that was asked about:
  - Store the depositing wallet per slot (already public in `DepositedToRound`).
  - Add `refundDeposit(round, index)`: after `openedAt + refundAfter` (for example 24 h) on an unclosed round, callable only by that wallet. It moves the slot's encrypted amount back to the wallet as cUSDC, zeroes the slot and emits `DepositRefunded(round, wallet)`. This leaks nothing new.
  - Mirror it with `cancelWithdrawal(round, index)` for the requesting profile, which re-credits the encrypted amount.
  - Allow one slot per wallet per round. Wallets are public, so this limits flooding to Sybil wallets, which each need a public shield first.
  - A minimum deposit can't be checked on an encrypted amount without revealing it. Only a public fee per slot (in tBNB or USDC) raises flooding cost.
  - No cheap fix removes flooding completely. These changes make it cost wallets plus fees, and they let stuck money out.
- **The Cubra relayer** can still link the profile and its one-time address from `/gas {profile}` and `/payout {round, destination}` arriving from one browser. This falls under the listed "network metadata" policy row. P2-M-04's signed `/payout` doesn't change that; only Tor or a VPN does.
- **The one-time key derivation itself** (`keccak(profileKey ‖ "withdraw" ‖ i)`) is fine. Everything depends on the profile key (H-03).

---

# Phase 2 recheck against f97b632 (Dec 23, evening)

**Summary.** The fixes in docs/PHASE2.md §7 close or reduce most of the Phase 2 findings.

**One fix opens a new leak, P2-R-01 (High):**
- A withdrawal or deposit round keeps accepting slots after its slots have been taken back.
- Taken-back slots still count toward the minimum.
- So a round can close showing "3 slots" while holding a single live one. That pins the payout address to its profile.

Two other problems remain open:
- **P2-M-04, relayer budget denial of service.** Destination-signed payouts prove only that the caller holds a key, not that the address is in the round.
- **P2-R-02, liveness.** Claiming every round conflicts with the relayer's gas caps.

## How I checked

All runs used my own node on port 8600 (fresh, account #0 nonce 0, restarted before each deploying run). The node is stopped now. No testnet, no git writes.

| Script (`review/challenge/phase2/`) | What it does now | Result |
|---|---|---|
| `linkage.mts` (updated) | Key v2 and the app's v2 claim logic: a new profile's first round is `count − 1` at open, and it claims every closed round since. Same scenario as before, plus a first-appearance observer. | Intersection (A) and flooding (B) no longer link. Split to the same address (C) still links P1 ↔ W1. |
| `rpc-batch.mts` (updated) | The old wagmi pattern as a control, then the f97b632 pattern: wallet reads on the batched wagmi transport; the profile read on its own `batch: false` client, on a second proxy host, after 0.4–2 s. | Control: 1 request names both. New pattern: 0 requests name both; the two hosts saw the reads about 1 s apart, from one IP. |
| `keyv2.mts` (new) | One signature in 4 encodings: v 27/28, v 0/1, high-s with flipped v, and EIP-2098. Also a foreign wallet's signature, the wrong chain, the wrong vault, a 66-byte blob, and a personal_sign. | One key for all 4 encodings; all 5 others refused. `app/src/profile/shared/profile.ts` is byte-identical to `services/lib/profile.ts`. |
| `stuck-refund.mts` (new) | P1 and P2 file withdrawals and the round stays below the minimum for 24 h. Both cancel. P3 then files into the same round, which closes with 3 slots and pays P3's one-time address. | **LINKED** one-time address ↔ P3 from public events. |
| `relayer-dos.mts` (new) | Runs the in-process `Relayer` with the **testnet** limits and PoW (`relayerConfig(97)`) against a closed 3-slot withdrawal round. Fresh keys sign payouts to themselves. | 5 signed junk payouts were accepted and paid by the relayer in 646 ms. All 3 real destinations then got 429. |
| Flag-off build plus `app/scripts/check-phase2-off.mjs` | Testnet mode, `VITE_PHASE2` off, built into the scratchpad. | PASS (32 files). My extra grep found only the vault's full ABI (round function names) and the locked-action stub names: no key code, relayer client or URL, profile RPC, or copy. |
| `npx hardhat test test/challenge/Phase2.ts test/Rounds.ts` | Builders' tests, in-process. | 19 passing. |

## Status of each Phase 2 finding

| Id | Was | Now | Evidence |
|---|---|---|---|
| P2-H-01 claim set names the wallet | High | **Closed**, with a Low residual (P2-R-04) | linkage A and B: intersections are empty, flooding no longer pinpoints a profile |
| P2-H-02 RPC sees wallet and profile in one request | High | **Closed**, with a Low residual (P2-R-05) | rpc-batch: 0 shared requests. `reads.ts` routes every read that names the profile (balances, ACL checks, Verify) to the profile client; `ZamaBridge` spaces the decrypts apart |
| P2-H-03 unscoped personal_sign key | High | **Mostly closed**; Medium residual (P2-R-03) | keyv2.mts. Domain-bound EIP-712, normalized, ECDSA-only, contract wallets refused |
| P2-M-01 split to the same address | Medium | **Closed as a design choice** | Still links (linkage C), but the app now defaults to a new one-time address per split and warns before reusing one |
| P2-M-02 one-time index reuse | Medium | **Closed**, with a Low residual | `profileRpc.oneTimeUsed` skips used addresses. It cannot see an address named in a withdrawal that is still pending (no on-chain trace until payout), so recovering mid-withdrawal can still reuse it |
| P2-M-03 no gas path for one-time addresses | Medium | **Closed** | `actions.ts` `oneTimeGas` gets relayer gas, naming the withdrawal round |
| P2-M-04 relayer budgets burnable | Medium | **Still open**, Medium | relayer-dos.mts (payouts). Gas: 16-bit PoW is about 1 s per address (config comment), so about 100 fresh addresses (about 100 CPU-seconds) drain the 0.5 tBNB per day. The per-round gas quota (slots × 4 + 2) can also be used up by naming the round |
| P2-M-05 USDC payout griefing and stuck unwraps | Medium | **Mostly closed**; Low residual | `payOut` reverts on a repeat; the unwrap id is stored on-chain; `/finalize` and Finish payout exist; the tick rebuilds pending unwraps. Still open: anyone can call `payOut(R, X)` in USDC mode to learn whether X was a destination (0 vs amount public), and junk zero unwraps can use up `/finalize`'s 400 per day |
| P2-L-01 flag-off build ships Phase 2 | Low | **Closed** | check-phase2-off PASS; extra grep above |
| P2-L-02 different word lists | Low | **Closed** | the shared file is identical |
| P2-L-03 guessed round id | Low | **Closed** (code read, not run) | — |
| P2-L-04 rounds close at the minimum | Low | **Still open**, Low | The services now wait for 8 slots or 6 h (`closePolicy`). But the app still shows "Close round" to any user once a round is closable (`MoneyPhase2.tsx:398, 684`), and testnet `minRoundSize` is still 3, so the first impatient user closes at 3 |

## New or remaining issues, ranked

### P2-R-01 · High (new, introduced by the stuck-round fix) · Taken-back slots still count, and stuck rounds keep filling

**Where:**
- `CubraVault.sol`:
  - `refundDeposit` and `cancelWithdrawal` zero a slot but leave `r.slots` unchanged;
  - `_closable` counts `r.slots`;
  - `requestWithdrawal` (`:341-354`) and the deposit hook keep adding to the same open round after it has become stuck.
- The `takenBack` flags and the `DepositRefunded` and `WithdrawalCancelled` events are public, so anyone can subtract the dead slots.

**Effect:**
- Withdrawals: a payout address is linked to the one live requester (PoC: `stuck-refund.mts`, LINKED).
- Deposits: the round claims a size it doesn't have. Claim-all softens this on the deposit side.
- The app shows "hides among N" from `slots`.
- On a quiet testnet, rounds below the minimum for 24 h followed by "Get it back" are the normal case, not an edge case.

**Fix (cheap):**
- Once a round is stuck, it takes no new slots: the next deposit or request opens a new round.
- Count live slots: keep `r.live`, decrement it on a take-back, and require `live >= minRoundSize` in `_closable`.
- In the app, show the live count.

### P2-M-04 · Medium (still open) · Signed payouts and PoW don't stop budget exhaustion

**Where:**
- `services/relayer/core.ts:248-290`: a valid Payout signature from `destination` proves possession of a key, not membership in the round.
- The per-round cap (`slots + payoutSlackPerRound`) is shared by everyone.

**Reproduction:** `relayer-dos.mts`, run as shown in the table above.

**Fix:**
- Don't let strangers use up a per-round count. For example, no per-round cap for signed requests: rely on the daily cap and PoW that gets harder as a round's payout count passes `slots`.
- Better: unlinkable tokens. When a profile files a withdrawal (public anyway), the relayer blind-signs one payout token for that round. The destination redeems it (Privacy Pass style), so the relayer never links P and D.
- Gas: issue a gas token on each claim or withdrawal in the same way, instead of a per-round count anyone can name.

### P2-R-02 · Medium (new) · Claiming every round conflicts with the relayer's gas caps

**Where:**
- Each claim needs gas. Testnet caps: 3 top-ups per address per day, 0.5 tBNB per day globally, slots × 4 + 2 top-ups per round per day (`config.ts:93-111`). A full-round claim costs about 10.7M gas (STATUS.md).
- With claim-all, every profile claims every round. So:
  - the per-round quota runs out once active profiles exceed about 4 × slots + 2;
  - the global budget (about 100 top-ups, each covering about 4 full claims at the 12M floor) caps total claims per day across all profiles.
- The app claims in ascending order and stops at the first error (`ClaimStep` `claimAll` loop). A refused top-up on an old round therefore leaves the user's own, newer round unclaimed, and P2-M-04 lets an attacker cause this on purpose.

**I computed this from the config; I didn't run it at scale.**

**Fix:**
- Let the profile claim several rounds in one transaction (fits the HCU budget for small rounds).
- Or let the keeper run a `claimDepositRoundFor(round, profile)` sweep.
- At minimum, keep going past a failed round, try again later, and exempt claims from the per-round gas quota.

### P2-R-03 · Medium (residual of P2-H-03) · A phishing site can still request the exact typed data

**Where:** the EIP-712 domain (`name: "Cubra"`, chainId, vault) is not bound to the web origin. A fake site can request the same typed data. Wallets show the requesting origin but don't block it.

**What is better now:** the warning text, the binding to one chain and vault, and normalization.

**This is inherent** to keys derived from a signature.

**Fix:**
- Tell users to check the site shown in the wallet prompt.
- Optionally, mix a user passphrase into the key, `keccak(r ‖ s ‖ kdf(passphrase))`, so a stolen signature alone is not enough.

### P2-R-04 · Low · A new profile's first claimed round still points at new wallets

**Where:** `store.ts:102-107`: a brand-new profile starts at `count − 1`.

**Effect:** its first claim is in the round its wallet deposits into, or the one just before. An observer matches new profiles with wallets whose first deposit is in round F or F + 1.
- In the PoC the matches were ambiguous: P6's first round was 1, while W6 deposited in round 2.
- On a quiet chain with a lone newcomer it narrows to one. This is the listed timing leak, made sharper.

**Fix:** start a new profile at a random round 1–5 rounds earlier. Earlier rounds credit 0, which is harmless.

### P2-R-05 · Low · Two RPC hosts, one IP, aligned polls

**Where:**
- Wallet and profile reads now go to different hosts (`bsc-testnet.bnbchain.org` and `bsc-testnet-rpc.publicnode.com`) and never share a request.
- They still come from one IP on the same 10 s poll, with the profile read 0.4–2 s later.

**Effect:** the two operators, or a CDN in front of both, could link them. The Zama relayer still gets both users' decrypt requests from one IP, spaced apart. It is listed in §5 now.

**Fix:** independent poll timers (not the wallet poll plus a delay), and document Tor or a VPN.

### Smaller residuals (Low)

- **USDC membership probe and `/finalize` budget:** see P2-M-05 in the status table.
- **One-time index reuse while a withdrawal is pending:** see P2-M-02. Fix: check this browser's filed withdrawals first, and back up the index whenever it changes.
- **Rounds close at 3:** see P2-L-04. Fix: hide the app's "Close round" button until the services' policy would close the round (target size, or maximum wait), and raise `minRoundSize` on testnet.
