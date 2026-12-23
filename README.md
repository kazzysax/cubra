# Cubra

**Private prediction markets on BNB Chain, built with Zama's FHE.**

Your stake, balance and payout are encrypted before they leave your browser. Your side (Yes or No) is hidden unless you choose to show it. Pool sizes are never revealed, not even after the market settles, because settlement divides on encrypted numbers. Nobody can decrypt any of it: not the Cubra team, the oracle, the keeper or other bettors.

Built for the BNB Chain Privacy Hackathon (Zama track).

> **Status, Dec 23, 2026:** Phase 1 (private markets) is built and tested end to end on a local chain with Zama's FHEVM mock. It is not deployed to BSC testnet yet. See [docs/HANDOFF.md](docs/HANDOFF.md) for what is verified and what is open.

---

## What is private, and who can decrypt it

| Data | Encrypted? | Who can decrypt it |
|---|---|---|
| Your Cubra balance | Yes (`euint64`) | Only you |
| Your stake in a market | Yes | Only you |
| Your side (hidden bet) | Yes (`ebool`) | Only you |
| Your side (public bet) | No, by your choice | Everyone |
| Your payout or refund | Yes | Only you |
| Yes pool and No pool sizes | Yes | **Nobody, ever** |
| Number of bettors on each side | Yes | **Nobody** |
| Whether the market reached its minimum (3 bettors per side, at least 1 cUSDC each) | Yes (`ebool`) | Only each bettor, for their own market, after claiming |
| That your wallet placed a bet in a market | No | Everyone (the bet transaction is public) |
| Market question, close time, outcome | No | Everyone |

No value is ever made publicly decryptable. The full model, including what can still be inferred and how we limit it, is in [docs/CONFIDENTIALITY.md](docs/CONFIDENTIALITY.md).

---

## How a market works

1. **Shield and deposit.** You wrap test USDC into confidential USDC (cUSDC, an ERC-7984 token) and send it to the Cubra vault in one transaction (`confidentialTransferAndCall`). The vault credits your encrypted balance with exactly the amount that moved.
2. **Bet.** The app encrypts your amount, and your side if hidden, in the browser with Zama's SDK. The input proof binds the ciphertext to the markets contract and to your address. The contract debits `select(balance >= amount, amount, 0)` from your balance and adds it to the encrypted pools. A bet larger than your balance becomes an encrypted 0: it never reverts, so a failed bet reveals nothing.
3. **Close.** At the close time, betting stops. No transaction is needed.
4. **Resolve.** For imported markets, the oracle (team multisig) posts the outcome. For community markets, the creator proposes it, then a 24 h challenge window follows (bonds in USDC).
5. **Settle.** The keeper runs an encrypted long division of total pool ÷ winning pool, bit by bit. It is split into 5 transactions to stay inside Zama's per-transaction compute limits. Anyone can run these steps; the keeper only pays gas.
6. **Claim.** The keeper claims for every bettor (`claimFor`), so who claims reveals nothing. Each payout is `select(minimumMet, winnings, exactStake)`: winners get stake × multiplier, losers an encrypted 0, and in a market below the minimum everyone gets their stake back. All three cases run the same operations and emit the same events.

If no outcome arrives within 30 days, or settlement stalls for 30 days, anyone can cancel the market and every stake is refunded.

---

## Verify it yourself

You don't have to trust us. Every claim above can be checked.

**Today, on your machine** (Node 22+):

| Check | Command | What you should see |
|---|---|---|
| Contract tests, including privacy audits | `cd contracts && npm ci && npm test` | 173 passing, among them an audit of every ACL grant in a full market, and a test that a market below the minimum looks identical to the public as one above it |
| Full lifecycle through Zama's SDK | `cd services && npm ci && npm run e2e` | 116/116 checks: each bettor decrypts only their own stake and payout; pools are decryptable by nobody; no value is ever made public |
| Public ACL audit | `cd services && npm run verify:acl` (with the local stack running) | VERIFIED: every access grant our contracts ever made went to our contracts or to the account the transaction acted for |
| The app, end to end in a browser | see [app/STATUS.md](app/STATUS.md) | the scripted run passes with no console errors |
| Reproducible build | `node review/challenge/scripts/repro-check.mjs 31337 [rpcUrl]` | the recorded deployment equals a fresh build (and the on-chain code, given an RPC) |
| Compute limits | `cd contracts && npm run hcu-report` | every transaction at most 85% of Zama's limits ([HCU_REPORT.md](contracts/HCU_REPORT.md)) |

