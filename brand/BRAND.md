# Cubra brand guide

> Status: **logo chosen (v2), palette chosen: C · Midnight.** Nothing here has been published or posted.
> Brand kit page: `brand/cubra/index.html`. Logo rebuild and the four palette options as they were shown: `brand/cubra/options.html`.

**Cubra** is the new name (formerly Veilcast). A private prediction market on BNB Chain built with Zama FHE: stakes, balances, payouts and pool sizes stay encrypted, and a bettor's side stays hidden unless they choose to show it.

On the name: *cubrir* is Spanish for "to cover", and *cubra* is one of its forms ("cover it"). That is a suggested story, not a confirmed meaning from the founder: the moon covers the sun, Cubra covers your position. Before launch, check trademark and domain availability for "Cubra", and that it isn't misread as "Cobra" in the places it will be said aloud.

## Logo (chosen, v2)

The founder's eclipse-and-star mark, rebuilt as vector geometry in `brand/cubra/logo/` (generator: `brand/cubra/_build/logo.py`). Angles are measured counter-clockwise from 3 o'clock; R is the ring's outer radius.

- **One circle.** The outer edge of the whole ring is a single true circle of radius R, so the mark always reads as round. (v1 built the bright side from a second, offset circle, which made the outline look slightly off-round. Fixed in v2.)
- **Two gaps**, each 18° wide, centred at 150° and 284°. They split the ring into two strokes.
- **Bright stroke** (293° → 141°, through 0°): grows inward from the circle to 0.13 R at its middle (37°) and eases down to 0.009 R at each gap.
- **Thin stroke** (159° → 275°): a hairline that swells to 0.03 R at its middle (217°) and thins to the same 0.009 R ends.
- **Ends:** every stroke end is a round cap. The tips are fine but blunt, never sharp points. Width along each stroke is `w(t) = w_end + (w_max − w_end) · cos(πt/2)^p`, t = −1…1, with p = 1.4 for the bright stroke and 1.0 for the thin one: the profile measured on the supplied image.
- **Star:** centred on the circle at 45°. Eight arms: long arms 0.633 R on the axes, short arms 0.425 R on the diagonals. Each arm is split along its axis: light half counter-clockwise (`#FBCC0A` long, `#F8C52F` short), deep half clockwise (`#F39C08`, `#E7A619`). Flat single gold: `#F6B414`.
- **Small sizes** (32 px and below): `cubra-mark-small.svg` and `cubra-favicon.svg`. They have 24° gaps, heavier strokes (0.17 R and 0.07 R, ends 0.04 R) and broader, shorter arms.
- **Wordmark:** "Cubra" in Figtree Regular, +2% tracking, outlined. In the lockup the cap height is 0.34 of the mark box and the gap is 0.14 of it.
- **Colours of the mark:** frost `#EEF2FA` or white ring, gold star. One-colour versions (all white, all black) are for places that can't print two colours. Never recolour the ring or the star.
- **Files** (`brand/cubra/logo/`):
  - `cubra-mark.svg` (white ring, faceted star), `-flat`, `-on-black`, `-midnight`, `-small`;
  - `cubra-favicon.svg`, `cubra-app-icon.svg`;
  - `cubra-mark-mono-white.svg`, `cubra-mark-mono-black.svg`;
  - `cubra-lockup-{midnight,dark,light}[-transparent].svg`, `cubra-wordmark.svg`;
  - `cubra-mark-glow[-transparent].svg` (for banners and hero images only);
  - PNG exports at 1024 px (marks, app icon), 1638 px (lockups) and 64 px (favicon);
  - the supplied source image (`source-supplied-*.jpg`).

## Colour: Midnight (chosen)

Blue-black grounds that step up like the tiles in the field. Frost white for type and the ring. Star gold is the one warm thing on screen. Ice blue means sealed and nothing else; it sits opposite the gold, so the two never get mixed up.

| Name | Hex | Role |
|---|---|---|
| **Midnight** | `#05070D` | Page ground |
| Step 1 | `#0B1020` | Cards |
| Step 2 | `#11182D` | Raised surfaces |
| Step 3 | `#18213C` | Inputs, chips |
| Line | `#1E2945` | Hairlines, borders |
| Steel | `#8792AE` | Secondary text |
| **Frost** | `#EEF2FA` | Text, the logo ring |
| **Star gold** | `#F6B414` | The star, the main action, a win |
| Facet | `#F39C08` | Deep star facets, pressed gold |
| **Ice** | `#8EC5FF` | Sealed (encrypted) values only |
| Yes | `#3FD28B` | The Yes side, profit |
| No | `#F2615E` | The No side, loss |

