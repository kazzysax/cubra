# Cubra relayer (Phase 2)

A small HTTP service for Phase 2 (`docs/PHASE2.md` §1 and §4). It **can't act for anyone**: a profile is a
normal account that signs its own transactions, with encrypted inputs bound to itself. The relayer only:

- **pays gas**: it tops up profiles (and one-time withdrawal addresses) with test BNB, so a profile never gets BNB
  from the user's wallet;
- **pays out** closed withdrawal rounds: it calls `payOut(round, destination)`, which anyone may call, so a one-time
  address needs no gas. For a USDC round it then gets Zama's public decryption of the unwrapped amount and calls
  `cUSDC.finalizeUnwrap(requestId, cleartext, proof)`, so the USDC reaches the destination;
- **finishes USDC payouts** made by anyone (`POST /finalize`, and its own scan of `PaidOut`);
- **closes rounds** once they are closable and the close policy allows it, as anyone may (the keeper does too).

## No-logs policy

- **No IP addresses.** The code never reads the peer address (`req.socket.remoteAddress`) or any forwarding header
  (`X-Forwarded-For` and the like).
- **No request logs.** There is no access log. Errors are answered and not logged, because an error may name the
  address the caller sent. The log holds only startup lines, batch counts ("gas batch: 3 top-up(s) sent") and the
  relayer's own round-closing transactions. It never holds an address the relayer was sent.
- **No cookies.** No response sets a cookie, and cookies in requests are ignored. CORS is answered without
  credentials. Every response is `Cache-Control: no-store` and `Referrer-Policy: no-referrer`.
- **Caps are kept in memory only.** The per-address and per-round daily counters, the used proof-of-work challenges
  and the list of unfinished unwraps (round and destination, both public in `PaidOut`) are kept in memory, with no IP.
  They are cleared at 00:00 UTC (the counters) or on restart, and never written to disk.
- **Timing.** Top-ups go out in batches every few minutes (testnet: every 180–240 s), in a cryptographically random
  order. Balances are read again at send time.

What this can't cover: a reverse proxy, CDN or host in front of the relayer may keep its own access logs. Turn them
off there too. On-chain, a top-up is a public transaction from the relayer's address to the profile, like any
transfer.

## API

Every request that makes the relayer spend BNB carries a **proof of work** (P2-M-04). The scheme is in
`lib/relayerProtocol.ts`; the app copies that file as is:

1. `GET /pow?route=<route>&subject=<address>` answers `{route, subject, challenge, bits, expiresAt}`. The routes are
   `gas`, `payout` (a payout signed by the destination) and `payout-open` (any other payout).
2. Find a `nonce` such that `keccak256(utf8("cubra-pow-v1|" + challenge + "|" + route + "|" + lowercase(subject) + "|" + nonce))`
   starts with `bits` zero bits (`solvePow` does this and yields to the event loop).
3. Send `"pow": {"challenge", "nonce"}` with the request.

A challenge is MAC'd by the relayer, bound to its route and address, valid for 5 minutes, and works **once**. The MAC
key lives in memory only and changes at every restart. The used challenges are kept until they expire; they hold
no address.

| Method and path | Body | Answer |
| --- | --- | --- |
| `GET /pow` | query `route`, `subject` | A one-time challenge (above). `400` for an unknown route or a bad address. |
| `POST /gas` | `{"address", "round": {"kind": "deposit" \| "withdrawal", "id"}, "pow"}` | `202 {"status":"queued","nextBatchInSeconds":n}`, or `200 {"status":"enough"}` if the balance is above the threshold. `400` for a missing round or proof of work, a contract, the zero address or one of Cubra's contracts. `403` for a proof of work that is wrong, used, expired or made for another address. `404` / `409` if the round doesn't exist / hasn't closed. `429` when this address, or this round, has had its top-ups for the day. `503` when the daily budget is spent or the queue is full. |
| `POST /payout` | `{"round", "destination", "signature"?, "pow"}` | `200 {"status":"paid","toUSDC":bool,"payoutTx":"0x…","finalizeTx"?:"0x…"}`. `unwrapPending: true` means it will retry the finalization. `403` for a signature that isn't the destination's, or a proof of work for the wrong route. `409` if the round isn't closed yet, or the destination was already paid from this round. `404` if there is no such round. `429` once the relayer has paid a round as often as it has slots (plus 2), or the unsigned-payout budget is used up; the destination can still call `payOut` itself. |
| `POST /finalize` | `{"round", "destination"}` | `200 {"status":"finalized","finalizeTx"}` or `200 {"status":"already-finalized"}`. Finishes the USDC unwrap of a payout, whoever called `payOut`. `409` if that destination wasn't paid from a USDC round. |
| `GET /config` | | The public policy: threshold, target, caps, batch interval, proof-of-work bits. |
| `GET /health` | | Counts only: queued, pending unwraps, batches, top-ups, payouts, unwraps finalized, rounds closed. |

