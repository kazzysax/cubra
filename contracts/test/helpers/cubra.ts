// Shared fixture and helpers for the Cubra tests: deploys the local stack (USDCMock -> CUSDCMock -> CubraVault ->
// CubraMarkets) on the in-process FHEVM mock and wraps the common flows (shield, deposit, bet, check, settle,
// claim, decrypt) so each test reads as the user story it checks.

import { network } from 'hardhat';
import {
  type Address,
  type Hex,
  type TransactionReceipt,
  encodeAbiParameters,
  getAddress,
  parseAbi,
  parseEventLogs,
  zeroAddress,
  zeroHash,
} from 'viem';

export const ONE = 1_000_000n; // 1 cUSDC (6 decimals)
export const HOUR = 3_600n;
export const DAY = 86_400n;
export const FRACTION_BITS = 20n;

export const State = {
  Open: 0,
  Voided: 1,
  AwaitingOutcome: 2,
  Proposed: 3,
  Challenged: 4,
  Resolved: 5,
  Settling: 6,
  Settled: 7,
} as const;

export const Kind = { Imported: 0, Community: 1 } as const;

export const ACL_ABI = parseAbi([
  'function isAllowed(bytes32 handle, address account) view returns (bool)',
  'function isAllowedForDecryption(bytes32 handle) view returns (bool)',
]);

export type Options = {
  feeBps?: number;
  harness?: boolean;
  creatorBond?: bigint;
  challengeBond?: bigint;
  challengeWindow?: bigint;
  creatorDeadline?: bigint;
  /** Phase 2 round parameters (defaults: the testnet values, 3 slots, 1 hour, stuck after 24 hours). */
  minRoundSize?: bigint;
  roundWindow?: bigint;
  stuckTimeout?: bigint;
  /** Deploy CubraVaultHarness (settable round size cap) instead of CubraVault. */
  vaultHarness?: boolean;
};

export async function createConnection() {
  const connection = await network.create();
  datePermitsByChainTime(connection);
  return connection;
}

/**
 * The plugin dates a decryption permit by the wall clock, but the permit is checked against block time, which
 * falls behind the wall clock after a fixture snapshot is restored (CleartextErrorStartTimestampInFuture), and
 * runs ahead of it after a time warp. Date every permit by whichever clock is behind.
 */
function datePermitsByChainTime({ fhevm, networkHelpers }: Awaited<ReturnType<typeof network.create>>) {
  const helpers = fhevm.helpers as unknown as Record<string, (args: object) => Promise<unknown>>;
  for (const method of ['decryptBool', 'decryptUint32', 'decryptUint64', 'decryptUint128', 'decryptAddress']) {
    const original = helpers[method].bind(helpers);
    helpers[method] = async (args: object) => {
      // The SDK refuses a start after the wall clock, the chain refuses one after block time: take the earlier.
      const startTimestamp = Math.min(await networkHelpers.time.latest(), Math.floor(Date.now() / 1000)) - 10;
      return original({ ...args, options: { validity: { startTimestamp, durationDays: 365 } } });
    };
  }
}

export type Connection = Awaited<ReturnType<typeof createConnection>>;