**Contrast (WCAG 2.x), all pass AA:** Frost on Midnight 18.0:1 · Gold on Midnight 11.0:1 · Midnight text on Gold 11.0:1 · Ice on Step 1 10.4:1 · Yes on Step 1 9.7:1 · Steel on Step 1 6.1:1 · No on Step 1 6.0:1.

**Share of a typical screen:** Midnight about 58%, the steps about 21%, Frost about 12%. Gold, ice, Yes and No together stay under a tenth: a star, a button, a badge, a number. Never a background behind text.

- **Do:** use ice for a sealed dot, a Sealed badge, a hidden amount or a ciphertext handle. Make one gold pill the loudest thing on screen: the main action. Write Yes and No as words beside their green and red, so colour is never the only signal. Step surfaces up one tone at a time, like the field: Midnight, Step 1, Step 2, Step 3.
- **Don't:** use ice for links, charts or decoration. Fill panels or headlines with gold. Use green or red for anything but the two sides and profit or loss. Recolour the star or the ring.

## Type

Figtree (free, SIL Open Font License, close to Aeonik) for everything; Geist Mono for ciphertext, handles and numbers in tables only. Both are on Google Fonts.

## Assets (`brand/cubra/`)

| Folder | What |
|---|---|
| `index.html` | The brand kit page (logo, colour, type, field, photo, motion, voice, interface, socials, downloads) |
| `options.html` | The logo rebuild and the four palette options, with Midnight marked as chosen |
| `logo/` | All logo files above |
| `field/` | Stepped block field stills in Midnight: hero 1600×900, X header 1500×500, cover 1200×630, square 1200×1200 (all @2x) |
| `motion/` | `cubra-field-loop-1280x720.mp4`, a seamless 6-second loop of the field |
| `photo/` | The eclipse graded to Midnight: the rendered one (ours, use it for anything public) and the supplied reference photo (draft use only: its owner is unknown) |
| `socials/` | X header, X post, OG cover, avatar |
| `web/` | Compressed JPGs used by the kit page |
| `_build/` | The scripts that make all of the above (`logo.py`, `midnight.sh`, `grade.py`, `social.html`, `build_kit.py`, `build_page.py`) |

The older kits in `brand/v3/` (Umbra) and earlier are superseded. The stepped field and the voice rules carry over from v3 unchanged.

---

# Archive: Veilcast brand guide (v0.1, exploration)

> Superseded by the Cubra sections above. Kept for history; asset files below keep their old `veilcast-*` names.
> Its privacy wording is also out of date. Take privacy wording only from `docs/CONFIDENTIALITY.md`: sides are hidden by default (the bettor may choose to show theirs), and pool sizes are never revealed.

**Veilcast** = *veil* + *forecast*. A private prediction market on BNB Chain built with Zama FHE: your side, size and payout stay encrypted, and pool totals are revealed only after the market resolves.

---

## 1. Recommendation

**Choose 01 Eclipse as the logo. Keep the Veil Line chart as a supporting graphic.**

- Eclipse is the most ownable silhouette, the clearest at 16–32 px, and it tells the confidentiality story in one image: *the outcome exists, but it is veiled until resolution.*
- It animates naturally: the veil lifts and ciphertext sits behind it (see `motion/`).
- The Veil Line idea (a forecast line that runs under a veil of ciphertext as a dashed projection) is our best *system graphic*. Use it in banners, charts and the market page, not as a second logo.

## 2. Logo concepts

All files are in `logos/<concept>/`. Each concept has:
- `*-lockup-on-dark.svg`, `*-lockup-on-light.svg`, `*-lockup-on-lemon.svg` (mark + wordmark)
- `*-mark-lemon.svg`, `*-mark-ink.svg`, `*-mark-paper.svg` (mark only, single colour)
- `*-app-icon.svg` (Lemon tile + Ink mark) and `*-favicon.svg` (bold cut for ≤32 px)
- `png/` exports: favicon 16/32 (+@2x), app icon 180/512, marks 512, lockups @2x

Wordmarks are outlined to paths, so the SVGs need no fonts. Mark geometry is hand-written on a 64×64 grid in `_build/marks.js`.

