# Cubra — Confidentiality Model

> Zama judging criterion: **"Explain what stays encrypted and who can decrypt it."**
> This document is the source of truth for that answer. Contracts, frontend, tests, docs, the video and every post must match it. If code and this doc disagree, that is a bug.

> **Status (Dec 21, 2026)**
> - **Decided by the founder:** the public sees a pseudonymous Cubra profile, the markets it entered and **the side (YES/NO) it took in each**. Stakes, balances and payouts stay encrypted. Pool totals stay encrypted until the market resolves. Nobody should be able to link a profile to the user's real wallet.
> - **Proposed, awaiting founder confirmation:** unlinking wallet and profile (deposit rounds and the relayer, §3–§4) ships in **Phase 1** rather than Phase 2 as first planned. It also depends on the round-size test (the first build task). Until both are settled, no post may say unlinkability is live. See §9.
> - **Open numbers:** N, the minimum number of qualifying profiles per side (§6); the minimum stake that counts toward N; the minimum deposit-round size.

## 1. How decryption works on Zama (the ground rules)

- Encrypted values live on-chain as **handles** (`euint64`, `ebool`, `eaddress`). Contracts compute on them without decrypting.
- Who may decrypt a handle is set by Zama's on-chain **ACL**: `FHE.allow(handle, address)`. Each new handle starts with no permissions.
- **User decryption:** an allowed address signs a short-lived permit (EIP-712) in the app. Zama's KMS re-encrypts the value to a key that only that user's browser holds. Nobody else sees the clear value.
- **Public decryption:** a contract calls `FHE.makePubliclyDecryptable(handle)`. Anyone can then get the clear value plus a KMS signature, and the contract verifies it with `FHE.checkSignatures` before using it.
- Zama's key service is a **threshold network**: by Zama's design, no single operator, and not the Cubra team, holds the decryption key.

## 2. Actors

| Actor | Role |
|---|---|
| **Bettor (you)** | Has a **wallet** (your normal address) and a **Cubra profile** (a separate key your browser creates). The wallet shields and deposits. The profile bets, claims and withdraws |
| **Public** | Anyone reading the chain, including other bettors and block explorers |
| **Market creator** | Creates a community market, proposes its outcome |
| **Oracle** | Posts outcomes and settles disputes. Holds no decryption rights |
| **Cubra relayer** | Submits the actions your profile signs and pays their gas, so the profile never needs BNB from your wallet. Holds no decryption rights and can't move funds: every action needs your profile's signature |
| **Cubra team** | Runs the app, the relayer, the oracle service and the indexer. Holds no decryption rights |
| **Zama KMS** | Threshold network that performs authorized decryptions only |

## 3. Your wallet and your profile

- **Profile key.** Your browser derives it from a one-time signature with your wallet. Your wallet never sends anything on-chain about it, and you can recover it on any device by signing the same message again. The link between wallet and profile exists only on your device.
- **Profile name.** A pseudonym (for example "silentfox"), shown publicly with the profile's address.
- **The wallet never bets.** It only shields and deposits. Everything else is signed by the profile and sent by the relayer.

## 4. Money in and out

### In: shield, deposit, claim

| Step | Sent by | What the public sees | What stays hidden |
|---|---|---|---|
| 1. Shield USDC → cUSDC (skip it if you already hold cUSDC) | Your wallet, through Zama's wrapper | "Your wallet shielded **5,000 USDC**." The amount is public, as normal USDC always is | This step says nothing about Cubra or your profile |
| 2. Deposit cUSDC into the Cubra vault | Your wallet | "Your wallet deposited into Cubra, round #12" | The amount, and which profile it is for. Both are encrypted in your browser |
| 3. Claim from the round | Your profile, through the relayer | "silentfox claimed from round #12" | The amount, and which of the round's deposits were silentfox's |

**How step 3 stays private:** the vault checks every deposit in the round against the claiming profile on encrypted data (`FHE.eq` on the encrypted profile address, then `FHE.select`). Matching deposits are added to the profile's encrypted balance and zeroed. The others add 0. The contract never learns which deposit matched, so if 15 wallets deposited in round #12, silentfox could be any of them.

