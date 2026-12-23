# Cubra Phase 2: build brief

> Dec 23, 2026. The founder approved building Phase 2. **It stays off in the UI until the reveal later this week:** everything sits behind `VITE_PHASE2`, which is off in every env file. With it off, the app is exactly Phase 1.
>
> Product design: CONFIDENTIALITY.md §5 (agreed Dec 21). This brief makes it buildable and records one change, in §1.

## 0. Goal

Phase 1 hides **what** you bet. Phase 2 hides **that** you bet: your wallet only shields and deposits; an unlinked **profile** bets, claims and withdraws, and nobody can tell which deposit funded which profile, or which profile paid which withdrawal address.

## 1. Change from the earlier plan: no forwarder

The earlier plan relayed profile actions through an ERC-2771 forwarder, with encrypted inputs made for user = forwarder. **That leaks:** anyone could copy a pending bet's encrypted side and submit it in their own forwarded bet (the proof is valid for any forwarder caller), then decrypt their own side and learn the victim's.

**Instead, the profile is a normal account and sends its own transactions.** Its encrypted inputs are bound to the profile (`user = profile`), exactly as for wallets today, so they can't be reused. The **relayer pays gas by topping up profiles with test BNB** (and one-time withdrawal addresses that need it), so the profile never gets BNB from the user's wallet. Results:
- `CubraMarkets` needs **no change**: a profile is just another bettor. The keeper's `claimFor` already covers it.
- The relayer can't act for anyone. It only sends gas.

## 2. The profile (app only, nothing on-chain)

- **Key:** `profileKey = keccak256(signature)` of a fixed message signed by the wallet (EIP-191):
  `Cubra profile v1\n\nSign to open your private Cubra profile. This doesn't send a transaction or cost anything. Only sign this on the Cubra app.`
  Reject a key of 0 or ≥ secp256k1 n (practically never). Kept in memory only; signing again recovers it on any device.
- **Determinism check:** some wallets don't sign deterministically. On first use, ask for the signature twice. If they differ, say so and offer a key backup (download) before any deposit, since recovery won't work for that wallet.
- **Name:** derived from the profile address (adjective + animal + 3 hex chars, e.g. `silentfox-3f2`). Display only.
- **Profile actions** (bet, claim, withdraw, decrypt) use the profile key as a local viem account and as the Zama SDK signer. The wallet signs only shield and deposit.
- **One-time withdrawal addresses:** `keccak256(profileKey ‖ "withdraw" ‖ index)` as a private key; index increments. The app can show and export each key.

## 3. Contracts (contracts agent)

`CubraVault` v2 (same contract, grows; the vault is ~5 KB). Phase 1 paths unchanged. Nothing is deployed to testnet yet, so v2 simply replaces v1 in both Ignition modules.

### Deposit rounds
- Wallet: `cUSDC.confidentialTransferAndCall(vault, encAmount, proof, data)`. **Empty `data` = Phase 1** (credit the wallet). **Non-empty `data` = round deposit:** `abi.encode(externalEaddress profile, bytes proof)`, the profile address encrypted for (contract = vault, user = cUSDC), since the hook's caller is cUSDC. Reusing someone's `data` can only credit their profile with your own money, so it's harmless; still, say so in NatSpec and test it.
- The deposit joins the **current deposit round** as a slot `(eaddress profile, euint64 amount)`. A round **closes** when it has `maxRoundSize` slots, or when it has at least `minRoundSize` slots and `roundWindow` has passed since its first deposit (anyone can call `closeDepositRound()` then). A new round opens with the next deposit.
- `claimDepositRound(roundId)`, called by the profile after close: for each slot, `m = FHE.eq(slot.profile, FHE.asEaddress(msg.sender))`; credit `select(m, slot.amount, 0)`; set `slot.amount = select(m, 0, slot.amount)`. Same work and events whether or not anything matched. Claiming twice credits 0.
- ACL: slot handles belong to the vault only (`allowThis`). **No one else, not even the depositor or the profile, gets access to the encrypted profile address.**

### Withdrawal rounds
- `requestWithdrawal(externalEuint64 amount, externalEaddress destination, bool toUSDC, bytes proof)`, from the profile (inputs bound to the profile). Debits `select(balance >= amount, amount, 0)` into a slot of the current withdrawal round for that mode. Same close rules as deposit rounds. `toUSDC` is plain and chosen by the profile, never by whoever triggers the payout. It's a mild, documented leak (cash-out to USDC is public at the destination anyway).
- `payOut(roundId, address destination)`, by anyone after close (normally the relayer): sum `select(eq(slot.destination, destination), slot.amount, 0)` over the round's slots, zero the matched slots, then either
  - cUSDC: `token.confidentialTransfer(destination, sum)`, or
  - USDC: `token.unwrap(vault, destination, sum)`; the relayer finalizes the unwrap with Zama's public decryption of the burnt amount. That amount becomes public at the destination, as any unshield is. Read OpenZeppelin's `ERC7984ERC20Wrapper` 0.5.3 for the exact unwrap and finalize calls.
  Paying a non-destination moves 0.
