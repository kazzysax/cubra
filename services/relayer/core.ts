// The relayer's work, independent of HTTP: gas top-ups in batches, payouts (with USDC unwrap finalization) and
// round closing. It can't act for anyone: profiles send their own transactions (docs/PHASE2.md §1); the relayer
// only sends test BNB, calls payOut (anyone may) and closes rounds (anyone may).
//
// Privacy: nothing here logs an address, an IP or a request. Logs carry counts and transaction hashes of the
// relayer's own round-closing transactions only. The per-address daily counters live in memory and are cleared
// at 00:00 UTC; they are never written anywhere.
import { randomInt } from 'node:crypto';
import { getAddress, isAddress, parseEventLogs, type Address, type Hex, type PublicClient } from 'viem';
import type { ZamaSDK } from '@zama-fhe/sdk';
import { cTokenAbi, vaultAbi } from '../lib/abi.ts';
import { closeClosableRounds, vaultHasRounds, withdrawalRound } from '../lib/rounds.ts';
import { reason, send, sleep, type Logger, type Sender } from '../lib/tx.ts';
import type { RelayerConfig } from './config.ts';

/** An error with an HTTP status, safe to show to the caller (never contains an address or a key). */
export class RelayerError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** One transaction at a time from the relayer's key (nonces), across top-ups, payouts and closes. */
class Serial {
  private tail: Promise<unknown> = Promise.resolve();
  run<T>(f: () => Promise<T>): Promise<T> {
    const p = this.tail.then(f, f);
    this.tail = p.catch(() => undefined);
    return p;
  }
}

const utcDay = () => Math.floor(Date.now() / 86_400_000);

/** Error text for the log with every address blanked out, in case an RPC error message echoes one. */
const scrub = (m: string) => m.replace(/0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/g, '0x…');

function shuffle<T>(a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1); // crypto randomness: the order must not be guessable
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export interface RelayerDeps {
  sender: Sender;
  config: RelayerConfig;
  vault: Address;
  cUSDC: Address;
  /** Addresses that must never get gas (contracts, the relayer itself). */
  refuse: Address[];
  /** For USDC payouts: Zama SDK with no signer (public decryption needs none). */
  sdk: () => Promise<ZamaSDK>;
  log: Logger;
}

export type GasResult = { status: 'queued'; nextBatchInSeconds: number } | { status: 'enough' };
export type PayoutResult = { status: 'paid'; toUSDC: boolean; payoutTx: Hex; finalizeTx?: Hex; unwrapPending?: boolean };

export class Relayer {
  private serial = new Serial();
  private day = utcDay();
  private queue = new Set<Address>();
  private topUps = new Map<Address, { n: number; wei: bigint }>();
  private sentToday = 0n;
  private payoutsToday = 0;
  private payoutsPerRound = new Map<bigint, number>();
  private pendingUnwraps = new Map<Hex, Hex>(); // requestId -> amount handle (no address kept)
  private nextBatchAt = 0;
  private timers: NodeJS.Timeout[] = [];
  private stopped = false;
  private busy = { batch: false, tick: false };
  stats = { batches: 0, topUps: 0, payouts: 0, unwrapsFinalized: 0, roundsClosed: 0 };

  constructor(private d: RelayerDeps) {}

  private get pc(): PublicClient {
    return this.d.sender.publicClient;
  }

  private roll() {
    const today = utcDay();
    if (today === this.day) return;
    this.day = today;
    this.topUps.clear();
    this.sentToday = 0n;
    this.payoutsToday = 0;
    this.payoutsPerRound.clear();
  }

  private address(v: unknown, what: string): Address {
    if (typeof v !== 'string' || !isAddress(v, { strict: false })) throw new RelayerError(400, `${what} must be an address`);
    const a = getAddress(v);
    if (/^0x0{40}$/i.test(a)) throw new RelayerError(400, `${what} must not be the zero address`);
    return a;
  }

  // ---------------------------------------------------------------- gas

