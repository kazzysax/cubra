# Critique 02: Cubra design v2

> By the UI critic, 25 Dec 2026. Scope: the landing, `/brand` (Design), `/token` and `/markets`. I compared them with the Gloam reference and the founder's asks, and checked them against `QUALITY_BAR.md` (now v2, see its Section 14).
> Evidence:
> - the 45 shots in `app/screenshots/design-v2/`;
> - my own runs of a demo build and a testnet build. Both were built outside the repo and previewed on 127.0.0.1:4179, with Chromium 1440 and 400 px, normal and reduced motion;
> - files in `review/ui/critique-02/` (the art rendered sharp, plus the audit scripts in `tools/`).
>
> I did not edit `app/`.

## Verdict

**The structure is right, and v2 is a big step up.** It already has:
- the announcement bar;
- a clean nav with Design and Token, and the single gold "Launch app" pill at the far right;
- a section order that follows Gloam's arc (hero, proof row, the problem, an interactive demo, how it works, product, verify, a table, FAQ, closing, footer);
- honest copy and a careful Token page.

**The checks are clean.** There is no AA contrast failure once the reveals settle, no horizontal scroll at 400 px, no console errors, and no third-party requests. The Phase 2 check passes on the testnet build, and there are no em dashes.

**The weak spot is the imagery, which is the founder's first ask.**
- Every art piece is shown through 12 px of blur plus frost, so the landing's "privacy imagery" reads as grey smudges. Sharp, the art is good (`critique-02/art-sharp.png`); as shown, it looks like images that failed to load.
- The market images are Polymarket's photos and logos.
- One art piece is the matrix-rain cliché the bar bans.

Fix the imagery and v2 reaches the Gloam level.

## Top issues (do these first)

1. **B1.** Replace the Polymarket photos on cards and the landing with original category art.
2. **M1.** Show the art sharp at rest. Use frost as a partial pane, not a full 12 px blur. Show it fully sharp on the Design page.
3. **M2 and M4.** Give every section a meaningful visual, and break up the left-aligned, half-empty layout:
   - recaption or drop the hero strip;
   - use `redacted.svg`, the best piece, which the landing never shows;
   - centre the statement sections.
4. **M5 and M8.**
   - Redraw `cipher-rain.svg` as static ciphertext handles.
   - In "What the public sees", show handles or dots instead of blurred real values.
5. **M7.** Remove "Repository link coming soon" from the footer of a site whose message is "Verify it yourself".

---

## Blocker

### B1. Market images are Polymarket's photos and logos (landing markets section, /markets)
- **Source:** `scripts/pm-images.py` crops "the curated Polymarket images" into `public/markets/pm-*.webp`. 8 of 13 cards and all 3 landing cards use them.
- **What they show:** a film poster (The Hunger Games), NFL and College Football Playoff marks, the Bitcoin logo, and a photo of a real person (on the Fed card).
- **Rule broken:** QUALITY_BAR Section 12 ("The Polymarket name, logo, colours or images on imported markets"). These are also someone else's images, with no licence to republish.
- **Look:** in the grid, bright saturated photos sit next to near-black art cards, so the page has two image systems.
- **Fix:**
  - Use the 27 original pieces already in `public/markets/art-<category>-<n>.svg` for every card. Pick by category plus a stable hash of the market id, so neighbours differ.
  - Keep the small-print "Data from Polymarket. Not affiliated." line; it is attribution.
  - If the founder wants photos, use licensed ones (for example, from an image library with a commercial licence) and record the licence per file.
  - Delete `pm-*.webp` from `public/` so they don't ship.

## Major

### M1. The privacy imagery is unreadable at rest (landing hero strip, How it works, Design imagery grid, card headers)
- **Cause:** `.fx-frost>img{filter:blur(12px)}` plus a 42% frost layer turns every piece into a smudge.
- **Where it shows:**
  - The hero strip, "Frosted panes", "The eclipse" and "The keyhole", looks like three empty grey boxes.
  - The four How it works images are near-black.
  - On the Design page all 11 pieces are blurred, on the one page whose job is to show them.
- **Why touch matters:** touch users never hover, so they never see the art.
- **Fix:**
  - **Site pages:** render art sharp at rest. Express "sealed" with a partial frost pane, a hard-edged frosted rectangle over about half the image (`backdrop-filter: blur(10px)` on an overlay with a 1 px `--line-2` edge). The viewer sees the sharp shape and the sealed part together.
  - **Cards:** blur 6 px (not 12) at rest.
  - **Design page:** no frost at all.
  - Spec in QUALITY_BAR 14.3 to 14.5.

