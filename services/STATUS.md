# Services status

> Kept up to date by the backend agent. Other agents: read this to run the local stack.
> Last update: Dec 24, 2026, 08:55 UTC. **Round-2 fixes (services side, PHASE2.md §8)** against the recheck
> contracts (live slots, `claimDepositRounds`). The fixes are the payout quota (P2-M-04), the claim backlog against
> the gas caps (P2-R-02), and the shared close policy. `e2e:phase2` 120/120 cold and twice on a stack; Phase 1 e2e
> 116/116 cold and on a stack; verify:acl VERIFIED 140 OK.
> Dec 23 16:40: Phase 2 challenger fixes (key v2, proof of work, signed payouts, `/finalize`, stuck rounds).
> Before that (11:40): **Phase 2 services built**: relayer, profile keys, keeper round closing, verify:acl rounds.
> Earlier: **wired to the H-02 contracts** (exports of Dec 23 07:50): the minimum
> rule is sealed, nothing is ever public, every market is resolved and settled, and unmet markets refund through
> the claims. Imported markets come from **Polymarket's public Gamma API** again (Dec 25; Predict.fun was the source Dec 23 to 25), 12 markets, see "Imported markets".
> Checked on the local node against those exports: typecheck, check:abi, e2e 116/116, verify:acl VERIFIED.
> Testnet: config ready, nothing deployed or run there (no contracts on chain 97 yet, no keys).

## Run it (frontend and UI critic: this is all you need)

```bash
cd contracts && npm install           # once
cd ../services && npm install         # once
npm run dev:stack -- --detach         # node 8545 + deploy + funds + 7 markets + demo bets + keeper + app 5173
npm run dev:stop                      # stops app, keeper, node (SIGTERM, then SIGKILL after 6 s); checks the port is free
# 8545 taken by someone else? add `-- --port 8547` to every npm command (npm run dev:stack -- --port 8547 --detach)
# npm run dev:stop -- --port 8547 stops that one; npm run dev:stop -- --all stops every stack recorded here
```

About 20 s to "Cubra local stack is running". Then open `http://127.0.0.1:5173/` (the app in `local-node` mode,
its own Vite cache, so it runs next to a 5174 server), import a bettor key (#2–#7, from the top of
`services/dev/.run/8545/node.log`) into a wallet on RPC `http://127.0.0.1:8545`, chain 31337.
Run `--no-app` if you serve the app yourself; it reads the same addresses from `contracts/exports/deployments.31337.json`.

Run state is per port (challenger L-07): logs, the deployment record, `stack.json`, the keeper lock and the Vite
cache of the stack on port N are in `services/dev/.run/<N>/`, so stacks on 8545 and 8547 run side by side
without touching each other's files (tested).

Moving a market along for a demo: `npm run dev:warp -- --close 0` (it reads AwaitingOutcome at once, no
transaction) → `npm run dev:resolve -- 0 yes` → keeper settles (5 calls) and **claims for every bettor in the same
pass** (`claimFor`, M-02): payouts, or refunds if the minimum wasn't met, are in the bettors' vault balances,
nobody needs to press "claim". Community: `npm run dev:resolve -- 4 no`, then `npm run dev:warp -- 16m`.
Everything closed at once: `npm run dev:warp -- 2d && npm run dev:resolve -- --all-closed yes` (markets without
bets need an outcome too; a community market past its creator's deadline is decided by the oracle with
`resolveOverdue`). Full reference: [`README.md`](README.md).

What the seeded chain looks like (Dec 23 list, since replaced by the 12-market Polymarket list of Dec 25; markets #0–#3 were the 4 Predict.fun testnet A-League markets;
#0 closes 20 min after start, #1–#3 23 hours later, as in real life), #4–#6 community (creator #8; close in
2 h, 26 h, 3 days). #0–#4 have 6 demo bets each (3 per side, hidden except one public, so the minimum is met).
The ids move with the length of the imported list: `npm run dev:warp -- --list` shows them. Bettors #2–#7: 1,000
cUSDC in the vault, 4,000 cUSDC and 5,000 USDC in the wallet. #10: cUSDC but no deposit yet (first-deposit flow).

