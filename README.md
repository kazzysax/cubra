# Cubra

**Private prediction markets on BNB Chain: your stake, balance and payout are encrypted with Zama's FHE, and the pools are never revealed to anyone.**

Built for the BNB Chain Privacy Hackathon · Zama track · Team @kazzysax · License: not chosen yet (private repo)

| | |
|---|---|
| Live app | Not deployed yet. BSC testnet is next ([what it needs](docs/HANDOFF.md)) |
| Demo video | Not recorded yet |
| Confidentiality model | [docs/CONFIDENTIALITY.md](docs/CONFIDENTIALITY.md): what is encrypted, and who can decrypt it |
| Verify it yourself | [review/challenge/VERIFY.md](review/challenge/VERIFY.md) |
| Build spec | [docs/SPEC.md](docs/SPEC.md) |

**Start here:** `cd services && npm ci && npm run e2e` runs a full market on a local chain through Zama's SDK. In about 20 seconds it prints 116 checks, among them that every bettor can decrypt only their own stake and payout, and that nobody can decrypt the pools. No wallet is needed. To see the app, run `cd app && npm ci && npm run dev:demo`.

![Placing a sealed position: side hidden by default, amount encrypted in the browser](docs/screenshots/hero.png)

> On a normal prediction market, everyone sees each bet, the pools and the live odds, so whales get copied and market makers trade against the flow. On Cubra the pools stay encrypted forever, even after settlement: payouts are computed by dividing encrypted numbers.

## Results

All numbers below are from runs on a local chain with Zama's FHEVM mock (Dec 23, 2026), and CI reruns the contract tests on every push. BSC testnet results come after the deploy.

| Scenario | On a public prediction market | On Cubra | Evidence |
|---|---|---|---|
| Your stake | Public | Encrypted; only you can decrypt it | `contracts/test/Privacy.ts`; e2e run A |
| Your side (Yes or No) | Public | Hidden by default; public only if you choose | `contracts/test/Privacy.ts` |
| Pool sizes and odds while betting is open | Public, live | Never revealed | e2e: "pools, counters and the multiplier are decryptable by nobody" |
| Pool sizes after settlement | Public | Never revealed: settlement divides on encrypted data | `contracts/test/Privacy.ts`: "decryptable by nobody … never public" |
| A market below the minimum (3 bettors per side) | Bettor counts are public | Looks identical, in public, to a market that met it; each bettor privately gets their stake back | `contracts/test/Privacy.ts`; app e2e screen `04b` |
| Values our contracts ever made publicly decryptable | n/a | **0** | `npm run verify:acl`; the app's Verify page ([screenshot](docs/screenshots/verify-nothing-public.png)) |
| Contract tests | | **188 passing** | `cd contracts && npm test` |
| Full lifecycle checks | | **116 / 116** | `cd services && npm run e2e` |
| Browser end-to-end run | | Passes, no console errors | [app/STATUS.md](app/STATUS.md) |
| Heaviest transaction vs Zama's compute limit | | **83.2%** of the depth limit (settlement step) | [contracts/HCU_REPORT.md](contracts/HCU_REPORT.md) |

## How it works

1. **Shield and deposit.** You wrap test USDC into confidential USDC (cUSDC, an ERC-7984 token) and send it to the Cubra vault in one transaction (`confidentialTransferAndCall`). The vault credits your encrypted balance with exactly the amount that moved.
2. **Bet.** The app encrypts your amount, and your side if hidden, in your browser with Zama's SDK. The input proof binds the ciphertext to the contract and to your address. The contract debits `select(balance >= amount, amount, 0)` and adds it to the encrypted pools. A bet larger than your balance becomes an encrypted 0, so it never reverts and reveals nothing.
3. **Close.** Betting stops at the close time. No transaction is needed.
4. **Resolve.** For imported markets, the oracle (team multisig) posts the outcome. For community markets, the creator proposes it, then a 24 h challenge window follows, with USDC bonds.
5. **Settle.** The keeper computes total pool ÷ winning pool on encrypted data, bit by bit, over 5 transactions, to stay inside Zama's per-transaction compute limit. Anyone can run these steps; the keeper only pays gas.
6. **Claim.** The keeper claims for every bettor (`claimFor`), so who claims reveals nothing. Each payout is `select(minimumMet, winnings, exactStake)`: winners get stake × multiplier and losers an encrypted 0. In a market below the minimum, everyone gets their stake back. All three cases run the same operations and emit the same events.

If no outcome arrives within 30 days, or settlement stalls for 30 days, anyone can cancel the market, and every stake is refunded.

