// Phase 2 rounds (ICubraVaultRounds, docs/interfaces/CHANGES.md Dec 23): public round state from views only (no
// logs, so this works on the public BSC testnet RPC), and closing of closable rounds, which anyone may do. Used by
// the keeper and the relayer. A Phase 1 vault (no rounds) is detected from its bytecode and simply skipped.
import type { Address, Hex, PublicClient } from 'viem';
import { vaultAbi } from './abi.ts';
import { hasFunction, reason, send, type Logger, type Sender } from './tx.ts';

export interface RoundInfo {
  kind: 'deposit' | 'withdrawal';
  id: bigint;
  slots: number;
  openedAt: bigint;
  closed: boolean;
  closable: boolean;
  /** Withdrawal rounds only: payout mode (false = cUSDC, true = USDC). */
  toUSDC: boolean;
  /** Stuck: not closed and stuckTimeout passed since the first slot; refundDeposit / cancelWithdrawal work. */
  refundable: boolean;
}

export interface RoundParams {
  minRoundSize: bigint;
  maxRoundSize: bigint;
  roundWindow: bigint;
  stuckTimeout: bigint;
}

/**
 * When the keeper and the relayer close a closable round (P2-L-04). Closing at the first possible moment makes
 * rounds as small as minRoundSize; waiting for `targetSize` slots makes the anonymity set larger. `maxWaitSeconds`
 * after the first slot the round is closed anyway (if closable), well before stuckTimeout. targetSize 0 = close as
 * soon as closable (local default, so tests and demos don't wait). Anyone may still close a closable round
 * directly: this is only what our services do.
 */
export interface ClosePolicy {
  targetSize: number;
  maxWaitSeconds: number;
}

export function closePolicy(chainId: number, env: NodeJS.ProcessEnv = process.env): ClosePolicy {
  const base: ClosePolicy = chainId === 31337 ? { targetSize: 0, maxWaitSeconds: 0 } : { targetSize: 8, maxWaitSeconds: 6 * 3600 };
  const num = (name: string, def: number) => {
    const v = env[name];
    if (v === undefined || v === '') return def;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0) throw new Error(`${name} must be a whole number >= 0`);
    return n;
  };
  return { targetSize: num('CUBRA_ROUND_TARGET_SIZE', base.targetSize), maxWaitSeconds: num('CUBRA_ROUND_MAX_WAIT_SECONDS', base.maxWaitSeconds) };
}

/** Whether our services close round `r` now under `policy` (it must be closable in any case). */
export function shouldClose(r: RoundInfo, policy: ClosePolicy, now: bigint): boolean {
  if (!r.closable || r.closed) return false;
  if (policy.targetSize === 0 || r.slots >= policy.targetSize) return true;
  return now >= r.openedAt + BigInt(policy.maxWaitSeconds);
}

const cache = new Map<string, boolean>();
/** Whether the vault at `vault` has Phase 2 rounds (its code has closeDepositRound()). Cached per address. */
export async function vaultHasRounds(client: PublicClient, vault: Address): Promise<boolean> {
  const k = vault.toLowerCase();
  if (!cache.has(k)) cache.set(k, await hasFunction(client, vault, 'closeDepositRound()'));
  return cache.get(k)!;
}

const read = <T>(c: PublicClient, vault: Address, functionName: string, args: readonly unknown[] = []) =>
  c.readContract({ address: vault, abi: vaultAbi, functionName: functionName as any, args: args as any }) as Promise<T>;

export async function roundParams(c: PublicClient, vault: Address): Promise<RoundParams> {
  const [minRoundSize, maxRoundSize, roundWindow, stuckTimeout] = await Promise.all([
    read<bigint>(c, vault, 'minRoundSize'),
    read<bigint>(c, vault, 'maxRoundSize'),
    read<bigint>(c, vault, 'roundWindow'),
    read<bigint>(c, vault, 'stuckTimeout'),
  ]);
  return { minRoundSize, maxRoundSize, roundWindow, stuckTimeout };
}

export async function depositRound(c: PublicClient, vault: Address, id: bigint): Promise<RoundInfo> {
  const r = await read<{ slots: number; openedAt: bigint; closed: boolean; closable: boolean; refundable: boolean }>(c, vault, 'depositRound', [id]);
  return { kind: 'deposit', id, slots: Number(r.slots), openedAt: r.openedAt, closed: r.closed, closable: r.closable, toUSDC: false, refundable: r.refundable };
}

