# Deploy checklist (BSC testnet, chain 97)

Nothing here has been run against testnet yet. The deploy, market creation and one keeper pass were rehearsed on a local fork of it (Dec 29). Keys go in your shell environment only; never in the repo.

## You provide

| Env var | What | Needed for |
|---|---|---|
| `BSC_TESTNET_RPC_URL` | e.g. `https://bsc-testnet.bnbchain.org` | deploy |
| `BSC_TESTNET_PRIVATE_KEY` | deployer key (0x + 64 hex), a fresh testnet-only key | deploy |
| `CUBRA_ADMIN_ADDRESS` | owns CubraMarkets: creates imported markets, can replace the oracle. A multisig if you have one | deploy |
| `CUBRA_ORACLE_ADDRESS` | proposes outcomes, `closeNow`, decides challenges. Use a different key from admin | deploy |
| `ETHERSCAN_API_KEY` | optional, Etherscan v2 key for source verification | deploy |
| `CUBRA_ADMIN_PRIVATE_KEY` or `CUBRA_ADMIN_KEY_FILE` | key of the admin address (a plain key, not a multisig), to create the imported markets | markets |
| `CUBRA_KEEPER_PRIVATE_KEY` or `CUBRA_KEEPER_KEY_FILE` | keeper key, gas only | keeper |
| `CUBRA_RPC_URL` | optional RPC override for keeper and scripts | keeper, markets |

**tBNB (estimate, not measured on testnet):** deployer 0.3, admin 0.1, oracle 0.05, keeper 0.3. The deploy script refuses a deployer below 0.1. Top up from the BNB Chain testnet faucet. The keeper pays 5 settlement transactions per market plus one claim per bettor.

Already fixed in the code (hackathon tokens): USDCMock `0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC`, cUSDCMock `0xbD875FBC6048461f703691793049Da082CeF9e78`.

## Steps

1. Deploy (one command, in `contracts/`, after `npm ci`):
   ```bash
   npm run deploy:bsc-testnet -- --check   # read-only
   npm run deploy:bsc-testnet -- --yes     # deploys, writes exports/deployments.97.json, verifies if a key is set
   ```
   Commit `contracts/exports/` and `contracts/ignition/deployments/cubra-bsc-testnet/`.
2. Markets (in `services/`): `npm run markets:curate` (rereads the live source and fails on a closed market), then
   `npm run markets:create -- --network bscTestnet --dry-run`, then `--yes` instead of `--dry-run`.
3. Keeper, left running on any machine: `npm run keeper -- --network bscTestnet`.
4. App (in `app/`): `npm run build:testnet`, host `app/dist/` on any static host with SPA fallback to `index.html`. Leave `VITE_PHASE2=off`. Try shield, deposit, bet and reveal in a real browser on the hosted URL.
5. Measure and record: HCU per settlement call, decryption latency, gas of a covered vs an uncovered bet.

## Before submitting (owner)

- [ ] Choose a licence and add `LICENSE` at the root (`contracts/LICENSE` is Zama's template licence)
- [ ] Make the repo public
- [ ] Record the video (`launch/VIDEO_SCRIPT.md`) and post the thread (`launch/POSTS.md`), filling `{SITE}`, `{REPO}`, `{VIDEO}`, `{DOCS}`
- [ ] Put the live URL, addresses and video link in `README.md`
- [ ] Until judging ends: keeper running, oracle watching the early-resolvable markets in `services/markets/curated.md`

Deadline: 2027-01-15 23:59 UTC.
