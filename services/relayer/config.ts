// Relayer settings by chain id, each overridable by an env var (amounts in BNB as decimal strings).
import { formatEther, parseEther } from 'viem';

export interface RelayerConfig {
  chainId: number;
  /** Top up an address whose balance is below this... */
  thresholdWei: bigint;
  /** ...to this balance. */
  targetWei: bigint;
  /** Gas of the largest profile transaction (a full-round claimDepositRound is ~10.7M on the mock, CHANGES.md).
   * Threshold and target never go below what that costs upfront at the current gas price (see Relayer.levels). */
  profileTxGas: bigint;
  /** Most top-ups per address per UTC day. */
  maxTopUpsPerAddressPerDay: number;
  /** Most BNB sent to one address per UTC day. */
  maxWeiPerAddressPerDay: bigint;
  /** Most BNB sent in top-ups per UTC day, all addresses together. */
  maxWeiPerDay: bigint;
  /** Seconds between top-up batches, plus a random 0..batchJitterSeconds. */
  batchSeconds: number;
  batchJitterSeconds: number;
  /** Most addresses waiting for the next batch. */
  maxQueue: number;
  /** Seconds between checks for closable rounds and unfinished USDC unwraps. */
  tickSeconds: number;
  /** Most payOut transactions per UTC day; per round, at most payoutRoundFactor x maxRoundSize (P2-M-04 recheck:
   * high enough that strangers can't use up a round's payouts before its real destinations). */
  maxPayoutsPerDay: number;
  payoutRoundFactor: number;
  /** Most round-closing transactions per tick. */
  maxClosesPerTick: number;
  /** Proof-of-work difficulty (leading zero bits, ~2^bits hashes) per route (lib/relayerProtocol.ts). */
  powBitsGas: number;
  powBitsPayout: number;
  powBitsPayoutOpen: number;
  /** Seconds a GET /pow challenge stays valid. */
  powTtlSeconds: number;
  /** /gas names a closed round. An address the vault shows in that round (claimed it, has a withdrawal slot or was
   * paid from it) is not counted per round (P2-R-02: claims are exempt). Any other address (a new profile before
   * its first claim) counts toward unverifiedGasRoundFactor x maxRoundSize per round per UTC day, and its proof of
   * work is unverifiedGasExtraBits harder. */
  unverifiedGasRoundFactor: number;
  unverifiedGasExtraBits: number;
  /** Proof of work gets powScaleBits harder per step: for payouts, each doubling of a round's payouts past its slots;
   * for both, at 50%, 75% and 90% of the day's budget. */
  powScaleBits: number;
  /** Payouts without the destination's signature: at most this many per hour (all rounds) and per round. */
  payoutOpenPerHour: number;
  payoutOpenPerRound: number;
  /** Most finalizeUnwrap transactions per UTC day (/finalize and the relayer's own retries). */
  maxFinalizesPerDay: number;
  /** Blocks of PaidOut logs the tick reads per pass to find unwraps left unfinalized (0 = never read logs). */
  finalizeScanBlocks: number;
  /** HTTP listen port and host. */
  listenPort: number;
  listenHost: string;
  /** Value of Access-Control-Allow-Origin ("*" or one origin). No credentials either way. */
  allowOrigin: string;
}

