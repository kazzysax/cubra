// End-to-end market lifecycle on the local node, through the Zama SDK's cleartext transport, the way the app
// and the keeper do it. Prints a pass/fail table; exit code 1 if anything failed.
//
//   npm run e2e            # on the dev:stack node if it is running (state restored afterwards), else on a node of its own
//   Options: --keep (leave the run's markets and time on the dev:stack node), --reuse (run on a node dev:stack
//   did not start; refused by default so nobody else's node is touched)
//
// Run A (settled): 6 bettors shield and deposit (confidentialTransferAndCall into the vault), bet hidden and
// public on both sides (one bettor on both sides, one failed over-balance bet), close (by time alone, no
// transaction), oracle resolves, two racing keepers settle and claimFor every position in the same pass (M-02:
// winners and losers alike); each bettor decrypts only their own payout and fails to decrypt anyone else's.
// Payouts are checked against a BigInt reference. ACL checks: pools, counters and the multiplier are decryptable
// by nobody; the sealed "minimum met" bit only by the markets contract and each claimer (H-02).
// Run B (minimum not met): too few qualifying bettors, yet the market is resolved and settled like any other; the
// claims refund each exact stake with the same transactions and events as run A's payouts. Nothing is revealed.
// Run C (community): creator proposes, window passes, keeper finalizes, settles and claims; creator bond returned.
// Keeper budget (L-04): resolved markets with bets are settled before markets without; per-pass limits hold.
// No-logs keeper: through a proxy that refuses eth_getLogs (like the public BSC RPC), a keeper still settles
// and claims every position, listing them with bettorCount / bettorsOf; it never asks for logs.
// No public value, ever: the ACL never emitted AllowedForDecryption during the whole run.
// Also: a withdrawal, an over-balance withdrawal (sends 0), own claims after the keeper, claimFor without a
// position, bets in the creation block and non-oracle resolution revert.
//
// It moves chain time forward. On a node it didn't start (dev:stack), it restores the chain afterwards with
// evm_snapshot/evm_revert, so demo markets stay open; pass --keep to leave its markets and time in place.
import type { ChildProcess } from 'node:child_process';
import type { Account, Address, Hex, PublicClient } from 'viem';
import { aclAbi, cTokenAbi, erc20Abi, MarketState, marketsAbi, stateName, vaultAbi } from '../lib/abi.ts';
import { LOCAL_ROLES, checkDeployed, getNetwork, loadAddresses, localAccount, publicClientFor, sdkFor, walletClientFor, type Addresses, type Network } from '../lib/network.ts';
import { chainNow, makeLogger, reason, send, type Sender } from '../lib/tx.ts';
import { Keeper } from '../keeper/core.ts';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolveImported, deployLocal, fmtUsdc, isOurStackNode, pidOnPort, portOf, rpc, rpcChainId, startNode, usdc, warpTo } from '../dev/local.ts';
import type { ZamaSDK } from '@zama-fhe/sdk';

const log = makeLogger('e2e');
const net = getNetwork('local');
const F = 20n; // fraction bits of the settlement multiplier

// ---------------------------------------------------------------- results table
type Check = { group: string; name: string; pass: boolean; detail: string };
const checks: Check[] = [];
function check(group: string, name: string, pass: boolean, detail = '') {
  checks.push({ group, name, pass, detail });
  (pass ? log.info : log.error)(`${pass ? 'PASS' : 'FAIL'} [${group}] ${name}${detail ? `: ${detail}` : ''}`);
}
async function expectRevert(group: string, name: string, fn: () => Promise<unknown>) {
  try {
    await fn();
    check(group, name, false, 'did not revert');
  } catch (e) {
    check(group, name, true, `reverted: ${reason(e)}`);
  }
}

// ---------------------------------------------------------------- actors
interface Actor {
  name: string;
  index: number;
  account: Account;
  s: Sender;
  sdk: ZamaSDK;
}

async function actor(publicClient: PublicClient, name: string, index: number, n: Network = net): Promise<Actor> {
  const account = localAccount(index);
  const walletClient = walletClientFor(n, account);
  return { name, index, account, s: { publicClient, walletClient, account }, sdk: await sdkFor(n, publicClient, walletClient) };
}

/**
 * A JSON-RPC proxy to `target` that refuses eth_getLogs, like the public BSC testnet RPC, and counts the
 * attempts. Used to show the keeper needs no logs (bettorCount / bettorsOf views).
 */
async function noLogsProxy(target: string): Promise<{ url: string; getLogsAttempts: () => number; close: () => Promise<void> }> {
  let attempts = 0;
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    const one = async (m: any) => {
      if (m.method === 'eth_getLogs') {
        attempts++;
        return { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'the method eth_getLogs does not exist/is not available' } };
      }
      return (await fetch(target, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(m) })).json();
    };
    try {
      const msg = JSON.parse(body);
      const out = Array.isArray(msg) ? await Promise.all(msg.map(one)) : await one(msg);
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(out));
    } catch (e) {
      res.statusCode = 502;
      res.end(String(e));
    }
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, getLogsAttempts: () => attempts, close: () => new Promise((ok) => server.close(() => ok())) };
}

/** User decryption through the SDK (EIP-712 permit, then the relayer; cleartext transport locally). */
async function decryptOwn(a: Actor, handle: Hex, contract: Address): Promise<bigint> {
  const r = await a.sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: contract }]);
  const v = Object.values(r)[0];
  return typeof v === 'bigint' ? v : BigInt(v as any);
}

async function tryDecrypt(a: Actor, handle: Hex, contract: Address): Promise<{ ok: boolean; why: string }> {
  try {
    const v = await decryptOwn(a, handle, contract);
    return { ok: true, why: `got ${v}` };
  } catch (e) {
    return { ok: false, why: reason(e).slice(0, 90) };
  }
}

// ---------------------------------------------------------------- contract helpers
function ctx(publicClient: PublicClient, addrs: Addresses) {
  const read = <T>(address: Address, abi: any, functionName: string, args: readonly unknown[] = []) =>
    publicClient.readContract({ address, abi, functionName, args } as any) as Promise<T>;
  return {
    read,
    market: (id: bigint) => read<any>(addrs.markets, marketsAbi, 'getMarket', [id]),
    position: (id: bigint, who: Address) => read<readonly [Hex, Hex, boolean, boolean, boolean]>(addrs.markets, marketsAbi, 'positionOf', [id, who]),
    payout: (id: bigint, who: Address) => read<Hex>(addrs.markets, marketsAbi, 'payoutOf', [id, who]),
    sealed: (id: bigint) => read<readonly [Hex, Hex, Hex, Hex, Hex]>(addrs.markets, marketsAbi, 'sealedHandles', [id]),
    vaultHandle: (who: Address) => read<Hex>(addrs.vault, vaultAbi, 'balanceOf', [who]),
    cHandle: (who: Address) => read<Hex>(addrs.cUSDC, cTokenAbi, 'confidentialBalanceOf', [who]),
    isAllowed: (h: Hex, who: Address) => read<boolean>(addrs.acl, aclAbi, 'isAllowed', [h, who]),
    isPublic: (h: Hex) => read<boolean>(addrs.acl, aclAbi, 'isAllowedForDecryption', [h]),
  };
}

