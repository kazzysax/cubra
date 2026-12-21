# Cubra — Post Drafts

> **DRAFTS ONLY. Nothing here has been posted.** The founder edits, approves and posts.
> Calendar, gates (G#) and assets (A#): `launch/UNVEIL_PLAN.md`. Source of truth for every privacy claim: `docs/CONFIDENTIALITY.md`.
>
> ⚠️ **[PENDING MODEL]:** CONFIDENTIALITY.md was rewritten on Dec 21: sides are public, stakes stay encrypted (P1 below is settled). Wallet unlinking's phase is still open. Original note: the confidentiality model is being revised (pseudonymous public profile; profile unlinkable from the real wallet; all amounts and balances encrypted). Text in `[PENDING MODEL: …]` is a placeholder: rewrite it from the updated CONFIDENTIALITY.md, then re-run the length check. Do not post anything that still contains `[PENDING`.

## How to use this file
- Each X post is in its own ```` ```x ```` block and numbered (`1/5`). Each must be **under 280 characters**. Check with `python3 launch/check_posts.py`, which counts links/placeholders as 23 and emoji/symbols as 2, as X does.
- Placeholders: `{SITE}` website, `{DOCS}` docs, `{VIDEO}` video link, `{REPO}` code, `{TX}` explorer tx link, `{N}` minimum distinct participants, `{HANDLE}` our X handle.
- Each beat header shows: date · channel · **gate** · asset (+ alt text).
- Tag rule: @zama and @BNBCHAIN + #ZamaDeveloperProgram on B1, B2, B5, B13, B15, B18, B19. Other posts are untagged.

---

## §0. Claims bank

### ✅ Final: true under both the current and the revised model
| ID | Approved wording | CONF ref |
|---|---|---|
| C1 | Your stake is encrypted in your browser before it's sent. | §3 |
| C2 | Only you can decrypt your stake, your balance and your payout. | §3 |
| C3 | YES and NO pool totals stay encrypted while the market is open. Nobody can decrypt them: not other users, not the creator, not the oracle, not the Cubra team. | §3, §2 |
| C4 | After the outcome is final, only the pool totals are revealed, with a Zama KMS proof checked on-chain. | §3, §5.4–5 |
| C5 | Your stake is never revealed to anyone else, even after resolution. | §3 |
| C6 | Your payout is computed on encrypted data. After you claim, only you can decrypt it. | §3 |
| C7 | Zama's KMS is a threshold network. By Zama's design, no single operator holds the decryption key, and the Cubra team has no decryption rights. | §1, §2 |
| C8 | The oracle posts outcomes. It has no decryption rights. | §2, §5.6 |
| C9 | If either side has fewer than {N} participants at close, the market is voided and everyone is refunded their encrypted stake, with nothing revealed. | §6 |
| C10 | Positions never revert on encrypted conditions. Not enough balance means a stake of 0, with the same gas path and the same events, so a failed position can't reveal your balance. | §4, §5.2 |
| C11 | Our events carry no amounts. | §5.3 |
| C12 | Public: the market question, close time and outcome. | §3 |
| C13 | Decryption permits are scoped to Cubra contracts and short-lived. | §4 |
| C14 | Testnet only, test tokens only. Cubra has no token. | brief |

### ⏸ Pending: rewrite from the updated CONFIDENTIALITY.md
| ID | Topic | Old doc said (do **not** reuse unless re-confirmed) | New direction (unconfirmed) |
|---|---|---|---|
| P1 | Side (YES/NO) | Encrypted, only you can decrypt | ✅ **Decided Dec 21: public on your profile.** Stake stays encrypted. Never say "nobody sees your side" |
| P2 | Participation | "That your wallet placed a bet" is public | Public sees a pseudonymous profile and which markets it entered |
| P3 | Wallet linkage | Linked in Phase 1; Phase 2 batching/stealth | Nobody can link the profile to the real wallet |
| P4 | Shield/unshield | Amounts public | Balances stay encrypted; shield step visibility: confirm |
| P5 | Decoy positions | An encrypted 0 looks identical to a real one | Still part of the model? |
| P6 | Phase 2 claims | Stealth withdrawals break the withdrawal ↔ wallet link | Depends on P2–P4 |

### ⛔ Never write
anonymous · fully private · invisible · untraceable · 100% private · unhackable · zero-knowledge / ZK (we use FHE) · "nobody can see anything" · "win big", odds hype, returns, profit, earn, APY, airdrop, token launch, gamble, degen · "private Polymarket" / "Polymarket on BNB" · any claim that a named platform manipulates outcomes or sells user data.

---

## §1. Profile kit (B0 · Mon Dec 21 · not a post)

**X display name:** `Cubra`
**X bio (≤160):**
```text
Private prediction markets on BNB Chain, built with Zama FHE. Your stake, balance and payout stay encrypted. Testnet only. No token.
```
**Location/website:** `{SITE}`
**Pinned:** B1 until B5, then B5 until B15, then B15 until B18, then B18.
**Header alt text:** "Cubra banner: the Cubra logo, a white eclipse ring with a gold star at its edge, above stepped dark blocks, with the line 'Private prediction markets on BNB Chain'."
**Avatar alt text:** "Cubra logo: a white eclipse ring with a gold star at its upper right, on black."

---

## §2. Beat drafts

### B1 — Tue Dec 22 · X single + Telegram · G0 · Asset A3 (logo motion)
Post after Zama office hours (10:00 UTC).

```x
Somewhere right now, a feed is announcing that a wallet just put $1M on a prediction market.

Everyone sees the wallet. Everyone sees the size.

We're building Cubra: private prediction markets on @BNBCHAIN with @zama FHE.

#ZamaDeveloperProgram
```
**Alt text (A3):** "Short animation: a dark moon slides across a bright disc until only a thin ring of light is left, a gold star glints at its edge, and the Cubra wordmark appears."

**Telegram, BNB Hack group (hello):**
```telegram
Hi all 👋 We're the Cubra team, building in the Zama track.

Cubra = private prediction markets on BNB Chain. Stakes, balances and payouts are encrypted with Zama FHE, and the YES/NO pool totals stay encrypted until a market resolves.

We're heading to BSC testnet for Phase 1 (confidential markets) and will share a link here once it's live. We'd love testers then, and feedback on one thing in particular: how clearly we explain what's encrypted and who can decrypt it.

Good luck with your builds!
```

### B1b — Tue Dec 22 / Wed Dec 23 · Zama community forum · G0
**Title:** `Cubra: private prediction markets on BSC testnet (looking for feedback on our confidentiality design)`
```forum
Hi Zama community,

We're building Cubra for the BNB Chain Privacy Hackathon (Zama track): YES/NO prediction markets on BSC testnet where stakes, balances and payouts are encrypted, and pool totals stay encrypted until resolution.

Current design (short version):
- Stakes are encrypted client-side with the Zama SDK and bound to our contract and the sender (FHE.fromExternal).
- Collateral is cUSDCMock (ERC-7984) on BSC testnet.
- YES/NO pools are euint64 handles. Only the contract has ACL rights (FHE.allowThis). Users get FHE.allow on their own position only. The oracle and admin roles have no ACL rights.
- No branching or reverts on encrypted conditions (FHE.select everywhere). Insufficient balance → stake of 0.
- After the outcome is final, only the two pool totals are made publicly decryptable, and settlement verifies them with FHE.checkSignatures.
- Minimum-participants rule: below N distinct participants, the market is voided and refunded with no reveal.
- [PENDING MODEL: one line on pseudonymous profiles / wallet unlinkability once decided]

Questions we'd love input on:
1. Any gotchas with makePubliclyDecryptable + checkSignatures latency on BSC testnet at settlement time?
2. Best practice for scoping user-decryption permits to a set of contracts and keeping them short-lived in the React SDK?
3. How would you pick N for the minimum-participants rule, given the totals are revealed at resolution?
4. [PENDING MODEL: question on the unlinkability approach, e.g. relayer / stealth addresses / batching with BatcherConfidential]

We'll post our full "what is encrypted and who can decrypt it" table when Phase 1 is on testnet. Thanks!
```

### B2 — Wed Dec 23 · X thread · G0 · Asset A4 ("whale alert" mock)
```x
1/5 Why build private prediction markets? 🧵

On public prediction markets, a big position is a public event. Trackers and feeds post it within minutes: this wallet, this market, this much.
```
```x
2/5 What happens next:
- The wallet gets copied and front-run
- People dig through its history to find out who's behind it
- A large, known position on an open question becomes a target for pressure
```
```x
3/5 It's not just whales. Anyone forecasting an election, a court case or their own industry leaves a permanent public record tied to a wallet.

And when everyone can watch the money flow, crowds follow it instead of saying what they believe.
```
```x
4/5 Cubra is designed to change that with @zama FHE on @BNBCHAIN:
- Stakes, balances and payouts are encrypted
- Pool totals stay encrypted until the market resolves
- [PENDING MODEL: profile / wallet line]
```
```x
5/5 We'll be precise about it: what's encrypted, who can decrypt it, and what stays public.

That series starts tomorrow. #ZamaDeveloperProgram
```
**Alt text (A4):** "Mock social feed card reading 'Wallet 0x7a3…f1 just put $1,000,000 on Market X', with the wallet address and amount highlighted in red and a dark cover starting to slide over the card. Wallet and market are invented."

### B3 — Thu Dec 24 · X thread · G0 · Asset A5 (ground-rules diagram)
```x
1/6 Who can see what, #0: how decryption works on Zama 🧵

Before we show you Cubra, the ground rules. Privacy claims mean nothing unless you know who holds the keys.
```
```x
2/6 On Zama, encrypted values live onchain as "handles" (encrypted integers and booleans). Smart contracts compute on them without ever decrypting them.
```
```x
3/6 Who may decrypt a handle is set by an onchain access list (ACL). A new handle starts with no permissions. A contract has to grant them, address by address.
```
```x
4/6 User decryption: if you're on the list, you sign a short-lived permit. Zama's KMS re-encrypts the value to a key only your browser holds. Nobody else sees the clear value.
```
```x
5/6 Public decryption: a contract marks a value as publicly decryptable. Anyone can fetch it with a KMS signature, and the contract checks that signature before using it.

The KMS is a threshold network: by Zama's design, no single operator holds the key.
```
```x
6/6 In Cubra, the oracle and the Cubra team get no decryption rights at all.

Next in this series: each Cubra value, who can read it, and when.
```
**Alt text (A5):** "Diagram. Left: an encrypted value stored onchain as a handle. Middle: an access list naming which addresses may decrypt it. Right, top path: a user signs a permit, Zama's threshold KMS re-encrypts the value to the user's browser. Right, bottom path: a value marked public is decrypted with a KMS signature that the contract verifies."

### B4 — Sat Dec 26 · X single · G1 + G-M · Asset A6 (terminal GIF)
```x
Building in public: one of our Cubra contract tests.

Wallet A takes a position. Wallet B, the market creator and the oracle each try to decrypt A's stake.

All three are refused. Only A can read it.

Our test suite asserts these access rules before anything ships.
```
**Alt text (A6):** "Terminal recording of a Hardhat test run. Test names read: 'owner can decrypt own stake', 'other wallet cannot decrypt stake', 'creator cannot decrypt stake', 'oracle cannot decrypt stake', 'pools not decryptable before resolution'. All pass." *(Use the real test names.)*

### B5 — Mon Dec 28 · REVEAL · X thread (pin) + Telegram + forum + HackQuest · **G2 + G-M** · Assets A7, A8, A9
```x
1/8 Introducing Cubra: private prediction markets on @BNBCHAIN, powered by @zama FHE.

Take a position on real-world events without broadcasting how much you put in.

Phase 1, Confidential Markets, is live on BSC testnet 🧵
```
```x
2/8 How it works:
1. Shield test USDC into cUSDC, a confidential token
2. Pick a market and a size
3. Your browser encrypts your stake before sending
4. The contract updates encrypted pools without decrypting anything
```
```x
3/8 While a market is open, the YES and NO pool totals stay encrypted. Nobody can decrypt them: not other users, not the creator, not the oracle, not us.

No visible flow to chase. You forecast what you actually believe.
```
```x
4/8 When the outcome is final, only the pool totals are revealed, with a KMS proof checked onchain.

Your own stake is never revealed to anyone else, even after resolution.
```
```x
5/8 Your payout is computed on encrypted data. You claim it, and only you can decrypt it.

[PENDING MODEL: one line on what the public sees about you: pseudonymous profile, unlinkable from your wallet]
```
```x
6/8 Two kinds of markets:
- Imported: public questions and end dates mirrored from Polymarket's public data (we're not affiliated with Polymarket)
- Community: anyone can create a YES/NO market
```
```x
7/8 What's public, so you know exactly where you stand:
- Market question, close time, outcome
- [PENDING MODEL: profile / participation line]
- [PENDING MODEL: shield step line]

