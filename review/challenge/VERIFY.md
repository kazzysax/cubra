# Cubra: how anyone can verify the confidentiality claims

This document lists every claim in `docs/CONFIDENTIALITY.md` with the evidence a stranger can check: commands, or clicks on an explorer, and what they should see.

**Status key:**
- **Ready now**: works today, locally or read-only on chain 97.
- **Needs testnet deploy**: works once Cubra is on chain 97 (TESTNET_PLAN T-1).
- **Needs code changes**: the claim is not true as built, or not checkable, until a finding in `FINDINGS.md` is fixed.

**Tools used below.**
- **Explorer:** BscScan testnet, `https://testnet.bscscan.com/address/<address>`. Use the Read Contract or Read as Proxy tab, and the Events tab.
- **ACL:** Zama's ACL on chain 97, `0x9Adac873Ae2f737AF011f0778305Cff0B220ac36`.
  - `isAllowed(handle, account)` is true when `account` may use or decrypt the handle.
  - `isAllowedForDecryption(handle)` is true when anyone may publicly decrypt it.
- **Handles:**
  - `vault.balanceOf(account)`;
  - `markets.positionOf(id, account)`, which gives stakeYes and stakeNo;
  - `markets.payoutOf(id, account)`;
  - `markets.sealedHandles(id)`, which gives poolYes, poolNo, qualYes, qualNo and the multiplier;
  - `markets.minimumCheckHandle(id)`.
- **Scripts** are in `review/challenge/scripts/` and run from `services/`.

---

## 1. Claims and evidence

