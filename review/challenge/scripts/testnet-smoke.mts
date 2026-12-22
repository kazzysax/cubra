// Cubra smoke test for testnet day (also runs on a local node, through the cleartext transport, as a self-test).
// It measures what the local mock can't tell you: real relayer and KMS latency, real gas, and gas equality.
//
//   cd services
//   # local self-test on a node you started (e.g. npm run dev:stack, or your own node + deploy):
//   npx tsx ../review/challenge/scripts/testnet-smoke.mts --port 8545
//   # BSC testnet, after the deploy (exports/deployments.97.json present), a bettable market id, and two FRESH
//   # funded accounts (a little tBNB each; USDCMock mints to anyone). Keys in files outside the repo:
//   CUBRA_SMOKE_A_KEY_FILE=~/keys/a CUBRA_SMOKE_B_KEY_FILE=~/keys/b NODE_USE_ENV_PROXY=1 \
//     npx tsx ../review/challenge/scripts/testnet-smoke.mts --network bscTestnet --market <id> [--min <closed id>]
//
// What it does, for two accounts A and B (fresh: no earlier position in the market):
//   money in   mint 10 USDC, shield 6 (Zama wrapper), deposit 5 into the vault (confidentialTransferAndCall),
//              user-decrypt the vault balance (EIP-712 permit + relayer + KMS)
//   bets       A hidden Yes 2 | B hidden No 2        -> equal execution gas: Yes vs No (both first entries)
//              A hidden No 1  | B hidden No 1000     -> equal execution gas: covered vs over-balance (becomes 0)
//              A public Yes 1 | B public No 1        -> equal execution gas: public Yes vs No
//   privacy    A and B decrypt their own stakes (expected values), B is refused A's stake, nobody's balance moved
//              by the over-balance bet
//   money out  A withdraws 1 (hidden) and unshields 1 (unwrap, public decryption + KMS proof, finalize)
//   --min id   public decryption (with proof) of market <id>'s "minimum met" bit: latency and value
// "Execution gas" is gasUsed minus the calldata's intrinsic gas (16 per non-zero byte, 4 per zero byte, +21000):
// encrypted inputs and proofs are random bytes, so raw gasUsed differs by a few hundred gas between any two bets.
// Exit code 1 if any check fails. Prints a JSON summary at the end (paste it into review/challenge/TESTNET_PLAN.md).
import type { Address, Hex, PublicClient } from 'viem'; // types only: viem itself loads through services/lib
import { getNetwork, loadAddresses, publicClientFor, walletClientFor, roleAccount, sdkFor, LOCAL_ROLES, localAccount } from '../../../services/lib/network.ts';
import { send, reason, chainNow } from '../../../services/lib/tx.ts';
import { marketsAbi, vaultAbi, erc20Abi } from '../../../services/lib/abi.ts';

