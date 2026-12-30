# Cubra — Confidentiality Model

> Zama judging criterion: **"Explain what stays encrypted and who can decrypt it."**
> This document is the source of truth for that answer. Contracts, frontend, tests, docs, the video and every post must match it. If code and this doc disagree, that is a bug.

> **Founder decisions (Dec 21, 2026)**
> - **Sides:** each bettor chooses per bet. A side is **encrypted by default**; the bettor can choose to show it.
> - **Pool sizes are never revealed**, not even after resolution. Settlement does its division on encrypted data.
> - **Stakes, balances and payouts are always encrypted.** A shielded balance is never made public, by anyone, in any phase.
> - **Small markets:** at least **3 bettors on each side, each with at least 1 cUSDC**, or everyone gets their exact stake back through the normal sealed payout, with nothing revealed, not even whether the minimum was met.
> - **Phases:** 1 private markets · 2 private deposits and withdrawals (your profile unlinked from your wallet) · 3 choose what to reveal. Phases 1 and 2 must work on BSC testnet by Jan 15. Phase 3 will be built too, but only after the founder and the team agree exactly what can and can't be decrypted (§6).

## 1. How decryption works on Zama (the ground rules)

- Encrypted values live on-chain as **handles** (`euint64`, `euint128`, `ebool`, `eaddress`). Contracts compute on them without decrypting.
- Who may decrypt a handle is set by Zama's on-chain **ACL**: `FHE.allow(handle, address)`. Each new handle starts with no permissions.
- **User decryption:** an allowed address signs a short-lived permit (EIP-712) in the app. Zama's KMS re-encrypts the value to a key that only that user's browser holds. Nobody else sees the clear value.
- **Public decryption:** a contract calls `FHE.makePubliclyDecryptable(handle)`. Anyone can then get the clear value plus a KMS signature, and the contract verifies it with `FHE.checkSignatures` before using it.
- Zama's key service is a **threshold network**: by Zama's design, no single operator, and not the Cubra team, holds the decryption key.

## 2. Actors

| Actor | Role |
|---|---|
| **Bettor (you)** | Holds cUSDC, deposits into Cubra, bets, claims, withdraws. From Phase 2, also has a separate Cubra profile (§5) |
| **Public** | Anyone reading the chain, including other bettors and block explorers |
| **Market creator** | Creates a community market, proposes its outcome, posts a bond |
| **Oracle (a single Cubra team wallet)** | Proposes outcomes of imported markets, can close betting early, decides challenged outcomes. Holds no decryption rights |
| **Keeper** | Runs the settlement steps (§3). Anyone can be the keeper. Holds no decryption rights |
| **Cubra team** | Runs the app, the oracle service, the keeper and the indexer (and in Phase 2 the relayer). Holds no decryption rights |
| **Zama KMS** | Threshold network that performs authorized decryptions only |

## 3. Phase 1: what is encrypted, and who can decrypt it

