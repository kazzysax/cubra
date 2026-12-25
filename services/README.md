# Cubra services

Everything off-chain except the web app: the **keeper**, the **Phase 2 relayer** and **profile keys**, the
**market importer**, the **local dev stack**, the **end-to-end tests** (Phase 1 and Phase 2) and the public **ACL
check**. Node 22 + TypeScript (run with `tsx`, no build step),
viem 2.58.15 and `@zama-fhe/sdk` 4.0.0-alpha.20 (the pinned stack, SPEC §0). What runs today and what doesn't:
[`STATUS.md`](STATUS.md).

```bash
cd services
npm install          # once; contracts/ needs its own npm install too (the stack uses its Hardhat)
npm run typecheck
```

## Local stack: one command

```bash
npm run dev:stack                 # foreground; Ctrl+C stops everything it started
npm run dev:stack -- --detach     # background; stop with: npm run dev:stop  (-- --port <n>, or -- --all)
```

It runs, in order:

1. **Hardhat node** on `127.0.0.1:8545` (chain 31337), started from `contracts/` with
   `hardhat node --network hardhatMainnet`: the fhevm plugin deploys Zama's cleartext stack (ACL, executor,
   input and KMS verifiers) at the addresses of the SDK's `hardhat` preset.
2. **Deploy**: the contracts' `ignition/modules/CubraLocal.ts` (USDCMock → CUSDCMock → CubraVault → CubraMarkets),
   with `dev/local-params.json` (15 min challenge window, 1 h creator deadline, for demos). The module binds the
   vault to the markets contract for good (`bindMarkets`, which renounces the vault's ownership). Addresses are
   written to `dev/.run/<port>/deployments.31337.json`; on a fresh node they equal
   `contracts/exports/deployments.31337.json` (the stack warns if not), which is what the app reads.
3. **Money**: USDCMock minted, shielded to cUSDC through the SDK, and deposited into the vault with one
   `confidentialTransferAndCall` (accounts below).
4. **Markets**: the curated imported markets (`markets/curated.json`, from Polymarket; 12 markets, see
   [Market importer](#market-importer)): the earliest close moves to 20 min after start and the
   others keep their real spacing, compressed so the last closes within 14 days. Then 3 community markets, and
   30 private demo bets on the first four imported markets and the first community market (3 bettors per side,
   so the minimum is met; one public bet each). Community ids follow the imported ones (`dev:warp -- --list`).
5. **Keeper** (Hardhat #9), logging to `dev/.run/<port>/keeper.log`.
6. **App** dev server on `127.0.0.1:5173` in its `local-node` mode, if `app/node_modules` exists. It uses the
   app's own `vite.config.ts` through `dev/vite.stack.config.mjs`, which only gives it a cache directory of its
   own, so it runs next to the frontend agent's server on 5174.

Options: `--no-app`, `--no-keeper`, `--no-seed`, `--no-bets`, `--port <n>` (node on another port, e.g. when
someone else holds 8545; every command below takes the same `--port`), `--reuse` (deploy onto a node already
there). Without `--reuse` the stack never touches a node it didn't start, and it only deploys onto a fresh
chain (Hardhat #0 has sent no transaction yet), so the addresses always match `contracts/exports`. Logs, records,
`stack.json`, the keeper lock and the Vite cache are per port, in `services/dev/.run/<port>/` (git-ignored), so
stacks on different ports run side by side (only one can have the app, on 5173: give the others `--no-app`).

### Accounts (Hardhat's public test mnemonic)

| # | Address | Role | Funds after `dev:stack` |
|---|---|---|---|
| 0 | `0xf39F…2266` | admin (deployer, creates imported markets) | gas |
| 1 | `0x7099…79C8` | oracle (resolves imported markets) | 1,000 USDC |
| 2–7 | `0x3C44…93BC` … `0x14dC…9955` | bettors | 5,000 USDC, 4,000 cUSDC, 1,000 cUSDC in the vault each |
| 8 | `0x2361…1E8f` | community market creator | 9,000 USDC, 1,000 cUSDC |
| 9 | `0xa0Ee…9720` | keeper (gas only) | gas |
| 10 | `0xBcd4…4096` | newcomer: cUSDC but nothing deposited, to try the first deposit | 8,000 USDC, 2,000 cUSDC |
| 11–13 | | used by `npm run e2e` (outsider, two keepers) | gas |

The private keys are Hardhat's well-known test keys, printed at the top of `dev/.run/<port>/node.log`; import one into
a browser wallet with RPC `http://127.0.0.1:8545`, chain id 31337. They are worthless and only for this node.

### Driving a market locally

```bash
npm run dev:warp -- --list               # markets, states, close times, chain time
npm run dev:warp -- --close 0            # just past market 0's close: it reads AwaitingOutcome at once (no transaction)
npm run dev:warp -- --close-next         # just past the next open market's close
npm run dev:warp -- 2h                   # any duration: 90, 15m, 2h, 3d
npm run dev:resolve -- 0 yes             # imported: the oracle (#1) resolves; the keeper settles (5 calls) and claims
npm run dev:resolve -- 4 no              # community (first id after the imported ones): the creator (#8) proposes; after the window
npm run dev:warp -- 16m                  #   (15 min locally) the keeper finalizes and settles
npm run dev:resolve -- --all-closed yes  # every closed market still waiting, those without bets too
```

Since H-02 every market is resolved and settled, whether or not the minimum (3 qualifying bettors per side) was
met: nothing about it is public. If it wasn't met, the claims refund each exact stake. A market without bets
also needs an outcome (`--all-closed`), or it voids 30 days after close. Past a community creator's deadline
(`creatorDeadline()` after close), `dev:resolve` has the oracle decide it with `resolveOverdue`.

The keeper then claims for every position (`claimFor`, winners and losers alike, challenger M-02; what this does
and doesn't hide is in STATUS.md, "Known gaps"): payouts and refunds land in the bettors' vault balances without
anyone pressing "claim". A bettor's own
`claim(id)` still works if it comes first. Bets open from the block after a market's creation (`CubraTooEarly`
before). Time only moves on the local node; `dev:warp` refuses any other chain.

## End-to-end lifecycle test

```bash
npm run e2e     # on the dev:stack node if it's running (state restored afterwards), else on a node of its own
```

Through the SDK's cleartext transport, the way the app does it: 6 bettors shield and deposit; hidden and public
bets on both sides (one bettor on both sides, one over-balance bet that must move 0); close by time alone (no
transaction); oracle resolves; **two keepers race** for the settlement and the claims (`claimFor` for
all 6 positions, exactly once each, crediting the owner, never the caller); every
payout is checked against a BigInt reference (`q = ⌊(total − fee)·2²⁰ / winning⌋`, `payout = ⌊stake·q / 2²⁰⌋`,
fee from `feeBps()`, 0 locally and on testnet); each
bettor decrypts their own stake and payout and **fails** to decrypt anyone else's; ACL checks on every sealed
handle; the sealed "minimum met" bit decrypts for each claimer and only for them (not the keeper, not the
oracle). Plus a run where the minimum is **not met** (resolved and settled like any market; the claims refund each
exact stake, with the same settlement transactions and the same claim events as the met run's payouts and
losses), a community run (creator proposes, window passes, keeper finalizes, settles and claims, bond returned),
the keeper's priorities and per-pass limits (a resolved market with bets settled before 4 without; at most 4 tx
and 1 market without bets per pass), a keeper behind a proxy that refuses `eth_getLogs`, a bet in the creation
block (reverts, L-02), withdrawals (including over-balance → 0, no revert), reverts for every role violation,
and at the end **no AllowedForDecryption event on the ACL since block 0** (nothing was ever made public).
116 checks; prints a pass/fail table; exit code 1 on any failure.

- `--keep`: leave the run's markets and time on the dev:stack node (default: rolled back with `evm_revert`).
- `--reuse`: run on a node dev:stack didn't start. Refused by default, so nobody else's node is touched
  (the rollback would also undo their transactions).

## Phase 2: profiles, rounds and the relayer (docs/PHASE2.md)

Phase 2 hides *that* you bet: the wallet only shields and deposits into a **deposit round**, and an unlinked
**profile** bets, claims and withdraws through **withdrawal rounds** to one-time addresses. In the app it stays off
behind `VITE_PHASE2` until the reveal. The services pieces:

- **`lib/profile.ts`** (pure viem, so the app can import it or copy it byte for byte). **Profile key v2**
  (docs/PHASE2.md §7, P2-H-03):
  - `openProfileTypedData(chainId, vault)`: the EIP-712 typed data the wallet signs. Domain
    `{name: "Cubra", version: "2", chainId, verifyingContract: vault}`, type `OpenProfile(string purpose,string warning)`,
    and the exact §7 message.
  - `profileKeyFromSignature(sig, {wallet, chainId, vault})`: accepts the 65-byte and the 64-byte (EIP-2098) forms,
    normalizes to low-s and ignores v, so every form gives one key. The signature must recover to the wallet by
    ECDSA. Then `key = keccak256(r ‖ s)`, rejecting 0 and keys ≥ n.
  - `checkWalletCanOpenProfile(client, wallet)`: refuses wallets with code (ERC-1271 / ERC-6492 smart wallets) except
    an EIP-7702 delegation (`0xef0100…`).
  - `openProfile(wallet, {chainId, vault, client})`: does the check, signs twice and reports `deterministic`.
  - `profileAccount(key)`: the local viem account, also the Zama SDK signer.
  - `profileName(address)`: e.g. `silentfox-3f2`. The 64×64 word lists are unchanged; the app copies them (P2-L-02).
  - `withdrawalKey(profileKey, i)`: keccak256(key ‖ "withdraw" ‖ uint256 i), with `withdrawalAccount`.

  The typed data, the normalization, the word lists and the encodings are protocol: never edit them in place.
- **`lib/closePolicy.ts`** (pure, the app copies it for "Close round"): `closePolicyFor(chainId)`, `shouldClose`,
  `secondsUntilClose`. Local: close at once. Testnet: 8 **live** slots or 6 h.
- **`lib/claims.ts`** (pure, the app copies it): `claimBatches(rounds, maxRoundSize)` packs `claimDepositRounds`
  batches of at most 40 slots (P2-R-02).
- **`lib/relayerProtocol.ts`** (pure viem, the app copies it too): the proof-of-work scheme (`solvePow`,
  `checkPow`) and the signed-payout typed data (`payoutTypedData`, `Payout(uint256 round,address destination)`).
- **`relayer/`** (P2-M-04, P2-M-05, P2-L-04):
  - `GET /pow` issues a one-time challenge.
  - `POST /gas` needs a proof of work and a closed round, and is capped per round. Top-ups go out in random-order
    batches, under per-address and daily caps.
  - `POST /payout` is cheap with the destination's EIP-712 signature, and heavier and rate-limited without it.
  - `POST /finalize` finishes a USDC unwrap from chain state (`unwrapRequestOf`), whoever paid out. The tick also
    scans `PaidOut`.
  - Rounds close only on the tick, under the close policy, never for a payout.

  It keeps no IP or request logs and sets no cookies: see [`relayer/README.md`](relayer/README.md). Run it with
  `npm run relayer`; dev:stack starts it on 8590.
- **`lib/rounds.ts`**: round state from views only (`currentDepositRound`, `depositRound`, `withdrawalRound`, with
  `refundable` for stuck rounds). `closeClosableRounds` closes under `closePolicy`: local at once; testnet at 8 slots
  or 6 h; overridable with `CUBRA_ROUND_TARGET_SIZE` and `CUBRA_ROUND_MAX_WAIT_SECONDS`. The **keeper** calls it
  first in every pass (`--no-rounds` to turn it off). A Phase 1 vault is detected from its bytecode and skipped.
- **`npm run e2e:phase2`**: the whole flow through the Zama SDK.
  - **Keys:** profile key v2 checks (forms, wrong wallet, smart wallet, 7702, bound to the vault).
  - **Deposits:** 5 wallets shield and deposit into round 0, one slot each; a second deposit by the same wallet
    reverts. In round 1, W1 funds a second profile, P2 is funded by two wallets, and a deposit reuses another's
    data. A 7th profile matches nothing.
  - **Gas and claims:** the relayer tops the profiles up with proof of work, and refuses missing, reused or foreign
    work. The keeper closes both rounds. Every profile claims both rounds, and every first claim has the same shape.
  - **Bets:** the profiles bet. The keeper settles and claims for them, and balances match a BigInt reference.
  - **Withdrawals and payouts:**
    - Withdrawals go into a cUSDC round and a USDC round, one slot per profile.
    - The relayer pays the one-time addresses, signed by their keys. A bad signature, the light work without a
      signature, and no work at all are refused.
    - Two USDC payouts are made by a third party, then finished by `/finalize` and by the relayer's `PaidOut` scan.
    - Over-balance and wrong-destination payouts move 0. A repeat payout is refused and reverts `CubraVaultAlreadyPaid`.
  - **Stuck rounds:** a 1-slot deposit round and a 1-slot withdrawal round pass `stuckTimeout`; `refundDeposit` and
    `cancelWithdrawal` give the money back once.
  - **Link scan:** it scans every transaction and event of the run. No transaction or event may name a wallet and a
    profile it funded, or a profile and its withdrawal address.
  - **Request check:** every RPC request the app side sent (wallets, profiles, one-time addresses, their SDKs, through
    a recording proxy) must not name both ends of a pair (P2-H-02).
  - **Self-tests:** they prove that both the link scan and the request check catch a real link.
  - **ACL:** every slot handle must be the vault's only. The only public decryptions may be the USDC payout amounts.

  `npm run e2e:all` runs Phase 1 and Phase 2.
- **verify:acl** adds the rounds: each round's size and state (stuck rounds included), and every slot handle held by
  the vault only, never public. Grants in `DepositRefunded` / `WithdrawalCancelled` transactions are accepted for the
  account they name.

## Public ACL check (verifiability, SPEC §6)

```bash
npm run verify:acl                                    # local node, every market
npm run verify:acl -- --market 3 [--json] [--strict]
npm run verify:acl -- --network bscTestnet --from-block <deployment block> [--accounts 0xabc…,0xdef…] [--keeper 0x…]
CUBRA_LOGS_RPC_URL=<an RPC that serves eth_getLogs> npm run verify:acl -- --network bscTestnet --from-block <n>
```

No key needed, no trust in us: it reads Zama's ACL contract and our contracts directly.

1. **Vault binding.** `vault.markets()` must be the deployed CubraMarkets; `vault.owner()` and `pendingOwner()`
   must be 0x0 (bindMarkets renounced it) and the code has no setter, so nobody can bind anything else; with
   logs, exactly one `MarketsBound`.
2. **Every grant our contracts ever made** (needs logs). Each persistent ACL grant is an `Allowed(caller,
   account, handle)` event and each public grant an `AllowedForDecryption` event. The tool reads all of them
   whose caller is the markets or vault contract: each account must be one of our contracts or the account named
   by the same transaction's Bet, Claimed, Deposited or Withdrew event (so smart-contract wallets and relayers
   pass too). A "minimum met" bit (`minimumMetHandle`) may go only to the markets contract or to the account a
   Claimed event in the same transaction names. **Nothing may ever be public** (H-02): any `AllowedForDecryption`
   by our contracts, or on any Cubra handle by anyone, is a FAIL (other contracts' public grants on their own
   handles, such as cUSDC unwraps, are listed as INFO). This is independent of any address list and covers
   values no view exposes (divisor, remainder, counted flags).
3. **Per market, from views.** Pools, bettor counters and multiplier: decryptable by nobody. The "minimum met"
   bit: the markets contract and the accounts that have claimed, nobody else, never public (0 until the first
   settleStep). Each bettor's stakes and payout, each participant's vault balance: their owner, and nobody else. A
   value its owner (or, for the minimum bit, a claimer) shared themselves is reported as INFO (their choice).

Bettors come from the views `bettorCount` / `bettorsOf` (every market, no logs needed); depositors who never bet
from Deposited events. **Without logs** (the public BSC testnet RPC refuses `eth_getLogs`) parts 1 and 3 still run
in full for every bettor; part 2 is reported PARTIAL (the ACL's events have no view), other holders are looked for
among the roles, all bettors and `--accounts` (listed), and the result is PARTIAL. Set `CUBRA_LOGS_RPC_URL` to any RPC that
serves logs to make it complete (only log reads go there). Verdict: VERIFIED, OK WITH WARNINGS, PARTIAL or
FAILED. Exit code 1 on FAIL, 2 on PARTIAL (or with `--strict` on WARN), else 0.

`npm run check:abi` checks that the ABI fragments the services use (`lib/abi.ts`) still match
`contracts/exports/abi/*.json`. Run it after any contracts change.

## Keeper

```bash
npm run keeper                            # local node, every 2 s (dev:stack already runs one)
npm run keeper:once                       # one pass; exit code 1 if a step failed
npm run keeper -- --network bscTestnet    # BSC testnet, every 15 s
```

Per market, by state (chain time): Resolved/Settling → `settleStep(id, settleStepsPerTx())` until Settled (13
steps per call now, re-read every pass; 5 calls, 6 with a fee), for **every** resolved market, minimum met or not;
Settled or Voided → `claimFor(id, account)` for every position not yet claimed, in the same pass (M-02; an unmet
market's claims are its refunds); housekeeping: an unchallenged community proposal past its window, or any market
past `deadlines().voidableAfter` (resolution or settlement timeout) → `finalize`. Closing needs no transaction and
the outcome is the oracle's or the creator's, so Open and AwaitingOutcome markets need nothing from the keeper.
Nothing is ever publicly decrypted (H-02): the keeper uses no relayer, holds no decryption rights and never reads
anything in clear.

**Priorities and budget** (L-04: anyone can create markets, so spam must not crowd out real work): settlement of
resolved markets with bets and their claims first (imported before community, more bettors first), then
housekeeping, and last the resolved markets with no bets, a few per pass (nobody is owed anything there). Per
pass at most `--max-tx` transactions (100 locally, 25 on testnet) and `--max-empty` markets without bets (2 / 1);
the rest waits for the next pass. Who bet where comes from the views `bettorCount(id)` and `bettorsOf(id, offset, limit)` (paged), so the
keeper reads **no logs at all** and runs as is on the public BSC testnet RPC (the e2e proves it through a proxy
that refuses `eth_getLogs`). Other options: `--interval <s>`, `--no-housekeeping`, `--verbose`.

**Several keepers at once are harmless** (any number, different keys): every step is guarded by the contract's
state machine (`settleStep` moves a counter and stops at Settled, `finalize` moves the state, `claimFor` does
nothing on a claimed position) and simulated before sending, so a keeper that loses a race sees the new state, logs it at debug
level and moves on. The worst case is one reverted transaction's gas. **Two keepers with the same key are
impossible on one machine**: a lock file (`dev/.run/<port>/keeper-<address>.lock`, on testnet
`dev/.run/chain-97/`) makes the second one
refuse to start, because they would clash on nonces. A stop signal ends the keeper within 5 s even mid-pass.

Keys: locally Hardhat #9. Elsewhere `CUBRA_KEEPER_KEY_FILE` (a file **outside the repo** holding one `0x…`
key; the file path is checked) or `CUBRA_KEEPER_PRIVATE_KEY`. Keys are never logged. The keeper needs gas only.

## Market importer

Imported markets mirror public [Polymarket](https://polymarket.com) markets, read from its public Gamma API
(`https://gamma-api.polymarket.com`, **no API key**). Markets themselves run on Cubra's own contracts; the importer
only reads questions, categories, close times and resolution info. Cubra is not affiliated with Polymarket.
(It was Predict.fun between Dec 23 and Dec 25; that importer is gone.)

```bash
npm run markets:fetch                     # Gamma API → markets/.cache/polymarket/ (raw responses, git-ignored)
npm run markets:candidates [-- --cat X]   # open Yes/No markets ending in the window, by guessed category (from the cache)
npm run markets:curate [-- --images]      # markets/selection.json + cache → curated.json + curated.md
npm run markets:create                    # create them on the local node (admin #0); skips existing ones
npm run markets:create -- --network bscTestnet --dry-run
```

Behind the sandbox proxy, add `NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt`.

**Requests.** `markets:fetch` makes 20 requests, 1.5 s apart: `GET /events` with `active=true&closed=false`, the demo
window as `end_date_min`/`end_date_max`, top 400 by 24 h volume plus topic tags (crypto, politics, science, tech,
economy, ai, space, weather, movies, music, soccer, nba, nfl, tennis, f1). Each response is cached; reused unless `--refresh`.

**Curation.** `markets/selection.json` is the hand-picked list: Polymarket market id, Cubra category, the question
in Cubra's words, the close time and what decides it. `markets:curate` keeps a market only if it is a plain
Yes/No market (outcomes exactly `["Yes","No"]`), still open on Polymarket, and Cubra's close is in the future, inside the
demo window and no later than Polymarket's end date. Close times are set **before** the event that decides the
outcome (sealed pari-mutuel pools); markets that can be decided on any day are flagged ⚠ in `curated.md`. Each
market's resolution text is `"<what decides it>. Source: <polymarket.com link>"`. `curated.json` also keeps
`sourceApi` (`https://gamma-api.polymarket.com/markets/<id>`, where the result can be read without a key). No
descriptions or prices are copied.

**Output shape** (per market in `curated.json`): `source: "polymarket"`, `polymarketId`, `eventSlug`, `question`,
`category`, `closeTime`, `closeTimeIso`, `decidedBy`, `risk?`, `sourceUrl`, `sourceApi`, `sourceEndDate`,
`sourceRef`, plus `imageSource?`, `imageFile?`. `markets:create`, the local stack and the keeper use only
`question`, `category`, `closeTime` and `sourceRef`, as before.

**Images.** The app loads only local images from `app/public/markets/`, never a third-party URL. The importer
records Polymarket's image URL as `imageSource` (data only). `markets:curate -- --images` downloads each one once
(https, Polymarket's upload host only, images up to 2 MB) into `services/markets/images/` and records `imageFile`.
`image` is deliberately left unset: copying a file into `app/public/markets/` and setting `image` is for the app side.

**Today's list** (Dec 25): 12 markets, one to two per category across Crypto, Politics, Sports, Economy, Culture,
Science, Tech and Weather; see `curated.md`. To refresh: `markets:fetch -- --refresh`, `markets:candidates`, edit
`selection.json`, `markets:curate`.

**All open markets (automatic, "easy" ones only).** Separate from the small hand-picked on-chain set above:

```bash
npm run markets:fetch-all     # every open market, paged via GET /markets/keyset (100 a page, ~850 pages, ~8 min) → markets/.cache/polymarket-all/ (git-ignored, resumable)
npm run markets:import-all    # the filter → markets/imported.json + imported.md (counts, the rule, every rejection reason)
npm run markets:import-all -- --sample 40 --seed 7   # print random accepted markets with their rule text, to audit by eye
```

`imported.json` has the same fields as `curated.json` (plus `context` = event title, `risk` on game markets, `imageSource`
and `imageFile`); `curated.json` stays the on-chain set and `markets:create` still reads only that. The filter
(`markets/import-all.ts`, the rule is also written into `imported.md`) keeps **up to 50 easy markets in each of the 8
categories** and never pads: the real count is printed (Dec 25: Crypto, Politics, Sports, Economy, Culture, Tech, Weather
50 each, Science 6). Families (each with a derived close that is before the moment that decides the answer): scheduled games,
"value on <date>" snapshots with a named source, city temperatures on a date, month-end stock closes, Ornn monthly averages,
LMArena "best at the end of <month>", global-temperature / precipitation / SpaceX counts for a period that has not started,
and dated events (elections, awards, GDP releases, Fed meetings). Anything decidable on any day, "by <date>", season-long,
with "consensus of credible reporting" as the primary source, about deaths, violence or private people, or whose close cannot
be derived is rejected with a recorded reason. At most 2 legs per event. Pictures: the market image (else the event image) is
downloaded once per unique URL into `markets/images/` (git-ignored; Polymarket's S3 host only, jpeg/png/webp, 2 MB cap,
4 at a time); `npm run markets:import-all -- --no-images` skips them, `--list` prints every chosen market, `--rules <family> 3`
prints full rule texts. Offset paging stops at 20,000 on the API (`offset too large, use /markets/keyset`); keyset paging has
no such limit. Questions stay in Polymarket's wording.

Creating on a real network needs `--yes`, an admin key (`CUBRA_ADMIN_KEY_FILE`, outside the repo) and the
coordinator's go-ahead.

## Configuration

| Variable | Used by | Meaning |
|---|---|---|
| `CUBRA_NETWORK` | all | `local` (default) or `bscTestnet`; or `--network` |
| `CUBRA_RPC_URL` | all | RPC override (default `http://127.0.0.1:8545`, or `https://bsc-testnet.bnbchain.org`) |
| `CUBRA_MARKETS`, `CUBRA_VAULT`, `CUBRA_CUSDC`, `CUBRA_USDC` | all | address overrides |
| `CUBRA_KEEPER_KEY_FILE` / `CUBRA_KEEPER_PRIVATE_KEY` | keeper | keeper key (testnet) |
| `CUBRA_ADMIN_KEY_FILE` / `CUBRA_ADMIN_PRIVATE_KEY` | markets:create | admin key (testnet) |
| `CUBRA_KEEPER_ADDRESS` | verify:acl | also check this keeper address |
| `CUBRA_LOGS_RPC_URL` | verify:acl | RPC for `eth_getLogs` only (the public BSC testnet RPC refuses them) |
| `CUBRA_FROM_BLOCK` | verify:acl | first block to read events from (the deployment block); or `--from-block` |
| `CUBRA_LOG_LEVEL` | all | `debug`, `info` (default), `warn`, `error` |
| `NODE_USE_ENV_PROXY=1` | testnet RPC, Polymarket Gamma API | let Node's fetch use the sandbox proxy (with `NODE_EXTRA_CA_CERTS`) |

Addresses come from one file: locally `dev/.run/<port>/deployments.31337.json`, then
`contracts/exports/deployments.31337.json`; on testnet `contracts/exports/deployments.97.json` (not there yet).
The keeper reads everything through views, bettor lists included; only verify:acl's scan of the ACL's own events
needs logs.

## Ports

| Port | Owner |
|---|---|
| 8545 | services: the dev:stack / e2e Hardhat node (`--port <n>` to move it; contracts/ deploys there through `CUBRA_LOCAL_RPC_URL`) |
| 5173 | services: the app dev server started by dev:stack |
| 8547 | services: second test port (cold e2e runs, a second stack with `--no-app`) |
| 8590, 8592 | services: the Phase 2 relayer next to the node on 8545 / 8547 (node port + 45) |
| 8546, 5174 | frontend agent |
| 5199 | UI critic |
