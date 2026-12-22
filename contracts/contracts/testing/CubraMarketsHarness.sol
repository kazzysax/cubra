// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {euint64} from "@fhevm/solidity/lib/FHE.sol";

import {CubraMarkets} from "../CubraMarkets.sol";

/// @title Test-only CubraMarkets with a freely settable settleStep size
/// @notice Used by the HCU report and tests to probe the per-transaction limits, and to stand in for a deployment
/// whose step size turned out too large for the chain (then the admin lowers it with setSettleStepsPerTx).
/// Never deployed by the Ignition modules and never exported.
contract CubraMarketsHarness is CubraMarkets {
    constructor(Params memory p) CubraMarkets(p) {}

    /// Sets the stored step size directly, up or down (the real contract only lets the admin lower it).
    function setStepsPerTx(uint32 steps) external {
        _stepsPerTx = steps;
    }

    /// The encrypted fee total, for tests that read it from the mock's cleartext store (nobody may decrypt it).
    function feesAccruedHandle() external view returns (bytes32) {
        return euint64.unwrap(_feesAccrued);
    }
}
