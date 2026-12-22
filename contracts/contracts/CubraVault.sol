// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, euint64, ebool, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {IERC7984Receiver} from "@openzeppelin/confidential-contracts/interfaces/IERC7984Receiver.sol";

import {ICubraMarkets} from "./interfaces/ICubraMarkets.sol";
import {ICubraVault} from "./interfaces/ICubraVault.sol";

/// @title Cubra vault (Phase 1)
/// @notice Holds everyone's cUSDC and keeps one encrypted balance per account. Markets move money inside the
/// vault (debit on a bet, credit on a claim), so a bet never moves tokens.
/// @dev Privacy rules (docs/CONFIDENTIALITY.md):
/// - a balance handle is readable only by its account (and the vault itself);
/// - nothing reverts or branches on an encrypted value: an amount that cannot be paid becomes an encrypted 0;
/// - events carry no amounts;
/// - the owner (admin) has no ACL right on any handle.
/// Trust (CONFIDENTIALITY §2): exactly one contract, the CubraMarkets bound by `bindMarkets`, may debit or credit.
/// The owner's only power is that one binding, and binding renounces ownership: afterwards `owner()` is
/// address(0) and nothing can add, swap or remove a market, read, move or freeze a balance.
/// Solvency: every credit to a balance comes from cUSDC that actually reached the vault (the deposit hook credits
/// the amount the token reports as moved) or from the markets contract paying out at most what it debited, and a
/// withdrawal debits only what the token actually sent, so the vault's cUSDC balance is always >= the sum of the
/// encrypted balances.
contract CubraVault is ICubraVault, IERC7984Receiver, ZamaBscConfig, Ownable2Step, ReentrancyGuard {
    error CubraVaultOnlyToken(address caller);
    error CubraVaultOnlyMarket(address caller);
    error CubraVaultHandleNotAllowed(address caller);
    error CubraVaultZeroAddress();
    error CubraVaultAlreadyBound(address markets);
    error CubraVaultWrongMarkets(address markets);
    error CubraVaultRenounceByBinding();

    IERC7984 private immutable _token;

    mapping(address account => euint64) private _balances;
    /// The one markets contract; address(0) until `bindMarkets`, then fixed for good.
    address private _markets;

    constructor(IERC7984 token_, address admin) Ownable(admin) {
        if (address(token_) == address(0)) revert CubraVaultZeroAddress();
        _token = token_;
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
    function onConfidentialTransferReceived(
        address,
        /* operator */
        address from,
        euint64 amount,
        bytes calldata /* data */
    ) external override(ICubraVault, IERC7984Receiver) nonReentrant returns (ebool) {
        if (msg.sender != address(_token)) revert CubraVaultOnlyToken(msg.sender);

        _setBalance(from, FHE.add(_balances[from], amount));
        emit Deposited(from);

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

    // ---------------------------------------------------------------- internal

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
