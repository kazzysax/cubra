# Cubra UI quality bar

> v1, 21 Dec 2026, by the UI critic. Read this before building any screen.
> v1.1, 22 Dec 2026: rulings from `CRITIQUE-01.md` folded in (placeholder colour, source host name, toasts, Zama loading, mobile bars). Changed lines say "(v1.1)".
> v2, 25 Dec 2026: the founder's design v2 choices folded in (site pages, segmented tabs, padlock on the Sealed chip, 3-column cards, image headers, glitch and frost effects, one gold pill). Section 14 holds them; changed lines say "(v2)". Where v2 and an older line disagree, v2 wins.
> Reference mocks: `review/ui/mocks/` (open the `.html` files from the repo; screenshots in `mocks/shots/`).
> `mocks/cubra.css` and `mocks/cubra.js` are a working reference for every token, component and effect below. Copy from them freely.
> Precedence: `brand/BRAND.md` for colour, logo and type. `docs/CONFIDENTIALITY.md` for every privacy word. This file for everything else in the UI. Where they conflict, raise it; don't pick silently.

---

## 0. The bar in one paragraph

Cubra should feel like a calm, expensive instrument: a dark, quiet surface where one gold button is the loudest thing on screen and every sealed value glows faintly ice blue. It reads instantly as a prediction market (cards with a question and Yes/No, a market page with a ticket on the right) but every place a normal market shows a number about other people (odds, volume, pool, holders, activity) shows a sealed slot instead, labelled with who can open it. Motion is slow and exact and is used to explain privacy (a value seals when you submit, opens only when you ask), never to decorate. Nothing is bulky: details are one line, panels fold, numbers are few.

**Six principles**
1. **One loud thing.** One gold pill per screen: the main action. Everything else is frost, steel or a ghost.
2. **Sealed is a material, not a gap.** A sealed value is a short row of ice dots plus a word ("Sealed", "Only you", "Nobody"). Never a blank, a dash, a blur or a black bar.
3. **Normal market grammar, private content.** Put things where traders expect them. Replace, don't remove: the odds slot becomes "Pool sealed", the chart slot becomes the sealed vault.
4. **Light details.** One line per fact. Accordions for rules and "Who can see what" on mobile. No dashboards of zeros.
5. **Motion explains privacy.** Seal on submit, reveal on request, the field breathes. Nothing bounces, spins or counts up.
6. **Never claim more than the code does.** Every privacy sentence maps to a row in `CONFIDENTIALITY.md`. If the code changes, the copy changes.

---

## 1. Tokens (exact)

Brand tokens are from `BRAND.md`. Derived tokens are new here, justified in the comment; use them, don't invent more.

```css
:root{
  /* brand: Midnight */
  --night:#05070D; --s1:#0B1020; --s2:#11182D; --s3:#18213C; --line:#1E2945;
  --steel:#8792AE; --frost:#EEF2FA; --gold:#F6B414; --facet:#F39C08;
  --ice:#8EC5FF; --yes:#3FD28B; --no:#F2615E;
  /* derived */
  --void:#03050A;      /* the side face of a raised tile; footer */
  --line-2:#2A3860;    /* hover border */
  --line-3:#34446E;    /* strong border, switch-off edge, kbd (kit uses it for ghost hover) */
  --fog:#C4CCDE;       /* body copy on dark (the kit's type scale uses it) */
  --gold-hi:#FFC633;   /* gold hover (kit) */
  --ice-hi:#D4EAFF;    /* the crest of the sealed shimmer, on ice dots only */
  --ice-tint:rgba(142,197,255,.08); --ice-edge:rgba(142,197,255,.34);
  --yes-tint:rgba(63,210,139,.10);  --yes-edge:rgba(63,210,139,.45);
  --no-tint:rgba(242,97,94,.10);    --no-edge:rgba(242,97,94,.45);
  --edge:inset 0 1px 0 rgba(238,242,250,.045);                 /* lit top edge of a step */
  --float:0 24px 60px rgba(0,0,0,.55),0 2px 10px rgba(0,0,0,.35); /* menus, sheets, toasts */
  --r-xs:6px; --r-sm:10px; --r-md:12px; --r-lg:16px; --r-xl:20px; --r-2xl:28px; --r-pill:999px;
  --f:Figtree,ui-sans-serif,system-ui,sans-serif;
  --m:"Geist Mono",ui-monospace,SFMono-Regular,Menlo,monospace;
  --ease:cubic-bezier(.2,.7,.2,1);      /* brand: everything that enters or responds */
  --ease-in:cubic-bezier(.4,0,1,1);     /* exits, at 0.75x the enter duration */
  --ease-io:cubic-bezier(.65,0,.35,1);  /* loops only: shimmer, field, pulse */
  --d1:120ms; --d2:160ms; --d3:240ms; --d4:360ms; --d-reveal:600ms;
}
```

Use these names (CSS variables) whatever the styling approach. If Tailwind is used, map its theme to these variables; don't use Tailwind's default palette anywhere. No styled component library (MUI, Chakra, Mantine themes, daisyUI). Headless primitives for accessibility (Radix or React Aria: dialog, switch, tabs, tooltip, popover) are fine.

**Contrast, measured (WCAG 2.x):**

| Text | on Midnight | Step 1 | Step 2 | Step 3 |
|---|---|---|---|---|
| Frost | 17.9 | 16.9 | 15.7 | 14.2 |
| Fog `#C4CCDE` | 12.5 | 11.8 | 10.9 | 9.9 |
| Steel | 6.5 | 6.1 | 5.7 | 5.1 |
| Gold | 11.0 | 10.3 | 9.6 | 8.7 |
| Ice | 11.1 | 10.4 | 9.7 | 8.8 |
| Yes | 10.4 | 9.7 | 9.1 | 8.2 |
| No | 6.4 | 6.0 | 5.6 | 5.0 |
| `#5E6A88` (kit small print) | 3.7 | 3.5 | 3.3 | **2.95: fails** |

Every brand text colour passes AA on every step. `#5E6A88` and anything darker are **never** used for text that carries meaning (disabled labels only, and those must also be marked `aria-disabled`).

---

## 2. Layout grid and breakpoints

| Name | Min width | Side padding | Gutter | Header | Market grid |
|---|---|---|---|---|---|
| xs | 400 (designed), 360 (must not break) | 16 | 12 | 56, mark + wordmark, balance chip, wallet; bottom tab bar | 1 column |
| sm | 640 | 24 | 12 | same | 2 columns |
| md | 900 | 24 | 16 | 64, full nav | 3 columns |
| lg | 1200 | 32 | 16 | 64 | 3 columns |
| xl | 1280+ | 32 | 16 | 64 | 3 columns (v2: never 4) |