| # | Claim (CONFIDENTIALITY.md) | How a stranger checks it | What they should see | Status |
|---|---|---|---|---|
| 1 | Your Cubra balance is encrypted; only you can decrypt it; "never made public, in any phase" (§3, line 37) | Read `vault.balanceOf(you)` and `ACL.isAllowed(h, you)`, `isAllowed(h, <any other address>)`, `isAllowedForDecryption(h)`. In the app: Money, "Reveal" | A 32-byte handle, never a number. `true` for you; `false` for others; `false` for public. Reveal shows your number after a wallet signature | Handles and ACL: **Ready now** locally (`contracts/test/Privacy.ts`, e2e, verify:acl), **Needs testnet deploy** on chain 97. "Only you": **Needs code changes**. The vault owner can authorize a contract that reads and hands out any balance (**FINDINGS C-01**), and the ACL on your handle still looks clean |
| 2 | Your stake on each side: only you (§3, line 38) | `positionOf(id, you)` → two handles → `isAllowed` as in #1 | `true` for you only; `false` for the oracle, admin, creator, keeper and other bettors | Ready now locally; Needs testnet deploy. Caveats: puppets (**M-01**) and C-01 |
| 3 | Your side is hidden by default; "nobody can tell which side you took" (§3, line 39; line 52) | On BscScan, open a `betHidden` tx: the input shows two `bytes32` handles and a proof, and the event `Bet(id, account)` has no side. Read `sealedHandles(id)` before and after the tx | No side and no amount anywhere. **Both** pool handles change on a hidden bet; only one changes on a public bet, which emits `BetWithSide` | Mechanics: Ready now locally, Needs testnet deploy. Claim as worded: **Needs code changes**. The public "minimum met" bit plus shown sides reveals hidden sides near the minimum (**H-02**), and claims reveal winners afterwards (**M-02**) |
| 4 | Your payout: only you, after you claim (§3, line 40) | `payoutOf(id, you)` → `isAllowed` | You only | Ready now locally; Needs testnet deploy |
| 5 | YES and NO pool sizes: "Nobody, ever" (§3, line 41) | `sealedHandles(id)` → for poolYes and poolNo: `isAllowedForDecryption` is false. ACL **Events** filtered by each handle: the only `Allowed` account is the markets contract (`allowThis`). The tool: `npm run verify:acl -- --network bscTestnet --accounts …` | No public flag, and no grant to any wallet | verify:acl: Ready now locally (30/30 OK), Needs testnet deploy. The event scan is manual today (the public RPC refuses `eth_getLogs`). A complete check **needs code changes M-04**: verify:acl checks only a list of addresses, and divisor and remainder are not exposed. Edge case **L-02**: a pool equals the first bettor's stake handle in the creation block |
| 6 | The payout multiplier: nobody (§3, line 42) | After settlement: `sealedHandles(id).multiplier` → as #5 | As #5 | As #5 |
| 7 | Bettor counts: nobody; only "minimum met" is public (§3, line 43; §7 rule 4) | `qualYes` and `qualNo` from `sealedHandles` → as #5. `isAllowedForDecryption(minimumCheckHandle(id))` → true after close. ACL Events filtered on `AllowedForDecryption`: only minimum-check handles appear | Counts private; one public bit per market | Ready now locally; Needs testnet deploy |
| 8 | Participation, deposits and withdrawals are public; amounts are encrypted (§3, lines 44-45) | Vault Events: `Withdrew(account)`. cUSDC `ConfidentialTransfer(from, to, handle)` | Addresses yes, amounts never (handles only) | Ready now locally; Needs testnet deploy. Cash out can link amounts (**L-03**) |
| 9 | Shield and unshield amounts are public (§3, line 46) | USDCMock `Transfer` events | Plain amounts, by design | Ready now (any shield on chain 97) |
| 10 | A failed bet becomes an encrypted 0, "looks exactly like a real bet and costs the same gas" (§3, line 54; §4, line 73) | Same events: compare a covered and an over-balance bet in the explorer. Gas: `testnet-smoke.mts`, the `equal gas:` lines | Identical events. **Identical execution gas on chain 97** | Events and amount-0: Ready now (e2e, smoke self-test). Gas: **Needs testnet deploy** (TESTNET_PLAN T-5). The local mock differs by 159,182 gas, so local numbers can't support the claim (**M-05**, I-05) |
| 11 | Every public decryption used on-chain is checked with `FHE.checkSignatures` (§7 rule 5) | Read the verified source of `finalizeMinimumCheck` (`CubraMarkets.sol:321-342`) on BscScan. The KMS verifier `0x1F7C…cdcB` → `getKmsSigners()`, `getThreshold()` | `FHE.checkSignatures(handles, cleartexts, proof)` against the **stored** handle, and the state moves on, so it can't be replayed. 13 signers, threshold 7 | Code: Ready now (and after T-1, on BscScan). Signers: **Ready now** (`testnet-readonly.mts`) |
| 12 | Oracle, admin and keeper have no ACL rights on any handle (§7 rule 6) | verify:acl lists the admin, oracle and keeper per handle | `false` everywhere | Ready now locally; Needs testnet deploy. **Needs code changes C-01**: rights can be granted through a market the owner authorizes, which verify:acl does not see (**M-04**) |
| 13 | Encrypted inputs are bound to the Cubra contract and the sender (§7 rule 7) | Local: e2e check `an input encrypted for B2 can't be used by B1` (passes). Chain 97: `research/testnet-checks/enc.mjs`, a dry run where the same input from another address reverts `InvalidSigner` (Dec 21) | Revert for the wrong user or contract | **Ready now** |
| 14 | Payouts round down; the sum never exceeds the pool (§7 rule 8) | `cd contracts && npm test`: the randomized reference-model tests | 145 passing (Dec 22) | **Ready now** |
| 15 | The key service is a threshold network; no single operator, and not the Cubra team, holds the key (§1) | `testnet-readonly.mts` → `kms.signers`, `kms.threshold` | 13 signers, threshold 7 (chain 97, Dec 22). Zama's owner contract `0xE3c1…8d17` can upgrade the ACL and verifiers (I-03) | **Ready now** |
| 16 | Permits are scoped to Cubra contracts and short-lived (§4, line 74) | Sign a reveal in the app and read the EIP-712 message in the wallet | The contract list: markets, vault **and cUSDC**. Duration: 1 day | Ready now (local build), Needs testnet deploy (testnet build). **Needs code changes M-05**: the wording omits cUSDC, and the SDK transport key lasts 30 days |
| 17 | The app warns on markets close to the minimum (§4, line 71) | Open a market with few bettors | A warning | **Needs code changes M-01**: no per-market warning exists |
| 18 | The deployed code is the published code | Section 2 below | Exact match on BscScan and Sourcify; `repro-check.mjs` PASS | **Needs testnet deploy**, from a clean tagged tree (**L-06**). The tool: Ready now |
| 19 | (Implied by the claims above) Only Cubra's markets contract can move vault balances | Vault Read: `owner()`, `isMarket(markets)`. Vault Events: every `MarketAuthorized` | Exactly one `MarketAuthorized(markets, true)` and nothing else | The check: **Needs testnet deploy**. As a guarantee: **Needs code changes C-01** (lock or timelock `setMarket`) |

