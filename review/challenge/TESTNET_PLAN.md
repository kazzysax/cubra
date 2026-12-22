# Cubra: testnet-day checks (BSC testnet, chain 97)

Each check below has a command and a pass condition. Run them in order, the day the contracts go to chain 97. Paste the outputs into the Results column, or link the logs.

Scripts are in `review/challenge/scripts/`. All of them run from `services/`, which provides viem and the Zama SDK.

| Script | Sends transactions? | Status |
|---|---|---|
| `testnet-readonly.mts` | No | Ran today on chain 97 |
| `repro-check.mjs` | No | Ran today on 31337 |
| `testnet-smoke.mts` | Yes: two throwaway accounts on testnet | Self-tested today on my local node: the flow runs end to end. The local gas pairs differ, as expected on the mock (T-5) |

**What the team must provide:**
- the deployer key in the Hardhat keystore (`npx hardhat keystore set BSC_TESTNET_PRIVATE_KEY`);
- `BSC_TESTNET_RPC_URL`;
- an Etherscan v2 API key (`npx hardhat keystore set ETHERSCAN_API_KEY`);
- a keeper key file, an oracle key or multisig, and two fresh smoke accounts.
  - Each key goes in its own file **outside the repo**, as `services/lib/network.ts:111-126` requires.
  - Each account needs about 0.05 tBNB.
  - USDCMock mints to anyone.

An RPC that serves `eth_getLogs` makes T-8 and T-9 much easier. The public one refuses: "Request exceeds defined limit", confirmed today.

---

## T-0 · The chain is what the local tests assumed (read-only). **Ran today.**

```bash
cd services && NODE_USE_ENV_PROXY=1 npx tsx ../review/challenge/scripts/testnet-readonly.mts
```

**Pass when all of these hold:**
- `chainId` is 97.
- The Zama host contract versions equal `mock.versions`: ACL v0.5.0, FHEVMExecutor v0.6.0, KMSVerifier v0.4.0, InputVerifier v0.2.0, HCULimit v0.5.0. Equal versions mean HCU prices and ACL rules match what the 145 local tests ran on.
- `hcu.maxPerTx` is 20,000,000 and `hcu.maxDepthPerTx` is 5,000,000. CubraMarkets.settleStep at 13 steps uses 4.158M of the depth (HCU_REPORT).
- `kms.threshold` is at least 1 and below `kms.signerCount`.
- All four relayer preflights answer 200 with `allow-origin` echoing the origin.

**Result, Dec 22, 2026 (4.2 s; log in the scratchpad):**
- chain 97, block 149,951,183.
- `eth_getLogs` refused.
- All five versions equal the mock's.
- HCU 20,000,000 per tx / 5,000,000 depth; global per-block cap 2^48−1 (no cap).
- KMS: **13 signers, threshold 7**. Coprocessors: 5 signers, threshold 3.
- cUSDCMock: UUPS proxy (impl `0xc220…6795`), owner `0xE3c1…8d17` (a proxy contract, also the ACL owner), underlying USDCMock, rate 1.
- Relayer `v2/keyurl`, `v2/input-proof`, `v2/public-decrypt`, `v2/user-decrypt`: preflight 200 with `access-control-allow-origin: https://example.com` and `allow-headers: content-type`. `GET v2/keyurl` returned 200 in 141 ms.

**PASS.** Re-run it on the day: an HCU or version change since today breaks the assumption behind FINDINGS H-01.

## T-1 · Deploy from a clean tree, record it, prove the bytecode

```bash
git status --porcelain                      # must print nothing (FINDINGS L-06)
cd contracts
# edit ignition/parameters/bsc_testnet.json: real oracle and admin (zero addresses revert, which is good)
npm run deploy:bsc-testnet                  # Ignition, deployment id chain-97
npm run export                              # writes exports/deployments.97.json
node ../review/challenge/scripts/repro-check.mjs 97 "$BSC_TESTNET_RPC_URL"
npx hardhat ignition verify chain-97 --network bsc_testnet
```

