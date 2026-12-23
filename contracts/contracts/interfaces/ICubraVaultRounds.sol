// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {eaddress, euint64, externalEuint64, externalEaddress} from "@fhevm/solidity/lib/FHE.sol";

/// @title Cubra vault, Phase 2: deposit rounds and withdrawal rounds
/// @notice Phase 2 hides *that* you bet: a wallet deposits into a round with its profile address encrypted, and an
/// unlinked profile (a normal account that sends its own transactions) claims from the round. A profile withdraws
/// into a withdrawal round with its destination encrypted, and anyone pays each destination out after the round
/// closes. Nobody, the vault's own team included, can tell which deposit funded which profile, or which profile
/// paid which destination: every match runs on encrypted data (FHE.eq, then FHE.select), with the same work and
/// the same events whether or not anything matched.
/// Implemented by CubraVault next to ICubraVault (Phase 1, unchanged). CubraMarkets is unchanged: a profile is
/// just another bettor.
/// @dev Shared interface for the contracts, services and app agents. The contracts agent owns this file; every
/// change is logged in docs/interfaces/CHANGES.md before anyone else builds on it.
///
/// Privacy rules (docs/CONFIDENTIALITY.md §5):
/// - slot handles (encrypted profile, destination and amount) are allowed to the vault only: not to the depositor,
///   the profile, the destination, the relayer or the admin;
/// - no event and no view carries an amount or a slot's address;
/// - nothing is ever publicly decryptable, except the amount OpenZeppelin's wrapper itself makes public when a
///   USDC payout unwraps (the same as any unshield: the USDC arriving at the destination is public anyway).
///
/// Round rules (deposit and withdrawal rounds alike): a round opens with its first slot. It closes by itself when it
/// reaches `maxRoundSize()` slots, or anyone may close it once it has at least `minRoundSize()` slots and
/// `roundWindow()` has passed since its first slot. Claims and payouts work only on closed rounds. A new round opens
/// with the next slot. Withdrawal rounds exist per mode: one open round for cUSDC payouts, one for USDC payouts.
interface ICubraVaultRounds {
    // ---------------------------------------------------------------- events (never an amount, never a slot address)

    /// A wallet's deposit joined deposit round `round` (Phase 2 deposit, non-empty hook data).
    event DepositedToRound(uint256 indexed round, address indexed wallet);
    /// Deposit round `round` closed with `slots` deposits.
    event DepositRoundClosed(uint256 indexed round, uint256 slots);
    /// `profile` claimed from deposit round `round`. Emitted whether or not anything matched.
    event DepositRoundClaimed(uint256 indexed round, address indexed profile);
    /// `profile` filed a withdrawal into withdrawal round `round` (mode `toUSDC`).
    event WithdrawalRequested(uint256 indexed round, address indexed profile, bool toUSDC);
    /// Withdrawal round `round` closed with `slots` requests.
    event WithdrawalRoundClosed(uint256 indexed round, uint256 slots);
    /// Withdrawal round `round` paid `destination` (an encrypted sum, maybe 0). Emitted whether or not anything
    /// matched.
    event PaidOut(uint256 indexed round, address indexed destination, bool toUSDC);

    // ---------------------------------------------------------------- types

    struct DepositRoundInfo {
        uint32 slots; // deposits in the round
        uint64 openedAt; // block time of the first deposit (0: the round does not exist yet)
        bool closed;
        bool closable; // anyone may call closeDepositRound() now
    }

    struct WithdrawalRoundInfo {
        uint32 slots; // withdrawal requests in the round
        uint64 openedAt; // block time of the first request (0: the round does not exist yet)
        bool closed;
        bool closable; // anyone may call closeWithdrawalRound(toUSDC) now
        bool toUSDC; // payout mode: false = cUSDC to the destination, true = unwrapped to USDC at the destination
    }

    // ---------------------------------------------------------------- deposit rounds

    // Deposit into a round: the wallet calls
    //   cUSDC.confidentialTransferAndCall(vault, encryptedAmount, amountProof, data)
    // with the amount encrypted for (contract = cUSDC, user = wallet), as in Phase 1, and
    //   data = abi.encode(externalEaddress profile, bytes profileProof)
    // with the profile address encrypted for (contract = vault, user = cUSDC), because cUSDC is the hook's caller.
    // Empty `data` is a Phase 1 deposit (credits the wallet's own balance), exactly as before.
    // The deposit (the amount cUSDC reports as moved, 0 if the wallet lacked funds) becomes a slot of the open
    // deposit round. Emits DepositedToRound, and DepositRoundClosed if the round is now full.
    // Copying someone else's `data` into your own deposit is harmless: it credits their profile with your money.
    // The hook itself is ICubraVault.onConfidentialTransferReceived; this is its Phase 2 behaviour.

    /// @notice Anyone. Closes the open deposit round once it has at least minRoundSize() slots and roundWindow()
    /// has passed since its first slot. Reverts CubraVaultRoundNotClosable otherwise (or if no round is open).
    function closeDepositRound() external;

