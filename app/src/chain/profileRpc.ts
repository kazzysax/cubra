/**
 * Phase 2, P2-H-02: the profile's own RPC client. A different host from the wallet's (config/phase.ts), and no
 * batching, so no single request ever names both the wallet and the profile. Every read that names the profile or
 * one of its one-time addresses goes through here; the wallet's go through wagmi.
 */
import { createPublicClient, http, type Address, type PublicClient } from 'viem';
import { bscTestnet, hardhat } from 'viem/chains';
import { ADDRESSES, MODE } from '../config/mode';
import { PROFILE_RPC } from '../config/phase';
import { runtimeAbi } from '../lib/abi';

export const profileChainDef = MODE === 'testnet' ? bscTestnet : hardhat;
export const profileTransport = () => http(PROFILE_RPC, { batch: false });

let client: PublicClient | undefined;
export function profileClient(): PublicClient {
  return (client ??= createPublicClient({ chain: profileChainDef, transport: profileTransport(), batch: { multicall: false } }) as PublicClient);
}

/** A random pause (P2-H-02): polls and decrypts for the wallet and the profile don't line up in time. */
export const jitter = (base: number) => new Promise((r) => setTimeout(r, base * (0.6 + Math.random() * 0.8)));

/** P2-M-02: has anyone used this one-time address on-chain (a transaction, a cUSDC balance handle, USDC)? */
export async function oneTimeUsed(a: Address): Promise<boolean> {
  const c = profileClient();
  if ((await c.getTransactionCount({ address: a })) > 0) return true;
  if (ADDRESSES.cusdc) {
    const h = await c.readContract({ address: ADDRESSES.cusdc, abi: runtimeAbi.cusdc, functionName: 'confidentialBalanceOf', args: [a] });
    if (!/^0x0*$/.test(String(h))) return true;
  }
  if (ADDRESSES.usdc && ((await c.readContract({ address: ADDRESSES.usdc, abi: runtimeAbi.usdc, functionName: 'balanceOf', args: [a] })) as bigint) > 0n) return true;
  return false;
}