### M2. The hero strip is a moodboard, not an idea (landing, under the hero)
- **Problem:** three equal 270 px tiles captioned with art names ("Frosted panes", "The eclipse", "The keyhole") follow a hero that already has an image. They say nothing to the user, double the height before the first message, and at 400 px become three thumbnails.
- **Gloam's version:** this slot holds one quiet proof row.
- **Fix, either:**
  - drop the strip and move the "Built with" row up; or
  - keep three tiles, show them sharp (M1), and caption each with a fact: "Your stake: sealed in your browser", "The pools: never shown", "Your key: only yours". Make them 200 px tall, and a horizontal scroller at 400 px.

### M3. "Built with" logos look like placeholders (landing)
- **Problem:** the "Z", "B" and "O" letter monograms in boxes read as missing logos. At 400 px the row becomes a centred column beside a left label, which is misaligned.
- **Fix:**
  - Use the plain names in Figtree 500, Fog, with no boxes. Use official monochrome marks only if their brand terms allow it.
  - At 400 px, put the label on its own line and the three names in one wrapping row, left aligned.

### M4. Section rhythm: half-empty rows and sections without a visual (landing)
- **Problem 1, layout:** "Four steps", "Yes or no", "Plainly, row by row" and "Try it" all start with a left-aligned head beside an empty right half, separated by gaps of about 200 px. Gloam alternates centred statements with split rows.
- **Problem 2, visuals:** the founder asked for a visual per section. The demo, Verify, Who can see what and FAQ have none, and `redacted.svg`, the strongest redaction piece, is not used on the landing at all.
- **Fix:**
  - Centre "On a public market, every bet is a signal." and the closing CTA.
  - Split rows with art on the right:
    - Verify: engraved contours, or `hero-engraved.svg` cropped;
    - Who can see what: `keyhole.svg` beside the intro;
    - Public versus sealed: put `redacted.svg` as the well inside the "On Cubra" card.
  - Section padding: 128 px desktop and 80 px mobile, consistently.

### M5. `cipher-rain.svg` is matrix code rain (How it works step 3, Design imagery)
- **Problem:** falling glyph columns are a Section 12 cliché, and the bar names it.
- **Fix:** redraw it as a static field of ciphertext handles: rows of `0x5e1a…9c0f` in Geist Mono at three opacities (8, 16 and 30%), one in ice. This is how Cubra really shows sealed data, so it is original and true.

### M6. Category art disappears on cards (/markets, native and community markets)
- **Problem:** the art's line work sits at about 10 to 15% opacity. Under blur and frost it vanishes, so the ETH, Lakers, jobs, chess and comet cards show a dark empty header next to bright photos. Sharp versions: `critique-02/market-art-sharp.png`.
- **Fix:**
  - Raise line opacity to 35 to 45%.
  - Give each category one accent from the brand: ice for crypto and tech, gold only as a single small point, steel for the rest.
  - Blur 4 to 6 px on art cards.
  - With B1 this becomes the one image system.

### M7. The footer says "Repository link coming soon" (every site page)
- **Problem:** a placeholder on a site whose promise is "Verify it yourself", and it is the only Source item.
- **Fix:** link the repository, or hide the Source column until it exists. Add a "Contracts" link to `/verify`.

### M8. "What the public sees" blurs real values (landing demo and the "On Cubra" card)
- **Problem:** `Blurred` renders the real "Yes", "250.00" and "1,240.00" (and "480,000") under `filter: blur(6px)`. This has two faults:
  - It says "your value is here, just fuzzy", which is not what the chain holds.
  - It contradicts the brand's own rule: ice for a hidden amount or a ciphertext handle, Geist Mono for ciphertext.
- **Fix:** show what the public really sees:
  - a ciphertext handle in Geist Mono ice (`0x8f3a…c21d`) with a "Sealed" chip;
  - for pools, the redaction bar.
  - Keep blur for imagery.

### M9. The /markets hero repeats the landing and pushes markets down (app, /markets)
- **Problem:** "Predict in private." with the field and the eclipse takes about 340 px before the first market. The user who pressed "Launch app" has already read it.
- **Fix:** a slim header of about 160 px: "Markets" (display-l), the three privacy chips, the eclipse at 120 px on the right, and no field. The first row of cards should sit above the fold at 1440 × 900.

## Minor

- **m1. FAQ focus ring (landing).** `summary` shows the browser default (1 px auto) instead of the 2 px Frost ring. Fix: `.faq summary:focus-visible{outline:2px solid var(--frost);outline-offset:2px}`.
- **m2. Footer link hit area (400 px).** Footer links are 22 px tall, below the 44 px touch target. Fix: `padding-block: 11px` on footer links, and on the announcement "Verify it yourself" (19 px).
- **m3. Hero widow (400 px).** The hero paragraph ends on a lone "it.". Fix: `text-wrap: pretty` on paragraphs and `balance` on headings, site-wide.
- **m4. Reveal leaves blank slots (/markets cards).**
  - **Problem:** cards stay at opacity 0 and blur 10 px until 8% is in view. On a quick scroll, my audit caught cards mid-fade, which my contrast audit read as ratios of 1.2 to 4.1. They pass once settled.
  - **Fix:** in the app, use `rootMargin: '0px 0px 20% 0px'`, 400 ms and no translate, and don't re-run the reveal after a filter change.
