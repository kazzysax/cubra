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
/// reaches `maxRoundSize()` slots, or anyone may close it once it has at least `minRoundSize()` live slots and
/// `roundWindow()` has passed since its first slot. Live slots are slots not taken back (refunded or cancelled). Claims and payouts work only on closed rounds. A new round opens
/// with the next slot. Withdrawal rounds exist per mode: one open round for cUSDC payouts, one for USDC payouts.
/// One slot per address per round: a wallet deposits at most once into a deposit round, and a profile requests at
/// most once in a withdrawal round (this limits flooding from a single address; CubraVaultAlreadyInRound).
/// Stuck rounds: once `stuckTimeout()` has passed since a round's first slot and the round is still not closed, the
/// wallet of a deposit slot may take it back with refundDeposit(round) (as cUSDC to the wallet), and the profile of
/// a withdrawal slot with cancelWithdrawal(round) (back to its vault balance). The depositor and requester of a slot
/// are public already, so this reveals nothing new. A taken-back slot no longer counts as live.
/// A stuck round takes no new slots: the next deposit (or request, same mode) first closes it if it is closable,
/// and otherwise leaves it as it is (no longer the open round, never closable, refundable forever); either way that
/// deposit or request goes into a fresh round. So taken-back slots exist only in rounds that take no new slots,
/// and `maxRoundSize()` (which bounds the HCU cost) can count every slot index.
interface ICubraVaultRounds {
    // ---------------------------------------------------------------- events (never an amount, never a slot address)

    /// A wallet's deposit joined deposit round `round` (Phase 2 deposit, non-empty hook data).
    event DepositedToRound(uint256 indexed round, address indexed wallet);
    /// Deposit round `round` closed with `slots` live deposits.
    event DepositRoundClosed(uint256 indexed round, uint256 slots);
    /// `profile` claimed from deposit round `round`. Emitted whether or not anything matched.
    event DepositRoundClaimed(uint256 indexed round, address indexed profile);
    /// `profile` filed a withdrawal into withdrawal round `round` (mode `toUSDC`).
    event WithdrawalRequested(uint256 indexed round, address indexed profile, bool toUSDC);
    /// Withdrawal round `round` closed with `slots` live requests.
    event WithdrawalRoundClosed(uint256 indexed round, uint256 slots);
    /// Withdrawal round `round` paid `destination` (an encrypted sum, maybe 0). Emitted whether or not anything
    /// matched; at most once per (round, destination).
    event PaidOut(uint256 indexed round, address indexed destination, bool toUSDC);
    /// `wallet` took its deposit back from stuck deposit round `round`.
    event DepositRefunded(uint256 indexed round, address indexed wallet);
    /// `profile` cancelled its withdrawal request in stuck withdrawal round `round` (the amount is back in its
    /// vault balance).
    event WithdrawalCancelled(uint256 indexed round, address indexed profile);

    // ---------------------------------------------------------------- types

    struct DepositRoundInfo {
        uint32 slots; // slot indices filled (depositSlotHandles(id, 0 .. slots-1)), refunded ones included
        uint64 openedAt; // block time of the first deposit (0: the round does not exist yet)
        bool closed;
        bool closable; // anyone may call closeDepositRound() now
        bool refundable; // stuck: not closed and stuckTimeout() has passed since openedAt (refundDeposit works)
        uint32 liveSlots; // slots not refunded: the round's real size (show this one)
    }

    struct WithdrawalRoundInfo {
        uint32 slots; // slot indices filled (withdrawalSlotHandles(id, 0 .. slots-1)), cancelled ones included
        uint64 openedAt; // block time of the first request (0: the round does not exist yet)
        bool closed;
        bool closable; // anyone may call closeWithdrawalRound(toUSDC) now
        bool toUSDC; // payout mode: false = cUSDC to the destination, true = unwrapped to USDC at the destination
        bool refundable; // stuck: not closed and stuckTimeout() has passed since openedAt (cancelWithdrawal works)
        uint32 liveSlots; // slots not cancelled: the round's real size (show this one)
    }

    // ---------------------------------------------------------------- deposit rounds

