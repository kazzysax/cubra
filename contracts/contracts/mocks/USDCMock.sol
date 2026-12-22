// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title Local USDC mock (Hardhat only)
/// @notice Plain ERC-20 with 6 decimals and an open mint, mirroring the hackathon's USDCMock on BSC testnet
/// (0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC). Used for community-market bonds and as cUSDC's underlying.
/// @dev Never deployed outside a local chain: anyone can mint any amount.
contract USDCMock is ERC20 {
    constructor() ERC20("USD Coin (Mock)", "USDCMock") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    /// @notice Open mint for local testing.
    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}
