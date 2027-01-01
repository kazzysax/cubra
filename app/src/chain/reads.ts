/**
 * Reads from contract views. The exceptions are `voidReason`, which reads the public Resolved event, and
 * `publicGrants`, which reads Zama's ACL AllowedForDecryption events, both only where the RPC serves logs (local node, or a configured start block on testnet: the public BNB testnet
 * RPC refuses eth_getLogs) and otherwise falls back to what the views can tell.
 */
import { zeroAddress, zeroHash, type Address, type Hex } from 'viem';
import { getBlock, readContract } from 'wagmi/actions';
import { ADDRESSES, LOGS_FROM_BLOCK } from '../config/mode';
import { aclAbi, runtimeAbi } from '../lib/abi';
import { type CubraReads, type Deadlines, type Batch, type Market, type MarketKind, type MarketState, type Params, type Position, type Reveal, type SealedHandles } from '../data/types';
import { wagmiConfig } from './wagmi';

const PAGE = 50n;

function need(a: Address | undefined, name: string): Address {
  if (!a) throw new Error(`No ${name} address yet. Waiting for contracts/exports.`);
  return a;
}

interface RawMarket {
  id: bigint;
  kind: number;
  state: number;
  question: string;
  category: string;
  resolution: string;
  creator: Address;
  createdAt: bigint;
  closeTime: bigint;
  proposedAt: bigint;
  outcome: boolean;
  price: number;
  batches: number;
  pricing: boolean;
}

const toMarket = (m: RawMarket): Market => ({
  id: m.id,
  kind: m.kind as MarketKind,
  state: m.state as MarketState,
  question: m.question,
  category: m.category,
  resolution: m.resolution,
  creator: m.creator,
  createdAt: Number(m.createdAt),
  closeTime: Number(m.closeTime),
  proposedAt: Number(m.proposedAt),
  outcome: m.outcome,
  price: Number(m.price),
  batches: Number(m.batches),
  pricing: m.pricing,
});

const markets = () => need(ADDRESSES.markets, 'markets');
const vault = () => need(ADDRESSES.vault, 'vault');

async function opt<T>(p: Promise<T>, fallback: T): Promise<T> {
  try {
    return await p;
  } catch {
    return fallback;
  }
}

/**
 * P2-H-02: reads that name an account go to that account's RPC. Phase 1: always the wallet's (wagmi). Phase 2: the
 * open profile registers its own client (chain/profileChain.ts), so the profile's reads never share a request, a
 * batch or an RPC host with the wallet's.
 */
type AccountRead = (req: { address: Address; abi: unknown; functionName: string; args: readonly unknown[] }) => Promise<unknown>;
let accountRoute: ((account: Address) => AccountRead | undefined) | undefined;
export function routeAccountReads(route: typeof accountRoute) {
  accountRoute = route;
}
const readFor = <T>(account: Address, req: { address: Address; abi: unknown; functionName: string; args: readonly unknown[] }): Promise<T> =>
  (accountRoute?.(account) ?? ((r) => readContract(wagmiConfig, r as never)))(req) as Promise<T>;

