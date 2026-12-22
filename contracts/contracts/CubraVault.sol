// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, euint64, ebool, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {IERC7984Receiver} from "@openzeppelin/confidential-contracts/interfaces/IERC7984Receiver.sol";

import {ICubraVault} from "./interfaces/ICubraVault.sol";

/// @title Cubra vault (Phase 1)
/// @notice Holds everyone's cUSDC and keeps one encrypted balance per account. Markets move money inside the
/// vault (debit on a bet, credit on a claim), so a bet never moves tokens.
/// @dev Privacy rules (docs/CONFIDENTIALITY.md):
/// - a balance handle is readable only by its account (and the vault itself);
/// - nothing reverts or branches on an encrypted value: an amount that cannot be paid becomes an encrypted 0;
/// - events carry no amounts;
/// - the owner (admin) has no ACL right on any handle.
/// Solvency: every credit to a balance comes from cUSDC that actually reached the vault (the deposit hook credits
/// the amount the token reports as moved) or from an authorized market paying out at most what it debited, so
/// the vault's cUSDC balance is always >= the sum of the encrypted balances.
contract CubraVault is ICubraVault, IERC7984Receiver, ZamaBscConfig, Ownable, ReentrancyGuard {
    error CubraVaultOnlyToken(address caller);
    error CubraVaultOnlyMarket(address caller);
    error CubraVaultHandleNotAllowed(address caller);
    error CubraVaultZeroAddress();

    IERC7984 private immutable _token;

    mapping(address account => euint64) private _balances;
    mapping(address market => bool) public isMarket;

    constructor(IERC7984 token_, address admin) Ownable(admin) {
        if (address(token_) == address(0)) revert CubraVaultZeroAddress();
        _token = token_;
    }

    modifier onlyMarket() {
        if (!isMarket[msg.sender]) revert CubraVaultOnlyMarket(msg.sender);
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
    ) external override(ICubraVault, IERC7984Receiver) returns (ebool) {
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
        euint64 sent = _debit(msg.sender, requested);

        // The token needs transient access to move `sent`; the vault holds it (it computed `sent`).
        FHE.allowTransient(sent, address(_token));
        _token.confidentialTransfer(msg.sender, sent);

        emit Withdrew(msg.sender);
    }

    // ---------------------------------------------------------------- markets

    /// @inheritdoc ICubraVault
    /// @dev The caller must hold ACL access to `amount` (grant it with FHE.allowTransient before calling).
    /// The returned handle is readable by nobody; the caller gets transient access to compute with it.
    function debit(address account, euint64 amount) external onlyMarket returns (euint64) {
        if (!FHE.isSenderAllowed(amount)) revert CubraVaultHandleNotAllowed(msg.sender);
        euint64 debited = _debit(account, amount);
        FHE.allowTransient(debited, msg.sender);
        return debited;
    }

    /// @inheritdoc ICubraVault
    /// @dev The caller must hold ACL access to `amount`.
    function credit(address account, euint64 amount) external onlyMarket {
        if (!FHE.isSenderAllowed(amount)) revert CubraVaultHandleNotAllowed(msg.sender);
        _setBalance(account, FHE.add(_balances[account], amount));
    }

    /// @inheritdoc ICubraVault
    function setMarket(address market, bool allowed) external onlyOwner {
        if (market == address(0)) revert CubraVaultZeroAddress();
        isMarket[market] = allowed;
        emit MarketAuthorized(market, allowed);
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
