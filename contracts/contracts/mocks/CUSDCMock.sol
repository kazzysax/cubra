// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {IERC20} from "@openzeppelin/contracts/interfaces/IERC20.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";
import {ERC7984ERC20Wrapper} from "@openzeppelin/confidential-contracts/token/ERC7984/extensions/ERC7984ERC20Wrapper.sol";

/// @title Local confidential USDC mock (Hardhat only)
/// @notice OpenZeppelin ERC-7984 wrapper of the local USDCMock, rate 1, 6 decimals, no observers: the same
/// contract family as cUSDCMock on BSC testnet (0xbD875FBC6048461f703691793049Da082CeF9e78), so the local stack
/// exercises the same shield, transfer-and-call and unshield paths.
contract CUSDCMock is ERC7984ERC20Wrapper, ZamaBscConfig {
    constructor(IERC20 underlying_)
        ERC7984(
            "Confidential USDC (Mock)",
            "cUSDCMock",
            'data:application/json;utf8,{"name":"Confidential USDC (Mock)","symbol":"cUSDCMock","description":"Local confidential wrapper of USDCMock"}'
        )
        ERC7984ERC20Wrapper(underlying_)
    {}
}