const ZERO = ('0x' + '00'.repeat(32)) as Hex;

/** The contract's multiplier, in BigInt: q = floor((total - fee) * 2^20 / winning), fee = floor((total - winning) * feeBps / 10000). */
const multiplier = (total: bigint, winning: bigint, feeBps: bigint) => ((total - ((total - winning) * feeBps) / 10_000n) << F) / winning;

/** Intrinsic gas of a tx's calldata plus the base 21000 (4 per zero byte, 16 per non-zero byte). */
async function calldataGas(publicClient: PublicClient, hash: Hex): Promise<bigint> {
  const tx = await publicClient.getTransaction({ hash });
  let g = 21000n;
  for (let i = 2; i < tx.input.length; i += 2) g += tx.input.slice(i, i + 2) === '00' ? 4n : 16n;
  return g;
}

async function main() {
  const t0 = Date.now();
  // ---- node + contracts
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
      `a node that npm run dev:stack did not start is answering on ${net.rpcUrl}${pid ? ` (pid ${pid})` : ''}, maybe someone else's. ` +
        `e2e leaves it alone. Stop it, or pass --reuse to run on it anyway (its state is rolled back afterwards, which also undoes anything others send to it during the run).`,
    );
  }
  const stopNode = () => node && node.exitCode === null && node.kill('SIGTERM');
  // On a node we didn't start (e.g. dev:stack), put the chain back afterwards (time, balances, markets), unless --keep.
  const keep = process.argv.includes('--keep');
  const snapshot = node || keep ? undefined : ((await rpc(net.rpcUrl, 'evm_snapshot', [])) as string);
  if (snapshot) log.info(`reusing the dev:stack node on ${net.rpcUrl}; its state will be restored after the run (pass --keep to keep it)`);

  try {
    const publicClient = publicClientFor(net);
    const addrs = loadAddresses(net);
    await checkDeployed(publicClient, addrs);
    const c = ctx(publicClient, addrs);
    log.info(`markets ${addrs.markets}, vault ${addrs.vault}, cUSDC ${addrs.cUSDC} (from ${addrs.source})`);

    const admin = await actor(publicClient, 'admin', LOCAL_ROLES.admin);
    const oracle = await actor(publicClient, 'oracle', LOCAL_ROLES.oracle);
    const outsider = await actor(publicClient, 'outsider', LOCAL_ROLES.outsider);
    const creator = await actor(publicClient, 'creator', LOCAL_ROLES.creator);
    // A keeper account of its own, so a dev:stack keeper (#9) running beside us never shares a nonce.
    const keeperActor = await actor(publicClient, 'keeper', LOCAL_ROLES.e2eKeepers[0]);
    const bettors = await Promise.all(LOCAL_ROLES.bettors.map((i, k) => actor(publicClient, `B${k + 1}`, i)));
    const keeper = new Keeper({ markets: addrs.markets, sender: keeperActor.s, log: makeLogger('keeper') });
    // A second, independent keeper (own key) to race the first one on purpose in run A.
    const keeperActor2 = await actor(publicClient, 'keeper2', LOCAL_ROLES.e2eKeepers[1]);
    const keeper2 = new Keeper({ markets: addrs.markets, sender: keeperActor2.s, log: makeLogger('keeper2') });
    // M-02: the keepers claimFor every position as they settle or void a market; bettors never need to claim.
    const claimedEvents = async (id: bigint) =>
      (await publicClient.getLogs({ address: addrs.markets, event: marketsAbi.find((x: any) => x.name === 'Claimed') as any, args: { id } as any, fromBlock: 0n })).length;
    // Next to a dev:stack keeper the last settleStep may be its own, and then so are the claims that follow it in
    // its pass: give them a moment to land. On a node of our own (only our keepers) this waits for nothing.
    const stackClaims = async (id: bigint, n: number) => {
      if (node) return;
      for (let i = 0; i < 50 && (await claimedEvents(id)) < n; i++) await new Promise((r) => setTimeout(r, 200));
    };
    const racePass = async (id: bigint) => {
      const rs = await Promise.all([keeper.pass(), keeper2.pass()]);
      return { errors: rs.flatMap((r) => r.errors.filter((e) => e.id === id)), actions: rs.flatMap((r) => r.actions.filter((a) => a.id === id)) };
    };
    const everyone = [admin, oracle, outsider, creator, keeperActor, keeperActor2, ...bettors];
    const nonOwners = (b: Actor) => everyone.filter((x) => x !== b);
    // Shape of a transaction's events (emitter, topic0, topic count, data size): equal shapes mean the same FHE
    // operations and the same events, whatever the encrypted values were.
    const shape = async (hash: Hex) =>
      (await publicClient.getTransactionReceipt({ hash })).logs.map((l) => `${l.address.toLowerCase()}:${l.topics[0]}:${l.topics.length}:${(l.data.length - 2) / 2}`).join('|');
    const claimTxOf = async (id: bigint) =>
      new Map(
        (await publicClient.getLogs({ address: addrs.markets, event: marketsAbi.find((x: any) => x.name === 'Claimed') as any, args: { id } as any, fromBlock: 0n })).map((l: any) => [
          String(l.args.account).toLowerCase(),
          l.transactionHash as Hex,
        ]),
      );
    const settleTxsOf = async (id: bigint) => [
      ...new Set((await publicClient.getLogs({ address: addrs.markets, event: marketsAbi.find((x: any) => x.name === 'SettleProgress') as any, args: { id } as any, fromBlock: 0n })).map((l) => l.transactionHash as Hex)),
    ];
    const metHandle = (id: bigint) => c.read<Hex>(addrs.markets, marketsAbi, 'minimumMetHandle', [id]);
    /** H-02: "minimum met" is decryptable by the markets contract and each claimer only, never public. */
    const metCheck = async (group: string, id: bigint, claimers: Actor[], want: boolean) => {
      const h = await metHandle(id);
      const seen = await Promise.all(claimers.map((b) => decryptOwn(b, h, addrs.markets).then((v) => String(v === 1n), (e) => `error ${reason(e).slice(0, 40)}`)));
      check(group, `each claimer decrypts "minimum met" = ${want}`, h !== ZERO && seen.every((v) => v === String(want)), `${claimers.map((b, k) => `${b.name} ${seen[k]}`).join(', ')}`);
      const rk = await tryDecrypt(keeperActor, h, addrs.markets);
      const ro = await tryDecrypt(oracle, h, addrs.markets);
      check(group, 'the keeper and the oracle cannot decrypt "minimum met"', !rk.ok && !ro.ok, `${rk.why} | ${ro.why}`);
      const others = everyone.filter((x) => !claimers.includes(x));
      const leaks = [
        ...(await Promise.all(others.map(async (x) => ((await c.isAllowed(h, x.account.address)) ? x.name : '')))),
        (await c.isAllowed(h, addrs.vault)) ? 'vault' : '',
        (await c.isPublic(h)) ? 'public' : '',
      ].filter(Boolean);
      const mine = (await c.isAllowed(h, addrs.markets)) && (await Promise.all(claimers.map((b) => c.isAllowed(h, b.account.address)))).every(Boolean);
      check(group, 'ACL: "minimum met" allowed only to the markets contract and the claimers, never public', mine && leaks.length === 0, leaks.join(', ') || `${claimers.length} claimers + markets; ${others.length + 1} other accounts and the public checked`);
    };

    // ---- 1. money in: mint, shield, deposit (the app's Money flow)
    const G1 = '1 deposit';
    const DEPOSIT = usdc(60);
    const vaultBefore = new Map<string, bigint>();
    for (const b of bettors) {
      await send(b.s, { address: addrs.USDC, abi: erc20Abi, functionName: 'mint', args: [b.account.address, usdc(100)] });
      const h0 = await c.vaultHandle(b.account.address);
      vaultBefore.set(b.name, h0 === ZERO ? 0n : await decryptOwn(b, h0, addrs.vault));
      await b.sdk.createWrappedToken(addrs.cUSDC).shield(usdc(100));
      await b.sdk.createToken(addrs.cUSDC).confidentialTransferAndCall(addrs.vault, DEPOSIT, '0x');
      const after = await decryptOwn(b, await c.vaultHandle(b.account.address), addrs.vault);
      check(G1, `${b.name} deposit credited`, after === vaultBefore.get(b.name)! + DEPOSIT, `${fmtUsdc(vaultBefore.get(b.name)!)} -> ${fmtUsdc(after)} cUSDC`);
      vaultBefore.set(b.name, after);
    }
    {
      const h = await c.vaultHandle(bettors[0].account.address);
      const r = await tryDecrypt(bettors[1], h, addrs.vault);
      check(G1, 'B2 cannot decrypt B1 vault balance', !r.ok, r.why);
      check(G1, 'ACL: B1 vault balance allowed for B1 only', (await c.isAllowed(h, bettors[0].account.address)) && !(await c.isAllowed(h, admin.account.address)) && !(await c.isAllowed(h, bettors[1].account.address)));
    }

    // ---- 2. Run A: a settled market
    const GA = 'A settled';
    const now = await chainNow(publicClient);
    const createdA = await send(admin.s, { address: addrs.markets, abi: marketsAbi, functionName: 'createImported', args: ['E2E: will the settled run pass?', 'Tech', now + 3600n, 'e2e'] });
    const idA = ((await c.read<bigint>(addrs.markets, marketsAbi, 'marketCount')) as bigint) - 1n;
    log.info(`run A market #${idA}`);
    {
      // L-02: a bet in the creation block reverts (simulated in exactly that block, whatever else gets mined).
      const enc = await bettors[0].sdk.encrypt({ values: [{ type: 'euint64', value: usdc(1) }], contractAddress: addrs.markets, userAddress: bettors[0].account.address });
      let why = 'did not revert';
      try {
        await publicClient.simulateContract({ address: addrs.markets, abi: marketsAbi, functionName: 'betPublic', args: [idA, true, enc.encryptedValues[0], enc.inputProof], account: bettors[0].account, blockNumber: createdA.receipt.blockNumber });
      } catch (e) {
        why = reason(e);
      }
      check(GA, 'a bet in the creation block reverts (L-02)', why.startsWith('CubraTooEarly'), why);
    }
    await rpc(net.rpcUrl, 'evm_mine', []); // bets open from the block after creation

    type BetPlan = { b: number; side: boolean; amount: bigint; hidden: boolean; note?: string };
    const plan: BetPlan[] = [
      { b: 0, side: true, amount: usdc(10), hidden: true },
      { b: 1, side: true, amount: usdc('4.5'), hidden: false },
      { b: 2, side: true, amount: usdc('2.25'), hidden: true },
      { b: 2, side: false, amount: usdc('1.5'), hidden: true, note: 'same bettor, other side' },
      { b: 3, side: false, amount: usdc(20), hidden: true },
      { b: 4, side: false, amount: usdc(7), hidden: false },
      { b: 5, side: false, amount: usdc('3.333333'), hidden: true },
      { b: 5, side: false, amount: usdc(10_000), hidden: true, note: 'over balance: must bet 0' },
    ];
    const betTx: { gasUsed: bigint; execGas: bigint; events: string[] }[] = [];
    const expYes = new Map<number, bigint>();
    const expNo = new Map<number, bigint>();
    const balanceLeft = new Map<number, bigint>(bettors.map((b, i) => [i, vaultBefore.get(b.name)!]));
    let poolYes = 0n;
    let poolNo = 0n;
    for (const p of plan) {
      const b = bettors[p.b];
      const enc = p.hidden
        ? await b.sdk.encrypt({ values: [{ type: 'ebool', value: p.side }, { type: 'euint64', value: p.amount }], contractAddress: addrs.markets, userAddress: b.account.address })
        : await b.sdk.encrypt({ values: [{ type: 'euint64', value: p.amount }], contractAddress: addrs.markets, userAddress: b.account.address });
      const { gasUsed, receipt, hash } = p.hidden
        ? await send(b.s, { address: addrs.markets, abi: marketsAbi, functionName: 'betHidden', args: [idA, enc.encryptedValues[0], enc.encryptedValues[1], enc.inputProof] })
        : await send(b.s, { address: addrs.markets, abi: marketsAbi, functionName: 'betPublic', args: [idA, p.side, enc.encryptedValues[0], enc.inputProof] });
      const moved = p.amount <= balanceLeft.get(p.b)! ? p.amount : 0n;
      balanceLeft.set(p.b, balanceLeft.get(p.b)! - moved);
      (p.side ? expYes : expNo).set(p.b, ((p.side ? expYes : expNo).get(p.b) ?? 0n) + moved);
      if (p.side) poolYes += moved;
      else poolNo += moved;
      betTx.push({ gasUsed, execGas: gasUsed - (await calldataGas(publicClient, hash)), events: receipt.logs.map((l) => `${l.address.toLowerCase()}:${l.topics[0]}:${l.topics.length}:${(l.data.length - 2) / 2}`) });
      log.info(`${b.name} ${p.hidden ? 'hidden' : 'public'} ${p.side ? 'Yes' : 'No'} ${fmtUsdc(p.amount)}${p.note ? ` (${p.note})` : ''}, gas ${gasUsed}`);
    }
    // stakes: owner decrypts, nobody else may
    for (const [i, b] of bettors.entries()) {
      const [sy, sn, , pubYes, pubNo] = await c.position(idA, b.account.address);
      const y = await decryptOwn(b, sy, addrs.markets);
      const n = await decryptOwn(b, sn, addrs.markets);
      check(GA, `${b.name} stake as planned`, y === (expYes.get(i) ?? 0n) && n === (expNo.get(i) ?? 0n), `Yes ${fmtUsdc(y)}, No ${fmtUsdc(n)}${pubYes || pubNo ? ` (public side: ${pubYes ? 'Yes' : 'No'})` : ''}`);
      // (A public bettor's other side was never touched: its handle is empty, nothing to decrypt. Try the real one.)
      const other = bettors[(i + 1) % bettors.length];
      const r = await tryDecrypt(other, sy !== ZERO ? sy : sn, addrs.markets);
      check(GA, `${other.name} cannot decrypt ${b.name}'s stake`, !r.ok, r.why);
    }
    {
      // CONFIDENTIALITY.md §4: a failed amount becomes 0 "with the same gas path and the same events".
      // Compare B6's over-balance bet with B3's second bet (both hidden, both on an existing position).
      // (a) Same FHE operations in the same order: the executor's events (op type, emitter, shape) must match.
      //     On the real network that sequence is what fixes the gas: the executor only derives handles and emits
      //     events, values never touch the chain.
      // (b) The local cleartext mock stores every result's plaintext in CleartextDB, and a 0 written to a fresh
      //     slot costs 19,900 gas less than a non-zero value, so locally the failed bet is cheaper by a multiple of
      //     19,900. Anything else would mean a different code path. Equal gas on testnet is for the challenger.
      const [funded, failed] = [betTx[3], betTx[7]];
      check(GA, 'over-balance bet: same FHE operations and events as a funded bet', JSON.stringify(funded.events) === JSON.stringify(failed.events), `${failed.events.length} vs ${funded.events.length} logs, same emitters, topics and data sizes`);
      const diff = funded.execGas - failed.execGas;
      const n = (diff + 9_950n) / 19_900n;
      const rest = diff - n * 19_900n;
      check(
        GA,
        'over-balance bet: gas gap is only the mock storing zero results',
        diff >= 0n && rest > -500n && rest < 500n,
        `execution gas ${failed.execGas} vs ${funded.execGas}: ${n} x 19,900 (zero plaintexts in the local CleartextDB) ${rest >= 0n ? '+' : '-'} ${rest < 0n ? -rest : rest}`,
      );
    }
    {
      const b6 = bettors[5];
      const left = await decryptOwn(b6, await c.vaultHandle(b6.account.address), addrs.vault);
      check(GA, 'over-balance bet moved nothing', left === balanceLeft.get(5)!, `B6 vault ${fmtUsdc(left)} cUSDC`);
    }
    // sealed handles: decryptable by nobody, not public
    const sealedCheck = async (group: string, id: bigint, label: string) => {
      const handles = await c.sealed(id);
      const names = ['poolYes', 'poolNo', 'qualYes', 'qualNo', 'multiplier'];
      let bad: string[] = [];
      for (const [k, h] of handles.entries()) {
        if (h === ZERO) continue;
        for (const x of [...everyone, { name: 'vault', account: { address: addrs.vault } } as any])
          if (await c.isAllowed(h, x.account.address)) bad.push(`${names[k]}:${x.name}`);
        if (await c.isPublic(h)) bad.push(`${names[k]}:public`);
      }
      check(group, `ACL ${label}: pools, counters, multiplier decryptable by nobody`, bad.length === 0, bad.join(', ') || `${handles.filter((h) => h !== ZERO).length} handles checked against ${everyone.length + 1} accounts`);
      const r = await tryDecrypt(oracle, handles[0], addrs.markets);
      check(group, `oracle cannot decrypt the Yes pool (${label})`, !r.ok, r.why);
    };
    await sealedCheck(GA, idA, 'while open');
    await expectRevert(GA, 'cannot resolve while open', () => send(oracle.s, { address: addrs.markets, abi: marketsAbi, functionName: 'resolve', args: [idA, true] }));

    // close: no transaction (H-02); past closeTime the market reads as AwaitingOutcome
    const mA = await c.market(idA);
    await warpTo(net.rpcUrl, publicClient, mA.closeTime + 1n);
    check(GA, 'closed by time alone: AwaitingOutcome, no transaction', Number((await c.market(idA)).state) === MarketState.AwaitingOutcome, stateName(Number((await c.market(idA)).state)));
    await expectRevert(GA, 'no bets after close', async () => {
      const enc = await bettors[0].sdk.encrypt({ values: [{ type: 'euint64', value: usdc(1) }], contractAddress: addrs.markets, userAddress: bettors[0].account.address });
      await send(bettors[0].s, { address: addrs.markets, abi: marketsAbi, functionName: 'betPublic', args: [idA, true, enc.encryptedValues[0], enc.inputProof] });
    });
    const raceIdle = await racePass(idA);
    check(GA, 'keepers have nothing to do until the outcome', raceIdle.errors.length === 0 && raceIdle.actions.length === 0, `${raceIdle.actions.map((a) => a.action).join(', ') || 'no action'}${raceIdle.errors.length ? `; errors: ${raceIdle.errors.map((e) => e.reason).join('; ')}` : ''}`);
    check(GA, '"minimum met" is not computed before settlement', (await metHandle(idA)) === ZERO, 'minimumMetHandle is 0');
    await sealedCheck(GA, idA, 'after close');

    // resolve
    await expectRevert(GA, 'non-oracle cannot resolve', () => send(outsider.s, { address: addrs.markets, abi: marketsAbi, functionName: 'resolve', args: [idA, true] }));
    await resolveImported(net.rpcUrl, publicClient, oracle.s, addrs.markets, [idA], true);

    // vault balances before settlement: with claimFor, the keepers credit them in the settling pass
    const vBeforeA = new Map<Address, bigint>();
    for (const b of bettors) vBeforeA.set(b.account.address, await decryptOwn(b, await c.vaultHandle(b.account.address), addrs.vault));
    const keeperVaultBefore = await c.vaultHandle(keeperActor.account.address);
    // settle: the two keepers race for the steps (a dev:stack keeper may join in too)
    let passes = 0;
    const raceErrors: string[] = [];
    let settleTxs = 0;
    while (passes < 20) {
      passes++;
      const r = await racePass(idA);
      raceErrors.push(...r.errors.map((e) => `${e.action}: ${e.reason}`));
      settleTxs += r.actions.filter((a) => a.action === 'settleStep').length;
      if (Number((await c.market(idA)).state) === MarketState.Settled) break;
    }
    const settled = await c.market(idA);
    check(GA, 'keepers settled the market', Number(settled.state) === MarketState.Settled && settled.settleDone === settled.settleTotal, `${stateName(Number(settled.state))} ${settled.settleDone}/${settled.settleTotal} in ${passes} pass(es), ${settleTxs} settleStep tx from our two keepers`);
    check(GA, 'two keepers racing on settlement: no errors', raceErrors.length === 0, raceErrors.join('; ') || 'lost races are logged at debug level and skipped');
    await sealedCheck(GA, idA, 'after settlement');
    {
      const unclaimed: string[] = [];
      for (const b of bettors) if (!(await c.read<readonly [Hex, Hex, boolean, boolean, boolean]>(addrs.markets, marketsAbi, 'positionOf', [idA, b.account.address]))[2]) unclaimed.push(b.name);
      const ev = await claimedEvents(idA);
      check(GA, 'keepers claimed every position while settling (M-02)', unclaimed.length === 0 && ev === bettors.length, unclaimed.length ? `not claimed: ${unclaimed.join(', ')}` : `${ev} Claimed events for ${bettors.length} positions, winners and losers alike; racing keepers claimed nothing twice`);
      check(GA, 'claimFor credits the position owner, never the caller', (await c.vaultHandle(keeperActor.account.address)) === keeperVaultBefore, 'keeper vault balance handle unchanged');
      await expectRevert(GA, 'claimFor on an account with no position reverts', () => send(keeperActor.s, { address: addrs.markets, abi: marketsAbi, functionName: 'claimFor', args: [idA, outsider.account.address] }));
    }

    // claims + reference
    const total = poolYes + poolNo;
    const feeBps = BigInt(await c.read<number>(addrs.markets, marketsAbi, 'feeBps'));
    const q = multiplier(total, poolYes, feeBps);
    let paid = 0n;
    for (const [i, b] of bettors.entries()) {
      const vBefore = vBeforeA.get(b.account.address)!;
      const h = await c.payout(idA, b.account.address);
      const got = await decryptOwn(b, h, addrs.markets);
      const want = ((expYes.get(i) ?? 0n) * q) >> F;
      paid += got;
      check(GA, `${b.name} payout matches reference`, got === want, `${fmtUsdc(got)} cUSDC (reference ${fmtUsdc(want)})`);
      const vAfter = await decryptOwn(b, await c.vaultHandle(b.account.address), addrs.vault);
      check(GA, `${b.name} vault credited`, vAfter === vBefore + got, `${fmtUsdc(vBefore)} -> ${fmtUsdc(vAfter)}`);
      const other = bettors[(i + 1) % bettors.length];
      const r1 = await tryDecrypt(other, h, addrs.markets);
      const r2 = await tryDecrypt(keeperActor, h, addrs.markets);
      check(GA, `${other.name} and the keeper cannot decrypt ${b.name}'s payout`, !r1.ok && !r2.ok, `${r1.why} | ${r2.why}`);
      check(GA, `ACL: ${b.name}'s payout allowed for ${b.name} only`, (await Promise.all(nonOwners(b).map((x) => c.isAllowed(h, x.account.address)))).every((x) => !x) && (await c.isAllowed(h, b.account.address)));
    }
    check(GA, 'payouts never exceed the pool', paid <= total, `paid ${fmtUsdc(paid)} of ${fmtUsdc(total)}; dust ${total - paid} micro-cUSDC`);
    await metCheck(GA, idA, bettors, true);
    await expectRevert(GA, 'own claim after the keeper claimed reverts', () => send(bettors[0].s, { address: addrs.markets, abi: marketsAbi, functionName: 'claim', args: [idA] }));
    await expectRevert(GA, 'outsider with no position cannot claim', () => send(outsider.s, { address: addrs.markets, abi: marketsAbi, functionName: 'claim', args: [idA] }));

    // ---- 3. Run B: too few qualifying bettors -> resolved and settled like any market, claims refund (H-02)
    const GB = 'B not met';
    const nowB = await chainNow(publicClient);
    await send(admin.s, { address: addrs.markets, abi: marketsAbi, functionName: 'createImported', args: ['E2E: will the voided run refund?', 'Tech', nowB + 3600n, 'e2e'] });
    await rpc(net.rpcUrl, 'evm_mine', []); // bets open from the block after creation (CubraTooEarly)
    const idB = ((await c.read<bigint>(addrs.markets, marketsAbi, 'marketCount')) as bigint) - 1n;
    const planB: BetPlan[] = [
      { b: 0, side: true, amount: usdc(5), hidden: true },
      { b: 1, side: false, amount: usdc(5), hidden: true },
      { b: 2, side: true, amount: usdc('0.5'), hidden: false, note: 'below the 1 cUSDC minimum' },
      { b: 3, side: false, amount: usdc(2), hidden: true },
      { b: 4, side: false, amount: usdc(3), hidden: true },
    ];
    const stakeB = new Map<number, bigint>();
    const vaultPreB = new Map<number, bigint>();
    for (const p of planB) {
      const b = bettors[p.b];
      if (!vaultPreB.has(p.b)) vaultPreB.set(p.b, await decryptOwn(b, await c.vaultHandle(b.account.address), addrs.vault));
      const enc = p.hidden
        ? await b.sdk.encrypt({ values: [{ type: 'ebool', value: p.side }, { type: 'euint64', value: p.amount }], contractAddress: addrs.markets, userAddress: b.account.address })
        : await b.sdk.encrypt({ values: [{ type: 'euint64', value: p.amount }], contractAddress: addrs.markets, userAddress: b.account.address });
      if (p.hidden) await send(b.s, { address: addrs.markets, abi: marketsAbi, functionName: 'betHidden', args: [idB, enc.encryptedValues[0], enc.encryptedValues[1], enc.inputProof] });
      else await send(b.s, { address: addrs.markets, abi: marketsAbi, functionName: 'betPublic', args: [idB, p.side, enc.encryptedValues[0], enc.inputProof] });
      stakeB.set(p.b, (stakeB.get(p.b) ?? 0n) + p.amount);
    }
    await warpTo(net.rpcUrl, publicClient, (await c.market(idB)).closeTime + 1n);
    await keeper.pass();
    check(GB, 'after close it looks like any market: AwaitingOutcome', Number((await c.market(idB)).state) === MarketState.AwaitingOutcome, `${stateName(Number((await c.market(idB)).state))} (the Yes side has 1 qualifying bettor; nobody can tell)`);
    await resolveImported(net.rpcUrl, publicClient, oracle.s, addrs.markets, [idB], true);
    for (let k = 0; k < 10 && Number((await c.market(idB)).state) !== MarketState.Settled; k++) await keeper.pass();
    await stackClaims(idB, stakeB.size);
    const mB = await c.market(idB);
    check(GB, 'minimum not met: resolved and settled, never voided for it', Number(mB.state) === MarketState.Settled && mB.settleDone === mB.settleTotal, `${stateName(Number(mB.state))} ${mB.settleDone}/${mB.settleTotal}`);
    await sealedCheck(GB, idB, 'after settlement');
    check(GB, 'keeper claimed every refund while settling', (await claimedEvents(idB)) === stakeB.size, `${await claimedEvents(idB)} Claimed events for ${stakeB.size} positions`);
    for (const [i, amount] of stakeB) {
      const b = bettors[i];
      const h = await c.payout(idB, b.account.address);
      const got = await decryptOwn(b, h, addrs.markets);
      const vAfter = await decryptOwn(b, await c.vaultHandle(b.account.address), addrs.vault);
      check(GB, `${b.name} refunded the exact stake`, got === amount && vAfter === vaultPreB.get(i)!, `refund ${fmtUsdc(got)} of ${fmtUsdc(amount)}; vault back to ${fmtUsdc(vAfter)}`);
      const other = bettors[(i + 1) % bettors.length];
      const r1 = await tryDecrypt(other, h, addrs.markets);
      const r2 = await tryDecrypt(keeperActor, h, addrs.markets);
      check(GB, `${other.name} and the keeper cannot decrypt ${b.name}'s refund`, !r1.ok && !r2.ok, `${r1.why} | ${r2.why}`);
    }
    await metCheck(GB, idB, [...stakeB.keys()].map((i) => bettors[i]), false);
    {
      // Same public footprint as run A: settlement transactions, and claims of positions with the same shape
      // (A: B1 hidden Yes only, a winner; B4 hidden No only, a loser. B: B1 hidden Yes only and B2 hidden No only, refunds).
      const [sA, sB] = [await settleTxsOf(idA), await settleTxsOf(idB)];
      const [shA, shB] = [await Promise.all(sA.map(shape)), await Promise.all(sB.map(shape))];
      check(GB, 'settlement: same transactions and events as the met market', sA.length === sB.length && shA.every((x, k) => x === shB[k]), `${sB.length} vs ${sA.length} settleStep tx, ${shB.map((x) => x.split('|').length).join('/')} vs ${shA.map((x) => x.split('|').length).join('/')} events`);
      const [cA, cB] = [await claimTxOf(idA), await claimTxOf(idB)];
      const addr = (k: number) => bettors[k].account.address.toLowerCase();
      const pairs: [string, Hex | undefined, Hex | undefined][] = [
        ['B1 refund vs B1 payout', cB.get(addr(0)), cA.get(addr(0))],
        ['B2 refund vs B4 loss', cB.get(addr(1)), cA.get(addr(3))],
      ];
      const diffs: string[] = [];
      for (const [label, x, y] of pairs) if (!x || !y || (await shape(x)) !== (await shape(y))) diffs.push(label);
      check(GB, 'refund claims: same events as a payout and a loss', diffs.length === 0, diffs.join(', ') || `${pairs.map((p) => p[0]).join('; ')}: identical event shapes`);
    }
    await expectRevert(GB, 'the oracle cannot resolve it again', () => send(oracle.s, { address: addrs.markets, abi: marketsAbi, functionName: 'resolve', args: [idB, true] }));

    // ---- 3b. Run C: community market, creator proposes, nobody challenges, keeper finalizes and settles
    const GC = 'C community';
    {
      const bond = await c.read<bigint>(addrs.markets, marketsAbi, 'creatorBond');
      await send(creator.s, { address: addrs.USDC, abi: erc20Abi, functionName: 'mint', args: [creator.account.address, bond] });
      await send(creator.s, { address: addrs.USDC, abi: erc20Abi, functionName: 'approve', args: [addrs.markets, bond] });
      const usdcBefore = await c.read<bigint>(addrs.USDC, erc20Abi, 'balanceOf', [creator.account.address]);
      const nowC = await chainNow(publicClient);
      await send(creator.s, { address: addrs.markets, abi: marketsAbi, functionName: 'createCommunity', args: ['E2E: will the community run settle?', 'Science', nowC + 3600n, 'Resolves by the e2e script.'] });
      await rpc(net.rpcUrl, 'evm_mine', []); // bets open from the block after creation (CubraTooEarly)
      const idC = (await c.read<bigint>(addrs.markets, marketsAbi, 'marketCount')) - 1n;
      const planC: { b: number; side: boolean; amount: bigint }[] = [
        { b: 0, side: true, amount: usdc(2) },
        { b: 1, side: true, amount: usdc(3) },
        { b: 2, side: true, amount: usdc(4) },
        { b: 3, side: false, amount: usdc(1) },
        { b: 4, side: false, amount: usdc('1.25') },
        { b: 5, side: false, amount: usdc('6.5') },
      ];
      for (const p of planC) {
        const b = bettors[p.b];
        const enc = await b.sdk.encrypt({ values: [{ type: 'ebool', value: p.side }, { type: 'euint64', value: p.amount }], contractAddress: addrs.markets, userAddress: b.account.address });
        await send(b.s, { address: addrs.markets, abi: marketsAbi, functionName: 'betHidden', args: [idC, enc.encryptedValues[0], enc.encryptedValues[1], enc.inputProof] });
      }
      await warpTo(net.rpcUrl, publicClient, (await c.market(idC)).closeTime + 1n);
      await keeper.pass();
      check(GC, 'closed -> AwaitingOutcome, no transaction', Number((await c.market(idC)).state) === MarketState.AwaitingOutcome, stateName(Number((await c.market(idC)).state)));
      await expectRevert(GC, 'the oracle cannot take over before the creator deadline', () => send(oracle.s, { address: addrs.markets, abi: marketsAbi, functionName: 'resolveOverdue', args: [idC, false] }));
      await expectRevert(GC, 'only the creator can propose', () => send(outsider.s, { address: addrs.markets, abi: marketsAbi, functionName: 'proposeOutcome', args: [idC, false] }));
      await expectRevert(GC, 'oracle cannot resolve a community market directly', () => send(oracle.s, { address: addrs.markets, abi: marketsAbi, functionName: 'resolve', args: [idC, false] }));
      await send(creator.s, { address: addrs.markets, abi: marketsAbi, functionName: 'proposeOutcome', args: [idC, false] });
      await keeper.pass();
      check(GC, 'keeper leaves it alone during the challenge window', Number((await c.market(idC)).state) === MarketState.Proposed, stateName(Number((await c.market(idC)).state)));
      const [, challengeUntil] = await c.read<readonly [bigint, bigint, bigint]>(addrs.markets, marketsAbi, 'deadlines', [idC]);
      await warpTo(net.rpcUrl, publicClient, challengeUntil + 1n);
      let passes = 0;
      while (passes < 20 && Number((await c.market(idC)).state) !== MarketState.Settled) {
        passes++;
        await keeper.pass();
      }
      await stackClaims(idC, planC.length);
      const mC = await c.market(idC);
      check(GC, 'keeper finalized (window over) and settled', Number(mC.state) === MarketState.Settled && mC.outcome === false, `${stateName(Number(mC.state))}, outcome ${mC.outcome ? 'Yes' : 'No'}, ${passes} pass(es)`);
      const credit = await c.read<bigint>(addrs.markets, marketsAbi, 'bondCreditOf', [creator.account.address]);
      check(GC, 'creator bond credited, not pushed', credit === bond, `${fmtUsdc(credit)} USDCMock to withdraw`);
      await send(creator.s, { address: addrs.markets, abi: marketsAbi, functionName: 'withdrawBonds', args: [] });
      const usdcAfter = await c.read<bigint>(addrs.USDC, erc20Abi, 'balanceOf', [creator.account.address]);
      check(GC, 'creator bond withdrawn', usdcAfter === usdcBefore, `${fmtUsdc(usdcBefore)} -> (bond ${fmtUsdc(bond)} posted) -> ${fmtUsdc(usdcAfter)} USDCMock`);
      const poolY = planC.filter((p) => p.side).reduce((a, p) => a + p.amount, 0n);
      const poolN = planC.filter((p) => !p.side).reduce((a, p) => a + p.amount, 0n);
      const qC = multiplier(poolY + poolN, poolN, BigInt(await c.read<number>(addrs.markets, marketsAbi, 'feeBps')));
      const wrong: string[] = [];
      for (const p of planC) {
        const b = bettors[p.b];
        const got = await decryptOwn(b, await c.payout(idC, b.account.address), addrs.markets);
        const want = p.side ? 0n : (p.amount * qC) >> F;
        if (got !== want) wrong.push(`${b.name} got ${fmtUsdc(got)}, reference ${fmtUsdc(want)}`);
      }
      check(GC, 'keeper claimed every position while settling (M-02)', (await claimedEvents(idC)) === planC.length, `${await claimedEvents(idC)} Claimed events for ${planC.length} positions`);
      check(GC, 'all 6 payouts match the reference', wrong.length === 0, wrong.join('; ') || `No pool ${fmtUsdc(poolN)}, Yes pool ${fmtUsdc(poolY)} (pools known only to this script)`);
      await sealedCheck(GC, idC, 'after settlement');
    }

    // ---- 3c. keeper priorities and budget (challenger L-04): spam markets with no bets can't crowd out real ones
    const GK = 'keeper budget';
    {
      const nowK = await chainNow(publicClient);
      const empty: bigint[] = [];
      for (let k = 0; k < 4; k++) {
        await send(admin.s, { address: addrs.markets, abi: marketsAbi, functionName: 'createImported', args: [`E2E: empty market ${k + 1}`, 'Tech', nowK + 3600n, 'e2e'] });
        empty.push(((await c.read<bigint>(addrs.markets, marketsAbi, 'marketCount')) as bigint) - 1n);
      }
      await send(admin.s, { address: addrs.markets, abi: marketsAbi, functionName: 'createImported', args: ['E2E: market with bets, created last', 'Tech', nowK + 3600n, 'e2e'] });
      await rpc(net.rpcUrl, 'evm_mine', []); // bets open from the block after creation (CubraTooEarly)
      const idK = ((await c.read<bigint>(addrs.markets, marketsAbi, 'marketCount')) as bigint) - 1n;
      for (const [k, b] of bettors.entries()) {
        const enc = await b.sdk.encrypt({ values: [{ type: 'euint64', value: usdc(1) }], contractAddress: addrs.markets, userAddress: b.account.address });
        await send(b.s, { address: addrs.markets, abi: marketsAbi, functionName: 'betPublic', args: [idK, k % 2 === 0, enc.encryptedValues[0], enc.inputProof] });
      }
      await warpTo(net.rpcUrl, publicClient, nowK + 3601n);
      // Every market needs an outcome, those without bets too (else they void 30 days after close).
      await resolveImported(net.rpcUrl, publicClient, oracle.s, addrs.markets, [...empty, idK], true);
      const mine = new Set([...empty, idK]);
      const kb = new Keeper({ markets: addrs.markets, sender: keeperActor.s, log: makeLogger('keeper-budget'), maxTxPerPass: 4, maxEmptySettlesPerPass: 1 });
      const order = (await kb.plan(await kb.listMarkets())).filter((t) => mine.has(t.m.id) && t.kind !== 'housekeeping');
      check(GK, 'the market with bets is settled first, the 4 without bets last', order[0]?.m.id === idK && order[0]?.kind === 'settle' && order.length === 5 && order.slice(1).every((t) => t.kind === 'emptySettle'), order.map((t) => `#${t.m.id} ${t.kind}${t.bettors >= 0 ? ` (${t.bettors} bettors)` : ''}`).join(', '));
      const emptyTouched = (r: { actions: { id: bigint; tx?: Hex }[] }) => new Set(r.actions.filter((a) => a.tx && empty.includes(a.id)).map((a) => a.id)).size;
      const r1 = await kb.pass();
      const tx1 = r1.actions.filter((a) => a.tx).length;
      // On a cold node only this keeper runs; next to a dev:stack keeper, it may have done some of the work already.
      check(GK, 'pass 1: at most 4 transactions, all on the market with bets', tx1 <= 4 && (node ? emptyTouched(r1) === 0 && r1.actions.every((a) => a.id === idK) && r1.deferred >= 1 : true), `${tx1} tx (${r1.actions.map((a) => `#${a.id} ${a.action}`).join(', ')}), ${r1.deferred} task(s) deferred`);
      const allDone = async () =>
        Number((await c.market(idK)).state) === MarketState.Settled &&
        (await claimedEvents(idK)) === bettors.length &&
        (await Promise.all(empty.map(async (id) => Number((await c.market(id)).state)))).every((st) => st === MarketState.Settled);
      let passes = 1;
      let maxTx = tx1;
      let maxEmpty = emptyTouched(r1);
      while (passes < 25 && !(await allDone())) {
        passes++;
        const r = await kb.pass();
        maxTx = Math.max(maxTx, r.actions.filter((a) => a.tx).length);
        maxEmpty = Math.max(maxEmpty, emptyTouched(r));
      }
      check(GK, 'all done within the limits: bets market settled and claimed, empty ones settled one per pass', (await allDone()) && maxTx <= 4 && maxEmpty <= 1, `${passes} passes; per pass at most ${maxTx} tx and ${maxEmpty} market(s) without bets`);
    }

    // ---- 3d. a keeper that can't read logs (like on the public BSC testnet RPC) still checks, settles and claims
    // for every position: who bet comes from bettorCount / bettorsOf, not from Bet events.
    const GN = 'no-logs keeper';
    {
      const proxy = await noLogsProxy(net.rpcUrl);
      try {
        const pnet: Network = { ...net, rpcUrl: proxy.url };
        const pClient = publicClientFor(pnet);
        const refused = await pClient.getLogs({ address: addrs.markets, fromBlock: 0n }).then(() => false, () => true);
        check(GN, 'the proxy refuses eth_getLogs', refused, `${proxy.url} answers eth_getLogs with an error, everything else is forwarded`);
        const nk = await actor(pClient, 'nologs-keeper', LOCAL_ROLES.e2eKeepers[1], pnet);
        const keeperN = new Keeper({ markets: addrs.markets, sender: nk.s, log: makeLogger('keeper-nologs') });
        const nowN = await chainNow(publicClient);
        await send(admin.s, { address: addrs.markets, abi: marketsAbi, functionName: 'createImported', args: ['E2E: settled by a keeper without logs?', 'Tech', nowN + 3600n, 'e2e'] });
        await rpc(net.rpcUrl, 'evm_mine', []); // bets open from the block after creation
        const idN = ((await c.read<bigint>(addrs.markets, marketsAbi, 'marketCount')) as bigint) - 1n;
        for (const [k, b] of bettors.entries()) {
          const enc = await b.sdk.encrypt({ values: [{ type: 'ebool', value: k % 2 === 0 }, { type: 'euint64', value: usdc(1) }], contractAddress: addrs.markets, userAddress: b.account.address });
          await send(b.s, { address: addrs.markets, abi: marketsAbi, functionName: 'betHidden', args: [idN, enc.encryptedValues[0], enc.encryptedValues[1], enc.inputProof] });
        }
        const listed = await c.read<readonly Address[]>(addrs.markets, marketsAbi, 'bettorsOf', [idN, 0n, 100n]);
        check(GN, 'bettorsOf lists the 6 bettors, once each, in first-bet order', listed.length === 6 && listed.every((a, k) => a.toLowerCase() === bettors[k].account.address.toLowerCase()), `bettorCount ${await c.read<bigint>(addrs.markets, marketsAbi, 'bettorCount', [idN])}; ${listed.map((a) => a.slice(0, 6)).join(', ')}`);
        await warpTo(net.rpcUrl, publicClient, nowN + 3601n);
        check(GN, 'closed through the proxy view: AwaitingOutcome, no keeper step', Number((await c.market(idN)).state) === MarketState.AwaitingOutcome, stateName(Number((await c.market(idN)).state)));
        await resolveImported(net.rpcUrl, publicClient, oracle.s, addrs.markets, [idN], true);
        let claimsByIt = 0;
        const errs: string[] = [];
        for (let k = 0; k < 5 && Number((await c.market(idN)).state) !== MarketState.Settled; k++) {
          const r = await keeperN.pass();
          claimsByIt += r.actions.filter((a) => a.id === idN && a.action === 'claimFor').length;
          errs.push(...r.errors.map((e) => `#${e.id} ${e.action}: ${e.reason}`));
        }
        const unclaimed: string[] = [];
        for (const b of bettors) if (!(await c.read<readonly [Hex, Hex, boolean, boolean, boolean]>(addrs.markets, marketsAbi, 'positionOf', [idN, b.account.address]))[2]) unclaimed.push(b.name);
        const ev = await claimedEvents(idN); // read directly, not through the proxy
        check(
          GN,
          'settled and every position claimed by a keeper with no logs (bettorsOf)',
          Number((await c.market(idN)).state) === MarketState.Settled && unclaimed.length === 0 && ev === 6 && errs.length === 0 && (node ? claimsByIt === 6 : true),
          `${stateName(Number((await c.market(idN)).state))}; ${ev} Claimed events, ${claimsByIt} claimFor by this keeper${node ? '' : ' (the dev:stack keeper may have claimed some)'}${unclaimed.length ? `; unclaimed: ${unclaimed.join(', ')}` : ''}${errs.length ? `; errors: ${errs.join('; ')}` : ''}`,
        );
        check(GN, 'the keeper never asked for logs', proxy.getLogsAttempts() === 1, `${proxy.getLogsAttempts() - 1} eth_getLogs from the keeper (the 1 refused above was this script's own test)`);
        const b0 = bettors[0];
        const r1 = await tryDecrypt(nk, await c.payout(idN, b0.account.address), addrs.markets);
        const r2 = await tryDecrypt(nk, await metHandle(idN), addrs.markets);
        check(GN, `the keeper that claimed cannot decrypt ${b0.name}'s payout or "minimum met"`, !r1.ok && !r2.ok, `${r1.why} | ${r2.why}`);
      } finally {
        await proxy.close();
      }
    }

    // ---- 4. withdrawals
    const GW = 'withdraw';
    {
      const b = bettors[0];
      const vBefore = await decryptOwn(b, await c.vaultHandle(b.account.address), addrs.vault);
      const cBefore = await decryptOwn(b, await c.cHandle(b.account.address), addrs.cUSDC);
      let enc = await b.sdk.encrypt({ values: [{ type: 'euint64', value: usdc(7) }], contractAddress: addrs.vault, userAddress: b.account.address });
      await send(b.s, { address: addrs.vault, abi: vaultAbi, functionName: 'withdraw', args: [enc.encryptedValues[0], enc.inputProof] });
      const vMid = await decryptOwn(b, await c.vaultHandle(b.account.address), addrs.vault);
      const cMid = await decryptOwn(b, await c.cHandle(b.account.address), addrs.cUSDC);
      check(GW, 'withdraw 7 cUSDC', vMid === vBefore - usdc(7) && cMid === cBefore + usdc(7), `vault ${fmtUsdc(vBefore)} -> ${fmtUsdc(vMid)}, wallet cUSDC ${fmtUsdc(cBefore)} -> ${fmtUsdc(cMid)}`);
      enc = await b.sdk.encrypt({ values: [{ type: 'euint64', value: usdc(1_000_000) }], contractAddress: addrs.vault, userAddress: b.account.address });
      await send(b.s, { address: addrs.vault, abi: vaultAbi, functionName: 'withdraw', args: [enc.encryptedValues[0], enc.inputProof] });
      const vEnd = await decryptOwn(b, await c.vaultHandle(b.account.address), addrs.vault);
      const cEnd = await decryptOwn(b, await c.cHandle(b.account.address), addrs.cUSDC);
      check(GW, 'over-balance withdraw sends 0, no revert', vEnd === vMid && cEnd === cMid, `vault ${fmtUsdc(vEnd)}, wallet ${fmtUsdc(cEnd)}`);
      const wrongUser = await bettors[1].sdk.encrypt({ values: [{ type: 'euint64', value: usdc(1) }], contractAddress: addrs.vault, userAddress: bettors[1].account.address });
      await expectRevert(GW, "an input encrypted for B2 can't be used by B1", () =>
        send(b.s, { address: addrs.vault, abi: vaultAbi, functionName: 'withdraw', args: [wrongUser.encryptedValues[0], wrongUser.inputProof] }),
      );
    }

    // ---- 5. nothing is ever public (H-02): no handle was made publicly decryptable, by anyone, since block 0
    {
      const pub = await publicClient.getLogs({ address: addrs.acl, event: aclAbi.find((x: any) => x.name === 'AllowedForDecryption') as any, fromBlock: 0n });
      check('public', 'no publicly decryptable handle, ever (no AllowedForDecryption event)', pub.length === 0, `${pub.length} AllowedForDecryption event(s) on the ACL since block 0`);
    }

    for (const a of everyone) a.sdk.terminate();
  } finally {
    if (snapshot) {
      const ok = await rpc(net.rpcUrl, 'evm_revert', [snapshot]).catch(() => false);
      log.info(ok ? 'node state restored to before the run' : 'could not restore the node state (evm_revert failed)');
    }
    stopNode();
  }

  // ---- table
  const failed = checks.filter((x) => !x.pass);
  const w = Math.max(...checks.map((x) => x.name.length));
  console.log('\n  Result  Group        Check' + ' '.repeat(Math.max(0, w - 5)) + '  Detail');
  for (const x of checks) console.log(`  ${x.pass ? 'PASS  ' : 'FAIL  '}  ${x.group.padEnd(11)}  ${x.name.padEnd(w)}  ${x.detail}`);
  console.log(`\n  ${checks.length - failed.length}/${checks.length} checks passed in ${((Date.now() - t0) / 1000).toFixed(1)} s${failed.length ? `; FAILED: ${failed.map((f) => f.name).join('; ')}` : ''}\n`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
  console.error(`e2e: ${reason(e)}`);
  if (process.env.CUBRA_LOG_LEVEL === 'debug') console.error(e);
  process.exit(1);
});
