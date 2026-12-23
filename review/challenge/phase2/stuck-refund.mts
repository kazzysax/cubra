// [stuck-refund.mts is built from linkage.mts's setup] Phase 2 linkage PoC (FINDINGS P2-01, P2-02, P2-03). LOCAL node only: refuses any chain but 31337, and any node
// where account #0 has already sent a transaction (it deploys its own stack from contracts/artifacts, read-only).
//
//   cd services && npx tsx ../review/challenge/phase2/linkage.mts --port 8600
//
// Real contracts (CubraVault v2 with rounds, min 3, window 1 h) and the real Zama SDK flow (cleartext transport).
// Users behave as the app makes them: each profile claims the deposit rounds its wallet put money into
// (app/src/profile/store.ts noteDepositRound -> MoneyPhase2 ClaimStep), and "split withdrawal (same address)" pays
// the user's own wallet in several rounds (CONFIDENTIALITY §5).
// Then an OBSERVER that reads only public events links:
//   A. a profile to its wallet, by intersecting the depositor sets of the rounds the profile claimed;
//   B. a lone real depositor to its profile, when an attacker floods the round with 0-amount deposits (gas only);
//   C. a profile to the address it "split-withdraws" to, by intersecting the requester sets of the rounds that
//      paid that address.
// Exit 0 when every link the observer claims is correct (the PoC shows the leak).
import type { Address, Hex } from 'viem';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
// viem lives in services/node_modules (this file sits outside services/): load it from there.
const { encodeAbiParameters, getAddress, parseEther } = createRequire(new URL('../../../services/package.json', import.meta.url))('viem') as typeof import('viem');
import { getNetwork, localAccount, publicClientFor, sdkFor, walletClientFor } from '../../../services/lib/network.ts';
import { send } from '../../../services/lib/tx.ts';
import { cTokenAbi, erc20Abi, vaultAbi } from '../../../services/lib/abi.ts';
import { openProfileTypedData, profileAccount, profileKeyFromSignature, withdrawalAccount } from '../../../services/lib/profile.ts';
import { rpc, warpTo } from '../../../services/dev/local.ts';

const net = getNetwork('local');
const pc = publicClientFor(net);
if ((await pc.getChainId()) !== 31337) throw new Error('local only');
if ((await pc.getTransactionCount({ address: localAccount(0).address })) !== 0) throw new Error('account #0 has sent transactions: not a fresh node of mine');

const art = (p: string) => JSON.parse(readFileSync(new URL(`../../../contracts/artifacts/contracts/${p}`, import.meta.url), 'utf8'));
const U = (n: number) => BigInt(Math.round(n * 1e6));
const admin = localAccount(0);
const relayer = localAccount(1); // stands in for the Cubra relayer: funds profiles, closes rounds, pays out
const adminW = walletClientFor(net, admin);
const relayerS = { publicClient: pc, walletClient: walletClientFor(net, relayer), account: relayer };
async function deploy(path: string, args: unknown[]): Promise<Address> {
  const a = art(path);
  const hash = await adminW.deployContract({ abi: a.abi, bytecode: a.bytecode, args, account: admin, chain: adminW.chain });
  return getAddress((await pc.waitForTransactionReceipt({ hash })).contractAddress!);
}
const usdcA = await deploy('mocks/USDCMock.sol/USDCMock.json', []);
const cusdcA = await deploy('mocks/CUSDCMock.sol/CUSDCMock.json', [usdcA]);
const vaultA = await deploy('CubraVault.sol/CubraVault.json', [cusdcA, admin.address, 3n, 3600n, 86400n]);
const marketsA = await deploy('CubraMarkets.sol/CubraMarkets.json', [
  { vault: vaultA, bondToken: usdcA, oracle: relayer.address, admin: admin.address, creatorBond: U(10), challengeBond: U(10), challengeWindow: 86400n, creatorDeadline: 172800n, feeBps: 0 },
]);
await send({ publicClient: pc, walletClient: adminW, account: admin }, { address: vaultA, abi: vaultAbi, functionName: 'bindMarkets', args: [marketsA] });
console.log(`deployed: vault ${vaultA}, cUSDC ${cusdcA} (min round 3, window 1 h)`);

type Actor = Awaited<ReturnType<typeof actor>>;
async function actor(name: string, account: ReturnType<typeof localAccount> | ReturnType<typeof profileAccount>) {
  const walletClient = walletClientFor(net, account as any);
  return { name, account, s: { publicClient: pc, walletClient, account: account as any }, sdk: await sdkFor(net, pc, walletClient) };
}
// Six honest users (wallet W_i, profile P_i from the wallet's signature, as the app derives it) and an attacker.
const users = await Promise.all(
  [2, 3, 4, 5, 6, 7].map(async (idx, k) => {
    const w = localAccount(idx);
    const key = await profileKeyFromSignature(await w.signTypedData(openProfileTypedData(31337, vaultA)), { wallet: w.address, chainId: 31337, vault: vaultA });
    return { n: k + 1, W: await actor(`W${k + 1}`, w), P: await actor(`P${k + 1}`, profileAccount(key)), key };
  }),
);
const attackers = await Promise.all([8, 9].map((idx, k) => actor(`A${k + 1}`, localAccount(idx))));
const label = new Map<string, string>();
for (const u of users) {
  label.set(u.W.account.address.toLowerCase(), u.W.name);
  label.set(u.P.account.address.toLowerCase(), u.P.name);
}
for (const a of attackers) label.set(a.account.address.toLowerCase(), a.name);
const L = (a: string) => label.get(a.toLowerCase()) ?? `${a.slice(0, 8)}…`;

