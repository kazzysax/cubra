// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

import {ICubraVault} from "../interfaces/ICubraVault.sol";

/// @title Test-only stand-in for a markets contract, bound to its own throwaway CubraVault in tests
/// @notice Checks the vault's defences that the real CubraMarkets never triggers: a handle the caller may not use,
/// and a vault holding less cUSDC than its balances (simulated with `mint`). Never deployed by the Ignition
/// modules and never exported.
contract VaultProbe is ZamaBscConfig {
    ICubraVault public immutable vault;

    constructor(ICubraVault vault_) {
        vault = vault_;
    }

    /// Passes `handle` as is: the vault must refuse it unless this contract holds ACL access to it.
    function debitHandle(address account, bytes32 handle) external {
        vault.debit(account, euint64.wrap(handle));
    }

    function creditHandle(address account, bytes32 handle) external {
        vault.credit(account, euint64.wrap(handle));
    }

    /// Credits `to` with balance that never reached the vault (a stand-in for "any future bug").
    function mint(address to, uint64 amount) external {
        euint64 a = FHE.asEuint64(amount);
        FHE.allowTransient(a, address(vault));
        vault.credit(to, a);
    }
}