```mermaid
sequenceDiagram
    autonumber
    actor U as You (browser)
    participant Z as Zama SDK + relayer
    participant T as cUSDC (ERC-7984)
    participant V as CubraVault
    participant M as CubraMarkets
    participant K as Keeper
    participant O as Oracle
    U->>T: shield USDC → cUSDC
    U->>Z: encrypt amount (input proof)
    U->>T: confidentialTransferAndCall(vault, enc amount)
    T->>V: hook: credit your encrypted balance
    U->>Z: encrypt stake (and side if hidden)
    U->>M: bet(market, enc stake, enc side, proof)
    M->>V: debit select(balance ≥ stake, stake, 0)
    Note over M: pools += stake, encrypted. Nobody can decrypt them
    O->>M: resolve(market, outcome)
    K->>M: settleStep × 5 (encrypted division)
    K->>M: claimFor(each bettor)
    M->>V: credit select(met, winnings, stake)
    U->>Z: sign a 1-day permit, then decrypt your payout (only yours)
```

### What is private, and who can decrypt it

| Data | Encrypted? | Who can decrypt it |
|---|---|---|
| Your Cubra balance | Yes (`euint64`) | Only you |
| Your stake in a market | Yes | Only you |
| Your side, if hidden | Yes (`ebool`) | Only you |
| Your side, if you chose to show it | No | Everyone |
| Your payout or refund | Yes | Only you |
| Yes and No pool sizes | Yes | **Nobody, ever** |
| Number of bettors on each side | Yes | **Nobody** |
| Whether the market reached its minimum | Yes (`ebool`) | Each bettor in that market, after claiming |
| That your wallet placed a bet in a market | No | Everyone, because the bet transaction is public (Phase 2 removes this link) |
| Market question, close time and outcome | No | Everyone |

No value is ever made publicly decryptable. The full model, including what can still be inferred and how we limit it, is in [docs/CONFIDENTIALITY.md](docs/CONFIDENTIALITY.md).

### Every tool, and how Cubra uses it

**Zama Protocol (FHEVM on BNB Chain)**

| Piece | What it is | How Cubra uses it |
|---|---|---|
| FHE library (`@fhevm/solidity` 0.14.9) | Encrypted types and operations, computed on ciphertexts by Zama's coprocessors | Balances, stakes, pools and counters are `euint64`; sides and "minimum met" are `ebool`. We use `add`, `sub`, `select`, `ge`/`le`, `and`/`or`/`not`, `mul`, `shl`/`shr` (bit-by-bit long division) and `div` by a plaintext. Branching on encrypted data is always a `select`, never an `if`, so nothing leaks through reverts. `ZamaBscConfig` points the contracts at Zama's BNB Chain deployment |
| **Access Control List (ACL)** | Zama's on-chain registry of who may use or decrypt each encrypted value | Cubra's privacy rests on it. `FHE.allowThis` lets our contracts keep computing on their own values. `FHE.allow(handle, user)` gives a bettor access to their own balance, stake, side and payout, and nothing else. `FHE.allowTransient` passes a value between the vault and the markets contract within one transaction. `FHE.isSenderAllowed` stops anyone passing someone else's encrypted value into our functions. Pools, counters and the multiplier are allowed to no one but the contract, and `FHE.makePubliclyDecryptable` is never called. `verify:acl` and the Verify page read this ACL to prove it |
| Encrypted inputs and input proofs (InputVerifier) | A zero-knowledge proof that a ciphertext was made by this user, for this contract | Every bet, deposit and withdrawal arrives as `externalEuint64`/`externalEbool` plus a proof, checked by `FHE.fromExternal`. A proof made for another user or another contract reverts (tested) |
| KMS and user decryption | Zama's threshold key service (7 of 13 signers on BSC testnet), which decrypts only what the ACL allows | "Reveal" in the app signs an EIP-712 permit, and the KMS re-encrypts the value for your browser only. Permits cover only the Cubra contracts and your cUSDC, and last 1 day |
| Relayer (`relayer.testnet.zama.org`) | Zama's gateway between apps and the KMS and coprocessors | The SDK uses it to fetch public keys, register encrypted inputs and request user decryption |
| HCU limits | Zama's per-transaction compute budget: 20M HCU, and 5M sequential depth, on BSC testnet | Settlement is a resumable state machine of 13 division steps per call, so every transaction stays at least 15% under the limits. Measured in [contracts/HCU_REPORT.md](contracts/HCU_REPORT.md) |
| Zama SDK (`@zama-fhe/sdk`, `@zama-fhe/react-sdk` 4.0.0-alpha.20) | Browser and Node client | **App:** encryption in a web worker (loaded only when you open a bet ticket), permits, user decryption, shield and unshield. **Services:** the e2e run and the ACL audit use the same SDK |
| FHEVM Hardhat plugin (`@fhevm/hardhat-plugin-v3`) | A local mock of the coprocessor, ACL and KMS | All contract tests and the local stack run on it, with real input proofs and permission checks |
| Zama Skills | Zama's guidance for building on FHEVM | Followed by our coding agents |