    /// @notice Called by the profile after the round has closed. For every slot of the round:
    /// m = (slot.profile == msg.sender) on encrypted data; credits select(m, slot.amount, 0) to the caller's vault
    /// balance and sets slot.amount = select(m, 0, slot.amount). Same work and events whether or not anything
    /// matched; claiming again credits 0. Reverts CubraVaultRoundNotClosed before close.
    function claimDepositRound(uint256 roundId) external;

    // ---------------------------------------------------------------- withdrawal rounds

    /// @notice Called by the profile. Debits select(balance >= amount, amount, 0) from its vault balance (never
    /// reverts on an encrypted condition) into a slot (encrypted destination, encrypted amount) of the open
    /// withdrawal round for mode `toUSDC`. Both inputs encrypted in ONE call for (contract = vault, user = profile),
    /// so nobody else can reuse them. `toUSDC` is plain and only the profile chooses it (a mild, documented leak:
    /// a USDC payout is public at the destination anyway). Emits WithdrawalRequested, and WithdrawalRoundClosed if
    /// the round is now full.
    function requestWithdrawal(
        externalEuint64 amount,
        externalEaddress destination,
        bool toUSDC,
        bytes calldata inputProof
    ) external;

    /// @notice Anyone. Closes the open withdrawal round of mode `toUSDC`, same rule as closeDepositRound().
    function closeWithdrawalRound(bool toUSDC) external;

    /// @notice Anyone (normally the relayer), after the round has closed. Sums
    /// select(slot.destination == destination, slot.amount, 0) over the round's slots, zeroes the matched slots,
    /// then pays the sum to `destination`:
    /// - cUSDC round: cUSDC.confidentialTransfer(destination, sum);
    /// - USDC round: cUSDC.unwrap(vault, destination, sum) (OpenZeppelin ERC7984ERC20Wrapper 0.5.3). The wrapper
    ///   makes the burnt amount publicly decryptable and emits UnwrapRequested(destination, requestId, amount);
    ///   anyone (the relayer) then calls cUSDC.finalizeUnwrap(requestId, cleartext, decryptionProof) with Zama's
    ///   public decryption of that amount, and USDC reaches the destination.
    /// A destination that matches no slot is paid an encrypted 0 (in USDC mode: a public 0). Paying a destination
    /// again pays 0. Same work and events either way. Reverts CubraVaultRoundNotClosed before close and
    /// CubraVaultZeroAddress for address(0) or the vault itself.
    function payOut(uint256 roundId, address destination) external;

    // ---------------------------------------------------------------- views (no logs needed)

    /// @notice Most slots a round holds; a full round closes by itself. Set from the HCU measurements
    /// (HCU_REPORT.md): claimDepositRound and payOut on a full round stay within 85% of both HCU limits.
    function maxRoundSize() external view returns (uint256);

    /// @notice Fewest slots before a round may be closed (constructor parameter; testnet: 3).
    function minRoundSize() external view returns (uint256);

    /// @notice Seconds after a round's first slot before it may be closed (constructor parameter; testnet: 1 hour).
    function roundWindow() external view returns (uint256);

    /// @notice Number of deposit rounds ever opened (ids 0 .. depositRoundCount()-1).
    function depositRoundCount() external view returns (uint256);

    /// @notice The open deposit round: (true, id), or (false, 0) when none is open (the next deposit opens round
    /// depositRoundCount()).
    function currentDepositRound() external view returns (bool open, uint256 id);

    /// @notice A deposit round's public state. A round that does not exist reads as all zero.
    function depositRound(uint256 roundId) external view returns (DepositRoundInfo memory);

    /// @notice Whether `profile` has called claimDepositRound(roundId) (public anyway: DepositRoundClaimed).
    function hasClaimedDepositRound(uint256 roundId, address profile) external view returns (bool);

    /// @notice Number of withdrawal rounds ever opened, both modes together (ids 0 .. withdrawalRoundCount()-1).
    function withdrawalRoundCount() external view returns (uint256);

    /// @notice The open withdrawal round of mode `toUSDC`: (true, id), or (false, 0) when none is open.
    function currentWithdrawalRound(bool toUSDC) external view returns (bool open, uint256 id);

    /// @notice A withdrawal round's public state. A round that does not exist reads as all zero.
    function withdrawalRound(uint256 roundId) external view returns (WithdrawalRoundInfo memory);

    /// @notice Whether payOut(roundId, destination) has been called (public anyway: PaidOut).
    function hasBeenPaidOut(uint256 roundId, address destination) external view returns (bool);

    /// @notice A deposit slot's handles, for ACL verification only (verify:acl): both are allowed to the vault and
    /// nobody else, and never publicly decryptable.
    function depositSlotHandles(uint256 roundId, uint256 index) external view returns (eaddress profile, euint64 amount);

    /// @notice A withdrawal slot's handles, for ACL verification only: vault only, never publicly decryptable.
    function withdrawalSlotHandles(
        uint256 roundId,
        uint256 index
    ) external view returns (eaddress destination, euint64 amount);
}