- Content max width **1280 px** plus padding. Long text max **68 ch**.
- **Market page:** ≥1200: main `1fr` + ticket **384 px**, gap 32, ticket `position:sticky; top: header + 20px`. 900 to 1199: ticket 340, gap 24. Below 900: one column; the ticket becomes a **bottom sheet** opened from a sticky action bar (Yes / No) at the bottom. On mobile, "Your position" moves up under the sealed vault.
- **Mobile list screens** (Markets, Portfolio, Money) use a bottom tab bar: Markets, Portfolio, Money, More (Create, Verify, Team tools). The market page swaps the tab bar for the action bar.
- **Vertical rhythm:** 16 between stacked panels; 32 (mobile) / 48 (desktop) between page sections; 20 to 36 under page titles.
- **Spacing scale (px):** 2, 4, 6, 8, 10, 12, 14, 16, 20, 24, 32, 40, 48, 64, 80. Card padding 16. Panel padding 20 (16 below 640). Ticket padding 20.
- **Z-index:** content 0, sticky header 30, action bar and tab bar 30, scrim 40, sheet/dialog 41, toast 50, tooltip 60.

---

## 3. Type

Figtree 300 / 400 / 500 and Geist Mono 400 / 500, self-hosted via `@fontsource` (the same woff2 files are in `brand/cubra/fonts/`). Preload Figtree 400 and 300 only. `font-display: swap`. No Figtree 600 or bold anywhere: Medium 500 is the heaviest weight.

| Token | Size / line height | Weight | Tracking | Use |
|---|---|---|---|---|
| display-xl | 56 / 58 (38 below 640) | 300 | -3.5% | Markets hero headline only |
| display-l | 40 / 44 (30) | 300 | -2.5% | Page titles: Portfolio, Money, Create |
| display-m | 32 / 38 (24 / 29) | 300 | -2% (-1.5%) | Market question on the market page |
| amount-xl | 44 / 48 (36) | 300, tabular | -2% | Balances |
| amount-l | 28 to 30 / 1.15 | 300, tabular | -1.5% | The ticket's amount input, revealed values in panels |
| section | 22 to 28 / 1.2 | 300 | -1% to -2% | "The pool is sealed.", "Markets" |
| title | 16 / 22 (card), 17 / 24 | 400 | -0.3% | Card question (clamp 3 lines, min 2 lines tall) |
| heading | 15 / 20 | 500 | 0 | Panel headings: "Take a position", "Who can see what" |
| body | 15 / 22 (14 / 22 in panels) | 400, Fog | 0 | App text. 16 / 26 for long docs |
| label | 13 / 18 | 500, Steel | 0 | Field labels, table heads, meta |
| caption | 12 / 16 to 17 | 400, Steel | 0 | Helper text, footnotes, "The public sees" |
| tag | 12 / 16 | 500 | 0 | Chips, status, Sealed badges |
| mono | 13 / 18 (12 in tables and toasts) | Geist Mono 400 | 0 | Addresses, tx hashes, ciphertext handles. Nothing else |

Rules:
- **Sentence case everywhere.** No uppercase eyebrows, no letter-spaced caps in the product. The kit page's mono kickers ("08 INTERFACE") and its mono uppercase chip ("CRYPTO · IMPORTED") are marketing-page devices; the app writes "Crypto" in Figtree 500.
- **Amounts are light and large**, tabular, two decimals, unit after in Steel at ~42% of the size: `1,250.00 cUSDC`.
- **Mono never shows an amount** and never a heading. Addresses are shortened `0x5a1c…9f3e` (6 + 4) with the full value in `title` and a copy button where useful.
- **Units:** `cUSDC` for the confidential token (vault balance, stakes, payouts), `USDC` for the public token. Never "$" for user amounts. Market questions keep their own currency text.
- **Numbers:** `Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})`, rounded **down** (never display more than the user has). Full precision in a tooltip.
- **Time:** cards show time left when under 7 days ("2d 4h left", "5h 12m left" in Frost when under 24 h), else "Closes 9 Jan". The market page shows the full local time with zone: "Closes 31 Jan, 18:00 UTC". No seconds, no ticking countdown.

---

## 4. Surfaces, elevation, borders, radii

The surfaces step up like the tiles in the field: **Midnight → Step 1 → Step 2 → Step 3**, one tone per layer.

| Level | Fill | Used for | Border | Extra |
|---|---|---|---|---|
| 0 | Midnight | Page | none | The field, in the one place per view it appears |
| 1 | Step 1 | Market cards, panels, balance cards | 1px `--line` | `--edge` (lit top edge) |
| 2 | Step 2 | The ticket, hovered cards, menus, sheets, toasts, header wallet pill | 1px `--line` (`--line-2` for floating) | `--edge`; floating ones add `--float` |
| 3 | Step 3 | Chips' selected segment, category icon tiles, tags, quiet buttons | none or `--line-3` | `--edge` on tiles |
| Well | one step **below** its container | Read-only strips inside a raised surface: "The public sees", the amount field in the ticket, card state rows | none | `inset 0 1px 0 rgba(0,0,0,.35)` (a recess) |

