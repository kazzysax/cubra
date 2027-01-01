/**
 * Real actions against the contracts, through the Zama React SDK and wagmi.
 * - Deposit: ONE wallet transaction, cUSDC.confidentialTransferAndCall(vault, enc, proof, "") with the input
 *   encrypted for (contract = cUSDC, user = wallet) by the SDK's useConfidentialTransferAndCall.
 * - Bets: isYes (ebool) and amount (euint64) in ONE encrypt call for (contract = markets, user = wallet), so
 *   they share a proof. Public bets encrypt only the amount.
 * - Withdraw: amount encrypted for (contract = vault, user = wallet).
 * Every stage reported to the UI is a real step: the SDK's own encrypt/submit events or our own tx lifecycle.
 */
import { PHASE2, PROFILE_LOCKED } from '../config/phase';
import {
  useConfidentialTransferAndCall,
  useEncrypt,
  useShield,
  useUnshield,
  useZamaSDK,
} from '@zama-fhe/react-sdk';
import type { ZamaSDKEvent } from '@zama-fhe/sdk';
import { useMemo } from 'react';
import { encodeAbiParameters, parseEventLogs, type Abi, type Address, type Hex } from 'viem';
import { useConnection } from 'wagmi';
import { getAccount, getBlockNumber, simulateContract, switchChain, waitForTransactionReceipt, writeContract } from 'wagmi/actions';
import { ADDRESSES, CHAIN_ID } from '../config/mode';
import { runtimeAbi } from '../lib/abi';
import { contractErrorName } from '../lib/errors';
import { ALREADY_PAID, MARKET_OPENING, type Clear, type CubraActions, type OnStage } from '../data/types';
import { zamaEvents } from './events';
import { chainReads } from './reads';
import { roundsAbi } from '../lib/roundsAbi';
import { wagmiConfig } from './wagmi';

function need(a: Address | undefined, name: string): Address {
  if (!a) throw new Error(`No ${name} address yet. Waiting for contracts/exports.`);
  return a;
}

/** Map SDK lifecycle events to the stages the UI shows, while `run` is in flight. */
async function tracked<T>(on: OnStage, run: () => Promise<T>): Promise<T> {
  const off = zamaEvents.on((e: ZamaSDKEvent) => {
    switch (e.type) {
      case 'encrypt:start':
        return on('encrypting');
      case 'encrypt:end':
        return on('wallet');
      case 'approveUnderlying:submitted':
        return on('approve', { txHash: e.txHash });
      case 'shield:submitted':
      case 'wrap:submitted':
      case 'transfer:submitted':
      case 'unwrap:submitted':
      case 'unshield:phase1_submitted':
        return on('confirming', { txHash: e.txHash });
      case 'unshield:phase2_started':
        return on('proof');
      case 'unshield:phase2_submitted':
      case 'finalizeUnwrap:submitted':
        return on('finalizing', { txHash: e.txHash });
      case 'decrypt:start':
        return on('decrypting');
      default:
        return undefined;
    }
  });
  try {
    const out = await run();
    on('done');
    return out;
  } finally {
    off();
  }
}

/** Send one contract write and wait for its block, reporting the real stages. */
async function send(
  on: OnStage,
  req: { address: Address; abi: Abi; functionName: string; args?: readonly unknown[]; account: Address },
): Promise<Hex> {
  on('wallet');
  const hash = await writeContract(wagmiConfig, req as never);
  on('confirming', { txHash: hash });
  const receipt = await waitForTransactionReceipt(wagmiConfig, { hash });
  if (receipt.status !== 'success') throw new Error('The transaction reverted.');
  return hash;
}

/** Resolve true once the chain has a block after `after`, false after `ms`. */
async function nextBlock(after: bigint, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    await new Promise((r) => setTimeout(r, 700));
    if ((await getBlockNumber(wagmiConfig).catch(() => after)) > after) return true;
  }
  return false;
}

/**
 * Challenger L-02: a bet in the market's creation block reverts CubraTooEarly, and a wallet estimates on `latest`,
 * so a creator betting right after creating would see a failure. Simulate first; if it's that, wait for the next
 * block (up to a few seconds) and go on. Still too early: a calm error, nothing sent.
 */
