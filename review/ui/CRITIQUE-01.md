# Cubra UI critique 01

> 22 Dec 2026, by the UI critic. The real app against `QUALITY_BAR.md` (now v1.1).
> Screenshots: `review/ui/critique-01/` (named in each finding). Harness scripts: `review/ui/critique-01/tools/`.

## How this was run

- Chain: `services/` `npm run dev:stack -- --port 8550 --no-app --detach` (contracts, 25 imported + 3 community markets, 30 demo bets, keeper).
- App: production build of `app/` (`vite build --mode local-node`, output outside the repo), served by `vite preview` on 5199 with `VITE_LOCAL_RPC=http://127.0.0.1:8550` passed as an environment variable. No file was written in `app/`.
- Browser: Chromium 158 (Playwright). 1440 x 900 and 400 x 860, DPR 1 for full pages, DPR 2 for detail crops. Hardhat accounts #1 (oracle), #2, #3 (bettors), #8 (creator), #10 (newcomer).
- States produced on the node: open, closing soon, awaiting outcome (#2), outcome proposed (#25), voided (#4 to #9), payouts open (#0, #1, #3), claimed. "Settling" (step N of M) was not captured: the keeper finished settlement inside one poll every time.
- Checked: every screen at both widths; keyboard walk on the market page; side picker arrows; switch; bet flow; seal and reveal frame by frame (text recorded every animation frame); balance popover; account dialog; mobile sheet; Money shield and deposit; claim all and payout reveal; Create validation; Verify ACL check; reduced motion; an automated text-contrast pass over 11 screens; first paint and Zama WASM cost under network throttling.
- Console: no errors or warnings on any screen or flow.

## Verdict

The app is close to the bar. `app/src/styles/system.css` is identical to `mocks/cubra.css` (same bytes once the header comment and `@font-face` lines are removed), and every item in `NOTES-FOR-FRONTEND.md` is in. No odds, ratios, counts or activity anywhere. Pools say "Nobody" in every state. All text passes contrast except one placeholder. Focus is a 2 px Frost ring on every stop. Dialogs and the sheet hand focus back. The field draws a still frame under reduced motion. Settlement states are complete and honest.

What's left is a short list. Four of these come from my own reference: the placeholder colour, the translucent mobile bars, the duplicated accordion summary, and the shrinking seal frames. I have fixed them in `mocks/cubra.css` / `cubra.js` (marked `v1.1`), so the frontend can copy those lines.

Severity follows QUALITY_BAR 13: **Blocker** (Section 12 rule, contrast fail on text, broken 400 px, inaccessible core flow), **Major** (users will notice: misaligned, missing state, janky motion), **Minor** (polish).

---

## Findings

### B1 · Blocker · Amount placeholder fails contrast (and the ruling on question 1)
**Shot:** `critique-01/f03-placeholder-ticket.png`, `critique-01/f03-placeholder-money.png`.
**What:** `0.00` in `#3A4766` measures 2.05:1 on Step 1 (ticket well) and 2.18:1 on Night (Money). It is the format hint for the main input, so it is text. QUALITY_BAR 13 makes a text contrast fail a blocker. That colour came from my reference.
**Fix:**
- `system.css:348`: `.amt input::placeholder{color:var(--steel)}` (6.09:1 on Step 1).
- `app.css:182`: `.min input::placeholder{color:var(--steel)}` (6.48:1 on Night).

Typed values stay Frost (16.9:1), so the placeholder still reads as a hint. Create and Team already use Steel. Don't pick a dimmer in-between grey: `#6B7796` passes on Night but fails on Step 1 (4.24:1).

### B2 · Blocker · Wallet connect error is red
**Shot:** none; it only shows on a failed connection. Code: `components/Wallet.tsx:214`, `app.css` `.step-err`.
**What:** `.step-err{color:var(--no);background:var(--no-tint)}`. Section 12 says "Red for errors" is never allowed, and 5.9 says errors are Frost with an outline "!".
**Fix:** reuse the Create pattern.
- CSS: `.step-err{display:flex;gap:8px;align-items:flex-start;font-size:13px;line-height:18px;color:var(--frost);padding:10px 12px;border-radius:var(--r-sm);background:var(--s3)}`.
- Markup: `<p className="step-err" role="alert"><span className="bang">!</span>{err}</p>`, with `.step-err .bang` styled like `.field-err .bang`.

### M1 · Major · The seal shows digits the user never typed, and gets cut short
**Shot:** `critique-01/f01-seal-shows-wrong-digits.png`. Recorded frames, typing 1250:
```
70ms  seal=[1,250.00]  gold=[Encrypting your position]
357ms seal=[1,250.63]
394ms seal=[1,258.5]   gold=[Confirm in your wallet]
423ms seal=[1,252.4]
445ms (success state replaces the ticket)
```
**What:** `SealingText` (`components/Sealed.tsx:156`) keeps the left part, replaces the next 3 characters with random digits, and drops the rest. With the "● Sealed" badge already showing, "1,252.4" reads as the amount changing. This is the one animation that has to explain encryption. On a fast chain the success state also replaces it at about 450 ms, before the 600 ms finish. My reference `seal()` shrank the text too (with glyphs). QUALITY_BAR 8.4 now spells out the exact frames.

**Fix:**
- In `Sealed.tsx`, replace the `SealingText` body:
  ```tsx
  export function SealingText({ text, size = 'mid' }: { text: string; size?: 'big' | 'mid' }) {
    const [n, setN] = useState<number | null>(() => (reducedMotion() ? null : text.length));
    useEffect(() => {
      if (reducedMotion()) return;
      let raf = 0;
      const t0 = performance.now();
      const step = (t: number) => {
        const k = Math.min(1, Math.max(0, (t - t0) / 600)); // clamp: the first rAF time can be earlier than t0
        if (k < 1) { setN(Math.ceil((1 - k) * text.length)); raf = requestAnimationFrame(step); } else setN(null);
      };
      raf = requestAnimationFrame(step);
      return () => cancelAnimationFrame(raf);
    }, [text]);
    if (n !== null)
      return (
        <span className="sealing num" aria-hidden="true">
          <span className="kept">{text.slice(0, n)}</span>
          <span className="scr">{'•'.repeat(Math.max(0, text.length - n))}</span>
        </span>
      );
    return <Dots size={size} label="Sealed in this browser" />;
  }
  ```
- CSS: `.sealing .kept{color:var(--frost)}`. `.scr` is already ice at 85%.
- In `Ticket.tsx`, hold the sealing view for the full animation. Set `const [hold, setHold] = useState(false)`. In `place()`, call `setHold(true); setTimeout(() => setHold(false), 650)`. Render the success state only when `run.stage === 'done' && !hold`.

### M2 · Major · Content reads through the mobile tab bar and action bar, including the Yes and No buttons
**Shot:** `critique-01/f02-mobile-bars-bleed.png`, `critique-01/f02-mobile-actbar-bleed-400.png`. "Open Settled", "Payouts · Claim yours", "Rules" and a whole sentence show through the bars, and through the Yes and No buttons, which are 10% tints over a 90% bar.
**What:** my reference used `rgba(5,7,13,.86)` and `.9` with tinted, see-through buttons. Even where the blur renders, 10 to 14% of the content stays visible, and text under the primary action looks broken.
**Fix:** copy the v1.1 lines from `mocks/cubra.css` into `system.css`:
- `.tabbar` and `.actbar` backgrounds become `rgba(5,7,13,.97)`.
- Add:
  ```css
  .actbar .sbtn.yes{background:linear-gradient(var(--yes-tint),var(--yes-tint)),var(--s1)}
  .actbar .sbtn.no{background:linear-gradient(var(--no-tint),var(--no-tint)),var(--s1)}
  .actbar .sbtn.yes:hover{background:linear-gradient(rgba(63,210,139,.15),rgba(63,210,139,.15)),var(--s1)}
  .actbar .sbtn.no:hover{background:linear-gradient(rgba(242,97,94,.15),rgba(242,97,94,.15)),var(--s1)}
  ```
- Result in the reference: `critique-01/f02-fix-reference-actbar-400.png`.

### M3 · Major · Selects are 36 px next to 44 px inputs, on a lighter surface (Create, Verify)
**Shot:** `critique-01/f05-select-height.png`, `critique-01/05-create-1440.png`, `critique-01/08-verify-1440.png`.
**What:**
- Measured: the Category select is 36 px and 13 px text on Step 1. The inputs beside it are 44 px and 15 px on Night.
- The Verify ACL select is 36 px beside a 44 px gold button.
- `select.select` (`app.css`) outranks `.inp`.

**Fix:** add after `select.select`:
`select.select.inp{height:44px;font-size:15px;background-color:var(--night);border:1px solid var(--line-2);border-radius:var(--r-md);padding-left:12px}`.
Keep the chevron: set `background-color`, not the `background` shorthand.

### M4 · Major · A transaction that outlives its screen ends silently (ruling on question 3)
**Shot:** none; code. `data/hooks.ts:175-210`.
**What:** `useRun` drops every stage, the success and the error once its component unmounts (`if (mounted.current)`). If someone leaves the market page during "Encrypting" or "Confirm in your wallet", the bet still goes through, but nobody is told. If it fails, the error disappears. On BSC testnet, encryption plus wallet confirmation takes seconds, so this will happen.
**Ruling:** progress inside the ticket is the spec and is acceptable. Not having toasts at all is acceptable for now. Losing the outcome is not. QUALITY_BAR 5.10 (v1.1) states the minimum.
**Fix (small):**
- A module-level registry: `data/runs.ts` with `put(run)`, `subscribe`, `dismiss`.
- In `useRun`, when `mounted.current` is false, write stage, success and error there instead of returning early.
- One `<RunToasts/>` in `Shell` renders only those orphaned runs, per 5.10:
  - placement: bottom right, 360 px, Step 2;
  - roles: `role="status"` for progress, `role="alert"` for errors;
  - copy: "Position sealed · View market" or the 5.9 error copy.
- About 60 lines. No toast library.

### M5 · Major · First encryption on testnet waits for a 2.9 MB worker holding both TFHE versions (performance)
**Measured:**

| What | Raw | gzip | Localhost | Fast 4G (9 Mbps) | Slow 4G (1.6 Mbps) |
|---|---|---|---|---|---|
| First paint, Markets, mobile, 4× CPU | | | | FCP/LCP 0.83 s | 2.05 s |
| `index.js` (app) | 599 kB | 173 kB | | done 0.40 s | 1.46 s |
| `ZamaBridge.js` (SDK JS, loaded on idle after paint) | 750 kB | 203 kB | | done 2.6 s | 4.8 s |
| `encrypt.worker.js` (testnet encryption; both TFHE 1.5.3 and 1.6.2 inlined as base64) | 4.88 MB | 2.86 MB | 0.16 s | **2.7 s** | **14.5 s** |
| CPU after download: base64 decode + gunzip + compile one WASM | | | 55 ms | | about 200 ms at 4× CPU |
| Main-thread `tfhe_bg.wasm.base64` (version-keyed, at most one loads) | 1.74 MB | 1.31 MB | | 1.26 s | 6.7 s |

**Judgement:**
- First paint is fine. Deferring the SDK JavaScript to idle works.
- The "two copies" are two problems of different size:
  - On the main thread, the two `tfhe_bg.wasm.base64` chunks are separate dynamic imports keyed by version (`{"1.5.3": () => import(...), "1.6.2": () => import(...)}`). At most one ever loads, so that duplication costs nothing at runtime.
  - In the encrypt worker, both versions sit in one file, so every first encryption downloads both. About half of the 2.86 MB is never used. The worker compatibility table maps protocol 0.13.x to TFHE 1.6.2 canonical.
- On testnet, the first "Place sealed position" in a fresh browser pays 2.7 s (fast 4G) to 14.5 s (slow 4G) of download before encryption starts. On top of that come the FHE public key and CRS fetch from Zama's relayer. I could not measure that from here (no testnet contracts, external host).
- CPU cost is negligible; this is all network.
- Note: `vite preview` served the assets with `Cache-Control: no-cache`.

**Fix:**
1. **Cache once.** In deployment config, serve `/assets/*` with `Cache-Control: public, max-age=31536000, immutable` (hashed names make that safe). The cost is then paid once per browser, not once per visit.
2. **Warm on intent, not on load.** The app should own the worker URL: `web({ offloadWorker: workerUrl })`, which is already done in dev, with the `cubra-zama-worker` plugin emitting the file as a hashed asset in build too. Then, once a connected wallet opens a market ticket or Money on testnet, add `<link rel="prefetch" href={workerUrl}>`. Never on Markets, Portfolio or Verify (mobile data).
3. **Say it.** While the worker loads, the gold button already says "Loading encryption". Give the step a line: "Loading encryption, once per browser".
4. **Halve it upstream.** Ask Zama for a per-version worker, or check whether the SDK can build one. Do not hand-patch the SDK's worker file: judges should be able to diff our bundle against the published `@zama-fhe/sdk@4.0.0-alpha.20`.

QUALITY_BAR 11 is updated (v1.1) to allow the SDK JS on idle and to keep the worker on intent.

### m1 · Minor · Rules summary repeats the first line of the open body
**Shot:** `critique-01/f06-rules-summary-duplicate.png`. "Binance BTC/USDT one-minute highs through Dec 31 (ET)." appears twice on every desktop market page, because Rules is open by default.
**Fix:** `details.acc[open]>summary small{display:none}`. My reference bug; it is in `mocks/cubra.css` v1.1.

### m2 · Minor · The vault's copy ignores the market state
**Shot:** `critique-01/f07-vault-copy-after-close.png`, `critique-01/10-market-voided-1440.png`. A settled market still says "Bet what you believe." and describes the minimum as a future condition.
**Fix:** in `Market.tsx`, pick the last sentence and the min-rule line by phase:
- **open:** keep both.
- **closed / awaiting / proposed:**
  - last sentence: "Betting is over. The pools stay sealed.";
  - min-rule line: "Minimum met: 3 or more on each side." (from the public bit).
- **voided:**
  - last sentence: "The minimum wasn't met. Everyone gets their stake back; nothing was revealed.";
  - min-rule line: hide it.
- **settled:**
  - last sentence: "Settled on sealed pools. The pools stay sealed, for good.";
  - min-rule line: hide it.

### m3 · Minor · "Hide my side" off makes the ticket jump 13 px
**Shot:** `critique-01/f08-hide-switch-layout-shift.png`. "Everyone will see your side. Your amount stays sealed." wraps to two lines; the hidden text fits on one.
**Fix:** in `lib/privacy.ts:63`, `SIDE_SHOWN_SHORT = 'Everyone sees your side. Not your amount.'`. If CONFIDENTIALITY wording must stay, use `.sw-row small{min-height:34px}` instead.

### m4 · Minor · Deposit and Withdraw don't seal on screen
**Shot:** `critique-01/f09-deposit-no-seal.png`, `critique-01/i-money-add-filled.png`. The amount just clears. Deposit is encrypted in the browser exactly like a bet.
**Fix:** while the run stage is `encrypting`, render `<SealingText text={formatAmount(amount)} />` in the `.min` field in place of the input, and show `<SealedTag>Sealed in this browser</SealedTag>` beside the unit.

### m5 · Minor · Keyboard: 15 stops before the side picker on a market page
**Shot:** `critique-01/i-focus-ring-side-picker.png`. The walk goes:
1. skip link;
2. logo;
3. the 5 nav links;
4. balance;
5. account;
6. the 2 crumbs;
7. Rules;
8. Source market;
9. Who can see what;
10. Check it on-chain;
11. then Yes.

**Fix:** a second skip link on market pages only: `<a className="skip" href="#ticket">Skip to Take a position</a>`, with `id="ticket"` and `tabIndex={-1}` on the ticket heading. Keep the DOM order, since mobile depends on it.

### m6 · Minor · The balance popover drops focus on Esc
Measured: after Esc, `document.activeElement` is `body`. The Account dialog does it right.
**Fix:** in the popover's close handler, call `chipRef.current?.focus()` when it closed by Esc or by an outside click on nothing focusable.

### m7 · Minor · A revealed hidden side looks like a public side
**Shot:** `critique-01/f11-revealed-side-vs-public-side.png`. "Yes only you" and "Yes public" use the same tinted tag; only the Steel word differs. Stake in the same row uses "● Only you".
**Fix:** for a revealed private side, render `<span className="tag yes">Yes</span> <SealedTag>Only you</SealedTag>`. Keep "public" as is for public sides.

### m8 · Minor · An unlabelled identicon on the "Outcome proposed" card
**Shot:** `critique-01/f12-status-unlabelled-identicon.png`.
**Fix:** drop it from the header and put it in the line: "The creator <Identicon 16/> `0x2361…1e8f` proposed Yes."

### m9 · Minor · Resolution with nothing waiting shows three empty messages
**Shot:** `critique-01/06-resolve-empty-1440.png`.
**Fix:** when both lists are empty, render only the `Nothing to resolve` empty state, without the two section headers and their lines.

### m10 · Minor · Resolution meta separators dangle at line ends on mobile
**Shot:** `critique-01/06-resolve-400.png` (`0x2361…1e8f ·` then a break).
**Fix:** `@media(max-width:639px){.rs-meta .sep{display:none}.rs-meta{column-gap:12px;row-gap:2px}}`.

### m11 · Minor · Search: no way out of "Nothing matches", and the clear icon is a heavy glyph
**Shot:** `critique-01/f13-search-empty.png`.
**Fix:**
- Give the empty state one action, a ghost "Clear search" that empties the query and the category.
- Draw the clear button with the outline `x` icon (14 px, stroke 1.8, Steel; Frost on hover), not a bold ✕.

### m12 · Minor · A lone dot for the network on mobile
**Shot:** `critique-01/f14-mobile-lone-network-dot.png`. QUALITY_BAR 7: status is text, never a dot alone.
**Fix:** below 640 px, hide the network chip and show the network in the account sheet. Or keep a word: "Local" / "Testnet".

### m13 · Minor · The hero eclipse breathes
`app.css`: `.hero .ecl{animation:corona 6s …}`. QUALITY_BAR 8: the mark and its star never pulse.
**Fix:** remove the animation; keep a static `filter:drop-shadow(0 0 44px rgba(142,170,220,.14))`.

### m14 · Minor · Smaller copy and consistency items
- **Portfolio:** the Cubra balance card's Reveal is Steel text, the confidential card's is a ghost pill (`critique-01/03-portfolio-1440.png`). Use one pattern: a text "Reveal" at the end of the dots row on both.
- **Portfolio after "Claim all":** rows still say "payouts open" (`critique-01/03-portfolio-settled-revealed-1440.png`). Use `positionOf.claimed`: "Claimed" / "Refunded".
- **Disconnected ticket hint (local):** "No side is picked for you. Use a Hardhat test account…" is confusing. Use "Connect a Hardhat test account, or any wallet on the local node, to take a position."

---

## Ruling 2: "polymarket.com" next to "Source market"

**Keep it.** A plain host name is attribution, and attribution is the honest thing to show next to an imported question. The footer already says Cubra is not affiliated.

My Section 12 line said "the Polymarket name", which read literally would forbid it. I've amended it (v1.1):
- allowed: the plain lowercase host, in Steel, inside the Rules section only;
- not allowed: favicon, logo, brand colour, or the capitalised brand name;
- never on cards, the Markets list, the hero or share images.

What's built meets that. Optional accessibility polish: make the host part of the link's name (`Source market · polymarket.com ↗` as one link), so a screen reader hears where it goes.

## Drift: `system.css` against `mocks/cubra.css`

- **`system.css`:** no drift. Normalised, the two files have the same MD5.
- **`NOTES-FOR-FRONTEND.md`:** every item is in:
  - mobile header;
  - market order under 900;
  - hero at 640;
  - vault overlay and `p.minrule`;
  - accordion summaries, closed on mobile;
  - `.tl` margin;
  - `.scr`;
  - reveal digits;
  - `ice={false}` on both fields;
  - the copy fixes.
- **`app.css` (312 lines of app additions):** drift lives here. Off-bar items:
  - `.step-err` red (B2);
  - `.min input::placeholder` (B1);
  - `select.select` height and surface (M3);
  - `.hero .ecl` animation (m13).

  Everything else in it uses the tokens.
- **New in the reference (v1.1), to copy into `system.css`:**
  - placeholder Steel;
  - opaque `.tabbar` / `.actbar` with solid-based `.sbtn` in the action bar;
  - `details.acc[open]>summary small{display:none}`.

  `mocks/cubra.js` `seal()` now does the exact v1.1 frames.

## Keep as is (good work)

- **Bet flow:**
  - radiogroup with arrow keys;
  - Space on the switch;
  - live "The public sees" line;
  - the under-minimum hint in Fog with an info icon (no red);
  - gold label tracks real stages;
  - honest timings: "Side and amount sealed 0.5 s · Confirmed in your wallet 0.1 s".
- **Reveal:**
  - permit copy from the real SDK TTL ("expires in 1 day");
  - digit reveal in 600 ms, ice to Frost;
  - Hide.
- **Settlement:**
  - full state coverage, with the voided branch in the timeline;
  - "Pool sealed, for good" on final cards;
  - claim, then payout reveal (13.67 cUSDC on #0).
- **Cards:** the whole card is one click target (stretched link, pointer everywhere), Yes and No sit above it, and the hover lift and corona are as specified.
- **Verify:** the ACL check output is exactly what a judge needs (`critique-01/08-verify-acl-output.png`).
- **Create:** validation in Frost with "!" (`critique-01/05-create-validation.png`).
- **Accessibility:**
  - mobile sheet: Yes preselected, focus to the heading, Esc returns focus to the Yes button (`critique-01/i-mobile-sheet.png`);
  - reduced motion: the canvas is identical over 1.2 s and the shimmer is off.
- **Performance:** first paint 0.83 s on fast 4G at 4× CPU, with the SDK deferred.

## Screens (both widths)

`01-markets` · `02-market-open` (+ `-400-fold`) · `03-portfolio` (+ `-settled-revealed`) · `04-money` · `05-create` · `06-resolve` (+ `-empty`) · `07-team` · `08-verify` · `09-notfound` · `10-market-settled / -voided / -proposed / -awaiting`. Interaction shots start with `i-`; finding evidence starts with `f`.

## Top 5

1. **B1 + B2, two-line fixes:** placeholder to Steel (`system.css:348`, `app.css:182`); wallet error to Frost with "!" (`.step-err`). These are the only rule breaks.
2. **M1, the seal:** right-to-left ice dots in place, no invented digits, hold 600 ms before success. It is the product's signature moment, and today it shows a wrong amount for a frame.
3. **M2, mobile bars:** opaque `.tabbar` / `.actbar` and solid-based Yes and No (copy the v1.1 lines). Text under the primary action is the most visible flaw at 400 px.
4. **M5, Zama worker:** immutable caching plus a prefetch on intent through an app-owned `offloadWorker` URL. Otherwise the first testnet bet waits 2.7 to 14.5 s before encryption starts, and half of that download is a TFHE version we don't use.
5. **M4, orphaned runs:** a small registry and one toast region, so a bet or deposit that finishes, or fails, after the user leaves the page is never silent.