- **m5. The "On Cubra" card floats (landing, public versus sealed).** Two small Sealed chips sit centred in an empty well. Fix: mirror the left card row for row, so the comparison reads across: the well becomes the redacted art, then "0x9c41…e07a placed a bet", then "Side, stake: Sealed".
- **m6. Closing CTA art (landing).** The blurred orbs read as a generic gradient blob. Fix: use a crop of the engraved eclipse with the gold star, which repeats the footer motif instead of a new one.
- **m7. Shimmer runs forever on every card.** On every Pool bar, `fx-shimmer` runs infinitely across 13 cards, and background-position repaints. Fix: pause off-screen (an IntersectionObserver toggling `animation-play-state`) or move the sheen to a transformed pseudo-element.
- **m8. Shipped screenshots show broken cards.** `markets-full-1440.png` shows two blank cards (hurricane, Georgia). These are lazy images not painted in the full-page capture; real scrolling paints them (`critique-02/markets-row3-scrolled.png`). Fix: scroll the page in `scripts/shots-site.mjs` before `fullPage`, or force eager loading during capture.
- **m9. The illustration card.** "77%", the line chart and "$480,000" are the only odds and chart on the site, and they are labelled Illustration. That is allowed (QUALITY_BAR 12, v2). Keep the label at 12 px or more, and keep the card the only exception.

## Keep as is

- **Nav and announcement bar.**
  - The gold Launch pill at the far right is the only gold on site pages.
  - The current page sits on Step 2.
  - The mobile menu has `aria-expanded`, Esc closes it, and focus returns to the button.
  - There is a skip link.
- **Token page.** "Token details to be announced.", the "Not a launched token" badge, and no supply, price, address, date or allocation. Its claims match the rest of the site: pools are never revealed.
- **Who can see what table and the FAQ.** They are plain and honest, including "That your wallet bet in a market: Everyone" and "Shield and unshield amounts: Everyone".
- **Design page.**
  - The structure (logo, colour, type, imagery, motion, voice, files) is better than most brand pages.
  - Do and don't lists.
  - The live glitch row.
- **The glitch effect.**
  - One 700 ms run per hover, with a 1.5 px split.
  - It passes the 3-flashes rule and is off under reduced motion.
- **Market cards.** Tinted Yes and No in words, padlock Sealed chip, a single stretched link, a 3-column grid.

## Checks run

| Check | Result |
|---|---|
| Contrast, AA | Pass on `/`, `/markets`, `/brand` and `/token`, 1440 and 400, once reveals settle and under reduced motion. Failures appear only mid-fade (m4). |
| Horizontal scroll at 400 px | None on `/`, `/markets`, `/brand`, `/token`, `/verify`, `/market/0`, `/portfolio` or `/money`. |
| Keyboard | Logical tab order on the landing; 2 px Frost rings everywhere except the FAQ (m1). The mobile menu passes. |
| Reduced motion | Reveal, glitch and shimmer are off; images stay frosted and sharpen instantly on hover. |
| Console errors and warnings | None (demo mode, all routes above). |
| Third-party requests | None. Every request went to 127.0.0.1. |
| "Phase 2" | `check-phase2-off.mjs` on a testnet build: "PASS: 36 files, no Phase 2 markers". The page text has no "Phase 2" and no private deposits. |
| Copy | No em or en dashes in the page text or in the landing, Design and Token bundles. No title case found. Sentence case throughout. |
| Invented numbers | None outside the labelled Illustration and Demo cards. The Token page has no token facts. |
| Art weight | 11 pieces from 1.6 to 64 KB, all under 150 KB. |

---

## Second pass (25 Dec 2026, after "Design v2, fix round 1")

I rebuilt from the current `app/` (demo and testnet builds in my scratchpad, preview on 127.0.0.1:4179) and re-reviewed at 1440 and 400 px, normal and reduced motion, plus touch emulation. Evidence is in `critique-02/pass2-*.png`.

### First-pass items

