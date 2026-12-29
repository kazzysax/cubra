# Handoff: where Cubra stands (Dec 27, 2026)

Phase 1 is built and tested on a local chain. Nothing is deployed to BSC testnet. What the owner must provide: [DEPLOY_CHECKLIST.md](DEPLOY_CHECKLIST.md).

## Verified (Dec 27, Windows 10)

| Part | Command | Result |
|---|---|---|
| Contracts | `cd contracts && npm test` | 204 passing, twice |
| Services | `npm run e2e`, `npm run e2e:phase2` | 117/117, 120/120 |
| App | `npm run check`, `npm run build:testnet` | clean (4 fast-refresh warnings); no demo, local-account or Phase 2 markers in `dist/` |
| Deploy, markets, keeper | rehearsed on a local fork of BSC testnet | deployed, 10 markets created, one keeper pass with 0 errors |
| Wallet | testnet build on that fork, with a test provider injected by the browser | no wallet, connect from another network (adds chain 97), switch, guarded action, account change, reload, disconnect |

Not verified: anything on the real BSC testnet; shield, deposit, bet, reveal and claim in the testnet build (Zama's relayer can't serve a fork; these ran locally only); real wallet extensions and WalletConnect (not offered); hosting.

## Review fixes (Dec 25 review)

Closed: H-03 (`closeNow`), oracle instant finality on imported markets (challenge window), bond loss on oracle silence, market length cap, pushed bonds, `renounceOwnership`, empty wallets hiding the warning, expired imported markets, launch copy, Windows launch and flaky tests. Trust that remains is in README "Limitations".

## Phase 2: off

Built and e2e-tested locally, switched off everywhere (`VITE_PHASE2=off`), not in this submission; reasons in README. Its relayer budget limit (review item 10) is not fixed.

## Still open

- Testnet deploy, hosting, video, thread, licence, public repo (owner).
- On testnet, never yet measured: HCU per call, decryption latency, gas of covered vs uncovered bets, browser relayer.
- cUSDC sent to the vault by plain transfer, and dust, cannot be recovered.
- The oracle must watch the early-resolvable markets (services/markets/curated.md) and call `closeNow`.
- A log-capable BSC testnet RPC for the full `verify:acl` scan.

## Redesign merge (Dec 30)

The Dec 25 redesign is merged onto the testnet build. Demo data stays removed: the landing preview lists markets that are on chain (`app/scripts/sync-live-markets.mjs` writes `app/src/site/liveMarkets.ts`; rerun it after creating markets). Source pictures (`public/markets/src-*`) were only used by the demo import and are removed. `services/markets/imported.json` is kept as an importer input; nothing from it is created on chain automatically.
