// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {euint64, ebool, externalEuint64, externalEbool} from "@fhevm/solidity/lib/FHE.sol";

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
        bool outcome; // valid from Resolved on (true = YES)
        uint32 settleDone; // settlement progress, in steps
        uint32 settleTotal;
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

    // ---------- creating markets ----------
    /// Admin only.
    function createImported(string calldata question, string calldata category, uint64 closeTime, string calldata sourceRef)
        external
        returns (uint256 id);

    /// Anyone. Pulls `creatorBond()` of plain USDCMock (approve first; public by design).
    function createCommunity(string calldata question, string calldata category, uint64 closeTime, string calldata criteria)
        external
        returns (uint256 id);

    // ---------- betting (before closeTime) ----------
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
    function finalize(uint256 id) external; // anyone, after an unchallenged window
    function resolveOverdue(uint256 id, bool outcome) external; // oracle, if the creator missed the deadline

    // ---------- settlement and claims ----------
    /// Anyone (the keeper). Runs up to `maxSteps` steps of the encrypted long division for
    /// q = floor((poolYes + poolNo) * 2^F / poolWinning), F = 20, staying under the per-tx HCU limits.
    function settleStep(uint256 id, uint32 maxSteps) external;

    /// Settled: credits floor(stakeWinning * q / 2^F) to the caller's vault balance. A loser is credited an
    /// encrypted 0, so a claim does not reveal who won. Voided: refunds stakeYes + stakeNo. Once per position.
    function claim(uint256 id) external;

    // ---------- views (the app and keeper read these; no logs needed) ----------
    function vault() external view returns (address);
    function marketCount() external view returns (uint256);
    function getMarket(uint256 id) external view returns (MarketView memory);
    function getMarkets(uint256 offset, uint256 limit) external view returns (MarketView[] memory);
    /// Markets an account has bet in (public in Phase 1: bets are public transactions).
    function marketsOf(address account) external view returns (uint256[] memory);
    /// Encrypted stakes; only `account` may decrypt. `claimed` and the public-side flags are plain.
    function positionOf(uint256 id, address account)
        external
        view
        returns (euint64 stakeYes, euint64 stakeNo, bool claimed, bool publicYes, bool publicNo);
    /// What the last claim credited; only `account` may decrypt.
    function payoutOf(uint256 id, address account) external view returns (euint64);
    function minimumCheckHandle(uint256 id) external view returns (ebool);

    // ---------- parameters ----------
    function oracle() external view returns (address);
    function bondToken() external view returns (address); // USDCMock
    function creatorBond() external view returns (uint256);
    function challengeBond() external view returns (uint256);
    function challengeWindow() external view returns (uint64);
    function creatorDeadline() external view returns (uint64);
    function feeBps() external view returns (uint16); // 0 on testnet
}
