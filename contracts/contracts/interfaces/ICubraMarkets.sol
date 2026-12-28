// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {euint32, euint64, euint128, ebool, externalEuint64, externalEbool} from "@fhevm/solidity/lib/FHE.sol";

/// @title Cubra markets (Phase 1)
/// @notice One contract, many YES/NO markets with sealed pools. Nothing about a market's bets is ever made public:
/// not the pools, not the qualifying-bettor counts, not whether the minimum was met, not even after resolution.
/// No handle is ever publicly decryptable.
/// @dev Shared interface for the contracts, services and app agents. The contracts agent owns this file;
/// every change is logged in docs/interfaces/CHANGES.md before anyone else builds on it.
/// The public BNB testnet RPC refuses eth_getLogs, so every list the app or keeper needs has a view below.
/// Events exist for a future Goldsky subgraph, never as the only source of a fact.
interface ICubraMarkets {
    enum MarketKind {
        Imported, // hand-picked by the team; outcome posted by the oracle (team multisig)
        Community // created by anyone with a bond; creator proposes, anyone may challenge
    }

    /// Time decides "betting open" vs "closed": betting is open while block.timestamp < closeTime. From closeTime
    /// on, an Open market is reported as AwaitingOutcome at once (no transaction needed).
    /// Every market goes through resolution and settlement whether or not the minimum was met; the minimum
    /// stays sealed and only decides, inside each claim, between a payout and an exact refund.
    enum MarketState {
        Open, // created; betting until closeTime
        Voided, // nobody resolved or settled in time (public timeouts): everyone gets an exact refund
        AwaitingOutcome, // closed; waiting for the oracle (imported) or the creator (community)
        Proposed, // outcome proposed (oracle or creator), challenge window running
        Challenged, // challenged, waiting for the oracle's decision
        Resolved, // outcome final; settlement may start
        Settling, // encrypted long division in progress
        Settled // multiplier ready; every position claims (payout, or refund if the minimum was not met)
    }

    struct MarketView {
        uint256 id;
        MarketKind kind;
        MarketState state;
        string question;
        string category;
        string resolution; // imported: source reference; community: resolution criteria
        address creator;
        uint64 createdAt;
        uint64 closeTime;
        uint64 proposedAt; // when the outcome was proposed (0 if not)
        bool outcome; // final from Resolved on (true = YES); while Proposed/Challenged: the proposed outcome
        uint32 settleDone; // settlement progress, in steps
        uint32 settleTotal; // 64: 1 setup step + 63 quotient bits
    }

    // ---------- events: no amounts anywhere; a side appears only in BetWithSide ----------
    event MarketCreated(uint256 indexed id, MarketKind kind, address indexed creator);
    event Bet(uint256 indexed id, address indexed account);
    event BetWithSide(uint256 indexed id, address indexed account, bool isYes);
    event OutcomeProposed(uint256 indexed id, bool outcome);
    event Challenged(uint256 indexed id, address indexed challenger);
    event Resolved(uint256 indexed id, bool outcome);
    event SettleProgress(uint256 indexed id, uint32 done, uint32 total);
    event Claimed(uint256 indexed id, address indexed account);
    /// Every move to Voided: nobody resolved within resolutionTimeout() of closeTime, or settlement not finished
    /// within settlementTimeout() of the outcome. Never because of the minimum rule (that stays sealed).
    event MarketVoided(uint256 indexed id);
    event OracleChanged(address indexed oracle);
    event SettleStepsPerTxChanged(uint32 steps);
    event ClosedEarly(uint256 indexed id);
    event BondCredited(address indexed account); // the sum: bondCreditOf(account)
    event BondWithdrawn(address indexed account);

    // ---------- creating markets ----------
    /// Admin only.
    function createImported(string calldata question, string calldata category, uint64 closeTime, string calldata sourceRef)
        external
        returns (uint256 id);

    /// Anyone. Pulls `creatorBond()` of plain USDCMock (approve first; public by design).
    function createCommunity(string calldata question, string calldata category, uint64 closeTime, string calldata criteria)
        external
        returns (uint256 id);

