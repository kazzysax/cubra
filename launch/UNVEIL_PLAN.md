# Cubra — Unveil Plan (Dec 21 2026 → Jan 22 2027)

> Owner: launch, content & roadmap lead. Status: **DRAFT — nothing here has been posted.**
> Sources of truth: `docs/PROJECT_BRIEF.md` and `docs/CONFIDENTIALITY.md`. If a post and `CONFIDENTIALITY.md` disagree, the post is wrong.
> Post drafts: `launch/POSTS.md` · Roadmap: `launch/ROADMAP.md` · Video: `launch/VIDEO_SCRIPT.md`
>
> ⚠️ **[PENDING MODEL] (Dec 21):** CONFIDENTIALITY.md is rewritten. **Decided:** sides (YES/NO) are public on the profile; stakes, balances and payouts stay encrypted. **Still open:** whether wallet unlinking ships in Phase 1, so wallet-linkage and shield-step claims stay placeholders. Original note: the public sees a **pseudonymous Cubra profile** and which markets it entered; **nobody can link that profile to the user's real wallet**; all amounts and balances stay encrypted. Until CONFIDENTIALITY.md is updated, any claim about wallet linkage, participation visibility, shield/unshield visibility or side (YES/NO) visibility is a `[PENDING MODEL]` placeholder. Structure, calendar and amount/pool/payout claims (true under both models) are final. New gate **G-M** (model locked) blocks every privacy-heavy beat from B4 onward.

---

## 1. The story we're telling

**One arc, four acts:**

1. **The problem (teaser): whales get spotted.** On public prediction markets, a big position is a public event. Feeds and trackers broadcast "wallet 0x… just put $1M on X". After that, the wallet is copied and front-run, its owner can be identified, and a known big position becomes a target. Visible pools also make crowds herd. *(Describe this as a general pattern of public ledgers. Don't name a platform, and don't allege that any platform manipulates outcomes or sells identities.)*
2. **The veil (reveal).** Cubra hides **how much you put in** (stakes, balances and payouts are encrypted with Zama FHE on BNB Chain) `[PENDING MODEL: "and who you are": pseudonymous profile, unlinkable from your wallet]`. YES/NO pool totals stay encrypted until the market resolves. We start with **Confidential Markets**, because that is the core of the product.
3. **The receipts ("Who can see what").** We prove it, value by value: what is encrypted, who can decrypt it, and when. We show ciphertext on the explorer and a second wallet being refused. We also say plainly **what is public** (`[PENDING MODEL]`: under the new direction, a pseudonymous profile and the markets it entered). Being honest about limits makes the other claims believable.
4. **Closing what's left (feature drops).** Each phase closes a limit we've already named. Phase 2 (private deposits, stealth withdrawals, batching), then Phase 3 features on a public release timeline. Mainnet comes only after Zama's BNB mainnet, an audit and a legal review. `[PENDING MODEL: Phase 1/2 split may change if unlinkability moves into Phase 1.]`

**Recurring content pillar: "Who can see what" (WCSW).** This is a numbered series that maps one-to-one to `CONFIDENTIALITY.md` and answers the Zama judging criterion *"explain what stays encrypted and who can decrypt it."*

| # | Topic | CONFIDENTIALITY.md section |
|---|---|---|
| WCSW #0 | Ground rules: handles, ACL, user vs public decryption, threshold KMS | §1 |
| WCSW #1 | Your position: explorer shows the side (public) and only handles for amounts `[PENDING MODEL: what the tx's sender reveals]` | §3 rows 2–4, §6 |
| WCSW Profile | `[PENDING MODEL]` What your public profile shows, and why it can't be linked to your wallet | new section of updated doc |
| WCSW #2 | The pools: encrypted while open, totals revealed after, minimum-participants rule | §3 row 5, §4 row 3 |
| WCSW #3 | Your payout | §3 row 6 |
| WCSW "Limits" | What Cubra doesn't hide (yet) | §3 last 3 rows, §4 |
| WCSW #4 | What Phase 2 changes (and what it doesn't) | §3/§4 *as updated for Phase 2* |
| WCSW Recap | Full table, one image | §3 |

## 2. Rules every beat follows