Full table: {DOCS}
```
```x
8/8 Try it on BSC testnet. Test tokens only, no real money: {SITE}

Built for the BNB Chain Privacy Hackathon, Zama track. #ZamaDeveloperProgram
```
**Alt text (A7):** "Cubra launch banner: the Cubra logo and wordmark, the words 'Confidential Markets' and a 'Live on BSC testnet' badge."
**Alt text (A8):** "Screen recording: connecting a wallet on BSC testnet, shielding test USDC into cUSDC, choosing a market, entering a stake that is encrypted in the browser, then the block explorer showing the transaction with only encrypted handles, and finally the owner decrypting their own position in the app."
**Alt text (A9):** "Cubra market page with a 'Who can see what' panel listing: your stake (only you), pool totals (nobody until resolution, everyone after), your payout (only you), question and outcome (public)."

**Telegram (B5):**
```telegram
Cubra Phase 1 is live on BSC testnet 🎉

Private prediction markets: your stake is encrypted in your browser, pool totals stay encrypted until resolution, and payouts decrypt only for you. Imported + community markets.

Try it (testnet tokens only): {SITE}
"What is encrypted and who can decrypt it": {DOCS}

Feedback very welcome, especially if anything in the "Who can see what" panel is unclear.
```
**Zama forum (reply on B1b thread):** "Phase 1 is now live on BSC testnet: {SITE}. Our full confidentiality table: {DOCS}. Thanks to everyone who answered our questions above. [Note what we changed from the feedback.]"

### B6 — Tue Dec 29 · X thread · G2 + G-M · Asset A10
```x
1/4 Who can see what, #1: your position 🧵