**For the app (H-02):**
- State numbers changed: Open 0, Voided 1, AwaitingOutcome 2, Proposed 3, Challenged 4, Resolved 5, Settling 6,
  Settled 7. A market past `closeTime` reads AwaitingOutcome from `getMarket` with no transaction.
- There is no "minimum not met" or "checking" state any more. Voided now means a timeout only.
- After settlement, `positionOf(id, me).claimed` is already true (the keeper claimed). Show "paid to your vault
  balance", not a claim button, and read the amount with `payoutOf`. If the minimum wasn't met, that amount is
  the exact stake: decrypt `minimumMetHandle(id)` (user decryption, contract = markets; only claimers can) to
  say "refunded: the minimum wasn't met". Before the claim nobody can know, the bettor included.
- A bet in the block a market was created in reverts `CubraTooEarly` (L-02). A simulation (`eth_call` on
  `latest`) right after creating a market sees that block too, so wait for the next block before a creator's
  first bet.

## Phase 2 (Dec 23, behind `VITE_PHASE2` in the app)

Built and run on the local node against CubraVault v2 (`ICubraVaultRounds`):

| What | Result |
| --- | --- |
| `npm run e2e:phase2` cold (own node on 8545) | 113/113 (3 runs, the last at 16:38 with the final code) |
| `npm run e2e:phase2` on a dev:stack node, with the stack's keeper and relayer running beside it | 113/113 (3 runs, before the last `solvePow` speed-up, which the final cold run covers) |
| `npm run e2e` (Phase 1) on the same stack | 116/116 (3 runs in a row, after the keeper fix below) |
| `npm run e2e` (Phase 1) cold on 8545 | 116/116 |
| `verify:acl` after a kept Phase 2 run | VERIFIED: 139 OK, 0 FAIL |
| `typecheck`, `check:abi` | clean; 148 fragments (CubraVault 60) |

- The verify:acl run found 6 rounds: deposit 5, 3 and 1 (stuck, refunded); withdrawal 3, 3 and 1 (stuck, cancelled).
  Every slot handle is the vault's only, and the 4 public handles are all USDC payout amounts.

**Round-2 fixes, Dec 24** (PHASE2.md §8 "Services", FINDINGS.md "Phase 2 recheck"):

| Finding | Fix | e2e:phase2 check |
| --- | --- | --- |
| P2-M-04 strangers use up a round's payouts (relayer-dos.mts) | per-round payout budget 2 × maxRoundSize; work +2 bits per doubling of the round's payouts past its live slots, and +2 at 50/75/90% of the day's budget; `GET /pow` takes `kind` and `round` and returns the bits needed now | 6 junk signed payouts on a 3-slot round: work 6 → 10 bits, work solved earlier refused, every real destination still paid |
| P2-M-04 gas drain by fresh addresses | work +2 at 50/75/90% of the day's gas budget; addresses not shown in the named round need +2 bits and share 2 × maxRoundSize a round | a stranger is refused (429) where a claimer is not, and needs more bits |
| P2-R-02 claim backlog vs caps | claims are exempt from the per-round quota (the vault shows the claimer in the round); 6 top-ups per address per day; `lib/claims.ts` `claimBatches` packs `claimDepositRounds` batches (≤ 40 slots) | `claimBatches` packing; `claimDepositRounds([0, 1])` claims both in one tx; an empty batch reverts `CubraVaultBatchTooLarge` |
| shared close policy (P2-L-04) | `lib/closePolicy.ts` (pure, the app copies it): `closePolicyFor`, `shouldClose`, `secondsUntilClose`, counting **live** slots | keeper and relayer use it |
| contracts round 2 (P2-R-01) | ABI: `liveSlots`, `claimDepositRounds`, `CubraVaultBatchTooLarge`; rounds, relayer and verify:acl use live slots | taken-back slots are not live; a stuck round takes no new slots |

- `check:abi` currently reports `claimDepositRounds` and `CubraVaultBatchTooLarge` missing because the contracts
  agent's `exports/abi/CubraVault.json` is still from Dec 23 16:20, while the source (17:27) has them; the e2e
  deploys from the source. It goes green when exports are regenerated.