| Item | Status | What I saw |
|---|---|---|
| B1 Polymarket images | **Fixed** | No `pm-*` files in `public/markets/` or in the build. Every card uses Cubra category art. The small-print attribution stays. |
| M1 Art unreadable at rest | **Fixed** | Site art is sharp with a partial frost pane. The Design page shows every piece sharp. Cards blur 3 px at rest and are sharp on touch once in view (checked: `blur(0px)` with `hover: none`). |
| M2 Hero strip | **Fixed** | Fact captions ("Your stake: Sealed in your browser"), 200 px tall, a snap scroller at 400 px. |
| M3 Built with | **Fixed** | Plain names, no letter boxes; the label sits on its own line at 400 px. |
| M4 Rhythm and visuals | **Fixed** | Split and centred heads alternate. Every section now has a visual: redacted well, contours, keyhole, ciphertext handles, eclipse. |
| M5 Matrix rain | **Fixed** | `cipher-handles.svg` shows static handles, one in ice. |
| M6 Category art vanishes | **Fixed** | The line art reads at card size. Variety is still low (S5). |
| M7 Footer placeholder | **Fixed** | "Contracts" links to /verify, with an honest note. |
| M8 Blurred real values | **Fixed** | The public view and the "On Cubra" card show ice mono handles; no `.fx-blurnum` is left. |
| M9 /markets hero | **Fixed** | A slim header of about 160 px, and the first card row is above the fold at 1440 × 900. |
| Minors m1 to m8 | **Fixed** | FAQ ring is 2 px Frost; footer targets are 44 px; `text-wrap` is set; the app reveal is 400 ms; the shimmer pauses off screen; screenshots are regenerated. |

### Deviation: 3 px card blur instead of 6 px

**Confirmed.** At 6 px the 1.7 px line art smudged, and 3 px keeps a visible step from rest to sharp. QUALITY_BAR 14.3 now says 3 px (2 to 4 px allowed) and that cards are sharp on touch once in view.

### Re-run checks (all pass)
- **Contrast:** AA on 6 routes at both widths once settled, and under reduced motion. The only hit was the third hero-strip tile at 400 px, which sits off screen inside the snap scroller and has not been revealed yet. That is expected, not a failure.
- **Layout:** no horizontal scroll, desktop or touch.
- **Console and network:** no console errors, no third-party requests.
- **Phase 2:** `check-phase2-off` PASS on the testnet build (36 files).
- **Art weight:** every piece is 64 KB or less.

### Remaining findings

**Major**
- **S1. The closing CTA art covers its headline at 400 px** (landing, "Your position, covered.").
  - **Problem:** the eclipse's gold star lands on the "c" of "covered." and the ring cuts through the headline (`pass2-closing-400.png`). It looks like a bug, it is the last thing before "Launch app", and it breaks 14.5 ("never behind body text"). At 1440 the star clears the text.
  - **Fix:** below 640 px, anchor the eclipse to the bottom-right corner at about 220 px, with the star at least 24 px from any text. Or put the copy above the art and crop the art to the lower half of the card.

**Minor**
- **S2. The frost pane is the same device on every image.** It is a vertical hairline at about 50% on nine pieces, so it reads as a template. Vary it: a left or right pane, a top band, widths from 35 to 60%, and no pane at all on one or two pieces (the keyhole, the eclipse).
- **S3. How it works step 1 stacks four frosted panes** (`panes.svg`), against 14.5's limit of two. Use `hero-glass.svg` (two panes) or redraw it with two.
- **S4. Two eclipses back to back.** The closing card and the footer both show the eclipse with its gold star, about 300 px apart. My first-pass m6 caused this. Keep the eclipse in the closing card, and make the footer art the rings and contour lines only, without the star.
- **S5. The /markets grid is one grey-blue haze.** The art reads now, but 13 cards in the same steel tone look like a wall. Push each category's accent:
  - ice for crypto and tech at about 60%;
  - a faint warm tint only on culture;
  - make sure neighbouring cards never share a composition (the sports track sits on Georgia and Lakers in nearby rows).
- **S6. The Verify section is unbalanced** (landing, 1440 px). The left column (text, button, contours art) runs about 140 px past the right column's three checks, which leaves a void. Put the contours art across the full width under both columns, or stretch the checks to the art's height.

### Against the founder's bar

- **Structure:** now Gloam-standard. It has the announcement bar, a clean nav with the single gold Launch pill, a hero with one clear action, a proof row, a centred problem statement with a side-by-side contrast, the interactive demo, the steps, the product, verify, the honest table, the FAQ, the closing CTA and a full footer.
- **Privacy imagery:** frost, redaction, engraved line work and ciphertext handles are in every section and read clearly at rest. This is the strongest change since the first pass.
- **Path to the app:** the landing leads into "Launch app" from the nav, the hero and the closing card.
- **What still reads as generic:** only the repeated frost-pane split (S2) and the markets grey wall (S5). Nothing reads as cheap except S1 on mobile.

### Verdict

**One more short round, then ship.** The list:
1. **S1 (required):** closing CTA art clear of the headline below 640 px.
2. **S2 to S4 (cheap, recommended):** vary the frost panes, use two panes on step 1, drop the star from the footer eclipse.
3. **S5 and S6 (optional polish):** if time allows.

S1 needs no third critic pass. The design agent can confirm it with a 400 px screenshot of the closing card. Everything else from CRITIQUE-02 is closed.
