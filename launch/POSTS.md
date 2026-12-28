# Cubra: post drafts

**Drafts only. Nothing has been posted.** Post only after the testnet deployment, hosted app, public repo and video exist, and replace `{SITE}`, `{REPO}`, `{VIDEO}`, `{DOCS}` first. Check lengths with `python launch/check_posts.py`. Every claim follows the code and `docs/CONFIDENTIALITY.md`; Phase 2 is off and is not announced.

## Submission thread (tags @zama and @BNBCHAIN, #ZamaDeveloperProgram)
```x
Cubra: private prediction markets on @BNBCHAIN, built with @zama FHE.

Your stake, balance and payout are encrypted. Pool sizes are never decrypted, even after resolution.

Testnet only 🧵 #ZamaDeveloperProgram
```
```x
2/8 The problem: on public prediction markets a big position is a public event. Wallet, side and size, for anyone to copy, front-run or trace.
```
```x
3/8 How it works: shield test USDC into cUSDC, deposit, then bet. Your browser encrypts the amount, and your side unless you choose to show it. The contract adds them to encrypted pools.
```
```x
4/8 Settlement is a long division on encrypted values. Each winner is credited an encrypted payout; losers an encrypted 0. No pool total is ever revealed.
```
```x
5/8 What is public: that your wallet bet, shield and unshield amounts, the question and outcome. A winner can compute the pool ratio from their own payout. In small markets, payouts can leak others' stakes.
```
```x
6/8 Fewer than 3 bettors of 1+ cUSDC on either side? Everyone gets their exact stake back, sealed. Only bettors learn which happened, when they claim.
```
```x
7/8 Trust: outcomes can be challenged for 24h, but the oracle decides challenges and has the final word. It can't read any stake. Imported questions come from Polymarket (not affiliated). Not audited.
```
```x
8/8 Try it on BSC testnet: {SITE}
Code: {REPO}
3-minute demo: {VIDEO}
```

**Video alt text:** "Cubra on BSC testnet: shielding test USDC, placing a bet whose amount is encrypted in the browser, the explorer showing only encrypted handles, and the owner revealing their own stake."

## Short announcement
```x
We built Cubra for the BNB Chain Privacy Hackathon: Yes/No markets where how much you bet stays encrypted, on @BNBCHAIN with @zama FHE. Testnet only, no token.

{SITE} #ZamaDeveloperProgram
```

## HackQuest project page
**Tagline:** `Private prediction markets on BNB Chain. Your stake stays encrypted.`

```text
Cubra is a Yes/No prediction market for BSC testnet. Stakes, balances and payouts are encrypted with Zama FHE, and pool sizes are never decrypted. Your side is hidden unless you show it. Public: that your wallet bet, shield/unshield amounts, questions and outcomes. A winner can derive the pool ratio from their own payout, and small markets can leak stakes. Markets short of 3 bettors per side refund every stake, sealed. Outcomes have a 24 h challenge window; the oracle decides challenges and has the final word. Imported questions from Polymarket (not affiliated) and community markets. Not audited; test tokens only.
```

## Never write
anonymous, fully private, invisible, untraceable, unhackable, ZK (this is FHE), "pool totals are revealed", earnings or odds hype.

## Article outline: "Cubra: what stays encrypted, and who can decrypt it"
1. The problem. 2. What Cubra is. 3. Zama handles, ACL, user decryption. 4. The table from CONFIDENTIALITY §3. 5. Settlement by encrypted long division. 6. What leaks: participation, pool ratio, small markets, timing. 7. Trust: oracle, challenge window, early close, admin replacing the oracle. 8. Limits: not audited, not measured on real FHE infrastructure until deployed, Phase 2 off.