- For the app:
  - copy `lib/closePolicy.ts` and `lib/claims.ts`;
  - pass `kind` and `round` to `GET /pow`;
  - claim with `claimDepositRounds` batches;
  - show `liveSlots`.

**Challenger fixes, Dec 23 afternoon** (docs/PHASE2.md §7, review/challenge/FINDINGS.md "Phase 2 review"):

| Finding | Services fix | Checked by e2e:phase2 |
| --- | --- | --- |
| P2-H-03 profile key | `lib/profile.ts` v2: EIP-712 `OpenProfile` (domain Cubra / 2 / chainId / vault), low-s, 64- and 65-byte forms, ECDSA must recover to the wallet, wallets with code refused except 7702 | forms give one key; another wallet's signature, a contract wallet refused; 7702 accepted; key bound to the vault |
| P2-H-02 one request names both | the app side's RPC traffic goes through a recording proxy; every request body is checked for wallet–profile, profile–destination and wallet–destination pairs | 0 hits over ~660 requests; self-test catches 6 |
| P2-M-04 budgets | `GET /pow` one-time challenges (MAC, 5 min, bound to route and address); `/gas` names a closed round, capped at slots × 4 (+slack) a day; `/payout` cheap only with the destination's EIP-712 `Payout(round, destination)` signature, else heavier work and an hourly + per-round budget | missing / reused / foreign work refused; bad signature, light work unsigned, no work refused |
| P2-M-05 unfinished unwraps | `POST /finalize {round, destination}` reads `unwrapRequestOf` and `cUSDC.unwrapAmount`; the tick scans `PaidOut` logs; nothing depends on memory | a third party pays out two USDC destinations: `/finalize` finishes one, the tick the other |
| P2-L-04 rounds closed at the first moment | `/payout` never closes a round; `closePolicy` (testnet: 8 slots or 6 h; local: at once) for the keeper and the relayer tick | payout before close is refused |
| P2-L-02 names | word lists unchanged; the app copies `lib/profile.ts` | (n/a) |
| contracts: one slot per address, `AlreadyPaid`, stuck rounds | ABI, `refundable`, `stuckTimeout`; verify:acl accepts refund / cancel grants and shows stuck rounds | second deposit / request reverts `AlreadyInRound`; second payOut reverts `AlreadyPaid`; refund and cancel once, `NotStuck` before, `NoSlot` after |

- **Keeper fix found on the way:** the keeper cached which positions it had claimed, by market id. After an
  `evm_revert` (every e2e run on a dev:stack node restores the chain), ids are reused, so the stack keeper stopped
  claiming. That made Phase 1 e2e on a stack flaky (102–114/116). It now forgets the cache when the block it saw
  last is gone (revert or reorg). Phase 1 e2e also waits up to 10 s for the stack keeper's claims when the stack
  keeper did the last settle step.
- **For the app (frontend agent):**
  - copy `lib/profile.ts` (v2) and `lib/relayerProtocol.ts` byte for byte;
  - `/gas` now needs `round: {kind, id}` and `pow`;
  - `/payout` needs `signature` (one-time key) and `pow`;
  - call `/finalize` if a USDC payout shows `unwrapPending`;
  - claim every round (P2-H-01);
  - offer `refundDeposit` / `cancelWithdrawal` when a round reads `refundable`.

- **Relayer** (`npm run relayer`, `relayer/README.md`): `POST /gas`, `POST /payout`, round closing, settings by chain
  id. It keeps no IP or request logs and sets no cookies. The key comes from an env var or a key file outside the repo.
  dev:stack starts it on node port + 45 (8590) and gives the app `VITE_RELAYER_URL`.
- **Profile keys** (`lib/profile.ts`): the exact §2 message, the key, the name, the determinism check and one-time
  withdrawal keys. The app can import or copy the file. Its message, word lists and encodings are protocol (v1).
- **Keeper:** closes closable deposit and withdrawal rounds first in every pass (at most 3, inside the budget).
- **Gas levels:** a full-round claim is ~10.7M gas on the mock. The relayer's threshold and target never drop below
  2× and 4× a 12M-gas transaction's upfront cost at the current gas price.

