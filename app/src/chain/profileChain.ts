/**
 * Phase 2: the profile's own actions (docs/PHASE2.md §2). The profile key is a local viem account and the Zama SDK
 * signer: bets, claims, withdrawals and decryption are signed in this browser by the profile, never by the wallet,
 * and sent by the profile itself. Its encrypted inputs are for (contract, user = profile). Gas comes from the Cubra
 * relayer (POST /gas), never from the wallet, so no transaction links the two.
 * The SDK keeps the profile's permits and transport keys in memory only, like the key itself.
 */
import { MemoryStorage, ZamaSDK } from '@zama-fhe/sdk';
import { createConfig } from '@zama-fhe/sdk/viem';
import { createPublicClient, createWalletClient, http, parseEther, parseEventLogs, type Abi, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet, hardhat } from 'viem/chains';
import { ADDRESSES, BSC_RPC, LOCAL_RPC, MODE } from '../config/mode';
import { runtimeAbi } from '../lib/abi';
import { contractErrorName } from '../lib/errors';
import { ALREADY_PAID, MARKET_OPENING, type Clear, type CubraActions, type OnStage } from '../data/types';
import { chainReads } from './reads';
import { requestGas } from './relayer';
import { roundsAbi } from './rounds';
import { fheTarget, zamaCommon } from './zama';

export type ProfileActions = Pick<
  CubraActions,
  'bet' | 'claim' | 'decrypt' | 'resetPrivate' | 'claimDepositRound' | 'requestWithdrawal' | 'closeWithdrawalRound'
>;

/** Below this the profile asks the relayer for gas before it sends. */
const MIN_GAS = MODE === 'testnet' ? parseEther('0.002') : parseEther('0.01');

