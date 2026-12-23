/**
 * Phase 2 reads from the vault v2 views (ICubraVaultRounds, docs/interfaces/CHANGES.md 2026-12-23). Views only, no
 * logs. The ABI is written from contracts/contracts/interfaces/ICubraVaultRounds.sol until contracts/exports
 * carries it; `npm run gen:abi` then adds it to the vault ABI.
 */
import type { Address, Hex } from 'viem';
import { roundsAbi } from '../lib/roundsAbi';
import { readContract } from 'wagmi/actions';
import { ADDRESSES } from '../config/mode';
import type { RoundInfo, RoundReads, RoundRules } from '../data/types';
import { wagmiConfig } from './wagmi';

/*
 * The vault v2 signatures (lib/roundsAbi.ts holds them as JSON):
 *   event DepositedToRound(uint256 indexed round, address indexed wallet)
 *   event DepositRoundClosed(uint256 indexed round, uint256 slots)
 *   event DepositRoundClaimed(uint256 indexed round, address indexed profile)
 *   event WithdrawalRequested(uint256 indexed round, address indexed profile, bool toUSDC)
 *   event WithdrawalRoundClosed(uint256 indexed round, uint256 slots)
 *   event PaidOut(uint256 indexed round, address indexed destination, bool toUSDC)
 *   error CubraVaultRoundNotClosable()
 *   error CubraVaultRoundNotClosed(uint256 roundId)
 *   error CubraVaultZeroAddress()
 *   function closeDepositRound()
 *   function claimDepositRound(uint256 roundId)
 *   function requestWithdrawal(bytes32 amount, bytes32 destination, bool toUSDC, bytes inputProof)
 *   function closeWithdrawalRound(bool toUSDC)
 *   function payOut(uint256 roundId, address destination)
 *   function maxRoundSize() view returns (uint256)
 *   function minRoundSize() view returns (uint256)
 *   function roundWindow() view returns (uint256)
 *   function depositRoundCount() view returns (uint256)
 *   function currentDepositRound() view returns (bool open, uint256 id)
 *   function depositRound(uint256 roundId) view returns ((uint32 slots, uint64 openedAt, bool closed, bool closable))
 *   function hasClaimedDepositRound(uint256 roundId, address profile) view returns (bool)
 *   function withdrawalRoundCount() view returns (uint256)
 *   function currentWithdrawalRound(bool toUSDC) view returns (bool open, uint256 id)
 *   function withdrawalRound(uint256 roundId) view returns ((uint32 slots, uint64 openedAt, bool closed, bool closable, bool toUSDC))
 *   function hasBeenPaidOut(uint256 roundId, address destination) view returns (bool)
 *   function depositSlotHandles(uint256 roundId, uint256 index) view returns (bytes32 profile, bytes32 amount)
 *   function withdrawalSlotHandles(uint256 roundId, uint256 index) view returns (bytes32 destination, bytes32 amount)
 */
export { roundsAbi };

const vault = (): Address => {
  if (!ADDRESSES.vault) throw new Error('No vault address yet. Waiting for contracts/exports.');
  return ADDRESSES.vault;
};

const read = <T>(functionName: string, args: readonly unknown[] = []) =>
  readContract(wagmiConfig, { address: vault(), abi: roundsAbi, functionName, args } as never) as Promise<T>;

type RawRound = { slots: number; openedAt: bigint; closed: boolean; closable: boolean; toUSDC?: boolean };
const toRound = (id: bigint, r: RawRound): RoundInfo => ({
  id,
  slots: Number(r.slots),
  openedAt: Number(r.openedAt),
  closed: r.closed,
  closable: r.closable,
  toUSDC: Boolean(r.toUSDC),
});

export const chainRoundReads: RoundReads = {
  async rules(): Promise<RoundRules> {
    const [min, window, max] = await Promise.all([
      read<bigint>('minRoundSize'),
      read<bigint>('roundWindow'),
      read<bigint>('maxRoundSize').catch(() => null),
    ]);
    return { min: Number(min), window: Number(window), max: max === null ? null : Number(max) };
  },
  async openDepositRound() {
    const [open, id] = await read<[boolean, bigint]>('currentDepositRound');
    if (open) return chainRoundReads.depositRound(id);
    const next = await read<bigint>('depositRoundCount');
    return toRound(next, { slots: 0, openedAt: 0n, closed: false, closable: false });
  },
  async depositRound(id) {
    return toRound(id, await read<RawRound>('depositRound', [id]));
  },
  async openWithdrawalRound(toUSDC) {
    const [open, id] = await read<[boolean, bigint]>('currentWithdrawalRound', [toUSDC]);
    if (open) return chainRoundReads.withdrawalRound(id);
    const next = await read<bigint>('withdrawalRoundCount');
    return toRound(next, { slots: 0, openedAt: 0n, closed: false, closable: false, toUSDC });
  },
  async withdrawalRound(id) {
    return toRound(id, await read<RawRound>('withdrawalRound', [id]));
  },
  async counts() {
    const [deposit, withdrawal] = await Promise.all([read<bigint>('depositRoundCount'), read<bigint>('withdrawalRoundCount')]);
    return { deposit, withdrawal };
  },
  hasClaimedDepositRound: (id, profile) => read<boolean>('hasClaimedDepositRound', [id, profile]),
  hasBeenPaidOut: (id, destination) => read<boolean>('hasBeenPaidOut', [id, destination]),
  async depositSlot(id, index) {
    const [who, amount] = await read<[Hex, Hex]>('depositSlotHandles', [id, BigInt(index)]);
    return { who, amount };
  },
  async withdrawalSlot(id, index) {
    const [who, amount] = await read<[Hex, Hex]>('withdrawalSlotHandles', [id, BigInt(index)]);
    return { who, amount };
  },
};
