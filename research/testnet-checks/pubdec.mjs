// Usage: node pubdec.mjs <sdk-folder> <stable|alpha>. Read-only: no transactions.
import { createRequire } from 'node:module';
const [dir, line] = process.argv.slice(2);
const req = createRequire(dir + '/package.json');
const imp = (p) => import(req.resolve(p));
const { createPublicClient, createWalletClient, http, parseAbi } = await imp('viem');
const { privateKeyToAccount, generatePrivateKey } = await imp('viem/accounts');
const { bscTestnet: bscViem } = await imp('viem/chains');
const sdkm = await imp('@zama-fhe/sdk');
const { node } = await imp('@zama-fhe/sdk/node');
const { createConfig } = await imp('@zama-fhe/sdk/viem');
const { bscTestnet } = await imp('@zama-fhe/sdk/chains');
const account = privateKeyToAccount(generatePrivateKey());
const rpc = 'https://bsc-testnet.bnbchain.org';
const publicClient = createPublicClient({ chain: bscViem, transport: http(rpc) });
const walletClient = createWalletClient({ account, chain: bscViem, transport: http(rpc) });
const sdk = new sdkm.ZamaSDK(createConfig({ chains: [bscTestnet], publicClient, walletClient, relayers: { [bscTestnet.id]: node() } }));
const CUSDC = '0xbD875FBC6048461f703691793049Da082CeF9e78';
const handles = [];
try { const h = await publicClient.readContract({ address: CUSDC, abi: parseAbi(['function confidentialTotalSupply() view returns (bytes32)']), functionName: 'confidentialTotalSupply' }); /* total supply checked earlier: not public */ } catch (e) { console.log('totalSupply read failed'); }
// Latest unwrap request: its amount is made publicly decryptable so anyone can finalize.
const latest = await publicClient.getBlockNumber();
const topic = sdkm.TOKEN_TOPICS;
for (let to = latest, i = 0; i < 150 && handles.length < 2; i++, to -= 1000n) {
  let logs = []; try { logs = await publicClient.request({ method: 'eth_getLogs', params: [{ address: CUSDC, topics: [topic], fromBlock: '0x' + (to - 999n).toString(16), toBlock: '0x' + to.toString(16) }] }); logs = logs.map((l) => ({ ...l, blockNumber: BigInt(l.blockNumber) })); } catch (e) { console.log('getLogs failed', (e.shortMessage||'').slice(0,80)); break; }
  for (const l of logs.reverse()) { const ev = sdkm.decodeUnwrapRequested(l); if (ev) { const h = Object.values(ev).find((v) => typeof v === 'string' && /^0x[0-9a-f]{64}$/i.test(v) && v !== l.topics[0]); handles.push(['unwrap request at block ' + l.blockNumber, h, Object.keys(ev).join(',')]); break; } }
}
const isPub = async (h) => { try { return await publicClient.readContract({ address: '0x9Adac873Ae2f737AF011f0778305Cff0B220ac36', abi: parseAbi(['function isAllowedForDecryption(bytes32) view returns (bool)']), functionName: 'isAllowedForDecryption', args: [h] }); } catch { return 'n/a'; } };
for (const [label, h, keys] of handles) {
  const pub = await isPub(h);
  const t = Date.now();
  try {
    const res = line === 'alpha' ? await sdk.decryption.decryptPublicValuesWithProof([h]) : await sdk.decryption.decryptPublicValues([h]);
    const clear = res.clearValues ? Object.values(res.clearValues)[0] : res;
    console.log(label, '| public:', pub, '| decrypted in', Date.now() - t, 'ms | value', String(clear), '| proof bytes', res.decryptionProof ? (res.decryptionProof.length - 2) / 2 : 'none', keys ? '| event fields ' + keys : '');
  } catch (e) { console.log(label, '| public:', pub, '| decrypt FAILED after', Date.now() - t, 'ms:', (e.message || '').split('\n')[0].slice(0, 160)); }
}
process.exit(0);
