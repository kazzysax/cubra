// Logging and transaction helpers shared by the services. Nothing here ever prints a key.
import {
  BaseError,
  ContractFunctionRevertedError,
  decodeErrorResult,
  parseAbi,
  toFunctionSelector,
  type Hex,
  type Abi,
  type Account,
  type Address,
  type Hash,
  type PublicClient,
  type TransactionReceipt,
  type WalletClient,
} from 'viem';

export type Level = 'debug' | 'info' | 'warn' | 'error';
const ORDER: Record<Level, number> = { debug: 0, info: 1, warn: 2, error: 3 };
let minLevel: Level = (process.env.CUBRA_LOG_LEVEL as Level) ?? 'info';
export const setLogLevel = (l: Level) => (minLevel = l);

export function makeLogger(tag: string) {
  const out = (level: Level, msg: string) => {
    if (ORDER[level] < ORDER[minLevel]) return;
    const line = `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} [${tag}] ${msg}`;
    (level === 'error' || level === 'warn' ? console.error : console.log)(line);
  };
  return {
    debug: (m: string) => out('debug', m),
    info: (m: string) => out('info', m),
    warn: (m: string) => out('warn', m),
    error: (m: string) => out('error', m),
  };
}
export type Logger = ReturnType<typeof makeLogger>;

/** A short, single-line reason from a viem error (custom error name when the ABI knows it). */
/** Errors the FHEVM host contracts (InputVerifier, ACL, KMSVerifier) can bubble up through ours. */
const fhevmHostErrors = parseAbi([
  'error DeserializingInputProofFail()',
  'error EmptyInputProof()',
  'error InvalidChainId()',
  'error InvalidIndex()',
  'error InvalidInputHandle()',
  'error InvalidHandleVersion()',
  'error InvalidSigner(address signerRecovered)',
  'error SignatureThresholdNotReached(uint256 numSignatures)',
  'error ZeroSignature()',
  'error SignaturesVerificationFailed()',
  'error SenderNotAllowed(address sender)',
  'error KMSInvalidSigner(address invalidSigner)',
  'error KMSSignatureThresholdNotReached(uint256 numSignatures)',
]);

export function reason(e: unknown): string {
  if (e instanceof BaseError) {
    const revert = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
    if (revert?.data?.errorName) return `${revert.data.errorName}(${(revert.data.args ?? []).map(String).join(', ')})`;
    if (revert?.reason) return revert.reason;
    if (revert?.signature) {
      const raw = (revert as any).raw as Hex | undefined;
      try {
        if (raw) {
          const d = decodeErrorResult({ abi: fhevmHostErrors, data: raw });
          return `${d.errorName}(${(d.args ?? []).map(String).join(', ')}) [fhevm host]`;
        }
      } catch {}
      return `custom error ${revert.signature} (not in this ABI)`;
    }
    return (e.shortMessage || e.message).split('\n')[0];
  }
  return String((e as any)?.message ?? e).split('\n')[0];
}

export interface Sender {
  publicClient: PublicClient;
  walletClient: WalletClient;
  account: Account;
}

/**
 * Simulates, then sends and waits for the receipt. Throws on a revert (simulation or receipt).
 * Simulating first means a keeper that lost a race (another keeper already did the step) spends no gas.
 */
export async function send(
  s: Sender,
  req: { address: Address; abi: Abi | readonly unknown[]; functionName: string; args?: readonly unknown[] },
): Promise<{ hash: Hash; gasUsed: bigint; receipt: TransactionReceipt }> {
  const { request } = await s.publicClient.simulateContract({ ...(req as any), account: s.account });
  const hash = await s.walletClient.writeContract({ ...(request as any), account: s.account, chain: s.walletClient.chain });
  const receipt = await s.publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new Error(`${req.functionName} reverted in tx ${hash}`);
  return { hash, gasUsed: receipt.gasUsed, receipt };
}

/** Chain time (latest block timestamp): what the contracts compare against, and what a time warp moves. */
export async function chainNow(publicClient: PublicClient): Promise<bigint> {
  const b = await publicClient.getBlock({ blockTag: 'latest' });
  return b.timestamp;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Whether the contract at `address` has the external function `signature` (e.g. 'claimFor(uint256,address)'):
 * its selector appears as a PUSH4 operand in the deployed code, as in every Solidity dispatcher. Used to
 * check what a deployment contains without a revert probe (verify:acl: that the vault has no setter).
 */
export async function hasFunction(client: PublicClient, address: Address, signature: string): Promise<boolean> {
  const code = (await client.getCode({ address })) ?? '0x';
  return code.toLowerCase().includes(`63${toFunctionSelector(signature).slice(2)}`);
}
