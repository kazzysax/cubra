// Phase 2 end-to-end on the local node (docs/PHASE2.md §4): wallets shield and deposit into a round; unlinked
// profiles (keys from the wallets' signatures, used as local viem accounts AND as Zama SDK signers) get gas from the
// relayer, claim from the round, bet, are settled and claimed for by the keeper, withdraw into withdrawal rounds,
// and the relayer pays one-time addresses in cUSDC and in USDC (public decryption + finalizeUnwrap). Prints a
// pass/fail table; exit code 1 if anything failed.
//
//   npm run e2e:phase2     # on the dev:stack node if running (state restored afterwards), else on a node of its own
//   Options: --keep, --reuse, --port <n>   (as npm run e2e)
//
// What it proves, besides every balance matching a BigInt reference:
// - the wallet <-> profile link appears nowhere on-chain: no transaction (sender, recipient, calldata outside
//   encrypted inputs) and no event names both a wallet and a profile it funded; the same for profile <-> withdrawal
//   address and wallet <-> withdrawal address;
// - profiles never get BNB from a wallet: every top-up comes from the relayer;
// - every round slot handle is allowed to the vault only and is never publicly decryptable;
// - claims do the same work (same events, same shape) whether or not they match; copying someone's deposit
//   data credits their profile with your money; someone else's encrypted input can't be reused (bound to the user);
// - the only public decryptions are the USDC payout amounts the wrapper itself makes public;
// - no single RPC request the app side sends (wallets, profiles, one-time addresses, their Zama SDKs) names both a
//   wallet and its profile, a profile and its withdrawal address, or a wallet and a withdrawal address (P2-H-02):
//   their traffic goes through a recording proxy and every request body is checked;
// - profile key v2 (EIP-712, low-s, 64/65-byte forms, smart wallets refused), proof of work and signed payouts at
//   the relayer, /finalize after a third-party payOut, one slot per wallet / profile per round, and the stuck-round
//   refunds (refundDeposit, cancelWithdrawal).
//
// Local caveat: on the cleartext stack an "encrypted" input's proof carries its plaintext (it is a mock; on
// testnet it is a real ciphertext), both in the calldata and in the FHEVM executor's VerifyInput event, which
// echoes the proof. The link scan therefore skips exactly the bytes of the input proofs this run made, and says
// how many copies it skipped; everything else (senders, recipients, other calldata, every other event) is scanned.
import type { ChildProcess } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  encodeAbiParameters,
  parseEventLogs,
  parseSignature,
  serializeCompactSignature,
  serializeSignature,
  signatureToCompactSignature,
  toEventSelector,
  type Account,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem';
import type { PrivateKeyAccount } from 'viem/accounts';
import type { ZamaSDK } from '@zama-fhe/sdk';
import { aclAbi, cTokenAbi, erc20Abi, MarketState, marketsAbi, vaultAbi } from '../lib/abi.ts';
import {
  LOCAL_ROLES,
  checkDeployed,
  getNetwork,
  loadAddresses,
  localAccount,
  publicClientFor,
  sdkFor,
  walletClientFor,
  type Addresses,
} from '../lib/network.ts';
import {
  SECP256K1_N,
  checkWalletCanOpenProfile,
  openProfile,
  openProfileTypedData,
  profileAccount,
  profileKeyFromSignature,
  profileName,
  withdrawalAccount,
} from '../lib/profile.ts';
import { payoutTypedData, solvePow, type PowChallenge, type PowRoute } from '../lib/relayerProtocol.ts';
import { depositRound, withdrawalRound } from '../lib/rounds.ts';
import { claimBatches } from '../lib/claims.ts';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { chainNow, makeLogger, reason, send, sleep, type Sender } from '../lib/tx.ts';
import { Keeper } from '../keeper/core.ts';
import { relayerConfig } from '../relayer/config.ts';
import { Relayer } from '../relayer/core.ts';
import { listen, relayerServer } from '../relayer/server.ts';
import { deployLocal, fmtUsdc, isOurStackNode, pidOnPort, portOf, rpc, rpcChainId, startNode, usdc, warpTo } from '../dev/local.ts';

const log = makeLogger('e2e2');
const net = getNetwork('local');
const F = 20n;
const ZERO = ('0x' + '00'.repeat(32)) as Hex;

type Check = { group: string; name: string; pass: boolean; detail: string };
const checks: Check[] = [];
function check(group: string, name: string, pass: boolean, detail = '') {
  checks.push({ group, name, pass, detail });
  (pass ? log.info : log.error)(`${pass ? 'PASS' : 'FAIL'} [${group}] ${name}${detail ? `: ${detail}` : ''}`);
}
async function expectRevert(group: string, name: string, fn: () => Promise<unknown>, want?: string) {
  try {
    await fn();
    check(group, name, false, 'did not revert');
  } catch (e) {
    const why = reason(e);
    check(group, name, !want || why.startsWith(want), `reverted: ${why}`);
  }
}

interface Actor {
  name: string;
  account: Account;
  s: Sender;
  sdk: ZamaSDK;
  key?: Hex;
}
// The app side's RPC traffic (wallets, profiles, one-time addresses and their SDKs) goes through a recording proxy
// (appNet), so the run can check every request body (P2-H-02). The harness, the keeper and the relayer talk to the
// node directly.
let appNet = net;
let appPc: PublicClient | undefined;
async function actorOf(_publicClient: PublicClient, name: string, account: Account, key?: Hex): Promise<Actor> {
  const publicClient = (appPc ??= publicClientFor(appNet));
  const walletClient = walletClientFor(appNet, account);
  return { name, account, s: { publicClient, walletClient, account }, sdk: await sdkFor(appNet, publicClient, walletClient), key };
}

/** A JSON-RPC proxy in front of `target` that keeps every request body (memory only, for the P2-H-02 check). */
async function recordingProxy(target: string) {
  const bodies: string[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', async () => {
      const body = Buffer.concat(chunks).toString('utf8');
      bodies.push(body);
      try {
        const r = await fetch(target, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
        res.writeHead(r.status, { 'content-type': 'application/json' });
        res.end(await r.text());
      } catch {
        res.writeHead(502);
        res.end();
      }
    });
  });
  const port = await new Promise<number>((ok) => server.listen(0, '127.0.0.1', () => ok((server.address() as AddressInfo).port)));
  return { url: `http://127.0.0.1:${port}`, bodies, close: () => new Promise((ok) => server.close(ok)) };
}

const multiplier = (total: bigint, winning: bigint, feeBps: bigint) => ((total - ((total - winning) * feeBps) / 10_000n) << F) / winning;
const hex40 = (a: Address) => a.slice(2).toLowerCase();