Here's a real Cubra position on BSC testnet, seen two ways.
```
```x
2/4 On the block explorer: the market ID and encrypted handles. No amount anywhere, and our events carry no amounts.

Your side is public on your profile. How much is on it isn't. [PENDING MODEL: what the sender field shows]
```
```x
3/4 In the app: you sign a short-lived permit, scoped to Cubra contracts, and your browser decrypts your own stake. Nobody else sees the clear value.
```
```x
4/4 Who can't decrypt your stake: other users, the market creator, the oracle, the Cubra team, explorers, indexers.

The contract computes on it. Only you can read it.
```
**Alt text (A10):** "Two panels. Left: BscScan testnet transaction for a Cubra position, with the input data showing long encrypted handles highlighted and no readable amount. Right: the Cubra app showing the same position decrypted for its owner, labelled 'Visible only to you'."

### B7 — Wed Dec 30 · X thread · G2a · Asset A11
```x
1/3 New on Cubra testnet: imported markets.

Public questions and end dates mirrored from Polymarket's public data, with positions taken privately in Cubra's own encrypted pools.

Cubra isn't affiliated with Polymarket.
```
```x
2/3 When the source market's result is final, the Cubra oracle posts that outcome. Then the pool totals are revealed with a KMS proof and claims open.

The oracle posts outcomes. It has no decryption rights.
```
```x
3/3 Browse them (testnet only): {SITE}

