// P2-L-01: a flag-off build (VITE_PHASE2 not "on") must ship no Phase 2 profile, key or relayer code and no relayer
// URL. Run after a build: `node scripts/check-phase2-off.mjs [dist]`. Exits 1 and names the file on any marker.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dist = process.argv[2] ?? 'dist';
const MARKERS = [
  'cubra.p2.', // profile storage keys
  'OpenProfile', // profile key v2 typed data
  'Open my private Cubra profile',
  'cubra-pow-v1', // relayer proof of work
  'payout-open',
  '/finalize',
  '127.0.0.1:859', // a local relayer URL
  'bsc-testnet-rpc.publicnode.com', // the profile's RPC host
  'Phase 2', // any mention on the site pages (landing, design, token) or the app
  'Private deposits and withdrawals',
];
const files = [];
const walk = (d) => {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(js|html|css|json)$/.test(e.name)) files.push(p);
  }
};
walk(dist);
let bad = 0;
for (const f of files) {
  const text = readFileSync(f, 'utf8');
  for (const m of MARKERS)
    if (text.includes(m)) {
      console.error(`FAIL ${f}: contains "${m}"`);
      bad++;
    }
}
if (bad) process.exit(1);
console.log(`PASS: ${files.length} files in ${dist}, no Phase 2 markers`);
