# Cubra design v2: landing page, brand page, markets page

> Dec 25, 2026. Founder brief (their words, via the Kazzysax session): "I have a problem with Cubra branding and page, look at GLOAM page and see how structured their page is, sections and so on. I need so for Cubra… deploy a design agent and then a critic agent and refine it to be standard looking like gloam. You didn't even add our designs page… https://www.useproto.xyz/, reference this for the landing page, I love how the images and privacy looks, add lots of privacy representing images, blurs and so on, basically we need a landing page which leads into launch app. Make it neat, draw from proto landing page. Then for markets page draw inspo from Monroe.markets, not liquid stuff, but I want to see glitching effects/blurred effect and market images."

## Process (founder asked for this)
1. **Design agent** (the frontend agent) builds it, section by section, with screenshots.
2. **Critic agent** (the UI critic) reviews against review/ui/QUALITY_BAR.md and against Gloam, writes review/ui/CRITIQUE-02.md with ranked findings.
3. The design agent fixes. Repeat once more. The critic signs off, or lists what's left.

## References
- **Gloam** (https://www.gloam.trade, reachable): a full-page screenshot is at `/tmp/claude-0/s/556724460679/scratchpad/refs/gloam-full.png`; look at it (crop with Python PIL if the image is too tall). Its section order, from a text read: announcement bar; hero with "Open app"; partner row ("Live with …"); public versus sealed comparison; wallet check; interactive "what you see / what the public sees" demo; comparison table; use-case cards; payroll; developer section; proofs; trust; newsletter and footer, with an engraved-style closing image. It also has a /brand page. Take the **structure and rhythm**: one idea per section, a visual for each, generous spacing, a consistent grid, a clear single call to action.
- **Proto** (https://www.useproto.xyz, seen rendered on Dec 25): near-black page, one-line centred headline, huge sharp engraved objects bleeding off alternate edges with a ruled caption, two-tone heads, one visual per section, and a light closing sheet with an inverted engraving.
- **Monroe.markets** does not answer from here (the address has no reachable host). We work from the founder's words: glitch and blur effects, market images, nothing liquid.
- Nothing is copied from any of them: the structure and mood are references, the art and copy are ours.
- Our brand: brand/BRAND.md and brand/cubra/ (logo, field, motion, socials, photo, fonts). Palette "Midnight", open fonts only (Figtree, Geist Mono). The eclipse mark stays.

## Deliverables

### 1. Landing page at `/`, leading into the app at `/markets`
Sections, in order (each with a visual; delete any you can't fill honestly):
1. Announcement bar (testnet, private beta, link to Verify).
2. Nav: logo, How it works, Verify, Brand, a gold **Launch app** button.
3. Hero: "Predict in private." one line of support copy, Launch app + How it works, over a strip of three privacy images (see Imagery).
4. Ecosystem row: "Built with" Zama, BNB Chain, OpenZeppelin (text or simple marks, no endorsement claims; "not affiliated" in the footer, as now).
5. Public versus sealed: the same market side by side. Left, what a normal market shows (whale bet, 77% jump, wallet). Right, what Cubra shows (sealed chips, blurred numbers). 
6. Interactive demo: "What you see / what the public sees" toggle on a bet. The public view shows redacted bars and blurred values.
7. How it works in 4 steps: shield, bet sealed, settle on encrypted data, claim. One small visual each.
8. Markets preview: three live-looking cards using the new market card with images and the glitch/blur effect, then "Open all markets".
9. Verify it yourself: "Nothing is public" with the three checks and a link to the Verify page.
10. Who can see what: a compact version of the table in docs/CONFIDENTIALITY.md §3.
11. FAQ (6 to 8 questions, honest).
12. Closing call to action: Launch app.
13. Footer: links (Markets, Verify, Who can see what, Brand), repo link placeholder, "Not affiliated…", testnet note, a decorative closing image.

**Hard rule:** Phase 2 (private profile, deposit and withdrawal rounds) is hidden until the founder's reveal. Nothing on the landing page, the brand page or the markets page may mention it. `node scripts/check-phase2-off.mjs` must pass on the testnet build, and add the landing copy to its marker list if needed. No fake numbers: no TVL, no user counts, no price charts. Demo content is labelled demo.

### 2. Brand page at `/brand` (the "designs page" the founder asked for earlier and never got)
Like Gloam's /brand: logo (mark, wordmark, lockups, clear space, minimum size, do and don't), colours with hex and usage, type (Figtree, Geist Mono) with samples, imagery (field, eclipse, the new privacy images), motion, voice (sentence case, no em dashes), and downloads of the logo files. Source assets are in brand/cubra/; copy what's needed into app/public/brand/ (SVG/PNG only, no paid fonts). Link it from the nav and footer. The existing brand kit artifact (7bd1f3ae-7931-483c-92d6-862fd31ade5c) is the earlier version of this; keep it consistent.

### 3. Markets page v3
Keep the v2 structure (segmented tabs, category row, Yes/No buttons, Sealed chip, no percentages). Add:
- **Market images:** each card has a wide image header (about 16:9), not just the 46 px logo tile. The image is blurred under a frosted layer and sharpens on hover or focus, which says "sealed, then yours".
- **Glitch and blur effects:** a subtle scanline and RGB-split glitch on hover for the Sealed chip and the numbers area; a redaction-bar shimmer; a blur-to-sharp reveal when a card enters the viewport. All of it off under `prefers-reduced-motion`, no layout shift, 60 fps, nothing that flashes more than 3 times a second.
- **Image source:** local files only, under app/public/markets/. For imported markets the importer (services) downloads the market's image once at curation time, from the data source, into that folder; the app never loads a third-party image URL. For demo and community markets, generate original category art (SVG or CSS: abstract privacy imagery in brand colours, one per category, with variants) so nothing is borrowed.
- Keep: no percentages or prices, "Hide my side" on by default, Yes/No open the ticket with that side picked.

## v3, as built (Dec 25, evening)
The founder asked for a crisper page, closer to the references and on our brand layout.
- **Engraved plates.** `app/scripts/engrave/`: `scenes.mjs` (original 3D scenes), `render.mjs` (draws them as line engravings in headless Chromium), `post.py` (packs WebP and makes each plate's **sealed twin**: sliced, pixelated, redacted). Eight landing plates and a moon in `public/art`, 27 category plates in `public/markets`.
- **Sealed to sharp.** `.fx-plate` shows the sealed twin at rest; hover or focus breaks it up in three jumps and leaves the sharp plate (on touch, once in view). Reduced motion shows the sharp plate.
- **Landing.** Hero: a snow globe (founder's idea: it stands for predictions) on the brand's stepped blocks, a sealed block with a keyhole inside and pixel snow. The vector mark is laid over it, so our ring is the edge of the glass and the star is the light of the scene (founder): vector points with a hot core, beams and a slow halo, and gold light on the engraving that falls off with distance. The globe glitches between sealed and sharp. Then exhibits (envelope, urns, key), public versus sealed, the demo on a Frost sheet, steps, markets, the eye for Verify, who sees what, FAQ, and a Frost closing sheet with the footer in it.
- **Frost sheets** (`.s-paper`) turn the palette over and start and end with the brand's stepped blocks.
- **Markets.** The sealed eye in the header, category plates on cards, Featured order (categories take turns), 24 cards a page.
- **Imported markets.** The founder asked for simple markets, 50 per category, with their pictures. The demo loads `src/demo/imported.json` on first use (packed by `sync-curated.mjs` from the services import), and each picture ships as a local copy with a sealed twin (`public/markets/src-*`, made by `scripts/engrave/pictures.py`). **Open:** the pictures come from a third party and the right to show them in public is not confirmed; confirm it or remove `src-*` (cards fall back to our own plates) before a public launch.

To redraw: `NODE_PATH=$(npm root -g) node scripts/engrave/render.mjs <dir> [name...]`, then `python3 -I scripts/engrave/post.py <dir> public [name...]`.

## Imagery for the privacy theme (first version, replaced by v3 above)
There's no image generator here. Build original art as SVG and CSS, in brand colours, and reuse brand/cubra/field and the eclipse: frosted-glass panes, blurred orbs and gradients, redaction bars, ciphertext glyph streams (hex rain, dimmed), keyhole and eclipse motifs, noise grain, engraved-style line art (contour lines, fine hatching) for the hero strip and the footer. Make 8 to 12 reusable pieces, put them in app/public/art/, and list them on the brand page. Each under 150 KB.

## Quality
- review/ui/QUALITY_BAR.md (update it for the founder's choices: tabs, padlock on Sealed, 3-column cards, glitch effects): WCAG AA, keyboard and focus states, `prefers-reduced-motion`, works at 400 px, fast first load (the landing page must not pull the Zama SDK or wagmi; lazy-load the app).
- Sentence case, no em dashes in UI copy, open fonts only.
- The landing page is a route in the same Vite app (the Vercel deploy builds `build:demo`; keep `vercel.json` rewrites working, and make `/`, `/brand` and `/markets` all load directly).
- All e2e runs stay green (update selectors: the app moves from `/` to `/markets`). Phase 1 UI e2e, Phase 2 e2e off and on, the local-chain runs, the flag-off check.
- Screenshots at 1440 and 400 for every section into app/screenshots/ (git-ignored).
