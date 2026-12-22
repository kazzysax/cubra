# Cubra services

Everything off-chain except the web app: the **keeper**, the **market importer**, the **local dev stack**, the
**end-to-end lifecycle test** and the public **ACL check**. Node 22 + TypeScript (run with `tsx`, no build step),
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
npm run dev:stack -- --detach     # background; stop with: npm run dev:stop
```

It runs, in order:

1. **Hardhat node** on `127.0.0.1:8545` (chain 31337), started from `contracts/` with
   `hardhat node --network hardhatMainnet`: the fhevm plugin deploys Zama's cleartext stack (ACL, executor,
   input and KMS verifiers) at the addresses of the SDK's `hardhat` preset.
2. **Deploy**: the contracts' `ignition/modules/CubraLocal.ts` (USDCMock → CUSDCMock → CubraVault → CubraMarkets),
   with `dev/local-params.json` (15 min challenge window, 1 h creator deadline, for demos). Addresses are written
   to `dev/.run/deployments.31337.json`; on a fresh node they equal `contracts/exports/deployments.31337.json`
   (the stack warns if not), which is what the app reads.
3. **Money**: USDCMock minted, shielded to cUSDC through the SDK, and deposited into the vault with one
   `confidentialTransferAndCall` (accounts below).
4. **Markets**: the 25 curated imported markets (`markets/curated.json`, close times squeezed into the next
   20 min to 14 days, order kept), 3 community markets, and 30 private demo bets on the first four imported
   markets and the first community market (3 bettors per side, so the minimum is met; one public bet each).
5. **Keeper** (Hardhat #9), logging to `dev/.run/keeper.log`.
6. **App** dev server on `127.0.0.1:5173` in its `local-node` mode, if `app/node_modules` exists. It uses the
   app's own `vite.config.ts` through `dev/vite.stack.config.mjs`, which only gives it a cache directory of its
   own, so it runs next to the frontend agent's server on 5174.

Options: `--no-app`, `--no-keeper`, `--no-seed`, `--no-bets`, `--port <n>` (node on another port, e.g. when
someone else holds 8545; every command below takes the same `--port`), `--reuse` (deploy onto a node already
there). Without `--reuse` the stack never touches a node it didn't start, and it only deploys onto a fresh
chain (Hardhat #0 has sent no transaction yet), so the addresses always match `contracts/exports`. One stack at
a time. Logs and records: `services/dev/.run/` (git-ignored).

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

The private keys are Hardhat's well-known test keys, printed at the top of `dev/.run/node.log`; import one into
a browser wallet with RPC `http://127.0.0.1:8545`, chain id 31337. They are worthless and only for this node.

### Driving a market locally

```bash
npm run dev:warp -- --list               # markets, states, close times, chain time
npm run dev:warp -- --close 0            # just past market 0's close; the keeper runs the minimum check
npm run dev:warp -- --close-next         # just past the next open market's close
npm run dev:warp -- 2h                   # any duration: 90, 15m, 2h, 3d
npm run dev:resolve -- 0 yes             # imported: the oracle (#1) resolves; the keeper settles (5 calls)
npm run dev:resolve -- 25 no             # community: the creator (#8) proposes; after the window
npm run dev:warp -- 16m                  #   (15 min locally) the keeper finalizes and settles
```

Then bettors claim in the app (or with `claim(id)`). Time only moves on the local node; `dev:warp` refuses
any other chain.

## End-to-end lifecycle test

```bash
npm run e2e     # on the dev:stack node if it's running (state restored afterwards), else on a node of its own
```

Through the SDK's cleartext transport, the way the app does it: 6 bettors shield and deposit; hidden and public
bets on both sides (one bettor on both sides, one over-balance bet that must move 0); close; minimum check with
the KMS proof; oracle resolves; **two keepers race** for the check and the settlement; everyone claims; every
payout is checked against a BigInt reference (`q = ⌊(total − fee)·2²⁰ / winning⌋`, `payout = ⌊stake·q / 2²⁰⌋`,
fee from `feeBps()`, 0 locally and on testnet); each
bettor decrypts their own stake and payout and **fails** to decrypt anyone else's; ACL checks on every sealed
handle. Plus a voided run (too few bettors, full refunds), a community run (creator proposes, window passes,
keeper finalizes, bond returned), withdrawals (including over-balance → 0, no revert) and reverts for every
role violation. Prints a pass/fail table; exit code 1 on any failure.

- `--keep`: leave the run's markets and time on the dev:stack node (default: rolled back with `evm_revert`).
- `--reuse`: run on a node dev:stack didn't start. Refused by default, so nobody else's node is touched
  (the rollback would also undo their transactions).

## Public ACL check (verifiability, SPEC §6)

```bash
npm run verify:acl                                    # local node, every market
npm run verify:acl -- --market 3
npm run verify:acl -- --network bscTestnet --accounts 0xabc…,0xdef… [--keeper 0x…]
```