const argv = process.argv.slice(2);
const opt = (f: string) => (argv.indexOf(f) >= 0 ? argv[argv.indexOf(f) + 1] : undefined);
const net = getNetwork();
const pub = publicClientFor(net) as PublicClient;
const addrs = loadAddresses(net);
const U = (n: number) => BigInt(Math.round(n * 1e6));
const ZERO = `0x${'0'.repeat(64)}` as Hex;
const results: { check: string; pass: boolean; detail: string }[] = [];
const timings: Record<string, number> = {};
const gas: Record<string, { gasUsed: string; executionGas: string }> = {};
const check = (name: string, pass: boolean, detail: string) => {
  results.push({ check: name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  ${detail}`);
};
async function timed<T>(label: string, fn: () => Promise<T>): Promise<T> {
  const t = Date.now();
  try {
    return await fn();
  } finally {
    timings[label] = Date.now() - t;
  }
}
async function execGas(hash: Hex, gasUsed: bigint): Promise<bigint> {
  const tx = await pub.getTransaction({ hash });
  let g = 21000n;
  for (let i = 2; i < tx.input.length; i += 2) g += tx.input.slice(i, i + 2) === '00' ? 4n : 16n;
  return gasUsed - g;
}

const chainId = await pub.getChainId();
console.log(`network ${net.name} (chain ${chainId}), markets ${addrs.markets}, vault ${addrs.vault}, cUSDC ${addrs.cUSDC}, USDC ${addrs.USDC} (from ${addrs.source})`);

// ---- market: given, or (local only) a fresh imported market created by the local admin
let id: bigint;
if (opt('--market')) id = BigInt(opt('--market')!);
else if (net.name === 'local') {
  const admin = localAccount(LOCAL_ROLES.admin);
  const s = { publicClient: pub, walletClient: walletClientFor(net, admin), account: admin };
  const close = (await chainNow(pub)) + 86_400n;
  const { receipt } = await send(s, { address: addrs.markets, abi: marketsAbi, functionName: 'createImported', args: ['Smoke test market', 'Test', close, 'smoke'] });
  id = (await pub.readContract({ address: addrs.markets, abi: marketsAbi, functionName: 'marketCount' })) as bigint;
  id -= 1n;
  console.log(`created local market ${id} in block ${receipt.blockNumber}`);
} else throw new Error('--market <id> is required on testnet (an Open market whose closeTime is in the future)');

type Who = Awaited<ReturnType<typeof actor>>;
async function actor(name: string, prefix: string, localIndex: number) {
  const account = roleAccount(net, prefix, localIndex);
  const walletClient = walletClientFor(net, account);
  return { name, account, s: { publicClient: pub, walletClient, account }, sdk: await sdkFor(net, pub, walletClient) };
}
const A = await actor('A', 'CUBRA_SMOKE_A', 14);
const B = await actor('B', 'CUBRA_SMOKE_B', 15);

const decrypt = async (w: Who, handle: Hex, contract: Address): Promise<bigint> => {
  if (handle === ZERO) return 0n;
  const r = await w.sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: contract }]);
  return BigInt(Object.values(r)[0] as bigint);
};
const vaultHandle = async (w: Who) => (await pub.readContract({ address: addrs.vault, abi: vaultAbi, functionName: 'balanceOf', args: [w.account.address] })) as Hex;
const position = async (w: Who) =>
  (await pub.readContract({ address: addrs.markets, abi: marketsAbi, functionName: 'positionOf', args: [id, w.account.address] })) as readonly [Hex, Hex, boolean, boolean, boolean];

try {
  for (const w of [A, B]) {
    const p = await position(w);
    if (p[0] !== ZERO || p[1] !== ZERO) throw new Error(`${w.name} (${w.account.address}) already has a position in market ${id}: use fresh accounts`);
  }

  // ---- money in
  const before = new Map<string, bigint>();
  for (const w of [A, B]) {
    const t = w.name;
    await timed(`${t} mint 10 USDC`, () => send(w.s, { address: addrs.USDC, abi: erc20Abi, functionName: 'mint', args: [w.account.address, U(10)] }));
    const v0 = await timed(`${t} user-decrypt vault balance (first: includes permit signature)`, async () => decrypt(w, await vaultHandle(w), addrs.vault));
    await timed(`${t} shield 6 (approve + wrap)`, () => w.sdk.createWrappedToken(addrs.cUSDC).shield(U(6)));
    await timed(`${t} deposit 5 (encrypt + confidentialTransferAndCall)`, () => w.sdk.createToken(addrs.cUSDC).confidentialTransferAndCall(addrs.vault, U(5), '0x'));
    const v1 = await timed(`${t} user-decrypt vault balance (permit cached)`, async () => decrypt(w, await vaultHandle(w), addrs.vault));
    check(`${t}: live deposit through cUSDC credits the vault`, v1 === v0 + U(5), `${v0} -> ${v1}`);
    before.set(t, v1);
  }

  // ---- bets
  const bet = async (w: Who, label: string, hidden: boolean, yes: boolean, amount: bigint) => {
    const contractAddress = addrs.markets;
    const enc = await timed(`${w.name} encrypt (${label})`, () =>
      hidden
        ? w.sdk.encrypt({ values: [{ type: 'ebool', value: yes }, { type: 'euint64', value: amount }], contractAddress, userAddress: w.account.address })
        : w.sdk.encrypt({ values: [{ type: 'euint64', value: amount }], contractAddress, userAddress: w.account.address }),
    );
    const r = await timed(`${w.name} send (${label})`, () =>
      hidden
        ? send(w.s, { address: addrs.markets, abi: marketsAbi, functionName: 'betHidden', args: [id, enc.encryptedValues[0], enc.encryptedValues[1], enc.inputProof] })
        : send(w.s, { address: addrs.markets, abi: marketsAbi, functionName: 'betPublic', args: [id, yes, enc.encryptedValues[0], enc.inputProof] }),
    );
    const eg = await execGas(r.hash, r.gasUsed);
    gas[`${w.name} ${label}`] = { gasUsed: r.gasUsed.toString(), executionGas: eg.toString() };
    return eg;
  };
  const pair = (name: string, a: bigint, b: bigint) => check(`equal gas: ${name}`, a === b, `execution gas ${a} vs ${b} (diff ${a - b})`);
  pair('hidden Yes vs hidden No (first entries, covered)', await bet(A, 'hidden Yes 2', true, true, U(2)), await bet(B, 'hidden No 2', true, false, U(2)));
  pair('hidden covered vs hidden over-balance', await bet(A, 'hidden No 1', true, false, U(1)), await bet(B, 'hidden No 1000 (over balance)', true, false, U(1000)));
  pair('public Yes vs public No', await bet(A, 'public Yes 1', false, true, U(1)), await bet(B, 'public No 1', false, false, U(1)));

  // ---- privacy: own values decrypt to the expected numbers; the other bettor is refused
  const [aY, aN] = await position(A);
  const [bY, bN] = await position(B);
  const aStakes = [await timed('A user-decrypt 2 stakes', async () => decrypt(A, aY, addrs.markets)), await decrypt(A, aN, addrs.markets)];
  const bStakes = [await decrypt(B, bY, addrs.markets), await decrypt(B, bN, addrs.markets)];
  check('A stakes (Yes 3, No 1)', aStakes[0] === U(3) && aStakes[1] === U(1), `${aStakes.join(', ')}`);
  check('B stakes (Yes 0, No 3: the over-balance bet counted 0)', bStakes[0] === 0n && bStakes[1] === U(3), `${bStakes.join(', ')}`);
  check('A vault balance 5 - 4 = 1', (await decrypt(A, await vaultHandle(A), addrs.vault)) === before.get('A')! - U(4), '');
  check('B vault balance 5 - 3 = 2 (nothing taken by the over-balance bet)', (await decrypt(B, await vaultHandle(B), addrs.vault)) === before.get('B')! - U(3), '');
  try {
    const v = await timed('B tries to decrypt A’s Yes stake', () => decrypt(B, aY, addrs.markets));
    check('B is refused A’s stake', false, `B decrypted ${v}`);
  } catch (e) {
    check('B is refused A’s stake', true, reason(e).slice(0, 100));
  }

  // ---- money out: withdraw (hidden), then unshield (public amount: unwrap, public decryption with proof, finalize)
  {
    const enc = await timed('A encrypt (withdraw 1, bound to the vault)', () =>
      A.sdk.encrypt({ values: [{ type: 'euint64', value: U(1) }], contractAddress: addrs.vault, userAddress: A.account.address }),
    );
    await timed('A send (withdraw 1)', () => send(A.s, { address: addrs.vault, abi: vaultAbi, functionName: 'withdraw', args: [enc.encryptedValues[0], enc.inputProof] }));
    const usdc0 = (await pub.readContract({ address: addrs.USDC, abi: erc20Abi, functionName: 'balanceOf', args: [A.account.address] })) as bigint;
    let tFinalizing = 0;
    let tFinalizeSent = 0;
    const t0 = Date.now();
    await A.sdk.createWrappedToken(addrs.cUSDC).unshield(U(1), {
      onUnwrapSubmitted: () => (timings['A unshield: unwrap tx submitted'] = Date.now() - t0),
      onFinalizing: () => (tFinalizing = Date.now()),
      onFinalizeSubmitted: () => (tFinalizeSent = Date.now()),
    });
    timings['A unshield: total (unwrap, public decryption + proof, finalize)'] = Date.now() - t0;
    if (tFinalizing && tFinalizeSent) timings['A unshield: public decryption + proof (finalizing -> finalize submitted)'] = tFinalizeSent - tFinalizing;
    const usdc1 = (await pub.readContract({ address: addrs.USDC, abi: erc20Abi, functionName: 'balanceOf', args: [A.account.address] })) as bigint;
    check('A unshield 1 pays 1 USDC (public decryption proof accepted on-chain)', usdc1 - usdc0 === U(1), `${usdc0} -> ${usdc1}`);
  }

  // ---- optional: public decryption of a market's minimum bit
  if (opt('--min')) {
    const mid = BigInt(opt('--min')!);
    const h = (await pub.readContract({ address: addrs.markets, abi: marketsAbi, functionName: 'minimumCheckHandle', args: [mid] })) as Hex;
    if (h === ZERO) check(`market ${mid} minimum bit`, false, 'no minimum check requested yet');
    else {
      const r = (await timed(`public decryption with proof of market ${mid}'s minimum bit`, () => A.sdk.decryption.decryptPublicValuesWithProof([h]))) as {
        clearValues: Record<string, unknown>;
        decryptionProof: Hex;
      };
      check(`market ${mid} minimum bit decrypts publicly with a KMS proof`, r.decryptionProof.length > 2, `value ${String(Object.values(r.clearValues)[0])}, proof ${(r.decryptionProof.length - 2) / 2} bytes`);
    }
  }
} catch (e) {
  check('run completed', false, reason(e));
} finally {
  A.sdk.terminate();
  B.sdk.terminate();
}

const failed = results.filter((r) => !r.pass).length;
console.log(JSON.stringify({ network: net.name, chainId, market: String(id), accounts: { A: A.account.address, B: B.account.address }, failed, timingsMs: timings, gas, results }, null, 2));
process.exit(failed ? 1 : 0);