What the e2e shows that the brief asked for:
- No transaction or event names both a wallet and a profile it funded. Nor does any name a profile and its
  withdrawal address, or a wallet and a withdrawal address. 81 transactions and their events were scanned.
- A self-test shows the scan catches a real link.
- Profiles got BNB only from the relayer.

## What works (run, with results)

| Piece | Command | Checked (Dec 23, local node, H-02 contracts) |
|---|---|---|
| Local stack | `npm run dev:stack [-- --detach]` | Node, deploy (vault bound by the Ignition module's `bindMarkets`), 9 accounts funded, **imported (list of the day; Dec 23 run: 4 from the Predict.fun testnet, now 12 from Polymarket) + 3 community markets, 30 demo bets on #0–#4**, keeper, app 200 on 5173; `dev:stop` left the ports free, no lock or record. (Dec 22: two stacks on 8545 and 8547 side by side, `dev:stop --all` stopped both) |
| Demo drive | `dev:warp`, `dev:resolve` | 2-day warp closed 6 markets; `dev:resolve -- --all-closed yes` resolved #0–#3 (oracle) and #4–#5 (creator deadline passed: oracle `resolveOverdue`, #5 has no bets); within seconds the keeper settled all 6 and made 30 `claimFor` (6 per market with bets) |
| E2E lifecycle | `npm run e2e` | **116/116 checks pass**: on a node of its own on 8547 (26 s, cold start included) and on the running dev:stack node with its keeper racing (14 s, state restored afterwards). See below |
| ACL check | `npm run verify:acl` | **VERIFIED, 138 OK, 0 FAIL** across the 7 stack markets after the drive: 597 ACL grants by our contracts scanned (410 to our contracts, 151 to the account the transaction acted for, the rest "minimum met" bits each to the contract or the claiming account); **0 AllowedForDecryption events**; each settled market's minimum bit held by the contract and its claimers only. Negative tests: a claimer sharing the bit with another account → INFO (their choice); a claimer making it public → FAILED, exit 1 (with logs: 2 FAIL; without logs, through a proxy refusing `eth_getLogs`: still caught, 1 FAIL + 1 PARTIAL) |
| Keeper | `npm run keeper`, `keeper:once` | Settlement of every resolved market, claimFor for every position of settled and voided markets, community finalize, timeout voids; no relayer or SDK any more; priorities and per-pass limits (e2e group "keeper budget"); views only (e2e group "no-logs keeper"; `keeper:once` through the no-logs proxy: 0 errors); same-key lock; stops within 5 s of a signal |
| ABI drift | `npm run check:abi` | All 102 fragments in `lib/abi.ts` match `contracts/exports/abi` (exports of Dec 23 07:50; `minimumMetHandle`, `resolveOverdue` in, the minimum-check functions and events out) |
| Importer | `markets:fetch`, `markets:candidates`, `markets:curate`, `markets:create` | Polymarket Gamma API (no key), Dec 25: 20 cached `/events` pages, candidates lists the open Yes/No markets in the window by category; curate keeps the 12 picked (all 8 categories) and downloads their images to `markets/images/` |
| Typecheck | `npm run typecheck` | clean |

What the e2e proves, in short: deposits through one `confidentialTransferAndCall`; hidden and public bets; a bet
in the creation block reverts (L-02); an over-balance bet moves 0 with the same FHE operations and events as a
funded one; a market closes by time alone and keepers have nothing to do until the outcome; pools, counters and
multiplier are decryptable by nobody (ACL, 13 addresses, at each stage); two racing keepers settle and **claim for
all 6 positions, winners and losers alike, exactly once each**, crediting the owner and never the caller; payouts
equal the BigInt reference to the micro-cUSDC and never exceed the pool. **H-02:** the "minimum met" bit is 0
before settlement, then each claimer decrypts it (true / false) and nobody else can (not the keeper, not the
oracle; ACL: the markets contract and the claimers only, never public). A market that misses the minimum is
resolved and settled like any other, and the claims refund each exact stake (0.5 cUSDC below the minimum
included), with **the same 5 settlement transactions and the same events** as the met market, and refund claims
with the same events as a winner's payout and a loser's 0. Community bonds come back; the oracle can't take over
a community market before the creator's deadline; a resolved market with bets is settled before 4 without, and
per-pass limits hold (4 tx, 1 market without bets); a keeper without logs settles and claims through `bettorsOf`
and can't decrypt the payouts or the minimum bit; own claims after the keeper's, claimFor without a position,
non-oracle resolution, resolving twice, betting after close and foreign encrypted inputs revert; and **the ACL
emitted no AllowedForDecryption event since block 0**.

## verify:acl: what it proves now (challenger M-04)

It no longer depends on a hand-picked list of addresses. With an RPC that serves logs, it reads **every**
persistent ACL grant (`Allowed`) and every public grant (`AllowedForDecryption`) whose caller is the markets or
vault contract, and checks each one: the account must be one of our contracts, or the account that the same
transaction's Bet, Claimed (also from claimFor), Deposited or Withdrew event names (which also holds for
smart-contract wallets and relayers). Since only an allowed account can grant a value, and our contracts are where
every value starts, this covers the pools, counters, multiplier, divisor, remainder and counted flags too,
including values no view exposes. The sealed "minimum met" bit is held to a stricter rule: only the markets
contract, or the account a Claimed event in the same transaction names. **Nothing may ever be public (H-02):** any
`AllowedForDecryption` by our contracts, or on any Cubra handle by anyone, is a FAIL (other contracts' public
grants on their own handles, such as cUSDC unwraps on the shared testnet ACL, are listed as INFO). Per market and
participant it then checks the sealed handles, the "minimum met" bit (the contract and the accounts that have
claimed, nobody else, never public), the stakes, payouts and vault balances from views; every bettor of every market comes
from `bettorCount` / `bettorsOf` (no logs needed), depositors who never bet from Deposited events. A value its
owner shared themselves (or, for the minimum bit, a claimer) is INFO (their choice). The vault check reads `vault.markets()` (must be the deployed CubraMarkets), `owner()` and
`pendingOwner()` (must be 0x0), the absence of a setter, and with logs the single MarketsBound event; no logs
needed for the binding itself.

