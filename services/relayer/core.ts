// The relayer's work, independent of HTTP: gas top-ups in batches, payouts, USDC unwrap finalization and round
// closing. It can't act for anyone: profiles send their own transactions (docs/PHASE2.md §1); the relayer only
// sends test BNB, calls payOut (anyone may), finalizeUnwrap (anyone may) and closes rounds (anyone may).
//
// Abuse limits (P2-M-04): every /gas and /payout carries a one-time proof of work bound to its address; /gas names
// a closed round and each round gets at most slots x gasPerSlot top-ups a day; /payout is cheap only with the
// destination's EIP-712 signature, otherwise it needs heavier work and shares a small hourly budget. Rounds are
// closed by the tick only, under the close policy (P2-L-04), never because a payout was asked for.
//
// Privacy: nothing here logs an address, an IP or a request. Logs carry counts and transaction hashes of the
// relayer's own round-closing transactions only. The per-address and per-round counters live in memory and are
// cleared at 00:00 UTC; they are never written anywhere.
import { randomInt } from 'node:crypto';
import { getAddress, isAddress, parseAbiItem, type Address, type Hex, type PublicClient } from 'viem';
import type { ZamaSDK } from '@zama-fhe/sdk';
import { cTokenAbi, vaultAbi } from '../lib/abi.ts';
import { isPayoutSignedByDestination, type PowChallenge, type PowRoute } from '../lib/relayerProtocol.ts';
import { closeClosableRounds, depositRound, vaultHasRounds, withdrawalRound, type ClosePolicy, type RoundInfo } from '../lib/rounds.ts';
import { reason, send, sleep, type Logger, type Sender } from '../lib/tx.ts';
import type { RelayerConfig } from './config.ts';
import { RelayerError } from './errors.ts';
import { PowIssuer } from './pow.ts';

export { RelayerError };

const PAID_OUT = parseAbiItem('event PaidOut(uint256 indexed round, address indexed destination, bool toUSDC)');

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
  /** For USDC payouts: Zama SDK (public decryption needs no signer). */
  sdk: () => Promise<ZamaSDK>;
  log: Logger;
  /** When the tick closes rounds (lib/rounds.ts closePolicy). Default: as soon as closable. */
  closePolicy?: ClosePolicy;
}

export type GasResult = { status: 'queued'; nextBatchInSeconds: number } | { status: 'enough' };
export type PayoutResult = { status: 'paid'; toUSDC: boolean; payoutTx: Hex; finalizeTx?: Hex; unwrapPending?: boolean };
export type FinalizeResult = { status: 'finalized'; finalizeTx: Hex } | { status: 'already-finalized' };

export class Relayer {
  private serial = new Serial();
  private day = utcDay();
  private queue = new Set<Address>();
  private topUps = new Map<Address, { n: number; wei: bigint }>();
  private sentToday = 0n;
  private payoutsToday = 0;
  private payoutsPerRound = new Map<bigint, { all: number; open: number }>();
  private gasPerRound = new Map<string, number>(); // "deposit:3" -> top-ups today
  private openBucket: { tokens: number; at: number };
  private finalizesToday = 0;
  // USDC payouts whose unwrap is not finalized yet: "round:destination" (both public in PaidOut), memory only.
  // Rebuilt from chain state after a restart: the tick reads recent PaidOut logs and unwrapRequestOf.
  private pendingUnwraps = new Map<string, { round: bigint; destination: Address }>();
  private scanFrom?: bigint;
  readonly pow: PowIssuer;
  private nextBatchAt = 0;
  private timers: NodeJS.Timeout[] = [];
  private stopped = false;
  private busy = { batch: false, tick: false };
  stats = { batches: 0, topUps: 0, payouts: 0, unwrapsFinalized: 0, roundsClosed: 0 };

  constructor(private d: RelayerDeps) {
    const c = d.config;
    this.pow = new PowIssuer({ gas: c.powBitsGas, payout: c.powBitsPayout, 'payout-open': c.powBitsPayoutOpen }, c.powTtlSeconds);
    this.openBucket = { tokens: c.payoutOpenPerHour, at: Date.now() };
  }

