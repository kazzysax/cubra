# Cubra — Project Brief

**One line:** Private prediction markets on BNB Chain. Bet on real-world events under a pseudonymous profile: your side is public, but nobody sees your size, your balance, your payout or the wallet behind you. Powered by Zama FHE.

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
- Cubra keeps **size, balance and payout** encrypted, and unlinks your profile from your wallet. Your side is public on your profile (founder decision, Dec 21). Only the pool totals are revealed, and only after the market resolves. See `CONFIDENTIALITY.md`.

## Product
- **Imported markets:** questions and end dates mirrored from Polymarket's public data; betting happens privately in Cubra's own pools; resolution follows Polymarket's final result via the Cubra oracle. Cubra is not affiliated with Polymarket.
- **Community markets:** anyone creates a YES/NO market. Creator proposes the outcome after close; a challenge window follows; disputes go to the oracle.
- **Collateral:** Zama confidential tokens (ERC-7984). Hackathon: **cUSDCMock** on BSC testnet (official Zama test token). Later: cUSDT, and any token in Zama's Wrappers Registry. BNB is used for gas only.
- **Wallet connect** web app (Next.js, wagmi, Zama React SDK).

## Networks
- Everything on **BSC testnet (chain 97)** for the hackathon.
- **BSC mainnet** after Zama's BNB mainnet launch (Zama says 2027) and confidential stablecoins exist there, plus an audit and legal review.

## Official tools and where they're used
| Tool | Use in Cubra |
|---|---|
| Zama Protocol (BSC testnet) | Encrypted bets, pools, positions; KMS-verified public decryption at settlement |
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
| **1. Confidential Markets** | ~Dec 28 | Imported + community markets, public sides with encrypted stakes, encrypted pools, private cUSDC collateral, oracle settlement with KMS proofs, private claims, web app |
| **2. Private Deposits & Stealth Withdrawals** | ~Jan 8 | Stealth-address (ERC-5564) withdrawals with gas sponsorship, bet batching against timing analysis, Goldsky private portfolio |
| **3. More features on a release timeline** | Jan 8–15, then post-hackathon | Multi-outcome markets, private leaderboards with opt-in proofs, cross-chain deposits via Zama Confidential Bridge, opt-in auditor access |
| **Submission** | Jan 15, 23:59 UTC | Site, docs, video, X thread |