  /** POST /gas: queue a top-up for the next batch (or say the balance is enough already). */
  async requestGas(body: unknown): Promise<GasResult> {
    this.roll();
    const a = this.address((body as any)?.address, 'address');
    if (this.d.refuse.some((r) => r.toLowerCase() === a.toLowerCase())) throw new RelayerError(400, 'this address is not topped up');
    const code = await this.pc.getCode({ address: a });
    if (code && code !== '0x') throw new RelayerError(400, 'only externally owned accounts are topped up');
    const nextBatchInSeconds = Math.max(0, Math.ceil((this.nextBatchAt - Date.now()) / 1000));
    if (this.queue.has(a)) return { status: 'queued', nextBatchInSeconds };
    const used = this.topUps.get(a);
    if (used && used.n >= this.d.config.maxTopUpsPerAddressPerDay)
      throw new RelayerError(429, 'daily top-up limit reached for this address; try again after 00:00 UTC');
    if (used && used.wei >= this.d.config.maxWeiPerAddressPerDay)
      throw new RelayerError(429, 'daily top-up limit reached for this address; try again after 00:00 UTC');
    if (this.sentToday >= this.d.config.maxWeiPerDay) throw new RelayerError(503, 'the relayer has reached its daily gas budget; try again after 00:00 UTC');
    if (this.queue.size >= this.d.config.maxQueue) throw new RelayerError(503, 'the relayer is busy; try again in a few minutes');
    const bal = await this.pc.getBalance({ address: a });
    if (bal >= (await this.levels()).threshold) return { status: 'enough' };
    this.queue.add(a);
    return { status: 'queued', nextBatchInSeconds };
  }

  /** Sends the queued top-ups in a random order. Balances are read again at send time. */
  async runBatch(): Promise<{ sent: number; skipped: number }> {
    if (this.busy.batch) return { sent: 0, skipped: 0 };
    this.busy.batch = true;
    try {
      this.roll();
      const batch = shuffle([...this.queue]);
      this.queue.clear();
      let sent = 0;
      let skipped = 0;
      const c = this.d.config;
      const hashes: Hex[] = [];
      const lv = batch.length ? await this.levels() : { threshold: c.thresholdWei, target: c.targetWei };
      await this.serial.run(async () => {
        for (const a of batch) {
          const bal = await this.pc.getBalance({ address: a });
          const used = this.topUps.get(a) ?? { n: 0, wei: 0n };
          let amount = lv.target - bal;
          if (amount > c.maxWeiPerAddressPerDay - used.wei) amount = c.maxWeiPerAddressPerDay - used.wei;
          if (amount > c.maxWeiPerDay - this.sentToday) amount = c.maxWeiPerDay - this.sentToday;
          if (bal >= lv.threshold || amount <= 0n || used.n >= c.maxTopUpsPerAddressPerDay) {
            skipped++;
            continue;
          }
          try {
            const hash = await this.d.sender.walletClient.sendTransaction({
              account: this.d.sender.account,
              chain: this.d.sender.walletClient.chain,
              to: a,
              value: amount,
            });
            hashes.push(hash);
            this.topUps.set(a, { n: used.n + 1, wei: used.wei + amount });
            this.sentToday += amount;
            sent++;
          } catch (e) {
            skipped++;
            this.d.log.warn(scrub(`a top-up failed: ${reason(e)}`)); // no address in the log
          }
        }
        // Wait for every top-up of the batch before the next relayer transaction.
        await Promise.all(hashes.map((hash) => this.pc.waitForTransactionReceipt({ hash }).catch(() => undefined)));
      });
      if (batch.length) {
        this.stats.batches++;
        this.stats.topUps += sent;
        this.d.log.info(`gas batch: ${sent} top-up(s) sent, ${skipped} skipped`);
      }
      return { sent, skipped };
    } finally {
      this.busy.batch = false;
    }
  }

