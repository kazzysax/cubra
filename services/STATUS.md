# Services status

> Kept up to date by the backend agent. Other agents: read this to run the local stack.
> Last update: Dec 22, 2026. Phase 1 services done and checked on the local node. Testnet: config ready,
> nothing deployed or run there (no contracts on chain 97 yet, no keys).

## Run it (frontend and UI critic: this is all you need)

```bash
cd contracts && npm install           # once
cd ../services && npm install         # once
npm run dev:stack -- --detach         # node 8545 + deploy + funds + 28 markets + demo bets + keeper + app 5173
npm run dev:stop                      # stops app, keeper, node (SIGTERM, then SIGKILL after 6 s); checks the port is free
# 8545 taken by someone else? add `-- --port 8547` to every npm command (npm run dev:stack -- --port 8547 --detach)
```

About 20 s to "Cubra local stack is running". Then open `http://127.0.0.1:5173/` (the app in `local-node` mode,
its own Vite cache, so it runs next to a 5174 server), import a bettor key (#2–#7, from the top of
`services/dev/.run/node.log`) into a wallet on RPC `http://127.0.0.1:8545`, chain 31337.
Run `--no-app` if you serve the app yourself; it reads the same addresses from `contracts/exports/deployments.31337.json`.

Moving a market along for a demo: `npm run dev:warp -- --close 0` → keeper checks the minimum within 2 s →
`npm run dev:resolve -- 0 yes` → keeper settles (5 calls) → bettors claim. Community:
`npm run dev:resolve -- 25 no`, then `npm run dev:warp -- 16m`. Full reference: [`README.md`](README.md).

What the seeded chain looks like: markets #0–#24 imported (curated list; #0–#3 close 20 min after start,
the rest spread over 14 days), #25–#27 community (creator #8). #0–#3 and #25 have 6 demo bets each (3 per side,
hidden except one public). Bettors #2–#7: 1,000 cUSDC in the vault, 4,000 cUSDC and 5,000 USDC in the wallet.
#10: cUSDC but no deposit yet (first-deposit flow).

## What works (run, with results)

| Piece | Command | Checked (Dec 22, local node) |
|---|---|---|
| Local stack | `npm run dev:stack [-- --detach]` | Node, deploy (addresses = `contracts/exports`), 9 accounts funded, 25 + 3 markets, 30 demo bets, keeper, app 200 on 5173 (index, modules and `/zama/encrypt.worker.js`). Ctrl+C and `dev:stop` leave no process, lock or record behind; port 8545 free afterwards |
| Demo drive | `dev:warp`, `dev:resolve` | #0/#1 closed → AwaitingOutcome → resolved Yes/No → Settled (5 settleStep calls each); #25 community: proposed → window passed → finalized → Settled |
| E2E lifecycle | `npm run e2e` | **85/85 checks pass**: on a node of its own (about 20 s, cold start included) and twice in a row on the running dev:stack node with its keeper racing (about 10 s each, state restored afterwards) |
| ACL check | `npm run verify:acl` | 167/167 OK across 28 markets on the seeded stack (after demo settlements, 175/175 across 28; after `e2e --keep`, 182/182 across 31) |
| Keeper | `npm run keeper`, `keeper:once` | Minimum check with proof (met → AwaitingOutcome, not met → Voided), settlement, community finalize; same-key lock refuses a second keeper; stops within 5 s of a signal |
| ABI drift | `npm run check:abi` | All 90 fragments in `lib/abi.ts` match `contracts/exports/abi` |
| Importer | `markets:fetch`, `markets:curate`, `markets:create` | 25 markets (`markets/curated.md`), created locally by the stack; reruns skip existing ones |
| Typecheck | `npm run typecheck` | clean |

What the e2e proves, in short: deposits through one `confidentialTransferAndCall`; hidden and public bets; an
over-balance bet moves 0 with the same FHE operations and events as a funded one; the minimum bit is the only
public value; pools, counters and multiplier are decryptable by nobody (ACL, 13 addresses, at each stage);
each bettor decrypts their own stake and payout and fails on anyone else's (and so does the keeper); payouts
equal the BigInt reference to the micro-cUSDC and never exceed the pool; voided markets refund exactly;
community bonds come back; double claims, non-oracle resolution, betting after close and foreign encrypted
inputs revert.

## Keeper races: harmless by design, same-key clashes impossible

- **Any number of keepers with different keys: harmless.** The contract's state machine guards every step
  (`requestMinimumCheck` only while Open, `finalizeMinimumCheck` once for the stored handle, `settleStep` moves
  a counter, `finalize` moves the state), and the keeper simulates before sending. A keeper that loses a race
  re-reads the state, logs at debug level and carries on: no error, no double effect; at worst one reverted
  transaction's gas. **Tested**: the e2e runs two keepers concurrently on purpose (check: done once, 0 errors;
  settlement: 64/64, 0 errors), while the dev:stack keeper races both.
- **Two keepers with the same key: impossible on one machine.** They would clash on nonces, so the keeper takes
  a lock file `services/dev/.run/keeper-<chainId>-<address>.lock` and a second one refuses to start (tested).
  The e2e's keepers use their own accounts (#12, #13), never the stack's #9.
- On a node it didn't start (`dev:stack` not running), `npm run e2e` refuses to run unless given `--reuse`,
  so nobody else's node gets its state rolled back.

## Clean chain, every time

The stack and the e2e start their own node, check that the node answering is their own child process, and
deploy only if Hardhat #0 has sent no transaction yet (tested: a used chain is refused). So the addresses are
always the standard fresh-node ones in `contracts/exports/deployments.31337.json`, and nothing anyone else
deployed is on the chain. A node they didn't start is never deployed to or rolled back without `--reuse`.
If 8545 is taken, `npm run dev:stack -- --port 8547` (and the same `--port` on dev:warp, dev:resolve, e2e,
verify:acl, keeper) runs everything on another port; deploys go there through `CUBRA_LOCAL_RPC_URL`
(tested on 8547: stack, e2e 85/85, ACL 167/167, stop).

## Known gaps

- **Nothing run on BSC testnet.** The keeper, importer and ACL check have a `bscTestnet` config (SDK `bscTestnet`
  preset, `node()` relayer, views only), but there's no `contracts/exports/deployments.97.json` and no keys yet;
  they stop with a clear message. Public decryption with a real KMS proof is therefore untested until our
  contracts are on testnet (the research scripts found no public value to try it on).
- **Gas equality of failed amounts is only shown locally as far as the mock allows.** The cleartext mock stores
  each result's plaintext, so locally a zero result costs 19,900 gas less; the e2e checks the gap is exactly
  that (and the event sequence identical). Equal gas on testnet is for the challenger to measure.
- **"Any moment" imported markets** (⚠ in `markets/curated.md`) can be bet after the fact while betting is still
  open. Mitigation is a contract or policy decision (see the backend report).
- Phase 2 relayer: not in this run.