async function whenOpen(on: OnStage, req: { address: Address; abi: Abi; functionName: string; args: readonly unknown[]; account: Address }) {
  for (let i = 0; i < 2; i++) {
    try {
      await simulateContract(wagmiConfig, req as never);
      return;
    } catch (e) {
      if (contractErrorName(e) !== 'CubraTooEarly') return; // anything else: let the wallet report it as usual
      on('wallet', { note: MARKET_OPENING });
      const at = await getBlockNumber(wagmiConfig);
      if (i === 1 || !(await nextBlock(at, 8_000))) break;
    }
  }
  throw new Error('Market opens in a moment. Betting starts one block after a market is created; try again in a few seconds. Nothing was sent.');
}

/**
 * A wallet can change network at any moment, and a transaction sent on the wrong one would spend gas on nothing.
 * Every action first moves the wallet to Cubra's chain (adding it if the wallet lacks it), and stops if it can't.
 */
export function onRightChain(actions: CubraActions): CubraActions {
  const guard = (fn: (...args: unknown[]) => Promise<unknown>) => async (...args: unknown[]) => {
    const { isConnected, chainId } = getAccount(wagmiConfig);
    if (isConnected && chainId !== CHAIN_ID) await switchChain(wagmiConfig, { chainId: CHAIN_ID });
    return fn(...args);
  };
  return Object.fromEntries(
    Object.entries(actions).map(([name, fn]) => [name, name === 'resetPrivate' ? fn : guard(fn as (...args: unknown[]) => Promise<unknown>)]),
  ) as unknown as CubraActions;
}

const locked = (): never => {
  throw new Error(PROFILE_LOCKED);
};
/** Phase 2 profile actions while no profile is open (ZamaBridge swaps in the profile's own). */
const profileLocked = { claimDepositRound: locked, claimDepositRounds: locked, requestWithdrawal: locked, closeWithdrawalRound: locked, cancelWithdrawal: locked } as const;
const phase2Off = { depositToRound: locked, closeDepositRound: locked, payOut: locked, refundDeposit: locked, finishPayout: locked, oneTimeGas: locked } as const;

