# Cubra: 3-minute video script

Hard length 3:00. Voice-over about 390 words. **Record only after the BSC testnet deployment works** (`docs/DEPLOY_CHECKLIST.md`), with real transactions and test tokens, "Testnet" visible, no third-party logos. Every claim below describes the code as it is; if a shot shows something else, change the words, not the other way round.

## Prep
- Wallet A: tBNB, test USDC already shielded and deposited. Wallet B: connected, no position.
- One open market for the bet; one settled market where A has a claim (claimed by the keeper).
- Block explorer open on A's bet transaction.

| Time | On screen | Voice-over |
|---|---|---|
| 0:00-0:15 | Invented "whale alert" card, wallet and amount highlighted | "On a public prediction market your wallet, your side and your size are visible to everyone. Big positions get copied, front-run and traced back to people." |
| 0:15-0:35 | Logo, then the markets page | "Cubra is a Yes/No prediction market on BNB Chain built with Zama's fully homomorphic encryption. How much you bet, your balance and your payout are encrypted. The pool sizes are never decrypted, not even after the market resolves." |
| 0:35-0:55 | Money page: shield, deposit, reveal balance | "You shield test USDC into cUSDC and deposit it. The shield amount is public, like any USDC transfer. From there on your balance is encrypted, and only you can open it, with a short-lived permit." |
| 0:55-1:20 | Market page: amount, "Hide my side" on, submit | "Pick a market, an amount and a side. Your browser encrypts both before sending. The contract adds them to two encrypted pools. You can choose to show your side; the amount stays sealed. What is public: that your wallet bet here." |
| 1:20-1:35 | Block explorer: input data, event | "On the explorer: your address, the market, and encrypted handles. No amount and, with the side hidden, no side." |
| 1:35-1:55 | Wallet A reveals stake; Verify page shows Wallet B, admin, oracle refused | "You can read your own stake. Another wallet, the team and the oracle cannot. A bet you can't cover doesn't revert: it becomes an encrypted zero, so a failure can't reveal your balance." |
| 1:55-2:20 | Settled market: claim state, reveal payout | "After the outcome, anyone can run the settlement: a long division on encrypted values. The keeper pays every bettor, winners and losers alike. A winner can work out the ratio between the pools from their own payout, never their size." |
| 2:20-2:40 | Resolution page: proposed outcome, challenge button; "Who can see what" table | "Trust, stated plainly. An outcome is proposed, then open to challenge for 24 hours. The oracle decides challenges, so it has the final word. With fewer than three real bettors on a side, every stake is returned, and only the bettors learn that." |
| 2:40-2:50 | Table again, "small markets" note highlighted | "The weak spot is a small market: someone holding the other stakes could work out yours. The app says so before you bet." |
| 2:50-3:00 | Logo, {SITE} {REPO}, contract addresses, "Testnet only. Not audited. No token." | "Cubra. Make your call, keep the size to yourself." |

## Do not say
Anonymous, fully private, untraceable; "pool totals are revealed"; "the market is voided if too small" (it settles and refunds, sealed); "the side is public" (it is hidden unless the bettor shows it); anything about Phase 2 (off in this submission); "audited".
