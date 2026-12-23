// Profile key v2 checks (P2-H-03 recheck). No node needed:  cd services && npx tsx ../review/challenge/phase2/keyv2.mts
// One signature in four encodings (v 27/28, v 0/1, high-s with flipped v, EIP-2098 64-byte) must give one key; another
// wallet's signature, another chain or vault, and junk lengths must be refused or give another key.
import type { Hex } from 'viem';
import { createRequire } from 'node:module';
const viem = createRequire(new URL('../../../services/package.json', import.meta.url))('viem') as typeof import('viem');
const { privateKeyToAccount } = createRequire(new URL('../../../services/package.json', import.meta.url))('viem/accounts') as typeof import('viem/accounts');
import { openProfileTypedData, profileKeyFromSignature, SECP256K1_N } from '../../../services/lib/profile.ts';

const W = privateKeyToAccount(viem.keccak256(viem.toHex('challenger wallet')));
const X = privateKeyToAccount(viem.keccak256(viem.toHex('another wallet')));
const vault = '0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0';
const ctx = { wallet: W.address, chainId: 97, vault } as const;
const sig = await W.signTypedData(openProfileTypedData(97, vault));
const p = viem.parseSignature(sig);
const r = p.r, s = p.s, y = p.yParity!;
const hex = (n: bigint) => viem.toHex(n, { size: 32 });
const enc = {
  'v=27/28': viem.concat([r, s, viem.toHex(27 + y, { size: 1 })]),
  'v=0/1': viem.concat([r, s, viem.toHex(y, { size: 1 })]),
  'high-s, flipped v': viem.concat([r, hex(SECP256K1_N - BigInt(s)), viem.toHex(27 + (1 - y), { size: 1 })]),
  'EIP-2098 (64 bytes)': viem.serializeCompactSignature(viem.signatureToCompactSignature(p)),
} as Record<string, Hex>;
let ok = true;
const keys = new Set<string>();
for (const [n, e] of Object.entries(enc)) {
  const k = await profileKeyFromSignature(e, ctx).catch((x) => `ERR ${x.message}`);
  console.log(`${n.padEnd(22)} ${k}`);
  keys.add(k);
}
ok &&= keys.size === 1 && ![...keys][0].startsWith('ERR');
const refuse = async (n: string, f: () => Promise<unknown>) => {
  const res = await f().then(() => 'accepted', (e) => `refused (${e.name})`);
  console.log(`${n.padEnd(40)} ${res}`);
  ok &&= res.startsWith('refused');
};
await refuse("another wallet's signature for W", async () => profileKeyFromSignature(await X.signTypedData(openProfileTypedData(97, vault)), ctx));
await refuse('W signature, checked for chain 56', () => profileKeyFromSignature(sig, { ...ctx, chainId: 56 }));
await refuse('W signature, checked for another vault', () => profileKeyFromSignature(sig, { ...ctx, vault: X.address }));
await refuse('a 66-byte (ERC-6492-like) blob', () => profileKeyFromSignature(viem.concat([sig, '0x00']), ctx));
await refuse('a personal_sign of the same text', async () => profileKeyFromSignature(await W.signMessage({ message: 'Open my private Cubra profile' }), ctx));
console.log(ok ? 'PASS: one key per signature, foreign signatures refused' : 'FAIL');
process.exit(ok ? 0 : 1);
