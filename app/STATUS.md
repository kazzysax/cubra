# App status

> Kept current by the frontend agent. The UI critic starts Phase B from this file.
> Last update: Dec 25, 2026. All screens built; Phase 1 runs end to end through the app on a local node.
> CRITIQUE-01 (UI critic) and the challenger's app items M-01, M-05, L-03 are addressed: see the tables below.
> The contract round of Dec 22 (C-01 vault binding, M-02 claimFor, H-01 settlement-timeout voids, L-01 bonds,
> L-02 first block, L-05 Ownable2Step) is wired: see "Contract changes wired".
> **Dec 23: H-02 (the minimum stays sealed) and Predict.fun imports are wired:** see "H-02 and Predict.fun". Nothing
> about a market's bets is public any more, not even whether it reached its minimum; states are renumbered.
> **Dec 23 (afternoon): markets redesigned in the style of Predict.fun** (see "Markets redesign"). Phase 1 and 2.
> **Dec 23 (midday): Phase 2 is built behind `VITE_PHASE2`, off everywhere** (see "Phase 2"). With it off, nothing of
> Phase 2 renders and the Phase 1 e2e passes unchanged.

> **Dec 25: design v2 (docs/DESIGN_V2.md) and Polymarket imports:** a landing page at `/`, the app moved to
> `/markets`, a design page at `/brand`, a static token page at `/token`, markets v3 cards. See "Design v2".

**For the UI critic:** the SealingText snippet in CRITIQUE-01 (and `mocks/cubra.js`, if it carries the same code) needs
a clamp. The first requestAnimationFrame timestamp can be earlier than the `performance.now()` taken at start, so
`k` goes negative and `'•'.repeat(-1)` throws "Invalid count value: -1". The app uses
`k = Math.min(1, Math.max(0, (t - t0) / 600))` and `'•'.repeat(Math.max(0, text.length - n))`
(`src/components/Sealed.tsx`). The local e2e caught it.

## Run it

```bash
cd app && npm install

# A. Demo data (no chain, no wallet): labelled "Demo data" everywhere
npx vite --port 5174 --strictPort --mode demo          # or: npm run dev:demo (default port)

# B. The real local stack (contracts + Zama cleartext FHEVM + seeded markets + keeper)
cd ../services && npm run dev:stack -- --port 8546 --no-app --detach    # your own port, not 8545
cd ../app && printf 'VITE_LOCAL_RPC=http://127.0.0.1:8546\n' > .env.local-node.local
npx vite --port 5174 --strictPort --mode local-node
#   Connect wallet → "Hardhat test account" → pick #2..#7 (bettors), #8 (community creator), #10 (newcomer),
#   #0 (admin) or #1 (oracle; Team tools appear for #0 and #1). No browser wallet needed.
#   Move time / outcomes: services `npm run dev:warp -- --close 0`, `npm run dev:resolve -- 0 yes`
cd ../services && npm run dev:stop -- --port 8546                       # when done

npm run check           # typecheck + lint + build (all clean, 0 warnings)
npm run build:testnet   # BSC testnet build (no Cubra contracts on chain 97 yet: "Not deployed" banner)
node scripts/shots.mjs http://localhost:5174                            # demo screenshots → screenshots/*.png
SHOTS_LOCAL_ACCOUNT=2 node scripts/shots.mjs http://localhost:5174      # local-node screenshots → screenshots/local-*.png (none current, see below)
```

Demo mode: "Connect wallet" offers a "Demo wallet"; the screenshot script starts connected. The demo wallet is also
admin and oracle, so Team tools can be reviewed. "Reset" in the demo bar restores the sample data.

## Screens (all built)