**Pass when:**
- `exports/deployments.97.json` shows `git.dirty: false` and a commit that is pushed or tagged.
- `repro-check.mjs` prints `PASS` for CubraVault and CubraMarkets, with `sources vs this checkout: identical`, `recompiled runtime vs Ignition artifact: MATCH` and `recompiled runtime vs chain: MATCH`, and exits 0.
- `ignition verify` reports both contracts verified on BscScan, and on Sourcify if it is enabled.
- `vault.owner()` is the admin.
- `vault.isMarket(markets)` is true.

Use `ignition verify`, not `npm run verify:bsc-testnet`. The repo script compiles from the project build, and the project build's metadata hash differs from Ignition's isolated build for CubraMarkets. `repro-check` showed exactly this today, comparing a deploy from `artifacts/` with the build-info.

## T-2 · A live deposit through the real cUSDCMock

```bash
cd services && mkdir -p ../review/challenge/logs
CUBRA_SMOKE_A_KEY_FILE=/abs/outside/repo/a.key CUBRA_SMOKE_B_KEY_FILE=/abs/outside/repo/b.key NODE_USE_ENV_PROXY=1 \
  npx tsx ../review/challenge/scripts/testnet-smoke.mts --network bscTestnet --market <open market id> \
  | tee ../review/challenge/logs/smoke-97.log
```

The market must be Open, with `closeTime` at least 30 minutes away. Both accounts must be fresh: the script refuses accounts that already hold a position.

**Pass when:**
- `PASS A: live deposit through cUSDC credits the vault` (0 → 5000000), and the same for B.
- The timings show `shield 6`, `deposit 5`, and `user-decrypt vault balance` both first (with the permit signature) and cached.

**Record:** each timing. The encrypt time in Node was about 9 s in the Dec 21 research.

## T-3 · A real public decryption proof and its latency

There are two measurements, both from the T-2 run:
1. **Unshield:** `A unshield: public decryption + proof (finalizing -> finalize submitted)` and `PASS A unshield 1 pays 1 USDC (public decryption proof accepted on-chain)`. This uses cUSDCMock's `finalizeUnwrap`, which checks the KMS signatures on-chain.
2. **The minimum bit:** run it again with `--min <id>` once any market's minimum check has been requested. It is read-only for that part.

**Pass when:**
- the proof is accepted on-chain, so the unshield pays;
- `PASS market <id> minimum bit decrypts publicly with a KMS proof`;
- the keeper's `finalizeMinimumCheck` tx succeeds (T-7).

**Record:** latency p50 and max over three runs. If the max exceeds about 60 s, the app's "Finish minimum check" copy and the keeper's retry interval (15 s) need adjusting. The keeper already retries when the gateway has not seen `makePubliclyDecryptable` yet (`services/keeper/core.ts:189-193`).

## T-4 · HCU of each call on testnet compared with the mock

Receipts do not report HCU. HCULimit meters it in transient storage and reverts over the limit with `HCUTransactionLimitExceeded` or `HCUTransactionDepthLimitExceeded`. So the check is that every call succeeds at the sizes the mock measured, and that the versions match (T-0).

```bash
# while a market is Resolved (before the keeper takes it); cast is Foundry's CLI (not installed in this workspace):
cast call --rpc-url "$BSC_TESTNET_RPC_URL" <markets> "settleStep(uint256,uint32)" <id> 13 --from <any address>
# or: npm run keeper:once -- --network bscTestnet   (it simulates every step before sending)
```

**Pass when:**
- `betHidden`, `betPublic`, `withdraw`, deposit, `requestMinimumCheck`, `finalizeMinimumCheck`, five `settleStep(id, 13)` calls and `claim` all succeed on chain 97 with no HCU revert;
- the eth_call of `settleStep(id, 13)` does not revert.

**Compare with HCU_REPORT:**

| Call | HCU | Depth |
|---|---|---|
| `settleStep` (13 steps) | 8.29M | 4.158M (83% of the limit) |
| `claim` | 1.885M | |
| `betHidden` | 1.70M | |

