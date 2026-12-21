# Cubra: motion storyboard for the 3-minute pitch

Two motion pieces are ready to drop into the edit:

- `veilcast-reveal.html` / `veilcast-reveal-1080p.mp4` / `.gif`: the 4 s logo reveal (loops).
- `ciphertext-to-result.html` / `ciphertext-to-result-1080p.mp4`: the 8 s "ciphertext → result" moment.

Both are 1920×1080, Ink background, and match `docs/CONFIDENTIALITY.md`. If that document changes, update the captions here and in `_build/motion2.js` to match.

---

## A. Logo reveal (open and close of the video, 4 s, loops)

| Time | Picture | Notes |
|---|---|---|
| 0.0–0.3 s | The Eclipse ring in Lemon. Inside it, faint ciphertext flickers. The wordmark is a row of scrambled hex characters. | "Veiled" state. Everything exists but nothing is readable. |
| 0.3–1.5 s | The veil lifts: the Lemon fill rises from the bottom of the orb with a soft wave and settles into the logo's hem. | Ease in-out. The wave phase flows as it rises, like fabric. |
| 0.7–1.6 s | The letters resolve left to right, `v e ı l c a s t`, each rising 5 units as it fades in. | Hex → Sora, 85 ms stagger. |
| 1.6–1.95 s | The i's dot pops in, in Lemon (overshoot ease). | The "outcome" lands. |
| 1.8–3.0 s | Tagline fades in: PREDICT IN **PRIVATE**. Hold. | Ciphertext keeps flickering above the veil. |
| 3.0–3.9 s | Reverse: tagline and dot out, letters re-scramble right to left, the veil drops. | Seamless loop back to 0.0. |

Sound idea: one low "sealed" thud at 0.0, a soft rising shimmer through the lift, a single clean tick when the dot lands.

---

## B. Ciphertext → result (the core demo moment, 8 s)

Use this right after the live demo, or in place of it if the demo is long. Left: step captions. Right: a market card.

| # | Time | Caption (on screen) | Card |
|---|---|---|---|
| 01 | 0.2–2.9 s | **Bets arrive encrypted.** The side is public; the size is encrypted in the bettor's browser. Each bet joins its side's pool, and nobody can read how much it added. | Status **OPEN**. Six `+ enc 0x…` chips, each tagged with a profile name and YES or NO, fly into the card. Each lands in its own side's pool and only that pool's handle changes. The profile count per side goes up. |
| 02 | 3.0–3.9 s | **The market closes. The oracle posts YES.** The oracle holds no decryption rights. It only posts the outcome. | Status goes **CLOSED** → **RESOLVED · YES**. |
| 03 | 4.0–5.4 s | **Only the pool totals are revealed.** Zama's threshold KMS decrypts the two totals. The contract verifies the proof on-chain before paying out. | "KMS proof verified · FHE.checkSignatures" appears. The pool handles scramble into `18,420.00 cUSDC` / `9,310.00 cUSDC` and the bars fill. |
| 04 | 5.5–7.5 s | **Your stake stays yours.** Your size and payout are never made public, even after resolution. Only you can decrypt them. | The "Your position" row is highlighted: the side shows, the amount is **still ciphertext**, marked ONLY YOU. |
| — | 7.5–8.0 s | Fade out, then loop. | |

Pool numbers are illustrative.

### Rules this animation follows (do not break them in edits)
- Sides are public (founder decision, Dec 21): show a bet landing in its own side's pool, tagged with the side. Never show its amount.
- The rendered `ciphertext-to-result` files in this folder still show the old model (bets updating both pools) and the old Veilcast look. Redo them in Cubra Midnight before using them.
- Never show the user's own stake or payout in clear text to the public view. If you want to show it, show it as a separate "viewing as: you" shot after a signed permit, labelled as such.
- Never show pool totals before the status reads RESOLVED.
- The oracle and the Cubra team never "decrypt" anything on screen. Only the KMS (threshold network) does, and only for pool totals.

---

## C. Suggested pitch-video structure (3:00)

| Time | Segment | Visual |
|---|---|---|
| 0:00–0:05 | Cold open | Logo reveal (A), once |
| 0:05–0:30 | The problem: public positions get copied, front-run and exposed | Lemon Veil Line card: "The forecast is public. Your position isn't." Then a block explorer showing a public bet on another chain (blur any real addresses) |
| 0:30–1:45 | Live demo on BSC testnet: connect wallet, shield USDC → cUSDC, place a bet, show the tx on the explorer (only handles), decrypt your own position | Screen capture with Lemon highlight boxes |
| 1:45–2:05 | How it settles | Ciphertext → result (B) |
| 2:05–2:30 | Who can see what | The "Who can see what" table from CONFIDENTIALITY.md as a full-screen card, plus a second wallet failing to decrypt |
| 2:30–2:50 | Roadmap: Phase 2 private deposits and stealth withdrawals, Phase 3 | Simple timeline in brand colours |
| 2:50–3:00 | Close | Logo lockup + "Predict in private." + built-with row (official Zama and BNB Chain assets) |

---

## Re-rendering
```
cd brand
npm install            # opentype.js + @fontsource packages (see package.json)
node _build/motion.js && node _build/motion2.js
node _build/capture.js motion/veilcast-reveal.html /tmp/frames 30
ffmpeg -framerate 30 -i /tmp/frames/f%04d.png -c:v libx264 -pix_fmt yuv420p -crf 18 motion/veilcast-reveal-1080p.mp4
```
Playwright is needed for capture. ffmpeg handles MP4 and GIF (see BRAND.md for the GIF palette command).
