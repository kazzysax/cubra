# Cubra

**Private prediction markets on BNB Chain: live odds from Cubra's own market maker, with your stake, side, balance and payout encrypted with Zama's FHE.**

Built for the BNB Chain Privacy Hackathon · Zama track · Team @kazzysax · License: not chosen yet (private repo)

| | |
|---|---|
| Live app | The market maker version is not on testnet yet ([deploy checklist](docs/DEPLOY_CHECKLIST.md)) |
| Demo video | Not recorded yet |
| Confidentiality model | [docs/CONFIDENTIALITY.md](docs/CONFIDENTIALITY.md): what is encrypted, and who can decrypt it |
| Verify it yourself | [review/challenge/VERIFY.md](review/challenge/VERIFY.md) |
| Build spec | [docs/SPEC.md](docs/SPEC.md) |

**Start here:** `cd contracts && npm ci && npm test` runs the market maker, vault and privacy tests on a local chain with Zama's mock. No wallet is needed. To see the app on the local chain, run `cd services && npm run dev:stack`.

> On a public prediction market everyone sees each bet, so large bettors get copied and traded against. On Cubra the price is public and moves, but no single bet is: bets are collected in batches, and only a batch's noisy totals are opened to move the odds.

## How it works

1. **Shield and deposit.** You wrap test USDC into confidential USDC (cUSDC, ERC-7984) and send it to the Cubra vault, which credits your encrypted balance.
2. **Bet.** Your amount and side are encrypted in your browser and join the market's current batch. One order is at most 500 cUSDC. You can take it back while the batch is still collecting.
3. **Price a batch.** Once a batch has 3 or more accounts and is 5 minutes old (or the market has closed), anyone can close it. The market maker adds random noise to the Yes and No totals and only those two figures are decrypted. The contract verifies Zama's proof, moves the odds once, and everyone in the batch gets the same price, halfway between the old and new odds.
4. **Resolve.** The oracle (team markets) or the creator (community markets) proposes the outcome, with a 24 h challenge window.
5. **Claim.** Each winning share pays 1 cUSDC into your encrypted balance. The keeper claims for everyone.

The market maker's money: every market that gets a bet draws 1,000 test USDC of liquidity (the team funds team markets; a community creator funds their own). A batch the maker could not pay out is returned. If no outcome arrives within 30 days, anyone can cancel the market and stakes are returned.

### What is private, and who can decrypt it

| Data | Who can see it |
|---|---|
| Your Cubra balance, stake, shares and payout | Only you, unless you unveil your stake |
| Your side | Only you, unless you choose to show it |
| The odds | Everyone |
| Each batch's Yes and No totals | Everyone, roughly: noise is added |
| That your wallet bet in a market, and when | Everyone |
| Market question, close time and outcome | Everyone |

You can unveil your side, your amount or both for a market. Your wallet is public either way. The full model, including what can still be inferred, is in [docs/CONFIDENTIALITY.md](docs/CONFIDENTIALITY.md).

### Every tool, and how Cubra uses it

**Zama Protocol (FHEVM on BNB Chain)**

| Piece | What it is | How Cubra uses it |
|---|---|---|
| FHE library (`@fhevm/solidity` 0.14.9) | Encrypted types and operations, computed on ciphertexts by Zama's coprocessors | Balances, orders, shares and the maker's book are `euint64`; sides are `ebool`. We use `add`, `sub`, `select`, `ge`/`le`, `and`/`or`/`not`, `mul`, `shl`/`shr` (bit-by-bit long division) and `div` by a plaintext. Branching on encrypted data is always a `select`, never an `if`, so nothing leaks through reverts. `ZamaBscConfig` points the contracts at Zama's BNB Chain deployment |
| **Access Control List (ACL)** | Zama's on-chain registry of who may use or decrypt each encrypted value | Cubra's privacy rests on it. `FHE.allowThis` lets our contracts keep computing on their own values. `FHE.allow(handle, user)` gives a bettor access to their own balance, stake, side and payout, and nothing else. `FHE.allowTransient` passes a value between the vault and the markets contract within one transaction. `FHE.isSenderAllowed` stops anyone passing someone else's encrypted value into our functions. Pools, counters and the multiplier are allowed to no one but the contract, and `FHE.makePubliclyDecryptable` is never called. `verify:acl` and the Verify page read this ACL to prove it |
| Encrypted inputs and input proofs (InputVerifier) | A zero-knowledge proof that a ciphertext was made by this user, for this contract | Every bet, deposit and withdrawal arrives as `externalEuint64`/`externalEbool` plus a proof, checked by `FHE.fromExternal`. A proof made for another user or another contract reverts (tested) |
| KMS and user decryption | Zama's threshold key service (7 of 13 signers on BSC testnet), which decrypts only what the ACL allows | "Reveal" in the app signs an EIP-712 permit, and the KMS re-encrypts the value for your browser only. Permits cover only the Cubra contracts and your cUSDC, and last 1 day |
| Relayer (`relayer.testnet.zama.org`) | Zama's gateway between apps and the KMS and coprocessors | The SDK uses it to fetch public keys, register encrypted inputs and request user decryption |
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
| Keeper ([services/keeper](services/keeper)) | Prices ready batches and claims for every bettor. It holds only a gas key |
| Market tools ([services/markets](services/markets)) | Add the team's markets on chain and keep them topped up across daily, weekly, monthly and later closes |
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
| Admin (a single wallet) | Create team markets, change the oracle address. Ownership handover is two-step | Read or move any balance or order |
| Oracle (a single wallet) | Propose team outcomes; close betting early; decide every challenge | Decrypt anything or move funds |
| Keeper (anyone) | Close and price batches, claim for bettors | Decrypt a single bet, or redirect a payout |
| Zama | Operates the coprocessors and KMS; can upgrade its protocol contracts | Decrypt without the ACL allowing it (threshold KMS) |