On chain 97 the gasUsed should be lower than locally, because the mock pays for storing cleartexts. Record gasUsed per call from the smoke log and the keeper log.

**Margin.** The step size is fixed at 13 (FINDINGS H-01), so the margin cannot be probed on testnet today. With the H-01 fix (caller-chosen steps), `cast call settleStep(id, 14|15|16)` shows how close the limit is.

## T-5 · Equal gas: covered vs uncovered, Yes vs No

This comes from the T-2 run: the `equal gas:` lines and the `gas` object. "Execution gas" is gasUsed minus the intrinsic gas of the calldata, because encrypted inputs and proofs are random bytes.

**Pass when chain 97 gives identical execution gas for each pair:**
- `hidden Yes vs hidden No (first entries, covered)`;
- `hidden covered vs hidden over-balance`;
- `public Yes vs public No`.

**Why only on testnet.** On the local mock these differ, and they do so today: my self-test on a local node gave 2,346,200 vs 2,374,100 (Yes vs No), 2,265,538 vs 2,106,356 (covered vs over-balance: 8 × 19,900 − 18, from zero cleartexts stored by the mock), and 1,348,864 vs 1,348,869 (public). The real executor stores no values, and the HCULimit block meter costs the same for every transaction, so the pairs should be equal.

**If any pair differs on chain 97,** the sentence "costs the same gas" must go from CONFIDENTIALITY.md:54 and `app/src/lib/privacy.ts:66-67` (FINDINGS M-05).

## T-6 · Browser relayer: CORS and timings

```bash
cd app && npm run build -- --mode testnet && npx vite preview --port 5200 --strictPort
```

Open http://localhost:5200 in Chrome with DevTools (Network and Console), connect a testnet wallet, and go through: Add funds → bet hidden → reveal → Cash out.

**Pass when:**
- the console shows no CORS errors (T-0 already shows the preflights pass for any origin);
- every request to `relayer.testnet.zama.org` returns 2xx;
- the wallet's permit prompt lists exactly the markets, vault and cUSDC addresses, with a 1-day duration;
- each step ends in the UI's done state.

**Record** these timings from the Network tab:
- the first public key download (`v2/keyurl`, then the key file);
- `v2/input-proof` for one bet (encrypt plus proof);
- `v2/user-decrypt` for a reveal;
- the whole bet from click to done.

## T-7 · The keeper on testnet

```bash
cd services && mkdir -p ../review/challenge/logs
CUBRA_KEEPER_KEY_FILE=/abs/outside/repo/keeper.key NODE_USE_ENV_PROXY=1 npm run keeper -- --network bscTestnet
# in a second terminal, the same command again: must refuse to start (lock per chain + key)
```

Use a market with at least 3 bettors on each side (6 wallets, or the T-9 run) and a `closeTime` 30–60 minutes away.

**Pass when:**
- After close, the keeper sends `requestMinimumCheck`, then `finalizeMinimumCheck` within a few passes, and the market reaches `AwaitingOutcome`.
- The oracle resolves the market (`resolve`).
- The keeper sends 5 `settleStep` txs and the market reaches `Settled`.
- No key or secret appears in the log.
- A second instance refuses to start.
- Killing the keeper mid-settlement and starting it again resumes from `settleDone`.

**Record:** the time from close to AwaitingOutcome, the time from resolve to Settled, and the tBNB spent.

## T-8 · verify:acl on testnet

```bash
cd services && mkdir -p ../review/challenge/logs
NODE_USE_ENV_PROXY=1 npm run verify:acl -- --network bscTestnet --accounts <every bettor address, comma separated> --keeper <keeper address>
# with an RPC that serves logs, bettors are found from events:
CUBRA_RPC_URL=<rpc with eth_getLogs> npm run verify:acl -- --network bscTestnet
```

**Pass when:** it exits 0 and every line says `OK`.