Without logs (the public BSC testnet RPC refuses `eth_getLogs`): the binding is still fully checked; every bettor's
stakes, payouts, balance and every market's minimum bit are still checked, public or not through
`isAllowedForDecryption` (bettors come from the views); only the scan of the ACL's own events
is PARTIAL (they have no view), so other holders are looked for among the roles, all bettors and `--accounts`, and
the tool lists those addresses; exit code 2. `CUBRA_LOGS_RPC_URL=<any RPC that serves logs>` makes it complete again
(tested through the no-logs proxy). `--from-block <deployment block>` keeps the scan short on testnet.

## Keeper: priorities and budget (challenger L-04)

Anyone can create community markets, so a pass does what moves money first, within limits:
1. settlement of resolved markets with bets (well inside the 30-day settlement timeout; imported before community,
   more bettors first), then claimFor for every position of settled and voided markets, in the same pass;
2. housekeeping (finalize unchallenged proposals, timeout voids once `deadlines().voidableAfter` has passed,
   including Resolved/Settling); 3. resolved markets with no bets, at most 2 per pass locally, 1 on testnet.

There is no minimum-check step any more (H-02): closing needs no transaction, every resolved market is settled,
met or not, and nothing is publicly decrypted, so the keeper has no relayer, no SDK and no `--max-decrypts`.
Markets without bets still need an outcome from the oracle or their creator; otherwise they void 30 days after
close (housekeeping). Per pass: at most 100 tx locally, 25 on testnet (`--max-tx`, `--max-empty`). Deferred work
is logged and done in later passes. Bet counts and the positions to claim come from the views `bettorCount(id)` and
`bettorsOf(id, offset, limit)` (paged, 200 at a time), so the keeper reads no logs at all and runs as is on the
public BSC testnet RPC (tested through a proxy that refuses `eth_getLogs`); `settleStepsPerTx()` is re-read every
pass.

## Keeper races: harmless by design, same-key clashes impossible

