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