- An input is always **one step away from its container**: a well inside the Step 2 ticket (as in the kit's interface mock), Step 1 on Midnight (search). This resolves BRAND.md's "Step 3: inputs" against the approved kit mock.
- **The stepped edge** is the signature of every raised surface: `box-shadow: inset 0 1px 0 rgba(238,242,250,.045)`. On hover a card steps up for real: Step 1 → Step 2, `translateY(-2px)`, and a 2px `--void` "side face" appears under it (`0 2px 0 0 var(--void)`), like a tile rising one step.
- **Radii:** 6 tags in tables · 10 small buttons, side buttons on cards, icon tiles · 12 inputs, ticket side picker · 16 market cards, toasts · 20 panels, ticket, balance cards · 28 sheets and the hero · pill for buttons, chips, segmented controls, header items.
- **Shadows** only on floating surfaces (`--float`) and the sticky ticket (`0 30px 60px -30px rgba(0,0,0,.7)`). Cards have none at rest.
- **Glows**, the complete list: the gold button's hover halo; the eclipse corona on the glow mark (hero, empty states, ≥64 px only); the ice shimmer on sealed dots; a faint frost corona (7% radial, top right) on a hovered market card. Nothing else glows. No neon, no coloured shadows, no gradient borders.

---

## 5. Components

Each component lists anatomy, sizes and every state. `mocks/cubra.css` has the exact CSS.

### 5.1 Header
- 64 px (56 below 900), sticky, `rgba(5,7,13,.78)` with `backdrop-filter: blur(16px) saturate(140%)`, bottom hairline.
- **Logo:** `cubra-mark-small.svg` at 30 px + `cubra-wordmark.svg` at 15 px tall, 7 px gap (the small cut is mandatory at this size, per BRAND). Links to Markets.
- **Nav:** Markets, Portfolio, Money, Create, Verify. 14 px Steel text pills; hover Frost; current page Frost on Step 2 (`aria-current="page"`). Team tools appears only for the admin or oracle wallet.
- **Balance chip:** `● •••••• cUSDC` (ice dot + sealed dots), 38 px pill, Step 1. Opens a popover: Cubra balance, wallet cUSDC, Reveal, "Add funds privately". Once revealed this session, it shows the number in Frost with the ice dot kept as "only you".
- **Network badge:** 6 px Frost dot + "BSC testnet" in Steel. Wrong chain: hollow ring + "Wrong network", and the page's gold action becomes "Switch to BSC testnet". On mobile, dot only (label in `title` and `aria-label`).
- **Wallet:** disconnected: ghost pill "Connect wallet" (gold only on a screen where connecting is the one possible action, e.g. the ticket). Connected: Step 2 pill, a 26 px **stepped identicon** (3×3 tiles in greys `#18213C #2A3860 #4A5878 #8792AE #C4CCDE`, from the address hash; never gold or ice) + address in mono. Menu: copy address, view on BscScan, switch wallet, disconnect, **Reset private state** (clears decrypted values and permits in this browser).
- Prefer a custom connect dialog over a wallet-kit modal. If RainbowKit or ConnectKit is used, theme it fully with these tokens (Step 2 modal, Frost text, no gold accents except its primary button, radius 20, Figtree).

### 5.2 Markets toolbar
- Row 1: "Markets" (28 light) · **segmented control** Imported / Community (track Step 1 + line; item 32 px, 14/500; selected Step 3 + Frost + edge) · spacer · **search** (40 px pill, 300 px, Step 1, magnifier icon, placeholder "Search markets", `/` key hint in a mono kbd on desktop; focus: Step 2 + `--line-3`; filters in place as you type, 150 ms debounce) · **sort** select ("Closing soon", "Newest", "Recently settled").
- (v2) Row 2 is now **segmented tabs**, not chips: icon + label, 13/500 Steel, current tab Frost with a 2 px Frost underline on a hairline, `role="tablist"`, arrow keys move. One row, scrolls horizontally with the right-edge fade; never wraps. The chip spec below is kept for filters elsewhere.
- Row 2 (v1): **category chips**, 34 px pills, 13/500 Steel with a 15 px icon. Hover: Frost + Step 1. **Selected: Frost fill, Midnight text** (one chip). Single select, `aria-pressed`. One row, scrolls horizontally with a 40 px fade at the right edge; never wraps.
- Below 900: segmented + sort on one row, search full width, chips scroll edge to edge.
- Status filter: open markets first, then closed, then settled, in one list sorted by the chosen sort. No separate status tabs.

### 5.3 Market card (the most repeated thing; get it perfect)
(v2) The founder's card replaces the v1 anatomy below: see Section 14.3. The v1 states, focus and loading rules still apply.
```
┌───────────────────────────────────────┐
│ [icon]  Will BNB close above $900     │  40 px icon tile + question (16/22, 3 lines max, min 2)
│         on 31 Jan?                    │
│ [   Yes   ] [   No    ]               │  38 px, radius 10, tinted, words always
│ ───────────────────────────────────── │
│ ● Pool sealed          ◷ 2d 4h left   │  12 px; ice dot + ice words · Steel time
└───────────────────────────────────────┘
```
- Step 1, radius 16, padding 16, gap 14, line border + edge. Whole card is one link via a stretched `::after` on the question link; Yes / No are their own links above it (`z-index:1`) and open the market page with that side preselected and "Hide my side" still on.
- **Icon tile:** 40 px, radius 10, Step 3 to `#141C33` gradient, edge + bottom inner shadow (a small raised tile), Fog 19 px monoline icon. Category name in `title` and visually hidden text. Icons: Lucide-style 1.5 px stroke, round caps (`lucide-react` or inline SVG). **No coins, rockets, moons, padlocks-as-decoration, charts.** (v2: the padlock on the Sealed chip is a status icon, not decoration, and is allowed there only.)
- **Yes / No buttons:** `--yes-tint` / `--no-tint` fill with Yes / No colour text 14/500. Hover: edge border + 15% tint. No numbers on them, ever.
- **Footer:** hairline, then `● Pool sealed` (ice) left; right: time left, plus `✓ Yours` (Fog) if the user has a position. Settled: "Pool sealed, for good".
- **States** (the Yes/No row is replaced by a 38 px well with one line, same height so cards align):
  - closing soon: time in Frost, no red, no pulsing, no "hurry";
  - closed, before the minimum check: "Closed. Checking the minimum privately.";
  - waiting: "Closed. Waiting for the oracle." (community: "Outcome proposed. Challenge window ends 3 Jan, 18:00.");
  - resolved / settled: "Resolved **Yes**" (word in its colour) · right: "Payouts open";
  - voided: "Cancelled. Minimum not met, refunds open." in Fog;
  - your position present: `✓ Yours` in the footer.
- **Hover:** steps up (Section 4) + frost corona, 160 ms. **Focus-visible:** 2 px Frost outline, 2 px offset, on the whole card (`:has(a:focus-visible)`). **Pressed:** back to rest position (no scale).
- **Loading:** identical geometry, `.sk` blocks in Step 2 with a 1.6 s sheen; the "Pool sealed" footer renders for real (it's always true).

### 5.4 Market page
Top to bottom (desktop main column): breadcrumb (Markets › Crypto) · header (52 px icon tile, question in display-m, meta row: status tag, close time, category, "Imported, settles by oracle") · **sealed vault** · timeline · Rules (accordion) · Who can see what (accordion). Right column: ticket, then "Your position".

**Sealed vault** (sits where a price chart would be; 270 px tall, 236 on mobile; radius 20). The living field fills it (Section 8.1), lit from the right. In the sky (top left): "The pool is sealed." (22 light) + "Nobody can see the pool sizes or the odds: not the Cubra team, not the oracle, not even after settlement. Bet what you believe." + the minimum rule in Steel with an info icon. At the bottom, two glass tiles (`rgba(11,16,32,.72)`, blur 10 px): "**Yes** pool ● Nobody / ••••••••" and "**No** pool ● Nobody / ••••••••". Type never sits on the tiles; the pool tiles are surfaces, not loose type.

**Timeline**, 6 steps, horizontal on desktop, vertical compact list below 900:
Created → Betting open (until close) → Minimum check (at close, private) → Outcome (oracle reports / creator proposes, then 24 h challenge window) → Settlement (on sealed pools) → Payouts (claim yours). Node 9 px: done = Frost fill; current = Frost ring with a 2.4 s soft halo pulse; future = `--line-3` ring. Connector 1 px `--line-3`, done segments Frost at 45%. Labels 13/500, sub 12 Steel. Voided branch: step 3 becomes "Minimum not met" and steps 4 to 6 collapse into "Refunds open". Settlement shows progress as text ("Settling, step 12 of 47"), not a bar.

**Accordions:** summary row 15/500 heading + one-line Steel summary so the panel informs even when closed. Desktop: open by default. Mobile: closed by default. Chevron rotates 180° in 240 ms.

### 5.5 The ticket ("Take a position")
Step 2, radius 20, padding 20, gap 16, sticky. Order:
1. Header: "Take a position" (15/500) · right: "Fee 0% on testnet" (caption).
2. **Side picker:** `role="radiogroup"`, two 52 px buttons, radius 12, `--line-2` border, Yes / No colour text 16/500. Hover: 6% tint. **Selected:** tint fill + edge border + inset edge ring + a check icon before the word. Arrow keys move the selection. **No side is preselected** unless the user came from a card's Yes or No.
3. **Hide my side** switch row: label 14/500 + caption that changes with the state: on = "Only you can see which side you took."; off = "Everyone will see your side. Your amount stays sealed." Switch 42×24. **On is ice** (ice-tint track, ice edge, ice knob): here ice literally means sealed. Off is Step 3 with a Steel knob. **On by default, every time the ticket opens.** Turning it off never needs a dialog; the public line below changes at once, which is the warning.
4. **Amount** (well, radius 12, padding 12/14): label "Amount" · right: `Balance •••••• Reveal`. Input 30 px Light tabular, unit "cUSDC" in Steel. Presets `+1 +10 +100 Max` (30 px, Step 2 well buttons); **Max is disabled until the balance is revealed** (tooltip says so). Focus: the border turns `--ice-edge` with a 3 px ice halo at 8% (this field will be sealed; the kit's mock does the same). Validation, inline, caption size:
   - over the revealed balance: "That's more than your Cubra balance. It would go through as 0." (the contract bets 0 rather than reverting; say so plainly);
   - under 1 cUSDC: "Bets under 1 cUSDC don't count toward the 3-a-side minimum.";
   - balance unknown: no warning, nothing guessed.
5. Summary: one row, "Your payout · Sealed. Only you will see it." No potential payout, no odds, no "to win".
6. **Gold button** "Place sealed position", 52 px, full width.
7. **The public sees** (well, 12 px): line 1 `0x5a1c…9f3e placed a position`, line 2 `Side hidden · Amount ••••••`, or `Side Yes` with the word in Yes green when the switch is off. `aria-live="polite"`.
8. Hint with a lock icon: "Your amount and side are sealed in this browser before anything is sent."

No wallet: side picker still works, the gold button reads "Connect wallet". Wrong network: "Switch to BSC testnet". No Cubra balance (revealed 0): "Add funds privately" (gold) and the button below becomes disabled.

**Your position** (Step 1 card under the ticket): header "Your position" + Reveal; rows Stake `••••••`, Side `● Hidden, only you` (or the public word), Placed "2 bets, last 19 Dec". After settlement: Payout row (sealed) and a "Claim payout" button (gold on this page, since betting is over). Voided: "Claim refund".

### 5.6 Buttons
| Kind | Look | Hover | Active | Disabled |
|---|---|---|---|---|
| **Gold (primary)** one per screen | `--gold` fill, Midnight 15/500, pill, 44 (52 in ticket, 34 small); inner top highlight `inset 0 1px 0 rgba(255,255,255,.38)` | `--gold-hi` + 4 px halo `rgba(246,180,20,.13)` + soft gold drop `0 10px 28px -6px rgba(246,180,20,.35)` | `--facet`, `translateY(1px)`, no halo | **Step 3 fill, Steel text, no gold at all** (a faded gold still reads as gold) |
| Ghost | transparent, `--line` border, Frost | Step 2, `--line-3` | Step 3 | Steel text, `--line` |
| Quiet | Step 3 fill, Frost | `#1E2948` | Step 2 | Steel text |
| Text | Frost 13/500, underline on hover (`--line-3` → Frost) | | | |

Busy state: the button keeps its width and colour, `aria-busy="true"`, shows the eclipse progress ring (Section 8.2) and the current step as its label. Focus: 2 px Frost outline, offset 3 px on gold, 2 px elsewhere. Copy: verb first, sentence case, no "Submit", no "OK".

### 5.7 Sealed values
- **Dots:** `••••••` (6 in compact places, 8 in large ones), ice, letter-spacing 0.14 em (0.06 to 0.1 em when large). The count is fixed per context and never tracks the real number of digits.
- **Always with a word** nearby: `● Sealed` (nobody has opened it here), `● Only you` (yours, opened or openable by you), `● Nobody` / `● Nobody, ever` (pools, counts, multiplier). Public facts use a hollow ring + "Everyone" in Fog. In tight places (header chip, table cell) the word can move into `aria-label`, but the column or label must say what it is.
- **Screen readers:** the dots are `aria-hidden`; the container has `aria-label="Sealed. Only you can reveal it."` (or "Sealed for everyone").
- **Shimmer:** a light crest (`--ice-hi`) sweeps across the dots once every 6 s (1.6 s sweep, `--ease-io`), each instance offset by ~0.73 s so they never blink together. CSS only: `background-clip:text` gradient. Off under reduced motion.
- **Reveal** and **seal**: Section 8.4.

### 5.8 Who can see what
Present on every market page (and as a full table on Verify). Two-column list on desktop, one column on mobile; each row: the thing (14 Fog) · the audience badge.

| Row | Badge |
|---|---|
| Your stake | ● Only you |
| Your side | ● Only you (switch on) / ○ Everyone (switch off), live with the ticket |
| Your payout | ● Only you |
| Yes and No pool sizes | ● Nobody, ever |
| Bettors on each side | ● Nobody |
| That your wallet bet here | ○ Everyone (Phase 2 changes this row to "That a profile bet here", and adds "Your wallet behind the profile · Only you") |

Footer line: "The Cubra team, the oracle and the keeper can't decrypt any of it. At close, only “minimum met” or “not met” is made public." + link "Check it on-chain" (to Verify). Closed summary on mobile: "Only you can see your stake, side and payout. Nobody sees the pools."

### 5.9 Transaction progress
Three steps, shown **inside the ticket** (and in a toast if the user navigates away):
1. "Seal side and amount" (Zama SDK encrypt + proof in the browser, 1 to 5 s; say "This can take a few seconds" if over 2 s),
2. "Confirm in your wallet",
3. "Recorded on BNB Chain" (with the tx hash link as soon as it exists).

Step icons: future = 14 px `--line-3` ring; current = eclipse progress ring; done = 18 px Frost disc with a Midnight check; failed = Frost ring with "!". Times on the right in caption tabular. The gold button label tracks the step: "Encrypting your position" → "Confirm in your wallet" → "Recording on BNB Chain". Success: replace the form with "Position sealed. Your side and amount are on-chain as ciphertext. Only you can open them." + the sealed position + "Place another" and "View on BscScan" (ghost). The same three-step pattern serves deposit, withdraw, claim, shield, unshield, create and challenge, with their own step names.

Errors name the cause and the next step, Frost text with an outline "!" icon:
- wallet rejected: "You declined in your wallet. Nothing was sent.";
- RPC or relayer down: "BNB Chain didn't respond. Your position wasn't placed. Try again in a minute.";
- encryption failed: "Couldn't seal your position in this browser. Reload and try again.";
- reverted (a plaintext condition, e.g. market closed): "Betting closed before your position arrived. Nothing was taken."

**Never red for errors.** Red means No, green means Yes or profit (BRAND).

### 5.10 Toasts
(v1.1) Toasts exist for one job only: a transaction that outlives the screen it started on. Progress stays inside the ticket or card. If the user leaves mid-transaction, one toast carries the remaining steps and the result ("Position sealed · View" or the error). Until that is built, the minimum is that a run never fails silently: an error after the component unmounts must still reach the user.

Bottom right (desktop), 24 px from the edges, above the action bar on mobile; max 3 stacked, newest on top. 360 px, Step 2, radius 16, `--line-2` border, `--float`. Enter: 12 px rise + fade, 240 ms `--ease`; exit: fade 180 ms `--ease-in`. Progress and errors persist until done or dismissed; success auto-dismisses after 6 s, paused on hover or focus. `role="status"` for progress and success, `role="alert"` for errors.

### 5.11 Empty, loading and error states
- **Loading:** skeletons with the exact final geometry (no layout shift), Step 2 blocks on Step 1 with a 1.6 s sheen. Never a full-page spinner. Sealed values never get a skeleton: they render as dots at once.
- **Empty:** the glow mark at 72 px (never below 64), a 22 px Light title, one Steel line, one action. "No markets match “lagos snow”" · "Clear search". Portfolio: "No positions yet" · "Browse markets" (gold: the page's only action). Community tab empty: "No community markets yet" · "Create a market".
- **Error:** a Step 3 icon tile with an outline icon, the cause, what we're doing about it, one action: "Can't reach BNB Chain testnet. The public RPC isn't answering. We'll try again in 10 s. Your funds and positions are safe on-chain." · "Try now".
- **Wrong network:** banner at the top of the content, the gold "Switch to BSC testnet" is the page's one gold action.

### 5.12 Portfolio
- Title "Portfolio" + one line: "Your amounts open only in this browser, only when you ask." + "Hide amounts" (ghost).
- **Three balance cards:** "Cubra balance, ready to bet" (main card, faint radial lift, `● Only you`, actions "Add funds privately" gold + "Cash out" ghost, and "The public sees ••••••••"); "Wallet, confidential" (cUSDC not yet in Cubra, sealed, Reveal); "Wallet, public" (plain USDC in Fog with `○ Everyone` and "Anyone can see this amount", "Get test USDC").
- **Claim bar** when something settled: "1 market settled. Claim to add your payout to your balance. Only you will see the amount." · "Claim payout" (quiet; the page's gold is "Add funds privately").
- **Tabs** Open (n) · Settled (n) · Activity, 2 px Frost underline (not gold). Table: Market (icon + question + "2 bets, last 19 Dec") · Side (`● Hidden` or the public word as a tinted tag + "public") · Stake (dots or the revealed value + `● Only you`) · Status · Payout · Reveal/Hide. Below 900 each row becomes a two-column card with small labels.
- No portfolio total, no PnL chart, no win rate (Phase 3, if ever, and only by the user's choice).

### 5.13 Money, Create, Resolution, Team tools, Verify (not mocked; follow these)
- **Money:** two big choices as cards, "Add funds privately" and "Cash out", each a short stepper (USDC → cUSDC → Cubra; Cubra → cUSDC → USDC). Each step shows a "who can see this" line from CONFIDENTIALITY: shielding shows "Public: your wallet converted 500.00 USDC" (it is public: say it), deposit shows "Public: your wallet deposited into Cubra · Amount ••••••". "Get test USDC" is a quiet button at the top on testnet. Suggest shielding ahead of time (CONFIDENTIALITY §4, timing).
- **Create market:** one column, 640 px max: question, category, close date and time, resolution criteria, then a summary card "Bond: 10.00 USDC, public. Returned if your outcome stands." Gold "Create market". Validation inline. Preview of the card as it will appear.
- **Resolution (community):** a panel on the market page that appears after close: propose (creator), challenge window countdown as text, "Challenge for 10.00 USDC" (ghost), oracle decision state. Bonds are public; say so.
- **Team tools:** plain and dense is fine (it's for us), same tokens, no gold except the one action per panel.
- **Verify:** contract addresses (mono, copy, BscScan and Sourcify links), the full "Who can see what" table for Phase 1 (and Phase 2 when live), "Run the ACL check" with its output in a mono block, and links to the research scripts and the e2e run. This page is for judges: make it the most precise page in the app, not the prettiest.

---

## 6. Prediction-market grammar, and what Cubra puts in each slot

Traders arrive with habits from public prediction markets. Keep the layout they expect; replace every public-crowd number.

| Usual pattern | Cubra |
|---|---|
| Card: image, question, outcome buttons with prices, volume, end date | Icon tile, question, **Yes / No without prices**, **"Pool sealed"** in the volume slot, time left |
| Featured carousel, trending, "volume 24h" sorts | One slim hero on Markets; sorts by closing time and newness only |
| Market page price chart | **The sealed vault**: the living field with "The pool is sealed." and the two sealed pool tiles |
| Order book, holders, top positions, activity feed | None. (Bets are public transactions, but a feed would read as a participant count and invite counting; Phase 1 shows none) |
| Ticket: Buy / Sell, outcome, amount, avg price, shares, potential return | Side picker, **Hide my side**, amount, "Your payout: Sealed. Only you will see it." No Sell tab (Phase 4) |
| Rules / resolution source | Same, in an accordion, with the minimum rule |
| Portfolio value, PnL | Sealed balances with Reveal; payouts revealed per position |
| Header cash and portfolio value | Sealed balance chip |
| Mobile: bottom nav, sticky trade bar, sheet ticket | Same |
| Search with `/`, category chips, comments | Same, minus comments |

---

## 7. Copy rules

- **Sentence case.** Buttons start with a verb. No exclamation marks, no emoji, no "!", no hype ("alpha", "moon", "don't miss").
- **No em dashes or en dashes as punctuation** in UI copy. Use a comma, colon or full stop. Ranges use "to" ("1 to 5 s").
- **Curly quotes** in UI text (“lagos snow”), straight in code.
- **Words beside colours:** Yes and No are always written; sealed is always a dot plus a word; status is text, never a coloured dot alone.
- **Glossary** (from the kit's voice table, plus app terms):

| Say | Not |
|---|---|
| Place sealed position | Encrypt bet, submit |
| Sealed | Encrypted, masked, hidden (for values) |
| Hide my side / Side hidden | Private side, anonymous |
| Only you · Nobody · Everyone | ACL-permitted, public decryptor |
| Add funds privately | Shield, wrap, deposit (as the main verb) |
| Cash out | Unshield, unwrap, withdraw (as the main verb) |
| Reveal · Hide | Decrypt · Re-encrypt |
| Settles, Payouts open | Resolves via oracle callback |
| Cancelled, refunds open | Voided |
| Minimum met | qual check passed |
| Sign in your wallet to open | Sign EIP-712 permit |

Use "shield" and "deposit" only inside the Money steppers, where the exact step matters.
- **Privacy claims come only from CONFIDENTIALITY.md.** Things the UI must never say in Phase 1: "anonymous", "untraceable", "nobody can see you bet" (your wallet's participation is public), "pool revealed at resolution", "a profile took a position" (that's Phase 2). The kit's interface mock says "Pool sealed until the oracle reports" and "a profile took a position"; both are out of date. Use "Pool sealed" and "`0x…` placed a position".

---

## 8. Motion and signature effects

### Motion spec

| What | Duration | Easing | Notes |
|---|---|---|---|
| Hover, press, toggles, chip select | 160 ms | `--ease` | colour, border, 2 px lift |
| Press feedback | 120 ms | `--ease` | 1 px down on gold |
| Tabs, segmented, accordion chevron, popovers, tooltips | 240 ms | `--ease` | tooltip delay 300 ms |
| Sheet, dialog enter | 360 ms | `--ease` | sheet slides 100% → 0; exit 270 ms `--ease-in` |
| Toast enter / exit | 240 / 180 ms | `--ease` / `--ease-in` | 12 px rise |
| **Seal** (submit) and **reveal** (on request) | 600 ms | ease-out quad per glyph | brand: never on a timer |
| Shimmer | 6 s cycle, 1.6 s sweep | `--ease-io` | staggered |
| Timeline current-step halo | 2.4 s | `--ease-io` | |
| Field | 6 s closed loop | sine | camera breathes, light drifts |
| Skeleton sheen | 1.6 s | `--ease-io` | |

**Never moves:** question text, amounts once shown (no count-up, no rolling digits: they imply live data), the logo and its star (never rotates, never pulses), layout on load (no staggered card entrances), anything on scroll (no parallax, no scroll-jacking). No bounce, no spin, no confetti, no shake on error.

**`prefers-reduced-motion: reduce`:** the field draws one still frame; shimmer, pulse and sheen stop; seal and reveal swap instantly; hover keeps colour changes but drops the lift; sheets and toasts fade only (120 ms). Also pause every loop when the tab is hidden and when the element is off-screen.

### 8.1 The living stepped field
`mocks/cubra.js → field()` is a complete Canvas 2D implementation (~150 lines, no libraries): a perspective floor of tiles with the brand's spec (tile 1.0, gap 0.075, one step 0.12, grid turned 28°, camera 3.6, fog to Midnight), three step heights, lit far edges, a pool of cool light. The camera breathes on a 6 s closed loop and the light drifts with it. On fine pointers, tiles near the cursor rise one step (eased, radius 2.6 tiles): quiet, but it makes the page feel alive. DPR capped at 1.5, 30 fps cap, paused off-screen and in hidden tabs, one still frame under reduced motion. Cost is about 1 to 2 ms a frame.
- **One field per view** (brand). Markets: the hero. Market page: the sealed vault. Nowhere else (no field behind cards, no field on Portfolio).
- **Type sits in the sky, never on the tiles.** Put a Midnight gradient over the canvas so the top and the text side stay dark (see `.hero::before`, `.vault::before`).
- **No ice line in the app.** The brand renders have a thin ice line across the floor; in the product, ice means sealed and nothing else, so the app's field draws no line (`data-ice="off"`).
- Fallback if canvas fails: `brand/cubra/web/field-hero.jpg` (93 KB) as a background image. The 1.1 MB MP4 loop is for the marketing site and video, not the app.

### 8.2 Eclipse motif
- **Hero:** `cubra-mark-glow-transparent.svg` at ~210 px, right of the headline, over the light pool. Hidden below 900.
- **Progress ring:** an 18 px ring whose arc **fills along its own path** (stroke-dashoffset), then fades and refills, 1.8 s. It never rotates (brand: no spin). Used in busy buttons and step lists.
- **Card corona:** a 7% frost radial glow in the top right of a hovered market card: the edge of light around the eclipse.
- **Empty states:** the glow mark at 72 px.

### 8.3 Sealed shimmer
Section 5.7. CSS only. It's the one ambient motion on most screens, so it must stay subtle: crest `#D4EAFF`, once per 6 s per value, staggered.

### 8.4 Seal and reveal
- **Reveal** (`scramble()` in cubra.js): on request only. Dots → the clear value, left to right, 600 ms. Unopened digits cycle as random **tabular digits** in ice (85% opacity), so the width never changes; opened digits are Frost. Separators (`,` `.`) and the unit stay put. Reserve the final width before starting. Letters, if any, use the kit's glyph set. (The kit's quadrant glyphs `▚▞▖▗` look like broken blocks above ~20 px, which is why amounts use digits.)
- **Seal** (`seal()`): the moment the user presses "Place sealed position", the typed amount turns into ice dots right to left in 600 ms, and the field's label switches to `● Sealed in this browser`. This is the most important animation in the product: it shows the encryption happening where it happens.
  (v1.1) Exact frames: the typed characters stay as typed (Frost) on the left; each character from the right end becomes one ice `•` in its place, so the width never changes; at 600 ms the row settles to the standard 6-dot sealed value. Never show a digit the user did not type (no random digits in the seal: they read as the amount changing). Keep the sealing view on screen until the 600 ms finish even if the transaction is faster, then swap to the success state. Same seal on Money "Deposit" and "Withdraw".
- After reveal: the badge becomes `● Only you`, the button becomes "Hide". Revealed values live in memory for the session only; cleared on account switch, chain switch, "Hide amounts", "Reset private state" and tab close. Never auto-reveal on load, even with a valid permit.
- First reveal of a session asks for one signature: "Sign in your wallet to open. The permit lets this browser read your own Cubra values. It covers Cubra only and expires in {N days}. It can't move funds." Use the real duration from the SDK config; don't write a number the code doesn't use.

---

## 9. Privacy cues (how the UI makes privacy felt)

1. Ice dots and an audience word on every sealed value, on every screen.
2. "The public sees" under every form that seals something, updating live.
3. "Hide my side" on by default; turning it off changes the public line and the "Who can see what" row at once.
4. The seal animation on submit, the reveal only on request.
5. The sealed vault where the chart would be, and "Pool sealed" where volume would be.
6. The header balance stays sealed until the user asks.
7. No counts, odds, charts, leaderboards or activity feeds.
8. A visible route to proof: "Check it on-chain" on every market page, Verify in the nav.
9. Honest limits stated where they apply: "That your wallet bet here · Everyone" in Phase 1; the shield amount is public on the Money page.

---

## 10. Accessibility

- AA contrast (Section 1 table). Never Steel on Step 3 below 12 px.
- **Focus:** `outline: 2px solid var(--frost); outline-offset: 2px` (3 px on gold buttons), on `:focus-visible`, never removed. Cards show the ring on the whole card. (The kit page uses a gold ring; the app uses Frost so gold keeps meaning "the main action".)
- **Keyboard:** logical tab order; `/` focuses search; arrow keys inside the side picker, segmented control and tabs (roving tabindex); Esc closes sheets, dialogs, popovers; focus is trapped in sheets and dialogs and returns to the opener. Skip link "Skip to markets / Skip to market".
- **Hit targets:** 44×44 on touch (chips are 34 tall: extend the hit area with padding or a pseudo-element); at least 24×24 on desktop.
- **Semantics:** side picker `role="radiogroup"` / `radio`; Hide my side `role="switch"`; tabs `tablist`; status changes and tx progress in live regions; sealed values with `aria-label`; icons `aria-hidden`; the identicon is decorative.
- Text zoom to 200% without loss; layout holds at 360 px.
- `forced-colors: active`: dots fall back to the word "Sealed"; borders use `CanvasText`.
- No information by colour alone (Section 7).

---

## 11. Performance (part of how quality feels)

- Markets must paint (header, hero text, card skeletons) before any wallet or Zama code loads. **Lazy-load the Zama SDK** (and its WASM) on first intent: when the ticket gets focus, a Reveal is pressed or Money opens. Start the field after first paint (`requestIdleCallback`).
- (v1.1) Measured on the real build: the SDK's JavaScript (`ZamaBridge`, about 200 kB gzip) may load on idle after first paint on any page, because it does not delay paint and it makes the first click instant. The encryption worker (`encrypt.worker-*.js`, 2.9 MB gzip, both TFHE versions inlined) loads only on intent: a connected wallet on a market page with an open ticket, or Money. Never on Markets, Portfolio or Verify. While it loads, the gold button says "Loading encryption" and the step says how much is left ("Loading encryption, once per browser"). Serve `/assets/*` with `Cache-Control: public, max-age=31536000, immutable` so it loads once.
- Preload only Figtree 400 and 300. Subset to Latin (the `@fontsource` latin files).
- CLS 0: skeletons match, images have sizes, fonts swap with matching metrics.
- Market data from contract views (no `eth_getLogs`): cache with TanStack Query, refetch on focus, show stale data with a quiet "Updated 20 s ago" rather than a spinner.

---

## 12. Never do

- Fake odds, prices, percentages, probability bars, charts, sparklines, volume, participant or holder counts, "X people bet", "trending".
- Any visual that looks like a ratio between Yes and No (split bars, two-tone progress, donuts), even decorative.
- Bulky detail panels: stat grids, "market info" tables of zeros or dashes, more than one line per fact on cards.
- Gold backgrounds behind text, gold panels, gold headlines, gold links, gold focus rings, more than one gold pill per screen, faded gold for disabled. (v2) On site pages (landing, Design, Token) the one gold pill is the nav "Launch app" at the far right; every other call to action there is a Frost or ghost pill.
- Ice for links, focus, charts, decoration, borders of non-sealed things, the field line in the app.
- Green or red for anything but the sides and profit or loss. Red for errors or urgency.
- Stock crypto clichés: coins, rockets, moons, lightning, neon gradients, glassmorphism stacks (v2: two frosted panes at most), matrix code rain (v2: still banned; ciphertext imagery is static rows of handles), padlock and shield icons as decoration, "military-grade", hacker green.
- Blur or black bars for sealed values. Dashes for unknown sealed values. (v2) Blur, frost and redaction are welcome in **imagery** and as a labelled **redaction bar** standing for a pool nobody can read (with "Sealed" for screen readers). A blurred value is never a real number the client holds: show what the chain shows, a ciphertext handle or ice dots.
- Auto-revealing values, revealing on a timer, re-sealing on a timer.
- Uppercase letter-spaced labels, title case, em dashes, exclamation marks, emoji.
- Spinners that rotate, count-up numbers, bounce, confetti, parallax. (v2) Exception: the one-time blur-to-sharp reveal of Section 14.4.
- The Polymarket name, logo, colours or images on imported markets (Cubra is not affiliated; a "Source market" link is fine). (v1.1) The source's plain host name (`polymarket.com`) inside that link, in Steel, lowercase, in the Rules section only, is attribution and is fine. No favicon, no logo, no brand colour, no capitalised brand name, and never on cards, the Markets list, the hero or share images.
- (v2) Photos, logos or artwork taken from Polymarket (or any source market) as card or hero images: they are someone else's images, and many show third-party marks or real people. Use original category art or licensed images. A small-print "Data from Polymarket. Not affiliated." line is attribution and is fine.
- (v2) Odds, percentages or charts anywhere except the one "Public market" card on the landing that shows what a public market looks like, labelled "Illustration".
- Privacy claims stronger than CONFIDENTIALITY.md.

---

## 13. How I'll review (severity)

- **Blocker:** breaks a rule in Section 12, a privacy claim the code doesn't back, an inaccessible core flow (can't bet or reveal by keyboard, contrast fail on text), broken layout at 400 px, or a fake number.
- **Major:** a component off spec in a way users will notice (wrong surface step, two gold actions, misaligned grid, missing state, janky motion, layout shift, an unlabelled sealed value).
- **Minor:** spacing off by a step, copy that could be plainer, a hover or focus detail.

Before asking for review, check each screen at 1440 and 400 px, with keyboard only, and with reduced motion on.

---

## 14. Design v2 (founder decisions, 25 Dec 2026)

### 14.1 Site pages and nav
- Routes: `/` landing, `/brand` (labelled "Design" in the nav), `/token`; everything else is the app.
- **Site nav:** logo left; How it works, Markets, Verify, Design, Token centred (14 px Steel, current page Frost on Step 2); **Launch app**: a rounded gold pill at the far right, the only gold on the page. Below 900: logo, the gold pill, a 40 px menu button (`aria-expanded`, Esc closes, focus returns). The app keeps its own nav (5.1).
- Announcement bar above the nav: "Testnet" tag + one sentence + "Verify it yourself ›". One line at 1440; two lines allowed at 400.
- **Rhythm:** one idea per section, each with a heading, one short paragraph and one visual (art, a live demo or a real table). Section padding 128 desktop, 80 mobile. Vary the layout: split (text left, visual right) for most; centred for the two statement sections; never three left-aligned heads in a row with an empty right half.
- **Footer:** logo + one line, three link columns, the legal lines, the engraved eclipse. No "coming soon" links: hide a column until it has a target.

### 14.2 Tabs
- **Segmented control** (two to three options, one track): Imported / Community, What you see / What the public sees. Track Step 1 + line, 36 px; selected Step 3 + Frost + edge; icon 14 px optional. `role="tablist"` or radiogroup with arrow keys.
- **Category tabs** on Markets: see 5.2 (v2).

### 14.3 Market card (v2)
```
┌───────────────────────────────────────┐
│ [image, 16:9-ish, frosted]  [🔒 Sealed]│  Sealed chip top right: padlock 12 px + "Sealed", ice on rgba(5,7,13,.6)
│ [Pool ▬▬▬]                            │  redaction bar = the sealed pool (sr text "Pool sealed")
├───────────────────────────────────────┤
│ [icon] Question, 16/22, 2 lines max   │
│ Category · ◷ Closes in 1d 15h          │
│ [   Yes   ] [   No    ]               │  same as v1: tinted, words only
└───────────────────────────────────────┘
```
- **3 columns** from 900 px up, 2 from 640, 1 below. Gap 16. Cards in a row share height.
- **Image:** original category art (or a licensed image), `object-fit: cover`, width and height set. At rest: **blur 3 px** (2 to 4 px; v2 second pass: 6 px still smudged the 1.7 px line art at card size) under a light frost; on hover or focus: sharp in 600 ms. On touch (`hover: none`) the image turns sharp once the card has entered the viewport. Every image must read at rest as a shape, not a smudge: art lines at 35% opacity or more, one accent per category. Touch devices never hover, so the rest state is the state most people see.
- The padlock is allowed **only** in the Sealed chip (and its tooltip). No other padlocks on cards.
- States, focus, loading: as v1 (5.3).

### 14.4 Effects (v2)
| Effect | Where | Spec | Reduced motion |
|---|---|---|---|
| Frost to sharp | card images, art on site pages | filter blur to 0 + scale 1.08 to 1.02, 600 ms `--ease`, on hover and `:focus-within` | instant swap, no scale |
| Glitch | Sealed chip and the sealed-number area of a card, once per hover or focus | scanlines + a 1.5 px RGB split (red #F2615E at 55%, ice at 70%), 700 ms, `steps(7)`, **one run, never looping** | off |
| Redaction shimmer | redaction bars | 2.8 s linear sweep, ice at 30%; pause when off screen | off, bar static |
| Blur-to-sharp reveal | site sections; app cards only on first load | opacity + blur 10 px to 0, 700 ms (400 ms in the app), once per element, IntersectionObserver with a positive bottom margin so nothing is blank while scrolling | everything shown at once |
- Nothing flashes more than 3 times a second; no effect changes layout; animate only filter, opacity, transform, background-position.
- "Nothing liquid": no blobs, metaballs, gooey filters or wave distortions.

### 14.5 Imagery
- Original pieces drawn in code, each under 150 KB, in `app/public/art/`: frost, redaction, engraved line work (eclipse, keyhole, contours), ciphertext as static Geist Mono handles. One piece per section; never behind body text.
- On the Design page every piece is shown **sharp**: it is the spec sheet.

### 14.6 v3 look (25 Dec, evening; replaces 14.4's frosted card image and 14.5's frost panes)
- Images are engraved line plates (app/scripts/engrave), sharp or sealed, never softly blurred. One large plate per view, bleeding off an edge, with a ruled caption; never behind body text.
- A plate rests sealed (sliced, pixelated, redacted) and must still be recognisable. It opens in at most three jumps on hover, focus, or entering the view on touch; reduced motion shows it sharp.
- Heads are two-tone: the first line Frost, the second muted, on its own line.
- A page has one or two Frost sheets, with the stepped-block edge. On them ice only appears on ink.
- Gold: the star and the nav's Launch app, nothing else.