export function useChainActions(): CubraActions {
  const sdk = useZamaSDK();
  const { address } = useConnection();
  const { mutateAsync: encryptAsync } = useEncrypt();
  const cusdc = ADDRESSES.cusdc ?? '0x0000000000000000000000000000000000000000';
  const { mutateAsync: shieldAsync } = useShield({ address: cusdc });
  const { mutateAsync: unshieldAsync } = useUnshield(cusdc);
  const { mutateAsync: transferAndCallAsync } = useConfidentialTransferAndCall({ address: cusdc });

  return useMemo<CubraActions>(() => {
    const me = () => {
      if (!address) throw new Error('Connect a wallet first.');
      return address;
    };
    const markets = () => need(ADDRESSES.markets, 'markets');
    const vault = () => need(ADDRESSES.vault, 'vault');
    const M = runtimeAbi.markets as Abi;
    const call = (on: OnStage, functionName: string, args: readonly unknown[]) =>
      send(on, { address: markets(), abi: M, functionName, args, account: me() }).then(() => on('done'));

    return {
      async mintUsdc(amount, on) {
        // The test token only mints so much at a time: ask for less if it refuses this amount.
        const req = (value: bigint) => ({ address: need(ADDRESSES.usdc, 'USDC'), abi: runtimeAbi.usdc as Abi, functionName: 'mint', args: [me(), value], account: me() });
        const ok = await simulateContract(wagmiConfig, req(amount) as never).then(() => true, () => false);
        await send(on, req(ok ? amount : amount / 10n));
        on('done');
      },
      async shield(amount, on) {
        me();
        await tracked(on, () => {
          on('wallet');
          return shieldAsync({ amount });
        });
      },
      async deposit(amount, on) {
        me();
        const contracts = [need(ADDRESSES.cusdc, 'cUSDC')];
        // The SDK's balance pre-check decrypts the user's own cUSDC balance; only run it if a permit exists,
        // so a deposit stays one wallet prompt. A short balance moves an encrypted 0, never a revert.
        const skipBalanceCheck = !(await sdk.permits.hasPermit(contracts).catch(() => false));
        await tracked(on, () => transferAndCallAsync({ to: vault(), amount, data: '0x', skipBalanceCheck }));
      },
      // Phase 2 wallet actions; a flag-off build drops them (P2-L-01).
      ...(PHASE2
        ? {
        async depositToRound(amount, profile, on) {
          me();
          const token = need(ADDRESSES.cusdc, 'cUSDC');
          on('encrypting');
          // Phase 2 (ICubraVaultRounds): the profile address rides in the hook data, encrypted for
          // (contract = vault, user = cUSDC) because cUSDC is the hook's caller. The amount is encrypted by the SDK for
          // (contract = cUSDC, user = wallet), as in Phase 1. Still ONE wallet transaction.
          const enc = await encryptAsync({ values: [{ type: 'eaddress', value: profile }], contractAddress: vault(), userAddress: token });
          const data = encodeAbiParameters([{ type: 'bytes32' }, { type: 'bytes' }], [enc.encryptedValues[0], enc.inputProof]);
          const skipBalanceCheck = !(await sdk.permits.hasPermit([token]).catch(() => false));
          const res = await tracked(on, () => transferAndCallAsync({ to: vault(), amount, data, skipBalanceCheck }));
          // P2-L-03: the round comes from this transaction's own DepositedToRound event, never from a guess.
          const r = res as unknown as { txHash?: Hex; receipt?: { logs?: readonly unknown[] } };
          let logs = r.receipt?.logs as never;
          if (!logs && r.txHash) logs = (await waitForTransactionReceipt(wagmiConfig, { hash: r.txHash })).logs as never;
          const ev = parseEventLogs({ abi: roundsAbi, eventName: 'DepositedToRound', logs: logs ?? [] });
          if (ev[0]) return ev[0].args.round;
          throw new Error('Deposited, but the round number wasn’t in the receipt. It shows under Claim once you reload.');
        },
        async closeDepositRound(on) {
          await send(on, { address: vault(), abi: roundsAbi as Abi, functionName: 'closeDepositRound', args: [], account: me() });
          on('done');
        },
        async payOut(round, destination, on) {
          // A one-time address signs its own payout request (light proof of work); any other address does more work.
          const [{ relayerPayOut }, { oneTimeKeyOf }] = await Promise.all([import('./relayer'), import('../profile/store')]);
          await relayerPayOut(round, destination, oneTimeKeyOf(destination), on);
        },
        async refundDeposit(round, on) {
          await send(on, { address: vault(), abi: roundsAbi as Abi, functionName: 'refundDeposit', args: [round], account: me() });
          on('done');
        },
        async finishPayout(round, destination, on) {
          const { relayerFinalize } = await import('./relayer');
          await relayerFinalize(round, destination, on);
        },
        async oneTimeGas(round, destination, on) {
          // M-03: gas for a one-time address comes from the relayer, never from the wallet.
          const [{ requestGas }, { profileClient }] = await Promise.all([import('./relayer'), import('./profileRpc')]);
          on('gas');
          await requestGas(destination, { kind: 'withdrawal', id: round });
          const end = Date.now() + 8 * 60_000;
          while (Date.now() < end) {
            if ((await profileClient().getBalance({ address: destination }).catch(() => 0n)) > 0n) return on('done');
            await new Promise((r) => setTimeout(r, 3000));
          }
          throw new Error('The relayer hasn’t topped up this address yet. Try again in a few minutes.');
        },
          }
        : phase2Off),
      ...profileLocked,
      async withdraw(amount, on) {
        on('encrypting');
        const enc = await encryptAsync({ values: [{ type: 'euint64', value: amount }], contractAddress: vault(), userAddress: me() });
        await send(on, { address: vault(), abi: runtimeAbi.vault as Abi, functionName: 'withdraw', args: [enc.encryptedValues[0], enc.inputProof], account: me() });
        on('done');
      },
      async unshield(amount, on) {
        me();
        await tracked(on, () => {
          on('encrypting');
          return unshieldAsync({ amount });
        });
      },
      async bet(id, isYes, amount, hideSide, on) {
        on('encrypting');
        if (hideSide) {
          const enc = await encryptAsync({
            values: [
              { type: 'ebool', value: isYes },
              { type: 'euint64', value: amount },
            ],
            contractAddress: markets(),
            userAddress: me(),
          });
          const req = { address: markets(), abi: M, functionName: 'betHidden', args: [id, enc.encryptedValues[0], enc.encryptedValues[1], enc.inputProof], account: me() };
          await whenOpen(on, req);
          await send(on, req);
        } else {
          const enc = await encryptAsync({ values: [{ type: 'euint64', value: amount }], contractAddress: markets(), userAddress: me() });
          const req = { address: markets(), abi: M, functionName: 'betPublic', args: [id, isYes, enc.encryptedValues[0], enc.inputProof], account: me() };
          await whenOpen(on, req);
          await send(on, req);
        }
        on('done');
      },
      async claim(id, on) {
        // The keeper claims for every position after settlement (claimFor), and claim() reverts on a claimed
        // position: read first, and send nothing if it's already paid in.
        const paid = async () => (await chainReads.position(id, me())).claimed;
        if (await paid()) return on('done', { note: ALREADY_PAID });
        try {
          await call(on, 'claim', [id]);
        } catch (e) {
          // The keeper's claimFor can land between the read and this claim. If so, it's paid in all the same.
          if (await paid().catch(() => false)) return on('done', { note: ALREADY_PAID });
          throw e;
        }
      },
      async createCommunity(q, category, closeTime, criteria, on) {
        const bondToken = need(ADDRESSES.usdc, 'USDC');
        // The creator pays the bond and backs their market's liquidity.
        const params = await chainReads.params();
        const bond = params.creatorBond + params.marketLiquidity;
        on('approve');
        await send(on, { address: bondToken, abi: runtimeAbi.usdc as Abi, functionName: 'approve', args: [markets(), bond], account: me() });
        await call(on, 'createCommunity', [q, category, BigInt(closeTime), criteria]);
      },
      createImported: (q, category, closeTime, sourceRef, openPrice, on) => call(on, 'createImported', [q, category, BigInt(closeTime), sourceRef, openPrice]),
      proposeOutcome: (id, outcome, on) => call(on, 'proposeOutcome', [id, outcome]),
      async challenge(id, on) {
        const bond = (await chainReads.params()).challengeBond;
        on('approve');
        await send(on, { address: need(ADDRESSES.usdc, 'USDC'), abi: runtimeAbi.usdc as Abi, functionName: 'approve', args: [markets(), bond], account: me() });
        await call(on, 'challenge', [id]);
      },
      finalize: (id, on) => call(on, 'finalize', [id]),
      decideChallenge: (id, outcome, on) => call(on, 'decideChallenge', [id, outcome]),
      resolve: (id, outcome, on) => call(on, 'resolve', [id, outcome]),
      resolveOverdue: (id, outcome, on) => call(on, 'resolveOverdue', [id, outcome]),
      closeNow: (id, on) => call(on, 'closeNow', [id]),
      withdrawBonds: (on) => call(on, 'withdrawBonds', []),
      cancelOrder: (id, on) => call(on, 'cancelOrder', [id]),
      reveal: (id, side, amount, on) => call(on, 'reveal', [id, side, amount]),
      async moveOdds(id, on) {
        let m = await chainReads.market(id);
        if (!m) throw new Error('This market doesn’t exist.');
        if (!m.pricing) await send(on, { address: markets(), abi: M, functionName: 'closeBatch', args: [id], account: me() });
        m = await chainReads.market(id);
        if (!m?.pricing) return on('done');
        const batch = await chainReads.batch(id, m.batches - 1);
        on('proof');
        const dec = await sdk.decryption.decryptPublicValuesWithProof([batch.totalYes, batch.totalNo]);
        const value = (h: Hex) => BigInt(dec.clearValues[h] as bigint);
        await send(on, {
          address: markets(),
          abi: M,
          functionName: 'priceBatch',
          args: [id, value(batch.totalYes), value(batch.totalNo), dec.decryptionProof],
          account: me(),
        });
        on('done');
      },
      async publicValues(handles) {
        if (handles.length === 0) return {};
        const dec = await sdk.decryption.decryptPublicValuesWithProof(handles);
        const out: Record<Hex, Clear> = {};
        for (const h of handles) {
          const v = dec.clearValues[h];
          out[h] = typeof v === 'boolean' ? v : BigInt(v as bigint);
        }
        return out;
      },
      async resetPrivate() {
        me();
        // Wipes this signer's permits and the transport key pair they use (revokePermits would keep the key pair).
        await sdk.permits.clear();
      },
      async decrypt(items, on) {
        me();
        const contracts = [...new Set(items.map((i) => i.contract))];
        const has = await sdk.permits.hasPermit(contracts).catch(() => false);
        if (!has) {
          on('permit');
          // Scoped to Cubra's contracts, never a wildcard (CONFIDENTIALITY section 4).
          const scope = [ADDRESSES.markets, ADDRESSES.vault, ADDRESSES.cusdc].filter(Boolean) as Address[];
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
    };
  }, [address, sdk, encryptAsync, shieldAsync, unshieldAsync, transferAndCallAsync]);
}