async function main() {
  const t0 = Date.now();
  let node: ChildProcess | undefined;
  const chainId = await rpcChainId(net.rpcUrl);
  if (chainId === undefined) {
    log.info(`no node on ${net.rpcUrl}: starting one for this run`);
    node = await startNode(log, portOf(net.rpcUrl));
    await deployLocal(log, net.rpcUrl);
  } else if (chainId !== 31337) throw new Error(`${net.rpcUrl} is chain ${chainId}, not 31337`);
  else if (!isOurStackNode(net.rpcUrl) && !process.argv.includes('--reuse')) {
    const pid = pidOnPort(portOf(net.rpcUrl));
    throw new Error(
      `a node that npm run dev:stack did not start is answering on ${net.rpcUrl}${pid ? ` (pid ${pid})` : ''}. e2e:phase2 leaves it alone; pass --reuse to run on it anyway.`,
    );
  }
  const keep = process.argv.includes('--keep');
  const snapshot = node || keep ? undefined : ((await rpc(net.rpcUrl, 'evm_snapshot', [])) as string);
  if (snapshot) log.info(`reusing the dev:stack node on ${net.rpcUrl}; its state will be restored after the run`);
  const cleanup: (() => Promise<unknown> | unknown)[] = [];
  const proxy = await recordingProxy(net.rpcUrl);
  appNet = { ...net, rpcUrl: proxy.url };
  cleanup.push(() => proxy.close());

  try {
    const pc = publicClientFor(net);
    const addrs: Addresses = loadAddresses(net);
    await checkDeployed(pc, addrs);
    const read = <T>(address: Address, abi: any, functionName: string, args: readonly unknown[] = []) =>
      pc.readContract({ address, abi, functionName, args } as any) as Promise<T>;
    const isAllowed = (h: Hex, who: Address) => read<boolean>(addrs.acl, aclAbi, 'isAllowed', [h, who]);
    const isPublic = (h: Hex) => read<boolean>(addrs.acl, aclAbi, 'isAllowedForDecryption', [h]);
    const decrypt = async (a: Actor, h: Hex, contract: Address) => {
      if (h === ZERO) return 0n;
      const r = await a.sdk.decryption.decryptValues([{ encryptedValue: h, contractAddress: contract }]);
      return BigInt(Object.values(r)[0] as any);
    };
    const vaultOf = async (a: Actor) => decrypt(a, await read<Hex>(addrs.vault, vaultAbi, 'balanceOf', [a.account.address]), addrs.vault);
    const cOf = async (a: Actor) => decrypt(a, await read<Hex>(addrs.cUSDC, cTokenAbi, 'confidentialBalanceOf', [a.account.address]), addrs.cUSDC);
    const usdcOf = (a: Address) => read<bigint>(addrs.USDC, erc20Abi, 'balanceOf', [a]);
    const shape = async (hash: Hex) =>
      (await pc.getTransactionReceipt({ hash })).logs
        .map((l) => `${l.address.toLowerCase()}:${l.topics[0]}:${l.topics.length}:${(l.data.length - 2) / 2}`)
        .join('|');
    const startBlock = (await pc.getBlockNumber({ cacheTime: 0 })) + 1n;
    const proofs = new Set<string>(); // input proofs made in this run (cleartext mock: they carry plaintext)
    const encrypt = async (a: Actor, values: any[], contractAddress: Address, userAddress: Address) => {
      const e = await a.sdk.encrypt({ values, contractAddress, userAddress });
      proofs.add(e.inputProof.slice(2).toLowerCase());
      return e;
    };
    log.info(`vault ${addrs.vault}, markets ${addrs.markets} (from ${addrs.source})`);

    // ---- actors
    const admin = await actorOf(pc, 'admin', localAccount(LOCAL_ROLES.admin));
    const oracle = await actorOf(pc, 'oracle', localAccount(LOCAL_ROLES.oracle));
    const keeperA = await actorOf(pc, 'keeper', localAccount(LOCAL_ROLES.e2eKeepers[0]));
    // The run's own relayer key (#13), so a dev:stack relayer (#14) on the same node never shares a nonce.
    const relayerA = localAccount(LOCAL_ROLES.e2eKeepers[1]);
    const wallets = await Promise.all(LOCAL_ROLES.p2Wallets.map((i, k) => actorOf(pc, `W${k + 1}`, localAccount(i))));
    const outsiderW = localAccount(LOCAL_ROLES.outsider);
    // Profiles (key v2: EIP-712 OpenProfile for this chain and vault): P1..P5 opened by W1..W5, P6 by the outsider's
    // wallet (funded by W5), P7 by the newcomer (funded by nobody).
    const typed = openProfileTypedData(31337, addrs.vault);
    const signOpen = (w: Account) => (w as PrivateKeyAccount).signTypedData(typed);
    const sigKey = async (w: Account) => profileKeyFromSignature(await signOpen(w), { wallet: w.address, chainId: 31337, vault: addrs.vault });
    const profKeys = [...(await Promise.all(wallets.map((w) => sigKey(w.account)))), await sigKey(outsiderW), await sigKey(localAccount(LOCAL_ROLES.newcomer))];
    const profiles = await Promise.all(profKeys.map((k, i) => actorOf(pc, `P${i + 1}`, profileAccount(k), k)));
    {
      const used = await Promise.all(profiles.map(async (p) => (await pc.getTransactionCount({ address: p.account.address })) > 0 || (await pc.getBalance({ address: p.account.address })) > 0n));
      if (used.some(Boolean))
        throw new Error('this node already ran e2e:phase2 with --keep (its profiles have history); restart the stack (npm run dev:stop, then dev:stack) or run without a stack');
    }
    const G0 = 'profiles';
    {
      const w1 = wallets[0].account as PrivateKeyAccount;
      const ctx = { wallet: w1.address, chainId: 31337, vault: addrs.vault };
      const opened = await openProfile({ address: w1.address, signTypedData: (td) => w1.signTypedData(td) }, { chainId: 31337, vault: addrs.vault, client: pc });
      check(G0, 'openProfile signs twice and recovers the same profile (deterministic wallet)', opened.deterministic && opened.key === profKeys[0], opened.name);
      const sig = parseSignature(await signOpen(w1));
      const compact = serializeCompactSignature(signatureToCompactSignature(sig));
      const highS = serializeSignature({ r: sig.r, s: `0x${(SECP256K1_N - BigInt(sig.s)).toString(16).padStart(64, '0')}`, yParity: sig.yParity === 1 ? 0 : 1 });
      const [kCompact, kHigh] = await Promise.all([profileKeyFromSignature(compact, ctx), profileKeyFromSignature(highS, ctx)]);
      check(G0, 'the 64-byte (EIP-2098) and the high-s forms give the same key (low-s, v ignored)', kCompact === profKeys[0] && kHigh === profKeys[0]);
      const refused = async (f: () => Promise<unknown>) => f().then(() => false, (e) => e?.name === 'ProfileSignatureError');
      check(G0, "a signature by another wallet is refused (ECDSA must recover to the wallet)", await refused(() => profileKeyFromSignature(compact, { ...ctx, wallet: wallets[1].account.address })));
      check(G0, 'a wallet with code (smart wallet) is refused', await refused(() => checkWalletCanOpenProfile(pc, addrs.vault)));
      const delegated = { getCode: async () => `0xef0100${addrs.vault.slice(2)}` as Hex };
      check(G0, 'an EIP-7702 delegated account is accepted', !(await refused(() => checkWalletCanOpenProfile(delegated, w1.address))));
      const otherVault = await profileKeyFromSignature(await w1.signTypedData(openProfileTypedData(31337, addrs.markets)), { ...ctx, vault: addrs.markets });
      check(G0, 'the key is bound to this vault (another verifyingContract gives another profile)', otherVault !== profKeys[0]);
      const bal = await Promise.all(profiles.map((p) => pc.getBalance({ address: p.account.address })));
      check(
        G0,
        'profiles start with no BNB and no history',
        bal.every((b) => b === 0n),
        profiles.map((p) => `${p.name} ${profileName(p.account.address)}`).join(', '),
      );
    }
    const dest = (p: number, i = 0) => withdrawalAccount(profKeys[p], i);

    // ---- relayer (in-process, fast batches) and keeper
    // tickSeconds is long on purpose: the run calls the keeper (deposit round) and relayer.tick() (withdrawal rounds)
    // itself, so it can tell who closed what. (A dev:stack keeper or relayer on the same node may close them first.)
    const cfg = relayerConfig(31337, {}, { batchSeconds: 1, batchJitterSeconds: 1, tickSeconds: 3600, listenPort: 0 });
    const relayer = new Relayer({
      sender: { publicClient: pc, walletClient: walletClientFor(net, relayerA), account: relayerA },
      config: cfg,
      vault: addrs.vault,
      cUSDC: addrs.cUSDC,
      refuse: [addrs.vault, addrs.markets, addrs.cUSDC, addrs.USDC, relayerA.address],
      sdk: () => sdkFor(net, pc, walletClientFor(net, relayerA)),
      log: makeLogger('relayer'),
    });
    const server = relayerServer(relayer, cfg);
    const port = await listen(server, 0, '127.0.0.1');
    relayer.start();
    cleanup.push(
      () => relayer.stop(),
      () => new Promise((ok) => server.close(ok)),
    );
    const RELAYER = `http://127.0.0.1:${port}`;
    const post = async (path: string, body: unknown) => {
      const r = await fetch(RELAYER + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      return { status: r.status, body: (await r.json()) as any, cookie: r.headers.get('set-cookie') };
    };
    const keeper = new Keeper({ markets: addrs.markets, vault: addrs.vault, sender: keeperA.s, log: makeLogger('keeper') });
    /** GET /pow and solve it, as the app does (lib/relayerProtocol.ts). */
    const powFor = async (route: PowRoute, subject: Address, round?: { kind: 'deposit' | 'withdrawal'; id: bigint }) => {
      const q = round ? `&kind=${round.kind}&round=${round.id}` : '';
      const r = await fetch(`${RELAYER}/pow?route=${route}&subject=${subject}${q}`);
      if (r.status !== 200) throw new Error(`/pow answered ${r.status}`);
      return solvePow((await r.json()) as PowChallenge);
    };
    type RoundRef = { kind: 'deposit' | 'withdrawal'; id: bigint };
    const ref = (r: RoundRef) => ({ kind: r.kind, id: Number(r.id) });
    let gasRound: RoundRef | undefined; // the closed round profiles name in /gas (round 0, once closed)
    let topUpCalls = 0;
    /** What the app does before a profile (or one-time address) transaction: ask the relayer for gas if low. */
    const ensureGas = async (a: Address, round: RoundRef | undefined = gasRound) => {
      const { threshold } = await relayer.levels();
      if ((await pc.getBalance({ address: a })) >= threshold) return;
      if (!round) throw new Error('no closed round to name in /gas yet');
      const r = await post('/gas', { address: a, round: ref(round), pow: await powFor('gas', a, round) });
      topUpCalls++;
      if (r.status !== 202) throw new Error(`/gas answered ${r.status} ${JSON.stringify(r.body)}`);
      for (let i = 0; i < 60 && (await pc.getBalance({ address: a })) < threshold; i++) await sleep(200);
    };
    const asProfile = async <T>(p: Actor, f: () => Promise<T>) => {
      await ensureGas(p.account.address);
      return f();
    };

    const [minRound, roundWindow, maxRound] = await Promise.all([
      read<bigint>(addrs.vault, vaultAbi, 'minRoundSize'),
      read<bigint>(addrs.vault, vaultAbi, 'roundWindow'),
      read<bigint>(addrs.vault, vaultAbi, 'maxRoundSize'),
    ]);
    log.info(`rounds: min ${minRound}, max ${maxRound}, window ${roundWindow} s`);

    // ---- 1. wallets shield and deposit into a round
    const G1 = 'deposit round';
    for (const w of wallets) {
      await send(w.s, { address: addrs.USDC, abi: erc20Abi, functionName: 'mint', args: [w.account.address, usdc(200)] });
      await w.sdk.createWrappedToken(addrs.cUSDC).shield(usdc(200));
    }
    const dataFor = async (w: Actor, profile: Address) => {
      // the profile address encrypted for (contract = vault, user = cUSDC): the hook's caller is cUSDC
      const e = await encrypt(w, [{ type: 'eaddress', value: profile }], addrs.vault, addrs.cUSDC);
      return encodeAbiParameters([{ type: 'bytes32' }, { type: 'bytes' }], [e.encryptedValues[0] as Hex, e.inputProof]);
    };
    // Round 0: one slot per wallet. Round 1 (below): W1 funds a second profile, P2 is funded by two wallets, W3
    // copies W4's deposit data.
    const depositTx: { w: number; p: number; amount: bigint }[] = [
      { w: 0, p: 0, amount: usdc(40) },
      { w: 1, p: 1, amount: usdc(25) },
      { w: 2, p: 2, amount: usdc(30) },
      { w: 3, p: 3, amount: usdc(20) },
      { w: 4, p: 4, amount: usdc(50) },
    ];
    const datas = new Map<number, Hex>();
    let round0: bigint | undefined;
    for (const d of depositTx) {
      const data = await dataFor(wallets[d.w], profiles[d.p].account.address);
      datas.set(d.p, data);
      const cBefore = await cOf(wallets[d.w]);
      const r = await wallets[d.w].sdk.createToken(addrs.cUSDC).confidentialTransferAndCall(addrs.vault, d.amount, data);
      void r;
      const cur = await read<readonly [boolean, bigint]>(addrs.vault, vaultAbi, 'currentDepositRound');
      round0 ??= cur[1];
      check(
        G1,
        `${wallets[d.w].name} deposited ${fmtUsdc(d.amount)} into round ${cur[1]}`,
        cur[0] && cur[1] === round0 && (await cOf(wallets[d.w])) === cBefore - d.amount,
      );
    }
    {
      // One slot per wallet per round: W1 depositing again into the open round reverts, nothing moves.
      const c0 = await cOf(wallets[0]);
      let why = 'did not revert';
      try {
        await wallets[0].sdk.createToken(addrs.cUSDC).confidentialTransferAndCall(addrs.vault, usdc(1), await dataFor(wallets[0], profiles[1].account.address));
      } catch (e) {
        // The SDK wraps the revert; find the vault's error name anywhere in the cause chain.
        const parts: string[] = [];
        for (let x: any = e, i = 0; x && i < 10; x = x.cause, i++) parts.push(reason(x), String(x?.shortMessage ?? ''), String(x?.data?.errorName ?? ''));
        why = parts.find((m) => m.includes('CubraVaultAlreadyInRound')) ?? parts.join(' | ');
      }
      check(
        G1,
        'a second deposit by the same wallet into the open round reverts CubraVaultAlreadyInRound, nothing moves',
        why.includes('CubraVaultAlreadyInRound') && (await cOf(wallets[0])) === c0,
        why.slice(0, 160),
      );
    }
    const R0 = round0!;
    let info = await depositRound(pc, addrs.vault, R0);
    check(
      G1,
      'round 0 holds every deposit, open, not closable before the window',
      info.slots === depositTx.length && !info.closed && !info.closable && !info.refundable,
      `${info.slots} slots`,
    );
    await expectRevert(
      G1,
      'closing before the window reverts',
      () => send(keeperA.s, { address: addrs.vault, abi: vaultAbi, functionName: 'closeDepositRound' }),
      'CubraVaultRoundNotClosable',
    );
    await expectRevert(
      G1,
      'claiming before close reverts',
      () => send(profiles[0].s, { address: addrs.vault, abi: vaultAbi, functionName: 'claimDepositRound', args: [R0] }),
      'CubraVaultRoundNotClosed',
    );
    const slotHandles = async (kind: 'deposit' | 'withdrawal', id: bigint, n: number) => {
      const out: Hex[] = [];
      for (let i = 0; i < n; i++)
        out.push(
          ...(await read<readonly [Hex, Hex]>(addrs.vault, vaultAbi, kind === 'deposit' ? 'depositSlotHandles' : 'withdrawalSlotHandles', [id, BigInt(i)])),
        );
      return out;
    };
    const watchers = () => [
      ...wallets.map((w) => w.account.address),
      ...profiles.map((p) => p.account.address),
      outsiderW.address,
      relayerA.address,
      keeperA.account.address,
      admin.account.address,
      oracle.account.address,
      addrs.markets,
      addrs.cUSDC,
      ...profiles.map((_, i) => dest(i).address),
    ];
    const aclSlots = async (group: string, label: string, hs: Hex[]) => {
      const bad: string[] = [];
      for (const h of hs) {
        if (h === ZERO) continue;
        if (!(await isAllowed(h, addrs.vault))) bad.push(`${h.slice(0, 10)} not allowed to the vault`);
        if (await isPublic(h)) bad.push(`${h.slice(0, 10)} public`);
        for (const a of watchers()) if (await isAllowed(h, a)) bad.push(`${h.slice(0, 10)} allowed to ${a.slice(0, 8)}`);
      }
      check(
        group,
        `ACL: ${label} slot handles are the vault's only, never public`,
        bad.length === 0,
        bad.join('; ') || `${hs.filter((h) => h !== ZERO).length} handles x ${watchers().length} accounts checked`,
      );
    };
    await aclSlots(G1, `deposit round ${R0}`, await slotHandles('deposit', R0, info.slots));

    // ---- 2. the window passes; the keeper closes the round; profiles get gas and claim
    const G2 = 'claim';
    const closeByKeeper = async (id: bigint) => {
      let r = await depositRound(pc, addrs.vault, id);
      await warpTo(net.rpcUrl, pc, r.openedAt + roundWindow + 1n);
      r = await depositRound(pc, addrs.vault, id);
      check(G2, `after the window deposit round ${id} is closable`, r.closable && !r.closed);
      const k = await keeper.pass();
      r = await depositRound(pc, addrs.vault, id);
      const mine = k.roundsClosed.find((x) => x.round === `deposit round ${id}`);
      check(G2, `the keeper closes deposit round ${id} (anyone may)`, r.closed, mine ? `closed by the keeper with ${mine.slots} slots` : `${r.slots} slots, closed by someone else first`);
      return r;
    };
    info = await closeByKeeper(R0);
    gasRound = { kind: 'deposit', id: R0 };
    {
      const P7 = profiles[6].account.address;
      const noPow = await post('/gas', { address: P7, round: ref(gasRound) });
      const otherPow = await post('/gas', { address: P7, round: ref(gasRound), pow: await powFor('gas', profiles[5].account.address) });
      const openRound = await post('/gas', { address: P7, round: { kind: 'deposit', id: Number(R0) + 1 }, pow: await powFor('gas', P7) });
      check(
        G2,
        '/gas needs a proof of work for this address and a closed round',
        noPow.status === 400 && otherPow.status === 403 && openRound.status === 404,
        `no pow ${noPow.status}, pow for another address ${otherPow.status}, round not opened yet ${openRound.status}`,
      );
      const pow = await powFor('gas', P7);
      const r = await post('/gas', { address: P7, round: ref(gasRound), pow }); // P7: no BNB yet
      check(G2, 'POST /gas with a proof of work queues a top-up, sets no cookie', r.status === 202 && r.body.status === 'queued' && r.cookie === null, JSON.stringify(r.body));
      for (let i = 0; i < 60 && (await pc.getBalance({ address: P7 })) === 0n; i++) await sleep(200);
      const again = await post('/gas', { address: P7, round: ref(gasRound), pow });
      check(G2, 'a proof of work works once', again.status === 403, JSON.stringify(again.body));
    }
    // Round 1: W1 funds a second profile (P2, also funded by W2 in round 0), W5 funds P6, and W3 copies W4's data
    // (P4's encrypted address) into its own deposit: it can only credit P4 with W3's money.
    const round1Tx = [
      { w: 0, p: 1, amount: usdc(15) },
      { w: 4, p: 5, amount: usdc(30) },
    ];
    for (const d of round1Tx) {
      const cBefore = await cOf(wallets[d.w]);
      await wallets[d.w].sdk.createToken(addrs.cUSDC).confidentialTransferAndCall(addrs.vault, d.amount, await dataFor(wallets[d.w], profiles[d.p].account.address));
      check(G1, `${wallets[d.w].name} deposited ${fmtUsdc(d.amount)} into round ${R0 + 1n}`, (await cOf(wallets[d.w])) === cBefore - d.amount);
    }
    await wallets[2].sdk.createToken(addrs.cUSDC).confidentialTransferAndCall(addrs.vault, usdc(5), datas.get(3)!);
    round1Tx.push({ w: 2, p: 3, amount: usdc(5) });
    depositTx.push(...round1Tx);
    const R1 = R0 + 1n;
    {
      const cur = await read<readonly [boolean, bigint]>(addrs.vault, vaultAbi, 'currentDepositRound');
      check(G1, 'the next deposit after a close opens a new round', cur[0] && cur[1] === R1);
    }
    await aclSlots(G1, `deposit round ${R1}`, await slotHandles('deposit', R1, 3));
    await closeByKeeper(R1);

    // Every profile claims both rounds (the app claims every round, matched or not: P2-H-01).
    const want0 = [40, 25, 30, 20, 50, 0, 0].map((n) => usdc(n));
    const want = [40, 40, 30, 25, 50, 30, 0].map((n) => usdc(n));
    const claimTx: Hex[] = [];
    const claim1Tx: Hex[] = [];
    for (const [i, p] of profiles.entries()) {
      const { hash } = await asProfile(p, () => send(p.s, { address: addrs.vault, abi: vaultAbi, functionName: 'claimDepositRound', args: [R0] }));
      claimTx.push(hash);
      const got = await vaultOf(p);
      check(G2, `${p.name} claimed exactly what round ${R0} holds for it`, got === want0[i], `${fmtUsdc(got)} (want ${fmtUsdc(want0[i])})`);
    }
    for (const [i, p] of profiles.entries()) {
      const { hash } = await asProfile(p, () => send(p.s, { address: addrs.vault, abi: vaultAbi, functionName: 'claimDepositRound', args: [R1] }));
      claim1Tx.push(hash);
      const got = await vaultOf(p);
      check(G2, `${p.name} after round ${R1}: exactly what was deposited for it`, got === want[i], `${fmtUsdc(got)} (want ${fmtUsdc(want[i])})`);
    }
    {
      const { hash } = await send(profiles[0].s, { address: addrs.vault, abi: vaultAbi, functionName: 'claimDepositRound', args: [R0] });
      check(G2, 'claiming twice credits 0', (await vaultOf(profiles[0])) === want[0]);
      const all = await Promise.all(claimTx.map(shape));
      const shapes = [...new Set(all)];
      check(
        G2,
        'every first claim has the same events and shape, matched or not (P6, P7 matched nothing)',
        shapes.length === 1,
        `${all.length} claims, ${shapes.length} shape(s)${shapes.length > 1 ? `: ${all.map((x, i) => `${profiles[i].name}=${shapes.indexOf(x)}`).join(' ')}` : ''}`,
      );
      const all1 = new Set(await Promise.all(claim1Tx.map(shape)));
      check(G2, `every claim of round ${R1} has the same events and shape, matched or not`, all1.size === 1, `${claim1Tx.length} claims, ${all1.size} shape(s)`);
      // A repeated claim skips one thing only: initializing the profile's vault balance (a TrivialEncrypt of 0),
      // which is public anyway (whether balanceOf(profile) already has a handle).
      const again = (await shape(hash)).split('|');
      const first = all[0].split('|');
      const trivial = toEventSelector('TrivialEncrypt(address,uint256,uint8,bytes32)');
      const k = first.findIndex((x, i) => x !== again[i]);
      const onlyInit =
        first.length === again.length + 1 &&
        k >= 0 &&
        first[k].includes(trivial) &&
        [...first.slice(0, k), ...first.slice(k + 1)].join('|') === again.join('|');
      check(G2, 'a repeated claim differs only by the (public) balance initialization', onlyInit, `${first.length} vs ${again.length} events`);
      check(G2, "copying another deposit's data credits that profile with your money", (await vaultOf(profiles[3])) === usdc(25), 'P4 got W4 20 + W3 5');
    }
    {
      // P2-R-02: one transaction claims several rounds (claimDepositRounds, total slots <= maxRoundSize).
      const batches = claimBatches([{ id: R0, slots: info.slots }, { id: R1, slots: 3 }], Number(maxRound));
      const pack = claimBatches(
        [30, 15, 5, 40, 1].map((n, i) => ({ id: BigInt(i), slots: n })),
        40,
      );
      check(G2, 'claimBatches packs rounds up to maxRoundSize slots per batch', batches.length === 1 && JSON.stringify(pack.map((b) => b.map(Number))) === '[[0],[1,2],[3],[4]]', JSON.stringify(pack.map((b) => b.map(Number))));
      const p = profiles[6];
      const { receipt } = await asProfile(p, () => send(p.s, { address: addrs.vault, abi: vaultAbi, functionName: 'claimDepositRounds', args: [batches[0]] }));
      const claimed = parseEventLogs({ abi: vaultAbi, logs: receipt.logs, eventName: 'DepositRoundClaimed' });
      check(G2, `claimDepositRounds([${batches[0].join(', ')}]) claims both rounds in one transaction (P7: credits 0)`, claimed.length === 2 && (await vaultOf(p)) === want[6], `${claimed.length} DepositRoundClaimed, gas ${receipt.gasUsed}`);
      await expectRevert(G2, 'an empty batch reverts CubraVaultBatchTooLarge', () => send(p.s, { address: addrs.vault, abi: vaultAbi, functionName: 'claimDepositRounds', args: [[]] }), 'CubraVaultBatchTooLarge');
    }
    {
      // P2-R-02 / P2-M-04 recheck: an address the vault shows in the named round (it claimed it) is never counted
      // per round; a fresh address is. A second relayer with no room for unverified top-ups shows both.
      const tight = new Relayer({
        sender: { publicClient: pc, walletClient: walletClientFor(net, relayerA), account: relayerA },
        config: relayerConfig(31337, {}, { unverifiedGasRoundFactor: 0, listenPort: 0 }),
        vault: addrs.vault,
        cUSDC: addrs.cUSDC,
        refuse: [addrs.vault, addrs.markets, addrs.cUSDC, addrs.USDC, relayerA.address],
        sdk: () => sdkFor(net, pc, walletClientFor(net, relayerA)),
        log: makeLogger('relayer2'),
      });
      const ask = async (a: Address) => {
        const pow = await solvePow(await tight.challenge('gas', a, 'deposit', R0));
        return tight.requestGas({ address: a, round: { kind: 'deposit', id: Number(R0) }, pow }).then(
          (r) => `ok ${r.status}`,
          (e) => `refused ${e.status}`,
        );
      };
      const fresh = privateKeyToAccount(generatePrivateKey()).address;
      const [mine, theirs] = [await ask(profiles[0].account.address), await ask(fresh)];
      const bitsMine = (await tight.challenge('gas', profiles[0].account.address, 'deposit', R0)).bits;
      const bitsFresh = (await tight.challenge('gas', fresh, 'deposit', R0)).bits;
      check(
        G2,
        'gas for a profile that claimed the round is exempt from the per-round quota; a stranger is not, and works harder',
        mine.startsWith('ok') && theirs === 'refused 429' && bitsFresh > bitsMine,
        `claimer: ${mine}, stranger: ${theirs}; work ${bitsMine} vs ${bitsFresh} bits`,
      );
      await tight.stop();
    }
    await aclSlots(G2, `deposit rounds ${R0} and ${R1} (after claims)`, [
      ...(await slotHandles('deposit', R0, info.slots)),
      ...(await slotHandles('deposit', R1, 3)),
    ]);
    const R2 = R1 + 1n; // below minRoundSize: stays open, refunded once stuck (section 4b)
    {
      // A round below minRoundSize never closes, even after the window.
      await wallets[0].sdk.createToken(addrs.cUSDC).confidentialTransferAndCall(addrs.vault, usdc(1), await dataFor(wallets[0], profiles[0].account.address));
      const cur = await read<readonly [boolean, bigint]>(addrs.vault, vaultAbi, 'currentDepositRound');
      const r2 = await depositRound(pc, addrs.vault, cur[1]);
      await warpTo(net.rpcUrl, pc, r2.openedAt + roundWindow + 1n);
      const after = await depositRound(pc, addrs.vault, cur[1]);
      check(G1, `round ${R2} opens with W1's 1 USDC`, cur[0] && cur[1] === R2 && r2.slots === 1);
      check(G1, `a round below minRoundSize (${minRound}) is never closable`, !after.closable && !after.closed && !after.refundable);
    }

    // ---- 3. profiles bet; the market settles; the keeper claims for every profile
    const G3 = 'bet';
    const now = await chainNow(pc);
    await send(admin.s, {
      address: addrs.markets,
      abi: marketsAbi,
      functionName: 'createImported',
      args: ['E2E Phase 2: do profiles settle?', 'Tech', now + 7200n, 'e2e phase 2'],
    });
    const id = (await read<bigint>(addrs.markets, marketsAbi, 'marketCount')) - 1n;
    await rpc(net.rpcUrl, 'evm_mine', []);
    const plan = [
      { p: 0, yes: true, amount: usdc(10) },
      { p: 1, yes: false, amount: usdc(8) },
      { p: 2, yes: true, amount: usdc(12) },
      { p: 3, yes: false, amount: usdc(6) },
      { p: 4, yes: true, amount: usdc(20) },
      { p: 5, yes: false, amount: usdc(9) },
    ];
    for (const b of plan) {
      const p = profiles[b.p];
      const e = await encrypt(
        p,
        [
          { type: 'ebool', value: b.yes },
          { type: 'euint64', value: b.amount },
        ],
        addrs.markets,
        p.account.address,
      );
      await asProfile(p, () =>
        send(p.s, { address: addrs.markets, abi: marketsAbi, functionName: 'betHidden', args: [id, e.encryptedValues[0], e.encryptedValues[1], e.inputProof] }),
      );
    }
    {
      const p4 = profiles[3];
      const e = await encrypt(
        p4,
        [
          { type: 'ebool', value: true },
          { type: 'euint64', value: usdc(1) },
        ],
        addrs.markets,
        p4.account.address,
      );
      await expectRevert(G3, "P5 can't reuse P4's encrypted bet (inputs are bound to the profile)", () =>
        send(profiles[4].s, {
          address: addrs.markets,
          abi: marketsAbi,
          functionName: 'betHidden',
          args: [id, e.encryptedValues[0], e.encryptedValues[1], e.inputProof],
        }),
      );
    }
    await warpTo(net.rpcUrl, pc, now + 7201n);
    await send(oracle.s, { address: addrs.markets, abi: marketsAbi, functionName: 'resolve', args: [id, true] });
    for (let i = 0; i < 10; i++) {
      const r = await keeper.pass();
      if (r.errors.length) log.warn(`keeper: ${r.errors.map((e) => `${e.action}: ${e.reason}`).join('; ')}`);
      const m = await read<any>(addrs.markets, marketsAbi, 'getMarket', [id]);
      const pos = await Promise.all(
        plan.map((b) => read<readonly [Hex, Hex, boolean]>(addrs.markets, marketsAbi, 'positionOf', [id, profiles[b.p].account.address])),
      );
      if (Number(m.state) === MarketState.Settled && pos.every((x) => x[2])) break;
    }
    const poolYes = plan.filter((b) => b.yes).reduce((s, b) => s + b.amount, 0n);
    const total = plan.reduce((s, b) => s + b.amount, 0n);
    const q = multiplier(total, poolYes, BigInt(await read<number>(addrs.markets, marketsAbi, 'feeBps')));
    const balance = want.slice();
    for (const b of plan) {
      const p = profiles[b.p];
      const payout = b.yes ? (b.amount * q) >> F : 0n;
      balance[b.p] = balance[b.p] - b.amount + payout;
      const got = await vaultOf(p);
      check(G3, `${p.name} settled and claimed by the keeper: balance matches`, got === balance[b.p], `${fmtUsdc(got)} (want ${fmtUsdc(balance[b.p])})`);
    }

    // ---- 4. withdrawal rounds: cUSDC and USDC, to one-time addresses; the relayer pays out
    const G4 = 'withdraw';
    const W = [
      { p: 0, toUSDC: false, amount: usdc(30), moves: true },
      { p: 2, toUSDC: false, amount: usdc(1000), moves: false }, // over balance: debits 0
      { p: 3, toUSDC: false, amount: usdc(10), moves: true },
      { p: 1, toUSDC: true, amount: usdc(20), moves: true },
      { p: 4, toUSDC: true, amount: usdc(15), moves: true },
      { p: 5, toUSDC: true, amount: usdc(5), moves: true },
    ];
    const reqTx: Hex[] = [];
    for (const w of W) {
      const p = profiles[w.p];
      const e = await encrypt(
        p,
        [
          { type: 'euint64', value: w.amount },
          { type: 'eaddress', value: dest(w.p).address },
        ],
        addrs.vault,
        p.account.address,
      );
      const { hash } = await asProfile(p, () =>
        send(p.s, {
          address: addrs.vault,
          abi: vaultAbi,
          functionName: 'requestWithdrawal',
          args: [e.encryptedValues[0], e.encryptedValues[1], w.toUSDC, e.inputProof],
        }),
      );
      reqTx.push(hash);
      if (w.moves) balance[w.p] -= w.amount;
    }
    const [cw, uw] = await Promise.all([false, true].map((m) => read<readonly [boolean, bigint]>(addrs.vault, vaultAbi, 'currentWithdrawalRound', [m])));
    check(G4, 'one open withdrawal round per mode, ids shared across modes', cw[0] && uw[0] && cw[1] !== uw[1], `cUSDC round ${cw[1]}, USDC round ${uw[1]}`);
    for (const w of W)
      check(
        G4,
        `${profiles[w.p].name} vault debited${w.moves ? '' : ' 0 (over balance, no revert)'}`,
        (await vaultOf(profiles[w.p])) === balance[w.p],
        fmtUsdc(balance[w.p]),
      );
    {
      const e = await encrypt(
        profiles[0],
        [
          { type: 'euint64', value: usdc(1) },
          { type: 'eaddress', value: dest(0, 1).address },
        ],
        addrs.vault,
        profiles[0].account.address,
      );
      await expectRevert(G4, "another profile can't reuse P1's withdrawal input", () =>
        send(profiles[1].s, {
          address: addrs.vault,
          abi: vaultAbi,
          functionName: 'requestWithdrawal',
          args: [e.encryptedValues[0], e.encryptedValues[1], false, e.inputProof],
        }),
      );
    }
    {
      // One slot per profile per withdrawal round (and mode).
      const e = await encrypt(
        profiles[0],
        [
          { type: 'euint64', value: usdc(1) },
          { type: 'eaddress', value: dest(0, 1).address },
        ],
        addrs.vault,
        profiles[0].account.address,
      );
      await expectRevert(
        G4,
        'a second request by the same profile into the open round reverts (one slot per profile)',
        () =>
          send(profiles[0].s, {
            address: addrs.vault,
            abi: vaultAbi,
            functionName: 'requestWithdrawal',
            args: [e.encryptedValues[0], e.encryptedValues[1], false, e.inputProof],
          }),
        'CubraVaultAlreadyInRound',
      );
    }
    /** What the app does: the one-time key signs Payout(round, destination); "open": any address, heavier work. */
    const payDest = async (round: bigint, d: PrivateKeyAccount, how: 'signed' | 'open' = 'signed') =>
      post(
        '/payout',
        how === 'signed'
          ? {
              round: Number(round),
              destination: d.address,
              signature: await d.signTypedData(payoutTypedData(31337, addrs.vault, round, d.address)),
              pow: await powFor('payout', d.address, { kind: 'withdrawal', id: round }),
            }
          : { round: Number(round), destination: d.address, pow: await powFor('payout-open', d.address, { kind: 'withdrawal', id: round }) },
      );
    {
      const r = await payDest(cw[1], dest(0));
      check(G4, 'payout before close is refused (the relayer never closes a round for a payout)', r.status === 409, JSON.stringify(r.body));
      const d = dest(0);
      const wrong = await dest(0, 1).signTypedData(payoutTypedData(31337, addrs.vault, cw[1], d.address));
      const bad = await post('/payout', { round: Number(cw[1]), destination: d.address, signature: wrong, pow: await powFor('payout', d.address) });
      const light = await post('/payout', { round: Number(cw[1]), destination: d.address, pow: await powFor('payout', d.address) });
      const none = await post('/payout', { round: Number(cw[1]), destination: d.address });
      check(
        G4,
        "/payout refuses another key's signature, an unsigned payout with the light work, and no work at all",
        bad.status === 403 && light.status === 403 && none.status === 400,
        `${bad.status}, ${light.status}, ${none.status}`,
      );
    }
    const wc = await withdrawalRound(pc, addrs.vault, cw[1]);
    const wu = await withdrawalRound(pc, addrs.vault, uw[1]);
    await warpTo(net.rpcUrl, pc, (wc.openedAt > wu.openedAt ? wc.openedAt : wu.openedAt) + roundWindow + 1n);
    const closedBefore = relayer.health().roundsClosed;
    await relayer.tick();
    const byRelayer = relayer.health().roundsClosed - closedBefore;
    const wcA = await withdrawalRound(pc, addrs.vault, cw[1]);
    const wuA = await withdrawalRound(pc, addrs.vault, uw[1]);
    check(
      G4,
      'the relayer closed both withdrawal rounds',
      wcA.closed && wuA.closed && !wcA.toUSDC && wuA.toUSDC,
      `cUSDC ${wcA.slots} slots, USDC ${wuA.slots} slots; ${byRelayer} closed by this relayer's tick`,
    );
    await aclSlots(G4, `withdrawal rounds ${cw[1]} and ${uw[1]}`, [
      ...(await slotHandles('withdrawal', cw[1], wcA.slots)),
      ...(await slotHandles('withdrawal', uw[1], wuA.slots)),
    ]);

    const payTx: Hex[] = [];
    const stranger = withdrawalAccount(profKeys[6], 0); // P7's one-time address: no slot anywhere
    {
      // P2-M-04 recheck (relayer-dos.mts): fresh keys sign payouts to themselves. They are paid 0 and can't use up
      // the round: the budget is 2 x maxRoundSize, and the work grows with each doubling past the round's slots.
      const early = await relayer.challenge('payout', stranger.address, 'withdrawal', cw[1]);
      const earlyPow = await solvePow(early); // solved at today's difficulty, sent after the junk
      let junkPaid = 0;
      for (let i = 0; i < 2 * wcA.liveSlots; i++) {
        const j = privateKeyToAccount(generatePrivateKey());
        const pow = await solvePow(await (await fetch(`${RELAYER}/pow?route=payout&subject=${j.address}&kind=withdrawal&round=${cw[1]}`)).json());
        const r = await post('/payout', {
          round: Number(cw[1]),
          destination: j.address,
          signature: await j.signTypedData(payoutTypedData(31337, addrs.vault, cw[1], j.address)),
          pow,
        });
        if (r.status === 200) junkPaid++;
      }
      const after = (await relayer.challenge('payout', stranger.address, 'withdrawal', cw[1])).bits;
      const stale = await post('/payout', {
        round: Number(cw[1]),
        destination: stranger.address,
        signature: await stranger.signTypedData(payoutTypedData(31337, addrs.vault, cw[1], stranger.address)),
        pow: earlyPow,
      });
      check(
        G4,
        `${junkPaid} junk signed payouts later, the round's work is harder (${early.bits} -> ${after} bits) and work solved before is refused`,
        junkPaid === 2 * wcA.liveSlots && after > early.bits && stale.status === 403,
        `${stale.status} ${JSON.stringify(stale.body).slice(0, 90)}`,
      );
    }
    for (const w of W) {
      const d = dest(w.p);
      const name = profiles[w.p].name;
      const usdcBefore = await usdcOf(d.address);
      const round = w.toUSDC ? uw[1] : cw[1];
      const wantAmt = w.moves ? w.amount : 0n;
      if (w.p === 4 || w.p === 5) {
        // A third party (here the keeper's key) calls payOut itself; the relayer finishes the unwrap from chain
        // state: /finalize for P6, its own tick (PaidOut logs + unwrapRequestOf) for P5 (P2-M-05).
        const { hash } = await send(keeperA.s, { address: addrs.vault, abi: vaultAbi, functionName: 'payOut', args: [round, d.address] });
        payTx.push(hash);
        const id = await read<Hex>(addrs.vault, vaultAbi, 'unwrapRequestOf', [round, d.address]);
        const fin0 = relayer.health().unwrapsFinalized;
        if (w.p === 5) {
          const r = await post('/finalize', { round: Number(round), destination: d.address });
          check(
            G4,
            `/finalize finishes ${name}'s USDC payout after a third party's payOut (unwrap id read on-chain)`,
            id !== ZERO && r.status === 200 && (r.body.status === 'finalized' || r.body.status === 'already-finalized'),
            `${r.status} ${JSON.stringify(r.body).slice(0, 100)}${r.body.status === 'already-finalized' ? ' (a dev:stack relayer was first)' : ''}`,
          );
          const r2 = await post('/finalize', { round: Number(round), destination: d.address });
          check(G4, '  a second /finalize answers already-finalized', r2.status === 200 && r2.body.status === 'already-finalized', JSON.stringify(r2.body));
        } else {
          await relayer.tick();
          check(
            G4,
            `the relayer's tick finds ${name}'s third-party payout and finalizes it (no request needed)`,
            id !== ZERO && (await usdcOf(d.address)) - usdcBefore === wantAmt,
            `${relayer.health().unwrapsFinalized - fin0} finalized by this relayer, ${relayer.health().pendingUnwraps} pending`,
          );
        }
      } else {
        const r = await payDest(round, d);
        check(
          G4,
          `relayer paid ${name}'s one-time address (signed by its key)`,
          r.status === 200 && r.body.status === 'paid' && (!w.toUSDC || !!r.body.finalizeTx),
          `${r.status} ${JSON.stringify(r.body).slice(0, 120)}`,
        );
        if (r.body.payoutTx) payTx.push(r.body.payoutTx);
      }
      if (w.toUSDC) {
        const got = (await usdcOf(d.address)) - usdcBefore;
        check(G4, `  ${fmtUsdc(wantAmt)} USDC arrived (public, as any unshield)`, got === wantAmt, fmtUsdc(got));
      } else {
        const da = await actorOf(pc, `D${w.p + 1}`, d);
        const got = await cOf(da);
        da.sdk.terminate();
        check(G4, `  ${fmtUsdc(wantAmt)} cUSDC arrived (encrypted; the one-time key decrypts it)`, got === wantAmt, fmtUsdc(got));
      }
    }
    {
      const again = await payDest(cw[1], dest(0));
      check(G4, 'paying a destination again is refused by the relayer', again.status === 409, JSON.stringify(again.body));
      await expectRevert(
        G4,
        'and a second payOut called directly reverts (each destination is paid at most once)',
        () => send(keeperA.s, { address: addrs.vault, abi: vaultAbi, functionName: 'payOut', args: [cw[1], dest(0).address] }),
        'CubraVaultAlreadyPaid',
      );
      for (const [round, label] of [
        [cw[1], 'cUSDC'],
        [uw[1], 'USDC'],
      ] as const) {
        const u0 = await usdcOf(stranger.address);
        const r = await payDest(round, stranger, 'open');
        if (r.body.payoutTx) payTx.push(r.body.payoutTx);
        const sa = await actorOf(pc, 'stranger', stranger);
        const c0 = await cOf(sa);
        sa.sdk.terminate();
        check(
          G4,
          `an unsigned payout (heavier work) to an address with no slot moves 0 (${label} round)`,
          r.status === 200 && c0 === 0n && (await usdcOf(stranger.address)) === u0,
          `${r.status} cUSDC ${fmtUsdc(c0)}, USDC +${fmtUsdc((await usdcOf(stranger.address)) - u0)}`,
        );
      }
      const shapes = new Set(
        await Promise.all(
          payTx
            .filter((_, i) => (W[i]?.toUSDC ?? false) === false)
            .slice(0, 3)
            .map(shape),
        ),
      );
      check(G4, 'cUSDC payouts have the same events and shape, whatever they moved', shapes.size === 1, `${shapes.size} shape(s)`);
      const uShapes = new Set(await Promise.all([...payTx.slice(3, 6), payTx[payTx.length - 1]].map(shape)));
      check(G4, 'USDC payouts (payOut) have the same events and shape, a stranger included', uShapes.size === 1, `${uShapes.size} shape(s) over 4 payouts`);
    }
    for (const [i, p] of profiles.entries()) check(G4, `${p.name} final vault balance matches`, (await vaultOf(p)) === balance[i], fmtUsdc(balance[i]));
    {
      // A one-time address can ask for gas too (to move its cUSDC on).
      const d1 = dest(0).address;
      await ensureGas(d1, { kind: 'withdrawal', id: cw[1] });
      check(G4, 'a one-time address gets gas from the relayer', (await pc.getBalance({ address: d1 })) >= (await relayer.levels()).threshold);
    }

    // ---- 4b. stuck rounds: a round that never reaches minRoundSize is taken back after stuckTimeout
    const G6 = 'stuck';
    {
      const stuck = await read<bigint>(addrs.vault, vaultAbi, 'stuckTimeout');
      const p = profiles[0];
      const e = await encrypt(
        p,
        [
          { type: 'euint64', value: usdc(2) },
          { type: 'eaddress', value: dest(0, 2).address },
        ],
        addrs.vault,
        p.account.address,
      );
      await asProfile(p, () =>
        send(p.s, { address: addrs.vault, abi: vaultAbi, functionName: 'requestWithdrawal', args: [e.encryptedValues[0], e.encryptedValues[1], false, e.inputProof] }),
      );
      const [, wid] = await read<readonly [boolean, bigint]>(addrs.vault, vaultAbi, 'currentWithdrawalRound', [false]);
      check(G6, `P1 alone in cUSDC withdrawal round ${wid}: 2 USDC debited`, (await vaultOf(p)) === balance[0] - usdc(2));
      const d0 = await depositRound(pc, addrs.vault, R2);
      const w0 = await withdrawalRound(pc, addrs.vault, wid);
      await expectRevert(
        G6,
        'refunding before stuckTimeout reverts',
        () => send(wallets[0].s, { address: addrs.vault, abi: vaultAbi, functionName: 'refundDeposit', args: [R2] }),
        'CubraVaultNotStuck',
      );
      await warpTo(net.rpcUrl, pc, (d0.openedAt > w0.openedAt ? d0.openedAt : w0.openedAt) + stuck + 1n);
      const [d1, w1] = [await depositRound(pc, addrs.vault, R2), await withdrawalRound(pc, addrs.vault, wid)];
      check(G6, `after stuckTimeout (${stuck} s) both rounds read refundable, still not closed`, d1.refundable && w1.refundable && !d1.closed && !w1.closed);
      const c0 = await cOf(wallets[0]);
      await send(wallets[0].s, { address: addrs.vault, abi: vaultAbi, functionName: 'refundDeposit', args: [R2] });
      check(G6, `W1 takes its 1 USDC back from deposit round ${R2} as cUSDC (refundDeposit)`, (await cOf(wallets[0])) === c0 + usdc(1));
      await expectRevert(
        G6,
        'a second refund reverts',
        () => send(wallets[0].s, { address: addrs.vault, abi: vaultAbi, functionName: 'refundDeposit', args: [R2] }),
        'CubraVaultNoSlot',
      );
      await expectRevert(
        G6,
        'a wallet with no slot in the round cannot refund',
        () => send(wallets[1].s, { address: addrs.vault, abi: vaultAbi, functionName: 'refundDeposit', args: [R2] }),
        'CubraVaultNoSlot',
      );
      await asProfile(p, () => send(p.s, { address: addrs.vault, abi: vaultAbi, functionName: 'cancelWithdrawal', args: [wid] }));
      check(G6, 'P1 cancels its stuck withdrawal: the 2 USDC are back in its vault balance', (await vaultOf(p)) === balance[0], fmtUsdc(balance[0]));
      const ds = await read<readonly [boolean, boolean]>(addrs.vault, vaultAbi, 'depositSlotOf', [R2, wallets[0].account.address]);
      const ws = await read<readonly [boolean, boolean]>(addrs.vault, vaultAbi, 'withdrawalSlotOf', [wid, p.account.address]);
      check(G6, 'depositSlotOf and withdrawalSlotOf show the slots as taken back', ds[0] && ds[1] && ws[0] && ws[1]);
      const [d2, w2] = [await depositRound(pc, addrs.vault, R2), await withdrawalRound(pc, addrs.vault, wid)];
      check(G6, 'taken-back slots no longer count as live (P2-R-01)', d2.liveSlots === 0 && w2.liveSlots === 0 && d2.slots === 1 && !d2.closable, `deposit ${d2.liveSlots}/${d2.slots}, withdrawal ${w2.liveSlots}/${w2.slots}`);
      await wallets[1].sdk.createToken(addrs.cUSDC).confidentialTransferAndCall(addrs.vault, usdc(1), await dataFor(wallets[1], profiles[1].account.address));
      const cur = await read<readonly [boolean, bigint]>(addrs.vault, vaultAbi, 'currentDepositRound');
      check(G6, 'a stuck round takes no new slots: the next deposit opens a fresh round', cur[0] && cur[1] > R2 && (await depositRound(pc, addrs.vault, R2)).slots === 1, `deposit went to round ${cur[1]}`);
      await aclSlots(G6, `stuck rounds ${R2} (deposit) and ${wid} (withdrawal)`, [...(await slotHandles('deposit', R2, 1)), ...(await slotHandles('withdrawal', wid, 1))]);
    }

    // ---- 5. no link on-chain
    const G5 = 'unlinkable';
    const endBlock = await pc.getBlockNumber({ cacheTime: 0 });
    const funded = new Map<string, Set<string>>(); // wallet -> profiles it funded
    for (const d of depositTx) {
      const w = wallets[d.w].account.address;
      if (!funded.has(w)) funded.set(w, new Set());
      funded.get(w)!.add(profiles[d.p].account.address);
    }
    const pairs: [string, Address, Address][] = [];
    for (const [w, ps] of funded) for (const p of ps) pairs.push(['wallet-profile', w as Address, p as Address]);
    for (const [i, w] of wallets.entries()) pairs.push(['wallet-own profile', w.account.address, profiles[i].account.address]);
    pairs.push(['profile-destination', profiles[0].account.address, dest(0, 2).address]);
    for (const w of W) {
      pairs.push(['profile-destination', profiles[w.p].account.address, dest(w.p).address]);
      for (const ww of wallets) pairs.push(['wallet-destination', ww.account.address, dest(w.p).address]);
    }
    let skippedProofs = 0;
    const profileSet = new Set(profiles.map((p) => p.account.address.toLowerCase()));
    const scan = async (from: bigint, to: bigint) => {
      const hits: string[] = [];
      let txs = 0;
      const fromRelayer = new Set<string>();
      const badFunding: string[] = [];
      for (let b = from; b <= to; b++) {
        const blk = await pc.getBlock({ blockNumber: b, includeTransactions: true });
        for (const tx of blk.transactions as any[]) {
          txs++;
          const rc = await pc.getTransactionReceipt({ hash: tx.hash });
          // Cleartext mock: an input proof carries its plaintext, in the calldata and in the FHEVM executor's
          // VerifyInput event, which echoes the proof. Skip exactly those bytes (on testnet they are ciphertexts).
          const strip = (x: string) => {
            let y = x.toLowerCase();
            for (const pr of proofs)
              if (y.includes(pr)) {
                y = y.split(pr).join('');
                skippedProofs++;
              }
            return y;
          };
          const input = strip(String(tx.input));
          const logText = rc.logs.map((l) => [l.address, ...l.topics, strip(l.data)].join(' '));
          const text = [String(tx.from), String(tx.to ?? ''), input, ...logText].join(' ').toLowerCase();
          for (const [kind, a, z] of pairs)
            if (text.includes(hex40(a)) && text.includes(hex40(z))) {
              const where = (x: Address) =>
                [
                  String(tx.from).toLowerCase().includes(hex40(x)) ? 'from' : '',
                  String(tx.to ?? '')
                    .toLowerCase()
                    .includes(hex40(x))
                    ? 'to'
                    : '',
                  input.includes(hex40(x)) ? 'calldata' : '',
                  ...rc.logs.filter((_, i) => logText[i].includes(hex40(x))).map((l) => `log ${l.address.slice(0, 8)}:${l.topics[0]?.slice(0, 10)}`),
                ]
                  .filter(Boolean)
                  .join('+');
              hits.push(`${kind} in tx ${tx.hash.slice(0, 10)} (block ${b}; ${where(a)} / ${where(z)})`);
            }
          if (tx.to && profileSet.has(String(tx.to).toLowerCase()) && tx.value > 0n) {
            if (String(tx.from).toLowerCase() === relayerA.address.toLowerCase()) fromRelayer.add(String(tx.to).toLowerCase());
            else badFunding.push(`${tx.from.slice(0, 8)} -> ${tx.to.slice(0, 8)}`);
          }
        }
      }
      return { hits, txs, fromRelayer, badFunding };
    };
    const { hits, txs, fromRelayer, badFunding } = await scan(startBlock, endBlock);
    let reqEnd = proxy.bodies.length;
    check(
      G5,
      'no transaction or event names both a wallet and a profile it funded (or its own profile)',
      !hits.some((h) => h.startsWith('wallet-')),
      hits.filter((h) => h.startsWith('wallet-')).join('; ') ||
        `${txs} transactions and their events scanned, ${pairs.filter((p) => p[0].startsWith('wallet-')).length} pairs`,
    );
    check(
      G5,
      'no transaction or event names both a profile and its withdrawal address',
      !hits.some((h) => h.startsWith('profile-')),
      hits.filter((h) => h.startsWith('profile-')).join('; ') || 'none',
    );
    check(
      G5,
      'profiles got BNB only from the relayer, never from a wallet',
      badFunding.length === 0 && fromRelayer.size === profiles.length,
      badFunding.join('; ') || `${fromRelayer.size}/${profiles.length} profiles funded by the relayer; ${topUpCalls} top-up request(s)`,
    );
    {
      // The scan must catch a real link: under a snapshot, W1 sends P1 some BNB and names P1 in calldata.
      reqEnd = proxy.bodies.length; // the request check (below) covers everything before this self-test
      const snap = (await rpc(net.rpcUrl, 'evm_snapshot', [])) as string;
      try {
        const from = (await pc.getBlockNumber({ cacheTime: 0 })) + 1n;
        const w1 = wallets[0];
        const h = await w1.s.walletClient.sendTransaction({ account: w1.account, chain: w1.s.walletClient.chain, to: profiles[0].account.address, value: 1n });
        await pc.waitForTransactionReceipt({ hash: h });
        await send(w1.s, { address: addrs.USDC, abi: erc20Abi, functionName: 'approve', args: [profiles[1].account.address, 1n] });
        const t = await scan(from, await pc.getBlockNumber({ cacheTime: 0 }));
        check(
          G5,
          'the scan catches a real link (self-test: W1 pays P1, W1 approves P2)',
          t.hits.filter((x) => x.startsWith('wallet-')).length >= 2 && t.badFunding.length === 1,
          `${t.hits.length} hit(s), ${t.badFunding.length} wallet top-up`,
        );
      } finally {
        await rpc(net.rpcUrl, 'evm_revert', [snap]);
      }
    }
    {
      // P2-H-02: no single RPC request from the app side names both ends of a pair.
      const stripReq = (x: string) => {
        let y = x.toLowerCase();
        for (const pr of proofs) if (y.includes(pr)) y = y.split(pr).join('');
        return y;
      };
      const method = (b: string) => {
        try {
          const j = JSON.parse(b);
          return Array.isArray(j) ? `batch of ${j.length}` : String(j.method);
        } catch {
          return '?';
        }
      };
      const reqHits = (bodies: string[]) => {
        const out: string[] = [];
        for (const [i, b] of bodies.entries()) {
          const t = stripReq(b);
          for (const [kind, a, z] of pairs)
            if (t.includes(hex40(a)) && t.includes(hex40(z))) {
              out.push(`${kind} in request #${i} (${method(b)})`);
              if (process.env.CUBRA_E2E_DUMP) log.info(`DUMP ${kind} ${a} ${z}: ${t}`);
            }
        }
        return out;
      };
      const n = reqEnd;
      const hits = reqHits(proxy.bodies.slice(0, n));
      check(
        G5,
        'no single RPC request from the app side names both a wallet and its profile, or a profile and its withdrawal address',
        hits.length === 0,
        hits.slice(0, 4).join('; ') || `${n} requests from wallets, profiles, one-time addresses and their SDKs checked`,
      );
      const body = JSON.stringify([
        { jsonrpc: '2.0', id: 1, method: 'eth_getBalance', params: [wallets[0].account.address, 'latest'] },
        { jsonrpc: '2.0', id: 2, method: 'eth_getBalance', params: [profiles[0].account.address, 'latest'] },
      ]);
      await (await fetch(proxy.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body })).text();
      const t = reqHits(proxy.bodies.slice(n));
      check(
        G5,
        "the request check catches a real link (self-test: the scan self-test's requests, and one batch asking for W1's and P1's balances)",
        t.length >= 3,
        `${t.length} hit(s)`,
      );
    }
    log.info(
      `link scan: skipped ${skippedProofs} copies of this run's input proofs (calldata and VerifyInput events; local cleartext mock: proofs carry plaintext; on testnet they are ciphertexts)`,
    );
    {
      const pub = await pc.getLogs({ address: addrs.acl, event: aclAbi.find((x: any) => x.name === 'AllowedForDecryption') as any, fromBlock: startBlock });
      const unwraps = new Set<string>();
      for (const h of payTx) {
        const rc = await pc.getTransactionReceipt({ hash: h });
        for (const l of parseEventLogs({ abi: cTokenAbi, logs: rc.logs, eventName: 'UnwrapRequested' }))
          if (l.address.toLowerCase() === addrs.cUSDC.toLowerCase()) unwraps.add(String(l.args.amount).toLowerCase());
      }
      const odd = pub.filter(
        (l: any) =>
          !(l.args.handlesList as Hex[]).every((h) => unwraps.has(h.toLowerCase())) || String(l.args.caller).toLowerCase() !== addrs.cUSDC.toLowerCase(),
      );
      check(
        G5,
        'the only public decryptions are USDC payout amounts, made public by cUSDC itself',
        odd.length === 0,
        `${pub.length} AllowedForDecryption event(s), all from cUSDC unwraps of USDC payouts`,
      );
    }
    for (const a of [admin, oracle, keeperA, ...wallets, ...profiles]) a.sdk.terminate();
  } finally {
    for (const f of cleanup.reverse()) await Promise.resolve(f()).catch(() => undefined);
    if (snapshot) {
      const ok = await rpc(net.rpcUrl, 'evm_revert', [snapshot]).catch(() => false);
      log.info(ok ? 'node state restored to before the run' : 'could not restore the node state (evm_revert failed)');
    }
    if (node && node.exitCode === null) node.kill('SIGTERM');
  }

  const failed = checks.filter((x) => !x.pass);
  const w = Math.max(...checks.map((x) => x.name.length));
  console.log('\n  Result  Group          Check' + ' '.repeat(Math.max(0, w - 5)) + '  Detail');
  for (const x of checks) console.log(`  ${x.pass ? 'PASS  ' : 'FAIL  '}  ${x.group.padEnd(13)}  ${x.name.padEnd(w)}  ${x.detail}`);
  console.log(
    `\n  ${checks.length - failed.length}/${checks.length} checks passed in ${((Date.now() - t0) / 1000).toFixed(1)} s${failed.length ? `; FAILED: ${failed.map((f) => f.name).join('; ')}` : ''}\n`,
  );
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
  console.error(`e2e:phase2: ${reason(e)}`);
  if (process.env.CUBRA_LOG_LEVEL === 'debug') console.error(e);
  process.exit(1);
});
