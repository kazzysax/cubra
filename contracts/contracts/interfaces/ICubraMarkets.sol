// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {euint64, ebool, externalEuint64, externalEbool} from "@fhevm/solidity/lib/FHE.sol";

/// @title Cubra markets: YES/NO markets with their own market maker and live odds
/// @notice Every market has a public price (the YES odds) set by Cubra's own market maker. Orders are collected in
/// batches and stay encrypted; once a batch has at least BATCH_MIN_BETTORS accounts and is batchWindow() old, its
/// two totals (with random noise from the market maker added) are decrypted, one clearing price is computed and the
/// odds move once. Each winning share pays 1 cUSDC.
/// @dev The public BNB testnet RPC refuses eth_getLogs, so every list the app or keeper needs has a view.
interface ICubraMarkets {
    enum MarketKind {
        Imported, // added by the team; outcome posted by the oracle
        Community // created by anyone with a bond and the market's liquidity
    }

    enum MarketState {
        Open, // orders until closeTime
        Voided, // nobody resolved in time: everyone gets their exact stake back
        AwaitingOutcome,
        Proposed,
        Challenged,
        Resolved // outcome final: claims are open
    }

    enum BatchState {
        Collecting, // taking orders; nothing about it is public but who ordered
        Pricing, // closed; its noisy totals are publicly decryptable and wait for their proof
        Priced, // filled at fillPrice
        Refunded // never priced: every order in it goes back in full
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
        uint64 proposedAt;
        bool outcome; // final from Resolved on (true = YES); while Proposed/Challenged: the proposed outcome
        uint16 price; // YES price in basis points (5000 = 50%)
        uint32 batches; // batches ever opened
        bool pricing; // a batch waits for its public decryption proof
    }

    struct BatchView {
        uint64 openedAt;
        uint64 closedAt;
        uint32 bettors;
        BatchState state;
        uint16 openPrice;
        uint16 fillPrice;
        uint16 newPrice;
        bytes32 totalYes; // noisy total, publicly decryptable from Pricing on (0 while Collecting)
        bytes32 totalNo;
    }

    struct PositionView {
        uint32 pendingBatch; // batch index + 1 of the order not yet booked into the position, or 0
        euint64 pendingYes; // cUSDC ordered in that batch
        euint64 pendingNo;
        euint64 sharesYes; // filled shares (1 share pays 1 cUSDC)
        euint64 sharesNo;
        euint64 stakeYes; // cUSDC filled
        euint64 stakeNo;
        euint64 refund; // cUSDC from refunded batches, paid with the claim
        bool claimed;
        bool publicYes;
        bool publicNo;
    }

    /// What a bettor chose to make public. Handles are publicly decryptable.
    struct Reveal {
        bool side;
        bool amount;
        bytes32 yes; // side and amount: YES cUSDC; side only: ebool "has YES"; amount only: total cUSDC
        bytes32 no; // side and amount: NO cUSDC; side only: ebool "has NO"; amount only: 0
    }

    event MarketCreated(uint256 indexed id, MarketKind kind, address indexed creator);
    event Bet(uint256 indexed id, address indexed account);
    event BetWithSide(uint256 indexed id, address indexed account, bool isYes);
    event OrderCancelled(uint256 indexed id, address indexed account);
    event BatchClosed(uint256 indexed id, uint256 batch, bytes32 totalYes, bytes32 totalNo);
    event BatchPriced(uint256 indexed id, uint256 batch, uint64 totalYes, uint64 totalNo, uint16 fillPrice, uint16 newPrice);
    event BatchRefunded(uint256 indexed id, uint256 batch);
    event Revealed(uint256 indexed id, address indexed account, bool side, bool amount);
    event LiquidityAdded(address indexed from, uint256 amount);
    event OutcomeProposed(uint256 indexed id, bool outcome);
    event Challenged(uint256 indexed id, address indexed challenger);
    event Resolved(uint256 indexed id, bool outcome);
    event Claimed(uint256 indexed id, address indexed account);
    event MarketVoided(uint256 indexed id);
    event OracleChanged(address indexed oracle);
    event ClosedEarly(uint256 indexed id);
    event BondCredited(address indexed account);
    event BondWithdrawn(address indexed account);