    // ---------- betting (from the block after creation until closeTime; earlier reverts CubraTooEarly) ----------
    /// Default in the app ("Hide my side" on). Inputs encrypted for (contract = markets, user = caller):
    /// isYes and amount in ONE encrypt call so they share `inputProof`.
    /// Debits the vault with select(); not enough balance bets 0, same events, same code path.
    function betHidden(uint256 id, externalEbool isYes, externalEuint64 amount, bytes calldata inputProof) external;

    /// "Hide my side" off: the side is public, the amount stays encrypted.
    function betPublic(uint256 id, bool isYes, externalEuint64 amount, bytes calldata inputProof) external;

    // ---------- resolution (from closeTime on; earlier reverts CubraBettingStillOpen) ----------
    /// Oracle only, any Open market: ends betting now (closeTime becomes this block's time). For when the answer
    /// becomes known before the listed close.
    function closeNow(uint256 id) external;
    /// Oracle only, imported markets. PROPOSES the outcome: the challenge window runs, then finalize().
    function resolve(uint256 id, bool outcome) external;
    /// Creator, community markets, before closeTime + creatorDeadline() (deadlines(id).proposeBy).
    function proposeOutcome(uint256 id, bool outcome) external;
    /// Anyone during the window (not the creator of a community market); pulls challengeBond() of USDCMock.
    function challenge(uint256 id) external;
    /// Oracle only; the loser of the dispute loses its bond (imported: a failed challenger's goes to owner()).
    function decideChallenge(uint256 id, bool outcome) external;
    /// Sends the caller every bond credited to them. Bonds are never pushed during resolution.
    function withdrawBonds() external;
    function bondCreditOf(address account) external view returns (uint256);
    /// Anyone. Proposed + window over: resolves with the proposed outcome and credits the creator's bond back.
    /// AwaitingOutcome resolutionTimeout() after closeTime, or Challenged after deadlines(id).voidableAfter (at
    /// least 7 days past the challenge window): voids the market (refunds); each bond is credited back to
    /// whoever posted it. Resolved or Settling for settlementTimeout() after the outcome: voids the market
    /// (refunds; bonds were settled at resolution). `deadlines(id).voidableAfter` says when.
    function finalize(uint256 id) external;
    /// Oracle, if the creator missed the proposal deadline (closeTime + creatorDeadline()). The creator's bond goes
    /// is credited to the admin (owner()).
    function resolveOverdue(uint256 id, bool outcome) external;

    // ---------- settlement and claims ----------
    /// Anyone (the keeper). Runs up to `maxSteps` steps of the encrypted long division for
    /// q = floor((poolYes + poolNo - fee) * 2^F / select(met, poolWinning, 1)), F = 20, staying under the per-tx
    /// HCU limits. The first call also computes the sealed `met` (minimumMetHandle). Never more than
    /// settleStepsPerTx() per call, whatever maxSteps says (keepers may pass less); maxSteps = 0 reverts.
    /// Loop on the state (Settled), not on a call count.
    /// With feeBps() > 0 the fee is taken from winnings inside q, only when met, and the setup step runs alone in
    /// its call.
    function settleStep(uint256 id, uint32 maxSteps) external;

    /// Settled: credits select(met, floor(stakeWinning * q / 2^F), stakeYes + stakeNo) to the caller's vault
    /// balance: a payout when the minimum was met (a loser gets an encrypted 0), else the exact stake back, with
    /// the same operations and events either way, so a claim reveals neither who won nor whether the minimum was
    /// met. Allows the account, and only the account, to decrypt minimumMetHandle(id), so its own app can say
    /// "refunded: the minimum wasn't met". Voided: refunds stakeYes + stakeNo. Once per position: a second claim
    /// reverts CubraAlreadyClaimed.
    function claim(uint256 id) external;

    /// Anyone (the keeper claims for every position after settlement, so who claims says nothing about sides).
    /// Exactly what `claim` does for `account`: credits `account`'s own vault balance, never the caller's, and
    /// emits Claimed(id, account). Already claimed (by either function): does nothing. No position: reverts.
    function claimFor(uint256 id, address account) external;