export const chainReads: CubraReads = {
  async markets() {
    const count = await readContract(wagmiConfig, { address: markets(), abi: runtimeAbi.markets, functionName: 'marketCount' });
    const out: Market[] = [];
    for (let offset = 0n; offset < count; offset += PAGE) {
      const page = await readContract(wagmiConfig, {
        address: markets(),
        abi: runtimeAbi.markets,
        functionName: 'getMarkets',
        args: [offset, PAGE],
      });
      out.push(...(page as readonly RawMarket[]).map(toMarket));
    }
    return out;
  },
  async market(id) {
    const m = await readContract(wagmiConfig, { address: markets(), abi: runtimeAbi.markets, functionName: 'getMarket', args: [id] });
    return toMarket(m as RawMarket);
  },
  async marketsOf(account) {
    const ids = await readFor<readonly bigint[]>(account, { address: markets(), abi: runtimeAbi.markets, functionName: 'marketsOf', args: [account] });
    return [...ids];
  },
  async position(id, account): Promise<Position> {
    const p = await readFor<Omit<Position, 'pendingBatch'> & { pendingBatch: number }>(account, {
      address: markets(),
      abi: runtimeAbi.markets,
      functionName: 'positionOf',
      args: [id, account],
    });
    return { ...p, pendingBatch: Number(p.pendingBatch) };
  },
  async payout(id, account) {
    const handle = await readFor<Hex>(account, { address: markets(), abi: runtimeAbi.markets, functionName: 'payoutOf', args: [id, account] });
    return { handle, contract: markets() };
  },
  async vaultBalance(account) {
    const handle = await readFor<Hex>(account, { address: vault(), abi: runtimeAbi.vault, functionName: 'balanceOf', args: [account] });
    return { handle, contract: vault() };
  },
  async cusdcBalance(account) {
    const cusdc = need(ADDRESSES.cusdc, 'cUSDC');
    const handle = await readFor<Hex>(account, { address: cusdc, abi: runtimeAbi.cusdc, functionName: 'confidentialBalanceOf', args: [account] });
    return { handle, contract: cusdc };
  },
  async usdcBalance(account) {
    return readFor<bigint>(account, { address: need(ADDRESSES.usdc, 'USDC'), abi: runtimeAbi.usdc, functionName: 'balanceOf', args: [account] });
  },
  async params(): Promise<Params> {
    const r = <
      F extends 'oracle' | 'bondToken' | 'creatorBond' | 'challengeBond' | 'challengeWindow' | 'creatorDeadline' | 'batchWindow' | 'marketLiquidity' | 'resolutionTimeout',
    >(
      functionName: F,
    ) => readContract(wagmiConfig, { address: markets(), abi: runtimeAbi.markets, functionName }) as Promise<unknown>;
    const [oracle, bondToken, creatorBond, challengeBond, challengeWindow, creatorDeadline, batchWindow, marketLiquidity, timeout] =
      await Promise.all([
        r('oracle'),
        r('bondToken'),
        r('creatorBond'),
        r('challengeBond'),
        r('challengeWindow'),
        r('creatorDeadline'),
        r('batchWindow'),
        r('marketLiquidity'),
        r('resolutionTimeout'),
      ]);
    const admin = await readContract(wagmiConfig, { address: markets(), abi: runtimeAbi.markets, functionName: 'owner' }).catch(() => zeroAddress);
    return {
      oracle: oracle as Address,
      admin: admin as Address,
      bondToken: bondToken as Address,
      creatorBond: creatorBond as bigint,
      challengeBond: challengeBond as bigint,
      challengeWindow: Number(challengeWindow),
      creatorDeadline: Number(creatorDeadline),
      minBettors: 3,
      batchWindow: Number(batchWindow),
      marketLiquidity: marketLiquidity as bigint,
      resolutionTimeout: Number(timeout),
    };
  },
  async bondCredit(account) {
    return readContract(wagmiConfig, { address: markets(), abi: runtimeAbi.markets, functionName: 'bondCreditOf', args: [account] }) as Promise<bigint>;
  },
  async batch(id, index): Promise<Batch> {
    const b = (await readContract(wagmiConfig, {
      address: markets(),
      abi: runtimeAbi.markets,
      functionName: 'getBatch',
      args: [id, BigInt(index)],
    })) as unknown as Record<string, bigint | number | Hex>;
    return {
      index,
      openedAt: Number(b.openedAt),
      closedAt: Number(b.closedAt),
      bettors: Number(b.bettors),
      state: Number(b.state),
      openPrice: Number(b.openPrice),
      fillPrice: Number(b.fillPrice),
      newPrice: Number(b.newPrice),
      totalYes: b.totalYes as Hex,
      totalNo: b.totalNo as Hex,
    };
  },
  async reveals(id): Promise<Reveal[]> {
    const count = await readContract(wagmiConfig, { address: markets(), abi: runtimeAbi.markets, functionName: 'bettorCount', args: [id] });
    const all = (await readContract(wagmiConfig, {
      address: markets(),
      abi: runtimeAbi.markets,
      functionName: 'bettorsOf',
      args: [id, 0n, count > 50n ? 50n : count],
    })) as readonly Address[];
    const out = await Promise.all(
      all.map(async (account) => {
        const r = (await readContract(wagmiConfig, {
          address: markets(),
          abi: runtimeAbi.markets,
          functionName: 'revealOf',
          args: [id, account],
        })) as { side: boolean; amount: boolean; yes: Hex; no: Hex };
        return { account, side: r.side, amount: r.amount, yes: r.yes, no: r.no };
      }),
    );
    return out.filter((r) => r.side || r.amount);
  },
  async deadlines(id): Promise<Deadlines> {
    const r = await opt(
      readContract(wagmiConfig, { address: markets(), abi: runtimeAbi.markets, functionName: 'deadlines', args: [id] }),
      [0n, 0n, 0n] as readonly [bigint, bigint, bigint],
    );
    return { proposeBy: Number(r[0]), challengeUntil: Number(r[1]), voidableAfter: Number(r[2]) };
  },
  async sealedHandles(id): Promise<SealedHandles> {
    const z = zeroHash as Hex;
    const r = await opt(
      readContract(wagmiConfig, { address: markets(), abi: runtimeAbi.markets, functionName: 'sealedHandles', args: [id] }),
      [z, z, z, z, z] as readonly [Hex, Hex, Hex, Hex, Hex],
    );
    return { batchYes: r[0], batchNo: r[1], owedYes: r[2], owedNo: r[3], collected: r[4] };
  },
  async isAllowed(handle, account) {
    if (handle === zeroHash || account === zeroAddress) return false;
    return readFor<boolean>(account, { address: ADDRESSES.acl, abi: aclAbi, functionName: 'isAllowed', args: [handle, account] });
  },
  async isPublic(handle) {
    if (handle === zeroHash) return false;
    return readContract(wagmiConfig, { address: ADDRESSES.acl, abi: aclAbi, functionName: 'isAllowedForDecryption', args: [handle] });
  },
  async bettorCount(id) {
    // The contract's own count of distinct addresses that bet (the same public fact as the Bet events), so the
    // few-bettors note needs no logs and works on the public testnet RPC. null if the read fails.
    const n = await opt(readContract(wagmiConfig, { address: markets(), abi: runtimeAbi.markets, functionName: 'bettorCount', args: [id] }), undefined);
    return n === undefined ? null : Number(n);
  },
  async voidReason() {
    return 'resolution';
  },
  async publicGrants() {
    if (LOGS_FROM_BLOCK === undefined) return null;
    const { publicGrantCount } = await import('./logs');
    const count = await publicGrantCount(ADDRESSES.acl, [markets(), vault()], LOGS_FROM_BLOCK);
    return count === null ? null : { count, fromBlock: LOGS_FROM_BLOCK };
  },
  async vaultBinding() {
    const v = vault();
    const [bound, owner, pendingOwner, marketsVault] = await Promise.all([
      readContract(wagmiConfig, { address: v, abi: runtimeAbi.vault, functionName: 'markets' }),
      readContract(wagmiConfig, { address: v, abi: runtimeAbi.vault, functionName: 'owner' }),
      opt(readContract(wagmiConfig, { address: v, abi: runtimeAbi.vault, functionName: 'pendingOwner' }), undefined),
      readContract(wagmiConfig, { address: markets(), abi: runtimeAbi.markets, functionName: 'vault' }),
    ]);
    return { markets: bound, owner, pendingOwner, marketsVault };
  },
};

/** The latest block's timestamp (unix seconds): the clock the contracts use. */
export async function latestBlockTime(): Promise<number> {
  const b = await getBlock(wagmiConfig, { blockTag: 'latest' });
  return Number(b.timestamp);
}
