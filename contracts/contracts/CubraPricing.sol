// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

/// @title The market maker's clearing rule
/// @notice A batch with `totalYes` and `totalNo` cUSDC clears at one YES price p (NO pays 1 - p). The net shares the
/// market maker has to supply are totalYes / p - totalNo / (1 - p), and the odds move linearly with them:
/// p = openPrice + net / (2 * depth), and the market's next price is 2p - openPrice. So an order pays its own price
/// impact at the average of the old and new price, and buying one side and then the other never makes a sure profit.
library CubraPricing {
    uint256 internal constant SCALE = 10_000;
    uint16 internal constant MIN_PRICE = 200; // 2%
    uint16 internal constant MAX_PRICE = 9_800; // 98%

    /// @param openPrice YES price the batch opened at, basis points
    /// @param depth shares (6 decimals) that move the price from 0 to 1
    function clear(uint16 openPrice, uint64 totalYes, uint64 totalNo, uint64 depth)
        internal
        pure
        returns (uint16 fill, uint16 next)
    {
        uint256 lo = MIN_PRICE;
        uint256 hi = MAX_PRICE;
        if (_excess(lo, openPrice, totalYes, totalNo, depth) <= 0) {
            fill = MIN_PRICE;
        } else if (_excess(hi, openPrice, totalYes, totalNo, depth) >= 0) {
            fill = MAX_PRICE;
        } else {
            while (hi - lo > 1) {
                uint256 mid = (lo + hi) / 2;
                if (_excess(mid, openPrice, totalYes, totalNo, depth) > 0) lo = mid;
                else hi = mid;
            }
            fill = uint16(hi);
        }
        int256 moved = 2 * int256(uint256(fill)) - int256(uint256(openPrice));
        if (moved < int256(uint256(MIN_PRICE))) next = MIN_PRICE;
        else if (moved > int256(uint256(MAX_PRICE))) next = MAX_PRICE;
        else next = uint16(uint256(moved));
    }

    /// Demand minus what the price curve supplies at p: decreasing in p, zero at the clearing price.
    function _excess(uint256 p, uint256 openPrice, uint256 totalYes, uint256 totalNo, uint256 depth)
        private
        pure
        returns (int256)
    {
        int256 demand = int256((totalYes * SCALE) / p) - int256((totalNo * SCALE) / (SCALE - p));
        int256 supply = (2 * int256(depth) * (int256(p) - int256(openPrice))) / int256(SCALE);
        return demand - supply;
    }
}