    // ---------- views (the app and keeper read these; no logs needed) ----------
    function vault() external view returns (address);
    function marketCount() external view returns (uint256);
    function getMarket(uint256 id) external view returns (MarketView memory);
    function getMarkets(uint256 offset, uint256 limit) external view returns (MarketView[] memory);
    /// Markets an account has bet in (public in Phase 1: bets are public transactions).
    function marketsOf(address account) external view returns (uint256[] memory);
    /// Number of distinct addresses that have bet in market `id` (each counted once, however many bets). Counts
    /// every bet transaction that went through, including bets the vault balance could not cover (an encrypted 0),
    /// exactly like the Bet/BetWithSide events: it is not the minimum-rule count. Reverts CubraUnknownMarket.
    function bettorCount(uint256 id) external view returns (uint256);
    /// Those addresses in first-bet order, each once: entries [offset, offset + limit), shorter at the end, empty
    /// past it. Addresses only, never a side or an amount (the same public information as the bet events), so a
    /// keeper can `claimFor` every position without eth_getLogs. Reverts CubraUnknownMarket.
    function bettorsOf(uint256 id, uint256 offset, uint256 limit) external view returns (address[] memory);
    /// Encrypted stakes; only `account` may decrypt. `claimed` and the public-side flags are plain.
    function positionOf(uint256 id, address account)
        external
        view
        returns (euint64 stakeYes, euint64 stakeNo, bool claimed, bool publicYes, bool publicNo);
    /// What the last claim credited; only `account` may decrypt.
    function payoutOf(uint256 id, address account) external view returns (euint64);
    /// The sealed "minimum met" bit, computed at the first settleStep (0 before). Never publicly decryptable:
    /// allowed to this contract and, from their claim on, to each claiming account only. Reverts
    /// CubraUnknownMarket.
    function minimumMetHandle(uint256 id) external view returns (ebool);
    /// Community: proposeBy = closeTime + creatorDeadline(), the last moment the creator may propose (0 for
    /// imported markets); challengeUntil = end of the challenge window. voidableAfter = when finalize() may void the
    /// market in its current state (AwaitingOutcome, Challenged: closeTime + resolutionTimeout(); Resolved,
    /// Settling: outcome + settlementTimeout()); 0 in every other state.
    function deadlines(uint256 id) external view returns (uint64 proposeBy, uint64 challengeUntil, uint64 voidableAfter);
    /// The sealed handles of a market, for public ACL checks: nobody (no bettor, creator, oracle, keeper or
    /// admin) is allowed to decrypt any of them, and none is publicly decryptable. `multiplier` is 0 until
    /// settlement has started. The "minimum met" bit is minimumMetHandle(id).
    function sealedHandles(uint256 id)
        external
        view
        returns (euint64 poolYes, euint64 poolNo, euint32 qualYes, euint32 qualNo, euint128 multiplier);

    // ---------- parameters ----------
    function oracle() external view returns (address);
    function bondToken() external view returns (address); // USDCMock
    function creatorBond() external view returns (uint256);
    function challengeBond() external view returns (uint256);
    function challengeWindow() external view returns (uint64);
    function creatorDeadline() external view returns (uint64);
    function feeBps() external view returns (uint16); // 0 on testnet
    function minBettors() external view returns (uint32); // 3 per side
    function minStake() external view returns (uint64); // 1 cUSDC = 1_000_000
    function settleStepsPerTx() external view returns (uint32); // safe settleStep size (HCU_REPORT.md), 13 at start
    function resolutionTimeout() external view returns (uint64); // 30 days
    function settlementTimeout() external view returns (uint64); // 30 days

    // ---------- admin (two-step ownership: transferOwnership, then acceptOwnership by the new owner) ----------
    function setOracle(address newOracle) external; // admin only
    /// Admin only. Lowers settleStepsPerTx() (if Zama's HCU limits or prices change); never raises it, never
    /// below 1. Lowering only slows settlement.
    function setSettleStepsPerTx(uint32 steps) external;
}
