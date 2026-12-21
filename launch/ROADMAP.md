# Cubra Roadmap

> This file has three parts. **Part A** is public-facing: once the status chips are set, it can go on the website and docs. **Part B** is internal (dates, dependencies, risks); don't publish it. **Part C** is the changelog; update it each time something ships.
> Every privacy statement must match `docs/CONFIDENTIALITY.md`.
>
> ✅ **Model decided (Dec 21):** side hidden by default (public by choice), pools never revealed, stakes, balances and payouts encrypted, wallet unlinking in Phase 2, Phase 3 decrypt list to be agreed before it's built. Part A matches `docs/CONFIDENTIALITY.md`.

---

# Part A — Public roadmap

**Cubra: private prediction markets on BNB Chain, powered by Zama FHE.**
On public prediction markets, big positions get spotted, the wallets behind them get tracked, and the people behind those wallets get exposed. Cubra keeps your stake, your balance, your payout and the size of every pool encrypted, and your side hidden unless you choose to show it. We're releasing it in phases. Each phase ships with an updated, plain-language table of **what is encrypted and who can decrypt it**.

Status key: 🟢 Live on BSC testnet · 🟡 Building · ⚪ Planned · 🔭 Exploring
*(Today everything is on BSC testnet with test tokens. Nothing on Cubra uses real money yet. Cubra has no token.)*

## Phase 1: Private markets · 🟡 *(→ 🟢 when live)*
The core of Cubra.
- **Encrypted stakes.** Your stake is encrypted in your browser before it's sent. Only you can decrypt it.
- **Your side, your choice.** Your YES or NO is encrypted by default. Show it only if you want to.
- **Pools that never open.** YES and NO pool sizes stay encrypted, even after the market resolves. Payouts are worked out on encrypted data, so nobody ever needs to see the pools: not other users, the market creator, the oracle or the Cubra team.
- **Private payouts.** Your payout is computed on encrypted data. After you claim, only you can decrypt it.
- **Confidential collateral.** Positions use a confidential token (cUSDC on testnet). Your balance is encrypted and only you can read it.
- **Imported markets.** Hand-picked public questions across sports, niche topics and more, mirrored from Polymarket's public data, with positions in Cubra's own encrypted pools. Cubra is not affiliated with Polymarket.
- **Community markets.** Anyone can create a YES/NO market by posting a bond. The creator proposes the outcome, a challenge window follows, and on testnet the Cubra team decides challenged outcomes. Creators get no special view of stakes or pools.
- **Small-market protection.** A market needs at least 3 bettors on each side, each with at least 1 cUSDC. If not, it is cancelled and everyone is refunded, with nothing revealed.
- **Web app** with a "Who can see what" panel on every market.

**What's public (we say it up front):** the market question, close time and outcome; that your wallet took part in a market (until Phase 2); your side, only if you choose to show it; and the USDC amounts when you shield or unshield, because normal USDC is always public.

## Phase 2: Private deposits & withdrawals · ⚪ *(→ 🟡 / 🟢)*
- **A profile nobody can tie to your wallet.** You bet from a pseudonymous profile that your browser creates. Your wallet only deposits.
- **Deposit rounds.** Deposits are grouped, and each deposit's amount and the profile it funds are encrypted, so a deposit can't be matched to a profile.
- **Gas paid for you.** A relayer sends your profile's actions and pays the gas, so the profile never needs BNB from your wallet. It can't read or move your funds.
- **Stealth and split withdrawals.** Withdraw to a fresh one-time address that can't be linked to you, or to your own wallet in smaller amounts over time.

**Still public after Phase 2:** that a wallet deposited into Cubra (not how much, not for which profile), and USDC amounts when you shield or unshield.

## Phase 3: Choose what to reveal · ⚪
You decide what to make public, item by item, and nothing is public by default. Your shielded balance can never be revealed. The exact list is being agreed; the candidates are your bet sizes, your track record for leaderboards, and sharing your history with an auditor you pick.

## Phase 4: Trade before close · 🔭
Sell a position, or buy into one, before the market resolves, with encrypted orders.

