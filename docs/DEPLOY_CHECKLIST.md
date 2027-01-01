# Deploy checklist (BSC testnet, chain 97)

The market maker version (branch `amm`) has not been run against testnet yet. It needs fresh contracts: the old vault cannot be rebound. Keys go in your shell environment only; never in the repo.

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

**tBNB (estimate, not measured on testnet):** deployer 0.3, admin 0.1, oracle 0.05, keeper 0.3. The deploy script refuses a deployer below 0.1. Top up from the BNB Chain testnet faucet. The keeper pays two transactions per batch plus one claim per bettor.

Already fixed in the code (hackathon tokens): USDCMock `0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC`, cUSDCMock `0xbD875FBC6048461f703691793049Da082CeF9e78`.

## Steps (on the machine that holds your keys, starting on branch `amm`)

1. Deploy, in `contracts/`:
   ```bash
   git checkout amm && git pull && npm ci
   npm run deploy:bsc-testnet -- --check   # read-only
   npm run deploy:bsc-testnet -- --yes     # writes exports/deployments.97.json
   ```
2. Liquidity and markets, in `services/` (`npm ci` first; needs `CUBRA_ADMIN_KEY_FILE`):
   ```bash
   npm run markets:fund -- --network bscTestnet --amount 50000 --yes
   npm run markets:topup -- --network bscTestnet --per-category 50 --yes
   ```
   Each market that gets a bet draws 1,000 test USDC, so fund more if bets reach more than 50 markets.
3. Commit and push `contracts/exports/`, `contracts/ignition/deployments/cubra-bsc-testnet-amm/` and `services/markets/curated-topup.json`.
4. Keeper, left running so batches are priced promptly: `npm run keeper -- --network bscTestnet`.
5. Site: once the addresses are committed, run `node scripts/sync-live-markets.mjs` in `app/`, then `npm run build:testnet` and publish `app/dist/`. Leave `VITE_PHASE2=off`.

## Before submitting (owner)

- [ ] Choose a licence and add `LICENSE` at the root (`contracts/LICENSE` is Zama's template licence)
- [ ] Make the repo public
- [ ] Record the video (`launch/VIDEO_SCRIPT.md`) and post the thread (`launch/POSTS.md`), filling `{SITE}`, `{REPO}`, `{VIDEO}`, `{DOCS}`
- [ ] Put the live URL, addresses and video link in `README.md`
- [ ] Until judging ends: keeper running, oracle watching the early-resolvable markets in `services/markets/curated.md`

Deadline: 2027-01-15 23:59 UTC.