1. **Gate before you post.** Every beat has a **gate** (section 3). If the gate isn't met, the beat slips or we use its fallback. Never say "live" before it is live.
2. **Claims come from the claims bank** in `POSTS.md` §0, and the claims bank comes from `CONFIDENTIALITY.md`. New wording needs a check against the doc before it goes out.
3. **Always pair a privacy claim with its limit** when space allows. `[PENDING MODEL]`: the list of what is public comes from the updated CONFIDENTIALITY.md. Until then, don't publish any wallet-linkage claim, either way.
4. **Banned words:** anonymous, fully private, invisible, untraceable, 100% private, unhackable, zero-knowledge (we use FHE, not ZK), "nobody can see anything".
5. **No money framing:** no price talk, token talk, returns, "win big", odds hype or gambling language. Say "position", "stake", "forecast". Testnet tokens only, and say so. **Cubra has no token.**
6. **Polymarket:** we're not affiliated. Name it only as a factual data source with the disclaimer. No logo, colours or screenshots of their site, never tag them, and never write "Polymarket on BNB" or "private Polymarket".
7. **Tags:** @zama and @BNBCHAIN on the teaser, the reveal, the phase drops and the official thread. Use #ZamaDeveloperProgram on those same posts. Leave tags off the small WCSW posts so we don't spam.
8. **Draft only.** The founder approves and posts. This plan contacts no one.

## 3. Gates (build milestones that unlock posts)

| Gate | Condition (all must be true) | Target |
|---|---|---|
| **G0** | Nothing ships. Design-intent wording only ("we're building", "designed to"). | — |
| **G-M** | **Confidentiality model locked:** CONFIDENTIALITY.md updated (pseudonymous profile, wallet unlinkability, side visibility, shield step) and all `[PENDING MODEL]` lines in POSTS.md / VIDEO_SCRIPT.md / ROADMAP.md rewritten from it. | **Dec 23** |
| **G1** | Phase 1 contracts and the ACL tests (`CONFIDENTIALITY.md` §5 rule 8) pass locally in Hardhat. Terminal recording exists. | Dec 26 |
| **G2** | Phase 1 contracts **deployed and verified on BSC testnet (chain 97)**. Website live with wallet connect. The team has done shield → position → explorer check → own-decrypt end to end on testnet. "Who can see what" panel is live on market pages. CONFIDENTIALITY.md has been reviewed against the code. | Dec 28 |
| **G2a** | G2, plus imported markets are showing and the oracle service is running for them. | Dec 30 |
| **G2b** | G2, plus community market creation, outcome proposal and the challenge window work on testnet. Minimum-participants value **N** is final. | Dec 31 |
| **G3** | At least one testnet market has **resolved**: outcome posted, pool totals publicly decrypted with the KMS proof checked on-chain (`FHE.checkSignatures`), and at least one private claim made. Tx links saved. | Jan 3–4 |
| **G4** | Phase 2 deployed on BSC testnet (stealth withdrawals with gas sponsorship, batching, Goldsky private portfolio). **CONFIDENTIALITY.md updated for Phase 2.** | Jan 8 |
| **G5a / G5b** | Phase 3 feature (multi-outcome / private leaderboards) deployed on testnet. CONFIDENTIALITY.md updated for that feature. | Jan 12 / Jan 13 |
| **G6** | Docs site live. Repo public (or shared with judges). 3-min video final and uploaded. Official thread links all work. | Jan 14 |
| **G7** | HackQuest submission complete, with confirmation screenshot. | Jan 15 |

**If a gate slips:** move the beat to the day after the gate is met and run the listed **fallback** in its slot. The order is fixed: the reveal (B5) must come before any feature drop, and Phase 1 must ship before any Phase 2 post says "live". Hard floor: the official thread (B18) can't go out later than **Jan 15, 12:00 UTC**, so we keep a 12-hour buffer before the 23:59 UTC deadline.

## 4. Calendar at a glance

Times are suggestions in UTC. The default slot is **13:00 UTC**, which catches Asia evening, EU afternoon and US morning. Move it after checking analytics.