export async function withdrawalRound(c: PublicClient, vault: Address, id: bigint): Promise<RoundInfo> {
  const r = await read<{ slots: number; openedAt: bigint; closed: boolean; closable: boolean; toUSDC: boolean; refundable: boolean }>(
    c,
    vault,
    'withdrawalRound',
    [id],
  );
  return {
    kind: 'withdrawal',
    id,
    slots: Number(r.slots),
    openedAt: r.openedAt,
    closed: r.closed,
    closable: r.closable,
    toUSDC: r.toUSDC,
    refundable: r.refundable,
  };
}

/** The open rounds: the deposit round and one withdrawal round per mode, each only if open. */
export async function openRounds(c: PublicClient, vault: Address): Promise<RoundInfo[]> {
  const [dep, wc, wu] = await Promise.all([
    read<readonly [boolean, bigint]>(c, vault, 'currentDepositRound'),
    read<readonly [boolean, bigint]>(c, vault, 'currentWithdrawalRound', [false]),
    read<readonly [boolean, bigint]>(c, vault, 'currentWithdrawalRound', [true]),
  ]);
  const out: Promise<RoundInfo>[] = [];
  if (dep[0]) out.push(depositRound(c, vault, dep[1]));
  if (wc[0]) out.push(withdrawalRound(c, vault, wc[1]));
  if (wu[0]) out.push(withdrawalRound(c, vault, wu[1]));
  return Promise.all(out);
}

/** Every round ever opened, both kinds (for verify:acl and reports). */
export async function allRounds(c: PublicClient, vault: Address): Promise<RoundInfo[]> {
  const [nd, nw] = await Promise.all([read<bigint>(c, vault, 'depositRoundCount'), read<bigint>(c, vault, 'withdrawalRoundCount')]);
  const ids = (n: bigint) => Array.from({ length: Number(n) }, (_, i) => BigInt(i));
  const out: RoundInfo[] = [];
  for (const id of ids(nd)) out.push(await depositRound(c, vault, id));
  for (const id of ids(nw)) out.push(await withdrawalRound(c, vault, id));
  return out;
}

export const roundLabel = (r: RoundInfo) => (r.kind === 'deposit' ? `deposit round ${r.id}` : `${r.toUSDC ? 'USDC' : 'cUSDC'} withdrawal round ${r.id}`);

/**
 * Closes the open rounds the vault reports as closable (at least minRoundSize slots and roundWindow passed; full
 * rounds close by themselves) once `policy` says so (target size reached, or maxWaitSeconds since the first slot).
 * Simulated first, so a lost race costs no gas. Returns what it closed and the failures (never throws for one
 * round).
 */
export async function closeClosableRounds(
  s: Sender,
  vault: Address,
  log: Logger,
  budget = 3,
  policy: ClosePolicy = { targetSize: 0, maxWaitSeconds: 0 },
): Promise<{ closed: { round: RoundInfo; tx: Hex }[]; errors: { round: RoundInfo; reason: string }[] }> {
  const res = { closed: [] as { round: RoundInfo; tx: Hex }[], errors: [] as { round: RoundInfo; reason: string }[] };
  if (!(await vaultHasRounds(s.publicClient, vault))) return res;
  const rounds = await openRounds(s.publicClient, vault);
  if (!rounds.some((r) => r.closable)) return res;
  const now = (await s.publicClient.getBlock({ blockTag: 'latest' })).timestamp;
  for (const r of rounds) {
    if (!shouldClose(r, policy, now) || res.closed.length >= budget) continue;
    try {
      const { hash } = await send(s, {
        address: vault,
        abi: vaultAbi,
        functionName: r.kind === 'deposit' ? 'closeDepositRound' : 'closeWithdrawalRound',
        args: r.kind === 'deposit' ? [] : [r.toUSDC],
      });
      res.closed.push({ round: r, tx: hash });
      log.info(`closed ${roundLabel(r)} with ${r.slots} slots (tx ${hash})`);
    } catch (e) {
      const why = reason(e);
      // Someone else closed it between our read and our simulation: not an error.
      if (why.startsWith('CubraVaultRoundNotClosable')) log.debug(`${roundLabel(r)}: already closed by someone else`);
      else res.errors.push({ round: r, reason: why });
    }
  }
  return res;
}
