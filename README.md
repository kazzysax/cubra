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