No key needed. Reads Zama's ACL contract directly: for each market, the Yes/No pools, the two bettor
counters and the settlement multiplier must be decryptable by **nobody** (admin, oracle, keeper, creator,
vault, every bettor: `isAllowed` false, not public); each bettor's stakes and payout must be decryptable by
that bettor only; the "minimum met" bit is the only public value. Bettors come from the contract's `Bet`
events when the RPC serves logs (the public BSC testnet RPC doesn't: pass `--accounts`, or set `CUBRA_RPC_URL`
to an RPC that does). Exit code 1 if any check fails.

`npm run check:abi` checks that the ABI fragments the services use (`lib/abi.ts`) still match
`contracts/exports/abi/*.json`. Run it after any contracts change.

## Keeper

```bash
npm run keeper                            # local node, every 2 s (dev:stack already runs one)
npm run keeper:once                       # one pass; exit code 1 if a step failed
npm run keeper -- --network bscTestnet    # BSC testnet, every 15 s
```

Per market, from on-chain views only (chain time): Open past close → `requestMinimumCheck`;
CheckRequested → public decryption of `minimumCheckHandle` with Zama's KMS proof → `finalizeMinimumCheck`;
Resolved/Settling → `settleStep(id, settleStepsPerTx())` until Settled (13 steps per call, 5 calls, per
`contracts/HCU_REPORT.md`); housekeeping: an unchallenged community proposal past its window, or a market past
`voidableAfter`, → `finalize`. Options: `--interval <s>`, `--no-housekeeping`, `--verbose`. It holds no
decryption rights and never reads anything in clear except the public minimum bit.

**Several keepers at once are harmless** (any number, different keys): every step is guarded by the contract's
state machine and simulated before sending, so a keeper that loses a race sees the new state, logs it at debug
level and moves on. The worst case is one reverted transaction's gas. **Two keepers with the same key are
impossible on one machine**: a lock file (`dev/.run/keeper-<chain>-<address>.lock`) makes the second one
refuse to start, because they would clash on nonces. A stop signal ends the keeper within 5 s even mid-pass.

Keys: locally Hardhat #9. Elsewhere `CUBRA_KEEPER_KEY_FILE` (a file **outside the repo** holding one `0x…`
key; the file path is checked) or `CUBRA_KEEPER_PRIVATE_KEY`. Keys are never logged. The keeper needs gas only.

## Market importer

```bash
npm run markets:fetch                     # 19 cached GETs to Polymarket's public Gamma API (markets/.cache/)
npm run markets:curate                    # markets/selection.json + cache → curated.json + curated.md
npm run markets:create                    # create them on the local node (admin #0); skips existing ones
npm run markets:create -- --network bscTestnet --dry-run
```

`markets/selection.json` is the hand-picked list (question in Cubra's words, category, close time, what decides
it). Close times are set **before** the event that decides the outcome (sealed pari-mutuel pools); markets
decided "any moment" are flagged ⚠ in `curated.md`. Each market's resolution text is
`"<what decides it>. Source: <polymarket url>"`. Cubra is not affiliated with Polymarket: no logos, no branding,
no copied descriptions. Creating on a real network needs `--yes`, an admin key (`CUBRA_ADMIN_KEY_FILE`, outside
the repo) and the coordinator's go-ahead.

## Configuration

| Variable | Used by | Meaning |
|---|---|---|
| `CUBRA_NETWORK` | all | `local` (default) or `bscTestnet`; or `--network` |
| `CUBRA_RPC_URL` | all | RPC override (default `http://127.0.0.1:8545`, or `https://bsc-testnet.bnbchain.org`) |
| `CUBRA_MARKETS`, `CUBRA_VAULT`, `CUBRA_CUSDC`, `CUBRA_USDC` | all | address overrides |
| `CUBRA_KEEPER_KEY_FILE` / `CUBRA_KEEPER_PRIVATE_KEY` | keeper | keeper key (testnet) |
| `CUBRA_ADMIN_KEY_FILE` / `CUBRA_ADMIN_PRIVATE_KEY` | markets:create | admin key (testnet) |
| `CUBRA_KEEPER_ADDRESS` | verify:acl | also check this keeper address |
| `CUBRA_LOG_LEVEL` | all | `debug`, `info` (default), `warn`, `error` |
| `NODE_USE_ENV_PROXY=1` | testnet, Gamma API | let Node's fetch use the sandbox proxy (with `NODE_EXTRA_CA_CERTS`) |

Addresses come from one file: locally `dev/.run/deployments.31337.json`, then `contracts/exports/deployments.31337.json`;
on testnet `contracts/exports/deployments.97.json` (not there yet). The public BSC testnet RPC refuses
`eth_getLogs`, so the keeper reads state through views only.

## Ports

| Port | Owner |
|---|---|
| 8545 | services: the dev:stack / e2e Hardhat node (`--port <n>` to move it; contracts/ deploys there through `CUBRA_LOCAL_RPC_URL`) |
| 5173 | services: the app dev server started by dev:stack |
| 8546, 5174 | frontend agent |
| 5199 | UI critic |