  /**
   * Effective top-up levels: the configured threshold and target, but never below 2x (threshold) and 4x (target)
   * the upfront cost (gas limit x gas price) of the largest profile transaction at the current gas price, so a
   * topped-up profile can always send its next transaction. The per-address and daily caps still apply.
   */
  async levels(): Promise<{ threshold: bigint; target: bigint }> {
    const c = this.d.config;
    const upfront = (await this.pc.getGasPrice()) * c.profileTxGas;
    const max = (a: bigint, b: bigint) => (a > b ? a : b);
    return { threshold: max(c.thresholdWei, upfront * 2n), target: max(c.targetWei, upfront * 4n) };
  }

  // ---------------------------------------------------------------- payouts

  /** POST /payout: payOut(round, destination); for a USDC round also public-decrypt and finalize the unwrap. */
  async payout(body: unknown): Promise<PayoutResult> {
    this.roll();
    const raw = (body as any)?.round;
    if (!(typeof raw === 'number' || typeof raw === 'string') || !/^\d{1,18}$/.test(String(raw))) throw new RelayerError(400, 'round must be a round id');
    const round = BigInt(raw);
    const destination = this.address((body as any)?.destination, 'destination');
    if (destination.toLowerCase() === this.d.vault.toLowerCase()) throw new RelayerError(400, 'destination must not be the vault');
    if (!(await vaultHasRounds(this.pc, this.d.vault))) throw new RelayerError(501, 'this vault has no withdrawal rounds (Phase 1 vault)');
    let info = await withdrawalRound(this.pc, this.d.vault, round);
    if (info.openedAt === 0n) throw new RelayerError(404, 'no such withdrawal round');
    if (!info.closed && info.closable) {
      await this.serial.run(() => closeClosableRounds(this.d.sender, this.d.vault, this.d.log, this.d.config.maxClosesPerTick));
      info = await withdrawalRound(this.pc, this.d.vault, round);
    }
    if (!info.closed) throw new RelayerError(409, 'this withdrawal round has not closed yet');
    const paid = await this.pc.readContract({ address: this.d.vault, abi: vaultAbi, functionName: 'hasBeenPaidOut', args: [round, destination] });
    if (paid) throw new RelayerError(409, 'this destination has already been paid out from this round');
    const perRound = this.payoutsPerRound.get(round) ?? 0;
    if (perRound >= info.slots + this.d.config.payoutSlackPerRound)
      throw new RelayerError(429, 'the relayer has paid out this round as often as it has slots; the destination can call payOut itself');
    if (this.payoutsToday >= this.d.config.maxPayoutsPerDay)
      throw new RelayerError(503, 'the relayer has reached its daily payout budget; try again after 00:00 UTC');
    this.payoutsPerRound.set(round, perRound + 1);
    this.payoutsToday++;

    const { hash, receipt } = await this.serial
      .run(() => send(this.d.sender, { address: this.d.vault, abi: vaultAbi, functionName: 'payOut', args: [round, destination] }))
      .catch((e) => {
        throw new RelayerError(502, `payOut failed: ${reason(e)}`);
      });
    this.stats.payouts++;
    if (!info.toUSDC) return { status: 'paid', toUSDC: false, payoutTx: hash };

    const req = parseEventLogs({ abi: cTokenAbi, logs: receipt.logs, eventName: 'UnwrapRequested' }).find(
      (l) => l.address.toLowerCase() === this.d.cUSDC.toLowerCase() && l.args.receiver.toLowerCase() === destination.toLowerCase(),
    );
    if (!req) throw new RelayerError(502, 'payOut did not request an unwrap (no UnwrapRequested from cUSDC)');
    const requestId = req.args.unwrapRequestId as Hex;
    this.pendingUnwraps.set(requestId, req.args.amount as Hex);
    try {
      const finalizeTx = await this.finalizeUnwrap(requestId);
      return { status: 'paid', toUSDC: true, payoutTx: hash, ...(finalizeTx ? { finalizeTx } : {}) };
    } catch (e) {
      this.d.log.warn(scrub(`unwrap finalization will be retried: ${reason(e)}`));
      return { status: 'paid', toUSDC: true, payoutTx: hash, unwrapPending: true };
    }
  }