---

## 2. Source verification (BscScan and Sourcify)

**What was deployed.** `contracts/exports/deployments.97.json` is written by `npm run export` after the Ignition deploy. For each contract it names `address`, `sourceName` and **`buildInfo`**, the Ignition build-info for that contract. Verify against that file, not against `contracts/artifacts/`. Ignition compiles each contract in an isolated build, and the metadata hash differs from the project build for CubraMarkets. I reproduced this today: a deploy from `artifacts/` shows `only the metadata hash differs` for USDCMock and CubraMarkets.

**Settings, all in the build-info's `input.settings`:**
- solc `0.8.27+commit.40a35a09`;
- `evmVersion` cancun;
- optimizer enabled, `runs` 200;
- viaIR false;
- remappings for `@fhevm/solidity@0.14.9`, `@openzeppelin/confidential-contracts@0.5.3`, `@openzeppelin/contracts@5.6.1` and `encrypted-types@0.0.4`;
- license: the SPDX is MIT in the sources (I-06).

**Constructor arguments:**
- CubraVault: `(cUSDCMock 0xbD875FBC6048461f703691793049Da082CeF9e78, deployer)`. The deployer is the initial owner; ownership is transferred to the admin afterwards (`ignition/modules/CubraBscTestnet.ts:24-29`).
- CubraMarkets: one `Params` struct.
- Ignition records both in `ignition/deployments/chain-97/journal.jsonl`.

**The team runs:**
```bash
cd contracts && npx hardhat keystore set ETHERSCAN_API_KEY      # Etherscan v2 key, covers BscScan
npx hardhat ignition verify chain-97 --network bsc_testnet        # uses Ignition's own build-info
```

**A stranger checks:**
- BscScan → the contract → **Contract** tab. It shows a green check and "Source Code Verified (Exact Match)", with the compiler and optimizer settings above.
- Manual re-verification:
  1. Run `jq .input <buildInfo> > input.json`.
  2. In BscScan, choose "Verify & Publish", then "Solidity (Standard-Json-Input)" and compiler v0.8.27+commit.40a35a09.
  3. Upload `input.json`.
  4. Enter the ABI-encoded constructor args from the end of the creation tx input.
- Sourcify: `https://sourcify.dev/#/lookup/<address>` (the link the Verify page uses) should show "exact match" for chain 97. It is not tested here: this workspace's proxy blocks sourcify.dev, testnet.bscscan.com and api.etherscan.io (HTTP 403). Check the link on the day.

## 3. Reproducible build (Ready now; on chain 97 after T-1)

```bash
node review/challenge/scripts/repro-check.mjs 97 https://bsc-testnet.bnbchain.org   # or: 31337 [http://127.0.0.1:<port>]
```

For each contract in the deployment record, the script:
1. compares every `project/…` source inside the build-info with this checkout;
2. recompiles the build-info input with solc 0.8.27 (the binary Hardhat downloads, or `--solc <path>`) and compares the runtime bytecode with Ignition's artifact;
3. with an RPC, compares the bytecode with the code on chain, with immutable slots masked.

It exits 0 only if everything matches.

**Today, on 31337:** 4/4 PASS. Sources are identical and the recompiled runtime equals the Ignition artifact. Against a node where the contracts were deployed from `artifacts/`, it correctly reported 2 metadata-only mismatches.