| Route | What's there |
|---|---|
| `/` | Hero (field, eclipse, facts), Imported/Community tabs, category chips, search ("/" focuses), sort, cards with every state line from QUALITY_BAR 5.3, skeletons, empty states |
| `/market/:id` | Crumbs, header, sealed vault, timeline (Created · Betting · Outcome · Settlement · Payouts; voided branch; "Step 41 of 64"), Rules (source as a quiet "Source market · predict.fun ↗" link) and Who-can-see-what accordions (open desktop, closed mobile), ticket (radiogroup with arrows, Hide my side on by default, amount presets, Max after reveal, validations, honest steps, wallet prompt, success and declined states), Your position (Reveal/Hide, claim payout or refund; after a claim, the private "Refunded: this market didn’t reach 3 bettors on each side." when that's the case), status card with the public keeper steps when betting is over; mobile action bar + bottom sheet |
| `/portfolio` | Three balance cards with Reveal/Hide, claim bar ("Claim all"), Open/Settled tabs, position table with per-row Reveal |
| `/money` | Where-your-funds-are strip (USDC public → cUSDC sealed → Cubra sealed), "Add funds privately" (shield, deposit) and "Cash out" (withdraw, unshield) steppers, each with its public line; "Get 100 test USDC"; timing tip |
| `/create` | One column, inline validation, bond summary (public), gold "Create market", live card preview |
| `/resolve` | Community and imported markets waiting for an outcome: propose (creator), challenge (bond, public), finalize, countdowns as text |
| `/team` | Admin/oracle only (nav item appears for those wallets): post imported outcomes, decide challenges, overdue outcomes, import a market, keeper steps |
| `/verify` | Network and contract addresses (copy, BscScan + Sourcify on testnet), **Vault binding** (live: `vault.markets()` = CubraMarkets, `vault.owner()` = 0x0, `vault.pendingOwner()` = 0x0, `markets.vault()` = CubraVault, each Pass or "Doesn't match", and why it matters), the full Phase 1 who-can-see table, **Nothing is public** (live: asks Zama's ACL whether any sealed value of any market is publicly decryptable, and counts the Cubra contracts' public-decryption grants from the ACL's events where the RPC serves logs), **Run the ACL check** (pools, counts, multiplier, the minimum bit: allowed only to wallets that claimed, and your own stakes), how it works, limits and trust, how to reproduce |
| `*` | Not found |

Header: balance chip opens a popover (Cubra balance, wallet cUSDC, Reveal, "Add funds privately"); account menu has
copy, View on BscScan (testnet), Hardhat account switch (local), **Reset private state** (forgets revealed values and
clears this browser's Zama permits and decryption key pair), disconnect. Back button on mobile market pages. Tab bar on mobile list screens.

## Wired to the real contracts (local node)

`app/scripts/e2e-local.mjs` drives the app itself in Chromium (Zama SDK 4.0.0-alpha.20, cleartext transport) against a
local Hardhat node. Last run **Dec 23, 08:23 UTC**, on a fresh node of mine (8546), contracts as built at 07:58 (H-02;
same ABI as `contracts/exports` of 07:50), **115 s, exit 0, all checks passed, no console errors**. Markets come
from `local-deploy --seed`, like the services stack: the four curated Predict.fun markets (#0–#3, Sports, read from
`services/markets/curated.json`; the e2e bets on #1–#3, which close in 2 h) and three community markets (#4–#6, from
account #9).

- six accounts: Get test USDC → shield 50 → deposit 20 → bet on **A = market 2** (hidden Yes 5, public Yes 5, hidden
  Yes 10, hidden No 5, public No 5, hidden No 10: the minimum is met); on **B = market 3** only #2 (Yes 2) and #5
  (No 3), below the minimum; on **C = market 1** #2 and #6, 1 each;
- the ticket shows the few-bettors note on the empty market (CHALLENGE M-01), from the `bettorCount(id)` view;
- #7 places its bet and leaves for Markets in the same instant: the toast shows "Position sealed · View market",
  then dismisses itself (CRITIQUE-01 M4; `screenshots/e2e/01b-toast-after-leaving.png`);
- #2 reveals its position (permit signature + user decryption): Stake 5.00, Side Yes;
- node time past close, **no transaction**: A and B show "Waiting for the outcome" straight away; the timeline and the
  page carry no minimum step or "minimum met / not met" line (checked);
- oracle resolves A, B and C Yes; "Run settlement steps" ×5 on A **and on B** → Payouts open (C is left unsettled);
  **B's public status card is identical to A's** (checked, outcome word aside);
- **keeper claimFor (M-02)**: account #8 sends `claimFor(2, #4)`. #4's position reads "Paid to your Cubra balance,
  sealed. Ready to reveal.", no Claim button; Reveal → **Payout 20.00** (`e2e/03b-paid-by-keeper.png`);
- **claimFor while the Claim button is on screen**: #3 clicks Claim after the keeper paid it → "It was claimed for you
  first, so nothing was sent."; #3's nonce is unchanged (`e2e/03c-claim-after-keeper.png`);
- #2 claims and reveals **Payout 10.00** (40 ÷ 20 × 5); #5 claims and reveals **0.00**. Each reveal also decrypts the
  sealed minimum bit (one permit, one decryption; the button turns to Hide); no refund line in A (checked);
- **B, below the minimum (H-02)**: #2 claims; the keeper pays #5 with `claimFor(3, #5)`. After Reveal each sees,
  privately, **Refund 2.00** / **Refund 3.00** (their exact stakes) and "Refunded: this market didn’t reach 3 bettors on
  each side. Only you see this here. It’s never made public: a bettor learns it only by claiming."
  (`e2e/04b-refund-minimum-2.png`). #3, with no claim in B, sees no such line (checked);
- Portfolio: #2's Cubra balance reveals **24.00** (20 − 5 − 2 − 1 + 10 + 2); on the Settled tab B's row reveals
  "Refunded: minimum not met", 2.00 (`e2e/05-portfolio.png`);
- **settlement timeout (H-01)**: node time +31 days; C (Resolved, never settled) offers "Cancel with refunds"; after it:
  "No outcome in time, refunds", "The outcome was set, but settlement didn’t finish within 30 days…", timeline
  "Settlement didn’t finish"; #2 claims and reveals **Refund 1.00**, with no minimum line (`e2e/06-timeout-refund.png`);
- Verify: **vault binding (C-01)** 4 × Pass (`e2e/07-vault-binding.png`); **Nothing is public**: "Pass: none of the 32
  sealed values in 7 markets is publicly decryptable", and **0** public-decryption grants by CubraMarkets or
  CubraVault in the ACL's `AllowedForDecryption` events from block 0 (`e2e/07b-nothing-public.png`); **ACL check on B**
  as #2: "minimum met (bit) public: no · markets contract: yes · admin: no · oracle: no · creator: no · you: yes, has
  claimed", RESULT pass;
- **L-02**: market #7 created by account #0, #2 bets at once: "Market opens in a moment", then the calm note ("Nothing
  was sent", no block mined meanwhile); after one block, "Try again" places the bet (`e2e/08-market-opening.png`).

The 31-day jump needs one test-only step: user-decryption permits are checked against block time and the SDK dates
them by the browser's clock, so the script sets the browser clock to the chain's (`page.clock.install`). Without it
the reveal fails with an expired permit. Real chains need nothing.

Run it: start a fresh node of your own (`cd contracts && npx hardhat node --network hardhatMainnet --port 8546`), then
`node scripts/local-deploy.mjs http://127.0.0.1:8546 --seed` (writes `.env.local-node.local`; binds the vault; seeds
#0–#6 as above), the app in `--mode local-node` on 5174, then `node scripts/e2e-local.mjs` (market A defaults to 2).
Screens of the run: `screenshots/e2e/`.

The old `screenshots/local-*.png` (services stack, Dec 22) showed the public minimum check and were removed; the e2e
screens above are the current local-node evidence.

## Design v2 (docs/DESIGN_V2.md), Dec 25

**Routes.** `src/Root.tsx` routes `/` (landing, in the main chunk), `/brand` and `/token` (lazy, light), and everything
else to the lazy `App` (wagmi, viem, Zama SDK). The built `index-*.js` (295 kB, 94 kB gzip) has no wagmi, viem or
Zama code and no modulepreload of app chunks (checked by grep on the build). `vercel.json` rewrites `/`, `/markets`,
`/brand`, `/token` and the catch-all to `index.html`; all five paths return 200 from `vite preview`. Every in-app link
that meant "all markets" now goes to `/markets` (nav, tab bar, logo, back buttons, breadcrumbs, redirects after
create and import). The app footer links back to `/` and `/brand`.

**Landing (`src/site/Landing.tsx`).** Announcement bar (testnet, private beta, Verify link); nav: logo, How it works,
Markets, Verify, Design, Token, and the gold pill Launch app at the right end (the only gold on the page; every other
call to action is frost or ghost); hero "Predict in private." over the brand field, with a strip of three privacy
images; Built with (text marks, "No endorsement implied"); public versus sealed (labelled Illustration; the honest
line that a wallet's participation is public today); the "What you see / What the public sees" demo with a "Show my
side" switch (labelled Demo); how it works in 4 steps with art; 3 market cards (curated Polymarket questions, frosted
images, glitching Sealed chip); Verify it yourself with the three checks (#public, #acl, #binding); who can see what
(CONFIDENTIALITY §3, Phase 1 rows only); 8 FAQ; closing CTA; footer card with links, a repository placeholder, the
testnet and not-financial-advice lines, the Polymarket credit and the engraved eclipse. Copy comes from
CONFIDENTIALITY §1, §3 and §4 only. No numbers are invented: the only figures are the labelled demo values.

**Design page (`/brand`).** Logo (mark, lockups, wordmark, light lockup, app icon, one colour, clear space, minimum
size, do and don't), the 12 Midnight colours with hex and use, type samples, imagery (field, eclipse, the 11 art
pieces with downloads), motion timings with a live glitch and shimmer, voice, and 20 downloadable files copied from
`brand/cubra/` into `public/brand/` (SVG, PNG, two JPGs, two OFL licences).

**Token page (`/token`).** Static: "Token details to be announced.", a "Not a launched token" badge, what stays true
and what a token won't do (both from CONFIDENTIALITY), Back to app, not financial advice. No supply, price, address,
date or allocation.

**Art (v3).** Line engravings drawn by `scripts/engrave/` (scenes, render, post) into `public/art/` and `public/markets/art-*`, each with a sealed twin. The landing hero is a snow globe whose glass edge is the vector mark. Imported markets show their Polymarket picture as a local copy (`public/markets/src-*`, 175 pictures, about 2.9 MB for both versions; the right to use them in public is not confirmed). `src/demo/imported.json` holds 353 easy markets (356 imported, 3 already in the hand-picked set). See `docs/DESIGN_V2.md`, v3.

**Effects (`src/styles/fx.css`).** Frosted image that sharpens on hover or focus; scanline + RGB-split glitch, once per
hover (700 ms); redaction bar shimmer (2.8 s); blur-to-sharp reveal on entering the viewport (`src/lib/reveal.ts`).
Only filter, opacity, transform and background-position animate (no layout shift). All off under
prefers-reduced-motion.

**Markets v3.** Each card has a 2:1 image header (the market's own image, else category art by id), frosted until hover
or focus, with the Sealed chip (glitch) and a "Pool" redaction bar on it; cards reveal on entering the viewport. The
v2 structure is unchanged: tabs, category row, Yes/No, no percentages, "Hide my side" on by default.

**Polymarket imports (coordinator, Dec 25).** `scripts/sync-curated.mjs` turns `services/markets/curated.json` into
`src/demo/curated.ts`. Demo: imported markets #0-#7 and #18-#21 are the 12 curated ones (their own close times while
ahead, else a few days out); the sample markets in past states (#8-#11, #17) keep their ids and link to
polymarket.com. The local seed reads `curated.json` (first four). Credit "Data from Polymarket. Not affiliated." on the
market page (next to the source link), in the app footer and on the landing. Demo state version 8.

**Phase 2 stays hidden.** No Phase 2 copy on the site pages. `check-phase2-off.mjs` also looks for "Phase 2" and
"Private deposits and withdrawals" now. The flag-off e2e covers `/`, `/brand`, `/token` and `/markets`.

**Checks run Dec 25:** `npm run check` pass; `build:demo` and `build:testnet` pass; `check-phase2-off` PASS on both
builds; `e2e-phase2` off PASS (11 routes) and on PASS (17 steps); Phase 1 `e2e-local` PASS; `e2e-phase2-local` PASS
(3 claimDepositRounds batches, 662 requests watched). Screenshots: `screenshots/design-v2/` (every landing section,
menu, demo states, design, token, markets and a hovered card, at 1440 and 400), made by `scripts/shots-site.mjs`; no
third-party request was made.

### Design v2, fix round 1 (review/ui/CRITIQUE-02.md), Dec 25

- **B1:** Polymarket's images are gone: `public/markets/pm-*.webp`, `scripts/pm-images.py` and the image mapping are
  deleted. `imageSource` stays metadata in `curated.json` only. Every card uses Cubra's category art
  (`src/lib/marketArt.ts`, variant by a stable hash of the market id); MarketLogo falls back to the category icon.
- **M1:** site art is sharp at rest with a partial frost pane (`.fx-art` + `.fx-pane`, backdrop blur 10 px, 1 px
  `--line-2` edge; it slides 14% on hover). The Design page shows every piece with no frost. Card images: 3 px blur at
  rest (below the 6 px spec: at 6 px the 1.7 px line art still smudged at card size), sharp on hover or focus, and on
  touch (`hover:none`) sharp once the card has entered the viewport.
- **M2:** hero strip captions are facts ("Your stake: Sealed in your browser", "The pools: Never shown, not even
  after the result", "Your key: Only yours"), 200 px tall, a snap scroller at 400.
- **M3:** "Built with" is plain names in Figtree 500, no letter boxes; label on its own line at 400.
- **M4:** section heads are split (title left, lead or visual right) or centred (public versus sealed, closing);
  padding 128 / 80. Visuals added: `redacted.svg` as the well of the "On Cubra" card, contours under Verify, the
  keyhole beside Who can see what, ciphertext handles beside the FAQ, the engraved eclipse in the closing card.
- **M5:** `cipher-rain.svg` is replaced by `cipher-handles.svg`: static Geist Mono handles at 8, 16 and 30%, one in ice.
  The crypto category art uses handles too.
- **M6:** category line art at 35 to 45% opacity and 1.7 px, ice for crypto and tech, frost or steel for the rest,
  one small gold point each.
- **M7:** footer Source column: a "Contracts" link to /verify and "Contracts and the verification scripts ship with
  the testnet release." No repository URL.
- **M8:** "What the public sees" and the "On Cubra" card show ciphertext handles (mono, ice, sample strings) and
  redaction bars, not blurred real values.
- **M9:** /markets has a slim header ("Markets", the three chips, a 120 px eclipse, no field, about 160 px); the
  inner "Markets" heading is now screen-reader only ("All markets"). The first row of cards sits above the fold at
  1440 x 900.
- **Minors:** FAQ 2 px Frost focus ring (m1); 44 px footer and announcement links at 400 (m2); `text-wrap: pretty` and
  `balance` site-wide (m3); app reveal 400 ms, no translate, 20% bottom margin, first load only (m4); the closing art
  is the engraved eclipse (m6); shimmer pauses off screen (`fx-off`, m7); the screenshot script loads every image
  before full-page captures (m8).
- **Checks run:** `npm run check`; `build:testnet` + `check-phase2-off` PASS; landing chunk has no wagmi or Zama;
  `e2e-phase2` off and on PASS; Phase 1 `e2e-local` PASS; `e2e-phase2-local` PASS; all 38 SVGs parse; screenshots
  regenerated in `screenshots/design-v2/`, no third-party requests.

### Design v2, final polish (CRITIQUE-02 "Second pass"), Dec 25

- **S1:** below 640 px the closing card's eclipse sits in the bottom-right corner (250 px, edges masked). The card
  keeps 236 px under the button, so the star is about 90 px below any text (`landing-12-closing-400.png`).
- **S2:** the frost pane varies: right 42% (hero glass), left 36%, top 44%, right 58% (steps 1 to 3), top band 38%
  (Verify), left 50% (FAQ), and no pane on the eclipse, both keyholes.
- **S3:** `panes.svg` is redrawn with two panes.
- **S4:** the footer eclipse has no star; the closing card keeps it.
- **S5:** category accents pushed (ice at up to 60% plus a faint ice wash on crypto and tech, a faint warm tint on
  culture only). The three variants now differ in composition (as drawn, mirrored, enlarged), with the pane in three
  places. On /markets, cards of one category cycle through the variants in display order (`artVariants` in
  `src/lib/marketArt.ts`), so nearby cards never share one. Text in art is never mirrored.
- **S6:** the Verify art runs full width under both columns (220 px, top-band pane).
- **Checks run:** `npm run check`; `build:demo` and `build:testnet` with `check-phase2-off` PASS (35 and 36 files);
  landing chunk has no wagmi or Zama; `e2e-phase2` off and on PASS; Phase 1 `e2e-local` PASS; `e2e-phase2-local`
  PASS; screenshots regenerated, no third-party requests.

**Open:** the 3 px card blur is confirmed by the critic (QUALITY_BAR 14.3 updated). No market photos ship until the founder confirms rights to licensed images.

## Markets redesign (founder, Dec 23): logos, tabs, Yes/No

| Piece | Where | What it does |
|---|---|---|
| Logo | `components/MarketLogo.tsx` | `market.image` if it is a file shipped in `app/public/markets/` (`/markets/<file>`, checked by pattern; a broken file falls back), never a third-party URL: loading Predict's CDN would tell it which markets each user views. Otherwise a category icon tile (Lucide-style monoline, ISC/MIT, inline SVG; Step 3 tile, ice wash, Frost icon). No images are fetched; no market has an image yet (`Market.image` is optional, nothing sets it) |
| Card | `components/MarketCard.tsx` | 46 px logo, question (2 lines), a "Sealed" lock chip where a price would be (no percentages or prices anywhere), one meta line (category · "Closes in 2d 4h" or the status badge · "N bettors" from `bettorCount`, omitted when unread, so never in demo · "Yours"), then 44 px Yes and No (tints of `--yes` / `--no`, AA, distinct from the gold action) opening the market with that side picked and "Hide my side" on. Closed: a well with the outcome or state; "Claim" when you have an unclaimed position in a settled or cancelled market. 3 columns ≥ 1100 px, 2 ≥ 640, 1 below |
| Status badge | `components/StatusBadge.tsx` | One badge per phase, on cards and the market page: Open, Closing soon, Waiting for the outcome, Proposed, Challenged, Resolved, Settling, Settled, Cancelled |
| Tabs | `routes/Markets.tsx` | Imported / Community: a segmented switch with icons and counts (full width at 400 px). Categories: an underlined tab row with icons, scrolls sideways, never wraps. Both are `role="tablist"` with arrow keys, Home and End. Search and sort stay |
| Market page | `routes/Market.tsx` `MarketHead` | 64 px logo (48 at 400 px), question, status badge, close time, category, bettors (when read), how it settles |

## Phase 2 (docs/PHASE2.md §2 and §5), behind `VITE_PHASE2`: off until the reveal

**The flag.** `src/config/phase.ts`: `PHASE2 = import.meta.env.VITE_PHASE2 === 'on'`, a build-time constant. The
default in code is off, and `.env.example`, `.env.demo`, `.env.local-node` and `.env.testnet` all say `off`. Every
Phase 2 component checks it first. With it off, no route, nav item, copy or hint renders, and the bundler drops the
Phase 2 screens and copy from the build (checked: a `build:testnet` holds none of the profile message, "private
profile", "Deposit into a round", "one-time" or the Phase 2 who-can-see rows). Since the §7 fixes (P2-L-01), a flag-off build also has no profile store, key derivation, relayer client, profile
RPC or round reads: `vite.config.ts` (`phase2Gate`) swaps them for `src/profile/off/*` stand-ins, and
`node scripts/check-phase2-off.mjs` fails a build that holds any Phase 2 marker or a relayer URL. `VITE_RELAYER_URL`
defaults to the local relayer (`http://127.0.0.1:8590`) only when the flag is on; none on testnet.
Turn it on for a run: `VITE_PHASE2=on npx vite --mode demo --port 5174` (process env beats the mode files).

| Piece | Where | What it does |
|---|---|---|
| Profile key | `src/profile/key.ts`, `shared/profile.ts` | Key v2 (PHASE2 §7): EIP-712 `OpenProfile` bound to (chain, vault), low-s, `keccak256(r ‖ s)`; smart wallets refused (EIP-7702 allowed); names from the 64×64 lists; one-time keys `keccak256(key ‖ "withdraw" ‖ index)`. `shared/` is a byte-for-byte copy of `services/lib` |
| Profile store | `src/profile/store.ts` | In memory only. First use signs twice (determinism check); "differs" blocks deposits until a backup is downloaded; open from a backup file; lock; locks on wallet change. localStorage holds only hashed-tag flags, the next one-time index, and this browser's pending round numbers (never a key or the profile address) |
| Actor | `data/hooks.ts` `useActor()` | Phase 1: the wallet. Phase 2: the open profile (nobody while locked). Positions, payouts, the Cubra balance and the ACL lines follow it; cUSDC and USDC stay the wallet's |
| Profile signer (chain) | `chain/profileChain.ts`, `ZamaBridge.tsx` | The profile key is a local viem account and the Zama SDK signer (`@zama-fhe/sdk/viem`, memory storage): bet, claim, claim from round, withdraw, close a withdrawal round, decrypt. Gas from the relayer (`POST /gas`) when low, never from the wallet. Decrypt splits: cUSDC via the wallet, the rest via the profile |
| Wallet side (chain) | `chain/actions.ts` | `depositToRound`: the profile encrypted as `eaddress` for (vault, cUSDC) in the hook data, amount for (cUSDC, wallet), one `confidentialTransferAndCall`; round id from `DepositedToRound`. `closeDepositRound`. `payOut` via the relayer (`chain/relayer.ts`, `POST /payout`, then waits for `hasBeenPaidOut`) |
| Round views | `chain/rounds.ts`, `lib/roundsAbi.ts` | ICubraVaultRounds views only, no logs. ABI matches `contracts/exports/abi/ICubraVaultRounds.json` (checked) |
| Money | `routes/MoneyPhase2.tsx` | Profile panel; wallet / wallet cUSDC / profile balance; Shield → Deposit into a round (slot count, closing rule) → Claim from the round; Withdraw into a round (one-time address by default or any address, warning for the connected wallet; cUSDC or USDC) → Pay out (relayer), export the one-time key. Warnings: exact amount, one-time address back to the wallet, timing, relayer policy |
| Elsewhere | Ticket, Portfolio, Shell, WhoCanSee, Verify | Ticket and Portfolio ask for the profile; "silentfox-3f2 placed a position"; header chip; Phase 2 who-can-see rows (market and Verify tables); Verify "Deposit and withdrawal rounds" check (sizes, slot handles vault-only, never public); the ACL check names "your wallet" and "your profile" |
| Demo | `demo/store.ts` (v7) | Simulated vault v2 rounds: deposit round #12 open with 2 slots past its window, withdrawal round #7 (cUSDC) the same, #8 (USDC); min 3, max 40 (as the contract), window 1 h; the relayer simulated. In Phase 2 the wallet may decrypt only its cUSDC |
| Local deploy | `scripts/local-deploy.mjs` | Vault v2 constructor `(token, admin, 3, window)`; `--round-window=<s>` for local runs |

**Checks (Dec 23):** `npm run check` and `npm run build:testnet` clean. Flag off: `scripts/e2e-local.mjs` (Phase 1)
PASS on a fresh node 8546 with vault v2; `scripts/e2e-phase2.mjs … off` PASS (no Phase 2 copy or component on 8
routes). Flag on: `scripts/e2e-phase2.mjs … on` (demo, 14 steps) PASS. `scripts/e2e-phase2-local.mjs` PASS: a fresh
node, vault v2 with a 60 s window, the real relayer (`services/relayer`), the app in local-node mode. Three wallets
(#2–#4) open profiles (the app's profile address matches `keccak256(personal_sign)` from the node), shield and
deposit into round #0; each profile claims with gas from the relayer, #2 reveals 21.00 with the profile key, files a
withdrawal to a one-time address and bets on market #0 as its profile; the relayer pays each one-time address. Then
every transaction is scanned: no transaction's from, to, plain arguments or Cubra event names a wallet together with
its profile. (On this node the cleartext FHE mock puts plain values inside input proofs and logs them from the mock
host contracts; the scan leaves those out, as on a real chain they are ciphertexts and zero-knowledge proofs.)
Screenshots: `scripts/shots-phase2.mjs` → `screenshots/p2-*.png` (8 screens at 1440 and 400, git-ignored; the script
fails on any horizontal overflow).

**Copy follows the code, not CONFIDENTIALITY §5 where they differ:** §5 says the relayer "sends those actions and
pays their gas" and "Claim from the round | Your profile, through the relayer"; in the code the profile sends its own
transactions and the relayer only tops up its gas and sends payouts (PHASE2 §1). §5 also names ERC-5564 for stealth
withdrawals; the app's one-time addresses are PHASE2 §2's derived keys, so it doesn't name ERC-5564.

## Phase 2 fixes (PHASE2 §7 "App", challenger's Phase 2 review), Dec 23

| Finding | Fix |
|---|---|
| P2-H-01 | `useMyDepositRounds` lists every closed deposit round from the profile's first round (stored when the profile is made: the latest round for a new profile, 0 after a recovery or for a profile already used, the backup's own value from a backup) and Money offers one "Claim all" button. The wallet's own rounds stay as rows |
| P2-H-02 | `chain/profileRpc.ts`: the profile's own unbatched client (`batch: false`, no multicall) on `VITE_PROFILE_RPC`, default `https://bsc-testnet-rpc.publicnode.com` on testnet (the wallet stays on `bsc-testnet.bnbchain.org`); the local node in local mode. `reads.ts` `routeAccountReads` sends every read that names the profile through it. Polls jitter (±30%), the profile balance read waits 0.4–2 s, and wallet and profile decrypts are 1.5–4 s apart. The local e2e watches every browser request (689) for one naming a wallet and its profile |
| P2-H-03 | Profile key v2, above |
| P2-M-01 | Each withdrawal takes the next one-time address; a second withdrawal to the same typed address shows a warning |
| P2-M-02 | `nextFreeOneTime` skips one-time addresses with a nonce, cUSDC or USDC (read on the profile client) |
| P2-M-03 | "Get gas" on a paid one-time address: `POST /gas` with the withdrawal round and proof of work, plus the warning never to fund it from the wallet |
| P2-M-05 | "Finish payout" (`POST /finalize`) on a USDC payout whose unwrap is pending (`unwrapRequestOf` + cUSDC `unwrapRequester`) |
| P2-L-01 | Flag-off build holds no Phase 2 modules (above) |
| P2-L-03 | The deposit round comes from the transaction's own `DepositedToRound` event (receipt fetched if the SDK gives only a hash); no guessing |
| Vault v3 | "Get it back" on stuck rounds: `refundDeposit` (wallet) and `cancelWithdrawal` (profile); `hasBeenPaidOut` checked before a payout; `CubraVaultAlreadyInRound` → "wait for the next round"; `/payout` signed by the one-time key (EIP-712 `Payout`), `/gas` with the round, both with proof of work (`shared/relayerProtocol.ts`, byte-for-byte copy) |

**Checks (Dec 23, after the fixes):** `npm run check` and `npm run build:testnet` clean; `check-phase2-off.mjs` PASS
on the testnet build. Phase 1 `e2e-local.mjs` PASS (fresh node 8546, vault v3). `e2e-phase2.mjs` off PASS; on PASS
(16 steps: claim all, Get gas, split warning added). `e2e-phase2-local.mjs` PASS: key v2 profiles derived from the
node's `eth_signTypedData_v4`, claim all with relayer gas, signed payouts, relayer gas to a one-time address on
chain, stuck deposit and withdrawal taken back after `stuckTimeout`, 689 browser requests with none naming a wallet
and its profile, and the chain scan. Screenshots: `screenshots/p2-*.png` (18, incl. `p2-money-claim-all-*`).

## Phase 2 round 2 (PHASE2 §8 "App", challenger recheck), Dec 24

| Finding | Fix |
|---|---|
| P2-R-02 | Claim all packs rounds into `claimDepositRounds` batches with `claimBatches` (`profile/shared/claims.ts`, byte-for-byte copy of services) of at most `maxRoundSize` slots; a failed batch is retried round by round, a failed round doesn't stop the rest, and each round's result is listed under the button |
| P2-R-04 | A new profile starts 1 to 5 rounds (random) before the latest round; those rounds credit 0 |
| P2-R-03 | Profile key v3 in `src/profile/shared/profile.ts`: the signed warning tells the user to check the site address (domain version 3), and an optional passphrase is mixed in, `keccak256(r ‖ s ‖ PBKDF2-SHA256(NFKC(passphrase), salt bound to chain, vault and wallet, 600000))`; empty means none. The panel shows "check that your wallet shows <host>", an "Add a passphrase" field, and asks for it again when this browser has seen the wallet use one (a hashed-tag flag, never the passphrase). Backups (v3) carry `passphrase: true`, never the passphrase. **The services copy (`services/lib/profile.ts`) must be synced from this file** |
| P2-L-04 | "Close round" shows only when the services' close policy would close the round (`closePolicyFor` / `shouldClose` from `profile/shared/closePolicy.ts`, byte-for-byte copy of services): 8 live slots or 6 h on testnet, as soon as closable on a local node and in the demo. Otherwise the row says when it will close |
| P2-M-04 recheck | `GET /pow` now carries the request's `kind` and `round` |
| Vault round 2 | Round sizes shown are `liveSlots`; a stuck open round is skipped (the next deposit or request opens a fresh round, as the vault does); `CubraVaultBatchTooLarge` decoded. `lib/roundsAbi.ts` adds `liveSlots`, `claimDepositRounds` and the error by hand from the interface, checked against the compiled artifact; regenerate once `contracts/exports` has them |

**Checks (Dec 24):** `npm run check`, `npm run build:testnet` clean; `check-phase2-off.mjs` PASS. Phase 1
`e2e-local.mjs` PASS (fresh node, round-2 vault). `e2e-phase2.mjs` off PASS; on PASS, 17 steps (random early start:
2 to 6 rounds to claim, per-round results, site check, passphrase profile and backup flag). `e2e-phase2-local.mjs`
PASS: key v3 profiles from the node's typed-data signature, every claim sent as `claimDepositRounds` (checked on
chain), signed payouts, relayer gas to a one-time address, stuck deposit and withdrawal taken back, 700 browser
requests with none naming a wallet and its profile, and the chain scan.

## H-02 and Predict.fun (docs/interfaces/CHANGES.md, Dec 23)

| Change | In the app | Checked |
|---|---|---|
| ABI | `npm run gen:abi`: `requestMinimumCheck`, `finalizeMinimumCheck`, `minimumCheckHandle`, `MinimumCheckRequested/Finalized`, `PublicDecryptionVerified`, `InvalidKMSSignatures` gone; `minimumMetHandle` in. The hand-written ACL ABI gained `AllowedForDecryption` (Verify) | typecheck; e2e |
| States renumbered | `MarketState` is Open 0, Voided 1, AwaitingOutcome 2, Proposed 3, Challenged 4, Resolved 5, Settling 6, Settled 7. The app compares names, never numbers. Phases `closed` and `checking` are gone: an Open market past close is "Waiting for the outcome" (the contract reports AwaitingOutcome from closeTime; close needs no transaction) | e2e step after close |
| No public minimum check | Removed everywhere: the timeline step (5 steps now), the card footer "Minimum met", the vault lines "Checking privately…" / "Minimum met: 3 or more on each side", the status-card and Team keeper actions "Start/Finish the minimum check" (and both actions in chain and demo), the "minimum not met" void reason, tag, timeline and lines, the Verify ACL line "public: yes, by design", Resolve's empty state ("Markets show here once they close.") and Create's "after it closes and the minimum is met" | grep; e2e; demo |
| Every market settles | Voided now means only "no outcome in time" (resolution or settlement timeout). `voidReason`: settleDone > 0 → settlement; with logs, a `Resolved` event → settlement, none → resolution; otherwise "timeout" ("No outcome in time, refunds") | e2e (C); demo market 17 |
| Private refund line | After a claim in a settled market the position also reveals `minimumMetHandle` (own access only, same permit and decryption as the stakes and payout). If false: row "Refund", and "**Refunded: this market didn’t reach 3 bettors on each side.** Only you see this here. It’s never made public: a bettor learns it only by claiming." (Frost, lock icon). Portfolio row: "Refunded: minimum not met". Never shown before the user's own decryption, never to anyone else | e2e (B: #2, #5; #3 sees nothing); demo market 11 |
| Copy: nothing about bets is public | `privacy.ts`: bettors row "Nothing is made public, not even whether the market reached its minimum. Each bettor learns that privately when they claim." (CONFIDENTIALITY §3); `MINIMUM_RULE` from §4 ("…every bettor’s sealed payout is simply their exact stake back. Nothing is made public…"); `ONLY_PUBLIC_VALUE` → "Cubra never makes a value publicly decryptable. Nothing about a market’s bets is ever made public, not even whether it reached its minimum: only the markets contract and each bettor who has claimed can decrypt that bit, for their own market. Unshielding to USDC is public, as normal USDC always is." (§7 rule 4). Who can see what (market panel and Verify), Rules, the pool card note (open: "Needs 3 or more bettors on each side… If not, every claim pays back the exact stake, sealed. Nothing is made public: each bettor learns which, privately, after claiming."; after close: "Whether this market reached its minimum stays sealed too…"), the settled status card | Screens; e2e text checks |
| Verify: nothing public | New live section **Nothing is public** (button "Check all N markets"): every market's pools, counts, multiplier and minimum bit asked of `ACL.isAllowedForDecryption`; plus, where the RPC serves logs, the count of `AllowedForDecryption` events whose caller is CubraMarkets or CubraVault (should be 0). Without logs it says that part needs `npm run verify:acl` in services/ (also listed under "Reproduce it"). Per-market rows fold under "Per market (n)". The ACL check's minimum-bit line passes only if it is not public and every listed wallet allowed on it has claimed | e2e: Pass, 32 values, 0 grants; demo: 94 values in 18 markets |
| Deadlines from close | Community `proposeBy` = close + creator deadline; Rules, Create, Resolve and the status card say "within 2 days of close" and "30 days after close" | Copy; demo deadlines |
| Predict.fun | No mention of the previous source left in the app (copy, demo, comments, STATUS). The "Source market" link shows the site's plain name, lowercase, quiet: `hostOf` keeps the last two labels, so `api-testnet.predict.fun` shows as **predict.fun** (full URL in the title). Demo imported markets link to `https://predict.fun` (they're illustrative, so no invented market pages). Local seed = the curated Predict.fun markets #0–#3 + community #4–#6 | e2e screenshot; demo `market-refund-minimum-1440.png` |
| Demo data v6 | `cubra.demo.v6`: the chess market (#11) is now Settled below the minimum, its claim (by the keeper) paid back 45.00, and its sealed bit decrypts to false for the demo wallet; markets #9, #10, #17 have a sealed bit that decrypts to true after a claim; an Open market past close reads as AwaitingOutcome; resolve/propose refuse before close; `isPublic` is always false | Demo Playwright run: Lakers claim → Payout 520.20, no refund line; Portfolio chess row → "Refunded: minimum not met", 45.00; Verify pass |

## CRITIQUE-01 (UI critic, Dec 22): status of each finding

| # | Finding | Status | How it was checked |
|---|---|---|---|
| B1 | Amount placeholder contrast | **Fixed.** `system.css` `.amt input::placeholder` and `app.css` `.min input::placeholder` are Steel (6.1:1 on Step 1, 6.5:1 on Night) | CSS; screenshots |
| B2 | Wallet connect error in red | **Fixed.** `.step-err` is Frost on Step 3 with the outline "!" (`Wallet.tsx`), same pattern as Create | Code; `var(--no)` in `app.css` now only colours the word "No" (`.n` in status lines and resolution rows) |
| M1 | Seal shows digits the user didn't type; cut short | **Fixed.** `SealingText` (Sealed.tsx) keeps typed characters in Frost and turns them into ice dots from the right, in place; the ticket holds the sealing view for 650 ms (`SEAL_HOLD_MS`). Also clamps the first frame (the critique's snippet threw "Invalid count value: -1" when the first rAF timestamp was earlier than `performance.now()`; the e2e caught it) | Frames recorded every rAF typing 1250: `1,250.00` → `1,250.0•` → `1,250.••` → … → `1•••••••` → 6 dots; no other digit appears; gold label stays "Encrypting your position" from the first frame |
| M2 | Content reads through mobile bars and Yes/No | **Fixed.** `system.css` re-synced from `mocks/cubra.css` v1.1 (bars at .97, Yes/No tints on an opaque Step 1 base, `details.acc[open]>summary small{display:none}`) | Diff against v1.1 is now only the header and `@font-face` lines |
| M3 | Selects 36 px on a lighter surface | **Fixed.** `select.select.inp` is 44 px, 15 px text, Night, `--line-2`, Frost border on focus; chevron kept | Create and Verify screenshots |
| M4 | Runs that outlive their screen end silently | **Fixed.** `data/runs.ts` (registry) + `components/RunToasts.tsx` (one region in Shell, reference markup from `mocks/states.html`): bottom right 24 px, 360 px, max 3, newest on top, progress and errors persist, success leaves after 6 s (paused on hover/focus), `role=status`/`alert`, exit fade 180 ms, reduced motion respected. `useRun` hands a run to the registry when its component unmounts (marked busy synchronously in the click handler, so an immediate navigation is covered). Every transaction names itself for the toast (bet, claim, claim all, shield, deposit, withdraw, unshield, test USDC, create, resolution steps, keeper steps, team actions); a run without a name only surfaces if it fails. In-ticket progress unchanged | e2e step above; `screenshots/toast-1440.png`, `toast-400.png` (above the tab bar) |
| M5 | First testnet encryption waits for the 2.9 MB worker | **Fixed (app side).** The app owns the worker URL in every build: plugin `cubra-zama-worker` (vite.config.ts) emits the SDK's `encrypt.worker.js` **unchanged** as a hashed asset in testnet builds and serves it as-is in dev; `zama.ts` passes it to `web({ offloadWorker })`. `usePrefetchEncryption` adds `<link rel="prefetch">` once, on testnet only, when a connected wallet opens a ticket (desktop ticket, or the mobile sheet) or Money; never on Markets, Portfolio or Verify. First encryption of a page load says "Loading encryption" on the button and "Loading encryption, once per browser" on the step. Caching: `public/_headers` (Cloudflare Pages / Netlify) sets `Cache-Control: public, max-age=31536000, immutable` on `/assets/*` and `no-cache` on `index.html`. Other hosts: Vercel, a `headers` rule for `/assets/(.*)` in `vercel.json`; nginx, `location /assets/ { add_header Cache-Control "public, max-age=31536000, immutable"; }`. The SDK is not patched | Testnet build: `sha256(dist/assets/encrypt.worker-D5nHhNI3.js)` = `86e94883…0985431` = `sha256(node_modules/@zama-fhe/sdk/dist/esm/encrypt.worker.js)` (anyone can compare with the npm tarball of `@zama-fhe/sdk@4.0.0-alpha.20`). Served by `vite preview`: no worker request on Markets after 3 s idle; a module worker started from the app's URL posts `zama-encrypt-worker-ready`. **Not run:** the prefetch with a connected wallet on chain 97 (no testnet contracts, no wallet in this sandbox) |
| m1 | Rules summary repeats the body | **Fixed** (v1.1 CSS line) | Screenshot |
| m2 | Vault copy ignores the phase | **Fixed**, and redone for H-02. Open: the minimum rule with the sealed refund. After close: "Betting is over. The pools stay sealed." + "Whether this market reached its minimum stays sealed too…". Voided (timeouts only): "No outcome came in time. Everyone gets their exact stake back. The pools stay sealed."; no min line. Settled: "Settled on sealed pools. The pools stay sealed, for good." + the sealed-minimum line | Demo screenshots of markets 10, 11, 15, 17 |
| m3 | Hide-my-side caption jumps 13 px | **Fixed** with the critic's fallback `.sw-row small{min-height:34px}`, keeping the QUALITY_BAR/CONFIDENTIALITY wording | Screenshot |
| m4 | Deposit and Withdraw don't seal | **Fixed.** The field turns into the same `SealingText` + "● Sealed in this browser" while it runs (650 ms minimum); the field keeps 44 px on mobile | Mid-seal frames at 1440 and 400 |
| m5 | 15 stops before the side picker | **Fixed.** Desktop market pages get a second skip link, "Skip to Take a position" (or "Skip to the market status" once betting is over), to the side column; DOM order unchanged | Keyboard: Tab, Tab → the skip link; Enter, Tab → radio "Yes" |
| m6 | Balance popover drops focus on Esc | **Fixed.** Esc, or an outside click on nothing focusable, returns focus to the chip | `document.activeElement` is the chip after Esc |
| m7 | Revealed hidden side looks like a public side | **Fixed** in Portfolio rows: `Yes` tag + "● Only you" (public sides keep "public"); the market card already did this | Code |
| m8 | Unlabelled identicon on "Outcome proposed" | **Fixed.** "The creator [identicon] 0x5ea1…b4a7 proposed Yes." | Screenshot |
| m9 | Resolution shows three empty messages | **Fixed.** Nothing waiting → only the "Nothing to resolve" empty state | Code |
| m10 | Dangling separators on mobile | **Fixed** (critic's CSS) | CSS |
| m11 | Search: no way out; heavy ✕ | **Fixed.** Outline `x` (14 px, Steel, Frost on hover) replaces the native cancel button; the empty state reads "No markets match “…”" with one ghost "Clear search" (query and category) | Code |
| m12 | A lone dot for the network on mobile | **Fixed.** Below 900 px the chip shows a word: "Local", "Testnet", "Demo" (or "Wrong network") | 400 px header screenshot fits |
| m13 | Hero eclipse breathes | **Fixed.** Static `drop-shadow(0 0 44px rgba(142,170,220,.14))` | CSS |
| m14 | Portfolio consistency, claimed rows, local hint | **Fixed.** Both sealed cards use a text "Reveal" at the end of the dots row (the confidential card gets "Move into Cubra" → `/money#add`); claimed rows say "Paid to your balance" / "Refunded to your balance" (changed with claimFor: the keeper may have claimed it); local disconnected hint is the critic's line | Demo Settled tab |
| Ruling 2 | The source host next to Source market | **Kept**, inside the link ("Source market · predict.fun ↗") so screen readers hear it | Code; screenshots |

## Challenger findings for the app (review/challenge/FINDINGS.md)

| # | Status |
|---|---|
| M-05 "costs the same gas" | **Removed from the app.** `FAILED_BET` now says the bet doesn't revert and emits the same events, and that equal gas is not measured on BSC testnet yet (it differs on the local node). |
| M-05 permit scope and key lifetime | **Fixed** (checked on the local node: reveal 25.00 → Reset private state → dots → reveal again asks for a new permit and shows 25.00, no console errors). Copy names "the Cubra contracts and your cUSDC". `transportKeyPairTTL` is set to the permit's lifetime (1 day = 86 400 s; SDK default was 30 days), and the copy says the permit and its key both last 1 day. "Reset private state" now calls `sdk.permits.clear()` (permits and the key pair) instead of `revokePermits()` (permits only). |
| M-01 near-minimum warning | **Built.** The ticket shows a calm Frost note with an info icon while fewer than 10 distinct addresses have bet in the market (the contract's `bettorCount(id)` view): "Few wallets have bet here so far. With so few bettors, your side or stake may be worked out from payouts." It never shows the number. Where the app can't count (demo, or a failed read), it shows the general line "In a market with few bettors, your side or stake may be worked out from payouts." |
| M-01 / M-05 docs | **Done by the coordinator** in `docs/CONFIDENTIALITY.md` (gas, permits, the few-bettors note); the app's lines match it. |
| M-05 "the Cubra team can't decrypt" | **True now and kept** (C-01 fixed: the vault is bound once to CubraMarkets and has no owner). Verify shows the live checks that back it. Lines: `lib/privacy.ts` `CANNOT_DECRYPT`, `components/WhoCanSee.tsx`. |
| L-03 cash-out timing | **Fixed.** Cash out shows "The unshield amount is public. Don’t unshield the exact amount you just withdrew, and wait a while between the two, or the withdrawal amount can be linked." Nothing is pre-filled (Max fills only on click). |
| M-02 claim events sort bettors | **Wired** (claimFor): see below. |

## Contract changes wired (docs/interfaces/CHANGES.md, Dec 22)

| Change | In the app | Checked |
|---|---|---|
| ABIs | `src/lib/abi.ts` is now **generated** from `contracts/exports/abi/*.json` by `npm run gen:abi` (`scripts/gen-abi.mjs`, viem/abitype `formatAbi`): every function, event and error of CubraMarkets and CubraVault, with the source files' sha256 and the contracts commit in the header. `setMarket` and `MarketAuthorized` are gone; `bindMarkets`, `markets()`, `owner()`, `pendingOwner()`, `claimFor`, `settlementTimeout()`, `setSettleStepsPerTx` and all `Cubra*` errors are in. Contract errors now get named messages (`CubraAlreadyClaimed`, `CubraTooEarly`, `CubraWrongState`, …) instead of "The contract refused it" | typecheck; e2e |
| C-01 vault binding | Verify → **Vault binding**: live reads (every 30 s) of `vault.markets()`, `vault.owner()`, `vault.pendingOwner()`, `markets.vault()`, each Pass or "Doesn't match" (Frost "!", never red), and why it matters: "binding works once, and it gave up the vault’s ownership in the same transaction. So no one, the Cubra team included, can add another contract with access to balances…". Demo mode says it's simulated. "The Cubra team can't decrypt" kept | e2e: 4 × Pass |
| M-02 claimFor | `actions.claim` reads `positionOf(...).claimed` first: already claimed → no transaction, "Paid to your Cubra balance. It was claimed for you first, so nothing was sent." If the keeper's claimFor lands between the read and the claim, the revert is caught, `claimed` re-read, same message. Claimed positions (Market and Portfolio) say "Paid to your Cubra balance, sealed. Ready to reveal." with the payout reveal (`payoutOf`) and **no** Claim button; Claim shows only while unclaimed ("Not paid yet."). Claim all skips paid positions. Unclaimed positions refetch every 15 s so a keeper claim shows up. Status card on a settled market (H-02 wording): "Each bettor is paid to their Cubra balance, sealed: a payout, or their exact stake if the market missed its minimum. Only they learn which. The keeper pays everyone; you can also claim your own." | e2e (#4 paid by keeper; #3 race, nonce unchanged); demo market 17 |
| H-01 voids from Resolved/Settling | Phases unchanged (Voided is a state). Why a market was cancelled comes from `reads.voidReason` (reworked for H-02, see below). Copy: tag and status title "No outcome in time, refunds" (same calm styling), lines per cause ("The outcome was set, but settlement didn’t finish within 30 days." / "No outcome came within 30 days of close."), timeline "No outcome in time · Settlement didn’t finish". `voidableAfter` is read only in Awaiting, Challenged, Resolved and Settling (never while Proposed); past it the status card (Resolve for Awaiting/Challenged, Team tools' keeper rows for Resolved/Settling) offers "Cancel with refunds" (`finalize`) | e2e (market C); demo market 17 |
| L-01 bonds on a challenge timeout | Market Rules (community), Create bond box, Resolve and the status card's Challenged line: "If a challenge is still undecided 30 days after close (H-02: was "after the minimum check"), the market can be cancelled with refunds and the creator gets both bonds." Create also: bond "Returned if your outcome stands or the market is cancelled", and "Miss your deadline, and the team multisig can post the outcome and keep your bond" | Demo screenshots `market-challenged-*` |
| L-02 first block | `bet` simulates first; on `CubraTooEarly` the button says "Market opens in a moment" and waits up to 8 s for the next block, then sends. If none comes: "Market opens in a moment. Betting starts one block after a market is created. Try again in a few seconds. Nothing was sent." | e2e step L-02 |
| L-05 Ownable2Step | `pendingOwner()` is part of the binding check | e2e |
| `bettorCount(id)` view | The few-bettors note reads the contract's `bettorCount(id)` view (landed in `contracts/exports` at 20:47; `abi.ts` regenerated). No log dependency for it any more, so it works on the public testnet RPC; the log-based counter was removed. Logs are used only to tell which timeout cancelled a market and, on Verify, to count public-decryption grants | e2e: note shown, count from the view |

## Known gaps

- **BSC testnet not run**: no Cubra contracts on chain 97 yet. The testnet build uses the SDK's web relayer; relayer CORS and real KMS timings are untested from a browser.
- If a route change waits on a lazy page chunk (first visit to Portfolio in a session) and the run finishes during that wait, the result shows on the old page for that moment and no toast follows.
- Portfolio "Activity" tab and the "2 bets, last 19 Dec" line need event logs; not built.
- `dist/` also carries the SDK's own re-bundled worker (`assets/encrypt.worker-DNL0dSxA.js`): Vite emits it from the SDK's default `new Worker(new URL(...))`. The app never loads it (it passes its own URL); removing it would mean patching the SDK.
- Demo markets use real team and company names in sample questions.
- **Which timeout cancelled a market, on testnet without logs:** with no settlement steps run, the views can't tell
  the resolution timeout from the settlement timeout, so the app says "No outcome in time, refunds" for both (true
  either way). A `MarketView.resolvedAt` would settle it; logs (`VITE_LOGS_FROM_BLOCK`) do too.
- **Nothing is public, on testnet without logs:** the live check covers the sealed values the contracts hold now (views).
  Grants on earlier values (each bet replaces the pool handles) are in the ACL's events; the page says so and points to
  `npm run verify:acl` in services/ (an RPC with logs, or `VITE_LOGS_FROM_BLOCK` plus such an RPC, makes the app do it too).
- `docs/CONFIDENTIALITY.md`'s founder-decision box (top) still says a small market "is cancelled and everyone is
  refunded"; §3, §4 and §7 describe H-02 (settles, refunds through the claim). The app follows §3, §4 and §7.
- `docs/CONFIDENTIALITY.md` §3 says the payout is decryptable "After you claim"; with claimFor it is "after it’s
  claimed, by you or the keeper". The app's "Your payout" row keeps the doc's wording until the doc owner changes it.
- The main bundle grew ~10 kB (603 → 614 kB, gzip 177 → 179 kB): the generated ABI lists every event and error.
- Phase 2 adds ~32 kB to the main bundle with the flag off (613 → 644 kB, gzip 179 → 186 kB): the demo rounds, round
  views and ABI, the profile store, and the new `ICubraVaultRounds.json` export that the exports glob pulls in. Screens
  and copy drop out of flag-off builds; key derivation (secp256k1) and the profile SDK load only when a profile opens.
- Phase 2: the profile's pending rounds live in this browser's localStorage (round numbers, a one-time index or a
  typed address). Another device sees its profile but not those pending claims and payouts until the same rounds are
  entered again; a "find my rounds" from `DepositedToRound` logs would need an RPC with logs.
