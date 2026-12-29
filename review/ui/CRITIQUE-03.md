# Critique 03: v3 redesign (25 Dec 2026)

Pages: `/`, `/brand`, `/token`, `/markets`, `/market/7926553`, against the build on 127.0.0.1:5190. Paths are under `app/src/`. Everything here was seen in a screenshot or measured in Chromium, unless it says "judgement".

**Count:** 0 Blocker, 9 Major, 13 Minor.

## Major

**M1. `/`, 761 to about 820 px (seen at 768 and 800): hero text sits on the art.** At 768 the caption "Sealed in your browser" starts on the white ring, so its S is white on white and it reads "ealed in your browser". "Your stake" also loses contrast there, and "Hidden by default" touches the ring. The star's top arm crosses the "How it works" button.
`site/site.css:104-107`. Fix: raise the `max-width:760px` block on line 107 (and 108) to 900px, so captions sit below the figure, and add at least 60px to the ring's `top` in that range so the star clears the buttons.

**M2. `/markets`, touch: cards added after first load never open.** After "Show more", 24 of 48 cards stayed sealed (`.sl` opacity 1) after scrolling through all of them. After choosing a category, 18 of 24 did. The founder's market-image effect is missing for most cards on phones.
Cause: `styles/fx.css:15-16` needs `.fx-reveal.in`, but `routes/Markets.tsx:116` runs `useReveal` only when `markets.isLoading` changes. Fix: observe new cards too, adding `in` without `pending` (so they do not fade), for example an effect keyed on the `page` ids.

**M3. `/` and `/markets`, touch: the two header plates never open.** The veiled figure and the markets eye stay sealed, because their hosts are not `.fx-reveal`.
`site/Landing.tsx:37`, `routes/Markets.tsx:145`, `styles/fx.css:14-17`. Fix: observe these two hosts and give them `in`, or add a load-triggered `fx-open` for `.s-stage-fig` and `.mhero-art` under `hover:none`.

**M4. `/`, all widths: "Nothing is public. Check it." is not true.** The next section lists three rows marked "Everyone": that a wallet bet, shield and unshield amounts, and the question and outcome (CONFIDENTIALITY §3). The first check card repeats the phrase.
`site/Landing.tsx:372` and `:359`. Fix: heading "The sealed parts stay sealed. Check it."; card "No sealed value is public".

**M5. `/market/...`, all widths: "Nothing about bets is ever made public" is contradicted by the row above it.** That row says "That your wallet bet here: Everyone". A shown side is public too. The Rules panel has the same claim.
`components/WhoCanSee.tsx:70`, `routes/Market.tsx:373`. Fix: "Stakes, pool sizes and bettor counts per side are never made public, not even whether the market reached its minimum."

**M6. `/`, all widths: "so claiming reveals nothing" overclaims.** CONFIDENTIALITY §4 says a winner who claims before the keeper, or while it is down, still stands out.
`site/Landing.tsx:275`. Fix: "The keeper claims for every bettor, winners and losers alike, so a claim does not mark a winner. Claim before it does and you can stand out. Only you can open your payout."

**M7. `/`, all widths: public deposits and withdrawals are left out.** §3 says everyone can see that a wallet deposited into or withdrew from Cubra (amounts encrypted). Neither the "Who can see what" table nor "What can other people see?" says so.
`site/Landing.tsx:406-407` and `:470`. Fix: add the row "That your wallet deposited or withdrew | Everyone | The amounts are encrypted" and the same fact to the answer.

**M8. `/market/...`, all widths: the new look stops at the card (judgement).** The card shows an engraved plate that glitches open; the page it opens has a 64px line icon and the older tile field. No plate, no unseal.
`routes/Market.tsx:67` and `:230-234`, `styles/system.css:264-265`. Fix: put the market's own card plate (`marketArtSrc`, same variant) on the right of the "pool is sealed" panel as an `.fx-plate`, in place of the tile canvas.

**M9. `/markets`, all widths: the default view looks repetitive (judgement on measured counts).** Among the first 24 cards, crypto and economy plates show 2 to 3 times each, and later rows are runs of near-identical questions: Ornn H100/H200 price bands, Ethereum above $1,500, $1,600, $1,700.
`routes/Markets.tsx:22-32`. Fix: in `featured`, take one market per source event before a second from the same event (group by event, or by the question with its numbers removed).