  /**
   * GET /pow?route=…&subject=…[&kind=deposit|withdrawal][&round=<id>]: a challenge at the difficulty the request
   * needs now (requiredBits). Without a round, /gas gets the unverified difficulty and /payout the round-free one.
   */
  async challenge(route: unknown, subject: unknown, kind?: unknown, round?: unknown): Promise<PowChallenge> {
    const r = this.pow.route(route);
    const a = this.address(subject, 'subject');
    const id = round === undefined || round === null || round === '' ? undefined : this.roundId(round);
    const k = kind === 'withdrawal' ? 'withdrawal' : 'deposit';
    return this.pow.issue(r, a, await this.requiredBits(r, a, id === undefined ? undefined : { kind: r === 'gas' ? k : 'withdrawal', id }));
  }

  private maxRound?: number;
  private async maxRoundSize(): Promise<number> {
    this.maxRound ??= Number(await this.pc.readContract({ address: this.d.vault, abi: vaultAbi, functionName: 'maxRoundSize' }));
    return this.maxRound;
  }

  /** +powScaleBits at 50%, 75% and 90% of a daily budget. */
  private dailySteps(used: number): number {
    return (used >= 0.5 ? 1 : 0) + (used >= 0.75 ? 1 : 0) + (used >= 0.9 ? 1 : 0);
  }

  /**
   * Whether the vault shows `a` in the named round: claimed the deposit round; has a slot in, or was paid from, the
   * withdrawal round. All public views (DepositRoundClaimed, WithdrawalRequested, PaidOut are public anyway).
   */
  private async inRound(a: Address, round: { kind: 'deposit' | 'withdrawal'; id: bigint }): Promise<boolean> {
    const v = this.d.vault;
    if (round.kind === 'deposit') return (await this.pc.readContract({ address: v, abi: vaultAbi, functionName: 'hasClaimedDepositRound', args: [round.id, a] })) as boolean;
    const [slot] = (await this.pc.readContract({ address: v, abi: vaultAbi, functionName: 'withdrawalSlotOf', args: [round.id, a] })) as readonly [boolean, boolean];
    return slot || ((await this.pc.readContract({ address: v, abi: vaultAbi, functionName: 'hasBeenPaidOut', args: [round.id, a] })) as boolean);
  }