If a deposit asks for more cUSDC than the wallet holds, it moves 0 instead of failing, so a failed deposit doesn't reveal the balance.

### Out: withdraw, then unshield

| Step | What the public sees | What stays hidden |
|---|---|---|
| Withdraw from your profile to an address, in a withdrawal round | "silentfox filed a withdrawal in round #7", then "this address received cUSDC from Cubra" | The amount, and which profile the address was paid from |
| Unshield cUSDC → USDC at that address | "This address received **7,000 USDC**." Public, as normal USDC always is | Which profile it came from |

**How a withdrawal stays private:** it is the mirror image of a deposit. Your profile files an encrypted request (amount and destination address, both encrypted) into the current withdrawal round. The public sees only "silentfox filed a withdrawal in round #7". When the round closes, each destination claims its funds: the vault checks every request in the round against that address on encrypted data and pays out only the matches. The relayer can submit that claim for any address, since it can only credit that address. So the payout to an address can't be traced to one profile among the round's requests.

Three ways to take money out:
- **Stealth withdrawal (unlinkable):** to a fresh one-time address that only you control. The relayer pays its gas, because funding it from your wallet would create a link. This is the way that breaks the link.
- **Split withdrawal (same address):** to your own wallet, in smaller, irregular amounts over time. It hides the amount pattern, but people can see your wallet receiving from Cubra.
- **Stay shielded:** keep the cUSDC. Nothing is revealed until you unshield.

The app warns about two mistakes: sending from a stealth address straight back to your main wallet (a public transfer that rebuilds the link), and taking out exactly what you put in (a fingerprint).

## 5. What is encrypted, and who can decrypt it

| Data | Encrypted? | Who can decrypt or see it | When |
|---|---|---|---|
| Your profile name and address | ❌ public | Everyone | Always |
| Which markets your profile entered | ❌ public | Everyone | Always |
| **Your side (YES/NO) in each market** | ❌ **public** (founder decision, Dec 21) | Everyone | From the moment you bet |
| How many profiles are on each side | ❌ public (anyone can count the bets) | Everyone | Always |
| Your stake on each side | ✅ encrypted in your browser before sending | **You** (your profile key) | Any time. **Never revealed to anyone else, even after resolution** |
| Your Cubra balance | ✅ | **You** | Any time |
| Your payout | ✅ computed on encrypted data | **You** | After you claim |
| YES pool and NO pool totals | ✅ | **Nobody** while open. **Everyone** after resolution | Revealed only after the outcome is final and both sides meet the minimum (§6), with a KMS proof verified on-chain |
| Which wallet is behind your profile | Never on-chain | Only you, on your device | Always |
| Your deposit amounts, and which profile they fund | ✅ | **You** | Any time |
| That your wallet deposited into Cubra | ❌ public | Everyone | Always |
| Shield and unshield amounts | ❌ public (normal USDC) | Everyone | Always. A stealth withdrawal keeps the unshield unlinked from your profile |
| Market question, close time, outcome | ❌ public | Everyone | Always |

**Who can NOT decrypt your stake, balance or payout:** other bettors, the market creator, the oracle, the relayer, the Cubra team, block explorers, indexers. The contract computes on your stake, but no one can read it except you.

**What a public side does and doesn't show.** A failed bet is an encrypted 0, and it looks exactly like a real bet (that is how failures stay private, §7 rule 2). So a public side shows where a profile entered, not that money is on it. A profile that enters both sides doesn't show which side holds its stake, and the count of profiles on a side says nothing about the money on it. We say this plainly in the app rather than present the head count as a signal.

## 6. Known leaks and how we handle them (be honest about these)