// Money in: wallets mint and shield; profiles get gas from the "relayer".
for (const x of [...users.map((u) => u.W), ...attackers]) {
  await send(x.s, { address: usdcA, abi: erc20Abi, functionName: 'mint', args: [x.account.address, U(100)] });
  await x.sdk.createWrappedToken(cusdcA).shield(U(100));
}
for (const u of users) {
  const h = await relayerS.walletClient.sendTransaction({ account: relayer, chain: relayerS.walletClient.chain, to: u.P.account.address, value: parseEther('5') });
  await pc.waitForTransactionReceipt({ hash: h });
}

const depositFor = async (w: Actor, profile: Address, amount: bigint) => {
  const e = await w.sdk.encrypt({ values: [{ type: 'eaddress', value: profile }], contractAddress: vaultA, userAddress: cusdcA });
  const data = encodeAbiParameters([{ type: 'bytes32' }, { type: 'bytes' }], [e.encryptedValues[0] as Hex, e.inputProof]);
  await w.sdk.createToken(cusdcA).confidentialTransferAndCall(vaultA, amount, data);
};
const closeDeposit = async () => {
  const [, id] = (await pc.readContract({ address: vaultA, abi: vaultAbi, functionName: 'currentDepositRound' })) as readonly [boolean, bigint];
  const info = (await pc.readContract({ address: vaultA, abi: vaultAbi, functionName: 'depositRound', args: [id] })) as { openedAt: bigint };
  await warpTo(net.rpcUrl, pc, info.openedAt + 3601n);
  await send(relayerS, { address: vaultA, abi: vaultAbi, functionName: 'closeDepositRound' });
  return id;
};
const claim = (p: Actor, round: bigint) => send(p.s, { address: vaultA, abi: vaultAbi, functionName: 'claimDepositRound', args: [round] });

const u = users;
// Three users get a Cubra balance (one deposit round of 3, claimed).
for (const k of [0, 1, 2]) await depositFor(u[k].W, u[k].P.account.address, U(10));
const R0 = await closeDeposit();
for (const k of [0, 1, 2]) await claim(u[k].P, R0);
const withdraw = async (p: Actor, amount: bigint, dest: Address) => {
  const e = await p.sdk.encrypt({ values: [{ type: 'euint64', value: amount }, { type: 'eaddress', value: dest }], contractAddress: vaultA, userAddress: p.account.address });
  await send(p.s, { address: vaultA, abi: vaultAbi, functionName: 'requestWithdrawal', args: [e.encryptedValues[0], e.encryptedValues[1], false, e.inputProof] });
};
const D3 = withdrawalAccount(u[2].key, 0).address;
// P1 and P2 file withdrawals; the round stays below the minimum for 24 h, so both take theirs back (app: "Get it back").
await withdraw(u[0].P, U(3), withdrawalAccount(u[0].key, 0).address);
await withdraw(u[1].P, U(4), withdrawalAccount(u[1].key, 0).address);
const [, X0] = (await pc.readContract({ address: vaultA, abi: vaultAbi, functionName: 'currentWithdrawalRound', args: [false] })) as readonly [boolean, bigint];
const info = (await pc.readContract({ address: vaultA, abi: vaultAbi, functionName: 'withdrawalRound', args: [X0] })) as { openedAt: bigint };
await warpTo(net.rpcUrl, pc, info.openedAt + 86401n);
for (const k of [0, 1]) await send(u[k].P.s, { address: vaultA, abi: vaultAbi, functionName: 'cancelWithdrawal', args: [X0] });
// P3 now files into the same (still open) round: 3 slots, closable at once; it closes and pays P3's one-time address.
await withdraw(u[2].P, U(6), D3);
const after = (await pc.readContract({ address: vaultA, abi: vaultAbi, functionName: 'withdrawalRound', args: [X0] })) as { slots: number; closable: boolean };
console.log(`withdrawal round ${X0}: ${after.slots} slots, closable ${after.closable} (2 of them cancelled)`);
await send(relayerS, { address: vaultA, abi: vaultAbi, functionName: 'closeWithdrawalRound', args: [false] });
await send(relayerS, { address: vaultA, abi: vaultAbi, functionName: 'payOut', args: [X0, D3] });
const dec = async (a: Actor, h: Hex, c: Address) => (/^0x0+$/.test(h) ? 0n : BigInt(Object.values(await a.sdk.decryption.decryptValues([{ encryptedValue: h, contractAddress: c }]))[0] as any));
const d3 = await actor('D3', withdrawalAccount(u[2].key, 0));
const got = await dec(d3, (await pc.readContract({ address: cusdcA, abi: cTokenAbi, functionName: 'confidentialBalanceOf', args: [D3] })) as Hex, cusdcA);
console.log(`sanity: D3 received ${got} (expect 6000000)`);

// Observer: public events only.
const ev = async (n: string) => (await pc.getContractEvents({ address: vaultA, abi: vaultAbi, eventName: n as any, args: { round: X0 } as any, fromBlock: 0n })) as unknown as { args: Record<string, any> }[];
const req = new Set((await ev('WithdrawalRequested')).map((l) => getAddress(l.args.profile)));
for (const l of await ev('WithdrawalCancelled')) req.delete(getAddress(l.args.profile));
const paid = (await ev('PaidOut')).map((l) => getAddress(l.args.destination));
console.log(`round ${X0}: requesters left after cancels {${[...req].join(', ')}}, paid {${paid.join(', ')}}`);
const ok = req.size === 1 && [...req][0] === u[2].P.account.address && paid.length === 1 && paid[0] === D3;
console.log(ok ? `LINKED  one-time address ${D3} <- profile P3 ${u[2].P.account.address} (correct)` : 'no link');
for (const x of [...users.flatMap((y) => [y.W, y.P]), ...attackers, d3]) x.sdk.terminate();
process.exit(ok ? 0 : 1);