| Beat | Date | Beat | Gate | Main channel(s) |
|---|---|---|---|---|
| B0 | Mon Dec 21 | Prep: claim handle, profile kit, HackQuest page draft (not public) | — | X profile, HackQuest (draft) |
| B1 | Tue Dec 22 | **Teaser 1:** "Cubra is coming". Attend Zama office hours 10:00 UTC first. Say hello in Telegram. | G0 | X, Telegram BNB Hack |
| B1b | Tue Dec 22 / Wed Dec 23 | Zama forum: design-feedback post (after office hours) | G0 | Zama forum |
| B2 | Wed Dec 23 | **Teaser 2:** the problem thread | G0 | X |
| B3 | Thu Dec 24 | **WCSW #0:** how decryption works on Zama | G0 | X |
| — | Fri Dec 25 | Quiet (holiday) | — | — |
| B4 | Sat Dec 26 | Build in public: refused-decryption test clip | G1 + G-M | X |
| B5 | **Mon Dec 28** | **REVEAL: Phase 1 Confidential Markets live on BSC testnet** | **G2 + G-M** | X, Telegram, Zama forum, HackQuest |
| B6 | Tue Dec 29 | **WCSW #1:** your position (explorer = ciphertext) | G2 | X |
| B7 | Wed Dec 30 | Drop: imported markets | G2a | X |
| B8 | Thu Dec 31 | Drop: community markets (create your own) | G2b | X, Telegram |
| B9 | Sat Jan 2 | **WCSW #2:** the pools + minimum-participants rule | G2 | X |
| B10 | Mon Jan 4 | First market resolved + **WCSW #3:** your payout | G3 | X, Zama forum |
| B11 | Tue Jan 5 | **WCSW Profile & Limits:** what the public sees, and what Cubra doesn't hide (yet) `[PENDING MODEL]` | G2 + G-M | X |
| B12 | Wed Jan 6 | Phase 2 teaser + forum progress update | G0 | X, Zama forum |
| B13 | **Fri Jan 8** | **Drop: Phase 2 Private Deposits & Stealth Withdrawals** | **G4** | X, Telegram, Zama forum, HackQuest |
| B14 | Sat Jan 9 | **WCSW #4:** what Phase 2 changes | G4 | X |
| B15 | Mon Jan 11 | Release timeline: Phase 3 + mainnet path | G0 (✅ marks need G2/G4) | X |
| B16 | Tue Jan 12 | Drop: multi-outcome markets | G5a | X |
| B17 | Wed Jan 13 | Drop: private leaderboards (opt-in proofs), or "building" preview | G5b | X |
| B18 | **Thu Jan 14** | **Official hackathon X thread + X article + 3-min video + docs** | **G6** | X, Telegram, Zama forum, HackQuest |
| B19 | **Fri Jan 15** | **Submit on HackQuest** (target 12:00 UTC, hard deadline 23:59 UTC), then "Submitted" post | G7 | HackQuest, X, Telegram |
| B20 | Sat Jan 16 | Thank-you + "try it on testnet" + feedback ask | G7 | X, Telegram |
| B21 | Mon Jan 18 | **WCSW Recap:** full table as one image | G2 | X |
| B22 | Wed Jan 20 | Open Q&A on our confidentiality design | G7 | X, Zama forum |
| B23 | Fri Jan 22 | Judging ends: thank-you. Results post only after results are announced. | — | X, Telegram |

## 5. Beat details