- **Any number of keepers with different keys: harmless.** The contract's state machine guards every step
  (`settleStep` moves a counter and stops at Settled, `finalize` moves the state, `claimFor` does nothing on a
  claimed position), and the keeper
  simulates before sending. A keeper that loses a race re-reads the state, logs at debug level and carries on:
  no error, no double effect; at worst one reverted transaction's gas. **Tested**: the e2e runs two keepers
  concurrently on purpose (settlement: 64/64, 0 errors; claims: 6 Claimed events for 6 positions), while the
  dev:stack keeper races both.
- **Two keepers with the same key: impossible on one machine.** They would clash on nonces, so the keeper takes
  a lock file `services/dev/.run/<port>/keeper-<address>.lock` (testnet: `dev/.run/chain-97/`) and a second one
  refuses to start (tested). The e2e's keepers use their own accounts (#12, #13), never the stack's #9.
- On a node it didn't start (`dev:stack` not running), `npm run e2e` refuses to run unless given `--reuse`,
  so nobody else's node gets its state rolled back.

## Clean chain, every time

The stack and the e2e start their own node, check that the node answering is their own child process, and
deploy only if Hardhat #0 has sent no transaction yet (tested: a used chain is refused). So the addresses are
always the standard fresh-node ones, and nothing anyone else deployed is on the chain. A node they didn't start is
never deployed to or rolled back without `--reuse`. If 8545 is taken, `npm run dev:stack -- --port 8547` (and the
same `--port` on dev:warp, dev:resolve, dev:stop, e2e, verify:acl, keeper) runs everything on another port;
deploys go there through `CUBRA_LOCAL_RPC_URL`.

## Imported markets (Polymarket)

Source: Polymarket's public Gamma API (`markets/fetch.ts`), no API key. Changed back from Predict.fun on Dec 25
by the founder's decision (Predict.fun was the source between Dec 23 and Dec 25; its importer, `predict.ts`, was
removed). Markets run on Cubra's own contracts; the importer reads only questions, categories, close times and
resolution info. Cubra is not affiliated with Polymarket.

**Today's list (Dec 25):** 12 Yes/No markets in `markets/curated.md`: Crypto 1, Politics 2, Sports 2, Economy 2,
Culture 1, Science 1, Tech 2, Weather 1. Close times run from Dec 27 to Jan 27, all in the future and before
the moment that decides each outcome; ⚠ marks the ones that can be decided on any day. Each market stores `sourceApi`
(`https://gamma-api.polymarket.com/markets/<id>`, keyless), where the result can be read (`closed`, `outcomePrices`,
`umaResolutionStatus`): the natural input for an automatic resolver. Images: `imageSource` (URL, data only) and
`imageFile` (downloaded once to `markets/images/`); `image` is unset, and the app only loads `app/public/markets/`.

## All open Polymarket markets (Dec 25)

