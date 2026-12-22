# App status

> Kept current by the frontend agent. The UI critic starts Phase B from this file.
> Last update: Dec 22, 2026. All screens built; Phase 1 runs end to end through the app on a local node.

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
| `/verify` | Network and contract addresses (copy, BscScan + Sourcify on testnet), the full Phase 1 who-can-see table, **Run the ACL check** (reads Zama's ACL for pools, counts, multiplier, the minimum bit and your own stakes), how it works, limits and trust, how to reproduce |
| `*` | Not found |

Header: balance chip opens a popover (Cubra balance, wallet cUSDC, Reveal, "Add funds privately"); account menu has
copy, View on BscScan (testnet), Hardhat account switch (local), **Reset private state** (forgets revealed values and
revokes this browser's Zama permits), disconnect. Back button on mobile market pages. Tab bar on mobile list screens.

## Wired to the real contracts (local node)

`app/scripts/e2e-local.mjs` drives the app itself in Chromium (Zama SDK 4.0.0-alpha.20, cleartext transport) against a
local Hardhat node. Last run Dec 22 on a fresh node, 52 s, **no console errors**:

- six accounts: Get test USDC → shield 50 → deposit 20 → bet (hidden Yes 5, public Yes 5, hidden Yes 10, hidden No 5, public No 5, hidden No 10);
- account #2 reveals its position (permit signature + user decryption): Stake 5.00, Side Yes;
- node time moved past close; "Start the minimum check" and "Finish the minimum check" (public decryption with proof) from the app → minimum met;
- oracle resolves Yes; "Run settlement steps" ×5 from the app → Payouts open;
- #2 claims and reveals **Payout 10.00 cUSDC** (40 total ÷ 20 on Yes × 5); #5 claims and reveals **0.00**; #2's Cubra balance reveals **25.00**.

Run it: `node scripts/local-deploy.mjs http://127.0.0.1:8546 --seed` (fresh node on 8546, writes `.env.local-node.local`),
the app in `--mode local-node` on 5174, then `node scripts/e2e-local.mjs`. Screens of the run: `screenshots/e2e/`.

The app also runs against the services stack (`screenshots/local-*.png`: 28 seeded markets, bettor #2 connected).

## Known gaps

- **BSC testnet not run**: no Cubra contracts on chain 97 yet. The testnet build uses the SDK's web relayer; relayer CORS and real KMS timings are untested from a browser.
- Toasts (for leaving mid-transaction) not built; progress stays inside the ticket or card.
- Portfolio "Activity" tab and the "2 bets, last 19 Dec" line need event logs; not built.
- The amount field placeholder (`0.00`, from the critic's CSS) is #3A4766 on Night (2.2:1); form placeholders on Create/Team use Steel (6.5:1).
- Demo markets use real team and company names in sample questions.