    // ---------- creating markets ----------
    /// Admin only. `openPrice` is the starting YES price in basis points (MIN_PRICE..MAX_PRICE).
    function createImported(
        string calldata question,
        string calldata category,
        uint64 closeTime,
        string calldata sourceRef,
        uint16 openPrice
    ) external returns (uint256 id);

    /// Anyone. Pulls creatorBond() + marketLiquidity() of plain USDC (approve first). Opens at 50%.
    function createCommunity(string calldata question, string calldata category, uint64 closeTime, string calldata criteria)
        external
        returns (uint256 id);

    /// Anyone. Adds plain USDC the market maker backs team markets with.
    function addLiquidity(uint256 amount) external;

    // ---------- orders ----------
    /// Side and amount encrypted for (contract = markets, user = caller) in one input proof.
    function betHidden(uint256 id, externalEbool isYes, externalEuint64 amount, bytes calldata inputProof) external;
    /// The side is public, the amount stays encrypted.
    function betPublic(uint256 id, bool isYes, externalEuint64 amount, bytes calldata inputProof) external;
    /// Takes back an order whose batch has not been closed for pricing (or was refunded).
    function cancelOrder(uint256 id) external;

    // ---------- batches ----------
    /// Anyone. Closes the collecting batch once it has BATCH_MIN_BETTORS accounts and is batchWindow() old (or
    /// betting is over), adds the market maker's noise and makes the two noisy totals publicly decryptable.
    function closeBatch(uint256 id) external;
    /// Anyone, with Zama's public decryption of the two totals: sets the clearing price and moves the odds.
    function priceBatch(uint256 id, uint64 totalYes, uint64 totalNo, bytes calldata decryptionProof) external;

    // ---------- reveal ----------
    /// The caller makes their own side, amount, or both public. Never their wallet link.
    function reveal(uint256 id, bool side, bool amount) external;

    // ---------- resolution ----------
    function closeNow(uint256 id) external;
    function resolve(uint256 id, bool outcome) external;
    function proposeOutcome(uint256 id, bool outcome) external;
    function challenge(uint256 id) external;
    function decideChallenge(uint256 id, bool outcome) external;
    function withdrawBonds() external;
    function bondCreditOf(address account) external view returns (uint256);
    function finalize(uint256 id) external;
    function resolveOverdue(uint256 id, bool outcome) external;

    // ---------- claims ----------
    function claim(uint256 id) external;
    function claimFor(uint256 id, address account) external;

    // ---------- views ----------
    function vault() external view returns (address);
    function marketCount() external view returns (uint256);
    function getMarket(uint256 id) external view returns (MarketView memory);
    function getMarkets(uint256 offset, uint256 limit) external view returns (MarketView[] memory);
    function getBatch(uint256 id, uint256 index) external view returns (BatchView memory);
    function batchMembers(uint256 id, uint256 index) external view returns (address[] memory);
    function marketsOf(address account) external view returns (uint256[] memory);
    function bettorCount(uint256 id) external view returns (uint256);
    function bettorsOf(uint256 id, uint256 offset, uint256 limit) external view returns (address[] memory);
    function positionOf(uint256 id, address account) external view returns (PositionView memory);
    function payoutOf(uint256 id, address account) external view returns (euint64);
    function revealOf(uint256 id, address account) external view returns (Reveal memory);
    /// Values nobody may decrypt: the collecting or pricing batch's real totals and the market maker's book.
    function sealedHandles(uint256 id)
        external
        view
        returns (euint64 batchYes, euint64 batchNo, euint64 owedYes, euint64 owedNo, euint64 collected);
    function deadlines(uint256 id) external view returns (uint64 proposeBy, uint64 challengeUntil, uint64 voidableAfter);

    // ---------- parameters ----------
    function oracle() external view returns (address);
    function bondToken() external view returns (address);
    function creatorBond() external view returns (uint256);
    function challengeBond() external view returns (uint256);
    function challengeWindow() external view returns (uint64);
    function creatorDeadline() external view returns (uint64);
    function resolutionTimeout() external view returns (uint64);
    function batchWindow() external view returns (uint64);
    function marketDepth() external view returns (uint64);
    function marketLiquidity() external view returns (uint64);
    function freeLiquidity() external view returns (uint256);

    function setOracle(address newOracle) external;
}
