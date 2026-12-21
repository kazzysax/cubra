# Veilcast — Confidentiality Model

> Zama judging criterion: **"Explain what stays encrypted and who can decrypt it."**
> This document is the source of truth for that answer. Contracts, frontend, tests, docs, the video and every post must match it. If code and this doc disagree, that is a bug.

## 1. How decryption works on Zama (the ground rules)

- Encrypted values live on-chain as **handles** (`euint64`, `ebool`). Contracts compute on them without decrypting.
- Who may decrypt a handle is set by Zama's on-chain **ACL**: `FHE.allow(handle, address)`. Each new handle starts with no permissions.
- **User decryption:** an allowed address signs a short-lived permit (EIP-712) in the app. Zama's KMS re-encrypts the value to a key that only that user's browser holds. Nobody else sees the clear value.
- **Public decryption:** a contract calls `FHE.makePubliclyDecryptable(handle)`. Anyone can then get the clear value plus a KMS signature, and the contract verifies it with `FHE.checkSignatures` before using it.
- Zama's key service is a **threshold network**: by Zama's design, no single operator, and not the Veilcast team, holds the decryption key.

## 2. Actors

| Actor | Role |
|---|---|
| **Bettor** | Holds cUSDC, places bets, claims payouts |
| **Public** | Anyone reading the chain, including other bettors and block explorers |
| **Market creator** | Creates a community market, proposes its outcome |
| **Oracle** | Posts outcomes and settles disputes. Holds no decryption rights |
| **Veilcast team / relayer** | Runs the app, the oracle service and the indexer. Holds no decryption rights |
| **Zama KMS** | Threshold network that performs authorized decryptions only |

## 3. What is encrypted, and who can decrypt it

| Data | Encrypted? | Who can decrypt | When |
|---|---|---|---|
| Your cUSDC balance | ✅ (ERC-7984) | **You** | Any time |
| Your bet amount | ✅ encrypted in your browser before sending | **You** (through your position) | Any time |
| Your bet side (YES/NO) | ✅ encrypted in your browser | **You** (through your position) | Any time |
| Your YES stake and NO stake per market | ✅ | **You** | Any time. **Never revealed to anyone else, even after resolution** |
| YES pool and NO pool totals | ✅ | **Nobody** while open. **Everyone** after resolution | Revealed only after the outcome is final, with a KMS proof verified on-chain |
| Your payout | ✅ computed on encrypted data | **You** | After you claim |
| Amount the market pulled from your balance | ✅ | **You** | Any time |
| Market question, close time, outcome | ❌ public | Everyone | Always |
| That your wallet placed a bet in a market | ❌ public (Phase 1) | Everyone | Hidden in Phase 2 (batching / stealth) |
| Shield (USDC → cUSDC) and unshield amounts | ❌ public | Everyone | Link to your wallet broken in Phase 2 (stealth withdrawals) |

**Who can NOT decrypt your position:** other bettors, the market creator, the oracle, the Veilcast team, block explorers, indexers. The contract computes on your stake, but no one can read it except you.

## 4. Known metadata leaks and how we handle them (be honest about these)

| Leak | Risk | Mitigation |
|---|---|---|
| A transaction shows *that* an address bet in a market | Participation is visible, not side or size | Users can place **decoy bets** (encrypted 0 looks identical to a real bet). Phase 2: batched bets and stealth addresses |
| Failed bets could reveal "insufficient balance" | Would leak balance info | Contracts **never revert on encrypted conditions**. Insufficient balance → bet of 0, same gas path, same events |
| Tiny markets: revealing totals with 1 bettor per side reveals that bettor's stake | Defeats privacy | **Minimum participants rule:** if fewer than N distinct bettors at close, the market is voided and everyone is refunded their encrypted stakes **without any reveal** |
| Timing correlation between shield and bet | Links amounts | Phase 2 batching; UI advice to shield ahead of time |
| Withdrawal to your main wallet | Links winnings to you | Phase 2 stealth withdrawals |
| Over-broad decryption permits in the browser | Stolen permit + key could decrypt more | Permits are **scoped to Veilcast contracts** and short-lived; private state resets on account/chain switch |

## 5. Rules for builders (enforced in review and tests)

1. Every new handle gets `FHE.allowThis` and, only if it is the user's own data, `FHE.allow(handle, user)`. **Never allow pools or other users' stakes to anyone.**
2. Never branch or revert on an encrypted condition. Use `FHE.select`.
3. Events carry **no amounts and no sides**: only market IDs, addresses and handles.
4. Only pool totals are ever made publicly decryptable, and only after the outcome is final and the minimum-participants rule is met.
5. Every public decryption used on-chain is verified with `FHE.checkSignatures`.
6. The oracle and admin roles have **no** ACL rights on any handle.
7. Encrypted inputs are bound to the Veilcast contract and the sender (`FHE.fromExternal`).
8. Tests assert the ACL: the user can decrypt their own data; others, the creator and the oracle cannot; pools are not decryptable before resolution.

## 6. How we show this to judges
- A **"Who can see what"** panel on every market page and in the docs.
- A demo moment: open a block explorer on a bet transaction and show it contains only ciphertext handles.
- A demo moment: a second wallet (or the oracle) tries to decrypt someone's position and is refused.
