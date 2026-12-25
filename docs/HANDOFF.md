# Handoff: where Cubra stands (Dec 23, 2026)

Phase 1 (private markets) is built and tested on a local chain. Nothing is deployed to BSC testnet yet.

## Verified (rerun by the coordinator, Dec 23)

| Part | Command | Result |
|---|---|---|
| Contracts | `cd contracts && npm test` | 173 passing; lint clean |
| Services | `cd services && npm run e2e -- --port <free port>` | 116/116 checks; typecheck clean |
| App | `cd app && npm run check && npm run build:testnet` | clean |
| App UI e2e | see app/STATUS.md (node, `scripts/local-deploy.mjs --seed`, Vite `--mode local-node`, `scripts/e2e-local.mjs`) | passes (116 s), no console errors |

Each folder's STATUS.md says how to run it and what is open. The interface log is docs/interfaces/CHANGES.md.

## Reviews

- UI critique: review/ui/CRITIQUE-01.md. All findings fixed (app/STATUS.md lists each).
- Challenger: review/challenge/FINDINGS.md. Fixed: C-01, H-01, H-02 (minimum result sealed, Dec 23), M-02, M-03, M-04, M-05, M-01 (warning), L-01 to L-05, L-07. Open: H-03. The review files still describe the old public minimum check.
- Testnet test plan: review/challenge/TESTNET_PLAN.md. Verification guide for outsiders: review/challenge/VERIFY.md.

## Open: founder decisions

1. **H-03, betting after the answer is known.** Options: an oracle-only "close now" function, the automatic oracle closing markets itself (docs/ORACLE.md), or dropping markets that can be decided on any day.
2. **Automatic oracle** (docs/ORACLE.md): timing and the open questions there.

Decided Dec 23: the minimum result stays sealed (built). Imported markets: Predict.fun Dec 23 to 25, then back to Polymarket on Dec 25 (founder decision; public Gamma API, no key; built).

## Open: before testnet

- Oracle and admin addresses (contracts/ignition/parameters, currently zero placeholders).
- Deployer key with tBNB in the Hardhat keystore on the founder's machine (`npx hardhat keystore set BSC_TESTNET_PRIVATE_KEY`). Never commit it.
- Deploy from a clean, tagged tree; verify with `npx hardhat ignition verify chain-97` (not the project build), then `repro-check 97` (TESTNET_PLAN T-1).
- A log-capable BSC testnet RPC for verify:acl's full scan and the app's void-reason detail (the public RPC refuses eth_getLogs). The keeper does not need logs.
- On testnet, measure: HCU per call, public decryption latency, equal gas for covered vs uncovered bets, browser relayer timings.

## Open: other

- docs/CONFIDENTIALITY.md §3 still says the payout is decryptable "after you claim"; with keeper claims it should say "after it's claimed, by you or the keeper". It also needs a short paragraph on the vault binding.
- Critic: add the frontend's clamp fix to review/ui/mocks/cubra.js (noted at the top of app/STATUS.md).
- Launch copy (launch/) still describes the old privacy model; rerun `python3 launch/check_posts.py` after editing.
- Phase 2 (private deposits and withdrawals) not started; spec in docs/SPEC.md §3. Any new contract needing vault access means a new vault design, because the current vault is bound to one markets contract forever.
- Imported markets come from Polymarket (public Gamma API, no key), reversed from Predict.fun on Dec 25 (founder decision). Founder review of the curated list (services/markets/curated.md); the CFP and NFL dates were not verified.
- Domain and name check.
- Automatic oracle: design proposal in docs/ORACLE.md, waiting for the founder's answers (not built).
