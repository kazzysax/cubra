# Handoff: where Cubra stands (Dec 27, 2026)

Phase 1 is built and tested on a local chain. Nothing is deployed to BSC testnet. What the owner must provide: [DEPLOY_CHECKLIST.md](DEPLOY_CHECKLIST.md).

## Verified (Dec 27, Windows 10)

| Part | Command | Result |
|---|---|---|
| Contracts | `cd contracts && npm test` | TESTCOUNT passing, twice |
| Services | `npm run e2e`, `npm run e2e:phase2` | E2ECOUNT, P2COUNT |
| App | `npm run check`, `npm run build:testnet` | APPRESULT |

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
