# App status

> Kept current by the frontend agent. The UI critic starts Phase B from this file.
> Last update: Dec 22, 2026 (late evening). All screens built; Phase 1 runs end to end through the app on a local node.
> CRITIQUE-01 (UI critic) and the challenger's app items M-01, M-05, L-03 are addressed: see the tables below.
> The contract round of Dec 22 (C-01 vault binding, M-02 claimFor, H-01 settlement-timeout voids, L-01 bonds,
> L-02 first block, L-05 Ownable2Step) is wired: see "Contract changes wired".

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
SHOTS_LOCAL_ACCOUNT=2 node scripts/shots.mjs http://localhost:5174      # local-node screenshots → screenshots/local-*.png
```

Demo mode: "Connect wallet" offers a "Demo wallet"; the screenshot script starts connected. The demo wallet is also
admin and oracle, so Team tools can be reviewed. "Reset" in the demo bar restores the sample data.

## Screens (all built)

| Route | What's there |
|---|---|
| `/` | Hero (field, eclipse, facts), Imported/Community tabs, category chips, search ("/" focuses), sort, cards with every state line from QUALITY_BAR 5.3, skeletons, empty states |
| `/market/:id` | Crumbs, header, sealed vault, timeline (voided branch, "Step 41 of 64"), Rules (source as a quiet "Source market" link) and Who-can-see-what accordions (open desktop, closed mobile), ticket (radiogroup with arrows, Hide my side on by default, amount presets, Max after reveal, validations, honest steps, wallet prompt, success and declined states), Your position (Reveal/Hide, claim payout or refund), status card with the public keeper steps when betting is over; mobile action bar + bottom sheet |
| `/portfolio` | Three balance cards with Reveal/Hide, claim bar ("Claim all"), Open/Settled tabs, position table with per-row Reveal |
| `/money` | Where-your-funds-are strip (USDC public → cUSDC sealed → Cubra sealed), "Add funds privately" (shield, deposit) and "Cash out" (withdraw, unshield) steppers, each with its public line; "Get 100 test USDC"; timing tip |
| `/create` | One column, inline validation, bond summary (public), gold "Create market", live card preview |
| `/resolve` | Community and imported markets waiting for an outcome: propose (creator), challenge (bond, public), finalize, countdowns as text |
| `/team` | Admin/oracle only (nav item appears for those wallets): post imported outcomes, decide challenges, overdue outcomes, import a market, keeper steps |
| `/verify` | Network and contract addresses (copy, BscScan + Sourcify on testnet), **Vault binding** (live: `vault.markets()` = CubraMarkets, `vault.owner()` = 0x0, `vault.pendingOwner()` = 0x0, `markets.vault()` = CubraVault, each Pass or "Doesn't match", and why it matters), the full Phase 1 who-can-see table, **Run the ACL check** (reads Zama's ACL for pools, counts, multiplier, the minimum bit and your own stakes), how it works, limits and trust, how to reproduce |
| `*` | Not found |

Header: balance chip opens a popover (Cubra balance, wallet cUSDC, Reveal, "Add funds privately"); account menu has
copy, View on BscScan (testnet), Hardhat account switch (local), **Reset private state** (forgets revealed values and
clears this browser's Zama permits and decryption key pair), disconnect. Back button on mobile market pages. Tab bar on mobile list screens.

## Wired to the real contracts (local node)

`app/scripts/e2e-local.mjs` drives the app itself in Chromium (Zama SDK 4.0.0-alpha.20, cleartext transport) against a
local Hardhat node. Last run Dec 22, 21:02, on a fresh node of mine (8546), contracts as built at 20:52 (identical
ABI to `contracts/exports` of 20:47, with `bettorCount`/`bettorsOf`), **103 s, all checks passed, no console
errors**:

- six accounts: Get test USDC → shield 50 → deposit 20 → bet on market 3 (hidden Yes 5, public Yes 5, hidden Yes 10,
  hidden No 5, public No 5, hidden No 10) and 1 each, hidden, on market 4 (3 Yes, 3 No);
- the ticket shows the few-bettors note on the empty market (CHALLENGE M-01), now from the `bettorCount(id)` view;
- #7 places its bet and leaves for Markets in the same instant: the toast shows "Position sealed · View market",
  then dismisses itself (CRITIQUE-01 M4; `screenshots/e2e/01b-toast-after-leaving.png`);
- #2 reveals its position (permit signature + user decryption): Stake 5.00, Side Yes;
- node time past close; "Start the minimum check" and "Finish the minimum check" from the app on both markets → minimum met;
- oracle resolves both Yes; "Run settlement steps" ×5 on market 3 only → Payouts open (market 4 is left unsettled);
- **keeper claimFor (M-02)**: account #8 sends `claimFor(3, #4)` as the keeper service would. #4's position reads
  "Paid to your Cubra balance, sealed. Ready to reveal.", no Claim button; Reveal → **Payout 20.00**
  (`e2e/03b-paid-by-keeper.png`);
- **claimFor while the Claim button is on screen**: #3 loads the market (Claim payout shown), the keeper's claimFor
  lands, #3 clicks Claim → "Paid to your Cubra balance. It was claimed for you first, so nothing was sent."; #3's
  nonce is unchanged (no transaction) (`e2e/03c-claim-after-keeper.png`);
- #2 claims and reveals **Payout 10.00** (40 total ÷ 20 on Yes × 5); #5 claims and reveals **0.00**; #2's Cubra
  balance reveals **24.00** (20 − 5 − 1 + 10);
- **settlement timeout (H-01)**: node time +31 days; market 4 (Resolved, never settled) offers "Cancel with refunds";
  after it: status "No outcome in time, refunds", "The outcome was set, but settlement didn’t finish within 30 days.
  Everyone gets their exact stake back, sealed. The pools stay sealed.", timeline "Settlement didn’t finish"; #2
  claims the refund and reveals **Refund 1.00** (`e2e/06-timeout-refund.png`);
- **vault binding (C-01)** on Verify: all four checks Pass (`e2e/07-vault-binding.png`);
- **L-02**: a market created by account #0, then #2 bets at once: the simulation on `latest` reverts `CubraTooEarly`,
  the button says "Market opens in a moment", and on this quiet node (no new block in 8 s) the ticket shows the calm
  "Market opens in a moment … Nothing was sent." (no block mined meanwhile); after one block, "Try again" places the
  bet (`e2e/08-market-opening.png`).

The 31-day jump needs one test-only step: user-decryption permits are checked against block time and the SDK dates
them by the browser's clock, so the script sets the browser clock to the chain's (`page.clock.install`). Without it
the reveal fails with an expired permit. Real chains need nothing.

Run it: start a fresh node of your own (`cd contracts && npx hardhat node --network hardhatMainnet --port 8546`), then
`node scripts/local-deploy.mjs http://127.0.0.1:8546 --seed` (writes `.env.local-node.local`; binds the vault with
`bindMarkets` in the current contracts, `setMarket` in older builds; seeds 5 markets, the last two closing in 2 h),
the app in `--mode local-node` on 5174, then `node scripts/e2e-local.mjs`. Screens of the run: `screenshots/e2e/`.

The app also runs against the services stack (`screenshots/local-*.png`: 28 seeded markets, bettor #2 connected).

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
| m2 | Vault copy ignores the phase | **Fixed.** Open: unchanged. Closed/checking: "Betting is over. The pools stay sealed." + "Checking privately for 3 or more bettors on each side…". Awaiting → settling: "Minimum met: 3 or more on each side." Voided: the critic's line (or, for a timeout void after the minimum was met, "No outcome came in time…"); no min line. Settled: "Settled on sealed pools. The pools stay sealed, for good."; no min line. The status card's voided line follows the same split | Demo screenshots of markets 10, 11, 15 |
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
| Ruling 2 | "polymarket.com" next to Source market | **Kept**, now inside the link ("Source market · polymarket.com ↗") so screen readers hear it | Code |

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
| M-02 claimFor | `actions.claim` reads `positionOf(...).claimed` first: already claimed → no transaction, "Paid to your Cubra balance. It was claimed for you first, so nothing was sent." If the keeper's claimFor lands between the read and the claim, the revert is caught, `claimed` re-read, same message. Claimed positions (Market and Portfolio) say "Paid to your Cubra balance, sealed. Ready to reveal." with the payout reveal (`payoutOf`) and **no** Claim button; Claim shows only while unclaimed ("Not paid yet."). Claim all skips paid positions. Unclaimed positions refetch every 15 s so a keeper claim shows up. Status card on a settled market: "Payouts go to each bettor’s Cubra balance, sealed. The keeper pays everyone; you can also claim your own." | e2e (#4 paid by keeper; #3 race, nonce unchanged); demo market 17 |
| H-01 voids from Resolved/Settling | Phases unchanged (Voided is a state). Why a market was cancelled comes from `reads.voidReason`: `settleDone > 0` → settlement timeout; with logs, `MinimumCheckFinalized(met)` + `Resolved` events; without logs, community markets via `deadlines().proposeBy` (set only when the minimum was met); else unknown. Copy: tag and status title "No outcome in time, refunds" (same calm styling), lines per cause ("The outcome was set, but settlement didn’t finish within 30 days." / "No outcome came within 30 days of the minimum check." / "The minimum wasn’t met. Nothing was revealed."), timeline "No outcome in time · Settlement didn’t finish". `voidableAfter` is read only in Awaiting, Challenged, Resolved and Settling (never while Proposed); past it the status card (Resolve for Awaiting/Challenged, Team tools' keeper rows for Resolved/Settling) offers "Cancel with refunds" (`finalize`) | e2e (market 4); demo market 17 |
| L-01 bonds on a challenge timeout | Market Rules (community), Create bond box, Resolve and the status card's Challenged line: "If a challenge is still undecided 30 days after the minimum check, the market can be cancelled with refunds and the creator gets both bonds." Create also: bond "Returned if your outcome stands or the market is cancelled", and "Miss your deadline, and the team multisig can post the outcome and keep your bond" | Demo screenshots `market-challenged-*` |
| L-02 first block | `bet` simulates first; on `CubraTooEarly` the button says "Market opens in a moment" and waits up to 8 s for the next block, then sends. If none comes: "Market opens in a moment. Betting starts one block after a market is created. Try again in a few seconds. Nothing was sent." | e2e step L-02 |
| L-05 Ownable2Step | `pendingOwner()` is part of the binding check | e2e |
| `bettorCount(id)` view | The few-bettors note reads the contract's `bettorCount(id)` view (landed in `contracts/exports` at 20:47; `abi.ts` regenerated). No log dependency for it any more, so it works on the public testnet RPC; the log-based counter was removed. Logs are now used only to tell why a market was cancelled | e2e: note shown, count from the view |

## Known gaps

- **BSC testnet not run**: no Cubra contracts on chain 97 yet. The testnet build uses the SDK's web relayer; relayer CORS and real KMS timings are untested from a browser.
- If a route change waits on a lazy page chunk (first visit to Portfolio in a session) and the run finishes during that wait, the result shows on the old page for that moment and no toast follows.
- Portfolio "Activity" tab and the "2 bets, last 19 Dec" line need event logs; not built.
- `dist/` also carries the SDK's own re-bundled worker (`assets/encrypt.worker-DNL0dSxA.js`): Vite emits it from the SDK's default `new Worker(new URL(...))`. The app never loads it (it passes its own URL); removing it would mean patching the SDK.
- Demo markets use real team and company names in sample questions.
- **Why an imported market was cancelled, on testnet without logs:** the views can't tell "minimum not met" from a
  timeout for imported markets with no settlement steps run, so the app says "Cancelled. Refunds open." A
  `MarketView.resolvedAt` / `awaitingSince` (or a void-reason view) would settle it; logs (`VITE_LOGS_FROM_BLOCK`) do too.
- `docs/CONFIDENTIALITY.md` §3 says the payout is decryptable "After you claim"; with claimFor it is "after it’s
  claimed, by you or the keeper". The app's "Your payout" row keeps the doc's wording until the doc owner changes it.
- The main bundle grew ~10 kB (603 → 614 kB, gzip 177 → 179 kB): the generated ABI lists every event and error.