| Data | Encrypted? | Who can decrypt or see it | When |
|---|---|---|---|
| Your cUSDC balance and your Cubra balance | ✅ | **You** | Any time. **Never made public, in any phase** |
| Your stake on each side | ✅ encrypted in your browser before sending | **You** | Any time. Never revealed to anyone else |
| Your side (YES/NO) | ✅ by default · ❌ if you choose to show it | **You** · everyone, if you show it | You choose on each bet |
| Your payout | ✅ computed on encrypted data | **You** | After you claim |
| YES and NO pool sizes | ✅ | **Nobody, ever** | Settlement divides on encrypted data, so they never need decrypting |
| The payout multiplier (all money ÷ winning side's money) | ✅ | **Nobody** | Stays encrypted; it is only used to compute each winner's encrypted payout |
| How many bettors are on each side | ✅ counted on encrypted data | **Nobody** | Not even whether the market reached its minimum. Each bettor learns that privately when they claim |
| That your wallet bet in a market | ❌ public in Phase 1 | Everyone | Phase 2 replaces your wallet with an unlinked profile |
| That your wallet deposited into or withdrew from Cubra | ❌ public | Everyone | The amounts are encrypted |
| Shield and unshield amounts (USDC ↔ cUSDC) | ❌ public | Everyone | Normal USDC is always public |
| Market question, category, close time, outcome | ❌ public | Everyone | Always |
| Creator and challenger bonds on community markets | ❌ public, fixed amounts | Everyone | Always |

**Who can NOT decrypt your stake, balance, side (if hidden) or payout:** other bettors, the market creator, the oracle, the keeper, the Cubra team, block explorers, indexers. The contract computes on them, but only you can read them.

**A hidden side** is an encrypted yes/no. The bet adds your encrypted amount to one pool and an encrypted 0 to the other, so both pool handles change and nobody can tell which side you took. **A shown side** appears in the bet's event and adds only to that side's pool.

**A failed bet** (not enough balance) becomes an encrypted 0. It goes through the same steps and emits the same events as a real bet, and never reverts, so it reveals nothing about your balance. Equal gas on the real network is still to be measured on testnet; the local mock costs less for a zero.

### How settlement works without revealing the pools

- A winner's payout is *your winning stake × (all money in the market ÷ money on the winning side)*.
- Zama can divide an encrypted number by a public number, but not by another encrypted number. So the contract works out the multiplier by long division on encrypted values. It does a few steps per transaction until the multiplier is done. Anyone can send these steps (the keeper), and they reveal nothing.
- The multiplier stays encrypted. Each winner's payout is their encrypted stake × the encrypted multiplier, **rounded down**, so payouts never add up to more than the pool. Any dust stays in the contract.
- Nobody, including the Cubra team, the oracle and the keeper, ever sees a pool size or the multiplier.
- **What a winner can work out:** from your own stake and your own payout, you can work out that market's multiplier. That is arithmetic on your own numbers. It gives the ratio between the pools, not their size. With very few bettors it could say more, which is why the minimum rule below exists.

## 4. Phase 1: known leaks and how we handle them (be honest about these)

| Leak | Risk | Mitigation |
|---|---|---|
| Your wallet's participation is visible | Anyone can see that your wallet bet in a market (not your side unless you show it, never your size) | Phase 2: bets come from a profile that can't be linked to your wallet |
| Showing your side | Everyone sees it | Your choice on each bet. Hidden is the default |
| Very few bettors | A winner can learn more from their own payout. For example, a sole winner learns the whole pool, and if there is only one bettor on the losing side, that bettor's stake | **Minimum rule:** at least 3 bettors on each side, each with at least 1 cUSDC, counted on encrypted data (each bettor once). If not met, every bettor's sealed payout is simply their exact stake back. Nothing is made public, not even whether the minimum was met; each bettor can decrypt that for their own market after claiming |
| Puppet accounts | Accounts are free, so one person can run many. Someone holding every other stake in a market could work out yours from their own payouts | The 1 cUSDC minimum makes this cost money. It can't rule it out: large markets are the real protection, and the ticket shows a note while a market has fewer than 10 bettors |
| Timing between shield, deposit and bet | Can link amounts | Shield ahead of time (the app suggests it). Phase 2 adds deposit rounds |
| Failed bets or deposits could reveal "not enough balance" | Would leak balance info | Contracts **never revert on encrypted conditions**: a failed amount becomes 0, with the same operations and the same events (equal gas still to be measured on testnet) |
| Claiming before the keeper | Only winners have a reason to claim, so the wallets that claim could reveal sides | The keeper claims for every bettor, winners and losers alike, in the same pass that settles the market. A winner who claims in the seconds before the keeper, or while the keeper is down, still stands out |
| Over-broad decryption permits in the browser | A stolen permit and key could decrypt more | Permits cover **only the Cubra contracts and your cUSDC**, and the permit and its key last 1 day; private state resets on account or chain switch, or with "Reset private state" |

**Trust assumptions (not leaks, but we name them):** the Cubra oracle proposes imported outcomes, can close betting early, and decides every challenged outcome (imported or community), so it has the final word; an unchallenged wrong outcome also becomes final, and the admin can replace the oracle at once. It may bet itself, which sealed pools hide. It can't see any stake, but users trust it to report outcomes honestly. We say this openly and plan a decentralized oracle before mainnet. The Zama KMS is a threshold network.

## 5. Phase 2: private deposits and withdrawals (profile unlinked from wallet)

Phase 2 replaces "your wallet bet in this market" with "your profile bet in this market", and nobody can link the profile to your wallet.

### Your wallet and your profile
- **Profile key.** Your browser derives it from a one-time signature with your wallet. Your wallet never sends anything on-chain about it, and you can recover it on any device by signing the same message again. The link exists only on your device.
- **Profile name.** A pseudonym (for example "silentfox"), shown publicly with the profile's address.
- **The wallet never bets.** It shields and deposits. The profile bets, claims and withdraws, sending its own transactions, so its encrypted inputs are bound to the profile and nobody can reuse them. The **Cubra relayer** tops up the profile's gas with test BNB, so the profile never needs BNB from your wallet, and it sends withdrawal payouts. It can't decrypt anything, act for the profile or move funds anywhere but to the address a payout names.

### In: shield, deposit, claim

| Step | Sent by | What the public sees | What stays hidden |
|---|---|---|---|
| 1. Shield USDC → cUSDC (skip it if you hold cUSDC) | Your wallet, through Zama's wrapper | "Your wallet shielded **5,000 USDC**." Public, as normal USDC always is | Nothing about Cubra or your profile |
| 2. Deposit cUSDC into the Cubra vault | Your wallet | "Your wallet deposited into Cubra, round #12" | The amount, and which profile it is for. Both encrypted in your browser |
| 3. Claim from the round | Your profile (gas from the relayer) | "silentfox claimed from round #12" | The amount, and which of the round's deposits were silentfox's |

The vault checks every deposit in the round against the claiming profile on encrypted data (`FHE.eq` on the encrypted profile address, then `FHE.select`). Matches are added to the profile's encrypted balance and zeroed; the rest add 0. The contract never learns which deposit matched, so if 15 wallets deposited in round #12, silentfox could be any of them.

### Out: withdraw, then unshield

| Step | What the public sees | What stays hidden |
|---|---|---|
| Withdraw from your profile, in a withdrawal round | "silentfox filed a withdrawal in round #7", then "this address received cUSDC from Cubra" | The amount, and which profile the address was paid from |
| Unshield cUSDC → USDC at that address | "This address received **7,000 USDC**." Public, as normal USDC always is | Which profile it came from |

A withdrawal is the mirror image of a deposit: your profile files an encrypted request (amount and destination, both encrypted) into the round, and each destination later claims, matched on encrypted data. The relayer can submit that claim for any address, since it can only credit that address.

- **One-time address (unlinkable):** to a fresh address derived from your profile key, so only you control it and you can recover it by opening your profile again. The relayer sends the payout and can top up its gas, because funding it from your wallet would create a link.
- **Split withdrawal (same address):** to your own wallet, in smaller, irregular amounts over time. It hides the amount pattern, but people see your wallet receiving from Cubra.
- **Stay shielded:** keep the cUSDC. Nothing is revealed until you unshield.

The app warns about two mistakes: sending from a stealth address straight back to your main wallet, and taking out exactly what you put in.

### Phase 2 leaks
| Leak | Risk | Mitigation |
|---|---|---|
| Using Cubra is visible from your wallet | People can see your wallet deposited | Your deposit hides among the round's others. Minimum round size (to be set after the round-size test) |
| Timing (deposit then claim, resolution then withdrawal) | Can hint at a link | Rounds; the app suggests waiting |
| Withdrawal to your main wallet | Shows your wallet receiving from Cubra | Stealth withdrawal |
| The relayer sees network metadata | It could log IP addresses, and the app sees your wallet when you deposit | We don't log IPs or tie sessions together. A policy, not a cryptographic guarantee, and we say so. Users who need more can use a VPN or Tor |
| The relayer can refuse gas or payouts | Your profile's actions are delayed | It can't read or move anything. Anyone can call `payOut` and the round closes, so a profile with gas from elsewhere needs no relayer |
| Round flooding | Someone fills a round with their own 0-amount deposits or requests, shrinking the real anonymity set (they know which slots are theirs) | No cheap on-chain fix. The app shows each round's size; policy and monitoring on testnet |
| A round below the minimum | Its money waits until the round fills | After 24 h (testnet) each depositor or requester can take their own slot back |
| Pending rounds live in your browser | Another device won't list your pending claims and payouts | Open your profile on the same browser, or a later "find my rounds" with an RPC that serves logs |
| The app runs in your browser | Changed front-end code could leak the wallet–profile link | The link never leaves your device; the front-end code is published so anyone can check |

## 6. Phase 3: choose what to reveal (draft, to be agreed before building)

> **Not final.** This is the starting list from the founder's Dec 21 answers. Before any Phase 3 code is written, the founder and the team agree item by item what can be decrypted, by whom, and what never can.

You decide what becomes public, item by item. Off by default.
- **Bet sizes:** show how much you staked on a bet, for example after the market resolves.
- **Track record:** win rate and returns, for opt-in leaderboards, computed from your encrypted history.
- **Auditor view:** share your bets and payouts with one address you choose (for example an accountant), using OpenZeppelin's ObserverAccess.

**Never revealable:** your shielded balances (your cUSDC balance and your Cubra balance). Pool sizes also stay sealed, because they belong to every bettor in the market, not to one person.

## 7. Rules for builders (enforced in review and tests)

1. Every new handle gets `FHE.allowThis` and, only if it is the user's own data, `FHE.allow(handle, owner)`. **Never allow pools, multipliers, counters, round entries or other users' data to anyone.**
2. Never branch or revert on an encrypted condition. Use `FHE.select`.
3. Events carry **no amounts**. A bet event carries the market ID, the account and the side **only if the bettor chose to show it**.
4. In Phases 1 and 2, no value is ever made publicly decryptable. The "minimum met" bit stays sealed: only the markets contract and each claiming bettor (for their own market) can decrypt it. Pool sizes, the multiplier and the counts are never decryptable by anyone. Phase 3 adds reveals the user starts, of their own bet sizes and record, never balances.
5. Every public decryption used on-chain is verified with `FHE.checkSignatures`.
6. The oracle, admin, keeper and (Phase 2) relayer roles have **no** ACL rights on any handle.
7. Encrypted inputs are bound to the Cubra contract and the submitting address (`FHE.fromExternal`). For relayed Phase 2 actions, the profile's signature also covers the input handles and a nonce, so nobody can replay or reuse them.
8. Payouts round down; the sum of payouts never exceeds the pool. Tests check settlement against a plaintext reference model.
9. Tests assert the ACL: a bettor can decrypt their own data; other bettors, the creator, the oracle and the keeper cannot; pools, the multiplier and the counts are never decryptable; a market below the minimum refunds every stake through the normal claim, with the same operations and events as a payout, and reveals nothing.

## 8. How we show this to judges

- A **"Who can see what"** panel on every market page and in the docs.
- The explorer: a bet with a hidden side shows only handles, and both pool handles change. No amount, no side.
- A second wallet (or the oracle) tries to decrypt someone's stake and is refused.
- Settlement: the steps run, the market pays out, and the pools are never decrypted. The winner decrypts only their own payout.
- Phase 2: several wallets deposit into one round, and the profile's claim can't be matched to any one of them.


### Phase 2 fixes after review (Dec 23)
- **Claim every round:** a profile claims every closed round since it was created, so its claims don't point to its wallet's deposits.
- **RPC metadata:** the profile uses its own unbatched RPC client on a different host, so no request names both addresses. The provider still sees your IP; use a VPN if that matters.
- **Splits to one address link it to your profile:** each split uses a fresh one-time address by default, with a warning otherwise.
- **One slot per address per round** limits flooding from one wallet; many wallets can still flood.
- **Profile key v2:** EIP-712 typed data tied to the chain and the vault, ECDSA wallets only.
- **Check the site before you sign (profile key v3):** a signature can't be tied to a website, so the wallet prompt tells you to check the site address. An optional passphrase is mixed into the key, so a stolen signature alone can't open your profile. Only the fact that you use one is stored, never the passphrase.
- **Stuck rounds:** a round past its timeout takes no new deposits, and only live slots count toward closing, so a refund can't leave one real slot in a round that looks bigger.
- **Open:** the profile and wallet connections still poll on related timers, and many wallets can still flood a round (no cheap fix before mainnet).
