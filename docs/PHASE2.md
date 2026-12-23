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

## 7. Fixes after the challenger's Phase 2 review (Dec 23)

Findings in review/challenge/FINDINGS.md, "Phase 2 review". All of these must be fixed before the reveal.

**Shared protocol change (P2-H-03): profile key v2.** The services and the app must match byte for byte.
- The wallet signs EIP-712 typed data, never `personal_sign`:
  - domain `{ name: "Cubra", version: "2", chainId, verifyingContract: <vault address> }`;
  - type `OpenProfile(string purpose,string warning)`;
  - message `{ purpose: "Open my private Cubra profile", warning: "This signature is the key to your Cubra profile and its funds. Only sign it on the Cubra app. Never sign it for any other site." }`.
- Accept only a signature that recovers to the wallet with ECDSA. Refuse wallets with code (ERC-1271/6492 smart wallets), except an EIP-7702 delegation (code starting `0xef0100`).
- Normalize before hashing: take r and s, use low-s (if s > n/2, then s = n − s), ignore v, and accept 65-byte and 64-byte (EIP-2098) forms. Then `profileKey = keccak256(r ‖ s)`, rejecting 0 and keys ≥ n.
- Keep the determinism check and the backup.
- Profile names come from one word list: the services' 64 × 64 lists, copied verbatim into the app (P2-L-02).
- A new vault deployment means new profiles. That's intended: balances live in the vault.

**Contracts:**
- `payOut` reverts if the (round, destination) pair was already paid (P2-M-05).
- For USDC payouts, store the unwrap request id per (round, destination) and expose it in a view, so anyone can finalize after a restart.
- Stuck rounds: after `stuckTimeout` (constructor parameter, 24 h on testnet) from a round's first slot, while the round is still not closed, each depositor can `refundDeposit(round)` its own slot back to its wallet as cUSDC, and each requester can `cancelWithdrawal(round)` its own slot back to its profile balance. The depositor and requester of a slot are already public.
- At most one slot per wallet per deposit round, and one per profile per withdrawal round. This limits flooding from a single address.

**Services:**
- `/payout` must carry an EIP-712 signature from the destination's key over (chainId, vault, round, destination). The one-time key can make it.
- For any other destination, rate-limit and require a small proof of work.
- Rate-limit `/gas` with proof of work as well, and cap per round.
- Add `/finalize {round, destination}`, reading the unwrap id on-chain (P2-M-04, P2-M-05).
- Profile key v2 in `lib/profile.ts`; update the e2e to match.

**App:**
- **P2-H-01:** a profile claims **every** closed deposit round it hasn't claimed since its first round (recorded on open; from round 0 after a recovery), not only its wallet's rounds. Gas comes from the relayer.
- **P2-H-02:**
  - Profile reads and transactions use their own viem client with **no batching**, on a different RPC host from the wallet's: on testnet, `bsc-testnet-rpc.publicnode.com` for the profile and `bsc-testnet.bnbchain.org` for the wallet.
  - Wallet and profile queries never share a request. Polls get random jitter, and decrypt requests for the wallet and the profile are spaced apart.
  - An e2e proxy check fails if any one request body names both.
- **P2-M-01:** each split withdrawal gets a new one-time address by default. Splitting to the same address shows a clear warning that it links the two.
- **P2-M-02:** before using a one-time index, skip any address already used on-chain (nonce > 0, a cUSDC balance handle, or a USDC balance).
- **P2-M-03:** a one-time address gets its gas from the relayer when the user moves funds. Warn never to fund it from the wallet.
- **P2-M-05:** a "Finish payout" button that calls the relayer's `/finalize`.
- **P2-L-01:** load Phase 2 modules with dynamic `import()` behind the flag, so the flag-off build contains none of them. No relayer URL is inlined with the flag off.
- **P2-L-03:** read the deposit round from the event or the round views; never guess it.
- Profile key v2 (above).

**Docs:** CONFIDENTIALITY §5 gains rows for RPC and Zama-relayer metadata (P2-H-02), split withdrawals to one address (P2-M-01), and claiming all rounds.

## 8. Second round of fixes (challenger recheck, Dec 23)

Details in review/challenge/FINDINGS.md, "Phase 2 recheck against f97b632".

**Contracts (P2-R-01, High):**
- A round that is stuck (past `stuckTimeout`) takes **no new slots**.
- A round closes only when it has enough **live** slots (refunded or cancelled slots don't count toward the minimum or the maximum), so a refund can never leave one real slot in a "3 slot" round.
- Review whether a refund and a cancel should both zero the slot and decrement a live-slot counter; keep the public round size honest.
- Tests: the P2-R-01 PoC (stuck-refund.mts) as a regression; HCU report unchanged or updated.

**Services (P2-M-04, P2-R-02):**
- Payout quota: don't let strangers exhaust a round's quota. Count only destinations that are really in the round, using the public `PaidOut` and slot views, or require the signed payout to name a destination the relayer can check against the round's pending withdrawals. If that can't be checked on-chain, use a per-IP-free approach: a high per-round budget (at least 2 × maxRoundSize) plus proof of work that scales with how many payouts the round has had.
- Claims: exempt claims from the per-round quota, and give each profile enough top-ups per day to claim its backlog. Add a keeper sweep that claims closed rounds for a profile's gas-funded address is NOT allowed (the profile must send its own transaction); instead let one transaction claim several rounds: add `claimDepositRounds(uint256[] ids)` if the contracts agent can keep it within the HCU limit (otherwise a loop of single claims is fine, spaced out).
- `shouldClose`: the app must follow the same close policy as the services (see the app item).

**App (P2-R-02, P2-R-03, P2-R-04, P2-L-04):**
- The claim-all loop continues past a failed round and reports each result.
- A new profile starts claiming 1–5 rounds before its first round, at random.
- The wallet prompt text and the profile panel tell the user to check the site address before signing, and offer an optional passphrase that is mixed into the profile key (`keccak256(r ‖ s ‖ passphrase)`); it must be part of the shared profile code, and a profile with a passphrase is flagged so the backup stores that fact, never the passphrase.
- The app's "Close round" follows the services' close policy (target size or max wait), not the first closable moment.

**Not fixed, to be documented:** P2-R-05 (two RPC hosts see requests from one IP), and the residuals in P2-M-05.