  /**
   * Finalizes one unwrap: Zama public decryption of the burnt amount (cleartext + KMS proof), then
   * cUSDC.finalizeUnwrap(requestId, cleartext, proof). Returns undefined when nothing is left to do (already
   * finalized by someone, or a public 0: nothing to move).
   */
  async finalizeUnwrap(requestId: Hex): Promise<Hex | undefined> {
    const handle = this.pendingUnwraps.get(requestId);
    if (!handle) return undefined;
    const requester = await this.pc.readContract({ address: this.d.cUSDC, abi: cTokenAbi, functionName: 'unwrapRequester', args: [requestId] });
    if (/^0x0{40}$/i.test(requester)) {
      this.pendingUnwraps.delete(requestId); // finalized by someone else
      return undefined;
    }
    const sdk = await this.d.sdk();
    const r = await sdk.decryption.decryptPublicValuesWithProof([handle]);
    const clear = BigInt(r.clearValues[handle] as any);
    const { hash } = await this.serial.run(() =>
      send(this.d.sender, { address: this.d.cUSDC, abi: cTokenAbi, functionName: 'finalizeUnwrap', args: [requestId, clear, r.decryptionProof] }),
    );
    this.pendingUnwraps.delete(requestId);
    this.stats.unwrapsFinalized++;
    return hash;
  }

  // ---------------------------------------------------------------- rounds and retries

  /** Closes closable rounds and retries unfinished unwraps. */
  async tick(): Promise<void> {
    if (this.busy.tick) return;
    this.busy.tick = true;
    try {
      const r = await this.serial.run(() => closeClosableRounds(this.d.sender, this.d.vault, this.d.log, this.d.config.maxClosesPerTick));
      this.stats.roundsClosed += r.closed.length;
      for (const e of r.errors) this.d.log.warn(scrub(`closing a round failed: ${e.reason}`));
      for (const id of [...this.pendingUnwraps.keys()]) {
        try {
          await this.finalizeUnwrap(id);
        } catch (e) {
          this.d.log.debug(scrub(`unwrap still pending: ${reason(e)}`));
        }
      }
    } finally {
      this.busy.tick = false;
    }
  }

  /** Starts the batch and tick timers. */
  start() {
    const c = this.d.config;
    const scheduleBatch = () => {
      if (this.stopped) return;
      const ms = (c.batchSeconds + (c.batchJitterSeconds ? randomInt(c.batchJitterSeconds + 1) : 0)) * 1000;
      this.nextBatchAt = Date.now() + ms;
      this.timers.push(
        setTimeout(() => {
          void this.runBatch()
            .catch((e) => this.d.log.error(scrub(`gas batch failed: ${reason(e)}`)))
            .finally(scheduleBatch);
        }, ms),
      );
    };
    const scheduleTick = () => {
      if (this.stopped) return;
      this.timers.push(
        setTimeout(() => {
          void this.tick()
            .catch((e) => this.d.log.error(scrub(`tick failed: ${reason(e)}`)))
            .finally(scheduleTick);
        }, c.tickSeconds * 1000),
      );
    };
    scheduleBatch();
    scheduleTick();
  }

  /** Stops the timers; waits (bounded) for a running batch or tick to finish. */
  async stop(timeoutMs = 5000) {
    this.stopped = true;
    for (const t of this.timers) clearTimeout(t);
    const t0 = Date.now();
    while ((this.busy.batch || this.busy.tick) && Date.now() - t0 < timeoutMs) await sleep(100);
  }

  /** GET /health: counts only. */
  health() {
    return { ok: true, queued: this.queue.size, pendingUnwraps: this.pendingUnwraps.size, ...this.stats };
  }
}
