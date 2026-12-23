# Cubra relayer (Phase 2)

A small HTTP service for Phase 2 (`docs/PHASE2.md` §1 and §4). It **can't act for anyone**: a profile is a
normal account that signs its own transactions, with encrypted inputs bound to itself. The relayer only:

- **pays gas**: it tops up profiles (and one-time withdrawal addresses) with test BNB, so a profile never gets BNB
  from the user's wallet;
- **pays out** closed withdrawal rounds: it calls `payOut(round, destination)`, which anyone may call, so a one-time
  address needs no gas. For a USDC round it then gets Zama's public decryption of the unwrapped amount and calls
  `cUSDC.finalizeUnwrap(requestId, cleartext, proof)`, so the USDC reaches the destination;
- **closes rounds** once they are closable, as anyone may (the keeper does too).

## No-logs policy

- **No IP addresses.** The code never reads the peer address (`req.socket.remoteAddress`) or any forwarding header
  (`X-Forwarded-For` and the like).
- **No request logs.** There is no access log. Errors are answered and not logged, because an error may name the
  address the caller sent. The log holds only startup lines, batch counts ("gas batch: 3 top-up(s) sent") and the
  relayer's own round-closing transactions. It never holds an address the relayer was sent.
- **No cookies.** No response sets a cookie, and cookies in requests are ignored. CORS is answered without
  credentials. Every response is `Cache-Control: no-store` and `Referrer-Policy: no-referrer`.
- **Caps are kept in memory only.** The per-address daily counters are kept by address (no IP) in memory. They are
  cleared at 00:00 UTC and on restart, and never written to disk.
- **Timing.** Top-ups go out in batches every few minutes (testnet: every 180–240 s), in a cryptographically random
  order. Balances are read again at send time.

What this can't cover: a reverse proxy, CDN or host in front of the relayer may keep its own access logs. Turn them
off there too. On-chain, a top-up is a public transaction from the relayer's address to the profile, like any
transfer.

## API

| Method and path | Body | Answer |
| --- | --- | --- |
| `POST /gas` | `{"address": "0x…"}` | `202 {"status":"queued","nextBatchInSeconds":n}`, or `200 {"status":"enough"}` if the balance is above the threshold. `400` for a contract, the zero address or one of Cubra's contracts. `429` when this address has reached its daily cap. `503` when the daily budget is spent or the queue is full. |
| `POST /payout` | `{"round": 3, "destination": "0x…"}` | `200 {"status":"paid","toUSDC":bool,"payoutTx":"0x…","finalizeTx"?:"0x…"}`. `unwrapPending: true` means it will retry the finalization. `409` if the round isn't closed yet, or the destination was already paid from this round. `404` if there is no such round. `429` once the relayer has paid a round as often as it has slots (plus 2); the destination can still call `payOut` itself. |
| `GET /config` | | The public policy: threshold, target, caps, batch interval. |
| `GET /health` | | Counts only: queued, pending unwraps, batches, top-ups, payouts, rounds closed. |

Bodies must be `application/json` and at most 2 KB. A closable round is closed before a payout is made from it.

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
| `CUBRA_RELAYER_MAX_TOPUPS_PER_ADDRESS` | 3 per day | 3 per day |
| `CUBRA_RELAYER_MAX_BNB_PER_ADDRESS` | 0.15 per day | 0.05 per day |
| `CUBRA_RELAYER_MAX_BNB_PER_DAY` | 5 | 0.5 |
| `CUBRA_RELAYER_BATCH_SECONDS` + `_BATCH_JITTER_SECONDS` | 3 + 0..2 | 180 + 0..60 |
| `CUBRA_RELAYER_TICK_SECONDS` (rounds, unwrap retries) | 2 | 30 |
| `CUBRA_RELAYER_MAX_PAYOUTS_PER_DAY` | 1000 | 200 |
| `CUBRA_RELAYER_LISTEN_PORT` / `_LISTEN_HOST` / `_ALLOW_ORIGIN` | 8590 / 127.0.0.1 / `*` | same |

The threshold and the target never drop below 2× and 4× the upfront cost of a 12M-gas transaction at the current
gas price. A full-round `claimDepositRound` is about 10.7M gas on the mock (CHANGES.md). This keeps a topped-up
profile able to send its next transaction. The caps still apply.

## Checked by

`npm run e2e:phase2` runs this relayer in-process. The run checks:

- every profile's BNB came from the relayer;
- no response sets a cookie;
- payouts in both modes arrive, and a wrong destination or a second payout moves 0;
- the only public decryptions are the USDC payout amounts.

`relayer/README.md` is the policy. `core.ts` and `server.ts` are the code that backs it.