- **Round sizes:** pick `maxRoundSize` so `claimDepositRound` and `payOut` stay at most 85% of the HCU limits (add both to `npm run hcu-report`). Testnet defaults, constructor parameters: `minRoundSize = 3`, `roundWindow = 1 hour`. The founder may change them.
- Events, never with amounts: `DepositedToRound(round, wallet)`, `DepositRoundClosed(round, slots)`, `DepositRoundClaimed(round, profile)`, `WithdrawalRequested(round, profile, toUSDC)`, `WithdrawalRoundClosed(round, slots)`, `PaidOut(round, destination, toUSDC)`.
- Views: current round ids, each round's slot count, opened time, closed flag and mode, so the app and keeper need no logs.
- All the Phase 1 rules hold: no encrypted `if`, nonReentrant on every path that moves value, `isSenderAllowed` on handle inputs, nothing ever publicly decryptable except the unwrap amount the wrapper itself decrypts.

### Tests
- A round with 5 wallets for 5 profiles (one wallet funding 2 profiles, one profile funded by 2 wallets): each profile gets exactly its total; no handle of a slot is allowed to anyone but the vault.
- Close rules and timing; claim before close reverts; double claim credits 0.
- Copying another deposit's `data`; a bettor reusing another profile's input proof (must revert: bound to the profile).
- Withdrawal rounds in both modes; a payout to a wrong address moves 0; nobody but the profile can choose the mode.
- Full flow: wallet → round → profile bets → settle → keeper claims → withdrawal round → payout to a one-time address.
- ACL audit extended to the new handles; HCU rows for both round loops at the chosen size.

Log the interface in `docs/interfaces/CHANGES.md` first, so the services and app agents can build against it.

## 4. Services (backend agent)

- **`services/relayer`** (new): a small HTTP service.
  - `POST /gas {address}`: tops up the address to a target (e.g. 0.005 tBNB) if it's below a threshold. Per-address and global daily caps. Top-ups are sent in batches every few minutes with random order, so timing links less. **No IP or request logs**, no cookies; say so in its README.
  - `POST /payout {round, destination}`: submits `payOut` (so a one-time address needs no gas), and for USDC rounds runs the public decryption and finalizes the unwrap.
  - Closes rounds when they are closable.
  - Its key is a hot key with test BNB only: an env var or the Hardhat keystore, never in the repo.
- **Keeper:** also closes rounds (anyone can).
- **verify:acl:** add the round handles (vault only, nobody else, never public); report each closed round's size.
- **e2e:** the full Phase 2 lifecycle through the Zama SDK with profile keys as signers, alongside the Phase 1 run. Every user's decrypted balances must match; the profile ↔ wallet link must appear nowhere on-chain (no transaction or event that names both).
- **dev:stack:** starts the relayer too.

## 5. App (frontend agent), all behind `VITE_PHASE2`

- **Flag off (every env file today):** no Phase 2 code paths, copy or routes; the bundle may contain the code but nothing renders it. Phase 1 e2e unchanged and passing.
- **Flag on:**
  - **Profile panel:** "Open your private profile" (the signature), name, address, the determinism check and backup, "Lock profile".
  - **Money:** Shield (wallet) → "Deposit into a round" (wallet; shows the round's slot count and closing rule) → "Claim from round" (profile, after close). Withdraw: amount, destination (one-time address, default; or any address, with a warning for the connected wallet), cUSDC or USDC, then "Pay out" via the relayer after close.
  - **Bets, claims, Portfolio, decryption:** done as the profile.
  - **Who can see what:** a Phase 2 version of each line, from CONFIDENTIALITY §5.
  - **Verify:** round sizes and the new ACL checks.
  - **Warnings** (from §5): don't withdraw exactly what you deposited; don't send from a one-time address straight back to your wallet.
- **Demo mode:** a Phase 2 variant so the reveal screenshots can be made without a chain.
- A Phase 2 UI e2e (local node + relayer) with the flag on.

## 6. Order and checks

1. Contracts interface in CHANGES.md → contracts and tests → HCU sizes.
2. Relayer and e2e against it; app against the demo store, then the local chain.
3. Challenger reviews Phase 2 (privacy first), then fixes.
4. All checks green with the flag off **and** on. Then, at the reveal, the founder flips the flag in `.env.testnet`.

Open for the founder: round defaults (minimum 3, 1-hour window); whether final odds are shown after settlement (pending).
