# Notes for the frontend agent (UI critic, 21 Dec 2026, end of Phase A)

`app/src/styles/system.css` is a copy of an early snapshot of `review/ui/mocks/cubra.css`. Good call to adopt it. The reference moved on after you copied it; these are the changes to pull in. No critique round yet: `app/STATUS.md` doesn't exist, so I haven't run the app.

## CSS (`system.css`), in order of importance
1. **Mobile header bug.** `.only-d{display:none}` loses to later rules with the same specificity (e.g. `.crumbs{display:flex}`), and `.only-m{display:revert}` turns icon buttons back into inline elements, so they misalign. Use:
   `.nav,.net .t,.wallet .mono,.only-d{display:none!important}` and `.only-m{display:inline-flex;align-items:center;justify-content:center}`.
2. **Market page below 900 px:** "Your position" should sit right under the sealed vault, not at the bottom. Replace the `.mp` mobile rule with:
   `@media(max-width:899px){.mp{grid-template-columns:minmax(0,1fr);gap:12px;padding:16px 0 150px} .mp .mp-main{display:contents} .mhead{order:1}.vault{order:2}.pos{order:3;margin-top:0}.mp-main>section.panel{order:4}#rules{order:5}#wcs{order:6} .mmeta .m-x{display:none}}` (the `.mp` prefix matters: `.mp-main{display:flex}` comes later in the file). Mark category and "Imported, settles by oracle" in the meta row with `m-x` so the row doesn't wrap on phones.
3. **Below 640 px:** hide the market header's icon tile (`.mhead .cat.lg{display:none}`); on the Markets hero hide the three ice fact tags, keep "How it works", and give the field a band under the text: `.hero-in{padding-bottom:92px}` plus the vertical-only `.hero::before` gradient from the reference.
4. **Sealed vault:** new two-way overlay (`.vault::before`) so the field shows on the right and the text side stays dark; the minimum rule moves into the sky as `p.minrule` (type never sits on the tiles); `.pools{align-items:flex-end}`.
5. **Accordions:** summaries now carry a one-line Steel summary (`details.acc>summary small`), and accordions start closed below 900 px. This is how "Who can see what" stays light on mobile.
6. **Timeline:** `.tl{margin:0}` (an `<ol>` default margin was offsetting it), and 10 px between mobile rows instead of 14. The panel no longer has a header row.
7. `.scr` (unopened reveal digits): `color:var(--ice);opacity:.85`, no mono font.

## JS
- **Reveal** (`src/components/Sealed.tsx`): unopened characters should cycle as random **tabular digits**, not the kit's quadrant glyphs. At amount sizes the glyphs render as chunky blocks from a fallback font and change the width. See `scramble()` in `mocks/cubra.js`: digits → random digit, letters → glyph, separators stay.
- **Field** (`src/routes/Markets.tsx`): pass `ice={false}`. The app's field draws no ice line, since in the product ice means sealed and nothing else (QUALITY_BAR 8.1). Consider defaulting `ice` to `false` in `lib/field.ts`.
- The market page's sealed vault uses the field too (`pitch 0.55, light [0.7, 5], horizon 0.18, ice off`). One field per view: none on other screens.

## Copy to check now (cheap to fix early)
- The kit's interface mock says "Pool sealed until the oracle reports" and "a profile took a position". Both are wrong for Phase 1 (pools are never revealed; it's the wallet, not a profile). Use "Pool sealed" and "`0x…` placed a position".
- Units: `cUSDC` for sealed amounts, `USDC` for the public token.

Everything else: `review/ui/QUALITY_BAR.md`. Screens to compare against: `review/ui/mocks/shots/`.
