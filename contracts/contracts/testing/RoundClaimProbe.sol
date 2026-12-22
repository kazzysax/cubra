// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, eaddress, euint64, externalEaddress, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title Test-only cost probe for a Phase 2 deposit-round claim
/// @notice Measures what one round entry costs a claimer: FHE.eq on the encrypted owner (eaddress), two selects
/// (credit the match, zero the matched entry) and one add into the claimer's balance. Not Phase 2 code: it only
/// sizes rounds for HCU_REPORT.md.
contract RoundClaimProbe is ZamaBscConfig {
    eaddress[] private _owners;
    euint64[] private _amounts;
    euint64 private _balance;

    function addEntry(
        externalEaddress owner,
        externalEuint64 amount,
        bytes calldata inputProof
    ) external {
        eaddress o = FHE.fromExternal(owner, inputProof);
        euint64 a = FHE.fromExternal(amount, inputProof);
        FHE.allowThis(o);
        FHE.allowThis(a);
        _owners.push(o);
        _amounts.push(a);
    }

    function entries() external view returns (uint256) {
        return _owners.length;
    }

    /// @notice Linear version: the balance add chain grows one add per entry.
    function claimLinear(uint256 count) external {
        euint64 zero = FHE.asEuint64(0);
        euint64 bal = _balance;
        for (uint256 i = 0; i < count; ++i) {
            (euint64 credit, euint64 left) = _match(i, zero);
            bal = FHE.add(bal, credit);
            _amounts[i] = left;
        }
        FHE.allowThis(bal);
        FHE.allow(bal, msg.sender);
        _balance = bal;
    }

    /// @notice Tree version: credits are summed pairwise, so depth grows with log2(count) adds.
    function claimTree(uint256 count) external {
        euint64 zero = FHE.asEuint64(0);
        euint64[] memory credits = new euint64[](count);
        for (uint256 i = 0; i < count; ++i) {
            (euint64 credit, euint64 left) = _match(i, zero);
            credits[i] = credit;
            _amounts[i] = left;
        }
        uint256 n = count;
        while (n > 1) {
            uint256 half = (n + 1) / 2;
            for (uint256 i = 0; i < n / 2; ++i) {
                credits[i] = FHE.add(credits[2 * i], credits[2 * i + 1]);
            }
            if (n % 2 == 1) credits[half - 1] = credits[n - 1];
            n = half;
        }
        euint64 bal = count == 0 ? _balance : FHE.add(_balance, credits[0]);
        FHE.allowThis(bal);
        FHE.allow(bal, msg.sender);
        _balance = bal;
    }

    /// @dev One FHE.eq on eaddress (against the claimer's plain address: in Phase 2 the claiming profile is
    /// public) and two selects: credit the matching amount, zero the matched entry.
    function _match(uint256 i, euint64 zero) private returns (euint64 credit, euint64 left) {
        euint64 amount = _amounts[i];
        ebool mine = FHE.eq(_owners[i], msg.sender);
        credit = FHE.select(mine, amount, zero);
        left = FHE.select(mine, zero, amount);
        FHE.allowThis(left);
    }
}
