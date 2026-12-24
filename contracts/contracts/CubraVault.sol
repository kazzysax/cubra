// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, eaddress, euint64, ebool, externalEaddress, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {IERC7984Receiver} from "@openzeppelin/confidential-contracts/interfaces/IERC7984Receiver.sol";

import {ICubraMarkets} from "./interfaces/ICubraMarkets.sol";
import {ICubraVault} from "./interfaces/ICubraVault.sol";
import {ICubraVaultRounds} from "./interfaces/ICubraVaultRounds.sol";

/// @dev The one OpenZeppelin ERC7984ERC20Wrapper 0.5.3 function the vault needs for USDC payouts (the plain-handle
/// overload; IERC7984ERC20Wrapper only lists the input-proof one). The testnet cUSDCMock is such a wrapper.
interface IERC7984Unwrap {
    function unwrap(address from, address to, euint64 amount) external returns (bytes32);
}

/// @title Cubra vault (Phase 1 balances, Phase 2 deposit and withdrawal rounds)
/// @notice Holds everyone's cUSDC and keeps one encrypted balance per account. Markets move money inside the
/// vault (debit on a bet, credit on a claim), so a bet never moves tokens.
/// Phase 2 (ICubraVaultRounds, docs/PHASE2.md): a wallet deposits into a round for an encrypted profile address,
/// the profile claims from the round, and a profile withdraws through a round to an encrypted destination, so
/// nobody can link a wallet to its profile, or a profile to its payout address. Phase 1 paths are unchanged (an
/// empty hook `data` is a Phase 1 deposit).
/// @dev Privacy rules (docs/CONFIDENTIALITY.md):
/// - a balance handle is readable only by its account (and the vault itself);
/// - nothing reverts or branches on an encrypted value: an amount that cannot be paid becomes an encrypted 0;
/// - events carry no amounts;
/// - the owner (admin) has no ACL right on any handle;
/// - round slot handles (encrypted profile, destination, amount) are allowed to the vault only, and nothing is ever
///   made publicly decryptable by the vault (a USDC payout's burnt amount is made public by the wrapper itself,
///   as any unshield is).
/// Trust (CONFIDENTIALITY §2): exactly one contract, the CubraMarkets bound by `bindMarkets`, may debit or credit.
/// The owner's only power is that one binding, and binding renounces ownership: afterwards `owner()` is
/// address(0) and nothing can add, swap or remove a market, read, move or freeze a balance.
/// Solvency: every credit to a balance comes from cUSDC that actually reached the vault (the deposit hook credits
/// the amount the token reports as moved) or from the markets contract paying out at most what it debited, and a
/// withdrawal debits only what the token actually sent, so the vault's cUSDC balance is always >= the sum of the
/// encrypted balances. With rounds: every deposit slot holds cUSDC that reached the vault, a claim moves a slot
/// amount into a balance, a withdrawal request moves at most the balance into a slot, and a payout sends at most
/// the slots' sum. So the vault's cUSDC is always >= balances + deposit slots + withdrawal slots, and the token
/// always moves a payout's full sum.
contract CubraVault is
    ICubraVault,
    ICubraVaultRounds,
    IERC7984Receiver,
    ZamaBscConfig,
    Ownable2Step,
    ReentrancyGuard
{
    error CubraVaultOnlyToken(address caller);
    error CubraVaultOnlyMarket(address caller);
    error CubraVaultHandleNotAllowed(address caller);
    error CubraVaultZeroAddress();
    error CubraVaultAlreadyBound(address markets);
    error CubraVaultWrongMarkets(address markets);
    error CubraVaultRenounceByBinding();
    error CubraVaultBadRoundParams();
    error CubraVaultRoundNotClosable();
    error CubraVaultRoundNotClosed(uint256 roundId);
    error CubraVaultAlreadyInRound(uint256 roundId, address account);
    error CubraVaultAlreadyPaid(uint256 roundId, address destination);
    error CubraVaultNotStuck(uint256 roundId);
    error CubraVaultNoSlot(uint256 roundId, address account);
    error CubraVaultBatchTooLarge(uint256 slots, uint256 max);

    /// Most slots a round holds, from the HCU measurements (HCU_REPORT.md): claimDepositRound and payOut on a full
    /// round stay within 85% of both HCU limits.
    uint256 private constant MAX_ROUND_SIZE = 40;
    uint256 private constant MAX_ROUND_WINDOW = 30 days;

    IERC7984 private immutable _token;
    uint256 private immutable _minRoundSize;
    uint256 private immutable _roundWindow;
    uint256 private immutable _stuckTimeout;

    /// Public round state. Deposit rounds and withdrawal rounds have their own ids.
    struct Round {
        uint32 slots; // slot indices filled
        uint32 live; // slots not taken back
        uint64 openedAt;
        bool closed;
        bool toUSDC; // withdrawal rounds only
    }

    /// A round slot: the encrypted profile (deposit) or destination (withdrawal), and the encrypted amount.
    /// Both handles are allowed to this vault only.
    struct Slot {
        eaddress who;
        euint64 amount;
    }

    Round[] private _depositRounds;
    Round[] private _withdrawalRounds;
    mapping(uint256 roundId => mapping(uint256 index => Slot)) private _depositSlots;
    mapping(uint256 roundId => mapping(uint256 index => Slot)) private _withdrawalSlots;
    /// Open round id + 1, or 0 when none is open. Withdrawal rounds: [0] cUSDC payouts, [1] USDC payouts.
    uint256 private _openDeposit;
    uint256[2] private _openWithdrawal;
    mapping(uint256 roundId => mapping(address profile => bool)) private _claimed;
    mapping(uint256 roundId => mapping(address destination => bool)) private _paid;

    /// An address's slot in a round: index + 1 (0 = no slot), and whether it was taken back (refund or cancel).
    /// The depositing wallet and the requesting profile of each slot are public already (DepositedToRound,
    /// WithdrawalRequested).
    struct SlotRef {
        uint32 indexPlusOne;
        bool takenBack;
    }

    mapping(uint256 roundId => mapping(address wallet => SlotRef)) private _depositSlotOf;
    mapping(uint256 roundId => mapping(address profile => SlotRef)) private _withdrawalSlotOf;
    /// USDC rounds: the wrapper's unwrap request id per payout, so anyone can finalize from chain state.
    mapping(uint256 roundId => mapping(address destination => bytes32)) private _unwrapRequest;

    mapping(address account => euint64) private _balances;
    /// The one markets contract; address(0) until `bindMarkets`, then fixed for good.
    address private _markets;

    /// @param minRoundSize_ fewest slots before anyone may close a round (2 .. maxRoundSize; testnet 3)
    /// @param roundWindow_ seconds after a round's first slot before anyone may close it (at most 30 days; testnet
    /// 1 hour)
    /// @param stuckTimeout_ seconds after a round's first slot after which an unclosed round's slots may be taken
    /// back (above roundWindow_, at most 30 days; testnet 24 hours)
    constructor(
        IERC7984 token_,
        address admin,
        uint256 minRoundSize_,
        uint256 roundWindow_,
        uint256 stuckTimeout_
    ) Ownable(admin) {
        if (address(token_) == address(0)) revert CubraVaultZeroAddress();
        // A round of one would link its deposit to its claim outright.
        if (
            minRoundSize_ < 2 ||
            minRoundSize_ > _maxRoundSize() ||
            roundWindow_ > MAX_ROUND_WINDOW ||
            stuckTimeout_ <= roundWindow_ ||
            stuckTimeout_ > MAX_ROUND_WINDOW
        ) {
            revert CubraVaultBadRoundParams();
        }
        _token = token_;
        _minRoundSize = minRoundSize_;
        _roundWindow = roundWindow_;
        _stuckTimeout = stuckTimeout_;
    }

    modifier onlyMarket() {
        // _markets is never address(0) here once bound, and msg.sender is never address(0): before the binding
        // nobody passes.
        if (msg.sender != _markets) revert CubraVaultOnlyMarket(msg.sender);
        _;
    }

    // ---------------------------------------------------------------- views

    /// @inheritdoc ICubraVault
    function token() external view returns (address) {
        return address(_token);
    }

    /// @inheritdoc ICubraVault
    function balanceOf(address account) external view returns (euint64) {
        return _balances[account];
    }

    /// @inheritdoc ICubraVault
    function markets() external view returns (address) {
        return _markets;
    }

    /// @inheritdoc ICubraVault
    function isMarket(address market) external view returns (bool) {
        return market != address(0) && market == _markets;
    }

    // ---------------------------------------------------------------- deposit

    /// @inheritdoc ICubraVault
    /// @dev OpenZeppelin ERC7984 0.5.3 `_update` runs `FHE.allow(transferred, to)` before calling this hook, so the
    /// vault holds persistent ACL access to `amount` here. If a token ever called without granting it, the FHE
    /// executor would reject the addition and the whole deposit would revert (no silent loss).
    /// The returned `true` tells the token to keep the tokens (no refund).
    /// Empty `data`: Phase 1 deposit, credits `from`. Non-empty `data`: Phase 2 round deposit (ICubraVaultRounds),
    /// `data = abi.encode(externalEaddress profile, bytes proof)` with the profile encrypted for (contract = vault,
    /// user = token). Reusing someone else's `data` only credits their profile with your own deposit: harmless.
    function onConfidentialTransferReceived(
        address,
        /* operator */
        address from,
        euint64 amount,
        bytes calldata data
    ) external override(ICubraVault, IERC7984Receiver) nonReentrant returns (ebool) {
        if (msg.sender != address(_token)) revert CubraVaultOnlyToken(msg.sender);

        if (data.length == 0) {
            _setBalance(from, FHE.add(_balances[from], amount));
            emit Deposited(from);
        } else {
            _depositToRound(from, amount, data);
        }

        ebool accepted = FHE.asEbool(true);
        FHE.allowTransient(accepted, msg.sender);
        return accepted;
    }

    // ---------------------------------------------------------------- withdraw

    /// @inheritdoc ICubraVault
    function withdraw(externalEuint64 amount, bytes calldata inputProof) external nonReentrant {
        euint64 requested = FHE.fromExternal(amount, inputProof);
        euint64 balance = _balances[msg.sender];
        euint64 sent = FHE.select(FHE.le(requested, balance), requested, FHE.asEuint64(0));

        // The token needs transient access to move `sent`; the vault holds it (it computed `sent`).
        FHE.allowTransient(sent, address(_token));
        euint64 transferred = _token.confidentialTransfer(msg.sender, sent);

        // Debit what the token actually moved, not what was asked: the token moves `sent` or 0 (0 if the vault
        // held less), so a short transfer leaves the balance as it was. transferred <= sent <= balance: no
        // underflow. The token grants the vault (`from`) access to `transferred` (OpenZeppelin ERC7984 0.5.3
        // `_update`). nonReentrant on every balance-changing entry point keeps the read-transfer-write safe.
        _setBalance(msg.sender, FHE.sub(balance, transferred));

        emit Withdrew(msg.sender);
    }

    // ---------------------------------------------------------------- markets

    /// @inheritdoc ICubraVault
    /// @dev The caller must hold ACL access to `amount` (grant it with FHE.allowTransient before calling).
    /// The returned handle is readable by nobody; the caller gets transient access to compute with it.
    function debit(address account, euint64 amount) external onlyMarket nonReentrant returns (euint64) {
        if (!FHE.isSenderAllowed(amount)) revert CubraVaultHandleNotAllowed(msg.sender);
        euint64 debited = _debit(account, amount);
        FHE.allowTransient(debited, msg.sender);
        return debited;
    }

    /// @inheritdoc ICubraVault
    /// @dev The caller must hold ACL access to `amount`.
    function credit(address account, euint64 amount) external onlyMarket nonReentrant {
        if (!FHE.isSenderAllowed(amount)) revert CubraVaultHandleNotAllowed(msg.sender);
        _setBalance(account, FHE.add(_balances[account], amount));
    }

    /// @inheritdoc ICubraVault
    /// @dev The check on `vault()` only catches a mistyped address; anyone can verify the bound contract's code
    /// (exports/deployments.<chainId>.json names it and its build-info).
    function bindMarkets(address markets_) external onlyOwner {
        if (_markets != address(0)) revert CubraVaultAlreadyBound(_markets);
        if (markets_ == address(0)) revert CubraVaultZeroAddress();
        if (ICubraMarkets(markets_).vault() != address(this)) revert CubraVaultWrongMarkets(markets_);
        _markets = markets_;
        emit MarketsBound(markets_);
        _transferOwnership(address(0));
    }

    /// @dev Ownership ends only through `bindMarkets` (renouncing first would leave the vault without markets).
    function renounceOwnership() public pure override {
        revert CubraVaultRenounceByBinding();
    }

    // ---------------------------------------------------------------- Phase 2: deposit rounds

    /// @dev The slot gets the amount the token reports as moved and the profile from the hook data, both allowed
    /// to this vault only. The token's own transfer handle is shared with the wallet and the token (OpenZeppelin
    /// ERC7984 `_update`), so the slot keeps a fresh copy of it that only the vault holds.
    function _depositToRound(address wallet, euint64 amount, bytes calldata data) private {
        (externalEaddress profileInput, bytes memory proof) = abi.decode(data, (externalEaddress, bytes));
        // Bound to (contract = this vault, user = msg.sender = the token): only a deposit can use it.
        eaddress profile = FHE.fromExternal(profileInput, proof);
        euint64 own = FHE.add(amount, uint64(0));
        FHE.allowThis(profile);
        FHE.allowThis(own);

        uint256 open = _openDeposit;
        if (open != 0 && _stuck(_depositRounds[open - 1])) {
            // A stuck round takes no new slots: close it if it may close, otherwise leave it (refundable).
            if (_closable(_depositRounds[open - 1])) _closeDeposit(open - 1, _depositRounds[open - 1]);
            else _openDeposit = 0;
        }
        if (_openDeposit == 0) {
            _depositRounds.push(Round(0, 0, uint64(block.timestamp), false, false));
            _openDeposit = _depositRounds.length;
        }
        uint256 id = _openDeposit - 1;
        if (_depositSlotOf[id][wallet].indexPlusOne != 0) revert CubraVaultAlreadyInRound(id, wallet);
        Round storage r = _depositRounds[id];
        uint256 index = r.slots;
        _depositSlots[id][index] = Slot(profile, own);
        _depositSlotOf[id][wallet] = SlotRef(uint32(index + 1), false);
        r.slots = uint32(index + 1);
        r.live += 1;

        emit DepositedToRound(id, wallet);
        if (index + 1 == _maxRoundSize()) _closeDeposit(id, r);
    }

    /// @inheritdoc ICubraVaultRounds
    function closeDepositRound() external {
        uint256 open = _openDeposit;
        if (open == 0 || !_closable(_depositRounds[open - 1])) revert CubraVaultRoundNotClosable();
        _closeDeposit(open - 1, _depositRounds[open - 1]);
    }

    /// @inheritdoc ICubraVaultRounds
    function claimDepositRound(uint256 roundId) external nonReentrant {
        Round storage r = _closedRound(_depositRounds, roundId);
        euint64[] memory parts = new euint64[](r.slots);
        _takeMatching(_depositSlots[roundId], r.slots, msg.sender, FHE.asEuint64(0), parts, 0);
        _setBalance(msg.sender, FHE.add(_balances[msg.sender], _treeSum(parts)));
        _claimed[roundId][msg.sender] = true;
        emit DepositRoundClaimed(roundId, msg.sender);
    }

    /// @inheritdoc ICubraVaultRounds
    /// @dev All the rounds' taken parts go into one balanced tree, then one add to the balance: the same HCU and
    /// depth as a single claim over the same total number of slots.
    function claimDepositRounds(uint256[] calldata roundIds) external nonReentrant {
        uint256 total = 0;
        for (uint256 k = 0; k < roundIds.length; ++k) total += _closedRound(_depositRounds, roundIds[k]).slots;
        if (total == 0 || total > _maxRoundSize()) revert CubraVaultBatchTooLarge(total, _maxRoundSize());
        euint64 zero = FHE.asEuint64(0);
        euint64[] memory parts = new euint64[](total);
        uint256 offset = 0;
        for (uint256 k = 0; k < roundIds.length; ++k) {
            uint256 id = roundIds[k];
            uint256 count = _depositRounds[id].slots;
            _takeMatching(_depositSlots[id], count, msg.sender, zero, parts, offset);
            offset += count;
            _claimed[id][msg.sender] = true;
            emit DepositRoundClaimed(id, msg.sender);
        }
        _setBalance(msg.sender, FHE.add(_balances[msg.sender], _treeSum(parts)));
    }

    /// @inheritdoc ICubraVaultRounds
    /// @dev The slot amount is cUSDC the vault holds (see Solvency), so the token moves all of it.
    function refundDeposit(uint256 roundId) external nonReentrant {
        Slot storage s = _takeBack(_depositRounds, _depositSlotOf, _depositSlots, roundId);
        euint64 amount = s.amount;
        s.amount = _sealedZero();
        FHE.allowTransient(amount, address(_token));
        _token.confidentialTransfer(msg.sender, amount);
        emit DepositRefunded(roundId, msg.sender);
    }

    // ---------------------------------------------------------------- Phase 2: withdrawal rounds

    /// @inheritdoc ICubraVaultRounds
    function requestWithdrawal(
        externalEuint64 amount,
        externalEaddress destination,
        bool toUSDC,
        bytes calldata inputProof
    ) external nonReentrant {
        // Both bound to (contract = this vault, user = msg.sender): nobody can reuse another profile's request.
        euint64 requested = FHE.fromExternal(amount, inputProof);
        eaddress dest = FHE.fromExternal(destination, inputProof);
        euint64 debited = _debit(msg.sender, requested);
        FHE.allowThis(dest);
        FHE.allowThis(debited);

        uint256 mode = toUSDC ? 1 : 0;
        uint256 open = _openWithdrawal[mode];
        if (open != 0 && _stuck(_withdrawalRounds[open - 1])) {
            // A stuck round takes no new slots: close it if it may close, otherwise leave it (cancellable).
            if (_closable(_withdrawalRounds[open - 1])) _closeWithdrawal(open - 1, _withdrawalRounds[open - 1]);
            else _openWithdrawal[mode] = 0;
        }
        if (_openWithdrawal[mode] == 0) {
            _withdrawalRounds.push(Round(0, 0, uint64(block.timestamp), false, toUSDC));
            _openWithdrawal[mode] = _withdrawalRounds.length;
        }
        uint256 id = _openWithdrawal[mode] - 1;
        if (_withdrawalSlotOf[id][msg.sender].indexPlusOne != 0) revert CubraVaultAlreadyInRound(id, msg.sender);
        Round storage r = _withdrawalRounds[id];
        uint256 index = r.slots;
        _withdrawalSlots[id][index] = Slot(dest, debited);
        _withdrawalSlotOf[id][msg.sender] = SlotRef(uint32(index + 1), false);
        r.slots = uint32(index + 1);
        r.live += 1;

        emit WithdrawalRequested(id, msg.sender, toUSDC);
        if (index + 1 == _maxRoundSize()) _closeWithdrawal(id, r);
    }

    /// @inheritdoc ICubraVaultRounds
    function closeWithdrawalRound(bool toUSDC) external {
        uint256 open = _openWithdrawal[toUSDC ? 1 : 0];
        if (open == 0 || !_closable(_withdrawalRounds[open - 1])) revert CubraVaultRoundNotClosable();
        _closeWithdrawal(open - 1, _withdrawalRounds[open - 1]);
    }

    /// @inheritdoc ICubraVaultRounds
    function cancelWithdrawal(uint256 roundId) external nonReentrant {
        Slot storage s = _takeBack(_withdrawalRounds, _withdrawalSlotOf, _withdrawalSlots, roundId);
        euint64 amount = s.amount;
        s.amount = _sealedZero();
        _setBalance(msg.sender, FHE.add(_balances[msg.sender], amount));
        emit WithdrawalCancelled(roundId, msg.sender);
    }

    /// @inheritdoc ICubraVaultRounds
    /// @dev The sum is at most what the round's slots hold, and the vault always holds at least that much cUSDC
    /// (see Solvency above), so the token moves (or burns) the full sum.
    function payOut(uint256 roundId, address destination) external nonReentrant {
        if (destination == address(0) || destination == address(this)) revert CubraVaultZeroAddress();
        Round storage r = _closedRound(_withdrawalRounds, roundId);
        if (_paid[roundId][destination]) revert CubraVaultAlreadyPaid(roundId, destination);
        euint64[] memory parts = new euint64[](r.slots);
        _takeMatching(_withdrawalSlots[roundId], r.slots, destination, FHE.asEuint64(0), parts, 0);
        euint64 sum = _treeSum(parts);
        _paid[roundId][destination] = true;

        // The token needs transient access to move `sum`; the vault holds it (it computed `sum`).
        FHE.allowTransient(sum, address(_token));
        if (r.toUSDC) {
            // OpenZeppelin ERC7984ERC20Wrapper 0.5.3: burns `sum` from the vault, makes the burnt amount publicly
            // decryptable and records `destination` for finalizeUnwrap (anyone, with Zama's decryption proof).
            _unwrapRequest[roundId][destination] = IERC7984Unwrap(address(_token)).unwrap(
                address(this),
                destination,
                sum
            );
        } else {
            _token.confidentialTransfer(destination, sum);
        }
        emit PaidOut(roundId, destination, r.toUSDC);
    }

    // ---------------------------------------------------------------- Phase 2: views

    /// @inheritdoc ICubraVaultRounds
    function maxRoundSize() external view returns (uint256) {
        return _maxRoundSize();
    }

    /// @inheritdoc ICubraVaultRounds
    function minRoundSize() external view returns (uint256) {
        return _minRoundSize;
    }

    /// @inheritdoc ICubraVaultRounds
    function roundWindow() external view returns (uint256) {
        return _roundWindow;
    }

    /// @inheritdoc ICubraVaultRounds
    function stuckTimeout() external view returns (uint256) {
        return _stuckTimeout;
    }

    /// @inheritdoc ICubraVaultRounds
    function depositSlotOf(uint256 roundId, address wallet) external view returns (bool hasSlot, bool refunded) {
        SlotRef storage ref = _depositSlotOf[roundId][wallet];
        return (ref.indexPlusOne != 0, ref.takenBack);
    }

    /// @inheritdoc ICubraVaultRounds
    function withdrawalSlotOf(uint256 roundId, address profile) external view returns (bool hasSlot, bool cancelled) {
        SlotRef storage ref = _withdrawalSlotOf[roundId][profile];
        return (ref.indexPlusOne != 0, ref.takenBack);
    }

    /// @inheritdoc ICubraVaultRounds
    function unwrapRequestOf(uint256 roundId, address destination) external view returns (bytes32) {
        return _unwrapRequest[roundId][destination];
    }

    /// @inheritdoc ICubraVaultRounds
    function depositRoundCount() external view returns (uint256) {
        return _depositRounds.length;
    }

    /// @inheritdoc ICubraVaultRounds
    function currentDepositRound() external view returns (bool open, uint256 id) {
        if (_openDeposit != 0) return (true, _openDeposit - 1);
    }

    /// @inheritdoc ICubraVaultRounds
    function depositRound(uint256 roundId) external view returns (DepositRoundInfo memory info) {
        if (roundId >= _depositRounds.length) return info;
        Round storage r = _depositRounds[roundId];
        return DepositRoundInfo(r.slots, r.openedAt, r.closed, _closable(r), _stuck(r), r.live);
    }

    /// @inheritdoc ICubraVaultRounds
    function hasClaimedDepositRound(uint256 roundId, address profile) external view returns (bool) {
        return _claimed[roundId][profile];
    }

    /// @inheritdoc ICubraVaultRounds
    function withdrawalRoundCount() external view returns (uint256) {
        return _withdrawalRounds.length;
    }

    /// @inheritdoc ICubraVaultRounds
    function currentWithdrawalRound(bool toUSDC) external view returns (bool open, uint256 id) {
        uint256 o = _openWithdrawal[toUSDC ? 1 : 0];
        if (o != 0) return (true, o - 1);
    }

    /// @inheritdoc ICubraVaultRounds
    function withdrawalRound(uint256 roundId) external view returns (WithdrawalRoundInfo memory info) {
        if (roundId >= _withdrawalRounds.length) return info;
        Round storage r = _withdrawalRounds[roundId];
        return WithdrawalRoundInfo(r.slots, r.openedAt, r.closed, _closable(r), r.toUSDC, _stuck(r), r.live);
    }

    /// @inheritdoc ICubraVaultRounds
    function hasBeenPaidOut(uint256 roundId, address destination) external view returns (bool) {
        return _paid[roundId][destination];
    }

    /// @inheritdoc ICubraVaultRounds
    function depositSlotHandles(uint256 roundId, uint256 index) external view returns (eaddress, euint64) {
        Slot storage s = _depositSlots[roundId][index];
        return (s.who, s.amount);
    }

    /// @inheritdoc ICubraVaultRounds
    function withdrawalSlotHandles(uint256 roundId, uint256 index) external view returns (eaddress, euint64) {
        Slot storage s = _withdrawalSlots[roundId][index];
        return (s.who, s.amount);
    }

    // ---------------------------------------------------------------- internal

    /// @dev The round size cap; a test harness overrides it to probe the HCU limits.
    function _maxRoundSize() internal view virtual returns (uint256) {
        return MAX_ROUND_SIZE;
    }

    function _closable(Round storage r) private view returns (bool) {
        return !r.closed && r.live >= _minRoundSize && block.timestamp >= r.openedAt + _roundWindow;
    }

    function _stuck(Round storage r) private view returns (bool) {
        return r.openedAt != 0 && !r.closed && block.timestamp >= r.openedAt + _stuckTimeout;
    }

    /// @dev The caller's own slot in a stuck round, marked as taken back. Reverts if the round is closed or not
    /// stuck yet, or if the caller has no slot in it or already took it back.
    function _takeBack(
        Round[] storage rounds,
        mapping(uint256 => mapping(address => SlotRef)) storage refs,
        mapping(uint256 => mapping(uint256 => Slot)) storage slots,
        uint256 roundId
    ) private returns (Slot storage) {
        if (roundId >= rounds.length || !_stuck(rounds[roundId])) revert CubraVaultNotStuck(roundId);
        SlotRef storage ref = refs[roundId][msg.sender];
        if (ref.indexPlusOne == 0 || ref.takenBack) revert CubraVaultNoSlot(roundId, msg.sender);
        ref.takenBack = true;
        rounds[roundId].live -= 1;
        return slots[roundId][ref.indexPlusOne - 1];
    }

    /// @dev A fresh encrypted 0 that only this vault holds, for a slot that was taken back.
    function _sealedZero() private returns (euint64 zero) {
        zero = FHE.asEuint64(0);
        FHE.allowThis(zero);
    }

    function _closedRound(Round[] storage rounds, uint256 roundId) private view returns (Round storage r) {
        if (roundId >= rounds.length || !rounds[roundId].closed) revert CubraVaultRoundNotClosed(roundId);
        return rounds[roundId];
    }

    function _closeDeposit(uint256 id, Round storage r) private {
        r.closed = true;
        _openDeposit = 0;
        emit DepositRoundClosed(id, r.live);
    }

    function _closeWithdrawal(uint256 id, Round storage r) private {
        r.closed = true;
        _openWithdrawal[r.toUSDC ? 1 : 0] = 0;
        emit WithdrawalRoundClosed(id, r.live);
    }

    /// @dev For every slot: m = (slot.who == account) on encrypted data; puts select(m, amount, 0) into
    /// parts[offset + i] and leaves select(m, 0, amount) in the slot. Every slot gets a new handle and the same
    /// operations run whether or not anything matched.
    function _takeMatching(
        mapping(uint256 => Slot) storage slots,
        uint256 count,
        address account,
        euint64 zero,
        euint64[] memory parts,
        uint256 offset
    ) private {
        for (uint256 i = 0; i < count; ++i) {
            Slot storage s = slots[i];
            ebool m = FHE.eq(s.who, account);
            parts[offset + i] = FHE.select(m, s.amount, zero);
            euint64 rest = FHE.select(m, zero, s.amount);
            FHE.allowThis(rest);
            s.amount = rest;
        }
    }

    /// @dev Sums the parts as a balanced tree, so the depth grows with log2(parts.length). Needs at least one
    /// part (a closed round has at least minRoundSize() >= 2 slots; a batch at least one). Overwrites `parts`.
    function _treeSum(euint64[] memory parts) private returns (euint64) {
        uint256 n = parts.length;
        while (n > 1) {
            uint256 half = n / 2;
            for (uint256 i = 0; i < half; ++i) parts[i] = FHE.add(parts[2 * i], parts[2 * i + 1]);
            if (n % 2 == 1) {
                parts[half] = parts[n - 1];
                n = half + 1;
            } else {
                n = half;
            }
        }
        return parts[0];
    }

    /// @dev Debits select(balance >= amount, amount, 0). Never reverts on the encrypted condition.
    function _debit(address account, euint64 amount) private returns (euint64 debited) {
        euint64 balance = _balances[account];
        ebool enough = FHE.le(amount, balance);
        debited = FHE.select(enough, amount, FHE.asEuint64(0));
        _setBalance(account, FHE.sub(balance, debited));
    }

    function _setBalance(address account, euint64 value) private {
        FHE.allowThis(value);
        FHE.allow(value, account);
        _balances[account] = value;
    }
}
