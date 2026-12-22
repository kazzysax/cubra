// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {euint64, ebool, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";

/// @title Cubra vault (Phase 1)
/// @notice Holds everyone's cUSDC and keeps one encrypted balance per account.
/// Markets move money inside the vault, so a bet never moves tokens.
/// Trust: the vault is bound once, for good, to exactly one CubraMarkets contract (`markets()`), the only
/// contract that may debit or credit balances. Binding renounces ownership, so after it nobody (no admin) has
/// any power over the vault or any balance.
/// @dev Shared interface for the contracts, services and app agents. The contracts agent owns this file;
/// every change is logged in docs/interfaces/CHANGES.md before anyone else builds on it.
interface ICubraVault {
    /// No amount in any event: amounts are encrypted.
    event Deposited(address indexed account);
    event Withdrew(address indexed account);
    /// Emitted once, when the vault is bound to its markets contract. There is no way to change it afterwards.
    event MarketsBound(address indexed markets);

    /// @notice cUSDC (ERC-7984) the vault holds. On BSC testnet: cUSDCMock.
    function token() external view returns (address);

    /// @notice Deposit path. The wallet calls
    ///   cUSDC.confidentialTransferAndCall(vault, encryptedAmount, inputProof, "")
    /// with the input encrypted for (contract = cUSDC, user = wallet). cUSDC then calls this hook with the
    /// amount that actually moved (0 if the wallet lacked funds). The vault credits `from` with exactly that,
    /// returns an encrypted true, and grants the token transient access to the returned value.
    /// Only callable by `token()`.
    function onConfidentialTransferReceived(address operator, address from, euint64 amount, bytes calldata data)
        external
        returns (ebool);

    /// @notice Sends up to `amount` of the caller's vault balance back to the caller as cUSDC.
    /// Debits select(balance >= amount, amount, 0): never reverts on an encrypted condition. The balance ends
    /// up reduced by what the token actually transferred (if the token moved less, the rest is credited back).
    /// Input encrypted for (contract = vault, user = caller).
    function withdraw(externalEuint64 amount, bytes calldata inputProof) external;

    /// @notice Encrypted vault balance. Only `account` (and the vault) may decrypt it.
    function balanceOf(address account) external view returns (euint64);

    /// @notice `markets()` only. Returns the amount actually debited (encrypted, maybe 0).
    function debit(address account, euint64 amount) external returns (euint64);

    /// @notice `markets()` only.
    function credit(address account, euint64 amount) external;

    /// @notice Owner only, once. Binds the vault to `markets_` for good (its `vault()` must be this vault) and
    /// renounces ownership in the same call. Before it, no contract may debit or credit; after it, nothing can
    /// change the binding.
    function bindMarkets(address markets_) external;

    /// @notice The one markets contract allowed to debit and credit balances; address(0) until bound.
    function markets() external view returns (address);

    /// @notice Whether `market` is the bound markets contract (`market == markets()`, never address(0)).
    function isMarket(address market) external view returns (bool);
}