**Once deployed to BSC testnet:**
- Contract source verified on BscScan and Sourcify; addresses and the git commit in `contracts/exports/deployments.97.json`.
- `npm run verify:acl -- --network bscTestnet` against the live contracts. It needs a BSC RPC that serves event logs for the complete scan.
- The app's **Verify** page checks live from your browser:
  - that the vault is bound forever to the markets contract and has no owner;
  - that no market value is publicly decryptable in Zama's access list.
- The step-by-step guide for outsiders is [review/challenge/VERIFY.md](review/challenge/VERIFY.md). The checks we run on deploy day are in [review/challenge/TESTNET_PLAN.md](review/challenge/TESTNET_PLAN.md).

**Independent reviews in this repo:**
- [review/challenge/FINDINGS.md](review/challenge/FINDINGS.md): an adversarial review of the contracts, services and app. Every finding comes with a reproduction. Fixed findings are now regression tests.
- [review/ui/CRITIQUE-01.md](review/ui/CRITIQUE-01.md): a UI quality review against [review/ui/QUALITY_BAR.md](review/ui/QUALITY_BAR.md).

---

## Tech stack, and how each tool is used

### Zama Protocol (FHEVM on BNB Chain)

| Piece | What it is | How Cubra uses it |
|---|---|---|
| **FHE library** (`@fhevm/solidity` 0.14.9) | Encrypted types and operations computed on ciphertexts by Zama's coprocessors | Balances, stakes, pools and counters are `euint64`; sides and "minimum met" are `ebool`. We use `add`, `sub`, `select`, `ge`/`le`, `and`/`or`/`not`, `mul`, `shl`/`shr` (bit-by-bit long division) and `div` by a plaintext. Branching on encrypted data is always a `select`, never an `if`, so nothing leaks through reverts. `ZamaBscConfig` points the contracts at Zama's BNB Chain deployment. |
| **Access Control List (ACL)** | Zama's on-chain registry of who may use or decrypt each encrypted value (handle) | **Cubra's privacy rests on it.** `FHE.allowThis` lets our contracts keep computing on their own values. `FHE.allow(handle, user)` gives a bettor access to their own balance, stake, side and payout, and nothing else. `FHE.allowTransient` passes a value between the vault and the markets contract within one transaction. `FHE.isSenderAllowed` stops anyone from passing someone else's handle into our functions. Pools, counters and the multiplier are never allowed to anyone but the contract. `FHE.makePubliclyDecryptable` is never called. `verify:acl` and the Verify page read this ACL to prove it. |
| **Encrypted inputs and input proofs** (InputVerifier) | A zero-knowledge proof that a ciphertext was made by this user for this contract | Every bet, deposit amount and withdrawal arrives as `externalEuint64`/`externalEbool` plus a proof, checked by `FHE.fromExternal`. A proof made for another user or another contract reverts (tested). |
| **KMS and user decryption** | Zama's threshold key management service (7 of 13 signers on BSC testnet) decrypts only what the ACL allows | When you click "Reveal", you sign an EIP-712 permit and the KMS re-encrypts the value for your browser only. Permits cover only the Cubra contracts and your cUSDC, and last 1 day. |
| **Relayer** (`relayer.testnet.zama.org`) | Zama's gateway between the app and the KMS and coprocessors | The SDK uses it to fetch public keys, register encrypted inputs and request user decryption. |
| **HCU limits** | Zama's per-transaction compute budget (20M HCU, 5M depth on BSC testnet) | Settlement is a resumable state machine of 13 division steps per call, so every transaction stays at least 15% under the limits. Measured in [contracts/HCU_REPORT.md](contracts/HCU_REPORT.md). |
| **Zama SDK** (`@zama-fhe/sdk`, `@zama-fhe/react-sdk` 4.0.0-alpha.20) | Browser and Node client | **App:** encryption in a web worker (loaded only when you open a bet ticket), permits and user decryption, shield and unshield. **Services:** the e2e test and the ACL audit run through the same SDK. |
| **FHEVM Hardhat plugin** (`@fhevm/hardhat-plugin-v3`) | A local mock of the coprocessor, ACL and KMS | All contract tests and the local stack run against it, including real input proofs and permission checks. |
| **Zama Skills** | Zama's guidance for building on FHEVM | Followed by our coding agents. |

### Confidential tokens

| Piece | How Cubra uses it |
|---|---|
| **OpenZeppelin Confidential Contracts** 0.5.3 | ERC-7984 confidential tokens. The vault implements `IERC7984Receiver` to accept one-transaction deposits via `confidentialTransferAndCall`. The local mocks use `ERC7984ERC20Wrapper`. |
| **cUSDCMock** `0xbD875FBC6048461f703691793049Da082CeF9e78` (BSC testnet) | The official Zama test token, used as collateral. You shield USDCMock into it 1:1. |
| **USDCMock** `0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC` (BSC testnet) | Test USDC. Also used, unencrypted, for community market bonds. |
| **OpenZeppelin Contracts** 5.6.1 | `Ownable2Step` for admin handover, `ReentrancyGuard`, `SafeERC20` for bonds. |