The questions are public. Your stake isn't.
```
**Alt text (A11):** "Cubra markets list on testnet showing several imported YES/NO questions with close dates; every pool size is shown as a lock icon instead of a number."

### B8 — Thu Dec 31 · X thread + Telegram · G2b · Asset A12
```x
1/4 Now on Cubra testnet: community markets.

Anyone can create a YES/NO market. Write the question, set a close time, publish.
```
```x
2/4 After close, the creator proposes the outcome. A challenge window follows, and disputes go to the oracle.
```
```x
3/4 Creating a market gives you no special view. The creator can't decrypt anyone's stake, or the pools while the market is open.
```
```x
4/4 One more rule: if a market has fewer than {N} distinct participants at close, it's voided and everyone gets their encrypted stake back, with nothing revealed.

Revealing a pool of one would reveal that person's stake.

{SITE}
```
**Alt text (A12):** "Screen recording: filling in the Cubra 'Create market' form with a question and close time, publishing it, and landing on the new market page with pools shown as locked."

**Telegram (B8):** "Community markets are live on Cubra testnet: anyone can create a YES/NO market. If you're testing, please create one and tell us what's confusing. Markets need at least {N} distinct participants by close, or they're voided and refunded with nothing revealed. {SITE}"

### B9 — Sat Jan 2 · X thread · G2 · Asset A13
```x
1/4 Who can see what, #2: the pools 🧵