Bodies must be `application/json` and at most 2 KB.

**`/gas` names a round.** It is the closed round the address takes part in: for a profile, the deposit round it
claims from; for a one-time address, the withdrawal round that pays it. The address shows this publicly anyway when
it claims (`DepositRoundClaimed`) or is paid (`PaidOut`).
- An address the vault already shows in that round is never counted per round (P2-R-02: claims are exempt). That
  means it claimed the deposit round, or has a slot in or was paid from the withdrawal round.
- Any other address, such as a new profile before its first claim, shares `2 × maxRoundSize` top-ups per round per
  UTC day and needs 2 more bits of work.
- Per address: 6 top-ups a day, enough to claim a backlog (profiles batch claims with `claimDepositRounds`, packed
  by `lib/claims.ts`).

**Work grows with use (P2-M-04 recheck).** Each route's bits go up by 2 at 50%, 75% and 90% of the day's gas or
payout budget. For payouts they also go up by 2 for each doubling of a round's payouts past its live slots. Ask
`GET /pow?route&subject&kind&round` for the bits needed now. Work solved at an older, easier level is refused with
403; ask again.

**Signed payouts.** A payout is cheap only when the destination signs EIP-712 typed data:
domain `{name: "Cubra", version: "2", chainId, verifyingContract: <vault>}`, type `Payout(uint256 round,address destination)`.
The app's one-time withdrawal key is the destination's key, so it can always sign (`payoutTypedData` in
`lib/relayerProtocol.ts`). With a signature the work is light (route `payout`). The relayer pays each round at most
`2 × maxRoundSize` times. Junk payouts by strangers holding fresh keys can't use that up before the real destinations:
they are paid 0 and make the round's work harder. Any other destination, such as an exchange deposit address,
needs the heavier work (route `payout-open`) and shares a small budget, per hour and per round.

**Rounds are never closed for a payout** (P2-L-04). The relayer's tick and the keeper close a closable round under
the close policy in `lib/closePolicy.ts`, which the app copies for its "Close round" button (target counted in live slots):

- local: as soon as it is closable;
- testnet: once it has 8 slots, or 6 h after its first slot;
- overrides: `CUBRA_ROUND_TARGET_SIZE` and `CUBRA_ROUND_MAX_WAIT_SECONDS`.

The vault itself lets anyone close a closable round; this is only what our services do. A round that never reaches
`minRoundSize` becomes stuck after `stuckTimeout` (24 h on testnet). Its users then take their slots back themselves
with `refundDeposit` or `cancelWithdrawal`; the app does this, and the relayer only gives gas.

**Unwraps are finished from chain state** (P2-M-05). For each USDC payout the relayer reads the unwrap id with
`vault.unwrapRequestOf(round, destination)` and the handle with `cUSDC.unwrapAmount(id)`. It gets the public
decryption and calls `finalizeUnwrap`. Its tick also reads recent `PaidOut` logs (1000 blocks a pass on testnet),
so a payout someone else made, or one from before a restart, is finished too. On an RPC without logs, `/finalize`
covers it.

## Running it

```
npm run relayer                                   # local node on 8545, listens on 127.0.0.1:8590
npm run relayer -- --port 8547 --listen 8592      # local node on another port
npm run relayer -- --network bscTestnet           # BSC testnet (chain 97)
```

