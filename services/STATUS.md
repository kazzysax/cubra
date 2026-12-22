# Services status

> Kept up to date by the backend agent. Other agents: read this to run the local stack.
> Last update: Dec 22, 2026, 20:55 UTC. Phase 1 services done and checked on the local node, against the
> contracts with the challenger fixes (one-time vault binding, claimFor, settlement timeout, L-02 betting rule,
> bettorCount / bettorsOf views). The keeper needs no eth_getLogs any more.
> Testnet: config ready, nothing deployed or run there (no contracts on chain 97 yet, no keys).

## Run it (frontend and UI critic: this is all you need)

```bash
cd contracts && npm install           # once
cd ../services && npm install         # once
npm run dev:stack -- --detach         # node 8545 + deploy + funds + 28 markets + demo bets + keeper + app 5173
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

Moving a market along for a demo: `npm run dev:warp -- --close 0` → keeper checks the minimum within 2 s →
`npm run dev:resolve -- 0 yes` → keeper settles (5 calls) and **claims for every bettor in the same pass**
(`claimFor`, M-02): payouts are in the bettors' vault balances, nobody needs to press "claim". Community:
`npm run dev:resolve -- 25 no`, then `npm run dev:warp -- 16m`. Full reference: [`README.md`](README.md).

What the seeded chain looks like: markets #0–#24 imported (curated list; #0–#3 close 20 min after start,
the rest spread over 14 days), #25–#27 community (creator #8). #0–#3 and #25 have 6 demo bets each (3 per side,
hidden except one public). Bettors #2–#7: 1,000 cUSDC in the vault, 4,000 cUSDC and 5,000 USDC in the wallet.
#10: cUSDC but no deposit yet (first-deposit flow).

**For the app:** after settlement or a void, `positionOf(id, me).claimed` is already true (the keeper claimed);
show "paid to your vault balance", not a claim button, and read the amount with `payoutOf`. A bet in the block a
market was created in reverts `CubraTooEarly` (L-02); a simulation (`eth_call` on `latest`) right after creating
a market sees that block too, so wait for the next block before a creator's first bet.

## What works (run, with results)

| Piece | Command | Checked (Dec 22, local node, final contracts) |
|---|---|---|
| Local stack | `npm run dev:stack [-- --detach]` | Node, deploy (vault bound to CubraMarkets by the Ignition module's `bindMarkets`), 9 accounts funded, 25 + 3 markets, 30 demo bets, keeper, app 200 on 5173 (index and `/zama/encrypt.worker.js`). A second stack on 8547 (`--no-app`) ran at the same time with its own run dir and keeper lock. `dev:stop --all` stopped both; ports free, no lock or record left |
| Demo drive | `dev:warp`, `dev:resolve` | 2-day warp closed 14 markets: the 5 with bets (#0–#3, #25) were checked first, then the 9 without bets 2 per pass (voided). #0 and #1 resolved → settled (5 calls each) → 6 `claimFor` each in the same pass, bettors listed with `bettorsOf` |
| E2E lifecycle | `npm run e2e` | **106/106 checks pass**: on a node of its own (25 s, cold start included) and on the running dev:stack node with its keeper racing (14 s, state restored afterwards). Includes a keeper that reaches the chain only through a proxy refusing `eth_getLogs`: it checked, settled and made all 6 claimFor, and asked for logs 0 times |
| ACL check | `npm run verify:acl` | **VERIFIED, 221 OK** across 28 markets after the demo drive: vault bound to CubraMarkets, owner and pendingOwner 0x0, one MarketsBound; 543 ACL grants by our contracts scanned, all to our contracts or the account the transaction acted for; 14 public values, each a minimum bit. Without logs (a proxy that refuses `eth_getLogs`, like the public BSC RPC): 218 OK and 1 PARTIAL (the ACL-grant scan), every bettor still found through `bettorsOf`; exit 2 |
| Keeper | `npm run keeper`, `keeper:once` | Minimum check with proof, settlement, claimFor for every position of settled and voided markets, community finalize, timeout voids; priorities and per-pass limits (e2e group "keeper budget"); views only (e2e group "no-logs keeper"; `keeper:once` through the no-logs proxy: no warning, 0 errors); same-key lock refuses a second keeper on the same port; stops within 5 s of a signal |
| ABI drift | `npm run check:abi` | All 107 fragments in `lib/abi.ts` match `contracts/exports/abi` (exports of 20:47; no setMarket or MarketAuthorized left) |
| Importer | `markets:fetch`, `markets:curate`, `markets:create` | 25 markets (`markets/curated.md`), created locally by the stack; reruns skip existing ones |
| Typecheck | `npm run typecheck` | clean |

What the e2e proves, in short: deposits through one `confidentialTransferAndCall`; hidden and public bets; a bet
in the creation block reverts (L-02); an over-balance bet moves 0 with the same FHE operations and events as a
funded one; the minimum bit is the only public value; pools, counters and multiplier are decryptable by nobody
(ACL, 13 addresses, at each stage); two racing keepers settle and **claim for all 6 positions, winners and losers
alike, exactly once each** (6 Claimed events), crediting the owner and never the caller; in a voided market the
keeper refunds all 5 positions; each bettor decrypts their own stake, payout and refund and fails on anyone
else's (and so does the keeper); payouts equal the BigInt reference to the micro-cUSDC and never exceed the pool;
community bonds come back; a market with bets is checked before 4 older markets without bets, and per-pass limits
hold (4 tx, 1 no-bet check); `bettorsOf` lists a market's 6 bettors once each in first-bet order, and a keeper
without logs claims all of them; a bettor's own claim after the keeper's, claimFor without a position, non-oracle
resolution, betting after close and foreign encrypted inputs revert.

## verify:acl: what it proves now (challenger M-04)

It no longer depends on a hand-picked list of addresses. With an RPC that serves logs, it reads **every**
persistent ACL grant (`Allowed`) and every public grant (`AllowedForDecryption`) whose caller is the markets or
vault contract, and checks each one: the account must be one of our contracts, or the account that the same
transaction's Bet, Claimed (also from claimFor), Deposited or Withdrew event names (which also holds for
smart-contract wallets and relayers). Since only an allowed account can grant a value, and our contracts are where
every value starts, this covers the pools, counters, multiplier, divisor, remainder and counted flags too,
including values no view exposes. The only public values must be minimum bits. Per market and participant it then
checks the sealed handles, the stakes, payouts and vault balances from views; every bettor of every market comes
from `bettorCount` / `bettorsOf` (no logs needed), depositors who never bet from Deposited events. A value its owner shared themselves
is INFO (their choice). The vault check reads `vault.markets()` (must be the deployed CubraMarkets), `owner()` and
`pendingOwner()` (must be 0x0), the absence of a setter, and with logs the single MarketsBound event; no logs
needed for the binding itself.

Without logs (the public BSC testnet RPC refuses `eth_getLogs`): the binding is still fully checked; every bettor's
stakes, payouts and balance are still checked (bettors come from the views); only the scan of the ACL's own events
is PARTIAL (they have no view), so other holders are looked for among the roles, all bettors and `--accounts`, and
the tool lists those addresses; exit code 2. `CUBRA_LOGS_RPC_URL=<any RPC that serves logs>` makes it complete again
(tested through the no-logs proxy). `--from-block <deployment block>` keeps the scan short on testnet.

## Keeper: priorities and budget (challenger L-04)

Anyone can create community markets, so a pass does what moves money first, within limits:
1. settlement (well inside the 30-day settlement timeout), then claimFor for every position of settled and voided
   markets, in the same pass; 2. finishing requested checks; 3. housekeeping (finalize unchallenged proposals,
   timeout voids once `deadlines().voidableAfter` has passed, including Resolved/Settling); 4. minimum checks of
   closed markets with bets (imported before community, more bettors first); 5. closed markets with no bets, at
   most 2 per pass locally, 1 on testnet.

Per pass: at most 100 tx and 20 public decryptions locally, 25 and 5 on testnet (`--max-tx`, `--max-decrypts`,
`--max-empty`). Deferred work is logged and done in later passes. Bet counts and the positions to claim come from
the views `bettorCount(id)` and `bettorsOf(id, offset, limit)` (paged, 200 at a time), so the keeper reads no
logs at all and runs as is on the public BSC testnet RPC (tested through a proxy that refuses `eth_getLogs`);
`settleStepsPerTx()` is re-read every pass.

## Keeper races: harmless by design, same-key clashes impossible

- **Any number of keepers with different keys: harmless.** The contract's state machine guards every step
  (`requestMinimumCheck` only while Open, `finalizeMinimumCheck` once for the stored handle, `settleStep` moves
  a counter, `finalize` moves the state, `claimFor` does nothing on a claimed position), and the keeper
  simulates before sending. A keeper that loses a race re-reads the state, logs at debug level and carries on:
  no error, no double effect; at worst one reverted transaction's gas. **Tested**: the e2e runs two keepers
  concurrently on purpose (check: done once, 0 errors; settlement: 64/64, 0 errors; claims: 6 Claimed events for
  6 positions), while the dev:stack keeper races both.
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

## Known gaps

- **Nothing run on BSC testnet.** The keeper, importer and ACL check have a `bscTestnet` config (SDK `bscTestnet`
  preset, `node()` relayer), but there's no `contracts/exports/deployments.97.json` and no keys yet; they stop
  with a clear message. Public decryption with a real KMS proof is untested until our contracts are on testnet.
- **verify:acl's grant scan needs logs** (the ACL's events have no view): on the public BSC testnet RPC it reports
  PARTIAL until `CUBRA_LOGS_RPC_URL` points at an RPC that serves logs.
- **Claim timing:** the keeper claims in the pass that settles, but a winner can still claim before the keeper
  (between the last settleStep and the keeper's claims, or with the keeper down); that early claim hints at a win.
  Settling and claiming in one keeper pass keeps the window to seconds.
- **Gas equality of failed amounts is only shown locally as far as the mock allows.** The cleartext mock stores
  each result's plaintext, so locally a zero result costs 19,900 gas less; the e2e checks the gap is exactly
  that (and the event sequence identical). Equal gas on testnet is for the challenger to measure.
- **"Any moment" imported markets** (⚠ in `markets/curated.md`) can be bet after the fact while betting is still
  open. Mitigation is a contract or policy decision.
- **Same-key lock per port:** a keeper reaching the same local chain through a different URL (a proxy on another
  port) isn't stopped by the lock; it then only risks nonce errors, retried next pass.
- Phase 2 relayer: not in this run.