The record must name a commit you can check out. Today `exports/deployments.31337.json` names `9d27e29` with `dirty: true` (L-06). Deploy chain 97 from a clean, tagged commit.

## 4. The public ACL check

- **Local (Ready now):** `cd services && npm run verify:acl -- --port <port>`. For every market it checks the pools, counts and multiplier against the admin, oracle, keeper, creator, vault and every bettor, and that the minimum bit is the only public value. Today: 30/30 OK.
- **Chain 97 (Needs testnet deploy):** `npm run verify:acl -- --network bscTestnet --accounts <bettors>`. Add `CUBRA_RPC_URL=<rpc with logs>` to find bettors automatically.
- **What it cannot see yet (M-04):**
  - grants to addresses it doesn't list;
  - the vault's market list;
  - the divisor and remainder.

  Proof: after an admin-authorized contract read a balance and handed it to the admin, it still printed 30/30 OK (`review/challenge/scripts/admin-attack-local.mts`, local only).
- **Manual completion on BscScan until M-04 is fixed:** see TESTNET_PLAN T-8, items 1–3:
  - vault `MarketAuthorized` events;
  - ACL `AllowedForDecryption` events, which should be minimum handles only;
  - `isAllowed` for `sealedHandles`.

## 5. End-to-end runs anyone can repeat (Ready now, locally)

| What | Command | Expect |
|---|---|---|
| Contract tests, including ACL, privacy, reference model, HCU, and the 11 challenger PoCs | `cd contracts && npm ci && npm test` | 145 passing, about 3 min |
| Whole lifecycle through the Zama SDK (cleartext transport) | `cd services && npm ci && npm run e2e -- --port 8561` | `85/85 checks passed`, about 20 s |
| Through the real app UI | `app/scripts/e2e-local.mjs`. See `app/STATUS.md`. It writes `app/.env.local-node.local` and `app/screenshots/e2e` | Passes with no console errors, about 50 s |
| ACL | `cd services && npm run verify:acl -- --port <port>` | all OK (but see §4) |
| Chain 97 read-only facts | `cd services && NODE_USE_ENV_PROXY=1 npx tsx ../review/challenge/scripts/testnet-readonly.mts` | T-0 values |
| Chain 97 live smoke (needs two funded throwaway keys) | `testnet-smoke.mts --network bscTestnet --market <id>` | TESTNET_PLAN T-2, T-3, T-5 |

## 6. What the in-app Verify page should show

**Already there** (`app/src/routes/Verify.tsx`):
- addresses with BscScan and Sourcify links;
- the who-can-see table from CONFIDENTIALITY;
- a per-market ACL check (admin, oracle, creator, you);
- the commit and solc;
- the "How it works" and "Limits and trust" lists.

**Add, so that a judge can check the claims without the repo:**
1. **Vault authority**, shown live:
   - `vault.owner()`;
   - every `MarketAuthorized` event and the current `isMarket` value of each;
   - a red line if any address other than CubraMarkets is authorized.

   Until C-01 is fixed, also show the plain sentence "the vault owner can authorize contracts that read and move balances".
2. **Owners and roles:** `markets.owner()`, `oracle()`, and whether each is a contract (a multisig) with its threshold.
3. **Zama facts:** the KMS signers and threshold (13 / 7), the HCU limits, and the Zama contract versions, read live as in `testnet-readonly.mts`.
4. **Build record:**
   - the commit, with a link, and the `dirty` flag (it must be false);
   - the build-info file name;
   - "Exact Match" status links;
   - the one-line `repro-check.mjs` command.
5. **ACL check, extended:**
   - the user's own balance handle (allowed to you and to the vault only);
   - "public decryptions so far", the `AllowedForDecryption` events, when the RPC serves logs.

   Word the result as "not decryptable by any of these N addresses" rather than "nobody" (M-04).
6. **Per-market privacy strength:**
   - the number of distinct bettor wallets;
   - the number of hidden bettors;
   - a warning near the minimum (M-01, H-02).
7. **Fix the copy:**
   - "Permits are scoped to Cubra contracts and cUSDC, 1 day";
   - "Equal gas" only after T-5 passes on chain 97 (M-05).