## Features mapped to criteria

| Zama track criterion | Where to look |
|---|---|
| Use case: what becomes possible when financial data stays confidential | The idea above; [docs/PROJECT_BRIEF.md](docs/PROJECT_BRIEF.md) |
| Confidentiality design: what stays encrypted, and who can decrypt it | [docs/CONFIDENTIALITY.md](docs/CONFIDENTIALITY.md), the table above, `contracts/test/CubraMarkets.ts`, `verify:acl` |
| Functionality: the full app works on BSC testnet | Contracts tested on a local chain; the market maker version is not deployed to testnet yet |
| User experience: encrypted state is easy to use | One-transaction deposit, hidden side by default, live odds, "Reveal" for your own values, keeper claims for you |
| Mainnet readiness: clean, tested, documented code | Contract, service and app checks; no outside audit |

## What's real and what isn't yet

**Tested on a local chain with Zama's FHEVM mock:** the vault and market maker contracts, the keeper that prices batches and claims, and the market tools. The app type-checks, lints and builds; the new market screens have not been tried in a real browser.

**Not yet:**
- **BSC testnet deploy** of the market maker contracts.
- **Private deposits and withdrawals** (hidden wallets) are built behind `VITE_PHASE2=off`: they need a hosted relayer.
- **No demo video.**

## Quickstart

Node 22 or later. Each part has its own lockfile.

```bash
# Contracts
cd contracts && npm ci && npm test

# Everything at once: local chain, contracts, funded test accounts, seeded markets, keeper
npm run dev:stack

# The app alone: BSC testnet (shows an empty "not deployed" state until the contracts are there)
cd ../app && npm ci && npm run dev
```

### Reproduce the checks

| Check | Command | Expected |
|---|---|---|
| ACL audit | `cd services && npm run verify:acl` (with `dev:stack` running) | VERIFIED: every grant our contracts made went to our contracts or to the account the transaction acted for |
| Reproducible build | `node review/challenge/scripts/repro-check.mjs 31337 [rpcUrl]` | The recorded deployment equals a fresh build, and so does the on-chain code if you give an RPC |
| App end to end | see [app/STATUS.md](app/STATUS.md) | Passes, no console errors |

On BSC testnet, after the deploy: verified source on BscScan and Sourcify, addresses and the git commit in `contracts/exports/deployments.97.json`, and the same `verify:acl` against the live contracts. The full scan needs an RPC that serves event logs.

## Repo layout

| Folder | What |
|---|---|
| [contracts/](contracts/) | `CubraVault`, `CubraMarkets`, `CubraPricing`, tests, Ignition modules, ABI exports |
| [services/](services/) | Keeper, oracle, market tools, local stack, ACL audit |
| [app/](app/) | The web app |
| [docs/](docs/) | Confidentiality model, build spec, interface log, oracle proposal, Phase 2 brief, handoff, deploy checklist |
| [review/](review/) | Adversarial findings, verification guide, testnet plan, UI quality bar and critique |
| [research/](research/) | Read-only checks run against BSC testnet before building |
| [brand/](brand/) | Logo, colours, type, imagery |
| [launch/](launch/) | Roadmap and launch drafts |

## Limitations

- **It's public that your wallet bet in a market**, and when.
- **A quiet batch can leak.** Only noisy totals are opened, but with few real bettors, or someone running the other accounts, a side or size can be estimated. Unveiled positions leave others less cover.
- **Odds wobble by a few cents** from the noise.
- **Liquidity is limited**, so large one-sided betting moves the price sharply.
- **Shielding is public**, as for any USDC transfer.
- **Oracle trust.** The oracle has the final word on challenged outcomes and can close a market early.
- **Zama trust.** Privacy relies on Zama's threshold KMS and coprocessors.

## Credits and prior work

- Zama: [fhevm-hardhat-template](https://github.com/zama-ai/fhevm-hardhat-template) (the contracts project started from it), `@fhevm/solidity`, the FHEVM Hardhat plugin, the Zama SDK and Zama Skills.
- OpenZeppelin: Confidential Contracts (ERC-7984) and Contracts.
- Cubra is not affiliated with Zama or BNB Chain.
- Fonts: Figtree and Geist Mono, under the SIL Open Font License.

## License

Not chosen yet. The repo is private, and a license (MIT or Apache-2.0) is added before it goes public. `contracts/LICENSE` is the BSD-3-Clause-Clear license of Zama's template, which the contracts project started from.

Test tokens only; nothing here is financial advice.