`npm run dev:stack` starts it next to the keeper, on node port + 45 (8590 for 8545), and passes `VITE_RELAYER_URL`
to the app.

**Key:** this is a hot key holding test BNB only.

- **Local:** Hardhat test account #14.
- **Testnet:** use `CUBRA_RELAYER_KEY_FILE`, a file **outside the repo** holding one 0x key, or `CUBRA_RELAYER_PRIVATE_KEY`.
  You can fill the variable from the Hardhat keystore:
  `CUBRA_RELAYER_PRIVATE_KEY="$(cd ../contracts && npx hardhat keystore get CUBRA_RELAYER_KEY)" npm run relayer -- --network bscTestnet`

The key is never printed or logged.

**Settings by chain id** are in `config.ts`. You can override each one with an env var:

| Env var | Local (31337) | Testnet (97) |
| --- | --- | --- |
| `CUBRA_RELAYER_THRESHOLD_BNB` / `_TARGET_BNB` | 0.01 / 0.03 | 0.002 / 0.005 |
| `CUBRA_RELAYER_MAX_TOPUPS_PER_ADDRESS` | 6 per day | 6 per day |
| `CUBRA_RELAYER_MAX_BNB_PER_ADDRESS` | 0.3 per day | 0.1 per day |
| `CUBRA_RELAYER_MAX_BNB_PER_DAY` | 5 | 0.5 |
| `CUBRA_RELAYER_BATCH_SECONDS` + `_BATCH_JITTER_SECONDS` | 3 + 0..2 | 180 + 0..60 |
| `CUBRA_RELAYER_TICK_SECONDS` (rounds, unwrap retries) | 2 | 30 |
| `CUBRA_RELAYER_MAX_PAYOUTS_PER_DAY` | 1000 | 200 |
| `CUBRA_RELAYER_POW_BITS_GAS` / `_PAYOUT` / `_PAYOUT_OPEN` | 8 / 6 / 10 | 16 / 12 / 20 (~1 s / ~0.05 s / ~15 s at the ~70–90k hashes/s `solvePow` measured in Node) |
| `CUBRA_RELAYER_UNVERIFIED_GAS_ROUND_FACTOR` (× maxRoundSize, unverified top-ups per round per day) | 2 | 2 |
| `CUBRA_RELAYER_PAYOUT_ROUND_FACTOR` (× maxRoundSize, payouts per round) | 2 | 2 |
| `CUBRA_RELAYER_POW_SCALE_BITS` | 2 | 2 |
| `CUBRA_RELAYER_PAYOUT_OPEN_PER_HOUR` (unsigned payouts; per round: 4 / 2) | 100 | 10 |
| `CUBRA_RELAYER_FINALIZE_SCAN_BLOCKS` (`PaidOut` blocks read per tick; 0 = never) | 2000 | 1000 |
| `CUBRA_RELAYER_LISTEN_PORT` / `_LISTEN_HOST` / `_ALLOW_ORIGIN` | 8590 / 127.0.0.1 / `*` | same |

The threshold and the target never drop below 2× and 4× the upfront cost of a 12M-gas transaction at the current
gas price. A full-round `claimDepositRound` is about 10.7M gas on the mock (CHANGES.md). This keeps a topped-up
profile able to send its next transaction. The caps still apply.

## Checked by

`npm run e2e:phase2` runs this relayer in-process. The run checks:

- every profile's BNB came from the relayer;
- no response sets a cookie;
- `/gas` refuses a missing, reused or someone else's proof of work, and a round that isn't closed;
- `/payout` refuses another key's signature, an unsigned payout with the light work, and no work at all;
- signed payouts in both modes arrive; a wrong destination moves 0; a second payout is refused (and reverts on-chain);
- after a third party's `payOut`, `/finalize` and the tick's `PaidOut` scan each finish a USDC unwrap;
- the only public decryptions are the USDC payout amounts.

`relayer/README.md` is the policy. `core.ts` and `server.ts` are the code that backs it.
