# Auto oracle

Resolves team markets from their published final result. One run, then exit.

```bash
npm run oracle -- --network bscTestnet --dry-run   # read only, no key
npm run oracle:once -- --network bscTestnet        # needs CUBRA_ORACLE_PRIVATE_KEY or CUBRA_ORACLE_KEY_FILE
npm run test:oracle                                # unit tests, mocked API
npm run e2e:oracle                                 # oracle + repeated keeper:once on a local node (port 8791)
```

## What it does

- Source final, market closed: `resolve`. Source final, market still open: `closeNow`, then `resolve`.
- `resolve` only proposes. The 24 h challenge window follows, then the keeper finalizes, settles and claims.
- It never calls `decideChallenge`: a challenged market is logged for a person.

"Final" means all of: `closed: true`, `umaResolutionStatus: "resolved"`, no `"disputed"` in
`umaResolutionStatuses`, `outcomes` exactly `["Yes","No"]`, `outcomePrices` exactly `["1","0"]` or `["0","1"]`.
The on-chain question and sourceRef must match one entry of `markets/curated.json`, and the source question must be
unchanged. Anything else is skipped and logged. Do not drop curated entries whose markets are still undecided.

## Limits

- **Void timeout.** An imported market with no outcome 30 days after its close can be voided (refunds), and the
  keeper does that. `markets:curate` sets each close so this window outlasts the source's result by at least 7 days
  (`markets/dates.ts`) and leaves out markets that cannot (for example an election with a late runoff). The oracle
  warns in the 7 days before a void.
- **Early decisions.** `closeNow` waits for the source's *final* resolution, hours or more after the real event.
  Bets placed in between are on a known result. For ⚠ markets a person should still close early by hand.
- **One source.** It trusts one published result; the challenge window is the check on it.

## Scheduled run (`.github/workflows/oracle-keeper.yml`)

Setup, before merging into the default branch (GitHub runs schedules only from there; without the secrets every
run fails): repository secrets `CUBRA_KEEPER_PRIVATE_KEY` and `CUBRA_ORACLE_PRIVATE_KEY`, optional variable
`CUBRA_RPC_URL`. Both accounts need tBNB. Do not also run a keeper elsewhere with the same key (nonce clashes).

**Minutes.** A private repository on the free plan has 2,000 Actions minutes a month, shared with `ci`. Each job
is billed rounded up to a whole minute. Every 15 minutes is about 2,880 runs a month, so **at least 2,880 minutes**
(about 5,760 if runs take over a minute): over the free allowance after roughly 10 to 20 days. Estimated, not
measured on GitHub. To fit: the workflow runs every 30 minutes (about 1,440 at 1 minute each, `7,37 * * * *`) or hourly (about
720), or make the repository public (standard runners are then free). The 24 h challenge window and 30 day timeouts
leave room for a slower schedule. GitHub may delay or drop scheduled runs under load.
