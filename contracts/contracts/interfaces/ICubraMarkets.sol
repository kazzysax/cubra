// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {euint32, euint64, euint128, ebool, externalEuint64, externalEbool} from "@fhevm/solidity/lib/FHE.sol";

/// @title Cubra markets (Phase 1)
/// @notice One contract, many YES/NO markets with sealed pools. Pool sizes are never revealed, not even after
/// resolution. The only value ever made public is the minimum-check bit of a closed market.
/// @dev Shared interface for the contracts, services and app agents. The contracts agent owns this file;
/// every change is logged in docs/interfaces/CHANGES.md before anyone else builds on it.
/// The public BNB testnet RPC refuses eth_getLogs, so every list the app or keeper needs has a view below.
/// Events exist for a future Goldsky subgraph, never as the only source of a fact.
interface ICubraMarkets {
    enum MarketKind {
        Imported, // hand-picked by the team; outcome posted by the oracle (team multisig)
        Community // created by anyone with a bond; creator proposes, anyone may challenge
    }

    /// Time decides "betting open" vs "closed": betting is open while block.timestamp < closeTime.
    enum MarketState {
        Open, // created; betting until closeTime, then waiting for the minimum check
        CheckRequested, // minimum-check bit made publicly decryptable, waiting for its proof
        Voided, // minimum not met (or never resolved): everyone gets a refund, nothing revealed
        AwaitingOutcome, // minimum met; waiting for the oracle (imported) or the creator (community)
        Proposed, // community: outcome proposed, challenge window running
        Challenged, // community: challenged, waiting for the oracle's decision
        Resolved, // outcome final; settlement may start
        Settling, // encrypted long division in progress
        Settled // multiplier ready; winners claim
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
        uint64 proposedAt; // community: when the outcome was proposed (0 if not)
        bool outcome; // final from Resolved on (true = YES); while Proposed/Challenged: the proposed outcome
        uint32 settleDone; // settlement progress, in steps
        uint32 settleTotal; // 64: 1 setup step + 63 quotient bits
    }

    // ---------- events: no amounts anywhere; a side appears only in BetWithSide ----------
    event MarketCreated(uint256 indexed id, MarketKind kind, address indexed creator);
    event Bet(uint256 indexed id, address indexed account);
    event BetWithSide(uint256 indexed id, address indexed account, bool isYes);
    event MinimumCheckRequested(uint256 indexed id, bytes32 handle);
    event MinimumCheckFinalized(uint256 indexed id, bool met);
    event OutcomeProposed(uint256 indexed id, bool outcome);
    event Challenged(uint256 indexed id, address indexed challenger);
    event Resolved(uint256 indexed id, bool outcome);
    event SettleProgress(uint256 indexed id, uint32 done, uint32 total);
    event Claimed(uint256 indexed id, address indexed account);
    /// Every move to Voided: minimum not met, nobody resolved within resolutionTimeout(), or settlement not
    /// finished within settlementTimeout().
    event MarketVoided(uint256 indexed id);
    event OracleChanged(address indexed oracle);
    event SettleStepsPerTxChanged(uint32 steps);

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

    // ---------- minimum rule: >= MIN_BETTORS per side, each with >= MIN_STAKE ----------
    /// Anyone, after closeTime. Makes the single bit (qualYes >= 3 AND qualNo >= 3) publicly decryptable.
    function requestMinimumCheck(uint256 id) external;

    /// Anyone. `abiEncodedCleartexts` and `decryptionProof` come from the Zama SDK's public decryption of
    /// minimumCheckHandle(id); verified with FHE.checkSignatures. Accepted once, for that stored handle only.
    function finalizeMinimumCheck(uint256 id, bytes calldata abiEncodedCleartexts, bytes calldata decryptionProof) external;

    // ---------- resolution ----------
    function resolve(uint256 id, bool outcome) external; // oracle only, imported markets
    function proposeOutcome(uint256 id, bool outcome) external; // creator, community markets
    function challenge(uint256 id) external; // anyone during the window; pulls challengeBond() of USDCMock
    function decideChallenge(uint256 id, bool outcome) external; // oracle only; loser of the dispute loses its bond
    /// Anyone. Proposed + window over: resolves with the proposed outcome and returns the creator's bond.
    /// AwaitingOutcome or Challenged for resolutionTimeout() after the minimum check: voids the market
    /// (refunds); the creator gets their bond back, and from Challenged the challenger's bond too (the proposal
    /// stood unrefuted). Resolved or Settling for settlementTimeout() after the outcome: voids the market
    /// (refunds; bonds were settled at resolution). `deadlines(id).voidableAfter` says when.
    function finalize(uint256 id) external;
    /// Oracle, if the creator missed the proposal deadline. The creator's bond goes to the admin (owner()).
    function resolveOverdue(uint256 id, bool outcome) external;

    // ---------- settlement and claims ----------
    /// Anyone (the keeper). Runs up to `maxSteps` steps of the encrypted long division for
    /// q = floor((poolYes + poolNo) * 2^F / poolWinning), F = 20, staying under the per-tx HCU limits.
    /// Never more than settleStepsPerTx() per call, whatever maxSteps says (keepers may pass less);
    /// maxSteps = 0 reverts.
    /// With feeBps() > 0 the fee is taken from winnings inside q, and the setup step runs alone in its call.
    function settleStep(uint256 id, uint32 maxSteps) external;

    /// Settled: credits floor(stakeWinning * q / 2^F) to the caller's vault balance. A loser is credited an
    /// encrypted 0, so a claim does not reveal who won. Voided: refunds stakeYes + stakeNo. Once per position:
    /// a second claim reverts CubraAlreadyClaimed.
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
    function minimumCheckHandle(uint256 id) external view returns (ebool);
    /// Community: proposeBy = last moment the creator may propose; challengeUntil = end of the challenge
    /// window. voidableAfter = when finalize() may void the market in its current state (AwaitingOutcome,
    /// Challenged, Resolved, Settling); 0 in every other state.
    function deadlines(uint256 id) external view returns (uint64 proposeBy, uint64 challengeUntil, uint64 voidableAfter);
    /// The sealed handles of a market, for public ACL checks: nobody (no bettor, creator, oracle, keeper or
    /// admin) is allowed to decrypt any of them. `multiplier` is 0 until settlement has started.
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