function need(a: Address | undefined, name: string): Address {
  if (!a) throw new Error(`No ${name} address yet. Waiting for contracts/exports.`);
  return a;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function profileChain(key: Hex): { actions: ProfileActions; dispose: () => void } {
  const account = privateKeyToAccount(key);
  const rpc = MODE === 'testnet' ? BSC_RPC : LOCAL_RPC;
  const chain = MODE === 'testnet' ? bscTestnet : hardhat;
  const transport = http(rpc);
  const publicClient = createPublicClient({ chain, transport });
  const walletClient = createWalletClient({ account, chain, transport });
  const fhe = fheTarget();
  const sdk = new ZamaSDK(
    createConfig({
      ...zamaCommon,
      publicClient: publicClient as never,
      walletClient,
      chains: [fhe.chain],
      relayers: { [fhe.chain.id]: fhe.relayer } as never,
      storage: new MemoryStorage(),
    }),
  );
  const me = account.address;
  const markets = () => need(ADDRESSES.markets, 'markets');
  const vault = () => need(ADDRESSES.vault, 'vault');
  const M = runtimeAbi.markets as Abi;

  /** Ask the relayer for gas when the profile is low, and wait for it to land (it batches top-ups). */
  async function gas(on: OnStage) {
    if ((await publicClient.getBalance({ address: me })) >= MIN_GAS) return;
    on('gas');
    await requestGas(me);
    const end = Date.now() + 8 * 60_000;
    while (Date.now() < end) {
      await sleep(3000);
      if ((await publicClient.getBalance({ address: me }).catch(() => 0n)) >= MIN_GAS) return;
    }
    throw new Error('The relayer hasn’t topped up your profile’s gas yet. Nothing was sent; try again in a few minutes.');
  }

  async function send(on: OnStage, req: { address: Address; abi: Abi; functionName: string; args: readonly unknown[] }) {
    await gas(on);
    on('signing');
    const hash = await walletClient.writeContract({ ...req, account, chain } as never);
    on('confirming', { txHash: hash });
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== 'success') throw new Error('The transaction reverted.');
    return receipt;
  }

  /** L-02: a bet in the market's creation block reverts CubraTooEarly; wait one block and go on. */
  async function whenOpen(on: OnStage, req: { address: Address; abi: Abi; functionName: string; args: readonly unknown[] }) {
    for (let i = 0; i < 2; i++) {
      try {
        await publicClient.simulateContract({ ...req, account } as never);
        return;
      } catch (e) {
        if (contractErrorName(e) !== 'CubraTooEarly') return;
        on('signing', { note: MARKET_OPENING });
        await sleep(2500);
      }
    }
    throw new Error('Market opens in a moment. Betting starts one block after a market is created; try again in a few seconds. Nothing was sent.');
  }

  const actions: ProfileActions = {
    async bet(id, isYes, amount, hideSide, on) {
      on('encrypting');
      const enc = hideSide
        ? await sdk.encrypt({ values: [{ type: 'ebool', value: isYes }, { type: 'euint64', value: amount }], contractAddress: markets(), userAddress: me })
        : await sdk.encrypt({ values: [{ type: 'euint64', value: amount }], contractAddress: markets(), userAddress: me });
      const req = hideSide
        ? { address: markets(), abi: M, functionName: 'betHidden', args: [id, enc.encryptedValues[0], enc.encryptedValues[1], enc.inputProof] }
        : { address: markets(), abi: M, functionName: 'betPublic', args: [id, isYes, enc.encryptedValues[0], enc.inputProof] };
      await gas(on);
      await whenOpen(on, req);
      await send(on, req);
      on('done');
    },
    async claim(id, on) {
      const paid = async () => (await chainReads.position(id, me)).claimed;
      if (await paid()) return on('done', { note: ALREADY_PAID });
      try {
        await send(on, { address: markets(), abi: M, functionName: 'claim', args: [id] });
        on('done');
      } catch (e) {
        if (await paid().catch(() => false)) return on('done', { note: ALREADY_PAID });
        throw e;
      }
    },
    async decrypt(items, on) {
      const contracts = [...new Set(items.map((i) => i.contract))];
      if (!(await sdk.permits.hasPermit(contracts).catch(() => false))) {
        // Signed by the profile key in this browser: no wallet prompt. Scoped to Cubra's contracts, never a wildcard.
        on('permit');
        const scope = [ADDRESSES.markets, ADDRESSES.vault].filter(Boolean) as Address[];
        await sdk.permits.grantPermit([...new Set([...scope, ...contracts])]);
      }
      on('decrypting');
      const res = await sdk.decryption.decryptValues(items.map((i) => ({ encryptedValue: i.handle, contractAddress: i.contract })));
      on('done');
      const out: Record<Hex, Clear> = {};
      for (const i of items) {
        const v = res[i.handle];
        out[i.handle] = typeof v === 'boolean' ? v : BigInt((v as bigint | string | number | undefined) ?? 0);
      }
      return out;
    },
    async resetPrivate() {
      await sdk.permits.clear();
    },
    async claimDepositRound(round, on) {
      await send(on, { address: vault(), abi: roundsAbi as Abi, functionName: 'claimDepositRound', args: [round] });
      on('done');
    },
    async requestWithdrawal(amount, destination, toUSDC, on) {
      on('encrypting');
      // Amount and destination in ONE encrypt call for (contract = vault, user = profile): one proof, nobody else can reuse it.
      const enc = await sdk.encrypt({
        values: [
          { type: 'euint64', value: amount },
          { type: 'eaddress', value: destination },
        ],
        contractAddress: vault(),
        userAddress: me,
      });
      const receipt = await send(on, {
        address: vault(),
        abi: roundsAbi as Abi,
        functionName: 'requestWithdrawal',
        args: [enc.encryptedValues[0], enc.encryptedValues[1], toUSDC, enc.inputProof],
      });
      on('done');
      const ev = parseEventLogs({ abi: roundsAbi, eventName: 'WithdrawalRequested', logs: receipt.logs });
      if (!ev[0]) throw new Error('Filed, but the round number wasn’t in the receipt. Refresh to see it.');
      return ev[0].args.round;
    },
    async closeWithdrawalRound(toUSDC, on) {
      await send(on, { address: vault(), abi: roundsAbi as Abi, functionName: 'closeWithdrawalRound', args: [toUSDC] });
      on('done');
    },
  };
  return { actions, dispose: () => sdk.dispose() };
}
