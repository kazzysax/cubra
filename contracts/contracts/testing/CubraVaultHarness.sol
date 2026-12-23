// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";

import {CubraVault} from "../CubraVault.sol";

/// @title Test-only CubraVault with a settable round size cap
/// @notice Same contract; `setMaxRoundSize` lets the HCU report probe round sizes above the real cap. Never deployed
/// by the Ignition modules.
contract CubraVaultHarness is CubraVault {
    uint256 private _cap;

    constructor(
        IERC7984 token_,
        address admin,
        uint256 minRoundSize_,
        uint256 roundWindow_,
        uint256 stuckTimeout_
    ) CubraVault(token_, admin, minRoundSize_, roundWindow_, stuckTimeout_) {}

    function setMaxRoundSize(uint256 cap) external {
        _cap = cap;
    }

    function _maxRoundSize() internal view override returns (uint256) {
        return _cap == 0 ? super._maxRoundSize() : _cap;
    }
}