## Phase 5: Group markets · 🔭
Invite-only markets for teams, DAOs and communities.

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
| 0.1 | ✅ **Confidentiality model decided + CONFIDENTIALITY.md rewritten** (Dec 21) | Dec 21 | founder | G-M | All privacy copy from B4 on | Done. Launch copy is being brought in line |
| 1.0 | Compute-limit test (HCU): bet with hidden side, settlement division steps, Phase 2 round claim | Dec 22 | — | — | — | Sets the steps per settlement transaction and the round size |
| 1.1 | Hardhat project, `@fhevm/hardhat-plugin`, vault + market contracts (`docs/SPEC.md`) | Dec 24 | 0.1, 1.0 | — | — | — |
| 1.2 | ACL test suite (CONF §5 rule 8) green locally | Dec 26 | 1.1 | G1 | B4 | — |
| 1.3 | Deploy and verify Phase 1 on BSC testnet (chain 97), cUSDCMock collateral | Dec 27 | 1.2 | G2 | B5 | Testnet RPC/relayer instability: keep 1 day of buffer |
| 1.4 | Web app live: wallet connect, Zama React SDK encryption, shield/unshield, own-decrypt, "Who can see what" panel | Dec 28 | 1.3, domain | G2 | B5, B6 | Domain undecided (founder to be reminded) |
| 1.5 | Importer (public question data) + oracle service | Dec 30 | 1.3 | G2a | B7 | No third-party branding in UI |
| 1.6 | Community market creation + bonds + challenge window + multisig decision | Dec 31 | 1.3 | G2b | B8, B9 | Minimum fixed: 3 per side, 1 cUSDC each |
| 1.7 | Demo market created at launch, closes ~Jan 2, ≥ 3 bettors per side | Dec 28 → Jan 3 | 1.6 | — | B10 | If seeded by team wallets, disclose it |
| 1.8 | First resolution: minimum check (`checkSignatures` on the met bit), encrypted settlement steps, private claim | Jan 3–4 | 1.7 | G3 | B10 | KMS latency and settlement cost on testnet |
| 2.1 | ✅ CONFIDENTIALITY.md Phase 2 section (Dec 21) | Dec 21 | 0.1 | — | B12–B14 | Done |
| 2.1b | Profiles, deposit rounds, withdrawal rounds, relayer | Jan 6 | 1.3, 1.0 | G4 | B12–B14 | Round size depends on 1.0 |
| 2.2 | Stealth withdrawals (ERC-5564) + gas sponsorship | Jan 8 | 1.3 | G4 | B13 | The sponsor/relayer must not gain ACL rights or a wallet ↔ profile mapping |
| 2.4 | Goldsky indexing + private portfolio view | Jan 8 | 1.3 | G4 | B13 | Indexer must only see handles |
| 3.0 | **Phase 3 decrypt list agreed with the founder** | Jan 8 | founder | — | B16–B17 | No Phase 3 code before this |
| 3.1 | Phase 3: choose what to reveal (bet sizes, track record, auditor view, as agreed) | Jan 12 | 3.0, 1.8 | G5 | B16, B17 | Ship before submission only if Phases 1–2 are stable |
| 3.3 | Docs site | Jan 13 | 1.x, 2.x | G6 | B18 | — |
| 3.4 | 3-min video (rough Jan 13, final Jan 14) | Jan 14 | 1.8, 2.2 | G6 | B18 | Keep a backup take |
| 3.5 | Official X thread + X article | Jan 14 | 3.3, 3.4 | G6 | B18 | No later than Jan 15 12:00 UTC |
| 3.6 | HackQuest submission + git tag `hackathon-submission` | Jan 15 12:00 UTC | 3.5 | G7 | B19 | Hard deadline 23:59 UTC |
| P.4 | Phase 4: trade before close (encrypted orders) | post-hack | 1.x | — | post-hack | Design needed |
| P.5 | Phase 5: group markets (invite-only) | post-hack | 1.x | — | post-hack | — |
| P.3 | cUSDT / other Wrappers Registry tokens | when available | Zama registry | — | post-hack | — |
| M.1 | Audit scoping → audit → fixes | Q1–Q2 2027 (tentative) | code freeze | — | mainnet post | Budget |
| M.2 | Legal review | before mainnet | — | — | mainnet post | Jurisdiction-dependent |
| M.3 | BSC mainnet deploy | after Zama BNB mainnet + M.1 + M.2 + confidential stablecoin on BSC | — | — | mainnet post | No public date until all are confirmed |

**Phase 3 for the hackathon window (founder, Dec 21):** Phase 3 will be built, after the decrypt list is agreed (3.0). It ships before submission only if Phases 1–2 are stable; otherwise it is announced as "Building". Multi-outcome markets and cross-chain deposits are off the roadmap for now.

---

# Part C — Changelog

Format: `YYYY-MM-DD · version · what shipped (testnet) · CONF doc updated? · post link`
Add an entry only when something is **deployed and verified on BSC testnet**. Use the same wording on X (monthly changelog thread) and on the site.

## Unreleased
- Confidentiality model decided (Dec 21): hidden sides by default, pools never revealed, profiles in Phase 2
- Phase 1: Private markets (target Dec 28, 2026)

## Released
- *(none yet)*

<!-- Template:
## 2026-12-28 · v0.1.0 · Phase 1: Confidential Markets (BSC testnet)
- Added: encrypted stakes, hidden sides by default, YES/NO pools that are never revealed, encrypted settlement, private claims
- Added: imported markets, community markets, minimum rule (3 per side, 1 cUSDC each)
- Contracts: <addresses / BscScan testnet links>
- Confidentiality doc: version/date reviewed against code
- Post: B5 <link>
-->
