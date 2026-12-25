# Automatic oracle: design proposal (draft, Dec 23, 2026; not agreed yet)

Goal: markets resolve themselves from verified sources, by a published algorithm anyone can rerun, with the team multisig only as a backstop.

## How it works

1. **Each market carries a resolution recipe, fixed at creation.** The recipe is stored on-chain, or as a hash of a published JSON file:
   - the question type (price threshold, score, official number, winner from a list, yes/no event);
   - at least 2 independent sources, each with the exact query and how to read the answer;
   - the decision time;
   - the agreement rule.

   Nobody can change the sources after betting opens.
2. **The resolver** is a service like the keeper. Once a market's decision time passes, it:
   1. fetches every source;
   2. normalizes each answer to Yes, No or Unknown;
   3. applies the agreement rule.
3. **The agreement rule.** The default is that every source must answer and all must agree. A market can instead require that a majority agree and none disagree, for example 2 of 3. Any disagreement, missing answer or unexpected format is never guessed: the resolver sends the market to the team.
4. **It proposes, it doesn't decide.** The resolver proposes the outcome on-chain together with a hash of the evidence: the raw source responses, their timestamps and the algorithm version. A challenge window follows (proposed: 2 hours for price and score markets, 24 hours otherwise). If no one challenges, anyone can finalize. If someone challenges, the team multisig decides, as community markets already work.
5. **Anyone can verify.** The evidence file is published. Anyone can rerun the resolver with the same recipe and get the same hash and outcome (`npm run resolve:check -- <market>`). The Verify page shows each market's recipe, its sources and the evidence link.
6. **It closes markets early on its own.** For markets that can be decided on any day (finding H-03), the resolver watches the sources. The moment they agree the event is decided, it calls "close now", so nobody can bet after the answer is known. This needs the "close now" function, now given to the resolver role instead of a person.

## Sources by market type (each to confirm before use)

| Type | Sources |
|---|---|
| Crypto prices | On-chain price feeds on BNB Chain, which anyone can verify (Chainlink data feeds, Binance Oracle); exchange APIs (Binance, Coinbase, Kraken) as cross-checks |
| Sports | Two independent results APIs, plus the league's official site |
| Economy | The official release (BLS, ONS, Federal Reserve, national statistics offices), cross-checked against a second publisher of the same figure |
| Awards, culture, politics | The official announcement page, plus a wire service or Wikipedia, both after a settling delay |
| Weather | The national weather service record (NWS, Met Office) |
| Imported markets | Polymarket's own final resolution (read without a key from its Gamma API, `GET /markets/{id}`: `closed`, `outcomePrices`, `umaResolutionStatus`) as one extra source, never the only one |

Free-text sources (news articles) are not used for automatic resolution. Those markets go to the team. Using an AI reader on them would be a separate, later decision.

## Contract changes

- A `resolver` role, settable by the admin through Ownable2Step, that can:
  - propose an outcome with an evidence hash, for imported markets and for community markets created from a recipe;
  - call close-now.
- Imported markets switch from the oracle's direct `resolve` to the propose, challenge window, finalize flow that community markets already use.
- A recipe hash stored per market, emitted in MarketCreated.
- The resolver has the same privacy reach as everyone else: it sees only public data and can decrypt nothing.

## Trust that remains

- The resolver's key could propose a wrong outcome; the challenge window and the team multisig catch it.
- The team multisig decides disputes.
- The sources themselves could be wrong or compromised; requiring at least 2 independent ones limits this.

## Open questions for the founder

1. Timing: before the Jan 15 submission, or after Phase 2?
2. Authority: does the resolver propose with a challenge window (recommended), or finalize directly?
3. Agreement rule: should all sources have to agree (recommended), or a majority with none disagreeing?
4. Community markets: should creators pick from recipe templates (recommended), or keep the manual propose flow as well?
