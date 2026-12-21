// Usage: node enc.mjs <sdk-folder>. Throwaway random key, no funds, no transactions sent.
import { createRequire } from 'node:module';
const dir = process.argv[2];
const req = createRequire(dir + '/package.json');
const imp = (p) => import(req.resolve(p));
const { createPublicClient, createWalletClient, http, encodeFunctionData, parseAbi, decodeErrorResult } = await imp('viem');
const { privateKeyToAccount, generatePrivateKey } = await imp('viem/accounts');
const { bscTestnet: bscViem } = await imp('viem/chains');
const { ZamaSDK } = await imp('@zama-fhe/sdk');
const { node } = await imp('@zama-fhe/sdk/node');
const { createConfig } = await imp('@zama-fhe/sdk/viem');
const { bscTestnet } = await imp('@zama-fhe/sdk/chains');
const account = privateKeyToAccount(generatePrivateKey());
const rpc = 'https://bsc-testnet.bnbchain.org';
const publicClient = createPublicClient({ chain: bscViem, transport: http(rpc) });
const walletClient = createWalletClient({ account, chain: bscViem, transport: http(rpc) });
const config = createConfig({ chains: [bscTestnet], publicClient, walletClient, relayers: { [bscTestnet.id]: node() } });
const sdk = new ZamaSDK(config);
const CUSDC = '0xbD875FBC6048461f703691793049Da082CeF9e78';
let t = Date.now();
const r = await sdk.encrypt({ values: [{ type: 'euint64', value: 1000000n }], contractAddress: CUSDC, userAddress: account.address });
console.log('encrypt OK in', Date.now() - t, 'ms; handle', String(r.encryptedValues[0]).slice(0, 18) + '…', 'proof bytes', (r.inputProof.length - 2) / 2);
// Hand the input to cUSDCMock in a dry run (eth_call). A good proof passes FHE.fromExternal and then
// stops at the empty balance (ERC7984ZeroBalance); a bad proof stops earlier, inside Zama's InputVerifier.
const abi = parseAbi(['function confidentialTransfer(address to, bytes32 encryptedAmount, bytes inputProof) returns (bytes32)', 'error ERC7984ZeroBalance(address holder)', 'error InvalidSigner(address)', 'error SignatureThresholdNotReached(uint256)', 'error InvalidInputHandle()', 'error InvalidChainId()', 'error InvalidIndex()', 'error InvalidHandleVersion()', 'error ERC7984UnauthorizedUseOfEncryptedAmount(bytes32 amount, address user)']);
const data = encodeFunctionData({ abi, functionName: 'confidentialTransfer', args: ['0x000000000000000000000000000000000000dEaD', r.encryptedValues[0], r.inputProof] });
try { await publicClient.call({ account: account.address, to: CUSDC, data }); console.log('dry run: no revert'); }
catch (e) { const raw = e?.cause?.data ?? e?.data ?? e?.walk?.((x) => x?.data)?.data; let name = 'unknown';
  try { name = decodeErrorResult({ abi, data: raw }).errorName; } catch {}
  console.log('dry run reverts with', name, raw ? String(raw).slice(0, 10) : '', name === 'unknown' ? (e.shortMessage || '').split('\n')[0] : ''); }

const tryCall = async (label, from, d) => { try { await publicClient.call({ account: from, to: CUSDC, data: d }); console.log(label + ': no revert'); }
  catch (e) { let raw; e.walk?.((x) => { if (x?.data && typeof x.data === 'string') raw = x.data; return false; }); let name = 'unknown';
    try { name = decodeErrorResult({ abi, data: raw }).errorName; } catch {}
    console.log(label + ': REVERTS', name, raw ? String(raw).slice(0, 10) : '', (e.shortMessage || '').split('\n')[0].slice(0, 120)); } };
const other = privateKeyToAccount(generatePrivateKey()).address;
await tryCall('control A, same input sent by another address', other, data);
const bad = r.inputProof.slice(0, -10) + (r.inputProof.slice(-10, -8) === 'ff' ? '00' : 'ff') + r.inputProof.slice(-8);
const dataBad = encodeFunctionData({ abi, functionName: 'confidentialTransfer', args: ['0x000000000000000000000000000000000000dEaD', r.encryptedValues[0], bad] });
await tryCall('control B, corrupted proof', account.address, dataBad);
process.exit(0);
