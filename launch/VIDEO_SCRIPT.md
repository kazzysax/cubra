# Cubra — 3-Minute Pitch Video Script

> Asset A25 · Rough cut Jan 13, final Jan 14 (gate G6). Hard length: **3:00**. Voice-over (VO) is about 400 words at ~140 wpm.
> Every claim must match `docs/CONFIDENTIALITY.md`. Lines in `[PENDING MODEL: …]` get rewritten once the model is updated (the pseudonymous profile / wallet-unlinkability decision). Decided Dec 21: the side is public, the stake is encrypted.
> Recording rules: record everything on **BSC testnet** with team test wallets. Show "Testnet" in the UI. Use real transactions, with nothing mocked in the demo. No third-party logos or UI, including Polymarket's. Burn captions in. Show contract addresses on screen at the end.

## Demo prep checklist (day before recording)
- [ ] Wallet A: funded with testnet BNB (gas) and USDCMock. Already shielded some USDC → cUSDC (so the shield isn't the first thing on screen, but we show it once).
- [ ] Wallet B: a separate browser profile, connected, with no position in the demo market.
- [ ] One open market (for placing the position) and one **already resolved** market where Wallet A has a claim (≥ {N} participants, so it settled rather than voided).
- [ ] BscScan testnet tab open on Wallet A's position tx, with the input data / logs view ready.
- [ ] "Who can see what" panel visible on the market page.
- [ ] Optional: terminal with the ACL test run (asset A6), as a backup for the refusal moment.

---

| Time | On screen | Voice-over |
|---|---|---|
| **0:00–0:12** · Hook | Generic mock "whale alert" feed card (A4 style, invented wallet and market): "0x7a3…f1 just put $1,000,000 on…". The wallet address pulses. Cut to black. | "On public prediction markets, a big position is breaking news. Your wallet, your market, your amount, posted for everyone within minutes." |
| **0:12–0:30** · Problem | Three quick cards: "Copied & front-run" · "Traced to a person" · "Crowds follow visible money". | "Then it gets copied and front-run. People trace the wallet back to the person behind it. And when everyone can watch the pools, crowds follow the money instead of saying what they actually believe." |
| **0:30–0:45** · Solution | Logo motion (A3) → title: "Cubra: private prediction markets on BNB Chain, powered by Zama FHE". Badge: "Live on BSC testnet". | "Cubra fixes that. It's a prediction market on BNB Chain where your stake, your balance and your payout stay encrypted, and the pool totals stay encrypted until the market resolves. It's built with Zama's fully homomorphic encryption, so the contract computes on data it never decrypts." |
| **0:45–1:00** · Demo 1: connect + shield | Wallet A connects (BSC testnet). Shield screen: USDC → cUSDC. Balance shows 🔒, then "Decrypt" → the value appears with the label "Visible only to you". | "Connect a wallet, shield test USDC into cUSDC, a confidential token. Your balance is encrypted. Only you can decrypt it, by signing a short-lived permit." `[PENDING MODEL: one line on what the shield step reveals]` |
| **1:00–1:18** · Demo 2: take a position | Market list (imported + community tabs). Open a market. Pick a side, enter a stake. Small overlay: "Encrypting in your browser…" → submit. The chosen side's pool handle changes, still 🔒. | "Pick a market. Some are imported, mirroring public questions; Cubra isn't affiliated with their source. Others are created by the community. Choose a side and a size. Your side shows on your profile. Your stake doesn't: your browser encrypts it before it's sent, and the pool updates without anyone decrypting anything." |
| **1:18–1:35** · Demo 3: explorer ⭐ | Cut to the BscScan testnet tx. Zoom on the input data / event logs: long encrypted handles. Highlight: "no amount". | "Here's that transaction on the block explorer. The market and encrypted handles. No amount anywhere, and our events never carry one." `[PENDING MODEL: what the 'from' field shows / pseudonymous profile]` |
| **1:35–1:55** · Demo 4: refused decryption ⭐ | Back in the app as Wallet A: "Decrypt my position" → the value shows. Switch browser profile to **Wallet B**, open the same position, click decrypt → red error: "Not authorized: this wallet has no access to this value." (Optional split screen: ACL test output, A6.) | "Wallet A signs a permit and sees its own stake. Now Wallet B tries the same thing, and it's refused. The access list only allows the owner. The same goes for the market creator, the oracle and us. Zama's key network is a threshold network: no single operator holds the key." |
| **1:55–2:15** · Demo 5: resolve + claim | Resolved market page: outcome + "Pool totals revealed · KMS proof verified onchain" with a link to the settlement tx. Wallet A clicks Claim → payout shows 🔒 → decrypt → value, "Visible only to you". | "When the outcome is final, only the two pool totals are revealed, with a KMS proof the contract checks onchain. Individual stakes are never revealed. Your payout is computed on encrypted data, and after you claim, only you can decrypt it." |
| **2:15–2:35** · Confidentiality design | Full-screen "Who can see what" table (A28), rows highlighted as they're read. A sidebar of edge cases: "No reverts on encrypted conditions" · "Under {N} participants → void, no reveal" · "Permits scoped + short-lived". | "Here's the whole design: what's encrypted, who can decrypt it, and when. We also cover the edge cases. A failed position never reveals your balance. Tiny markets are voided with no reveal. Permits are scoped to Cubra and short-lived." `[PENDING MODEL: one honest 'what's public' line from the updated doc]` |
| **2:35–2:50** · Roadmap + readiness | Timeline (A22): Phase 1 Confidential Markets ✅ → Phase 2 Private Deposits & Stealth Withdrawals ✅ (only if shipped) → Phase 3 → Mainnet (after Zama BNB mainnet + audit + legal review). Quick flash: test run summary, docs site. | "Phase 1 is live on testnet. Phase 2 adds private deposits and stealth withdrawals. Phase 3 brings multi-outcome markets and opt-in private leaderboards. Mainnet comes after Zama launches on BNB mainnet, plus an audit and legal review. The code is tested and documented." |
| **2:50–3:00** · Close | Logo on black. Links: {SITE} · {DOCS} · {REPO}. Contract addresses (small). Line: "Built for the BNB Chain Privacy Hackathon · Zama track". Small text: "Testnet only. No token." | "Cubra. Make your call, keep it to yourself. Try it on BSC testnet today." |

---

## Notes for the editor
- **Pacing:** the two starred moments (explorer and refused decryption) are the most important for the judges. If you're over 3:00, cut from the problem section and the roadmap, not from these.
- **Phase 2 shot:** if Phase 2 isn't shipped by Jan 13, change the roadmap line to "Phase 2, next" and remove its ✅.
- **Captions:** burn them in, high-contrast, and keep them inside the safe area for the 1:1 cut.
- **Music:** low, no drops or "hype" stingers (no gambling-ad feel).
- **Alt/description for upload:** "3-minute demo of Cubra, private prediction markets on BNB Chain built with Zama FHE: connecting a wallet on BSC testnet, taking an encrypted position, the explorer showing only encrypted handles, a second wallet being refused decryption, and a market resolving with only pool totals revealed."
- **Tagline options** (pick one with the design lead): "Make your call, keep it to yourself." / "Forecast in private." / "Your call. Your stake. Your business."