## Minor

- **m1. `/`, 1024 to 1920:** the "Your side" caption rule runs across the ring and into the eclipse. `site/site.css:104-105`. Fix: `.s-stage-l{width:min(14%,180px)}`.
- **m2. `/`, 400:** the two hero captions are bottom-aligned, so their rules sit 22px apart (tops 1010 and 988). `site/site.css:107`. Fix: align by top, or shorten to "Sealed on your device".
- **m3. `/`, up to 820:** "On the left... On the right" describes cards that are stacked there. `site/Landing.tsx:123`. Fix: "First, how a public order book shows a large bet. Then, what Cubra puts on chain."
- **m4. `/`, all:** "Four steps, sealed the whole way", but step 1 says the shield amount is public. `site/Landing.tsx:290`. Fix: "sealed once you're in."
- **m5. `/`, all:** the urns and the key each appear twice (exhibits, then the Cubra card and step 4), which weakens them. `site/Landing.tsx:155` and `:276`. Fix: use the envelope or a ciphertext panel in the card, and a new plate for Claim.
- **m6. `/`, 1440:** the page is 12,205px tall against Gloam's 8,843px, with 256px of empty space between dark sections. `site/site.css:59`. Fix: `.s-sec` padding 96px; consider moving the who-sees-what table to Verify.
- **m7. `/token`, all:** "What a token won't do" makes promises about a token that does not exist, and "it will be on this page first" is a commitment. The brief was nothing invented. `site/TokenPage.tsx:25` and `:43-49`. Fix: remove the column and that clause unless the founder approves them.
- **m8. `/token`, all:** "Back to app" is wrong for a visitor who came from the landing. `site/TokenPage.tsx:29`. Fix: "Open markets".
- **m9. `/market/...`, all:** the disabled "Max" is 2.89:1 at 12px. WCAG exempts disabled controls, but this one also needs to explain itself. `styles/app.css:199`. Fix: `color:var(--steel)`.
- **m10. `/brand`, all:** the imagery text shows visitors a repository path, "(app/scripts/engrave)", and the files text says "under brand/cubra". `site/BrandPage.tsx:294`. Fix: drop the paths.
- **m11. `/`, `/token`, `/brand`, desktop:** footer links are 22px tall with 10px gaps, and plate download links are 14px. `site/site.css:283-285` and `:355`. Fix: `padding-block:4px` or more.
- **m12. `/markets`, all:** some questions carry raw dates, "Will Java United FC win on 2026-12-26?". Rendered by `components/MarketCard.tsx:48`. Fix: format ISO dates for display as "26 Dec 2026".
- **m13. Assets:** five plates are over the 150 KB (150,000 byte) limit in DESIGN_V2: coin-sealed 189.5, lock-sealed 166.4, eye-sealed 156.8, veil 151.8, urns-sealed 151.2 KB. `app/scripts/engrave/post.py`. Fix: lower the WebP quality of the sealed twins.

## Measured and fine

- No horizontal overflow at 320, 400, 768, 1440 and 1920 on all five pages. No console errors, failed requests, broken images or third-party requests during load and scroll.
- Contrast, computed on CSS background colours: `.dim` 5.11:1 on Midnight and 3.93:1 on Frost (large text, needs 3:1). No other failures except m9. Text over images is not covered by that number; see M1.
- Focus: visible outline on every stop reached in the first 22 tabs of each page (card links draw it on the card, search on its box), in reading order. Escape closes the mobile menu and focus stays on its button.
- Hover on a market card opens the plate in jumps and leaves it sharp. Reduced motion shows plates sharp, with no running animations on the landing.
- Markets with 2,394 entries, this machine, unthrottled: Show more 131 ms, sorts 63 to 79 ms, typing "bitcoin" 178 ms (43 results). Clear empty state.
- No em dashes in the visible text at 1440, and no Phase 2 wording found. Launch app is a gold pill at the right end; Design and Token are in the nav.

## Verdict

The landing at 1440 is close to Proto in imagery: the figure, envelope and eye are distinctive and on brand. It is less disciplined: longer, more cards, and repeated plates. Section rhythm and the demo sheet are near Gloam, but the copy is not yet as careful. Tablet and touch are behind desktop, and the market page still looks like the earlier version. Fix M1 to M7 before showing it widely.