Each beat lists: **Goal · Channel · Asset from design · Depends on (build) · Fallback**. Asset IDs (A#) refer to the asset request list in section 6.

### B0 — Mon Dec 21 · Prep (not public)
- **Goal:** Have accounts and profiles ready so tomorrow's teaser lands on a finished-looking profile.
- **Channel:** X profile (name, bio, avatar, header), HackQuest project page in draft, Telegram display name.
- **Asset:** A1 logo/avatar, A2 X header banner.
- **Depends on:** Founder confirms the X handle and domain (open questions).
- **Fallback:** If the brand isn't final, use the logo lockup on black with no header and post B1 a day later.

### B1 — Tue Dec 22 · Teaser 1: "Cubra is coming"
- **Goal:** Plant the name and the one-line idea. Start following.
- **Channel:** X single post. Telegram BNB Hack group hello. Post after the Zama office hours at 10:00 UTC; good questions from the session can feed B1b.
- **Asset:** A3 logo motion clip (5–6 s: the moon covers the light, the star glints, the wordmark appears).
- **Depends on:** Nothing (G0).
- **Fallback:** Static logo (A1) if A3 isn't ready.

### B1b — Tue Dec 22 / Wed Dec 23 · Zama forum design-feedback post
- **Goal:** Show the judges and the Zama team that we take the confidentiality design seriously, and get expert input on N, permit scoping and settlement decryption.
- **Channel:** Zama community forum.
- **Asset:** None (it shows a markdown table).
- **Depends on:** G0. Fold in anything we learn at office hours.

### B2 — Wed Dec 23 · Teaser 2: the problem
- **Goal:** Make people feel the problem: big public positions get spotted, broadcast, copied, front-run and traced back to people. Visible pools make crowds herd.
- **Channel:** X thread (5 posts).
- **Asset:** A4 "Whale alert" graphic: a generic mock feed card ("0x7a3…f1 just put $1,000,000 on [market]"), with the wallet and amount highlighted and a dark cover about to slide over them. **Invented wallet and market; do not mimic any real platform's UI, feed or branding.**
- **Depends on:** G0.

### B3 — Thu Dec 24 · WCSW #0: ground rules
- **Goal:** Teach the model before we make claims: handles, ACL, user decryption, public decryption, threshold KMS. This sets up the series.
- **Channel:** X thread (6 posts).
- **Asset:** A5 diagram: encrypted handle → on-chain ACL → KMS (threshold) → re-encrypted to the user's browser. A second path shows public decryption → signature → `checkSignatures`.
- **Depends on:** G0.

### B4 — Sat Dec 26 · Build in public: refused decryption
- **Goal:** Give the first proof, from tests rather than from words.
- **Channel:** X single post with GIF.
- **Asset:** A6 terminal GIF of the Hardhat ACL tests: the owner decrypts, and other wallet / creator / oracle are refused. Crop to the test names and pass marks.
- **Depends on:** **G1.**
- **Fallback:** If the tests aren't green, skip it. Don't show failing or mocked output.

### B5 — Mon Dec 28 · REVEAL: Confidential Markets on BSC testnet ⭐
- **Goal:** The main moment. Phase 1 is live on testnet: public sides with encrypted stakes, encrypted pools until resolution, private payouts, imported + community markets. Drive people to the site.
- **Channel:** X thread (8 posts, pin it). Telegram BNB Hack group. Zama forum (update the B1b thread). HackQuest project page update (public).
- **Asset:** A7 launch banner (16:9 and 3:1). A8 30–45 s demo clip (connect → shield → position → explorer handles → decrypt own). A9 market page screenshot showing the "Who can see what" panel.
- **Depends on:** **G2 + G-M.**
- **Fallback:** If G-M isn't met, the reveal can still go out using only amount/pool/payout claims, with the profile/linkage line left out. If G2 slips, post a **brand reveal without "live"** in this slot: the name, the one-liner, "testnet soon" and the A7 banner with no product screenshot. Run B5 on the day G2 is met. Every later beat slides by the same amount. B6 to B11 can be squeezed to one per day.

### B6 — Tue Dec 29 · WCSW #1: your position
- **Goal:** The explorer moment. A real testnet tx shows the market ID and encrypted handles, with no amount. The side shows, by design. `[PENDING MODEL: what the sender field shows]`
- **Channel:** X thread (4 posts).
- **Asset:** A10 two-panel screenshot: BscScan testnet tx (handles highlighted) | the app showing the decrypted position for the owner only. Use a team test wallet and blur nothing else.
- **Depends on:** G2 + G-M, and one real position tx on testnet.

### B7 — Wed Dec 30 · Drop: imported markets
- **Goal:** Show breadth: real-world questions with private positions.
- **Channel:** X thread (3 posts).
- **Asset:** A11 screenshot of the imported markets list, **Cubra UI only**, with no third-party logos or styling.
- **Depends on:** **G2a.**
- **Fallback:** Swap with B9 (WCSW #2) if the importer or oracle isn't stable yet.

### B8 — Thu Dec 31 · Drop: community markets
- **Goal:** Invite participation: anyone can create a YES/NO market. Explain the creator → challenge → oracle flow and that **creators get no special view**.
- **Channel:** X thread (4 posts). Telegram message inviting testers to create markets.
- **Asset:** A12 GIF: create-market form → published market page.
- **Depends on:** **G2b** (including the final N).
- **Fallback:** Move to Jan 2 and push B9 to Jan 3.

### B9 — Sat Jan 2 · WCSW #2: the pools
- **Goal:** Explain the hidden pools and the minimum-participants rule (privacy for tiny markets).
- **Channel:** X thread (4 posts).
- **Asset:** A13 motion clip (8–10 s): two sealed pool boxes fill while the market is open. After the outcome, only the totals open. A "fewer than N participants" branch refunds with nothing opened.
- **Depends on:** G2 and the final N.

### B10 — Mon Jan 4 · First resolution + WCSW #3: your payout
- **Goal:** Show the full lifecycle on testnet: outcome → public decryption of totals with a KMS proof verified on-chain → private claim.
- **Channel:** X thread (4 posts). Zama forum (a technical note on `makePubliclyDecryptable` + `checkSignatures` in practice).
- **Asset:** A14 GIF: resolved market page → totals revealed → claim → owner decrypts payout. A15 screenshot of the settlement tx on the explorer.
- **Depends on:** **G3.** **Build ask:** at launch (Dec 28), create a short demo market that closes about Jan 2. It must reach ≥ N distinct participants or it will be voided by design. If team test wallets seed it, the post must say so.
- **Fallback:** If no market has resolved, post WCSW #3 as a design explainer ("how payouts work") and move the resolution post to the day G3 is met.

### B11 — Tue Jan 5 · WCSW Profile & Limits `[PENDING MODEL]`
- **Goal:** Build credibility by stating exactly what the public sees (under the new direction: a pseudonymous profile and the markets it entered) and the remaining leaks and mitigations, word for word from the updated `CONFIDENTIALITY.md` §3–§4. This sets up Phase 2.
- **Channel:** X thread (5 posts).
- **Asset:** A16 simple two-column card, "Encrypted | Public (Phase 1)", taken straight from the updated §3 table. Optional mock of a public profile page (pseudonym, markets entered, every amount shown as 🔒).
- **Depends on:** G2. Decoy positions must actually work in the UI before we mention them as a mitigation. If they don't, cut that line.

### B12 — Wed Jan 6 · Phase 2 teaser
- **Goal:** Create anticipation for the next drop without claiming anything live.
- **Channel:** X single post. Zama forum progress update (Phase 1 learnings, Phase 2 design).
- **Asset:** A17 motion clip (5 s): a trail of dotted lines from a wallet fades out.
- **Depends on:** G0.

### B13 — Fri Jan 8 · Drop: Phase 2 Private Deposits & Stealth Withdrawals ⭐
- **Goal:** Second big moment. Close the remaining gaps we named in B11 `[PENDING MODEL: exact gaps]`.
- **Channel:** X thread (6 posts). Telegram. Zama forum. HackQuest update.
- **Asset:** A18 Phase 2 banner. A19 demo GIF: withdraw to a stealth address with sponsored gas. A20 diagram: positions batched → one submission.
- **Depends on:** **G4**, including the **updated CONFIDENTIALITY.md**. Every `[VERIFY]` marker in the B13/B14 drafts must be resolved against the updated doc.
- **Fallback:** Ship what's ready. If stealth withdrawals are ready but batching isn't, post the stealth withdrawal part only and drop batching lines. Don't announce unfinished parts as live.

### B14 — Sat Jan 9 · WCSW #4: what Phase 2 changes
- **Goal:** Before/after table: what Phase 2 changed and what is **still public**, from the updated doc `[PENDING MODEL]`.
- **Channel:** X thread (4 posts).
- **Asset:** A21 before/after table card.
- **Depends on:** G4.

### B15 — Mon Jan 11 · Release timeline
- **Goal:** Make the project feel alive and long-lived: Phase 3 features with target windows, and the honest mainnet path.
- **Channel:** X thread (5 posts, pin it until B18).
- **Asset:** A22 roadmap timeline graphic (phases, status chips: Live on testnet / Building / Planned). The design team updates chips from `ROADMAP.md`.
- **Depends on:** G0 for the plan. ✅ marks only for what has really shipped (G2/G4).

### B16 — Tue Jan 12 · Drop: multi-outcome markets
- **Goal:** Show the confidential pool model generalizes beyond YES/NO.
- **Channel:** X thread (3 posts).
- **Asset:** A23 screenshot of a multi-outcome market.
- **Depends on:** **G5a.**
- **Fallback:** Post it as "building", or skip it and fold it into B18 as "next".

### B17 — Wed Jan 13 · Drop: private leaderboards with opt-in proofs
- **Goal:** Reputation without exposure: users choose to prove a track record.
- **Channel:** X thread (3 posts).
- **Asset:** A24 leaderboard screenshot (test wallets only).
- **Depends on:** **G5b**, plus a CONFIDENTIALITY.md addition saying exactly what an opt-in proof reveals.
- **Fallback:** "Building" preview single post (drafted).

### B18 — Thu Jan 14 · Official hackathon thread + article + video + docs ⭐
- **Goal:** Meet the hackathon requirements: an X thread/article introducing the product, tagging @zama and @BNBCHAIN, with #ZamaDeveloperProgram, plus the 3-minute video, live website and docs.
- **Channel:** X thread (9 posts, pin it) and X article. Telegram, Zama forum, HackQuest (paste the thread and video links).
- **Asset:** A25 final video (3:00, captions burned in, 16:9 plus a 1:1 cut). A26 article header image. A27 thumbnail.
- **Depends on:** **G6.**
- **Fallback:** If the video isn't final, post the thread with the site and docs, add the video as a reply when ready, and do it **no later than Jan 15 12:00 UTC**.

### B19 — Fri Jan 15 · Submission
- **Goal:** Submit early. Target **12:00 UTC**; the hard deadline is 23:59 UTC.
- **Channel:** HackQuest submission form (founder submits). Then a short X post and a Telegram message.
- **Asset:** None needed. Optionally reuse A7.
- **Depends on:** **G7.** Freeze a git tag for the submitted version (e.g. `hackathon-submission`). Anything built after that goes on a branch, and posts during judging don't present it as part of the submission.

### B20 — Sat Jan 16 · Thank-you + try it
- **Goal:** Keep testnet usage going during judging and collect feedback.
- **Channel:** X single post. Telegram.
- **Asset:** Reuse A8.

### B21 — Mon Jan 18 · WCSW Recap
- **Goal:** One image a judge can screenshot: the full "what is encrypted / who can decrypt / when" table.
- **Channel:** X single post with image (alt text = the full table in words).
- **Asset:** A28 full-table card, from `CONFIDENTIALITY.md` §3 (matching the version that was submitted).

### B22 — Wed Jan 20 · Open Q&A on the confidentiality design
- **Goal:** Invite scrutiny and show we're confident in the model.
- **Channel:** X post inviting questions in replies. A matching Zama forum thread.
- **Asset:** None (or reuse A5).
- **Rule:** Every reply must match CONFIDENTIALITY.md. If a question exposes a gap, say so and log it in ROADMAP.md.

### B23 — Fri Jan 22 · Judging ends
- **Goal:** A graceful close and a pointer to what's next.
- **Channel:** X, Telegram.
- **Rule:** Post a results variant (drafted) **only after** organizers announce results. That may be after Jan 22.

## 6. Asset request list for design (handoff)

Delivery folder suggestion: `brand/launch-assets/<A#>-<slug>.<ext>`. Brand colours: the logo's white and gold on black; the palette is Midnight (blue-black grounds, frost text, gold for the one main action, ice blue only for sealed values; see `brand/BRAND.md` and `brand/cubra/index.html`). Every image needs alt text (drafted in POSTS.md). Never use third-party logos or UI (including Polymarket's). Show **testnet** clearly on every product screenshot.

| ID | Asset | Format | Needed by | For beat |
|---|---|---|---|---|
| A1 | Logo / avatar (circle-safe) | PNG 400×400, SVG | Dec 21 | B0 |
| A2 | X header banner | 1500×500 | Dec 21 | B0 |
| A3 | Logo motion: the moon covers the light, the star glints, the wordmark appears | MP4 1:1 + 16:9, 5–6 s, no audio needed | Dec 22 | B1 |
| A4 | "Public ledger" problem graphic | 1600×900 | Dec 23 | B2 |
| A5 | Decryption ground-rules diagram | 1600×900 (+ 1080×1350 variant) | Dec 24 | B3, B22 |
| A6 | Terminal GIF of ACL tests (from build) | GIF/MP4 ≤ 15 s | Dec 26 | B4 |
| A7 | Launch banner "Confidential Markets: live on BSC testnet" | 1600×900, 1500×500 | Dec 28 | B5 |
| A8 | Phase 1 demo clip | MP4 16:9, 30–45 s, captions | Dec 28 | B5, B20 |
| A9 | Market page + "Who can see what" panel screenshot | PNG | Dec 28 | B5 |
| A10 | Explorer vs app two-panel | 1600×900 | Dec 29 | B6 |
| A11 | Imported markets list screenshot (Cubra UI only) | PNG | Dec 30 | B7 |
| A12 | Create-market GIF | GIF/MP4 ≤ 15 s | Dec 31 | B8 |
| A13 | Sealed pools motion clip | MP4 8–10 s | Jan 2 | B9 |
| A14 | Resolution → claim GIF | GIF/MP4 ≤ 20 s | Jan 4 | B10 |
| A15 | Settlement tx explorer screenshot | PNG | Jan 4 | B10 |
| A16 | "Encrypted vs Public (Phase 1)" card | 1080×1350 | Jan 5 | B11 |
| A17 | Phase 2 teaser motion | MP4 5 s | Jan 6 | B12 |
| A18 | Phase 2 banner | 1600×900 | Jan 8 | B13 |
| A19 | Stealth withdrawal GIF | GIF/MP4 ≤ 20 s | Jan 8 | B13 |
| A20 | Batching diagram | 1600×900 | Jan 8 | B13 |
| A21 | Phase 2 before/after card | 1080×1350 | Jan 9 | B14 |
| A22 | Roadmap timeline graphic | 1600×900 | Jan 11 | B15 |
| A23 | Multi-outcome screenshot | PNG | Jan 12 | B16 |
| A24 | Leaderboard screenshot | PNG | Jan 13 | B17 |
| A25 | 3-min pitch video (see VIDEO_SCRIPT.md) | MP4 1080p, captions | Jan 13 (rough), Jan 14 (final) | B18 |
| A26 | X article header | 1600×900 (check X's current spec) | Jan 14 | B18 |
| A27 | Video thumbnail | 1280×720 | Jan 14 | B18 |
| A28 | Full "Who can see what" table card | 1080×1350 + 1600×900 | Jan 18 | B21 |

## 7. Pre-post checklist (run before each post)

- [ ] Gate met? (Link the tx / deploy / page that proves it.)
- [ ] Every privacy sentence matches a claims-bank line or CONFIDENTIALITY.md word for word in meaning.
- [ ] If the post talks about what's hidden, does it also mention what's public (or link to the limits thread / docs)?
- [ ] **No `[PENDING MODEL]` text left**, and no wallet-linkage claim that isn't in the current CONFIDENTIALITY.md.
- [ ] No claim that any named platform manipulates outcomes or sells user identities. The problem is framed as public ledgers in general.
- [ ] No banned words. No price, token, returns or gambling framing. "Testnet" is visible.
- [ ] Polymarket mentioned? Then the disclaimer is present, with no logo, no tag and no "private Polymarket".
- [ ] Each X post is under 280 characters. Links count as 23. Run `python3 launch/check_posts.py`.
- [ ] Alt text added to every image.
- [ ] Links work. Placeholders like `{SITE}` and `{N}` are replaced.

## 8. Post-hackathon outline (light)

- **Late Jan:** Publish a judging-period retrospective ("What we learned building confidential markets on Zama"). Collect tester feedback. Fix issues found during judging (on a branch after the submission tag).
- **Feb:** Phase 3 continues on testnet: **cross-chain deposits via Zama Confidential Bridge** (if Zama makes it available on BSC testnet) and **opt-in auditor access** (OpenZeppelin ObserverAccess). Each one ships only with an updated CONFIDENTIALITY.md and its own WCSW post.
- **Feb–Mar:** Mainnet readiness: test coverage report, threat model write-up, audit scoping, legal review of the market types and jurisdictions.
- **When Zama is live on BNB mainnet (Zama says 2027):** mainnet plan post. No dates until Zama's launch, confidential stablecoins on BSC mainnet, the audit and the legal review are all confirmed.
- **Cadence after the hackathon:** one WCSW or build post a week, plus a monthly changelog thread from `ROADMAP.md`.
