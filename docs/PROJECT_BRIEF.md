# Cubra — Project Brief

**One line:** Private prediction markets on BNB Chain. Bet on real-world events without anyone seeing your stake, your balance, your payout or how big the pools are; your side stays hidden unless you choose to show it. Powered by Zama FHE.

**Hackathon:** BNB Chain Privacy Hackathon, Zama track ("Confidential Onchain Finance").
Submissions close **Jan 15, 2027, 23:59 UTC**. Judging ends Jan 22, 2027.
Zama's own brief lists "prediction markets where positions stay encrypted until resolution" as a target use case.

## Judging criteria (Zama track, from HackQuest)
1. **Use case** — show what becomes possible when financial data stays confidential.
2. **Confidentiality design** — explain what stays encrypted and who can decrypt it. (See `CONFIDENTIALITY.md`. This is a first-class deliverable.)
3. **Functionality** — the full application works on BNB Smart Chain testnet.
4. **User experience** — encrypted state is straightforward to use.
5. **Mainnet readiness** — clean, tested, documented code and a clear path to production.

## Required submission
Working app on BSC testnet · contract + frontend codebase · live website · documentation · 3-minute video pitch · X thread/article. Tag **@zama** and **@BNBCHAIN**, use **#ZamaDeveloperProgram**.

## Why privacy matters for prediction markets (the pitch)
- On public markets every position is visible: whales get copied, big bets move the crowd, and traders get front-run.
- Visible positions expose people: a public wallet betting on an election, a lawsuit, or their own company is a liability.
- Visible odds during the market cause herding. Hidden pools until resolution mean people bet what they actually believe.
- Cubra keeps **stakes, balances and payouts** encrypted, and **pool sizes are never revealed**, not even after resolution: settlement divides on encrypted data. Your side is hidden by default and public only if you choose. From Phase 2, your profile can't be linked to your wallet. See `CONFIDENTIALITY.md`.

## Product
- **Imported markets:** hand-picked by the team across a wide range of categories (sports, niche topics and more), favouring markets we expect to be popular. Questions are drawn from Polymarket's public Gamma API (no key; it was Predict.fun between Dec 23 and Dec 25) and reworded; betting happens privately in Cubra's own pools; the Cubra oracle (team multisig) posts the result. Cubra is not affiliated with Polymarket. An automatic oracle is proposed in ORACLE.md.
- **Community markets:** anyone creates a YES/NO market by posting a bond. The creator proposes the outcome after close; a challenge window follows; the Cubra team multisig decides challenged outcomes (testnet; a decentralized oracle is planned before mainnet).
- **Small-market rule:** at least 3 bettors on each side, each with at least 1 cUSDC, or every stake is refunded through the sealed payout, with nothing revealed, not even whether the minimum was met.
- **Fees:** 0% on testnet. The contracts support a fee; the mainnet fee is decided later.
- **Collateral:** Zama confidential tokens (ERC-7984). Hackathon: **cUSDCMock** on BSC testnet (official Zama test token). Later: cUSDT, and any token in Zama's Wrappers Registry. BNB is used for gas only.
- **Wallet connect** web app (React + Vite, wagmi, Zama React SDK).

## Networks
- Everything on **BSC testnet (chain 97)** for the hackathon.
- **BSC mainnet** after Zama's BNB mainnet launch (Zama says 2027) and confidential stablecoins exist there, plus an audit and legal review.

## Official tools and where they're used
| Tool | Use in Cubra |
|---|---|
| Zama Protocol (BSC testnet) | Encrypted bets, pools, positions, settlement and payouts; nothing is ever publicly decrypted |
| Hardhat template + `@fhevm/hardhat-plugin` | Contract project and tests |
| Zama SDK (`@zama-fhe/sdk`, `@zama-fhe/react-sdk`) | Browser encryption, user decryption with scoped permits, shield/unshield |
| OpenZeppelin Confidential Contracts | ERC-7984 interfaces, FHESafeMath, BatcherConfidential (Phase 2), ObserverAccess (Phase 3) |
| Confidential token registry (`0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43`) | Discover supported collateral |
| USDCMock (`0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC`) → cUSDCMock (`0xbD875FBC6048461f703691793049Da082CeF9e78`) | Collateral: shield USDC → confidential USDC |
| Zama Skills | Guidance for our coding agents |
| Goldsky (Zama integration) | Index market events + permissioned private portfolio history |
| BNB Chain RPC, testnet faucet, docs | Infra |

## Phases
| Phase | Target | Ships |
|---|---|---|
| **1. Private markets** | ~Dec 28 | Imported + community markets, encrypted stakes, side hidden by default (public by choice), pools never revealed (encrypted settlement), private cUSDC collateral, oracle settlement, private claims, web app |
| **2. Private deposits & withdrawals** | ~Jan 8 | Profiles unlinked from wallets: deposit and withdrawal rounds, a relayer that pays gas, stealth and split withdrawals |
| **3. Choose what to reveal** | After the decrypt list is agreed | Users choose what to make public (draft: bet sizes, track record, auditor view). Shielded balances are never revealable. **The list is agreed with the founder before any code** |
| **4. Trade before close** | Post-hackathon | Sell or buy into a position before resolution, with encrypted orders |
| **5. Group markets** | Post-hackathon | Invite-only markets for teams, DAOs and communities |
| **Mainnet** | After Zama's BNB mainnet | Audit, legal review, decentralized oracle, mainnet collateral |
| **Submission** | Jan 15, 23:59 UTC | Phases 1 and 2 working on BSC testnet (Phase 3 if agreed and ready), site, docs, video, X thread |
