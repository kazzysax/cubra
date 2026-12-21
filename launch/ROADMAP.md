# Cubra Roadmap

> This file has three parts. **Part A** is public-facing: once the `[PENDING MODEL]` items are resolved and the status chips are set, it can go on the website and docs. **Part B** is internal (dates, dependencies, risks); don't publish it. **Part C** is the changelog; update it each time something ships.
> Every privacy statement must match `docs/CONFIDENTIALITY.md`.
>
> ⚠️ **[PENDING MODEL]:** CONFIDENTIALITY.md was rewritten on Dec 21. **Decided:** sides (YES/NO) are public on the profile; stakes, balances and payouts are encrypted. **Still open:** whether wallet unlinking ships in Phase 1. Original note: the public sees a **pseudonymous Cubra profile** and which markets it took part in; **nobody can link that profile to the user's real wallet**; all amounts and balances stay encrypted. Every line marked `[PENDING MODEL]` must be rewritten from the updated CONFIDENTIALITY.md before publishing. Claims that hold under both the old and new model (encrypted amounts, balances, pools until resolution, payouts) are written out in full.

---

# Part A — Public roadmap

**Cubra: private prediction markets on BNB Chain, powered by Zama FHE.**
On public prediction markets, big positions get spotted, the wallets behind them get tracked, and the people behind those wallets get exposed. Cubra keeps your amounts encrypted `[PENDING MODEL: + "and keeps your positions unlinked from your real wallet"]`. We're releasing it in phases. Each phase ships with an updated, plain-language table of **what is encrypted and who can decrypt it**.

Status key: 🟢 Live on BSC testnet · 🟡 Building · ⚪ Planned · 🔭 Exploring
*(Today everything is on BSC testnet with test tokens. Nothing on Cubra uses real money yet. Cubra has no token.)*

## Phase 1: Confidential Markets · 🟡 *(→ 🟢 when live)*
The core of Cubra.
- **Encrypted stakes.** Your stake is encrypted in your browser before it's sent. Only you can decrypt it. Your side (YES or NO) is public on your profile; how much you put on it is not.
- **Hidden pools until resolution.** YES and NO pool totals stay encrypted while a market is open. Nobody can decrypt them: not other users, not the market creator, not the oracle, not the Cubra team.
- **Verified reveal at settlement.** When the outcome is final, only the pool totals are revealed, with a Zama KMS proof checked on-chain. Your own stake is never revealed to anyone else, even after resolution.
- **Private payouts.** Your payout is computed on encrypted data. After you claim, only you can decrypt it.
- **Confidential collateral.** Positions use a confidential token (cUSDC on testnet). Your balance is encrypted and only you can read it.
- `[PENDING MODEL]` **Pseudonymous profiles.** What the public sees (profile + markets entered) and how the profile is kept unlinked from your wallet.
- **Imported markets.** Public questions and end dates mirrored from Polymarket's public data, with positions in Cubra's own encrypted pools. Cubra is not affiliated with Polymarket.
- **Community markets.** Anyone can create a YES/NO market. The creator proposes the outcome, a challenge window follows, and disputes go to the oracle. Creators get no special view of stakes or pools.
- **Small-market protection.** If either side has too few participants at close, the market is voided and everyone is refunded their encrypted stake, with nothing revealed.
- **Wallet connect web app**, with a "Who can see what" panel on every market.

**What's public (we say it up front):** the market question, close time and outcome; your profile name, the markets it entered and the side it took in each. `[PENDING MODEL: the wallet-side list (deposits, shield/unshield) depends on whether unlinking ships in Phase 1]`

## Phase 2: Private Deposits & Stealth Withdrawals · ⚪ *(→ 🟡 / 🟢)*
`[PENDING MODEL]` The scope may change: if wallet unlinkability moves into Phase 1, some of this moves too.
- **Private deposits.** Collateral stays in confidential tokens, so your balance and the amounts markets pull from it are encrypted. `[PENDING MODEL: what the shield step reveals]`
- **Batched positions.** Positions are grouped to make timing analysis much harder.
- **Stealth withdrawals.** Withdraw to a fresh stealth address (ERC-5564), with sponsored gas. `[PENDING MODEL: exact linkage claim]`
- **Private portfolio.** Your history, indexed with Goldsky, decrypts only for you.

## Phase 3: More features on a release timeline · ⚪
Released one at a time. Each comes with its own "who can see what" update.
- **Multi-outcome markets:** more than YES/NO, with every outcome pool encrypted until resolution.
- **Private leaderboards with opt-in proofs:** show your forecasting record only if you choose to.
- **Cross-chain deposits** via Zama's Confidential Bridge (depends on availability).
- **Opt-in auditor access:** you choose to share your own history with a specific auditor. Off by default.

## Path to mainnet · 🔭
Cubra will move to BNB Smart Chain mainnet only when **all** of these are true:
1. Zama's protocol is live on BNB mainnet (Zama has said 2027).
2. Confidential stablecoins are available on BSC mainnet.
3. An independent security audit is complete and its findings are fixed.
4. A legal review of market types and availability is done.

Until then, Cubra runs on BSC testnet only. We'll share mainnet timing only once these are confirmed.

---

# Part B — Internal roadmap (do not publish)