export async function deployCubra(connection: Connection, opts: Options = {}) {
  const { viem, fhevm, networkHelpers } = connection;
  const wallets = await viem.getWalletClients();
  const [admin, oracle, keeper, creator, challenger, ...bettors] = wallets;
  const publicClient = await viem.getPublicClient();

  const usdc = await viem.deployContract('USDCMock');
  const cusdc = await viem.deployContract('CUSDCMock', [usdc.address]);
  const roundArgs = [opts.minRoundSize ?? 3n, opts.roundWindow ?? 3600n, opts.stuckTimeout ?? 86_400n] as const;
  const vault = opts.vaultHarness
    ? ((await viem.deployContract('CubraVaultHarness', [
        cusdc.address,
        admin.account.address,
        ...roundArgs,
      ])) as unknown as Awaited<ReturnType<typeof viem.deployContract<'CubraVault'>>>)
    : await viem.deployContract('CubraVault', [cusdc.address, admin.account.address, ...roundArgs]);
  const params = {
    vault: vault.address,
    bondToken: usdc.address,
    oracle: oracle.account.address,
    admin: admin.account.address,
    creatorBond: opts.creatorBond ?? 10n * ONE,
    challengeBond: opts.challengeBond ?? 10n * ONE,
    challengeWindow: opts.challengeWindow ?? DAY,
    creatorDeadline: opts.creatorDeadline ?? 2n * DAY,
    feeBps: opts.feeBps ?? 0,
  } as const;
  // The harness has the same ABI plus a step-size override; typed as CubraMarkets for the shared helpers.
  const markets = opts.harness
    ? ((await viem.deployContract('CubraMarketsHarness', [params])) as unknown as Awaited<
        ReturnType<typeof viem.deployContract<'CubraMarkets'>>
      >)
    : await viem.deployContract('CubraMarkets', [params]);
  await viem.assertions.emitWithArgs(vault.write.bindMarkets([markets.address]), vault, 'MarketsBound', [
    getAddress(markets.address),
  ]);

  const coprocessor = await fhevm.getCoprocessorConfig(markets.address);
  const acl = coprocessor.ACLAddress;

  type Wallet = (typeof wallets)[number];
  const addr = (w: Wallet): Address => w.account.address;

  async function wait(hash: Hex | Promise<Hex>): Promise<TransactionReceipt> {
    const receipt = await publicClient.waitForTransactionReceipt({ hash: await hash });
    if (receipt.status !== 'success') throw new Error(`transaction reverted: ${receipt.transactionHash}`);
    return receipt;
  }

  async function now(): Promise<bigint> {
    return BigInt(await networkHelpers.time.latest());
  }

  // ------------------------------------------------------------------ money

  /** Mint plain USDCMock and wrap it into cUSDC for `w`. */
  async function shield(w: Wallet, amount: bigint) {
    await wait(usdc.write.mint([addr(w), amount]));
    await wait(usdc.write.approve([cusdc.address, amount], { account: w.account }));
    await wait(cusdc.write.wrap([addr(w), amount], { account: w.account }));
  }

  /** One wallet transaction: cUSDC.confidentialTransferAndCall(vault, enc, proof, ""). */
  async function deposit(w: Wallet, amount: bigint) {
    const enc = await fhevm.helpers.encryptUint64({
      value: amount,
      contractAddress: cusdc.address,
      userAddress: addr(w),
    });
    return wait(
      cusdc.write.confidentialTransferAndCall([vault.address, enc.externalEuint64, enc.inputProof, '0x'], {
        account: w.account,
      }),
    );
  }

  /** Shield and deposit in one helper call (two wallet steps in real life). */
  async function fund(w: Wallet, amount: bigint) {
    await shield(w, amount);
    return deposit(w, amount);
  }

  async function withdraw(w: Wallet, amount: bigint) {
    const enc = await fhevm.helpers.encryptUint64({
      value: amount,
      contractAddress: vault.address,
      userAddress: addr(w),
    });
    return wait(vault.write.withdraw([enc.externalEuint64, enc.inputProof], { account: w.account }));
  }

  /** Bond-token holdings: the wallet balance plus bonds credited and not yet withdrawn. */
  async function holdings(account: Address): Promise<bigint> {
    return (await usdc.read.balanceOf([account])) + (await markets.read.bondCreditOf([account]));
  }

  // ------------------------------------------------------------------ markets

  async function createImported(closeIn: bigint = DAY, question = 'Will it rain in Lagos tomorrow?') {
    const id = await markets.read.marketCount();
    const closeTime = (await now()) + closeIn;
    await wait(markets.write.createImported([question, 'Weather', closeTime, 'https://example.org/source']));
    return { id, closeTime };
  }

  async function createCommunity(
    w: Wallet = creator,
    closeIn: bigint = DAY,
    question = 'Will our DAO ship v2 by Friday?',
  ) {
    const bond = await markets.read.creatorBond();
    await wait(usdc.write.mint([addr(w), bond]));
    await wait(usdc.write.approve([markets.address, bond], { account: w.account }));
    const id = await markets.read.marketCount();
    const closeTime = (await now()) + closeIn;
    await wait(
      markets.write.createCommunity([question, 'Community', closeTime, 'Resolves YES if the release tag exists.'], {
        account: w.account,
      }),
    );
    return { id, closeTime };
  }

  async function betHidden(w: Wallet, id: bigint, isYes: boolean, amount: bigint) {
    const enc = await fhevm.client.encryptValues({
      values: [
        { type: 'ebool', value: isYes },
        { type: 'euint64', value: amount },
      ],
      contractAddress: markets.address,
      userAddress: addr(w),
    });
    const [yesHandle, amountHandle] = enc.encryptedValues as readonly Hex[];
    return wait(markets.write.betHidden([id, yesHandle, amountHandle, enc.inputProof], { account: w.account }));
  }

  async function betPublic(w: Wallet, id: bigint, isYes: boolean, amount: bigint) {
    const enc = await fhevm.helpers.encryptUint64({
      value: amount,
      contractAddress: markets.address,
      userAddress: addr(w),
    });
    return wait(markets.write.betPublic([id, isYes, enc.externalEuint64, enc.inputProof], { account: w.account }));
  }

  /** Moves time to closeTime: the market waits for its outcome at once (no transaction, nothing public). */
  async function close(id: bigint) {
    const m = await markets.read.getMarket([id]);
    if ((await now()) < m.closeTime) await networkHelpers.time.increaseTo(m.closeTime);
  }

  /** Test-only: whether the sealed minimum rule holds, from the mock's cleartext counters (nobody else can know). */
  async function minimumClear(id: bigint) {
    const s = await sealedClear(id);
    return s.qualYes >= 3 && s.qualNo >= 3;
  }

  /** Closes the market and returns the (test-only) cleartext of the sealed minimum rule. */
  async function closeAndCheck(id: bigint) {
    await close(id);
    return minimumClear(id);
  }

  /** Test-only: the cleartext of the sealed "minimum met" bit, once settlement has computed it. */
  async function metClear(id: bigint) {
    const handle = await markets.read.minimumMetHandle([id]);
    if (handle === zeroHash) throw new Error('met is computed at the first settleStep');
    return fhevm.cleartextDb.readBool({ ebool: handle });
  }

  /** User decryption of the "minimum met" bit as `w` (allowed only once `w`'s position is claimed). */
  async function metAs(w: Wallet, id: bigint) {
    return fhevm.helpers.decryptBool({
      ebool: await markets.read.minimumMetHandle([id]),
      contractAddress: markets.address,
      userAddress: addr(w),
    });
  }

  /** Imported market, closed: the oracle proposes, the challenge window passes unchallenged, anyone finalizes. */
  async function resolveFinal(id: bigint, outcome: boolean, account = oracle.account) {
    const receipt = await wait(markets.write.resolve([id, outcome], { account }));
    await networkHelpers.time.increase(await markets.read.challengeWindow());
    await wait(markets.write.finalize([id]));
    return receipt;
  }

  /** Imported market: closes it, resolves it (proposal + window), and the keeper settles it. */
  async function resolveAndSettle(id: bigint, outcome: boolean, maxSteps = 13) {
    await close(id);
    await resolveFinal(id, outcome);
    return settle(id, maxSteps);
  }

  async function settle(id: bigint, maxSteps = 1_000) {
    const receipts: TransactionReceipt[] = [];
    for (let i = 0; i < 100; i++) {
      const m = await markets.read.getMarket([id]);
      if (m.state === State.Settled) return receipts;
      receipts.push(await wait(markets.write.settleStep([id, maxSteps], { account: keeper.account })));
    }
    throw new Error('settlement did not finish');
  }

  async function claim(w: Wallet, id: bigint) {
    return wait(markets.write.claim([id], { account: w.account }));
  }

  /** `caller` (say, the keeper) claims for `account`; the payout goes to `account`'s vault balance. */
  async function claimFor(caller: Wallet, id: bigint, account: Wallet) {
    return wait(markets.write.claimFor([id, addr(account)], { account: caller.account }));
  }

  // ------------------------------------------------------------------ decryption

  /** User decryption through the SDK permit flow: fails unless the ACL allows `w` and `contract`. */
  async function decrypt64(handle: Hex, contract: Address, w: Wallet): Promise<bigint> {
    if (handle === zeroHash) return 0n;
    return fhevm.helpers.decryptUint64({
      euint64: handle,
      contractAddress: contract,
      userAddress: addr(w),
    });
  }

  async function vaultBalance(w: Wallet) {
    return decrypt64(await vault.read.balanceOf([addr(w)]), vault.address, w);
  }

  async function cusdcBalance(w: Wallet) {
    return decrypt64(await cusdc.read.confidentialBalanceOf([addr(w)]), cusdc.address, w);
  }

  // ------------------------------------------------------------------ a second vault (binding tests)

  /** A second CubraVault on the same cUSDC, owned by the admin and not bound to any markets contract yet. */
  async function deployVault() {
    return viem.deployContract('CubraVault', [cusdc.address, admin.account.address, ...roundArgs]);
  }
  type Vault = Awaited<ReturnType<typeof deployVault>>;

  /** The markets constructor parameters of this fixture, for another vault. */
  function marketsParams(vaultAddress: Address) {
    return { ...params, vault: vaultAddress };
  }

  async function depositTo(target: Vault, w: Wallet, amount: bigint) {
    await shield(w, amount);
    const enc = await fhevm.helpers.encryptUint64({
      value: amount,
      contractAddress: cusdc.address,
      userAddress: addr(w),
    });
    return wait(
      cusdc.write.confidentialTransferAndCall([target.address, enc.externalEuint64, enc.inputProof, '0x'], {
        account: w.account,
      }),
    );
  }

  async function withdrawFrom(target: Vault, w: Wallet, amount: bigint) {
    const enc = await fhevm.helpers.encryptUint64({
      value: amount,
      contractAddress: target.address,
      userAddress: addr(w),
    });
    return wait(target.write.withdraw([enc.externalEuint64, enc.inputProof], { account: w.account }));
  }

  async function balanceIn(target: Vault, w: Wallet) {
    return decrypt64(await target.read.balanceOf([addr(w)]), target.address, w);
  }

  async function stakes(w: Wallet, id: bigint) {
    const [yes, no, claimed, publicYes, publicNo] = await markets.read.positionOf([id, addr(w)]);
    return {
      yes: await decrypt64(yes, markets.address, w),
      no: await decrypt64(no, markets.address, w),
      claimed,
      publicYes,
      publicNo,
    };
  }

  async function payout(w: Wallet, id: bigint) {
    return decrypt64(await markets.read.payoutOf([id, addr(w)]), markets.address, w);
  }

  /** Test-only: reads the cleartext behind a sealed handle, bypassing the ACL (the mock's cleartext DB). */
  async function sealedClear(id: bigint) {
    const [poolYes, poolNo, qualYes, qualNo, multiplier] = await markets.read.sealedHandles([id]);
    const db = fhevm.cleartextDb;
    return {
      handles: { poolYes, poolNo, qualYes, qualNo, multiplier },
      poolYes: await db.readUint64({ euint64: poolYes }),
      poolNo: await db.readUint64({ euint64: poolNo }),
      qualYes: await db.readUint32({ euint32: qualYes }),
      qualNo: await db.readUint32({ euint32: qualNo }),
      multiplier: multiplier === zeroHash ? 0n : await db.readUint128({ euint128: multiplier }),
    };
  }

  // ------------------------------------------------------------------ Phase 2 rounds

  /**
   * `n` more local accounts beyond Hardhat's 20 (one slot per address per round needs 40 for a full round):
   * impersonated, with gas. They can send transactions; they can't sign, so don't user-decrypt as them.
   */
  async function extraWallets(n: number, from = 0) {
    const out: Wallet[] = [];
    for (let i = from; i < from + n; i++) {
      const a = getAddress(
        `0x${(0xc0b4a0000000000000000000000000000000000n + BigInt(i)).toString(16).padStart(40, '0')}`,
      );
      await networkHelpers.impersonateAccount(a);
      await networkHelpers.setBalance(a, 10n ** 21n);
      out.push(await viem.getWalletClient(a));
    }
    return out;
  }

  /** The round-deposit hook data: the profile address encrypted for (contract = vault, user = cUSDC). */
  async function roundData(profile: Address): Promise<Hex> {
    const enc = await fhevm.helpers.encryptAddress({
      value: profile,
      contractAddress: vault.address,
      userAddress: cusdc.address,
    });
    return encodeAbiParameters([{ type: 'bytes32' }, { type: 'bytes' }], [enc.externalEaddress, enc.inputProof]);
  }

  /** Wallet `w` shields `amount` USDC, then deposits it into the open deposit round for `profile` (one tx). */
  async function depositToRound(w: Wallet, profile: Address, amount: bigint, data?: Hex) {
    await shield(w, amount);
    const enc = await fhevm.helpers.encryptUint64({
      value: amount,
      contractAddress: cusdc.address,
      userAddress: addr(w),
    });
    return wait(
      cusdc.write.confidentialTransferAndCall(
        [vault.address, enc.externalEuint64, enc.inputProof, data ?? (await roundData(profile))],
        { account: w.account },
      ),
    );
  }

  /** Inputs for requestWithdrawal: amount and destination in ONE encryption for (contract = vault, user = profile). */
  async function withdrawalInputs(profile: Wallet, amount: bigint, destination: Address) {
    const enc = await fhevm.client.encryptValues({
      values: [
        { type: 'euint64', value: amount },
        { type: 'eaddress', value: destination },
      ],
      contractAddress: vault.address,
      userAddress: addr(profile),
    });
    const [amountHandle, destinationHandle] = enc.encryptedValues as readonly Hex[];
    return { amountHandle, destinationHandle, inputProof: enc.inputProof as Hex };
  }

  async function requestWithdrawal(profile: Wallet, amount: bigint, destination: Address, toUSDC: boolean) {
    const i = await withdrawalInputs(profile, amount, destination);
    return wait(
      vault.write.requestWithdrawal([i.amountHandle, i.destinationHandle, toUSDC, i.inputProof], {
        account: profile.account,
      }),
    );
  }

  /** Test-only: the cleartexts behind a round's slots (the mock's cleartext store; nobody can do this on-chain). */
  async function slotsClear(kind: 'deposit' | 'withdrawal', round: bigint) {
    const info =
      kind === 'deposit' ? await vault.read.depositRound([round]) : await vault.read.withdrawalRound([round]);
    const db = fhevm.cleartextDb;
    const out: { who: Address; amount: bigint; whoHandle: Hex; amountHandle: Hex }[] = [];
    for (let i = 0n; i < BigInt(info.slots); i++) {
      const [whoHandle, amountHandle] =
        kind === 'deposit'
          ? await vault.read.depositSlotHandles([round, i])
          : await vault.read.withdrawalSlotHandles([round, i]);
      out.push({
        who: getAddress(await db.readAddress({ eaddress: whoHandle })),
        amount: await db.readUint64({ euint64: amountHandle }),
        whoHandle,
        amountHandle,
      });
    }
    return out;
  }

  async function isAllowed(handle: Hex, account: Address): Promise<boolean> {
    return publicClient.readContract({
      address: acl,
      abi: ACL_ABI,
      functionName: 'isAllowed',
      args: [handle, account],
    });
  }

  async function isPublic(handle: Hex): Promise<boolean> {
    return publicClient.readContract({
      address: acl,
      abi: ACL_ABI,
      functionName: 'isAllowedForDecryption',
      args: [handle],
    });
  }

  function events(receipt: TransactionReceipt) {
    return [
      ...parseEventLogs({
        abi: markets.abi,
        logs: receipt.logs.filter((l) => getAddress(l.address) === getAddress(markets.address)),
      }),
      ...parseEventLogs({
        abi: vault.abi,
        logs: receipt.logs.filter((l) => getAddress(l.address) === getAddress(vault.address)),
      }),
    ];
  }

  return {
    connection,
    viem,
    fhevm,
    networkHelpers,
    publicClient,
    acl,
    usdc,
    cusdc,
    vault,
    markets,
    params,
    admin,
    oracle,
    keeper,
    creator,
    challenger,
    bettors,
    wallets,
    addr,
    wait,
    now,
    shield,
    deposit,
    fund,
    withdraw,
    createImported,
    createCommunity,
    betHidden,
    betPublic,
    close,
    closeAndCheck,
    minimumClear,
    metClear,
    metAs,
    resolveFinal,
    holdings,
    resolveAndSettle,
    settle,
    claim,
    claimFor,
    decrypt64,
    vaultBalance,
    roundData,
    extraWallets,
    depositToRound,
    withdrawalInputs,
    requestWithdrawal,
    slotsClear,
    cusdcBalance,
    deployVault,
    marketsParams,
    depositTo,
    withdrawFrom,
    balanceIn,
    stakes,
    payout,
    sealedClear,
    isAllowed,
    isPublic,
    events,
  };
}

export type CubraFixture = Awaited<ReturnType<typeof deployCubra>>;

/**
 * The shape of a transaction's logs: which contract emitted which event signature, in order. Two transactions
 * with the same shape ran the same code path, including the same FHE operations (the executor emits one event per
 * operation). Indexed arguments such as the account are left out on purpose.
 */
export function logShape(receipt: TransactionReceipt): string[] {
  return receipt.logs.map((l) => `${getAddress(l.address)}:${l.topics[0] ?? ''}:${String(l.topics.length)}`);
}
export type Wallet = CubraFixture['wallets'][number];

export { zeroAddress, zeroHash };