const DEFAULTS: Record<number, Omit<RelayerConfig, 'chainId'>> = {
  // Local Hardhat node: fast batches so demos and the e2e don't wait. Gas prices start at 1 gwei here, so an FHE
  // transaction's upfront cost (gas limit x max fee) is ~0.003 BNB: the threshold sits above that.
  31337: {
    thresholdWei: parseEther('0.01'),
    targetWei: parseEther('0.03'),
    profileTxGas: 12_000_000n,
    maxTopUpsPerAddressPerDay: 6,
    maxWeiPerAddressPerDay: parseEther('0.3'),
    maxWeiPerDay: parseEther('5'),
    batchSeconds: 3,
    batchJitterSeconds: 2,
    maxQueue: 500,
    tickSeconds: 2,
    maxPayoutsPerDay: 1000,
    payoutRoundFactor: 2,
    maxClosesPerTick: 3,
    // Light work locally (the e2e solves dozens); testnet values below are the real ones.
    powBitsGas: 8,
    powBitsPayout: 6,
    powBitsPayoutOpen: 10,
    powTtlSeconds: 300,
    unverifiedGasRoundFactor: 2,
    unverifiedGasExtraBits: 2,
    powScaleBits: 2,
    payoutOpenPerHour: 100,
    payoutOpenPerRound: 4,
    maxFinalizesPerDay: 1000,
    finalizeScanBlocks: 2000,
    listenPort: 8590,
    listenHost: '127.0.0.1',
    allowOrigin: '*',
  },
  // BSC testnet: batches every few minutes (timing links less); a hot key with test BNB only.
  97: {
    // 0.005 tBNB is the brief's example; at 0.1 gwei that is ~50M gas, at 1 gwei less than one full-round claim,
    // which is why the gas-price floor (profileTxGas) applies on top. Confirm prices on testnet.
    thresholdWei: parseEther('0.002'),
    targetWei: parseEther('0.005'),
    profileTxGas: 12_000_000n,
    // 6 top-ups of ~4 full claims each: a profile can claim its backlog of rounds in a day (P2-R-02).
    maxTopUpsPerAddressPerDay: 6,
    maxWeiPerAddressPerDay: parseEther('0.1'),
    maxWeiPerDay: parseEther('0.5'),
    batchSeconds: 180,
    batchJitterSeconds: 60,
    maxQueue: 500,
    tickSeconds: 30,
    maxPayoutsPerDay: 200,
    payoutRoundFactor: 2,
    maxClosesPerTick: 3,
    // solvePow measured ~70-90k keccak/s in Node (Dec 23; a browser is in the same range, slower phones less):
    // 16 bits ~1 s for a top-up, 12 bits ~0.05 s for a signed payout, 20 bits ~15 s for an unsigned one.
    powBitsGas: 16,
    powBitsPayout: 12,
    powBitsPayoutOpen: 20,
    powTtlSeconds: 300,
    unverifiedGasRoundFactor: 2,
    unverifiedGasExtraBits: 2,
    powScaleBits: 2,
    payoutOpenPerHour: 10,
    payoutOpenPerRound: 2,
    maxFinalizesPerDay: 400,
    finalizeScanBlocks: 1000,
    listenPort: 8590,
    listenHost: '127.0.0.1',
    allowOrigin: '*',
  },
};

const ENV: Record<string, [keyof RelayerConfig, 'wei' | 'int' | 'str']> = {
  CUBRA_RELAYER_THRESHOLD_BNB: ['thresholdWei', 'wei'],
  CUBRA_RELAYER_TARGET_BNB: ['targetWei', 'wei'],
  CUBRA_RELAYER_MAX_TOPUPS_PER_ADDRESS: ['maxTopUpsPerAddressPerDay', 'int'],
  CUBRA_RELAYER_MAX_BNB_PER_ADDRESS: ['maxWeiPerAddressPerDay', 'wei'],
  CUBRA_RELAYER_MAX_BNB_PER_DAY: ['maxWeiPerDay', 'wei'],
  CUBRA_RELAYER_BATCH_SECONDS: ['batchSeconds', 'int'],
  CUBRA_RELAYER_BATCH_JITTER_SECONDS: ['batchJitterSeconds', 'int'],
  CUBRA_RELAYER_MAX_QUEUE: ['maxQueue', 'int'],
  CUBRA_RELAYER_TICK_SECONDS: ['tickSeconds', 'int'],
  CUBRA_RELAYER_MAX_PAYOUTS_PER_DAY: ['maxPayoutsPerDay', 'int'],
  CUBRA_RELAYER_POW_BITS_GAS: ['powBitsGas', 'int'],
  CUBRA_RELAYER_POW_BITS_PAYOUT: ['powBitsPayout', 'int'],
  CUBRA_RELAYER_POW_BITS_PAYOUT_OPEN: ['powBitsPayoutOpen', 'int'],
  CUBRA_RELAYER_UNVERIFIED_GAS_ROUND_FACTOR: ['unverifiedGasRoundFactor', 'int'],
  CUBRA_RELAYER_PAYOUT_ROUND_FACTOR: ['payoutRoundFactor', 'int'],
  CUBRA_RELAYER_POW_SCALE_BITS: ['powScaleBits', 'int'],
  CUBRA_RELAYER_PAYOUT_OPEN_PER_HOUR: ['payoutOpenPerHour', 'int'],
  CUBRA_RELAYER_FINALIZE_SCAN_BLOCKS: ['finalizeScanBlocks', 'int'],
  CUBRA_RELAYER_LISTEN_PORT: ['listenPort', 'int'],
  CUBRA_RELAYER_LISTEN_HOST: ['listenHost', 'str'],
  CUBRA_RELAYER_ALLOW_ORIGIN: ['allowOrigin', 'str'],
};

