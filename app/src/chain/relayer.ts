/**
 * The Phase 2 relayer (services/relayer, docs/PHASE2.md §4): POST /gas {address} tops up a profile's or one-time
 * address's gas, POST /payout {round, destination} submits payOut (and, for USDC rounds, the unwrap's finalize).
 * It can't decrypt or move anything on its own: payOut only ever pays the address it names.
 * Requests carry no wallet address, no cookies and no credentials.
 */
import type { Address } from 'viem';
import { RELAYER_URL } from '../config/phase';
import type { OnStage } from '../data/types';
import { chainRoundReads } from './rounds';

const UNREACHABLE = 'The Cubra relayer isn’t reachable right now. Nothing was sent; try again in a few minutes.';

async function post(path: string, body: unknown): Promise<void> {
  if (!RELAYER_URL) throw new Error(UNREACHABLE);
  let res: Response;
  try {
    res = await fetch(`${RELAYER_URL}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
  } catch {
    throw new Error(UNREACHABLE);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    let msg: string;
    try {
      msg = String((JSON.parse(text) as { error?: string }).error ?? '');
    } catch {
      msg = text.slice(0, 160);
    }
    throw new Error(msg ? `The relayer refused it: ${msg}` : `The relayer refused it (HTTP ${res.status}). Nothing was sent.`);
  }
}

export const requestGas = (address: Address) => post('/gas', { address });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Ask the relayer to pay `destination` out of a closed withdrawal round, then wait until the vault shows it paid. */
export async function relayerPayOut(round: bigint, destination: Address, on: OnStage): Promise<void> {
  on('relayer');
  await post('/payout', { round: round.toString(), destination });
  on('confirming');
  // The relayer may batch; the vault's own view is the truth.
  const end = Date.now() + 10 * 60_000;
  while (Date.now() < end) {
    if (await chainRoundReads.hasBeenPaidOut(round, destination).catch(() => false)) return on('done');
    await sleep(3000);
  }
  throw new Error('The relayer took the payout but it isn’t on-chain yet. It will show here once it lands.');
}
