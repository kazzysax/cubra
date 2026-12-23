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
// - the only public decryptions are the USDC payout amounts the wrapper itself makes public.
//
// Local caveat: on the cleartext stack an "encrypted" input's proof carries its plaintext (it is a mock; on
// testnet it is a real ciphertext), both in the calldata and in the FHEVM executor's VerifyInput event, which
// echoes the proof. The link scan therefore skips exactly the bytes of the input proofs this run made, and says
// how many copies it skipped; everything else (senders, recipients, other calldata, every other event) is scanned.
import type { ChildProcess } from 'node:child_process';
import { encodeAbiParameters, parseEventLogs, toEventSelector, type Account, type Address, type Hex, type PublicClient } from 'viem';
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
import { PROFILE_MESSAGE, profileAccount, profileKeyFromSignature, profileName, withdrawalAccount } from '../lib/profile.ts';
import { depositRound, withdrawalRound } from '../lib/rounds.ts';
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
async function actorOf(publicClient: PublicClient, name: string, account: Account, key?: Hex): Promise<Actor> {
  const walletClient = walletClientFor(net, account);
  return { name, account, s: { publicClient, walletClient, account }, sdk: await sdkFor(net, publicClient, walletClient), key };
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
    // Profiles: P1..P5 opened by W1..W5, P6 by the outsider's wallet (funded by W5), P7 by the newcomer (funded by nobody).
    const sigKey = async (w: Account) => profileKeyFromSignature(await (w as any).signMessage({ message: PROFILE_MESSAGE }));
    const profKeys = [...(await Promise.all(wallets.map((w) => sigKey(w.account)))), await sigKey(outsiderW), await sigKey(localAccount(LOCAL_ROLES.newcomer))];
    const profiles = await Promise.all(profKeys.map((k, i) => actorOf(pc, `P${i + 1}`, profileAccount(k), k)));
    {
      const used = await Promise.all(profiles.map(async (p) => (await pc.getTransactionCount({ address: p.account.address })) > 0 || (await pc.getBalance({ address: p.account.address })) > 0n));
      if (used.some(Boolean))
        throw new Error('this node already ran e2e:phase2 with --keep (its profiles have history); restart the stack (npm run dev:stop, then dev:stack) or run without a stack');
    }
    const G0 = 'profiles';
    {
      const sig2 = await (wallets[0].account as any).signMessage({ message: PROFILE_MESSAGE });
      check(G0, 'signing again recovers the same profile (deterministic wallet)', profileKeyFromSignature(sig2) === profKeys[0]);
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
    let topUpCalls = 0;
    /** What the app does before a profile (or one-time address) transaction: ask the relayer for gas if low. */
    const ensureGas = async (a: Address) => {
      const { threshold } = await relayer.levels();
      if ((await pc.getBalance({ address: a })) >= threshold) return;
      const r = await post('/gas', { address: a });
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
    const depositTx: { w: number; p: number; amount: bigint }[] = [
      { w: 0, p: 0, amount: usdc(40) },
      { w: 0, p: 1, amount: usdc(15) }, // one wallet funds two profiles
      { w: 1, p: 1, amount: usdc(25) }, // one profile funded by two wallets
      { w: 2, p: 2, amount: usdc(30) },
      { w: 3, p: 3, amount: usdc(20) },
      { w: 4, p: 4, amount: usdc(50) },
      { w: 4, p: 5, amount: usdc(30) },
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
    // W3 copies W4's data (P4's encrypted address) into its own deposit: it can only credit P4 with W3's money.
    {
      await wallets[2].sdk.createToken(addrs.cUSDC).confidentialTransferAndCall(addrs.vault, usdc(5), datas.get(3)!);
      depositTx.push({ w: 2, p: 3, amount: usdc(5) });
    }
    const R0 = round0!;
    let info = await depositRound(pc, addrs.vault, R0);
    check(
      G1,
      'round 0 holds every deposit, open, not closable before the window',
      info.slots === depositTx.length && !info.closed && !info.closable,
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
      () => asProfile(profiles[0], () => send(profiles[0].s, { address: addrs.vault, abi: vaultAbi, functionName: 'claimDepositRound', args: [R0] })),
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
    await warpTo(net.rpcUrl, pc, info.openedAt + roundWindow + 1n);
    info = await depositRound(pc, addrs.vault, R0);
    check(G2, 'after the window the round is closable', info.closable && !info.closed);
    {
      const r = await keeper.pass();
      info = await depositRound(pc, addrs.vault, R0);
      const mine = r.roundsClosed.find((x) => x.round === `deposit round ${R0}`);
      check(G2, 'the keeper closes it (anyone may)', info.closed, mine ? `closed by the keeper with ${mine.slots} slots` : `${info.slots} slots, closed by someone else first`);
    }
    {
      const r = await post('/gas', { address: profiles[6].account.address }); // P7: no BNB yet
      check(G2, 'POST /gas queues a top-up, sets no cookie', r.status === 202 && r.body.status === 'queued' && r.cookie === null, JSON.stringify(r.body));
    }
    const want = [40, 40, 30, 25, 50, 30, 0].map((n) => usdc(n));
    const claimTx: Hex[] = [];
    for (const [i, p] of profiles.entries()) {
      const { hash } = await asProfile(p, () => send(p.s, { address: addrs.vault, abi: vaultAbi, functionName: 'claimDepositRound', args: [R0] }));
      claimTx.push(hash);
      const got = await vaultOf(p);
      check(G2, `${p.name} claimed exactly what was deposited for it`, got === want[i], `${fmtUsdc(got)} (want ${fmtUsdc(want[i])})`);
    }
    {
      const { hash } = await send(profiles[0].s, { address: addrs.vault, abi: vaultAbi, functionName: 'claimDepositRound', args: [R0] });
      check(G2, 'claiming twice credits 0', (await vaultOf(profiles[0])) === want[0]);
      const all = await Promise.all(claimTx.map(shape));
      const shapes = [...new Set(all)];
      check(
        G2,
        'every first claim has the same events and shape, matched or not (P7 matched nothing)',
        shapes.length === 1,
        `${all.length} claims, ${shapes.length} shape(s)${shapes.length > 1 ? `: ${all.map((x, i) => `${profiles[i].name}=${shapes.indexOf(x)}`).join(' ')}` : ''}`,
      );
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
      check(G2, "copying another deposit's data credits that profile with your money", (await vaultOf(profiles[3])) === usdc(25), 'P4 got W3 5 + W4 20');
    }
    await aclSlots(G2, `deposit round ${R0} (after claims)`, await slotHandles('deposit', R0, info.slots));
    {
      // A round below minRoundSize never closes, even after the window.
      await wallets[0].sdk.createToken(addrs.cUSDC).confidentialTransferAndCall(addrs.vault, usdc(1), await dataFor(wallets[0], profiles[0].account.address));
      const cur = await read<readonly [boolean, bigint]>(addrs.vault, vaultAbi, 'currentDepositRound');
      const r1 = await depositRound(pc, addrs.vault, cur[1]);
      await warpTo(net.rpcUrl, pc, r1.openedAt + roundWindow + 1n);
      const after = await depositRound(pc, addrs.vault, cur[1]);
      check(G1, 'the next deposit opens a new round', cur[0] && cur[1] === R0 + 1n && r1.slots === 1);
      check(G1, `a round below minRoundSize (${minRound}) is never closable`, !after.closable && !after.closed);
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
    const payDest = async (round: bigint, d: Address) => post('/payout', { round: Number(round), destination: d });
    {
      const r = await payDest(cw[1], dest(0).address);
      check(G4, 'payout before close is refused', r.status === 409, JSON.stringify(r.body));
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
    for (const w of W) {
      const d = dest(w.p);
      const usdcBefore = await usdcOf(d.address);
      const r = await payDest(w.toUSDC ? uw[1] : cw[1], d.address);
      check(
        G4,
        `relayer paid ${profiles[w.p].name}'s one-time address`,
        r.status === 200 && r.body.status === 'paid' && (!w.toUSDC || !!r.body.finalizeTx),
        `${r.status} ${JSON.stringify(r.body).slice(0, 120)}`,
      );
      if (r.body.payoutTx) payTx.push(r.body.payoutTx);
      const wantAmt = w.moves ? w.amount : 0n;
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
      const again = await payDest(cw[1], dest(0).address);
      check(G4, 'paying a destination again is refused by the relayer', again.status === 409, JSON.stringify(again.body));
      const before = await (async () => {
        const a = await actorOf(pc, 'D1', dest(0));
        const v = await cOf(a);
        a.sdk.terminate();
        return v;
      })();
      await send(keeperA.s, { address: addrs.vault, abi: vaultAbi, functionName: 'payOut', args: [cw[1], dest(0).address] });
      const a = await actorOf(pc, 'D1', dest(0));
      check(G4, 'and pays 0 when someone calls payOut again directly', (await cOf(a)) === before);
      a.sdk.terminate();
      for (const [round, label] of [
        [cw[1], 'cUSDC'],
        [uw[1], 'USDC'],
      ] as const) {
        const u0 = await usdcOf(stranger.address);
        const r = await payDest(round, stranger.address);
        if (r.body.payoutTx) payTx.push(r.body.payoutTx);
        const sa = await actorOf(pc, 'stranger', stranger);
        const c0 = await cOf(sa);
        sa.sdk.terminate();
        check(
          G4,
          `a payout to an address with no slot moves 0 (${label} round)`,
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
      await ensureGas(d1);
      check(G4, 'a one-time address gets gas from the relayer', (await pc.getBalance({ address: d1 })) >= (await relayer.levels()).threshold);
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