`markets:fetch-all` read **84,631 open markets** (847 pages of 100 via `/markets/keyset`; offset paging would have stopped
at 20,000). `markets:import-all` (Dec 25, second version) now selects **up to 50 easy markets per category**, 356 in all, in
`markets/imported.json`: Crypto 50, Politics 50, Sports 50, Economy 50, Culture 50, Tech 50, Weather 50, **Science 6** (only
SpaceX launch counts qualify; never padded). Families: snapshot 82, event-award 50, event-election 50, game 50, weather 47,
monthend 26, monthavg 23, leaderboard 11, event-release 8, futureperiod 8, period 1. Every market has `context` (event title);
355 of 356 have `imageFile` (175 unique pictures, 25 MB, `markets/images/`, git-ignored); 1 has none (Warsaw temperature, picture
over the 2 MB cap). Audit: full rule text read for every family, then all 356 titles with close times read one by one; no
market found whose answer could be known at its close. Weak spots, not errors: Sports is 48 soccer + 2 NFL (almost every NFL
and NBA market is a multi-outcome or spread/prop market, which the filter rejects); Culture is Oscars, Grammys, Steam Awards
and Sanremo; Politics includes 4 legs of the 2028 US presidential election and 2 Nov 2027 mayoral races (close more than 6
months out). Not verified: real kick-off delays against the 30-minute pre-start close; that event dates stated in the rules
do not move (elections, award nights, Fed meetings, releases); that Polymarket's no-result clauses (cancelled games resolve
50-50 or to the last price, not Yes/No) fit the Cubra oracle (flagged in each game's `risk`); the polymarket.com link for
multi-leg events; the category guess from tags; an early "No" on precipitation brackets once the month-to-date total passes
a bracket (the close at month start stays safe). The list is a snapshot: rerun both commands to refresh.

## Known gaps

- **Nothing run on BSC testnet.** The keeper, importer and ACL check have a `bscTestnet` config (SDK `bscTestnet`
  preset, `node()` relayer), but there's no `contracts/exports/deployments.97.json` and no keys yet; they stop
  with a clear message. The keeper needs no relayer any more; user decryption through the real relayer (the
  app's stakes, payouts and minimum bit) is untested here until our contracts are on testnet.
- **verify:acl's grant scan needs logs** (the ACL's events have no view): on the public BSC testnet RPC it reports
  PARTIAL until `CUBRA_LOGS_RPC_URL` points at an RPC that serves logs.
- **Claim timing:** the keeper claims in the pass that settles, but a winner can still claim before the keeper
  (between the last settleStep and the keeper's claims, or with the keeper down); that early claim hints at a win.
  Settling and claiming in one keeper pass keeps the window to seconds.
- **Gas equality of failed amounts is only shown locally as far as the mock allows.** The cleartext mock stores
  each result's plaintext, so locally a zero result costs 19,900 gas less; the e2e checks the gap is exactly
  that (and the event sequence identical). The same goes for met and unmet markets (H-02): the e2e shows equal
  settlement and claim event shapes; equal gas on testnet is for the challenger to measure.
- **Markets without bets cost a settlement** (5 transactions) once someone resolves them; the keeper does at most
  2 per pass locally, 1 on testnet. Unresolved, they void by themselves 30 days after close; nobody is owed
  anything either way.
- **"Any moment" imported markets** (⚠ in `markets/curated.md`) can be bet after the fact while betting is still
  open. Mitigation is a contract or policy decision. (Several of today's 12 are ⚠.)
- **Same-key lock per port:** a keeper reaching the same local chain through a different URL (a proxy on another
  port) isn't stopped by the lock; it then only risks nonce errors, retried next pass.
- **Phase 2, local mock caveat:** on the cleartext stack an encrypted input's proof carries its plaintext. That
  is true in the calldata and in the FHEVM executor's `VerifyInput` event, which echoes the proof. So e2e:phase2's
  link scan and the request check skip exactly the bytes of the proofs it made, and scan everything else. On testnet
  the proofs are ciphertexts.
- **Phase 2, what still links (by design or off-chain), for the challenger:**
  - **Anonymity set = round size.** `DepositedToRound(round, wallet)` and `DepositRoundClaimed(round, profile)` are
    public, so a profile hides among its round's depositors. A round of 3 is a set of 3. The same goes for payouts
    within a withdrawal round.
  - **Timing:** a profile's first top-up and claim come after its round closes. Batches every 3–4 min blur this,
    but don't remove it.
  - **Amounts:** USDC payouts are public at the destination. Withdrawing exactly what you deposited links the two
    (the app warns, §5).
  - **A repeated `claimDepositRound`** has one event fewer than a first claim: the profile's balance is already
    initialized. That is public anyway: whether `balanceOf(profile)` has a handle.
  - **Off-chain:** the same browser (one IP) talks to the RPC and to Zama's relayer for both the wallet and the
    profile. Our relayer keeps no logs, but RPC providers may.
- **Phase 2 on testnet: nothing run.** Gas prices, the batch interval and the 0.005 tBNB target need a check there,
  as do the proof-of-work bits (16 / 12 / 20: ~1 s / ~0.05 s / ~15 s at the ~70–90k keccak/s measured in Node; phones
  are slower) and whether the public RPC serves `eth_getLogs` for the `PaidOut` scan (otherwise `/finalize` covers it).
  So does the Zama testnet relayer's public decryption for `finalizeUnwrap`; locally the cleartext relayer does it.