Targets come from `docs/PROJECT_BRIEF.md`. Gates (G#) are defined in `launch/UNVEIL_PLAN.md` §3. "Post" means the beat unlocked by that milestone.

| # | Milestone | Target | Depends on | Gate | Unlocks post | Risk / note |
|---|---|---|---|---|---|---|
| 0.1 | **Confidentiality model decision + CONFIDENTIALITY.md rewrite** (profile, unlinkability, side visibility, shield step) | **Dec 23** | founder | G-M | All privacy copy from B4 on | **Blocker.** B1–B3 avoid the open points. If it slips past Dec 26, the reveal copy can't be finalized. |
| 1.1 | Hardhat project, `@fhevm/hardhat-plugin`, core market contract | Dec 24 | 0.1 | — | — | The new model may change contract scope |
| 1.2 | ACL test suite (CONF §5 rule 8) green locally | Dec 26 | 1.1 | G1 | B4 | — |
| 1.3 | Deploy and verify Phase 1 on BSC testnet (chain 97), cUSDCMock collateral | Dec 27 | 1.2 | G2 | B5 | Testnet RPC/relayer instability: keep 1 day of buffer |
| 1.4 | Web app live: wallet connect, Zama React SDK encryption, shield/unshield, own-decrypt, "Who can see what" panel `[PENDING MODEL: + profile]` | Dec 28 | 1.3, domain | G2 | B5, B6 | Domain undecided |
| 1.5 | Importer (public question data) + oracle service | Dec 30 | 1.3 | G2a | B7 | No third-party branding in UI |
| 1.6 | Community market creation + challenge window | Dec 31 | 1.3, final N | G2b | B8, B9 | N must be fixed before posts |
| 1.7 | Demo market created at launch, closes ~Jan 2, ≥ N participants | Dec 28 → Jan 3 | 1.6 | — | B10 | If seeded by team wallets, disclose it |
| 1.8 | First resolution: public decryption + `checkSignatures` + private claim | Jan 3–4 | 1.7 | G3 | B10 | KMS public decryption latency on testnet |
| 1.9 | Decoy positions in UI (if still part of the model) | Jan 4 | 1.4 | — | B11 line | Cut the line if not shipped |
| 2.1 | CONFIDENTIALITY.md Phase 2 section | Jan 6 | 0.1 | — | B12–B14 | Blocker for Phase 2 copy |
| 2.2 | Stealth withdrawals (ERC-5564) + gas sponsorship | Jan 8 | 1.3 | G4 | B13 | The sponsor/relayer must not gain ACL rights or a wallet ↔ profile mapping |
| 2.3 | Batching (OZ BatcherConfidential) | Jan 8 | 1.3 | G4 | B13 | Can ship separately; post only what's live |
| 2.4 | Goldsky indexing + private portfolio view | Jan 8 | 1.3 | G4 | B13 | Indexer must only see handles |
| 3.1 | Multi-outcome markets | Jan 12 | 1.x | G5a | B16 | Optional for submission |
| 3.2 | Private leaderboards, opt-in proofs | Jan 13 | 1.8 | G5b | B17 | Needs a CONF addition on what a proof reveals |
| 3.3 | Docs site | Jan 13 | 1.x, 2.x | G6 | B18 | — |
| 3.4 | 3-min video (rough Jan 13, final Jan 14) | Jan 14 | 1.8, 2.2 | G6 | B18 | Keep a backup take |
| 3.5 | Official X thread + X article | Jan 14 | 3.3, 3.4 | G6 | B18 | No later than Jan 15 12:00 UTC |
| 3.6 | HackQuest submission + git tag `hackathon-submission` | Jan 15 12:00 UTC | 3.5 | G7 | B19 | Hard deadline 23:59 UTC |
| P.1 | Cross-chain deposits via Zama Confidential Bridge | Feb (tentative) | Zama bridge on BSC testnet | — | post-hack | External dependency |
| P.2 | Opt-in auditor access (OZ ObserverAccess) | Feb (tentative) | CONF update | — | post-hack | Adds a possible decryptor: must be opt-in, per user, documented |
| P.3 | cUSDT / other Wrappers Registry tokens | when available | Zama registry | — | post-hack | — |
| M.1 | Audit scoping → audit → fixes | Q1–Q2 2027 (tentative) | code freeze | — | mainnet post | Budget |
| M.2 | Legal review | before mainnet | — | — | mainnet post | Jurisdiction-dependent |
| M.3 | BSC mainnet deploy | after Zama BNB mainnet + M.1 + M.2 + confidential stablecoin on BSC | — | — | mainnet post | No public date until all are confirmed |

**Phase 3 for the hackathon window (proposal, founder to confirm):** ship 3.1 and 3.2 before submission only if Phases 1–2 are stable. P.1 and P.2 are announced as "Planned".

---

# Part C — Changelog

Format: `YYYY-MM-DD · version · what shipped (testnet) · CONF doc updated? · post link`
Add an entry only when something is **deployed and verified on BSC testnet**. Use the same wording on X (monthly changelog thread) and on the site.

## Unreleased
- Confidentiality model revision (pseudonymous profiles / wallet unlinkability), decision pending
- Phase 1: Confidential Markets (target Dec 28, 2026)

## Released
- *(none yet)*

<!-- Template:
## 2026-12-28 · v0.1.0 · Phase 1: Confidential Markets (BSC testnet)
- Added: encrypted stakes, encrypted YES/NO pools, KMS-verified settlement, private claims
- Added: imported markets, community markets, minimum-participants rule (N = ?)
- Contracts: <addresses / BscScan testnet links>
- Confidentiality doc: version/date reviewed against code
- Post: B5 <link>
-->