**Confidential tokens**

| Piece | How Cubra uses it |
|---|---|
| OpenZeppelin Confidential Contracts 0.5.3 | ERC-7984 confidential tokens. The vault implements `IERC7984Receiver` to accept one-transaction deposits through `confidentialTransferAndCall`; the local mocks use `ERC7984ERC20Wrapper` |
| cUSDCMock `0xbD875FBC6048461f703691793049Da082CeF9e78` (BSC testnet) | Zama's official test token, used as collateral. You shield USDCMock into it 1:1 |
| USDCMock `0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC` (BSC testnet) | Test USDC. Also used, unencrypted, for community market bonds |
| OpenZeppelin Contracts 5.6.1 | `Ownable2Step` for admin handover, `ReentrancyGuard`, `SafeERC20` for bonds |

**Contracts, services and app**

| Tool | Use |
|---|---|
| Hardhat 3 (from Zama's `fhevm-hardhat-template`) and Hardhat Ignition | Build, test, and repeatable deployments (`CubraLocal`, `CubraBscTestnet`) |
| viem | Contract calls in tests, services and the app |
| Keeper ([services/keeper](services/keeper)) | Settles resolved markets, then claims for every bettor, found with the on-chain `bettorsOf` view, so it needs no event logs. It holds only a gas key, can decrypt nothing, and is safe to run twice |
| Market importer ([services/markets](services/markets)) | Reads [Polymarket](https://polymarket.com)'s public Gamma API (`gamma-api.polymarket.com`, no API key) to propose imported markets. A person reviews the list; we keep the question in our own words, the dates, and a link back |
| `verify:acl` ([services/verify](services/verify)) | The public ACL audit |
| React 19, Vite 8, wagmi 3, TanStack Query, React Router | The web app: Markets, Market, Portfolio, Money, Create, Resolution, Team tools and Verify pages |
| Playwright | The scripted browser end-to-end run |
| Figtree and Geist Mono (open fonts) | Typography, per [brand/](brand/) |
| BSC testnet (chain 97), public RPC `bsc-testnet.bnbchain.org` | Hackathon network. The public RPC refuses `eth_getLogs`, so everything the keeper and app need is readable from contract views |
| BscScan and Sourcify | Source verification at deploy |

### Who can do what

| Role | Can | Cannot |
|---|---|---|
| Vault | Hold everyone's encrypted balance | Be re-pointed: it is bound once to the markets contract, and then has no owner |
| Admin (team multisig) | Create imported markets, change the oracle address, lower the settlement step size. Ownership handover is two-step | Read or move any balance, stake or pool |
| Oracle (team multisig) | Post outcomes of imported markets; decide challenges | Decrypt anything, or close a market early (open item H-03) |
| Keeper (anyone) | Run settlement steps and claims, which it can only advance, never forge | Decrypt anything, or redirect a payout |
| Zama | Operates the coprocessors and KMS; can upgrade its protocol contracts | Decrypt without the ACL allowing it (threshold KMS) |

## Features mapped to criteria

| Zama track criterion | Where to look |
|---|---|
| Use case: what becomes possible when financial data stays confidential | The idea above; [docs/PROJECT_BRIEF.md](docs/PROJECT_BRIEF.md) |
| Confidentiality design: what stays encrypted, and who can decrypt it | [docs/CONFIDENTIALITY.md](docs/CONFIDENTIALITY.md), the tables above, `contracts/test/Privacy.ts`, `verify:acl` |
| Functionality: the full app works on BSC testnet | Works end to end on a local chain today. Testnet deploy pending: [review/challenge/TESTNET_PLAN.md](review/challenge/TESTNET_PLAN.md) |
| User experience: encrypted state is easy to use | One-transaction deposit, hidden side by default, "Reveal" for your own values, keeper claims for you. Screens: [docs/screenshots](docs/screenshots), quality bar: [review/ui/QUALITY_BAR.md](review/ui/QUALITY_BAR.md) |
| Mainnet readiness: clean, tested, documented code | 188 contract tests, 116 e2e checks, adversarial review [review/challenge/FINDINGS.md](review/challenge/FINDINGS.md) with every fix as a regression test, HCU report, reproducible build check |

## What's real and what isn't yet

**Real, and tested on a local chain with Zama's FHEVM mock:**
- **Contracts:** `CubraVault` and `CubraMarkets`, with imported and community markets, encrypted stakes and sides, sealed settlement, the sealed minimum rule, keeper claims, timeouts, bonds and challenges.
- **Services:** the keeper, the Polymarket importer, the ACL audit and the one-command local stack.
- **App:** every Phase 1 screen, in demo mode (labelled demo data, no wallet needed) and against the local chain.

**Not yet:**
- **BSC testnet deploy.** It needs the oracle and admin addresses and a deployer key, which stays on the founder's machine. Until then, the Verify page has nothing live to check.
- **Imported markets.** 12 Yes/No markets across all 8 categories, read from Polymarket's public Gamma API on Dec 25 (it was Predict.fun between Dec 23 and Dec 25).
- **Phase 2** (profiles not linked to your wallet, deposit and withdrawal rounds) is being built and is not in the app yet.
- **Automatic oracle** from several verified sources: a proposal, [docs/ORACLE.md](docs/ORACLE.md).
- **No demo video, no live site.**

## Quickstart

Node 22 or later. Each part has its own lockfile.

```bash
# Contracts: 188 tests, including the privacy audits
cd contracts && npm ci && npm test

# Full lifecycle through Zama's SDK on a local chain: 116 checks
cd ../services && npm ci && npm run e2e

# Everything at once: local chain, contracts, funded test accounts, seeded markets, keeper
npm run dev:stack

# The app: demo data, no chain needed
cd ../app && npm ci && npm run dev:demo
```

### Reproduce the checks

| Check | Command | Expected |
|---|---|---|
| ACL audit | `cd services && npm run verify:acl` (with `dev:stack` running) | VERIFIED: every grant our contracts made went to our contracts or to the account the transaction acted for |
| Reproducible build | `node review/challenge/scripts/repro-check.mjs 31337 [rpcUrl]` | The recorded deployment equals a fresh build, and so does the on-chain code if you give an RPC |
| Compute limits | `cd contracts && npm run hcu-report` | Every transaction at most 85% of Zama's limits |
| App end to end | see [app/STATUS.md](app/STATUS.md) | Passes, no console errors |

On BSC testnet, after the deploy: verified source on BscScan and Sourcify, addresses and the git commit in `contracts/exports/deployments.97.json`, and the same `verify:acl` against the live contracts. The full scan needs an RPC that serves event logs.

## Repo layout

| Folder | What |
|---|---|
| [contracts/](contracts/) | `CubraVault`, `CubraMarkets`, tests, Ignition modules, ABI exports (generated, committed for the services and app), HCU report |
| [services/](services/) | Keeper, importer, local stack, e2e, ACL audit |
| [app/](app/) | The web app |
| [docs/](docs/) | Confidentiality model, build spec, interface log, oracle proposal, Phase 2 brief, handoff, screenshots |
| [review/](review/) | Adversarial findings, verification guide, testnet plan, UI quality bar and critique |
| [research/](research/) | Read-only checks run against BSC testnet before building |
| [brand/](brand/) | Logo, colours, type, imagery |
| [launch/](launch/) | Roadmap and launch drafts |

## Limitations

- **In Phase 1, it's public that your wallet bet in a market**, though never how much or on which side. Phase 2 moves bets to a profile that can't be linked to your wallet.
- **Shielding is public.** The USDC amount you shield into cUSDC is visible, as for any USDC transfer. Shield ahead of time, and in round amounts.
- **Oracle trust.** Imported outcomes and challenges are decided by the team multisig on testnet. A decentralized oracle is planned before mainnet.
- **Zama trust.** Privacy relies on Zama's threshold KMS and coprocessors.
- **Betting after the answer is known** (finding H-03, open). A market decided before its close time can't yet be closed early.
- **Settlement takes 5 transactions** per market (6 with a fee), because of Zama's per-transaction compute limit.
- **The public BSC RPC serves no event logs**, so a complete ACL scan needs an RPC that does. Without one, `verify:acl` reports PARTIAL.

## Credits and prior work

- Zama: [fhevm-hardhat-template](https://github.com/zama-ai/fhevm-hardhat-template) (the contracts project started from it), `@fhevm/solidity`, the FHEVM Hardhat plugin, the Zama SDK and Zama Skills.
- OpenZeppelin: Confidential Contracts (ERC-7984) and Contracts.
- Polymarket: the public Gamma API (no key) used for imported markets. Cubra is not affiliated with Polymarket, Zama or BNB Chain.
- Fonts: Figtree and Geist Mono, under the SIL Open Font License.

## License

Not chosen yet. The repo is private, and a license (MIT or Apache-2.0) is added before it goes public. `contracts/LICENSE` is the BSD-3-Clause-Clear license of Zama's template, which the contracts project started from.

Test tokens only; nothing here is financial advice.