### Contracts and tooling

| Tool | Use |
|---|---|
| **Hardhat 3** (from Zama's `fhevm-hardhat-template`) + **Hardhat Ignition** | Build, test, and repeatable deployments (`CubraLocal`, `CubraBscTestnet`) |
| **viem** | Contract calls in tests, services and the app |
| **TypeScript**, ESLint, Prettier | All off-chain code |

### Services ([services/](services/))

| Service | Use |
|---|---|
| **Keeper** | Settles resolved markets, then claims for every bettor (listed on-chain with `bettorsOf`, so no event-log access is needed). It holds no secrets beyond its gas key and can decrypt nothing. Several can run at once safely. |
| **Market importer** | Reads [Predict.fun](https://predict.fun)'s API (a BNB Chain prediction market) to propose imported markets. A person reviews the list. We keep only the question in our own words, the dates and a link back. |
| **verify:acl** | The public ACL audit described above |
| **Local stack** | One command: node, deploy, funded test accounts, seeded markets, demo bets, keeper and app |

### App ([app/](app/))

| Tool | Use |
|---|---|
| **React 19 + Vite 8** | The web app |
| **wagmi 3 + viem** | Wallet connection and contract calls |
| **TanStack Query** | Chain reads and caching |
| **React Router** | Pages: Markets, Market, Portfolio, Money, Create, Resolution, Team tools, Verify |
| **Playwright** | The scripted end-to-end run in a real browser |
| **Figtree and Geist Mono** (open fonts) | Typography, per the brand in [brand/](brand/) |

### BNB Chain

- **BSC testnet** (chain 97) for the hackathon; mainnet after an audit.
- **The public RPC** (`bsc-testnet.bnbchain.org`) is used for reads and writes. It refuses `eth_getLogs`, so everything the keeper and app need is readable from contract views.
- **BscScan and Sourcify** for source verification.

**Planned:** Goldsky for indexing event history, and an automatic oracle that resolves markets from several verified sources ([docs/ORACLE.md](docs/ORACLE.md), a proposal).

---

## Who can do what (trust model)

| Role | Can | Cannot |
|---|---|---|
| Vault | Hold everyone's encrypted balance | Be re-pointed: bound once to the markets contract, then has no owner |
| Admin (team multisig) | Create imported markets, change the oracle address, lower settlement step size; ownership handover is two-step | Read or move any balance, stake or pool |
| Oracle (team multisig) | Post outcomes of imported markets, decide challenges | Decrypt anything; close a market early (open item) |
| Keeper (anyone) | Run settlement steps and claims, which it can only advance, never forge | Decrypt anything; redirect a payout |
| Zama | Operates the coprocessors and KMS; can upgrade its protocol contracts | Decrypt without the ACL allowing it (threshold KMS) |

---

## Repository layout

| Folder | What |
|---|---|
| [contracts/](contracts/) | `CubraVault`, `CubraMarkets`, tests, Ignition modules, ABI exports, HCU report |
| [services/](services/) | Keeper, importer, local stack, e2e, ACL audit |
| [app/](app/) | The web app |
| [docs/](docs/) | Confidentiality model, build spec, interface log, oracle proposal, handoff |
| [review/](review/) | Challenger findings, verification guide, testnet plan, UI quality bar and critique |
| [research/](research/) | Read-only checks run against BSC testnet before building |
| [brand/](brand/) | Logo, colours, type, imagery |
| [launch/](launch/) | Roadmap and launch drafts |

## Run it locally

```bash
cd contracts && npm ci && npm test   # 173 tests
cd ../services && npm ci && npm run dev:stack   # local chain + contracts + markets + keeper + app on :5173
```

[app/STATUS.md](app/STATUS.md) describes demo mode (no chain needed) and local mode.

## Roadmap

| Phase | What |
|---|---|
| **1. Private markets** | Built and tested locally; BSC testnet next |
| **2. Private deposits and withdrawals** | Profiles unlinked from your wallet, deposit and withdrawal rounds, a relayer that pays gas, stealth and split withdrawals |
| 3. Choose what to reveal | Opt-in reveals (agreed list first); shielded balances never |
| 4. Trade before close | Encrypted orders |
| 5. Group markets | |

Mainnet comes after Zama's BNB mainnet launch, an audit and a legal review.

---

Cubra is not affiliated with Zama, BNB Chain or Predict.fun. Test tokens only; nothing here is financial advice.