On Cubra, the YES and NO pool totals are encrypted handles. Each new stake updates them without anything being decrypted.
```
```x
2/4 While the market is open, nobody can decrypt them. Not users, not the creator, not the oracle, not the Cubra team.

No live numbers to herd around.
```
```x
3/4 After the outcome is final, only the totals are made publicly decryptable. The contract checks the KMS signature onchain before using them to settle.
```
```x
4/4 Too few participants? Under {N} distinct participants at close, the market is voided and stakes are refunded still encrypted. Nothing is revealed.
```
**Alt text (A13):** "Animation: two sealed boxes labelled YES and NO fill with encrypted tokens while a market is open. At resolution only the two box totals open. A side branch shows a market with too few participants being refunded with the boxes never opened."

### B10 — Mon Jan 4 · X thread + forum · G3 · Assets A14, A15
```x
1/4 Our first Cubra testnet market has resolved 🧵

Outcome posted → pool totals revealed with a KMS proof verified onchain → claims open.

Settlement tx: {TX}
```
```x
2/4 What became public: the outcome and the two pool totals.

What didn't: any individual's stake or payout. Those stay encrypted.
```
```x
3/4 Who can see what, #3: your payout.

It's computed on encrypted data. You claim it, and only you can decrypt the amount.
```
```x
4/4 Want to watch one resolve yourself? Join an open testnet market: {SITE}
```
*If the demo market was seeded by team test wallets, add this to 1/4: "(a demo market we seeded with test wallets)".*
**Alt text (A14):** "Screen recording: a resolved Cubra market showing the outcome and the two revealed pool totals, then a wallet claiming and decrypting its own payout, labelled 'Visible only to you'."
**Alt text (A15):** "BscScan testnet transaction for the settlement call, with the event showing the market ID and the verification of the KMS signature."

**Zama forum (B10):** a technical note: "Settlement in practice: makePubliclyDecryptable → fetch totals + KMS signature → checkSignatures on BSC testnet. Timings: [x]. What we'd do differently: [y]."

### B11 — Tue Jan 5 · X thread · G2 + G-M · Asset A16 · **[PENDING MODEL]**
Structure is fixed; every privacy line comes from the updated doc.
```x
1/5 Who can see what: your public profile and our limits 🧵

