// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint32, euint64, euint128, externalEbool, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

import {ICubraMarkets} from "./interfaces/ICubraMarkets.sol";
import {ICubraVault} from "./interfaces/ICubraVault.sol";

/// @title Cubra markets (Phase 1)
/// @notice One contract, many YES/NO markets with sealed pools. Stakes, pools, counters and the payout multiplier
/// stay encrypted for good; the only value ever made public is a closed market's "minimum met" bit.
/// @dev Privacy rules (docs/CONFIDENTIALITY.md §7), enforced here:
/// 1. every stored handle gets FHE.allowThis; a bettor gets FHE.allow only on their own stakes and payouts;
///    pools, counters, "counted" flags, the division state and the multiplier are allowed to nobody else;
/// 2. no if/require/revert on an encrypted value (FHE.select only): a bet the vault can't cover bets 0;
/// 3. events carry no amounts; a side appears only in BetWithSide, when the bettor chose to show it;
/// 4. the minimum-check bit is the only handle made publicly decryptable;
/// 5. that bit is accepted once, through FHE.checkSignatures, for the stored handle only;
/// 6. the admin (owner), oracle and keeper hold no ACL right on any handle.
///
/// Liveness: every state but CheckRequested has a public way forward or out. AwaitingOutcome and Challenged void
/// after RESOLUTION_TIMEOUT, Resolved and Settling void after SETTLEMENT_TIMEOUT (finalize, anyone), and every
/// bettor then gets an exact refund. Anyone may claim for anyone (claimFor): payouts always go to the position's
/// own vault balance.
///
/// Settlement: q = floor((poolYes + poolNo) * 2^20 / poolWinning) by restoring long division on euint128,
/// one quotient bit per step, resumable across settleStep calls. When the minimum rule holds the winning pool is
/// at least 3 * MIN_STAKE >= 2^21 and the total pool is below 2^64 (it is cUSDC), so q < 2^63: 63 bits are always
/// enough, and poolWinning is never 0 when settlement runs. Each winner gets floor(stake * q / 2^20) <= their
/// share, so payouts never exceed the pool; dust stays in the vault.
contract CubraMarkets is ICubraMarkets, ZamaBscConfig, Ownable2Step, ReentrancyGuard {
    using SafeERC20 for IERC20;

    // ---------------------------------------------------------------- constants

    uint32 public constant MIN_BETTORS = 3;
    uint64 public constant MIN_STAKE = 1_000_000; // 1 cUSDC (6 decimals)
    uint8 public constant FRACTION_BITS = 20;
    uint32 public constant QUOTIENT_BITS = 63;
    uint32 public constant SETTLE_TOTAL = QUOTIENT_BITS + 1; // 1 setup step + 63 division steps
    uint64 public constant RESOLUTION_TIMEOUT = 30 days;
    /// A resolved market not Settled this long after its outcome can be voided by anyone (refunds).
    uint64 public constant SETTLEMENT_TIMEOUT = 30 days;
    /// Initial settleStep size (HCU_REPORT.md). The admin may only lower it, never below 1.
    uint32 public constant DEFAULT_SETTLE_STEPS_PER_TX = 13;
    uint16 public constant MAX_FEE_BPS = 1_000; // 10% of winnings, never of stakes
    uint256 private constant MAX_QUESTION_BYTES = 512;
    uint256 private constant MAX_CATEGORY_BYTES = 64;
    uint256 private constant MAX_RESOLUTION_BYTES = 2_048;

    // ---------------------------------------------------------------- errors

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
    error CubraNoPosition(uint256 id, address account);
    error CubraAlreadyClaimed(uint256 id, address account);
    error CubraZeroSteps();
    error CubraInvalidParameter();

    // ---------------------------------------------------------------- storage

    struct Market {
        MarketKind kind;
        MarketState state;
        bool outcome; // proposed outcome while Proposed/Challenged, final from Resolved on
        address creator;
        address challenger;
        uint64 createdAt;
        uint64 closeTime;
        uint64 awaitingSince; // when the minimum check was finalized as met
        uint64 proposedAt;
        uint64 resolvedAt; // when the outcome became final (Resolved)
        uint64 createdBlock; // no bets in the creation block (deterministic same-block handles, L-02)
        uint32 settleDone;
        string question;
        string category;
        string resolution;
    }

    /// Encrypted market state. Readable by nobody but this contract (and, for `minimumMet`, the public).
    struct Sealed {
        euint64 poolYes;
        euint64 poolNo;
        euint32 qualYes;
        euint32 qualNo;
        ebool minimumMet;
        euint128 divisor; // poolWinning
        euint128 remainder;
        euint128 quotient; // the multiplier q
        euint64 fee; // fee taken at settlement setup (only when feeBps > 0)
    }

    struct Position {
        euint64 stakeYes; // only the bettor may decrypt
        euint64 stakeNo; // only the bettor may decrypt
        ebool countedYes; // counted in qualYes already (nobody may decrypt)
        ebool countedNo;
        euint64 payout; // only the bettor may decrypt
        bool entered;
        bool claimed;
        bool publicYes;
        bool publicNo;
    }

    ICubraVault private immutable _vault;
    IERC20 private immutable _bondToken;
    uint256 private immutable _creatorBond;
    uint256 private immutable _challengeBond;
    uint64 private immutable _challengeWindow;
    uint64 private immutable _creatorDeadline;
    uint16 private immutable _feeBps;

    address private _oracle;
    uint32 internal _stepsPerTx = DEFAULT_SETTLE_STEPS_PER_TX;
    Market[] private _markets;
    mapping(uint256 id => Sealed) private _sealed;
    mapping(uint256 id => mapping(address account => Position)) private _positions;
    mapping(address account => uint256[]) private _marketsOf;
    /// Every address that bet in a market, once each, in first-bet order (plain storage: the same public
    /// information as the Bet/BetWithSide events, so keepers can list positions where eth_getLogs is refused).
    mapping(uint256 id => address[]) private _bettors;
    /// Fees taken from winnings (only when feeBps > 0), summed per market at settlement. Readable by nobody; Phase 1
    /// has no sweep on purpose (see HCU_REPORT.md, Notes).
    euint64 internal _feesAccrued;

    struct Params {
        ICubraVault vault;
        IERC20 bondToken;
        address oracle;
        address admin;
        uint256 creatorBond;
        uint256 challengeBond;
        uint64 challengeWindow;
        uint64 creatorDeadline;
        uint16 feeBps;
    }

    constructor(Params memory p) Ownable(p.admin) {
        if (
            address(p.vault) == address(0) ||
            address(p.bondToken) == address(0) ||
            p.oracle == address(0) ||
            p.challengeWindow == 0 ||
            p.creatorDeadline == 0 ||
            p.feeBps > MAX_FEE_BPS
        ) revert CubraInvalidParameter();
        _vault = p.vault;
        _bondToken = p.bondToken;
        _oracle = p.oracle;
        _creatorBond = p.creatorBond;
        _challengeBond = p.challengeBond;
        _challengeWindow = p.challengeWindow;
        _creatorDeadline = p.creatorDeadline;
        _feeBps = p.feeBps;
        emit OracleChanged(p.oracle);
    }

    modifier onlyOracle() {
        if (msg.sender != _oracle) revert CubraNotOracle(msg.sender);
        _;
    }

    // ================================================================ creating markets

    /// @inheritdoc ICubraMarkets
    function createImported(
        string calldata question,
        string calldata category,
        uint64 closeTime,
        string calldata sourceRef
    ) external onlyOwner returns (uint256 id) {
        id = _create(MarketKind.Imported, question, category, closeTime, sourceRef);
    }

    /// @inheritdoc ICubraMarkets
    function createCommunity(
        string calldata question,
        string calldata category,
        uint64 closeTime,
        string calldata criteria
    ) external nonReentrant returns (uint256 id) {
        id = _create(MarketKind.Community, question, category, closeTime, criteria);
        if (_creatorBond > 0) _bondToken.safeTransferFrom(msg.sender, address(this), _creatorBond);
    }

    function _create(
        MarketKind kind,
        string calldata question,
        string calldata category,
        uint64 closeTime,
        string calldata resolution
    ) private returns (uint256 id) {
        if (
            closeTime <= block.timestamp ||
            bytes(question).length == 0 ||
            bytes(question).length > MAX_QUESTION_BYTES ||
            bytes(category).length > MAX_CATEGORY_BYTES ||
            bytes(resolution).length > MAX_RESOLUTION_BYTES
        ) revert CubraInvalidParameter();

        id = _markets.length;
        Market storage m = _markets.push();
        m.kind = kind;
        m.state = MarketState.Open;
        m.creator = msg.sender;
        m.createdAt = uint64(block.timestamp);
        m.createdBlock = uint64(block.number);
        m.closeTime = closeTime;
        m.question = question;
        m.category = category;
        m.resolution = resolution;

        // Start every sealed value at an encrypted 0 that only this contract can use.
        Sealed storage s = _sealed[id];
        s.poolYes = _keep(FHE.asEuint64(0));
        s.poolNo = _keep(FHE.asEuint64(0));
        s.qualYes = _keep(FHE.asEuint32(0));
        s.qualNo = _keep(FHE.asEuint32(0));

        emit MarketCreated(id, kind, msg.sender);
    }

    // ================================================================ betting

    /// @inheritdoc ICubraMarkets
    function betHidden(
        uint256 id,
        externalEbool isYes,
        externalEuint64 amount,
        bytes calldata inputProof
    ) external nonReentrant {
        _requireBettingOpen(id);
        ebool yes = FHE.fromExternal(isYes, inputProof);
        euint64 amt = _debit(FHE.fromExternal(amount, inputProof));

        // The encrypted amount goes to one pool and an encrypted 0 to the other: both pool handles change.
        euint64 zero = FHE.asEuint64(0);
        euint64 toYes = FHE.select(yes, amt, zero);
        euint64 toNo = FHE.select(yes, zero, amt);

        Sealed storage s = _sealed[id];
        Position storage p = _enter(id);
        s.poolYes = _keep(FHE.add(s.poolYes, toYes));
        s.poolNo = _keep(FHE.add(s.poolNo, toNo));
        (p.stakeYes, p.countedYes, s.qualYes) = _addStake(p.stakeYes, p.countedYes, s.qualYes, toYes);
        (p.stakeNo, p.countedNo, s.qualNo) = _addStake(p.stakeNo, p.countedNo, s.qualNo, toNo);

        emit Bet(id, msg.sender);
    }

    /// @inheritdoc ICubraMarkets
    function betPublic(uint256 id, bool isYes, externalEuint64 amount, bytes calldata inputProof) external nonReentrant {
        _requireBettingOpen(id);
        euint64 amt = _debit(FHE.fromExternal(amount, inputProof));

        Sealed storage s = _sealed[id];
        Position storage p = _enter(id);
        if (isYes) {
            s.poolYes = _keep(FHE.add(s.poolYes, amt));
            (p.stakeYes, p.countedYes, s.qualYes) = _addStake(p.stakeYes, p.countedYes, s.qualYes, amt);
            p.publicYes = true;
        } else {
            s.poolNo = _keep(FHE.add(s.poolNo, amt));
            (p.stakeNo, p.countedNo, s.qualNo) = _addStake(p.stakeNo, p.countedNo, s.qualNo, amt);
            p.publicNo = true;
        }

        emit BetWithSide(id, msg.sender, isYes);
    }

    function _requireBettingOpen(uint256 id) private view {
        Market storage m = _market(id);
        if (m.state != MarketState.Open || block.timestamp >= m.closeTime) revert CubraBettingClosed(id);
        // FHE handles are derived per block: in the creation block the pools' initial encrypted 0 and a first
        // bettor's fresh stake 0 are the same handle, so the pool would equal (and be ACL-allowed like) that
        // bettor's stake. Betting starts the block after creation.
        if (block.number <= m.createdBlock) revert CubraTooEarly(id);
    }

    /// @dev Moves select(balance >= requested, requested, 0) out of the caller's vault balance.
    function _debit(euint64 requested) private returns (euint64) {
        FHE.allowTransient(requested, address(_vault));
        return _vault.debit(msg.sender, requested);
    }

    function _enter(uint256 id) private returns (Position storage p) {
        p = _positions[id][msg.sender];
        if (!p.entered) {
            p.entered = true;
            _marketsOf[msg.sender].push(id);
            _bettors[id].push(msg.sender);
        }
    }

    /// @dev stake += delta; a bettor is counted on a side once, the first time their stake there reaches MIN_STAKE:
    /// newly = NOT counted AND stake >= MIN_STAKE; qual += newly; counted = counted OR newly.
    function _addStake(
        euint64 stake,
        ebool counted,
        euint32 qual,
        euint64 delta
    ) private returns (euint64 newStake, ebool newCounted, euint32 newQual) {
        newStake = FHE.add(stake, delta);
        ebool newly = FHE.and(FHE.not(counted), FHE.ge(newStake, MIN_STAKE));
        newQual = _keep(FHE.add(qual, FHE.asEuint32(newly)));
        newCounted = FHE.or(counted, newly);
        FHE.allowThis(newCounted);
        _keepFor(newStake, msg.sender);
    }

    // ================================================================ minimum rule

    /// @inheritdoc ICubraMarkets
    function requestMinimumCheck(uint256 id) external {
        Market storage m = _market(id);
        if (m.state != MarketState.Open) revert CubraWrongState(id, m.state);
        if (block.timestamp < m.closeTime) revert CubraBettingStillOpen(id);

        Sealed storage s = _sealed[id];
        ebool met = FHE.and(FHE.ge(s.qualYes, MIN_BETTORS), FHE.ge(s.qualNo, MIN_BETTORS));
        FHE.allowThis(met);
        FHE.makePubliclyDecryptable(met);
        s.minimumMet = met;
        m.state = MarketState.CheckRequested;

        emit MinimumCheckRequested(id, ebool.unwrap(met));
    }

    /// @inheritdoc ICubraMarkets
    function finalizeMinimumCheck(
        uint256 id,
        bytes calldata abiEncodedCleartexts,
        bytes calldata decryptionProof
    ) external nonReentrant {
        Market storage m = _market(id);
        if (m.state != MarketState.CheckRequested) revert CubraWrongState(id, m.state);

        // Only the handle stored by requestMinimumCheck, and only once (the state moves on).
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = ebool.unwrap(_sealed[id].minimumMet);
        FHE.checkSignatures(handles, abiEncodedCleartexts, decryptionProof);
        bool met = abi.decode(abiEncodedCleartexts, (bool));

        emit MinimumCheckFinalized(id, met);
        if (met) {
            m.state = MarketState.AwaitingOutcome;
            m.awaitingSince = uint64(block.timestamp);
        } else {
            _void(id, m);
            if (m.kind == MarketKind.Community) _pay(m.creator, _creatorBond);
        }
    }

    // ================================================================ resolution

    /// @inheritdoc ICubraMarkets
    function resolve(uint256 id, bool outcome) external onlyOracle {
        Market storage m = _awaiting(id, MarketKind.Imported);
        _resolve(id, m, outcome);
    }

    /// @inheritdoc ICubraMarkets
    function proposeOutcome(uint256 id, bool outcome) external {
        Market storage m = _awaiting(id, MarketKind.Community);
        if (msg.sender != m.creator) revert CubraNotCreator(msg.sender);
        if (block.timestamp >= m.awaitingSince + _creatorDeadline) revert CubraDeadlinePassed(id);
        m.state = MarketState.Proposed;
        m.outcome = outcome;
        m.proposedAt = uint64(block.timestamp);
        emit OutcomeProposed(id, outcome);
    }

    /// @inheritdoc ICubraMarkets
    function challenge(uint256 id) external nonReentrant {
        Market storage m = _market(id);
        if (m.state != MarketState.Proposed) revert CubraWrongState(id, m.state);
        if (block.timestamp >= m.proposedAt + _challengeWindow) revert CubraDeadlinePassed(id);
        if (msg.sender == m.creator) revert CubraCreatorCannotChallenge();
        m.state = MarketState.Challenged;
        m.challenger = msg.sender;
        emit Challenged(id, msg.sender);
        if (_challengeBond > 0) _bondToken.safeTransferFrom(msg.sender, address(this), _challengeBond);
    }

    /// @inheritdoc ICubraMarkets
    /// @dev The side the oracle agrees with gets both bonds back.
    function decideChallenge(uint256 id, bool outcome) external onlyOracle nonReentrant {
        Market storage m = _market(id);
        if (m.state != MarketState.Challenged) revert CubraWrongState(id, m.state);
        address winner = outcome == m.outcome ? m.creator : m.challenger;
        _resolve(id, m, outcome);
        _pay(winner, _creatorBond + _challengeBond);
    }

    /// @inheritdoc ICubraMarkets
    function finalize(uint256 id) external nonReentrant {
        Market storage m = _market(id);
        MarketState state = m.state;
        if (state == MarketState.Proposed) {
            if (block.timestamp < m.proposedAt + _challengeWindow) revert CubraTooEarly(id);
            _resolve(id, m, m.outcome);
            _pay(m.creator, _creatorBond);
        } else if (state == MarketState.AwaitingOutcome || state == MarketState.Challenged) {
            if (block.timestamp < m.awaitingSince + RESOLUTION_TIMEOUT) revert CubraTooEarly(id);
            _void(id, m);
            if (m.kind == MarketKind.Community) {
                // Challenged and never decided: the creator's proposal stood unrefuted, so the creator gets both
                // bonds (a challenge is never free). AwaitingOutcome: the creator's bond goes back.
                _pay(m.creator, state == MarketState.Challenged ? _creatorBond + _challengeBond : _creatorBond);
            }
        } else if (state == MarketState.Resolved || state == MarketState.Settling) {
            // Settlement never finished (an HCU or KMS change, nobody running the steps): refunds for everyone.
            // Bonds were already paid out at resolution.
            if (block.timestamp < m.resolvedAt + SETTLEMENT_TIMEOUT) revert CubraTooEarly(id);
            Sealed storage s = _sealed[id];
            if (FHE.isInitialized(s.fee)) _feesAccrued = _keep(FHE.sub(_feesAccrued, s.fee));
            _void(id, m);
        } else {
            revert CubraWrongState(id, m.state);
        }
    }

    /// @inheritdoc ICubraMarkets
    /// @dev The creator missed the deadline: their bond is forfeited to the admin (treasury).
    function resolveOverdue(uint256 id, bool outcome) external onlyOracle nonReentrant {
        Market storage m = _awaiting(id, MarketKind.Community);
        if (block.timestamp < m.awaitingSince + _creatorDeadline) revert CubraTooEarly(id);
        _resolve(id, m, outcome);
        _pay(owner(), _creatorBond);
    }

    function _awaiting(uint256 id, MarketKind kind) private view returns (Market storage m) {
        m = _market(id);
        if (m.kind != kind) revert CubraWrongKind(id);
        if (m.state != MarketState.AwaitingOutcome) revert CubraWrongState(id, m.state);
    }

    function _resolve(uint256 id, Market storage m, bool outcome) private {
        m.state = MarketState.Resolved;
        m.outcome = outcome;
        m.resolvedAt = uint64(block.timestamp);
        emit Resolved(id, outcome);
    }

    /// @dev Voided: everyone may claim a refund. Bonds are settled by the caller (they depend on the path).
    function _void(uint256 id, Market storage m) private {
        m.state = MarketState.Voided;
        emit MarketVoided(id);
    }

    function _pay(address to, uint256 amount) private {
        if (amount > 0) _bondToken.safeTransfer(to, amount);
    }

    // ================================================================ settlement

    /// @inheritdoc ICubraMarkets
    /// @dev Step 0 sets up the division: divisor D = poolWinning, remainder R = (total - fee) << 20, q = 0, where
    /// total = poolYes + poolNo and fee = floor((total - D) * feeBps / 10000) (the fee on all winnings, 0 when
    /// feeBps = 0). Step s (1..63) computes quotient bit i = 63 - s: t = D << i; fits = R >= t;
    /// R = fits ? R - t : R; q = (q << 1) | fits. All on euint128; D << 62 < 2^126, R < 2^84.
    /// With a fee, the setup step runs alone in its call (its scalar mul and div are deep).
    function settleStep(uint256 id, uint32 maxSteps) external {
        Market storage m = _market(id);
        if (m.state != MarketState.Resolved && m.state != MarketState.Settling) revert CubraWrongState(id, m.state);
        if (maxSteps == 0) revert CubraZeroSteps();
        uint32 budget = maxSteps < _settleStepsPerTx() ? maxSteps : _settleStepsPerTx();

        Sealed storage s = _sealed[id];
        uint32 done = m.settleDone;
        euint128 divisor;
        euint128 rem;
        euint128 q;
        if (done == 0) {
            euint128 yes = FHE.asEuint128(s.poolYes);
            euint128 no = FHE.asEuint128(s.poolNo);
            divisor = m.outcome ? yes : no;
            euint128 total = FHE.add(yes, no);
            if (_feeBps > 0) {
                // total >= D, and fee <= (total - D) / 10: total - fee >= D, so q >= 2^20 (no winner gets less
                // than their stake back).
                euint128 fee = FHE.div(FHE.mul(FHE.sub(total, divisor), uint128(_feeBps)), 10_000);
                total = FHE.sub(total, fee);
                euint64 fee64 = _keep(FHE.asEuint64(fee));
                s.fee = fee64; // reversed if the market is voided before it settles
                _feesAccrued = _keep(FHE.add(_feesAccrued, fee64));
                budget = 1;
            }
            rem = FHE.shl(total, FRACTION_BITS);
            q = FHE.asEuint128(0);
            s.divisor = _keep(divisor);
            m.state = MarketState.Settling;
            done = 1;
            budget -= 1;
        } else {
            divisor = s.divisor;
            rem = s.remainder;
            q = s.quotient;
        }

        while (budget > 0 && done < SETTLE_TOTAL) {
            // forge-lint: disable-next-line(unsafe-typecast) -- SETTLE_TOTAL - 1 - done is in 0..62
            uint8 bit = uint8(SETTLE_TOTAL - 1 - done);
            euint128 shifted = FHE.shl(divisor, bit);
            ebool fits = FHE.ge(rem, shifted);
            rem = FHE.select(fits, FHE.sub(rem, shifted), rem);
            q = FHE.or(FHE.shl(q, 1), FHE.asEuint128(fits));
            ++done;
            --budget;
        }

        s.remainder = _keep(rem);
        s.quotient = _keep(q);
        m.settleDone = done;
        if (done == SETTLE_TOTAL) m.state = MarketState.Settled;
        emit SettleProgress(id, done, SETTLE_TOTAL);
    }

    /// @dev Steps per settleStep call. Measured in HCU_REPORT.md: each division step adds ~317k HCU of depth, so
    /// 13 steps stay >= 15% under the 5,000,000 depth limit (and far under 20,000,000 per tx). The admin may lower
    /// it (setSettleStepsPerTx) if Zama's limits or prices change.
    function _settleStepsPerTx() private view returns (uint32) {
        return _stepsPerTx;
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
    /// @dev Already claimed: does nothing (no revert), so the keeper can claim for every position without racing
    /// the bettors' own claims.
    function claimFor(uint256 id, address account) external nonReentrant {
        Position storage p = _positions[id][account];
        if (!p.entered) revert CubraNoPosition(id, account);
        if (p.claimed) return;
        _claim(id, account, p);
    }

    /// @dev Credits `account`'s own vault balance, whoever calls. Same operations for winners and losers.
    function _claim(uint256 id, address account, Position storage p) private {
        Market storage m = _market(id);
        euint64 payout;
        if (m.state == MarketState.Settled) {
            payout = _winnings(_sealed[id].quotient, m.outcome ? p.stakeYes : p.stakeNo);
        } else if (m.state == MarketState.Voided) {
            payout = FHE.add(p.stakeYes, p.stakeNo);
        } else {
            revert CubraWrongState(id, m.state);
        }

        p.claimed = true;
        p.payout = _keepFor(payout, account);
        FHE.allowTransient(payout, address(_vault));
        _vault.credit(account, payout);

        emit Claimed(id, account);
    }

    /// @dev floor(stake * q / 2^20). A loser's winning-side stake is an encrypted 0, so they run the same operations
    /// and get an encrypted 0. stake * q <= poolWinning * q <= total * 2^20 < 2^84: no overflow on euint128.
    /// A fee (if any) is already inside q, so claims cost the same with or without one.
    function _winnings(euint128 q, euint64 stake) private returns (euint64) {
        return FHE.asEuint64(FHE.shr(FHE.mul(FHE.asEuint128(stake), q), FRACTION_BITS));
    }

    // ================================================================ admin

    /// @inheritdoc ICubraMarkets
    function setOracle(address newOracle) external onlyOwner {
        if (newOracle == address(0)) revert CubraInvalidParameter();
        _oracle = newOracle;
        emit OracleChanged(newOracle);
    }

    /// @inheritdoc ICubraMarkets
    /// @dev Only ever lower (a smaller step only slows settlement: anyone can still finish it), never below 1.
    function setSettleStepsPerTx(uint32 steps) external onlyOwner {
        if (steps == 0 || steps > _stepsPerTx) revert CubraInvalidParameter();
        _stepsPerTx = steps;
        emit SettleStepsPerTxChanged(steps);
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
    function getMarket(uint256 id) external view returns (MarketView memory) {
        return _view(id, _market(id));
    }

    /// @inheritdoc ICubraMarkets
    function getMarkets(uint256 offset, uint256 limit) external view returns (MarketView[] memory list) {
        uint256 count = _markets.length;
        if (offset >= count) return new MarketView[](0);
        uint256 end = limit > count - offset ? count : offset + limit;
        list = new MarketView[](end - offset);
        for (uint256 id = offset; id < end; ++id) {
            list[id - offset] = _view(id, _markets[id]);
        }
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
    function bettorsOf(uint256 id, uint256 offset, uint256 limit) external view returns (address[] memory list) {
        _market(id);
        address[] storage all = _bettors[id];
        uint256 count = all.length;
        if (offset >= count) return new address[](0);
        uint256 end = limit > count - offset ? count : offset + limit;
        list = new address[](end - offset);
        for (uint256 i = offset; i < end; ++i) {
            list[i - offset] = all[i];
        }
    }

    /// @inheritdoc ICubraMarkets
    function positionOf(
        uint256 id,
        address account
    ) external view returns (euint64 stakeYes, euint64 stakeNo, bool claimed, bool publicYes, bool publicNo) {
        Position storage p = _positions[id][account];
        return (p.stakeYes, p.stakeNo, p.claimed, p.publicYes, p.publicNo);
    }

    /// @inheritdoc ICubraMarkets
    function payoutOf(uint256 id, address account) external view returns (euint64) {
        return _positions[id][account].payout;
    }

    /// @inheritdoc ICubraMarkets
    function minimumCheckHandle(uint256 id) external view returns (ebool) {
        return _sealed[id].minimumMet;
    }

    /// @inheritdoc ICubraMarkets
    function deadlines(
        uint256 id
    ) external view returns (uint64 proposeBy, uint64 challengeUntil, uint64 voidableAfter) {
        Market storage m = _market(id);
        if (m.awaitingSince != 0 && m.kind == MarketKind.Community) proposeBy = m.awaitingSince + _creatorDeadline;
        if (m.proposedAt != 0) challengeUntil = m.proposedAt + _challengeWindow;
        MarketState state = m.state;
        if (state == MarketState.AwaitingOutcome || state == MarketState.Challenged) {
            voidableAfter = m.awaitingSince + RESOLUTION_TIMEOUT;
        } else if (state == MarketState.Resolved || state == MarketState.Settling) {
            voidableAfter = m.resolvedAt + SETTLEMENT_TIMEOUT;
        }
    }

    /// @inheritdoc ICubraMarkets
    function sealedHandles(
        uint256 id
    ) external view returns (euint64 poolYes, euint64 poolNo, euint32 qualYes, euint32 qualNo, euint128 multiplier) {
        _market(id);
        Sealed storage s = _sealed[id];
        return (s.poolYes, s.poolNo, s.qualYes, s.qualNo, s.quotient);
    }

    /// @inheritdoc ICubraMarkets
    function oracle() external view returns (address) {
        return _oracle;
    }

    /// @inheritdoc ICubraMarkets
    function bondToken() external view returns (address) {
        return address(_bondToken);
    }

    /// @inheritdoc ICubraMarkets
    function creatorBond() external view returns (uint256) {
        return _creatorBond;
    }

    /// @inheritdoc ICubraMarkets
    function challengeBond() external view returns (uint256) {
        return _challengeBond;
    }

    /// @inheritdoc ICubraMarkets
    function challengeWindow() external view returns (uint64) {
        return _challengeWindow;
    }

    /// @inheritdoc ICubraMarkets
    function creatorDeadline() external view returns (uint64) {
        return _creatorDeadline;
    }

    /// @inheritdoc ICubraMarkets
    function feeBps() external view returns (uint16) {
        return _feeBps;
    }

    /// @inheritdoc ICubraMarkets
    function minBettors() external pure returns (uint32) {
        return MIN_BETTORS;
    }

    /// @inheritdoc ICubraMarkets
    function minStake() external pure returns (uint64) {
        return MIN_STAKE;
    }

    /// @inheritdoc ICubraMarkets
    function settleStepsPerTx() external view returns (uint32) {
        return _settleStepsPerTx();
    }

    /// @inheritdoc ICubraMarkets
    function resolutionTimeout() external pure returns (uint64) {
        return RESOLUTION_TIMEOUT;
    }

    /// @inheritdoc ICubraMarkets
    function settlementTimeout() external pure returns (uint64) {
        return SETTLEMENT_TIMEOUT;
    }

    // ================================================================ internal helpers

    function _market(uint256 id) private view returns (Market storage) {
        if (id >= _markets.length) revert CubraUnknownMarket(id);
        return _markets[id];
    }

    function _view(uint256 id, Market storage m) private view returns (MarketView memory v) {
        v.id = id;
        v.kind = m.kind;
        v.state = m.state;
        v.question = m.question;
        v.category = m.category;
        v.resolution = m.resolution;
        v.creator = m.creator;
        v.createdAt = m.createdAt;
        v.closeTime = m.closeTime;
        v.proposedAt = m.proposedAt;
        v.outcome = m.outcome;
        v.settleDone = m.settleDone;
        v.settleTotal = SETTLE_TOTAL;
    }

    function _keep(euint64 v) private returns (euint64) {
        FHE.allowThis(v);
        return v;
    }

    function _keep(euint32 v) private returns (euint32) {
        FHE.allowThis(v);
        return v;
    }

    function _keep(euint128 v) private returns (euint128) {
        FHE.allowThis(v);
        return v;
    }

    function _keepFor(euint64 v, address account) private returns (euint64) {
        FHE.allowThis(v);
        FHE.allow(v, account);
        return v;
    }
}
