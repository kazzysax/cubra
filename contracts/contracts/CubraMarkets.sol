// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint64, externalEbool, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

import {CubraPricing} from "./CubraPricing.sol";
import {ICubraMarkets} from "./interfaces/ICubraMarkets.sol";
import {ICubraVault} from "./interfaces/ICubraVault.sol";

/// The part of the confidential USDC wrapper the market maker uses to back a market.
interface ICubraWrapper {
    function underlying() external view returns (address);
    function wrap(address to, uint256 amount) external;
}

/// @title Cubra markets
/// @notice Many YES/NO markets, each with its own market maker. See ICubraMarkets for the batch rules.
/// @dev Privacy (docs/CONFIDENTIALITY.md):
/// - an order's amount and (unless shown) side are encrypted; a position is readable by its account only;
/// - the only values ever made publicly decryptable are a closed batch's two noisy totals, and what a bettor
///   chooses to reveal about their own position;
/// - nothing reverts or branches on an encrypted value (FHE.select only);
/// - the admin, oracle and keeper hold no ACL right on any handle.
/// Solvency: each funded market is backed by marketLiquidity() cUSDC wrapped into the vault. When a batch is
/// priced, the contract checks on encrypted data that what it would owe on either side is at most what it has
/// collected plus that liquidity; if not, the whole batch is refunded (inside each position, revealing nothing).
contract CubraMarkets is ICubraMarkets, ZamaBscConfig, Ownable2Step, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint32 public constant BATCH_MIN_BETTORS = 3;
    uint64 public constant MAX_ORDER = 500_000_000; // 500 cUSDC per order; a bigger one orders 0
    /// The market maker's noise on each side of a batch is a random number of shares below this (a power of two).
    uint64 public constant NOISE_SHARES = 1 << 26; // about 67 shares
    uint16 public constant MIN_PRICE = CubraPricing.MIN_PRICE;
    uint16 public constant MAX_PRICE = CubraPricing.MAX_PRICE;
    uint64 public constant RESOLUTION_TIMEOUT = 30 days;
    uint64 public constant DECISION_TIMEOUT = 7 days;
    uint64 public constant MAX_MARKET_DURATION = 365 days;
    uint64 private constant SCALE = 10_000;
    uint256 private constant MAX_QUESTION_BYTES = 512;
    uint256 private constant MAX_CATEGORY_BYTES = 64;
    uint256 private constant MAX_RESOLUTION_BYTES = 2_048;

    error CubraUnknownMarket(uint256 id);
    error CubraWrongState(uint256 id, MarketState state);
    error CubraWrongKind(uint256 id);
    error CubraBettingClosed(uint256 id);
    error CubraBettingStillOpen(uint256 id);
    error CubraNotOracle(address caller);
    error CubraNotCreator(address caller);
    error CubraCreatorCannotChallenge();
    error CubraDeadlinePassed(uint256 id);
    error CubraTooEarly(uint256 id);
    error CubraStillPricing(uint256 id);
    error CubraBatchNotReady(uint256 id);
    error CubraNoOrder(uint256 id, address account);
    error CubraNoLiquidity();
    error CubraNoPosition(uint256 id, address account);
    error CubraAlreadyClaimed(uint256 id, address account);
    error CubraNothingToReveal();
    error CubraInvalidParameter();
    error CubraRenounceDisabled();
    error CubraNoBondCredit(address account);

    struct Market {
        MarketKind kind;
        MarketState state;
        bool outcome;
        bool funded; // liquidity wrapped into the vault (at the first order)
        uint16 price;
        uint32 pricing; // index + 1 of the batch waiting for its proof, or 0
        address creator;
        address challenger;
        uint64 createdAt;
        uint64 closeTime;
        uint64 proposedAt;
        uint64 createdBlock;
        string question;
        string category;
        string resolution;
    }

    struct Batch {
        uint64 openedAt;
        uint64 closedAt;
        uint32 bettors;
        BatchState state;
        uint16 openPrice;
        uint16 fillPrice;
        uint16 newPrice;
        euint64 yes; // real totals: nobody may decrypt
        euint64 no;
        euint64 publicYes; // real total plus the market maker's noise
        euint64 publicNo;
        ebool filled; // false: the market maker could not back this batch
    }

    /// The market maker's book for one market. Nobody may decrypt it.
    struct Book {
        euint64 owedYes; // shares owed if YES
        euint64 owedNo;
        euint64 collected; // cUSDC from filled orders
    }

    struct Position {
        uint32 pending;
        bool entered;
        bool claimed;
        bool publicYes;
        bool publicNo;
        euint64 pendingYes;
        euint64 pendingNo;
        euint64 sharesYes;
        euint64 sharesNo;
        euint64 stakeYes;
        euint64 stakeNo;
        euint64 refund;
        euint64 payout;
    }

    struct Params {
        ICubraVault vault;
        IERC20 bondToken; // plain USDC: bonds, and the underlying of the vault's cUSDC
        address oracle;
        address admin;
        uint256 creatorBond;
        uint256 challengeBond;
        uint64 challengeWindow;
        uint64 creatorDeadline;
        uint64 batchWindow;
        uint64 marketDepth; // shares (6 decimals) that move a price from 0 to 1
        uint64 marketLiquidity; // USDC (6 decimals) behind one market
    }

    ICubraVault private immutable _vault;
    IERC20 private immutable _bondToken;
    uint256 private immutable _creatorBond;
    uint256 private immutable _challengeBond;
    uint64 private immutable _challengeWindow;
    uint64 private immutable _creatorDeadline;
    uint64 private immutable _batchWindow;
    uint64 private immutable _depth;
    uint64 private immutable _liquidity;

    address private _oracle;
    uint256 private _freeLiquidity;
    Market[] private _markets;
    mapping(uint256 id => Batch[]) private _batches;
    mapping(uint256 id => mapping(uint256 index => address[])) private _members;
    mapping(uint256 id => Book) private _books;
    mapping(uint256 id => mapping(address account => Position)) private _positions;
    mapping(uint256 id => mapping(address account => Reveal)) private _reveals;
    mapping(address account => uint256[]) private _marketsOf;
    mapping(uint256 id => address[]) private _bettors;
    mapping(address account => uint256) private _bondCredit;

    constructor(Params memory p) Ownable(p.admin) {
        if (
            address(p.vault) == address(0) ||
            address(p.bondToken) == address(0) ||
            p.oracle == address(0) ||
            p.challengeWindow == 0 ||
            p.creatorDeadline == 0 ||
            p.marketDepth == 0 ||
            p.marketLiquidity == 0 ||
            ICubraWrapper(p.vault.token()).underlying() != address(p.bondToken)
        ) revert CubraInvalidParameter();
        _vault = p.vault;
        _bondToken = p.bondToken;
        _oracle = p.oracle;
        _creatorBond = p.creatorBond;
        _challengeBond = p.challengeBond;
        _challengeWindow = p.challengeWindow;
        _creatorDeadline = p.creatorDeadline;
        _batchWindow = p.batchWindow;
        _depth = p.marketDepth;
        _liquidity = p.marketLiquidity;
        emit OracleChanged(p.oracle);
    }

    modifier onlyOracle() {
        if (msg.sender != _oracle) revert CubraNotOracle(msg.sender);
        _;
    }

    // ================================================================ creating markets and liquidity

    /// @inheritdoc ICubraMarkets
    function createImported(
        string calldata question,
        string calldata category,
        uint64 closeTime,
        string calldata sourceRef,
        uint16 openPrice
    ) external onlyOwner returns (uint256 id) {
        if (openPrice < MIN_PRICE || openPrice > MAX_PRICE) revert CubraInvalidParameter();
        id = _create(MarketKind.Imported, question, category, closeTime, sourceRef, openPrice);
    }

    /// @inheritdoc ICubraMarkets
    function createCommunity(
        string calldata question,
        string calldata category,
        uint64 closeTime,
        string calldata criteria
    ) external nonReentrant returns (uint256 id) {
        id = _create(MarketKind.Community, question, category, closeTime, criteria, SCALE_HALF);
        // The creator backs their own market, so a creator who decides the outcome can only take their own money.
        _bondToken.safeTransferFrom(msg.sender, address(this), _creatorBond + _liquidity);
    }

    uint16 private constant SCALE_HALF = 5_000;

    function _create(
        MarketKind kind,
        string calldata question,
        string calldata category,
        uint64 closeTime,
        string calldata resolution,
        uint16 openPrice
    ) private returns (uint256 id) {
        if (
            closeTime <= block.timestamp ||
            closeTime > block.timestamp + MAX_MARKET_DURATION ||
            bytes(question).length == 0 ||
            bytes(question).length > MAX_QUESTION_BYTES ||
            bytes(category).length > MAX_CATEGORY_BYTES ||
            bytes(resolution).length > MAX_RESOLUTION_BYTES
        ) revert CubraInvalidParameter();

        id = _markets.length;
        Market storage m = _markets.push();
        m.kind = kind;
        m.state = MarketState.Open;
        m.price = openPrice;
        m.creator = msg.sender;
        m.createdAt = uint64(block.timestamp);
        m.createdBlock = uint64(block.number);
        m.closeTime = closeTime;
        m.question = question;
        m.category = category;
        m.resolution = resolution;

        emit MarketCreated(id, kind, msg.sender);
    }

    /// @inheritdoc ICubraMarkets
    function addLiquidity(uint256 amount) external nonReentrant {
        _freeLiquidity += amount;
        _bondToken.safeTransferFrom(msg.sender, address(this), amount);
        emit LiquidityAdded(msg.sender, amount);
    }

    /// Wraps a market's liquidity into the vault, once, at its first order.
    function _fund(Market storage m) private {
        if (m.funded) return;
        if (m.kind == MarketKind.Imported) {
            if (_freeLiquidity < _liquidity) revert CubraNoLiquidity();
            _freeLiquidity -= _liquidity;
        }
        m.funded = true;
        address token = _vault.token();
        _bondToken.forceApprove(token, _liquidity);
        ICubraWrapper(token).wrap(address(_vault), _liquidity);
    }

    // ================================================================ orders

    /// @inheritdoc ICubraMarkets
    function betHidden(
        uint256 id,
        externalEbool isYes,
        externalEuint64 amount,
        bytes calldata inputProof
    ) external nonReentrant {
        _requireBettingOpen(id);
        ebool yes = FHE.fromExternal(isYes, inputProof);
        euint64 amt = _take(FHE.fromExternal(amount, inputProof));
        euint64 toYes = FHE.select(yes, amt, FHE.asEuint64(0));
        _order(id, toYes, FHE.sub(amt, toYes));
        emit Bet(id, msg.sender);
    }

    /// @inheritdoc ICubraMarkets
    function betPublic(uint256 id, bool isYes, externalEuint64 amount, bytes calldata inputProof) external nonReentrant {
        _requireBettingOpen(id);
        euint64 amt = _take(FHE.fromExternal(amount, inputProof));
        euint64 zero = FHE.asEuint64(0);
        _order(id, isYes ? amt : zero, isYes ? zero : amt);
        if (isYes) _positions[id][msg.sender].publicYes = true;
        else _positions[id][msg.sender].publicNo = true;
        emit BetWithSide(id, msg.sender, isYes);
    }

    function _requireBettingOpen(uint256 id) private view {
        Market storage m = _market(id);
        if (m.state != MarketState.Open || block.timestamp >= m.closeTime) revert CubraBettingClosed(id);
        if (block.number <= m.createdBlock) revert CubraTooEarly(id);
    }

    /// Moves the order out of the caller's vault balance: 0 if it is over MAX_ORDER or the balance is too small.
    function _take(euint64 requested) private returns (euint64) {
        euint64 capped = FHE.select(FHE.le(requested, MAX_ORDER), requested, FHE.asEuint64(0));
        FHE.allowTransient(capped, address(_vault));
        return _vault.debit(msg.sender, capped);
    }

    function _order(uint256 id, euint64 toYes, euint64 toNo) private {
        _fund(_markets[id]);
        Position storage p = _positions[id][msg.sender];
        if (!p.entered) {
            p.entered = true;
            _marketsOf[msg.sender].push(id);
            _bettors[id].push(msg.sender);
        }
        _fold(id, msg.sender, p);

        uint256 n = _batches[id].length;
        if (n == 0 || _batches[id][n - 1].state != BatchState.Collecting) {
            _batches[id].push();
            ++n;
        }
        Batch storage b = _batches[id][n - 1];
        // An order still waiting in an earlier batch (being priced right now) has to be priced first.
        if (p.pending != 0 && p.pending != n) revert CubraStillPricing(id);
        if (p.pending == 0) {
            p.pending = uint32(n);
            if (b.bettors == 0) b.openedAt = uint64(block.timestamp);
            b.bettors += 1;
            _members[id][n - 1].push(msg.sender);
        }
        p.pendingYes = _keepFor(FHE.add(p.pendingYes, toYes), msg.sender);
        p.pendingNo = _keepFor(FHE.add(p.pendingNo, toNo), msg.sender);
        b.yes = _keep(FHE.add(b.yes, toYes));
        b.no = _keep(FHE.add(b.no, toNo));
    }

    /// @inheritdoc ICubraMarkets
    function cancelOrder(uint256 id) external nonReentrant {
        Market storage m = _market(id);
        Position storage p = _positions[id][msg.sender];
        if (p.pending == 0) revert CubraNoOrder(id, msg.sender);
        Batch storage b = _batches[id][p.pending - 1];
        if (b.state == BatchState.Collecting) {
            // After the close, a batch that has enough bettors will be priced: its orders stay in.
            if (block.timestamp >= m.closeTime && b.bettors >= BATCH_MIN_BETTORS) revert CubraBettingClosed(id);
            b.yes = _keep(FHE.sub(b.yes, p.pendingYes));
            b.no = _keep(FHE.sub(b.no, p.pendingNo));
            b.bettors -= 1;
        } else if (b.state != BatchState.Refunded) {
            revert CubraStillPricing(id);
        }
        euint64 back = FHE.add(p.pendingYes, p.pendingNo);
        _clearPending(p);
        FHE.allowTransient(back, address(_vault));
        _vault.credit(msg.sender, back);
        emit OrderCancelled(id, msg.sender);
    }

    function _clearPending(Position storage p) private {
        p.pending = 0;
        p.pendingYes = euint64.wrap(0);
        p.pendingNo = euint64.wrap(0);
    }

    /// Books a priced or refunded order into the position. Leaves one that is still waiting.
    function _fold(uint256 id, address account, Position storage p) private {
        if (p.pending == 0) return;
        Batch storage b = _batches[id][p.pending - 1];
        if (b.state == BatchState.Priced) {
            _book(account, p, b.filled, b.fillPrice);
        } else if (b.state == BatchState.Refunded) {
            p.refund = _keepFor(FHE.add(p.refund, FHE.add(p.pendingYes, p.pendingNo)), account);
        } else {
            return;
        }
        _clearPending(p);
    }

    function _book(address account, Position storage p, ebool filled, uint16 price) private {
        euint64 zero = FHE.asEuint64(0);
        euint64 yes = FHE.select(filled, p.pendingYes, zero);
        euint64 no = FHE.select(filled, p.pendingNo, zero);
        p.sharesYes = _keepFor(FHE.add(p.sharesYes, _shares(yes, price)), account);
        p.sharesNo = _keepFor(FHE.add(p.sharesNo, _shares(no, SCALE - price)), account);
        p.stakeYes = _keepFor(FHE.add(p.stakeYes, yes), account);
        p.stakeNo = _keepFor(FHE.add(p.stakeNo, no), account);
        euint64 back = FHE.select(filled, zero, FHE.add(p.pendingYes, p.pendingNo));
        p.refund = _keepFor(FHE.add(p.refund, back), account);
    }

    /// floor(amount / price): orders are at most MAX_ORDER each, so amount * SCALE fits 64 bits.
    function _shares(euint64 amount, uint64 price) private returns (euint64) {
        return FHE.div(FHE.mul(amount, SCALE), price);
    }

    // ================================================================ batches

    /// @inheritdoc ICubraMarkets
    function closeBatch(uint256 id) external nonReentrant {
        Market storage m = _market(id);
        MarketState state = _stateOf(m);
        if (state != MarketState.Open && state != MarketState.AwaitingOutcome) revert CubraWrongState(id, state);
        if (m.pricing != 0) revert CubraStillPricing(id);
        uint256 n = _batches[id].length;
        if (n == 0) revert CubraBatchNotReady(id);
        Batch storage b = _batches[id][n - 1];
        if (
            b.state != BatchState.Collecting ||
            b.bettors < BATCH_MIN_BETTORS ||
            (block.timestamp < b.openedAt + _batchWindow && block.timestamp < m.closeTime)
        ) revert CubraBatchNotReady(id);

        b.state = BatchState.Pricing;
        b.closedAt = uint64(block.timestamp);
        b.openPrice = m.price;
        m.pricing = uint32(n);
        b.publicYes = _noisy(b.yes, m.price);
        b.publicNo = _noisy(b.no, SCALE - m.price);
        emit BatchClosed(id, n - 1, euint64.unwrap(b.publicYes), euint64.unwrap(b.publicNo));
    }

    /// The real total plus a random number of the market maker's own shares, priced, made publicly decryptable.
    function _noisy(euint64 total, uint64 price) private returns (euint64 out) {
        euint64 noise = FHE.div(FHE.mul(FHE.randEuint64(NOISE_SHARES), price), SCALE);
        out = _keep(FHE.add(total, noise));
        FHE.makePubliclyDecryptable(out);
    }

    /// @inheritdoc ICubraMarkets
    function priceBatch(
        uint256 id,
        uint64 totalYes,
        uint64 totalNo,
        bytes calldata decryptionProof
    ) external nonReentrant {
        Market storage m = _market(id);
        if (m.pricing == 0) revert CubraBatchNotReady(id);
        uint256 index = m.pricing - 1;
        Batch storage b = _batches[id][index];
        _checkTotals(b, totalYes, totalNo, decryptionProof);

        (uint16 fill, uint16 next) = CubraPricing.clear(b.openPrice, totalYes, totalNo, _depth);
        b.fillPrice = fill;
        b.newPrice = next;
        b.state = BatchState.Priced;
        m.price = next;
        m.pricing = 0;
        _back(_books[id], b, fill);
        emit BatchPriced(id, index, totalYes, totalNo, fill, next);
    }

    function _checkTotals(Batch storage b, uint64 totalYes, uint64 totalNo, bytes calldata proof) private {
        bytes32[] memory handles = new bytes32[](2);
        handles[0] = euint64.unwrap(b.publicYes);
        handles[1] = euint64.unwrap(b.publicNo);
        FHE.checkSignatures(handles, abi.encode(totalYes, totalNo), proof);
    }

    /// Takes the batch into the market maker's book only if what it would then owe on either side is covered.
    function _back(Book storage k, Batch storage b, uint16 fill) private {
        euint64 owedYes = FHE.add(k.owedYes, _shares(b.yes, fill));
        euint64 owedNo = FHE.add(k.owedNo, _shares(b.no, SCALE - fill));
        euint64 collected = FHE.add(k.collected, FHE.add(b.yes, b.no));
        euint64 cover = FHE.add(collected, _liquidity);
        ebool ok = FHE.and(FHE.le(owedYes, cover), FHE.le(owedNo, cover));
        k.owedYes = _keep(FHE.select(ok, owedYes, k.owedYes));
        k.owedNo = _keep(FHE.select(ok, owedNo, k.owedNo));
        k.collected = _keep(FHE.select(ok, collected, k.collected));
        FHE.allowThis(ok);
        b.filled = ok;
    }

    /// An order batch that can no longer be priced goes back to its bettors.
    function _dropBatches(uint256 id, Market storage m) private {
        if (m.pricing != 0) {
            _refund(id, m.pricing - 1);
            m.pricing = 0;
        }
        _dropCollecting(id);
    }

    function _dropCollecting(uint256 id) private {
        uint256 n = _batches[id].length;
        if (n != 0 && _batches[id][n - 1].state == BatchState.Collecting) _refund(id, n - 1);
    }

    function _refund(uint256 id, uint256 index) private {
        _batches[id][index].state = BatchState.Refunded;
        emit BatchRefunded(id, index);
    }

    // ================================================================ reveal

    /// @inheritdoc ICubraMarkets
    function reveal(uint256 id, bool side, bool amount) external nonReentrant {
        if (!side && !amount) revert CubraNothingToReveal();
        Position storage p = _positions[id][msg.sender];
        if (!p.entered) revert CubraNoPosition(id, msg.sender);
        _fold(id, msg.sender, p);
        euint64 yes = FHE.add(p.stakeYes, p.pendingYes);
        euint64 no = FHE.add(p.stakeNo, p.pendingNo);
        Reveal storage r = _reveals[id][msg.sender];
        r.side = side;
        r.amount = amount;
        if (side && amount) {
            r.yes = _publish(yes);
            r.no = _publish(no);
        } else if (amount) {
            r.yes = _publish(FHE.add(yes, no));
            r.no = bytes32(0);
        } else {
            r.yes = _publishBool(FHE.gt(yes, 0));
            r.no = _publishBool(FHE.gt(no, 0));
        }
        emit Revealed(id, msg.sender, side, amount);
    }

    function _publish(euint64 v) private returns (bytes32) {
        FHE.makePubliclyDecryptable(_keep(v));
        return euint64.unwrap(v);
    }

    function _publishBool(ebool v) private returns (bytes32) {
        FHE.allowThis(v);
        FHE.makePubliclyDecryptable(v);
        return ebool.unwrap(v);
    }

    // ================================================================ resolution

    /// @inheritdoc ICubraMarkets
    /// @dev The answer is out, so orders not yet closed for pricing go back.
    function closeNow(uint256 id) external onlyOracle {
        Market storage m = _market(id);
        MarketState state = _stateOf(m);
        if (state != MarketState.Open) revert CubraWrongState(id, state);
        m.closeTime = uint64(block.timestamp);
        _dropCollecting(id);
        emit ClosedEarly(id);
    }

    /// @inheritdoc ICubraMarkets
    function resolve(uint256 id, bool outcome) external onlyOracle {
        Market storage m = _awaiting(id, MarketKind.Imported);
        _propose(id, m, outcome);
    }

    /// @inheritdoc ICubraMarkets
    function proposeOutcome(uint256 id, bool outcome) external {
        Market storage m = _awaiting(id, MarketKind.Community);
        if (msg.sender != m.creator) revert CubraNotCreator(msg.sender);
        if (block.timestamp >= m.closeTime + _creatorDeadline) revert CubraDeadlinePassed(id);
        _propose(id, m, outcome);
    }

    function _propose(uint256 id, Market storage m, bool outcome) private {
        m.state = MarketState.Proposed;
        m.outcome = outcome;
        m.proposedAt = uint64(block.timestamp);
        emit OutcomeProposed(id, outcome);
    }

    /// @inheritdoc ICubraMarkets
    function challenge(uint256 id) external nonReentrant {
        Market storage m = _market(id);
        if (m.state != MarketState.Proposed) revert CubraWrongState(id, _stateOf(m));
        if (block.timestamp >= m.proposedAt + _challengeWindow) revert CubraDeadlinePassed(id);
        if (m.kind == MarketKind.Community && msg.sender == m.creator) revert CubraCreatorCannotChallenge();
        m.state = MarketState.Challenged;
        m.challenger = msg.sender;
        emit Challenged(id, msg.sender);
        if (_challengeBond > 0) _bondToken.safeTransferFrom(msg.sender, address(this), _challengeBond);
    }

    /// @inheritdoc ICubraMarkets
    function decideChallenge(uint256 id, bool outcome) external onlyOracle nonReentrant {
        Market storage m = _market(id);
        if (m.state != MarketState.Challenged) revert CubraWrongState(id, _stateOf(m));
        bool upheld = outcome == m.outcome;
        _resolve(id, m, outcome);
        if (m.kind == MarketKind.Community) {
            _credit(upheld ? m.creator : m.challenger, _creatorBond + _challengeBond);
        } else {
            _credit(upheld ? owner() : m.challenger, _challengeBond);
        }
    }

    /// @inheritdoc ICubraMarkets
    function finalize(uint256 id) external nonReentrant {
        Market storage m = _market(id);
        MarketState state = _stateOf(m);
        if (state == MarketState.Proposed) {
            if (block.timestamp < m.proposedAt + _challengeWindow) revert CubraTooEarly(id);
            _resolve(id, m, m.outcome);
            if (m.kind == MarketKind.Community) _credit(m.creator, _creatorBond);
        } else if (state == MarketState.AwaitingOutcome || state == MarketState.Challenged) {
            if (block.timestamp < _voidableAfter(m, state)) revert CubraTooEarly(id);
            m.state = MarketState.Voided;
            _dropBatches(id, m);
            _releaseUnused(m);
            if (m.kind == MarketKind.Community) _credit(m.creator, _creatorBond);
            if (state == MarketState.Challenged) _credit(m.challenger, _challengeBond);
            emit MarketVoided(id);
        } else {
            revert CubraWrongState(id, state);
        }
    }

    /// @inheritdoc ICubraMarkets
    function resolveOverdue(uint256 id, bool outcome) external onlyOracle nonReentrant {
        Market storage m = _awaiting(id, MarketKind.Community);
        if (block.timestamp < m.closeTime + _creatorDeadline) revert CubraTooEarly(id);
        _resolve(id, m, outcome);
        _credit(owner(), _creatorBond);
    }

    /// @inheritdoc ICubraMarkets
    function withdrawBonds() external nonReentrant {
        uint256 amount = _bondCredit[msg.sender];
        if (amount == 0) revert CubraNoBondCredit(msg.sender);
        _bondCredit[msg.sender] = 0;
        emit BondWithdrawn(msg.sender);
        _bondToken.safeTransfer(msg.sender, amount);
    }

    function _awaiting(uint256 id, MarketKind kind) private view returns (Market storage m) {
        m = _market(id);
        if (m.kind != kind) revert CubraWrongKind(id);
        MarketState state = _stateOf(m);
        if (state == MarketState.Open) revert CubraBettingStillOpen(id);
        if (state != MarketState.AwaitingOutcome) revert CubraWrongState(id, state);
    }

    function _stateOf(Market storage m) private view returns (MarketState) {
        MarketState state = m.state;
        if (state == MarketState.Open && block.timestamp >= m.closeTime) return MarketState.AwaitingOutcome;
        return state;
    }

    function _resolve(uint256 id, Market storage m, bool outcome) private {
        m.state = MarketState.Resolved;
        m.outcome = outcome;
        _dropBatches(id, m);
        _releaseUnused(m);
        emit Resolved(id, outcome);
    }

    /// A community market nobody ordered on gives its creator the liquidity back.
    function _releaseUnused(Market storage m) private {
        if (!m.funded && m.kind == MarketKind.Community) _credit(m.creator, _liquidity);
    }

    function _credit(address to, uint256 amount) private {
        if (amount == 0) return;
        _bondCredit[to] += amount;
        emit BondCredited(to);
    }

    function _voidableAfter(Market storage m, MarketState state) private view returns (uint64 t) {
        t = m.closeTime + RESOLUTION_TIMEOUT;
        if (state == MarketState.Challenged) {
            uint64 decideBy = m.proposedAt + _challengeWindow + DECISION_TIMEOUT;
            if (decideBy > t) t = decideBy;
        }
    }

    // ================================================================ claims

    /// @inheritdoc ICubraMarkets
    function claim(uint256 id) external nonReentrant {
        Position storage p = _positions[id][msg.sender];
        if (!p.entered) revert CubraNoPosition(id, msg.sender);
        if (p.claimed) revert CubraAlreadyClaimed(id, msg.sender);
        _claim(id, msg.sender, p);
    }

    /// @inheritdoc ICubraMarkets
    function claimFor(uint256 id, address account) external nonReentrant {
        Position storage p = _positions[id][account];
        if (!p.entered) revert CubraNoPosition(id, account);
        if (p.claimed) return;
        _claim(id, account, p);
    }

    /// Resolved: winning shares plus refunds. Voided: everything staked plus refunds. Same operations for winners
    /// and losers, credited to the account's own vault balance whoever calls.
    function _claim(uint256 id, address account, Position storage p) private {
        Market storage m = _market(id);
        if (m.state != MarketState.Resolved && m.state != MarketState.Voided) revert CubraWrongState(id, _stateOf(m));
        _fold(id, account, p);
        euint64 won = m.state == MarketState.Resolved
            ? (m.outcome ? p.sharesYes : p.sharesNo)
            : FHE.add(p.stakeYes, p.stakeNo);
        euint64 payout = FHE.add(won, p.refund);
        p.claimed = true;
        p.payout = _keepFor(payout, account);
        FHE.allowTransient(payout, address(_vault));
        _vault.credit(account, payout);
        emit Claimed(id, account);
    }

    // ================================================================ views

    /// @inheritdoc ICubraMarkets
    function vault() external view returns (address) {
        return address(_vault);
    }

    /// @inheritdoc ICubraMarkets
    function marketCount() external view returns (uint256) {
        return _markets.length;
    }

    /// @inheritdoc ICubraMarkets
    function getMarket(uint256 id) public view returns (MarketView memory v) {
        Market storage m = _market(id);
        v.id = id;
        v.kind = m.kind;
        v.state = _stateOf(m);
        v.question = m.question;
        v.category = m.category;
        v.resolution = m.resolution;
        v.creator = m.creator;
        v.createdAt = m.createdAt;
        v.closeTime = m.closeTime;
        v.proposedAt = m.proposedAt;
        v.outcome = m.outcome;
        v.price = m.price;
        v.batches = uint32(_batches[id].length);
        v.pricing = m.pricing != 0;
    }

    /// @inheritdoc ICubraMarkets
    function getMarkets(uint256 offset, uint256 limit) external view returns (MarketView[] memory page) {
        uint256 n = _pageSize(_markets.length, offset, limit);
        page = new MarketView[](n);
        for (uint256 i = 0; i < n; ++i) page[i] = getMarket(offset + i);
    }

    /// @inheritdoc ICubraMarkets
    function getBatch(uint256 id, uint256 index) external view returns (BatchView memory v) {
        _market(id);
        if (index >= _batches[id].length) return v;
        Batch storage b = _batches[id][index];
        v.openedAt = b.openedAt;
        v.closedAt = b.closedAt;
        v.bettors = b.bettors;
        v.state = b.state;
        v.openPrice = b.openPrice;
        v.fillPrice = b.fillPrice;
        v.newPrice = b.newPrice;
        v.totalYes = euint64.unwrap(b.publicYes);
        v.totalNo = euint64.unwrap(b.publicNo);
    }

    /// @inheritdoc ICubraMarkets
    function batchMembers(uint256 id, uint256 index) external view returns (address[] memory) {
        return _members[id][index];
    }

    /// @inheritdoc ICubraMarkets
    function marketsOf(address account) external view returns (uint256[] memory) {
        return _marketsOf[account];
    }

    /// @inheritdoc ICubraMarkets
    function bettorCount(uint256 id) external view returns (uint256) {
        _market(id);
        return _bettors[id].length;
    }

    /// @inheritdoc ICubraMarkets
    function bettorsOf(uint256 id, uint256 offset, uint256 limit) external view returns (address[] memory page) {
        _market(id);
        address[] storage all = _bettors[id];
        uint256 n = _pageSize(all.length, offset, limit);
        page = new address[](n);
        for (uint256 i = 0; i < n; ++i) page[i] = all[offset + i];
    }

    function _pageSize(uint256 total, uint256 offset, uint256 limit) private pure returns (uint256) {
        if (offset >= total) return 0;
        uint256 left = total - offset;
        return limit < left ? limit : left;
    }

    /// @inheritdoc ICubraMarkets
    function positionOf(uint256 id, address account) external view returns (PositionView memory v) {
        Position storage p = _positions[id][account];
        v.pendingBatch = p.pending;
        v.pendingYes = p.pendingYes;
        v.pendingNo = p.pendingNo;
        v.sharesYes = p.sharesYes;
        v.sharesNo = p.sharesNo;
        v.stakeYes = p.stakeYes;
        v.stakeNo = p.stakeNo;
        v.refund = p.refund;
        v.claimed = p.claimed;
        v.publicYes = p.publicYes;
        v.publicNo = p.publicNo;
    }

    /// @inheritdoc ICubraMarkets
    function payoutOf(uint256 id, address account) external view returns (euint64) {
        return _positions[id][account].payout;
    }

    /// @inheritdoc ICubraMarkets
    function revealOf(uint256 id, address account) external view returns (Reveal memory) {
        return _reveals[id][account];
    }

    /// @inheritdoc ICubraMarkets
    function sealedHandles(uint256 id)
        external
        view
        returns (euint64 batchYes, euint64 batchNo, euint64 owedYes, euint64 owedNo, euint64 collected)
    {
        _market(id);
        uint256 n = _batches[id].length;
        if (n != 0) {
            batchYes = _batches[id][n - 1].yes;
            batchNo = _batches[id][n - 1].no;
        }
        Book storage k = _books[id];
        return (batchYes, batchNo, k.owedYes, k.owedNo, k.collected);
    }

    /// @inheritdoc ICubraMarkets
    function deadlines(uint256 id)
        external
        view
        returns (uint64 proposeBy, uint64 challengeUntil, uint64 voidableAfter)
    {
        Market storage m = _market(id);
        MarketState state = _stateOf(m);
        if (m.kind == MarketKind.Community) proposeBy = m.closeTime + _creatorDeadline;
        if (m.proposedAt != 0) challengeUntil = m.proposedAt + _challengeWindow;
        if (state == MarketState.AwaitingOutcome || state == MarketState.Challenged) {
            voidableAfter = _voidableAfter(m, state);
        }
    }

    function oracle() external view returns (address) {
        return _oracle;
    }

    function bondToken() external view returns (address) {
        return address(_bondToken);
    }

    function creatorBond() external view returns (uint256) {
        return _creatorBond;
    }

    function challengeBond() external view returns (uint256) {
        return _challengeBond;
    }

    function challengeWindow() external view returns (uint64) {
        return _challengeWindow;
    }

    function creatorDeadline() external view returns (uint64) {
        return _creatorDeadline;
    }

    function resolutionTimeout() external pure returns (uint64) {
        return RESOLUTION_TIMEOUT;
    }

    function batchWindow() external view returns (uint64) {
        return _batchWindow;
    }

    function marketDepth() external view returns (uint64) {
        return _depth;
    }

    function marketLiquidity() external view returns (uint64) {
        return _liquidity;
    }

    function freeLiquidity() external view returns (uint256) {
        return _freeLiquidity;
    }

    function bondCreditOf(address account) external view returns (uint256) {
        return _bondCredit[account];
    }

    // ================================================================ admin

    function setOracle(address newOracle) external onlyOwner {
        if (newOracle == address(0)) revert CubraInvalidParameter();
        _oracle = newOracle;
        emit OracleChanged(newOracle);
    }

    function renounceOwnership() public pure override {
        revert CubraRenounceDisabled();
    }

    // ================================================================ internal

    function _market(uint256 id) private view returns (Market storage) {
        if (id >= _markets.length) revert CubraUnknownMarket(id);
        return _markets[id];
    }

    function _keep(euint64 v) private returns (euint64) {
        FHE.allowThis(v);
        return v;
    }

    function _keepFor(euint64 v, address account) private returns (euint64) {
        FHE.allowThis(v);
        FHE.allow(v, account);
        return v;
    }
}
