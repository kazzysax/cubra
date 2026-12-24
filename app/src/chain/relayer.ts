/**
 * The Phase 2 relayer (services/relayer, docs/PHASE2.md §4 and §7). It pays gas and sends payouts; it can't decrypt or
 * move anything on its own (payOut only ever pays the address it names). The protocol is ../profile/shared/
 * relayerProtocol.ts, a byte-for-byte copy of the services' file:
 * - every POST carries a small proof of work, from GET /pow for (route, subject);
 * - POST /gas {address, round: {kind, id}, pow}: the closed round the address takes part in (it shows that anyway);
 * - POST /payout {round, destination, signature?, pow}: a one-time address signs EIP-712 Payout(round, destination)
 *   with its own key (light work); any other destination does heavier work;
 * - POST /finalize {round, destination}: finishes a USDC payout's unwrap, whoever paid it out.
 * Requests carry no wallet address, no cookies and no credentials. Loaded only in Phase 2 (dynamic import).
 */
import { type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { ADDRESSES, CHAIN_ID } from '../config/mode';
import { RELAYER_URL } from '../config/phase';
import type { OnStage } from '../data/types';
import { payoutTypedData, solvePow, type PowChallenge, type PowRoute } from '../profile/shared/relayerProtocol';
import { chainRoundReads } from './rounds';

const UNREACHABLE = 'The Cubra relayer isn’t reachable right now. Nothing was sent; try again in a few minutes.';

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  if (!RELAYER_URL) throw new Error(UNREACHABLE);
  let res: Response;
  try {
    res = await fetch(`${RELAYER_URL}${path}`, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
    });
  } catch {
    throw new Error(UNREACHABLE);
  }
  const text = await res.text().catch(() => '');
  if (!res.ok) {
    let msg: string;
    try {
      msg = String((JSON.parse(text) as { error?: string }).error ?? '');
    } catch {
      msg = text.slice(0, 160);
    }
    throw new Error(msg ? `The relayer refused it: ${msg}` : `The relayer refused it (HTTP ${res.status}). Nothing was sent.`);
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    return {} as T;
  }
}

export type RoundRef = { kind: 'deposit' | 'withdrawal'; id: bigint };

/**
 * A fresh challenge for (route, subject), solved in this browser (a fraction of a second to a few seconds). The
 * round the request is about goes along (`kind`, `round`), so the relayer asks for the work needed for that round now.
 */
async function pow(route: PowRoute, subject: Address, round: RoundRef) {
  const c = await call<PowChallenge>('GET', `/pow?route=${route}&subject=${subject}&kind=${round.kind}&round=${round.id}`);
  return solvePow(c);
}

/** Ask for a gas top-up of `address`, which takes part in the closed round `round`. */
export async function requestGas(address: Address, round: RoundRef): Promise<void> {
  const p = await pow('gas', address, round);
  await call('POST', '/gas', { address, round: { kind: round.kind, id: round.id.toString() }, pow: p });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Ask the relayer to pay `destination` out of a closed withdrawal round, then wait until the vault shows it paid.
 * `key`: the destination's own key (a one-time address), to sign the request; without it, heavier work.
 */
export async function relayerPayOut(round: bigint, destination: Address, key: Hex | undefined, on: OnStage): Promise<void> {
  // payOut reverts the second time (CubraVaultAlreadyPaid): check first.
  if (await chainRoundReads.hasBeenPaidOut(round, destination).catch(() => false)) return on('done');
  on('relayer');
  let signature: Hex | undefined;
  if (key) {
    if (!ADDRESSES.vault) throw new Error('No vault address yet.');
    signature = await privateKeyToAccount(key).signTypedData(payoutTypedData(CHAIN_ID, ADDRESSES.vault, round, destination));
  }
  const p = await pow(signature ? 'payout' : 'payout-open', destination, { kind: 'withdrawal', id: round });
  await call('POST', '/payout', { round: round.toString(), destination, ...(signature ? { signature } : {}), pow: p });
  on('confirming');
  // The vault's own view is the truth.
  const end = Date.now() + 10 * 60_000;
  while (Date.now() < end) {
    if (await chainRoundReads.hasBeenPaidOut(round, destination).catch(() => false)) return on('done');
    await sleep(3000);
  }
  throw new Error('The relayer took the payout but it isn’t on-chain yet. It will show here once it lands.');
}

/** P2-M-05: the relayer finishes a USDC payout's unwrap (public proof, then finalize), from chain state alone. */
export async function relayerFinalize(round: bigint, destination: Address, on: OnStage): Promise<void> {
  on('relayer');
  await call('POST', '/finalize', { round: round.toString(), destination });
  on('done');
}