  /** Proof-of-work bits a request needs right now (P2-M-04 recheck: work grows with use, nobody is counted out). */
  async requiredBits(route: PowRoute, a: Address, round?: { kind: 'deposit' | 'withdrawal'; id: bigint }): Promise<number> {
    const c = this.d.config;
    let bits = this.pow.bits[route];
    if (route === 'gas') {
      bits += this.dailySteps(Number((this.sentToday * 1000n) / (c.maxWeiPerDay || 1n)) / 1000) * c.powScaleBits;
      if (!round || !(await this.inRound(a, round).catch(() => false))) bits += c.unverifiedGasExtraBits;
    } else {
      bits += this.dailySteps(this.payoutsToday / Math.max(1, c.maxPayoutsPerDay)) * c.powScaleBits;
      if (round) {
        const done = this.payoutsPerRound.get(round.id)?.all ?? 0;
        const slots = Math.max(1, (await withdrawalRound(this.pc, this.d.vault, round.id).catch(() => undefined))?.liveSlots ?? 1);
        let steps = 0;
        for (let x = slots; done >= x; x *= 2) steps++;
        bits += steps * c.powScaleBits;
      }
    }
    return Math.min(bits, 32);
  }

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
    this.gasPerRound.clear(); // unverified top-ups per round
    this.finalizesToday = 0;
  }

  private roundId(v: unknown, what = 'round'): bigint {
    if (!(typeof v === 'number' || typeof v === 'string' || typeof v === 'bigint') || !/^\d{1,18}$/.test(String(v))) throw new RelayerError(400, `${what} must be a round id`);
    return BigInt(v);
  }

  private address(v: unknown, what: string): Address {
    if (typeof v !== 'string' || !isAddress(v, { strict: false })) throw new RelayerError(400, `${what} must be an address`);
    const a = getAddress(v);
    if (/^0x0{40}$/i.test(a)) throw new RelayerError(400, `${what} must not be the zero address`);
    return a;
  }

  // ---------------------------------------------------------------- gas

  /**
   * POST /gas {address, round: {kind: "deposit" | "withdrawal", id}, pow}: queue a top-up for the next batch (or
   * say the balance is enough already). The round is the one the address belongs to (a profile: the deposit round
   * it claims from; a one-time address: the withdrawal round that pays it), which it shows publicly anyway when it
   * claims or is paid. It must be closed. An address the vault shows in that round is not counted per round
   * (claims are exempt: P2-R-02); others (a new profile's first claim) share unverifiedGasRoundFactor x maxRoundSize
   * a day per round and need harder work. Work also grows as the day's budget is used (P2-M-04 recheck).
   */
  async requestGas(body: unknown): Promise<GasResult> {
    this.roll();
    const b = body as any;
    const a = this.address(b?.address, 'address');
    if (this.d.refuse.some((r) => r.toLowerCase() === a.toLowerCase())) throw new RelayerError(400, 'this address is not topped up');
    const nextBatchInSeconds = Math.max(0, Math.ceil((this.nextBatchAt - Date.now()) / 1000));
    if (this.queue.has(a)) return { status: 'queued', nextBatchInSeconds };
    const kind = b?.round?.kind;
    if (kind !== 'deposit' && kind !== 'withdrawal')
      throw new RelayerError(400, 'round must be {"kind": "deposit" | "withdrawal", "id": <round id>}: the closed round this address takes part in');
    const id = this.roundId(b?.round?.id, 'round.id');
    const verified = await this.inRound(a, { kind, id }).catch(() => false);
    this.pow.verify(b?.pow, 'gas', a, await this.requiredBits('gas', a, { kind, id }));
    const code = await this.pc.getCode({ address: a });
    if (code && code !== '0x') throw new RelayerError(400, 'only externally owned accounts are topped up');
    if (!(await vaultHasRounds(this.pc, this.d.vault))) throw new RelayerError(501, 'this vault has no rounds (Phase 1 vault)');
    const info: RoundInfo = kind === 'deposit' ? await depositRound(this.pc, this.d.vault, id) : await withdrawalRound(this.pc, this.d.vault, id);
    if (info.openedAt === 0n) throw new RelayerError(404, `no such ${kind} round`);
    if (!info.closed) throw new RelayerError(409, `this ${kind} round has not closed yet; gas is sent once it has`);
    const rk = `${kind}:${id}`;
    if (!verified && (this.gasPerRound.get(rk) ?? 0) >= this.d.config.unverifiedGasRoundFactor * (await this.maxRoundSize()))
      throw new RelayerError(429, "this round has had all its top-ups for addresses that haven't claimed it yet today; try again after 00:00 UTC");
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
    if (!verified) this.gasPerRound.set(rk, (this.gasPerRound.get(rk) ?? 0) + 1);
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

  /**
   * POST /payout {round, destination, signature?, pow}: payOut(round, destination) once the round has closed (the
   * relayer never closes a round for a payout: P2-L-04); for a USDC round also public-decrypt and finalize the
   * unwrap. `signature`: the destination's EIP-712 Payout(round, destination) (lib/relayerProtocol.ts), with a
   * light proof of work (route "payout"). Without it: heavier work (route "payout-open"), an hourly budget for all
   * unsigned payouts and a small one per round.
   */
  async payout(body: unknown): Promise<PayoutResult> {
    this.roll();
    const b = body as any;
    const round = this.roundId(b?.round);
    const destination = this.address(b?.destination, 'destination');
    if (destination.toLowerCase() === this.d.vault.toLowerCase()) throw new RelayerError(400, 'destination must not be the vault');
    const c = this.d.config;
    let signed = false;
    if (b?.signature !== undefined) {
      const chainId = this.d.sender.publicClient.chain?.id ?? c.chainId;
      if (typeof b.signature !== 'string' || !(await isPayoutSignedByDestination(b.signature as Hex, { chainId, vault: this.d.vault, round, destination })))
        throw new RelayerError(403, "signature is not the destination's EIP-712 Payout(round, destination) signature for this vault");
      signed = true;
    }
    const route = signed ? 'payout' : 'payout-open';
    this.pow.verify(b?.pow, route, destination, await this.requiredBits(route, destination, { kind: 'withdrawal', id: round }));
    if (!(await vaultHasRounds(this.pc, this.d.vault))) throw new RelayerError(501, 'this vault has no withdrawal rounds (Phase 1 vault)');
    const info = await withdrawalRound(this.pc, this.d.vault, round);
    if (info.openedAt === 0n) throw new RelayerError(404, 'no such withdrawal round');
    if (!info.closed) throw new RelayerError(409, 'this withdrawal round has not closed yet');
    const paid = await this.pc.readContract({ address: this.d.vault, abi: vaultAbi, functionName: 'hasBeenPaidOut', args: [round, destination] });
    if (paid) throw new RelayerError(409, 'this destination has already been paid out from this round');
    const per = this.payoutsPerRound.get(round) ?? { all: 0, open: 0 };
    if (per.all >= c.payoutRoundFactor * (await this.maxRoundSize()))
      throw new RelayerError(429, 'the relayer has paid out this round as often as it pays any round; the destination can call payOut itself');
    if (this.payoutsToday >= c.maxPayoutsPerDay) throw new RelayerError(503, 'the relayer has reached its daily payout budget; try again after 00:00 UTC');
    if (!signed) {
      if (per.open >= c.payoutOpenPerRound)
        throw new RelayerError(429, "unsigned payouts for this round are used up; sign with the destination's key, or call payOut yourself");
      const now = Date.now();
      this.openBucket.tokens = Math.min(c.payoutOpenPerHour, this.openBucket.tokens + ((now - this.openBucket.at) / 3_600_000) * c.payoutOpenPerHour);
      this.openBucket.at = now;
      if (this.openBucket.tokens < 1) throw new RelayerError(429, "too many unsigned payouts right now; sign with the destination's key, or try again later");
      this.openBucket.tokens -= 1;
    }
    this.payoutsPerRound.set(round, { all: per.all + 1, open: per.open + (signed ? 0 : 1) });
    this.payoutsToday++;

    const { hash } = await this.serial
      .run(() => send(this.d.sender, { address: this.d.vault, abi: vaultAbi, functionName: 'payOut', args: [round, destination] }))
      .catch((e) => {
        throw new RelayerError(502, `payOut failed: ${reason(e)}`);
      });
    this.stats.payouts++;
    if (!info.toUSDC) return { status: 'paid', toUSDC: false, payoutTx: hash };
    this.pendingUnwraps.set(`${round}:${destination.toLowerCase()}`, { round, destination });
    try {
      const r = await this.finalizeUnwrap(round, destination);
      return { status: 'paid', toUSDC: true, payoutTx: hash, ...(r.status === 'finalized' ? { finalizeTx: r.finalizeTx } : {}) };
    } catch (e) {
      this.d.log.warn(scrub(`unwrap finalization will be retried: ${reason(e)}`));
      return { status: 'paid', toUSDC: true, payoutTx: hash, unwrapPending: true };
    }
  }

  /**
   * POST /finalize {round, destination}: finishes the USDC unwrap of payOut(round, destination), whoever called
   * payOut (P2-M-04, P2-M-05). Everything comes from chain state: vault.unwrapRequestOf(round, destination) is the
   * request id, cUSDC.unwrapAmount(id) the handle to public-decrypt. No proof of work: it only does anything for a
   * real, unfinished unwrap, and each can be finalized once.
   */
  async finalize(body: unknown): Promise<FinalizeResult> {
    this.roll();
    const b = body as any;
    const round = this.roundId(b?.round);
    const destination = this.address(b?.destination, 'destination');
    if (!(await vaultHasRounds(this.pc, this.d.vault))) throw new RelayerError(501, 'this vault has no withdrawal rounds (Phase 1 vault)');
    return this.finalizeUnwrap(round, destination);
  }

  /**
   * Zama public decryption of the burnt amount (cleartext + KMS proof), then cUSDC.finalizeUnwrap(id, cleartext,
   * proof). 'already-finalized' when someone else finished it.
   */
  async finalizeUnwrap(round: bigint, destination: Address): Promise<FinalizeResult> {
    const key = `${round}:${destination.toLowerCase()}`;
    const id = (await this.pc.readContract({ address: this.d.vault, abi: vaultAbi, functionName: 'unwrapRequestOf', args: [round, destination] })) as Hex;
    if (/^0x0{64}$/i.test(id)) {
      this.pendingUnwraps.delete(key);
      throw new RelayerError(409, 'no USDC payout to finalize for this round and destination (not paid out, or a cUSDC round)');
    }
    const requester = await this.pc.readContract({ address: this.d.cUSDC, abi: cTokenAbi, functionName: 'unwrapRequester', args: [id] });
    if (/^0x0{40}$/i.test(requester)) {
      this.pendingUnwraps.delete(key);
      return { status: 'already-finalized' };
    }
    if (this.finalizesToday >= this.d.config.maxFinalizesPerDay)
      throw new RelayerError(503, 'the relayer has reached its daily finalization budget; anyone can call cUSDC.finalizeUnwrap');
    const handle = (await this.pc.readContract({ address: this.d.cUSDC, abi: cTokenAbi, functionName: 'unwrapAmount', args: [id] })) as Hex;
    const sdk = await this.d.sdk();
    const r = await sdk.decryption.decryptPublicValuesWithProof([handle]);
    const clear = BigInt(r.clearValues[handle] as any);
    this.finalizesToday++;
    const { hash } = await this.serial
      .run(() => send(this.d.sender, { address: this.d.cUSDC, abi: cTokenAbi, functionName: 'finalizeUnwrap', args: [id, clear, r.decryptionProof] }))
      .catch((e) => {
        throw new RelayerError(502, `finalizeUnwrap failed: ${reason(e)}`);
      });
    this.pendingUnwraps.delete(key);
    this.stats.unwrapsFinalized++;
    return { status: 'finalized', finalizeTx: hash };
  }

  /**
   * Finds USDC payouts left unfinalized, whoever called payOut: reads PaidOut(toUSDC) logs of the vault, at most
   * finalizeScanBlocks per pass, starting finalizeScanBlocks before the head at startup. An RPC without logs just
   * leaves this to /finalize.
   */
  private async scanPaidOut(): Promise<void> {
    const n = BigInt(this.d.config.finalizeScanBlocks);
    if (n === 0n) return;
    const head = await this.pc.getBlockNumber({ cacheTime: 0 });
    const from = this.scanFrom ?? (head > n ? head - n : 0n);
    if (from > head) return;
    const to = from + n - 1n < head ? from + n - 1n : head;
    const logs = await this.pc.getLogs({ address: this.d.vault, event: PAID_OUT, fromBlock: from, toBlock: to });
    for (const l of logs)
      if (l.args.toUSDC && l.args.round !== undefined && l.args.destination)
        this.pendingUnwraps.set(`${l.args.round}:${l.args.destination.toLowerCase()}`, { round: l.args.round, destination: l.args.destination });
    this.scanFrom = to + 1n;
  }

  // ---------------------------------------------------------------- rounds and retries

  /** Closes rounds under the close policy, finds unfinished USDC unwraps and finalizes them. */
  async tick(): Promise<void> {
    if (this.busy.tick) return;
    this.busy.tick = true;
    try {
      this.roll();
      const r = await this.serial.run(() =>
        closeClosableRounds(this.d.sender, this.d.vault, this.d.log, this.d.config.maxClosesPerTick, this.d.closePolicy),
      );
      this.stats.roundsClosed += r.closed.length;
      for (const e of r.errors) this.d.log.warn(scrub(`closing a round failed: ${e.reason}`));
      if (await vaultHasRounds(this.pc, this.d.vault))
        await this.scanPaidOut().catch((e) => this.d.log.debug(scrub(`reading PaidOut logs failed (only /finalize then): ${reason(e)}`)));
      for (const { round, destination } of [...this.pendingUnwraps.values()]) {
        try {
          await this.finalizeUnwrap(round, destination);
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