| Leak | Risk | Mitigation |
|---|---|---|
| **Few profiles on a side when totals are revealed** | Because sides are public, everyone knows who is on each side. With 1 profile on a side, the revealed total *is* its stake. With 2, each learns the other's | **Minimum per side:** if either side has fewer than N qualifying profiles at close, the market is voided and everyone is refunded their encrypted stakes, **with nothing revealed**. N is at least 3; the exact value is open. Side effect: a small, lopsided market (say 10 on YES, 1 on NO) is voided |
| **Puppet profiles** | Profiles are free and unlinkable, so one person can run many. Someone who holds every other stake on your side can subtract their own stakes from the revealed total and get yours. Public sides make this cheaper: they only have to fill your side | Only stakes at or above a minimum count toward N. The contract keeps that count as an encrypted counter (each profile counted once) and reveals only "minimum met" or "not met". This raises the cost of the attack but can't rule it out. Large markets are the real protection, so the app warns on markets close to the minimum |
| Using Cubra is visible from your wallet | People can see that your wallet deposited into Cubra | Deposits hide among the others in the same round. Privacy grows with the number of users: there will be a minimum round size, and the demo uses several wallets |
| Timing (deposit then claim, resolution then withdrawal) | Can hint at a link | Rounds for deposits and withdrawals; the app suggests waiting. Phase 2 adds bet batching |
| Withdrawal to your main wallet | Shows your wallet receiving from Cubra | Stealth withdrawal. A split withdrawal hides only the amount pattern |
| Exact amount in = exact amount out | A fingerprint | App warning; split or round amounts |
| The relayer sees network metadata | It receives your profile's requests and could log IP addresses, and the app sees your wallet when you deposit. Whoever runs both could try to correlate them | We don't log IPs or tie sessions together. That is a policy, not a cryptographic guarantee, and we say so. Users who need more can use a VPN or Tor |
| The relayer can refuse to submit | Your profile's actions are delayed | It can't read or move anything. Phase 2 adds a fallback |
| The app runs in your browser | Changed front-end code could leak the wallet–profile link | The link never leaves your device. The front-end code is published with the submission so anyone can check that |
| Failed bets could reveal "insufficient balance" | Would leak balance info | Contracts **never revert on encrypted conditions**. Insufficient balance → bet of 0, same gas path, same events |
| Over-broad decryption permits in the browser | A stolen permit and key could decrypt more | Permits are **scoped to Cubra contracts** and short-lived; private state resets on account or chain switch |

## 7. Rules for builders (enforced in review and tests)

1. Every new handle gets `FHE.allowThis` and, only if it is the user's own data, `FHE.allow(handle, profile)`. **Never allow pools, deposit-round entries or other users' stakes to anyone.**
2. Never branch or revert on an encrypted condition. Use `FHE.select`.
3. Events carry **no amounts**. A bet event carries the market ID, the profile address, the side (public by design) and handles. A deposit event carries the wallet and the round, never the profile.
4. Only two kinds of value are ever made publicly decryptable: the pool totals, after the outcome is final and both sides meet the minimum; and the per-side "minimum met" bit, at close.
5. Every public decryption used on-chain is verified with `FHE.checkSignatures`.
6. The oracle, admin and relayer roles have **no** ACL rights on any handle.
7. Encrypted inputs are bound to the Cubra contract and the submitting address (`FHE.fromExternal`). Relayed actions are encrypted for the relayer as submitter, and the profile's signature covers the input handles and a nonce, so nobody can replay or reuse them. *(Confirm the exact binding in the first build spike.)*
8. Tests assert the ACL: a profile can decrypt its own data; other profiles, the creator, the oracle and the relayer cannot; pools are not decryptable before resolution; a market below the minimum voids without any reveal.

## 8. How we show this to judges

- A **"Who can see what"** panel on every market page and in the docs. It says plainly that your side is public and your stake isn't.
- A demo moment: open a block explorer on a bet transaction. It shows the relayer as sender, the profile and its side, and only a handle for the amount.
- A demo moment: a second profile (or the oracle) tries to decrypt someone's stake and is refused.
- A demo moment: several wallets deposit into one round, and the profile's claim can't be matched to any one of them.

## 9. What ships when

- **Phase 1, if the founder confirms:** everything above, except the Phase 2 items below. Withdrawals go to any address you enter.
- **Phase 2:** automatic stealth addresses (ERC-5564) with sponsored gas for unshielding, bet batching against timing analysis, the relayer fallback, the Goldsky private portfolio.
- **If unlinking stays in Phase 2:** in Phase 1 your wallet acts as your profile, so the public sees your wallet, the markets it entered and its side in each. Stakes, balances, payouts and pools stay encrypted either way.
