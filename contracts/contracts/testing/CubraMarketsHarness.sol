// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {CubraMarkets} from "../CubraMarkets.sol";

/// @title Test-only CubraMarkets with an adjustable settleStep size
/// @notice Used by the HCU report and tests to probe the per-transaction limits. Never deployed by the Ignition
/// modules and never exported.
contract CubraMarketsHarness is CubraMarkets {
    uint32 public stepsOverride;

    constructor(Params memory p) CubraMarkets(p) {}

    function setStepsPerTx(uint32 steps) external {
        stepsOverride = steps;
    }

    function _settleStepsPerTx() internal view override returns (uint32) {
        return stepsOverride == 0 ? super._settleStepsPerTx() : stepsOverride;
    }
}