Privacy tools should say exactly what they don't hide. Here's ours.
```
```x
2/5 [PENDING MODEL: What the public sees: e.g. "a pseudonymous Cubra profile and which markets it entered. Never your stake, your balance or your payout."]
```
```x
3/5 [PENDING MODEL: Why the profile can't be linked to your wallet, and the honest caveat. Name any remaining linkage risk exactly as the doc does.]
```
```x
4/5 Not a leak, by design: if you don't have enough balance, your stake simply becomes 0. Same gas path, same events, no revert, so a failed position can't reveal your balance.
```
```x
5/5 [PENDING MODEL: What Phase 2 tackles next.]

Full table: {DOCS}
```
**Alt text (A16):** "Two-column card. 'Encrypted': stake, balance, payout, pool totals until resolution. 'Public': market question, close time, outcome, [PENDING MODEL items]."

### B12 — Wed Jan 6 · X single + forum update · G0 · Asset A17
```x
Phase 1 keeps your amounts encrypted.

Phase 2 is next: private deposits, stealth withdrawals and batched positions.

Building now on BSC testnet with @zama.
```
*[PENDING MODEL: if unlinkability ships in Phase 1, change line 3 to say what Phase 2 adds on top.]*
**Alt text (A17):** "Animation: a dotted trail leading away from a wallet icon fades out, then the words 'Phase 2' appear in gold."

### B13 — Fri Jan 8 · Phase 2 drop · X thread + Telegram + forum + HackQuest · **G4** · Assets A18–A20
**Every `[VERIFY]` / `[PENDING MODEL]` item must match the Phase 2 section of the updated CONFIDENTIALITY.md.**
```x
1/6 Cubra Phase 2 is live on BSC testnet: private deposits and stealth withdrawals 🧵

@zama @BNBCHAIN #ZamaDeveloperProgram
```
```x
2/6 Private deposits: your collateral stays in a confidential ERC-7984 token. Your balance and every amount a market pulls from it are encrypted, readable only by you.

[PENDING MODEL: shield step line]
```
```x
3/6 Batched positions: positions are grouped and submitted together, so timing is much harder to use to connect them. [VERIFY mechanism wording]
```
```x
4/6 Stealth withdrawals: withdraw to a fresh stealth address (ERC-5564), with gas sponsored so the new address doesn't need funding first.

[PENDING MODEL: exact linkage claim]
```
```x
5/6 Private portfolio: your history is indexed with Goldsky. Amounts stay encrypted handles and decrypt only in your browser. [VERIFY]
```
```x
6/6 Updated "who can see what" table: {DOCS}

Try it (testnet tokens only): {SITE}
```
**Alt text (A18):** "Cubra Phase 2 banner: 'Private Deposits & Stealth Withdrawals' with a 'Live on BSC testnet' badge."
**Alt text (A19):** "Screen recording: withdrawing from Cubra to a newly generated stealth address, with a note that gas is sponsored, and the funds arriving at the new address."
**Alt text (A20):** "Diagram: several encrypted positions are collected into one batch and submitted together to the Cubra contract."

### B14 — Sat Jan 9 · X thread · G4 · Asset A21 · **[PENDING MODEL]**
```x
1/4 Who can see what, #4: what Phase 2 changed 🧵
```
```x
2/4 Before → after: [PENDING MODEL: row 1 from updated doc]
```
```x
3/4 Before → after: [PENDING MODEL: row 2 from updated doc]
```
```x
4/4 Still public: [PENDING MODEL: remaining public items]. We'll keep listing them until they're gone.

{DOCS}
```
**Alt text (A21):** "Before/after table comparing Phase 1 and Phase 2 visibility for each item, from the Cubra confidentiality doc."

### B15 — Mon Jan 11 · Release timeline · X thread (pin) · G0 (✅ only if shipped) · Asset A22
```x
1/5 The Cubra release timeline 🧵

✅ Phase 1: Confidential Markets (testnet)
✅ Phase 2: Private Deposits & Stealth Withdrawals (testnet)

Next, Phase 3, one feature at a time. @zama @BNBCHAIN #ZamaDeveloperProgram
```
```x
2/5 Multi-outcome markets: more than YES/NO, with every outcome pool encrypted until resolution.

Target: this week, on testnet.
```
```x
3/5 Private leaderboards with opt-in proofs: show your forecasting record only if you choose to. Off by default.

Target: this week, on testnet.
```
```x
4/5 Later: cross-chain deposits via Zama's Confidential Bridge, and opt-in auditor access so you can share your own history with an auditor you choose.

Each feature ships with an updated "who can see what" table.
```
```x
5/5 Mainnet comes after Zama launches on BNB mainnet (Zama says 2027), plus an audit and a legal review.

Until then: testnet only, test tokens only. Cubra has no token.
```
**Alt text (A22):** "Timeline graphic: Phase 1 Confidential Markets (live on testnet), Phase 2 Private Deposits & Stealth Withdrawals (live on testnet), Phase 3 features (building/planned), and Mainnet (after Zama BNB mainnet, audit and legal review)."

### B16 — Tue Jan 12 · X thread · G5a · Asset A23
```x
1/3 New on Cubra testnet: multi-outcome markets.

More than YES/NO. Pick one outcome out of several, and every outcome pool stays encrypted until the market resolves.
```
```x
2/3 Same rules as before: your stake is encrypted in your browser, only the pool totals are revealed after the outcome is final, and your payout decrypts only for you.
```
```x
3/3 Try one: {SITE}
```
**Alt text (A23):** "Cubra multi-outcome market with four options, each pool shown as a lock icon, on BSC testnet."

### B17 — Wed Jan 13 · X thread · G5b · Asset A24
```x
1/3 New on Cubra testnet: private leaderboards.

Rankings are opt-in. Nobody appears unless they choose to.
```
```x
2/3 [VERIFY against CONF addition: exactly what an opt-in proof reveals, e.g. "a proof of your record without showing your individual stakes."]
```
```x
3/3 Opt in from your portfolio page: {SITE}
```
**Fallback (if G5b not met):**
```x
Building: private leaderboards for Cubra.

The idea: prove you're a good forecaster without exposing your positions, and only if you opt in.

We'll ship it with an updated "who can see what" table. Not live yet.
```
**Alt text (A24):** "Cubra leaderboard on testnet listing opted-in pseudonymous profiles with a verified record badge; no stake amounts shown."

### B18 — Thu Jan 14 · ⭐ Official hackathon thread · see §3 · G6

### B19 — Fri Jan 15 · Submission · X single + Telegram · G7
```x
Cubra is submitted to the BNB Chain Privacy Hackathon, Zama track.

Thanks @zama and @BNBCHAIN for the tools and the support.

The testnet app stays up during judging: {SITE}

#ZamaDeveloperProgram
```
**Telegram:** "We've submitted Cubra 🙌 Thanks to everyone here who tested and sent feedback. The testnet app stays live during judging: {SITE}. Docs: {DOCS}"

### B20 — Sat Jan 16 · X single + Telegram · G7 · Asset A8 (reuse)
```x
Thanks to everyone who tried Cubra on testnet this month.

If you haven't yet: connect a BSC testnet wallet, shield test USDC and take a position. Then check the explorer and see what it shows.

{SITE}
```
**Alt text:** reuse A8.

### B21 — Mon Jan 18 · X single · G2 · Asset A28
```x
Who can see what on Cubra, in one table.

Every value: is it encrypted, who can decrypt it, and when.

Full doc: {DOCS}
```
**Alt text (A28):** write out the **full table** from the submitted CONFIDENTIALITY.md §3, one sentence per row, e.g. "Your stake: encrypted; only you can decrypt it, any time; never revealed to anyone else. Pool totals: encrypted; nobody can decrypt while open; everyone after resolution, with a KMS proof…" (keep it under X's 1,000-character alt-text limit; if it doesn't fit, summarize and link the doc).

### B22 — Wed Jan 20 · X single + forum · G7
```x
Open Q&A: ask us anything about Cubra's confidentiality design.

What's encrypted, who holds which permission, what happens at settlement, what's still public.

Reply below. We'll answer from our docs, and we'll say so if something's a gap.
```

### B23 — Fri Jan 22 · X single + Telegram
```x
Hackathon judging wraps today. Thank you @zama, @BNBCHAIN and everyone who tested Cubra.

We're still building: Phase 3 continues on testnet, and our roadmap is public: {DOCS}
```
**Results variants (post only after official results):**
```x
Cubra placed [result] in the BNB Chain Privacy Hackathon, Zama track. Thank you to the judges, @zama and @BNBCHAIN.

Next up on testnet: [feature]. Roadmap: {DOCS}
```
```x
Congrats to the winners of the BNB Chain Privacy Hackathon.

Cubra keeps going: [feature] lands on testnet next, and our roadmap is public: {DOCS}
```

---

## §3. Official hackathon X thread (B18 · Thu Jan 14 · G6 · pin it)
Requirement: introduce the product, tag **@zama** and **@BNBCHAIN**, use **#ZamaDeveloperProgram**. Attach the video to post 1 (or post 9). Assets: A25 video, A27 thumbnail.

```x
1/9 Cubra: private prediction markets on @BNBCHAIN, built with @zama FHE for the BNB Chain Privacy Hackathon.

Your stake, balance and payout stay encrypted. Pool totals stay encrypted until the market resolves.

Live on BSC testnet 🧵 #ZamaDeveloperProgram
```
```x
2/9 The problem: on public prediction markets, big positions are public events. Wallets get spotted, copied, front-run and traced back to people.

Visible pools also make crowds follow the money instead of their own view.
```
```x
3/9 How Cubra works:
- Shield test USDC into cUSDC (ERC-7984)
- Your browser encrypts your stake with the Zama SDK
- The contract updates encrypted pools with FHE, never decrypting
- Settlement uses a KMS-verified reveal of totals only
```
```x
4/9 What's encrypted, and who can decrypt it:
- Your stake, balance, payout: only you
- YES/NO pool totals: nobody while open, everyone after resolution
- Market question, close time, outcome: public
[PENDING MODEL: profile line]
```
```x
5/9 Who can't decrypt your stake: other users, the market creator, the oracle, the Cubra team, explorers, indexers.

Zama's KMS is a threshold network: by Zama's design, no single operator holds the key.
```
```x
6/9 Privacy edge cases we handle:
- No reverts on encrypted conditions: no balance = stake of 0
- Under {N} participants, the market is voided with no reveal
- Permits are scoped to Cubra contracts and short-lived
```
```x
7/9 Markets: imported questions mirrored from Polymarket's public data (not affiliated), plus community markets anyone can create. Outcomes come from the oracle, which has no decryption rights.
```
```x
8/9 Shipped on testnet: Phase 1 Confidential Markets, Phase 2 Private Deposits & Stealth Withdrawals [+ Phase 3 items if shipped].

Mainnet: after Zama's BNB mainnet launch, an audit and a legal review.
```
```x
9/9 Try it (testnet): {SITE}
Docs + full confidentiality table: {DOCS}
Code: {REPO}
3-min demo: {VIDEO}
```
**Alt text (A27 thumbnail):** "Video thumbnail: the Cubra logo and wordmark over a blurred market page, with the text 'Private prediction markets on BNB Chain: 3-minute demo'."

### Telegram + forum version of B18
```telegram
Cubra's hackathon submission thread is up 🧵 {THREAD_LINK}

3-min demo: {VIDEO}
Docs (including "what is encrypted and who can decrypt it"): {DOCS}
Try it on BSC testnet: {SITE}
Code: {REPO}
```

---

## §4. X article outline (B18 · published with the thread)
**Title:** "Cubra: what stays encrypted, and who can decrypt it"
**Subtitle:** "Private prediction markets on BNB Chain, built with Zama FHE"
**Header image:** A26. **Alt:** "The Cubra logo and wordmark over a grid of encrypted handles."

1. **The problem (150 words):** public positions → spotted, copied, front-run, traced to people. Herding from visible pools. No platform named, no allegations.
2. **What Cubra is (100 words):** private YES/NO markets on BSC testnet; imported (mirrored public questions, not affiliated with Polymarket) + community markets; cUSDC collateral; wallet connect.
3. **How Zama FHE makes this possible (150 words):** handles, compute without decrypting, ACL, user vs public decryption, threshold KMS (CONF §1).
4. **What is encrypted and who can decrypt it (the core, 250 words):** full table from CONF §3, written in words. Then the "who can't decrypt" list. `[PENDING MODEL: profile/linkage rows]`
5. **Edge cases we designed for (150 words):** no encrypted reverts, minimum participants, scoped permits, events without amounts, inputs bound to contract + sender. `[PENDING MODEL: decoys/linkage]`
6. **What's still public, honestly (100 words):** straight from the updated doc.
7. **Proof (100 words + images):** explorer screenshot (A10), refused-decryption test (A6), settlement tx (A15).
8. **Roadmap (100 words):** Phase 1 → 2 → 3, then the mainnet path conditions. No token.
9. **Links:** site, docs, code, video. Tags: @zama @BNBCHAIN #ZamaDeveloperProgram.

---

## §5. HackQuest project page copy (B5 update, final at B19)
**Tagline (≤ 80 chars):** `Private prediction markets on BNB Chain. Your stake stays encrypted.`
**Short description:**
```text
Cubra is a prediction market on BSC testnet where stakes, balances and payouts are encrypted with Zama FHE. YES/NO pool totals stay encrypted while a market is open and only the totals are revealed, with a KMS proof verified on-chain, after the outcome is final. Imported markets (mirrored public questions; not affiliated with Polymarket) and community markets. [PENDING MODEL: profile/linkage sentence]
```
**Links:** {SITE} · {DOCS} · {REPO} · {VIDEO} · {THREAD_LINK}
