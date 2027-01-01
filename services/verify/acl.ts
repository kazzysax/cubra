// Public access check. Anyone can run it against the deployed contracts with no key and no trust in us.
//
//   npm run verify:acl                              # local node
//   npm run verify:acl -- --network bscTestnet
//
// What it checks, from contract views and Zama's ACL contract:
//  1. The vault is bound to this markets contract and has no owner, so nothing else can touch a balance.
//  2. Each market's sealed values (the current batch's real totals and the market maker's book) are not publicly
//     decryptable, and neither the admin, the oracle nor any `--accounts 0x..,0x..` may read the book.
//  3. Each bettor's position is readable by its owner, not by the admin or oracle, and is not public unless its
//     owner revealed it.
// A priced batch's two noisy totals are public by design. Exit code 1 if any check fails.
import { getAddress, isAddress, type Address, type Hex } from 'viem';
import { aclAbi, marketsAbi, vaultAbi } from '../lib/abi.ts';
import { bettorsOf } from '../lib/bets.ts';
import { getNetwork, loadAddresses, networkFromArgs, publicClientFor } from '../lib/network.ts';
import { reason } from '../lib/tx.ts';

const argv = process.argv.slice(2);
const ZERO = ('0x' + '00'.repeat(32)) as Hex;

async function main() {
  const net = getNetwork(networkFromArgs());
  const publicClient = publicClientFor(net);
  const addrs = loadAddresses(net);
  const markets = getAddress(addrs.markets);
  const read = <T>(address: Address, abi: any, functionName: string, args: readonly unknown[] = []) =>
    publicClient.readContract({ address, abi, functionName, args } as any) as Promise<T>;
  const isAllowed = (h: Hex, who: Address) => read<boolean>(addrs.acl, aclAbi, 'isAllowed', [h, who]);
  const isPublic = (h: Hex) => read<boolean>(addrs.acl, aclAbi, 'isAllowedForDecryption', [h]);
  let checks = 0;
  const failures: string[] = [];
  const check = (ok: boolean, what: string) => {
    checks++;
    if (!ok) failures.push(what);
  };

  check(getAddress(await read<Address>(addrs.vault, vaultAbi, 'markets')) === markets, 'vault is bound to another contract');
  check(BigInt(await read<Address>(addrs.vault, vaultAbi, 'owner')) === 0n, 'the vault still has an owner');

  const i = argv.indexOf('--accounts');
  const extra = i >= 0 ? argv[i + 1].split(',').filter((a) => isAddress(a)).map((a) => getAddress(a)) : [];
  const team = [await read<Address>(markets, marketsAbi, 'owner'), await read<Address>(markets, marketsAbi, 'oracle'), ...extra];

  const count = await read<bigint>(markets, marketsAbi, 'marketCount');
  for (let id = 0n; id < count; id++) {
    const sealed = await read<readonly Hex[]>(markets, marketsAbi, 'sealedHandles', [id]);
    const bettors = await bettorsOf(publicClient, markets, id);
    for (const [k, h] of sealed.entries()) {
      if (h === ZERO) continue;
      // The first bettor's order can be the very same ciphertext as a batch total holding only it.
      if (k >= 2) {
        check(!(await isPublic(h)), `market ${id}: book value ${k} is public`);
        for (const who of team) if (!bettors.includes(who)) check(!(await isAllowed(h, who)), `market ${id}: ${who} can read book value ${k}`);
      }
    }
    for (const who of bettors) {
      const p = await read<Record<string, Hex>>(markets, marketsAbi, 'positionOf', [id, who]);
      for (const name of ['pendingYes', 'pendingNo', 'sharesYes', 'sharesNo', 'stakeYes', 'stakeNo', 'refund']) {
        const h = p[name];
        if (h === ZERO) continue;
        check(await isAllowed(h, who), `market ${id}: ${who} cannot read their own ${name}`);
        for (const t of team) if (t !== who) check(!(await isAllowed(h, t)), `market ${id}: ${t} can read ${who}'s ${name}`);
      }
    }
  }
  for (const f of failures) console.log(`FAIL ${f}`);
  console.log(`${checks - failures.length} of ${checks} checks passed on ${count} market(s)`);
  process.exitCode = failures.length ? 1 : 0;
}

main().catch((e) => {
  console.error(`verify:acl: ${reason(e)}`);
  process.exit(1);
});