    // Deposit into a round: the wallet calls
    //   cUSDC.confidentialTransferAndCall(vault, encryptedAmount, amountProof, data)
    // with the amount encrypted for (contract = cUSDC, user = wallet), as in Phase 1, and
    //   data = abi.encode(externalEaddress profile, bytes profileProof)
    // with the profile address encrypted for (contract = vault, user = cUSDC), because cUSDC is the hook's caller.
    // Empty `data` is a Phase 1 deposit (credits the wallet's own balance), exactly as before.
    // The deposit (the amount cUSDC reports as moved, 0 if the wallet lacked funds) becomes a slot of the open
    // deposit round. Emits DepositedToRound, and DepositRoundClosed if the round is now full. A wallet that already
    // has a slot in the open round reverts CubraVaultAlreadyInRound (the whole transfer reverts).
    // Copying someone else's `data` into your own deposit is harmless: it credits their profile with your money.
    // The hook itself is ICubraVault.onConfidentialTransferReceived; this is its Phase 2 behaviour.

    /// @notice Anyone. Closes the open deposit round once it has at least minRoundSize() live slots and roundWindow()
    /// has passed since its first slot. Reverts CubraVaultRoundNotClosable otherwise (or if no round is open).
    function closeDepositRound() external;

    /// @notice Called by the profile after the round has closed. For every slot of the round:
    /// m = (slot.profile == msg.sender) on encrypted data; credits select(m, slot.amount, 0) to the caller's vault
    /// balance and sets slot.amount = select(m, 0, slot.amount). Same work and events whether or not anything
    /// matched; claiming again credits 0. Reverts CubraVaultRoundNotClosed before close.
    function claimDepositRound(uint256 roundId) external;

    /// @notice claimDepositRound for each id in one transaction (same work, one DepositRoundClaimed per id). The
    /// rounds' total `slots` must be at most maxRoundSize(), so a batch costs no more HCU than one full-round claim;
    /// otherwise (or for an empty list) reverts CubraVaultBatchTooLarge(totalSlots, maxRoundSize()). Reverts
    /// CubraVaultRoundNotClosed for any id that is not closed.
    function claimDepositRounds(uint256[] calldata roundIds) external;

    /// @notice Called by a wallet that has a slot in deposit round `roundId`, once the round is stuck (not closed,
    /// and stuckTimeout() has passed since its first slot). Sends the slot's encrypted amount back to the wallet as
    /// cUSDC and zeroes the slot (the slot still counts toward the round's size). Emits DepositRefunded. Reverts
    /// CubraVaultNotStuck(roundId) if the round is closed or not stuck yet, CubraVaultNoSlot(roundId, wallet) if the
    /// caller has no slot or already took it back.
    function refundDeposit(uint256 roundId) external;

    // ---------------------------------------------------------------- withdrawal rounds

    /// @notice Called by the profile. Debits select(balance >= amount, amount, 0) from its vault balance (never
    /// reverts on an encrypted condition) into a slot (encrypted destination, encrypted amount) of the open
    /// withdrawal round for mode `toUSDC`. Both inputs encrypted in ONE call for (contract = vault, user = profile),
    /// so nobody else can reuse them. `toUSDC` is plain and only the profile chooses it (a mild, documented leak:
    /// a USDC payout is public at the destination anyway). Emits WithdrawalRequested, and WithdrawalRoundClosed if
    /// the round is now full. A profile that already has a slot in that mode's open round reverts
    /// CubraVaultAlreadyInRound.
    function requestWithdrawal(
        externalEuint64 amount,
        externalEaddress destination,
        bool toUSDC,
        bytes calldata inputProof
    ) external;

    /// @notice Anyone. Closes the open withdrawal round of mode `toUSDC`, same rule as closeDepositRound().
    function closeWithdrawalRound(bool toUSDC) external;

    /// @notice Called by a profile that has a slot in withdrawal round `roundId`, once the round is stuck (same rule
    /// as refundDeposit). Credits the slot's encrypted amount back to the profile's vault balance and zeroes the
    /// slot. Emits WithdrawalCancelled. Same errors as refundDeposit.
    function cancelWithdrawal(uint256 roundId) external;

    /// @notice Anyone (normally the relayer), after the round has closed. Sums
    /// select(slot.destination == destination, slot.amount, 0) over the round's slots, zeroes the matched slots,
    /// then pays the sum to `destination`:
    /// - cUSDC round: cUSDC.confidentialTransfer(destination, sum);
    /// - USDC round: cUSDC.unwrap(vault, destination, sum) (OpenZeppelin ERC7984ERC20Wrapper 0.5.3). The wrapper
    ///   makes the burnt amount publicly decryptable and emits UnwrapRequested(destination, requestId, amount);
    ///   anyone (the relayer) then calls cUSDC.finalizeUnwrap(requestId, cleartext, decryptionProof) with Zama's
    ///   public decryption of that amount, and USDC reaches the destination.
    /// A destination that matches no slot is paid an encrypted 0 (in USDC mode: a public 0). Same work and events
    /// either way. Each (round, destination) is paid at most once: a second call reverts
    /// CubraVaultAlreadyPaid(roundId, destination). In USDC mode the wrapper's unwrap request id is stored, see
    /// unwrapRequestOf. Reverts CubraVaultRoundNotClosed before close and CubraVaultZeroAddress for address(0) or
    /// the vault itself.
    function payOut(uint256 roundId, address destination) external;