**Known limit.** It checks only the listed addresses (FINDINGS M-04). Until M-04 is fixed, also do these by hand on BscScan:
1. Vault, Events tab: the only `MarketAuthorized(market, true)` names the markets contract. `isMarket(<that>)` is true, and `owner()` is the admin.
2. ACL contract `0x9Adac873…ac36`, Events: filter `AllowedForDecryption`. Every handle listed is a `minimumCheckHandle(id)`, and nothing else.
3. For one market, call `sealedHandles(id)` on BscScan's Read Contract tab. For each handle, the ACL's `isAllowed(handle, <bettor>)` returns false for every bettor.

## T-9 · A full lifecycle on testnet (judge demo rehearsal)

There is no script for this; the local `npm run e2e` warps time and refuses other chains.

1. Create a short market:
   ```bash
   npm run markets:create -- --network bscTestnet --yes
   ```
   Or `createImported` from the admin with `closeTime` now + 45 min.
2. Six wallets bet, mixing hidden and public, with at least 3 on each side, at least 1 cUSDC each, and one over-balance bet.
3. Close the market. The keeper runs the minimum check (T-7). The oracle resolves. The keeper settles.
4. Everyone claims.
5. Each wallet reveals its own payout in the app.
6. Wallet 2 tries to reveal wallet 1's stake and is refused.
7. Run T-8.

**Pass when:**
- each payout equals `floor(stake × floor(total × 2^20 / winners) / 2^20)`, computed by hand from the bettors' own numbers;
- the refusal is shown;
- T-8 passes;
- no `AllowedForDecryption` event exists other than the minimum bit's.

## T-10 · Mainnet-readiness notes to record on the day

- The gasUsed table per call, multiplied by the BSC mainnet gas price, gives the user cost per bet and claim.
- Check whether Zama publishes chain-56 HCU limits and a block cap (`testnet-readonly.mts` reads them when pointed at a BSC mainnet RPC). Settlement needs 4.158M depth per tx (H-01).
- Note which `@zama-fhe/sdk` line was used: the alpha (I-01).

---

## Local runs, Dec 22, 2026 (done)

Each run used my own ports. Every node was checked for account #0 nonce 0 before use and stopped afterwards.

| Check | Command | Time | Result |
|---|---|---|---|
| Contracts suite (baseline, before my files) | `cd contracts && npm test` | 2m42s | 134 passing |
| Contracts suite with the 11 challenge PoCs | `cd contracts && npm test` | 2m50s | **145 passing**, exit 0 |
| Contracts lint (ESLint + Prettier) | `cd contracts && npm run lint` | 10s | exit 0 |
| Services e2e | `cd services && npm run e2e -- --port 8561` | 19.8s | **85/85 checks passed** |
| App UI-driven e2e | copy of `app/scripts/e2e-local.mjs` (writes to scratchpad, not app/) against vite on 5200 + node 8562 | 51s | passed: deposit, hidden and public bets, reveal, minimum check, resolve, 5 settlement clicks, claims, payouts 10.00 / 0.00; no console errors |
| ACL check | `cd services && npm run verify:acl -- --port 8562` | 1.5s | 30/30 OK across 4 markets |
| ACL check after the C-01 live attack | `admin-attack-local.mts --port 8562`, then `verify:acl` | 2.6s + 1.5s | balance recovered exactly (25000000); verify:acl still **30/30 OK** (FINDINGS M-04). Repeated on a fresh node 8565: 12345678 recovered, **16/16 OK** |
| Reproducible build | `node review/challenge/scripts/repro-check.mjs 31337` | 6.3s | 4/4 PASS (sources identical, recompiled runtime = Ignition artifact) |
| Reproducible build vs a chain | same with `http://127.0.0.1:8563`, a deploy made from `artifacts/` | 6s | CUSDCMock and CubraVault MATCH; USDCMock and CubraMarkets `only the metadata hash differs`. The tool catches a build that is not the recorded one |
| Smoke self-test | `testnet-smoke.mts --port 8564` (local node) | 2.9s | all money, privacy and unshield checks PASS; the 3 gas pairs differ locally (expected, see T-5) |