export function relayerConfig(chainId: number, env: NodeJS.ProcessEnv = process.env, overrides: Partial<RelayerConfig> = {}): RelayerConfig {
  const base = DEFAULTS[chainId];
  if (!base) throw new Error(`No relayer defaults for chain ${chainId} (known: ${Object.keys(DEFAULTS).join(', ')})`);
  const c: RelayerConfig = { chainId, ...base };
  for (const [name, [field, kind]] of Object.entries(ENV)) {
    const v = env[name];
    if (v === undefined || v === '') continue;
    if (kind === 'wei') (c as any)[field] = parseEther(v);
    else if (kind === 'int') {
      const n = Number(v);
      if (!Number.isInteger(n) || n < 0) throw new Error(`${name} needs a whole number`);
      (c as any)[field] = n;
    } else (c as any)[field] = v;
  }
  Object.assign(c, overrides);
  if (c.targetWei <= c.thresholdWei) throw new Error('relayer target must be above the threshold');
  if (c.maxWeiPerAddressPerDay < c.targetWei) throw new Error('per-address daily cap must be at least one top-up');
  for (const b of [c.powBitsGas, c.powBitsPayout, c.powBitsPayoutOpen]) if (b > 32) throw new Error('proof-of-work bits must be at most 32');
  return c;
}

/** What GET /config shows: the public policy, no key, no counters. */
export function publicConfig(c: RelayerConfig) {
  return {
    chainId: c.chainId,
    gas: {
      thresholdBNB: formatEther(c.thresholdWei),
      targetBNB: formatEther(c.targetWei),
      floor: `at least 2x and 4x the upfront cost of a ${c.profileTxGas} gas transaction at the current gas price`,
      maxTopUpsPerAddressPerDay: c.maxTopUpsPerAddressPerDay,
      maxBNBPerAddressPerDay: formatEther(c.maxWeiPerAddressPerDay),
      batchEverySeconds: [c.batchSeconds, c.batchSeconds + c.batchJitterSeconds],
    },
    payouts: {
      maxPerDay: c.maxPayoutsPerDay,
      perRound: `at most ${c.payoutRoundFactor} x maxRoundSize; proof of work +${c.powScaleBits} bits per doubling of the round's payouts past its slots`,
      unsigned: { perHour: c.payoutOpenPerHour, perRound: c.payoutOpenPerRound },
      signature: 'EIP-712 Payout(uint256 round,address destination), domain Cubra v2 (chainId, vault), by the destination',
    },
    gasPerRound: `not counted for an address the vault shows in the named round; others: at most ${c.unverifiedGasRoundFactor} x maxRoundSize per round per UTC day, proof of work +${c.unverifiedGasExtraBits} bits`,
    powDailyScaling: `+${c.powScaleBits} bits each at 50%, 75% and 90% of the day's gas or payout budget; GET /pow?route&subject&round gives the bits needed now`,
    pow: {
      scheme: 'keccak256("cubra-pow-v1|" + challenge + "|" + route + "|" + lowercase(subject) + "|" + nonce) has `bits` leading zero bits',
      bits: { gas: c.powBitsGas, payout: c.powBitsPayout, 'payout-open': c.powBitsPayoutOpen },
      ttlSeconds: c.powTtlSeconds,
    },
    privacy: 'No IP addresses, request logs or cookies. Daily caps are counted in memory by address only and cleared at 00:00 UTC.',
  };
}