| # | Concept | Idea | Strengths | Risks |
|---|---|---|---|---|
| 01 | **Eclipse** *(recommended)* | An orb half behind a veil. The outline is what exists but stays sealed; the solid half is what is revealed. The wavy hem reads as fabric lifting. Lowercase Sora wordmark; the i's dot is Lemon (the "outcome"). | Ownable and avoids clichés. Best favicon. Built-in motion. | Abstract: "forecast" comes from the name. Can read as a moon or water level without the wordmark. |
| 02 | **Veil Line** | A forecast line that draws a V. The left arm is solid (the public question); the right arm becomes a dashed projection (private positions) and ends in a hollow outcome ring. Tracked Sora caps. | Says "prediction + privacy" literally. Great banner system on full Lemon. | Thin parts need the bold favicon cut. V/check shapes are common in fintech. |
| 03 | **Seal** | A sealed envelope: the flap draws the V and the wax seal is your position. Instrument Serif wordmark. | Instantly reads as "sealed = private". Editorial and trustworthy. | Reads as an email icon at small sizes. Serif is weaker below ~18 px. |
| 04 | **Cipher V** | A V of bits on a 5×5 grid, with encrypted noise around it; the vertex (the outcome) is a hollow cell. JetBrains Mono wordmark. | Engineered and FHE-native. Easy to animate as bits flipping. | Turns to texture at 16 px. Grid marks are common in crypto. |

## 3. Colour

| Name | Hex | Role |
|---|---|---|
| **Veil Lemon** | `#F5E14B` | Primary. Marks, highlights, primary buttons, key words |
| **Ink** | `#0F0E17` | Primary dark. Backgrounds; text on Lemon and Paper |
| Ink 800 | `#1B1A26` | Raised surfaces and cards on Ink |
| Ink 600 | `#2C2A3B` | Hairlines, borders, sealed placeholders |
| **Paper** | `#F7F5EE` | Primary light. Light backgrounds; text on Ink |
| Vellum | `#FBF4C2` | Lemon tint for light-mode highlights |
| Mist | `#A8A6B8` | Secondary text on dark |
| Graphite | `#55536A` | Secondary text on light |
| **Cipher Violet** | `#9D8FFF` | Accent on dark (links, focus rings, NO side in the UI) |
| Violet Deep | `#5B4BD6` | Accent on light |

**Why this yellow.** BNB Chain's gold is `#F0B90B` (hue ≈46°, orange-leaning), and Zama's yellow is roughly `#FFD208` (hue ≈49°, very saturated; approximate value). Veil Lemon `#F5E14B` is cooler (hue ≈53°) and lighter, so it reads as its own brand when it sits next to either partner, while staying a confident, premium yellow rather than a neon or cartoon one. Pairing it with an indigo-tinted Ink (not pure black) and a violet accent separates us further: neither partner uses violet, and violet is lemon's complement. When co-branding, use each partner's official assets and colours unchanged.

**Contrast (WCAG 2.x)**

| Text on background | Ratio | Grade | Use |
|---|---|---|---|
| Ink on Veil Lemon | 14.38:1 | AAA | Buttons, app icon, lemon banners |
| Veil Lemon on Ink | 14.38:1 | AAA | Highlights, mark, key words |
| Veil Lemon on Ink 800 | 12.89:1 | AAA | Ciphertext values in cards |
| Paper on Ink | 17.57:1 | AAA | Body and headings on dark |
| Mist on Ink | 8.04:1 | AAA | Secondary text on dark |
| Mist on Ink 800 | 7.21:1 | AAA | Secondary text in cards |
| Ink on Paper | 17.57:1 | AAA | Body and headings on light |
| Graphite on Paper | 6.80:1 | AA | Secondary text on light |
| Graphite on Veil Lemon | 5.56:1 | AA | Small print on lemon |
| Cipher Violet on Ink | 7.13:1 | AAA | Links and accent on dark |
| Violet Deep on Paper | 5.63:1 | AA | Links and accent on light |
| Veil Lemon on Paper | 1.22:1 | **Fail** | Never, for text or the mark |
| Paper on Veil Lemon | 1.22:1 | **Fail** | Never |

UI suggestion: show YES in Lemon and NO in Cipher Violet. They differ strongly in lightness as well as hue, so the pair stays distinguishable for colour-blind users, and it avoids the red/green "trading terminal" look.

## 4. Typography

All fonts are under the SIL Open Font License, installed from npm (`@fontsource/*`) and copied to `fonts/` (`fonts/fonts.css` declares them).

| Typeface | Weights | Job |
|---|---|---|
| **Sora** | 600, 700 | Display: wordmark, headlines, key numbers. Tracking −2 to −3%. |
| **Inter** | 400, 500, 600 | UI and body copy. |
| **JetBrains Mono** | 400, 500 | Ciphertext, handles, addresses, labels and eyebrows. Encrypted values are always shown in mono and Lemon. |
| Instrument Serif | 400 | Seal concept only. |

## 5. Logo usage