    // ---------------------------------------------------------------- views (no logs needed)

    /// @notice Most slots a round holds; a full round closes by itself. Set from the HCU measurements
    /// (HCU_REPORT.md): claimDepositRound and payOut on a full round stay within 85% of both HCU limits.
    function maxRoundSize() external view returns (uint256);

    /// @notice Fewest slots before a round may be closed (constructor parameter; testnet: 3).
    function minRoundSize() external view returns (uint256);

    /// @notice Seconds after a round's first slot before it may be closed (constructor parameter; testnet: 1 hour).
    function roundWindow() external view returns (uint256);

    /// @notice Seconds after a round's first slot after which a round that is still not closed counts as stuck, and
    /// its slots can be taken back (constructor parameter; testnet: 24 hours).
    function stuckTimeout() external view returns (uint256);

    /// @notice Number of deposit rounds ever opened (ids 0 .. depositRoundCount()-1).
    function depositRoundCount() external view returns (uint256);

    /// @notice The open deposit round: (true, id), or (false, 0) when none is open (the next deposit opens round
    /// depositRoundCount()).
    function currentDepositRound() external view returns (bool open, uint256 id);

    /// @notice A deposit round's public state. A round that does not exist reads as all zero.
    function depositRound(uint256 roundId) external view returns (DepositRoundInfo memory);

    /// @notice Whether `profile` has called claimDepositRound(roundId) (public anyway: DepositRoundClaimed).
    function hasClaimedDepositRound(uint256 roundId, address profile) external view returns (bool);

    /// @notice Whether `wallet` has a slot in deposit round `roundId`, and whether it took it back (both public
    /// anyway: DepositedToRound, DepositRefunded).
    function depositSlotOf(uint256 roundId, address wallet) external view returns (bool hasSlot, bool refunded);

    /// @notice Number of withdrawal rounds ever opened, both modes together (ids 0 .. withdrawalRoundCount()-1).
    function withdrawalRoundCount() external view returns (uint256);

    /// @notice The open withdrawal round of mode `toUSDC`: (true, id), or (false, 0) when none is open.
    function currentWithdrawalRound(bool toUSDC) external view returns (bool open, uint256 id);

    /// @notice A withdrawal round's public state. A round that does not exist reads as all zero.
    function withdrawalRound(uint256 roundId) external view returns (WithdrawalRoundInfo memory);

    /// @notice Whether `profile` has a slot in withdrawal round `roundId`, and whether it cancelled it (both public
    /// anyway: WithdrawalRequested, WithdrawalCancelled).
    function withdrawalSlotOf(uint256 roundId, address profile) external view returns (bool hasSlot, bool cancelled);

    /// @notice Whether payOut(roundId, destination) has been called (public anyway: PaidOut).
    function hasBeenPaidOut(uint256 roundId, address destination) external view returns (bool);

    /// @notice USDC rounds: the wrapper's unwrap request id from payOut(roundId, destination), or 0 if not paid out
    /// (or a cUSDC round). Anyone can finalize from it after a restart: cUSDC.unwrapAmount(id) is the handle to
    /// public-decrypt, then cUSDC.finalizeUnwrap(id, cleartext, decryptionProof). cUSDC.unwrapRequester(id) is 0
    /// once finalized.
    function unwrapRequestOf(uint256 roundId, address destination) external view returns (bytes32);

    /// @notice A deposit slot's handles, for ACL verification only (verify:acl): both are allowed to the vault and
    /// nobody else, and never publicly decryptable.
    function depositSlotHandles(uint256 roundId, uint256 index) external view returns (eaddress profile, euint64 amount);

    /// @notice A withdrawal slot's handles, for ACL verification only: vault only, never publicly decryptable.
    function withdrawalSlotHandles(
        uint256 roundId,
        uint256 index
    ) external view returns (eaddress destination, euint64 amount);
}