- **Clear space:** half the mark's height on every side.
- **Minimum size:** lockup 96 px wide on screen; below that, use the mark alone. At 32 px and below, use the `*-favicon.svg` bold cut.
- **Only three colourways:** Lemon mark + Paper wordmark on Ink, all-Ink on Lemon, all-Ink on Paper. The mark is always one solid colour.
- **Don't:** put Lemon on white or Paper; stretch, squash or rotate; recolour (e.g. into BNB gold) or add gradients; place on busy or low-contrast images; add glow, shadow or outlines; rebuild the wordmark in another font; fuse our lockup with partner logos; redraw the veil or fill the ring.
- **Partner logos** (Zama, BNB Chain) go in a separate "Built with" row, using their official files and following their own guidelines.

## 6. Voice

Confident, calm, privacy-first. We sound like a careful engineer explaining something important, not a trader shouting.

- **Precise:** say exactly what is hidden, from whom, and until when. Follow `docs/CONFIDENTIALITY.md` word for word on "what is encrypted and who can decrypt it".
- **Calm:** no hype, no urgency, no price talk, no "alpha".
- **Honest:** name the limits before anyone else does (e.g. in Phase 1, *that* you bet is public; *what* you bet is not).

| Say | Avoid |
|---|---|
| Only you can see your bet. | Anonymous, untraceable betting |
| Your side and size are encrypted in your browser before they reach the chain. | Military-grade or unhackable encryption |
| Pool totals stay sealed until the market resolves. | Nobody can ever see anything |
| The oracle posts outcomes. It can't read positions. | "[Another market], but private" (implies affiliation) |
| Predict in private. | To the moon / 100× / don't miss out |

Taglines to test: **Predict in private.** · **The forecast is public. Your position isn't.** · **Only you can see your bet.**

## 7. Banners

In `banners/` (sources in `banners/src/*.html`). Files ending `@2x.png` are rendered at 2× for sharpness; the plain `.png` files are exact platform size.

| File | Size | Notes |
|---|---|---|
| `eclipse-x-header-1500x500` | 1500×500 | Text clear of the avatar (bottom-left) and of the strips cropped on mobile |
| `eclipse-x-post-1600x900` | 1600×900 | "Only you can see your bet." + an encrypted bet ticket (illustrative market) |
| `eclipse-cover-1200x630` | 1200×630 | HackQuest cover / Open Graph image |
| `veilline-x-header-1500x500` | 1500×500 | Lemon; the chart runs under the veil |
| `veilline-x-post-1600x900` | 1600×900 | "The forecast is public. Your position isn't." |
| `veilline-cover-1200x630` | 1200×630 | Lemon cover |

## 8. Motion

In `motion/`:
- `veilcast-reveal.html`: self-contained (fonts embedded), plays in any browser and loops every 4 s. The veil lifts, ciphertext resolves into the wordmark, and the i's dot lands. Renders: `veilcast-reveal-1080p.mp4` (one loop), `veilcast-reveal-1080p-x3.mp4` (12 s, for editing), `veilcast-reveal.gif` (800×450, ~0.45 MB), `veilcast-reveal-poster.jpg`.
- `ciphertext-to-result.html` + `-1080p.mp4` + `.gif`: the 8 s pitch moment. Bets arrive encrypted and update both pools, the oracle posts the outcome, only the pool totals are decrypted with a KMS proof, and your stake stays encrypted.
- `PITCH_STORYBOARD.md`: shot list for both pieces, a suggested 3-minute video structure, and the rules the animation must not break.

## 9. Rebuilding

```bash
cd brand
npm install          # opentype.js, @fontsource/*, playwright (Chromium)
npm run all          # logos → PNGs, banners → PNGs, motion HTML, brand board
# frames → video:
node _build/capture.js motion/veilcast-reveal.html /tmp/frames 30
ffmpeg -framerate 30 -i /tmp/frames/f%04d.png -c:v libx264 -pix_fmt yuv420p -crf 18 motion/veilcast-reveal-1080p.mp4
ffmpeg -framerate 30 -i /tmp/frames/f%04d.png -vf "fps=20,scale=800:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=48[p];[b][p]paletteuse=dither=bayer:bayer_scale=4" -loop 0 motion/veilcast-reveal.gif
```

## 10. Open items for the founder

1. Pick a concept (or a mix, e.g. the Eclipse mark with the Veil Line chart system).
2. Confirm Veil Lemon `#F5E14B`, or ask for a warmer variant.
3. Choose which banner set goes live first. Market text on the post card is a placeholder.
4. Before any co-branded asset ships, get the official Zama and BNB Chain logo files and usage rules.
5. Before public launch, run a trademark and domain check on "Veilcast". This exploration has not done one.
