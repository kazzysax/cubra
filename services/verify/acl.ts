// Public ACL check (SPEC §6): anyone can run this against the deployed contracts, with no key and no trust in us.
// It reads Zama's ACL contract directly and shows, for each market:
//   - the sealed handles (Yes pool, No pool, qualifying-bettor counters, settlement multiplier) are decryptable by
//     NOBODY: ACL.isAllowed is false for the admin, oracle, keeper, creator, vault and every bettor, and none of
//     them is marked for public decryption. Only the markets contract itself may compute on them.
//   - each bettor's stakes and payout are decryptable by that bettor only, and are never public.
//   - the only publicly decryptable value is the per-market "minimum met" bit (after the minimum check).
//
//   npm run verify:acl                                  # local node, every market
//   npm run verify:acl -- --market 3                    # one market
//   npm run verify:acl -- --network bscTestnet --accounts 0xabc,0xdef   # testnet: bettors to include
//   Options: --keeper 0x...  (also check this address; local default: Hardhat #9), --json
// Bettors are found from the contract's Bet events when the RPC serves logs (the public BSC testnet RPC does not:
// pass --accounts, or set CUBRA_RPC_URL to an RPC that serves eth_getLogs).
import { getAddress, isAddress, type Address, type Hex } from 'viem';
import { aclAbi, marketsAbi, stateName, MarketKind } from '../lib/abi.ts';
import { LOCAL_ROLES, getNetwork, loadAddresses, localAccount, networkFromArgs, publicClientFor } from '../lib/network.ts';
import { reason } from '../lib/tx.ts';

const argv = process.argv.slice(2);
const opt = (name: string) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const ZERO = ('0x' + '00'.repeat(32)) as Hex;
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

interface Finding {
  market: number;
  what: string;
  ok: boolean;
  detail: string;
}

async function main() {
  const net = getNetwork(networkFromArgs());
  const publicClient = publicClientFor(net);
  const addrs = loadAddresses(net);
  const read = <T>(address: Address, abi: any, functionName: string, args: readonly unknown[] = []) =>
    publicClient.readContract({ address, abi, functionName, args } as any) as Promise<T>;
  const isAllowed = (h: Hex, who: Address) => read<boolean>(addrs.acl, aclAbi, 'isAllowed', [h, who]);
  const isPublic = (h: Hex) => read<boolean>(addrs.acl, aclAbi, 'isAllowedForDecryption', [h]);

  // Parties that must never see a pool. Roles come from the contract itself.
  const parties = new Map<Address, string>(); // address -> role label
  const addParty = (a: string | undefined, label: string) => {
    if (!a || !isAddress(a)) return;
    const k = getAddress(a);
    parties.set(k, parties.has(k) ? `${parties.get(k)}, ${label}` : label);
  };
  addParty(await read<Address>(addrs.markets, marketsAbi, 'owner'), 'admin');
  addParty(await read<Address>(addrs.markets, marketsAbi, 'oracle'), 'oracle');
  addParty(addrs.vault, 'vault contract');
  addParty(opt('--keeper') ?? process.env.CUBRA_KEEPER_ADDRESS ?? (net.name === 'local' ? localAccount(LOCAL_ROLES.keeper).address : undefined), 'keeper');

  const count = await read<bigint>(addrs.markets, marketsAbi, 'marketCount');
  const only = opt('--market');
  const ids = only !== undefined ? [BigInt(only)] : [...Array(Number(count)).keys()].map(BigInt);

  // Bettors: from Bet / BetWithSide events if the RPC serves logs, plus --accounts.
  const bettorsOf = new Map<bigint, Set<Address>>();
  const extra = (opt('--accounts') ?? '').split(',').filter((a) => isAddress(a.trim())).map((a) => getAddress(a.trim()));
  let logsNote = '';
  try {
    const logs = await publicClient.getLogs({ address: addrs.markets, events: marketsAbi.filter((x: any) => x.type === 'event' && (x.name === 'Bet' || x.name === 'BetWithSide')) as any, fromBlock: 0n, toBlock: 'latest' });
    for (const l of logs as any[]) {
      const set = bettorsOf.get(l.args.id) ?? new Set<Address>();
      set.add(getAddress(l.args.account));
      bettorsOf.set(l.args.id, set);
    }
    logsNote = `bettors from ${logs.length} Bet events`;
  } catch (e) {
    logsNote = `this RPC does not serve logs (${reason(e).slice(0, 60)}); bettors from --accounts only`;
  }

  console.log(`Cubra ACL check on ${net.name} (chain ${net.chainId})`);
  console.log(`  markets ${addrs.markets}   ACL ${addrs.acl}   (${logsNote})`);
  console.log(`  parties: ${[...parties].map(([a, l]) => `${l} ${short(a)}`).join('; ')}\n`);

  const findings: Finding[] = [];
  const add = (market: bigint, what: string, ok: boolean, detail: string) => findings.push({ market: Number(market), what, ok, detail });

  for (const id of ids) {
    const m = await read<any>(addrs.markets, marketsAbi, 'getMarket', [id]);
    const bettors = new Set<Address>([...(bettorsOf.get(id) ?? []), ...extra]);
    const everyone = new Map(parties);
    const label = (a: Address, l: string) => everyone.set(a, everyone.has(a) ? `${everyone.get(a)}, ${l}` : l);
    if (Number(m.kind) === MarketKind.Community) label(getAddress(m.creator), 'creator');
    for (const b of bettors) label(b, `bettor ${short(b)}`);
    console.log(`#${id} ${stateName(Number(m.state))}  ${m.question}`);

    // 1. Sealed handles: nobody but the markets contract.
    const names = ['Yes pool', 'No pool', 'Yes bettor counter', 'No bettor counter', 'settlement multiplier'];
    const sealed = await read<readonly Hex[]>(addrs.markets, marketsAbi, 'sealedHandles', [id]);
    for (const [k, h] of sealed.entries()) {
      if (h === ZERO) continue;
      const leaks: string[] = [];
      for (const [a, label] of everyone) if (await isAllowed(h, a)) leaks.push(label);
      if (await isPublic(h)) leaks.push('PUBLIC');
      const contractOnly = await isAllowed(h, addrs.markets);
      add(id, names[k], leaks.length === 0, leaks.length ? `decryptable by ${leaks.join(', ')}` : `nobody (checked ${everyone.size} addresses; markets contract may compute: ${contractOnly})`);
    }

    // 2. The minimum bit: the only public value.
    const minH = await read<Hex>(addrs.markets, marketsAbi, 'minimumCheckHandle', [id]);
    if (minH !== ZERO) add(id, '"minimum met" bit', true, (await isPublic(minH)) ? 'public (by design: the only public value)' : 'not public yet');

    // 3. Stakes and payouts: their owner only.
    for (const b of bettors) {
      const [sy, sn, , pubYes, pubNo] = await read<readonly [Hex, Hex, boolean, boolean, boolean]>(addrs.markets, marketsAbi, 'positionOf', [id, b]);
      const payout = await read<Hex>(addrs.markets, marketsAbi, 'payoutOf', [id, b]);
      for (const [label, h] of [['Yes stake', sy], ['No stake', sn], ['payout', payout]] as const) {
        if (h === ZERO) continue;
        const own = await isAllowed(h, b);
        const others: string[] = [];
        for (const [a, l] of everyone) if (a !== b && (await isAllowed(h, a))) others.push(l);
        if (await isPublic(h)) others.push('PUBLIC');
        add(id, `${short(b)} ${label}`, own && others.length === 0, `${own ? 'owner can decrypt' : 'OWNER CANNOT DECRYPT'}${others.length ? `; also: ${others.join(', ')}` : '; nobody else'}${pubYes || pubNo ? ` (side public by choice: ${pubYes ? 'Yes' : 'No'})` : ''}`);
      }
    }
  }

  if (argv.includes('--json')) console.log(JSON.stringify(findings, null, 2));
  else for (const f of findings) console.log(`  ${f.ok ? 'OK  ' : 'FAIL'}  #${String(f.market).padEnd(4)} ${f.what.padEnd(24)} ${f.detail}`);
  const bad = findings.filter((f) => !f.ok);
  console.log(`\n${findings.length - bad.length}/${findings.length} checks OK across ${ids.length} market(s)${bad.length ? `; ${bad.length} FAILED` : ''}`);
  process.exit(bad.length ? 1 : 0);
}

main().catch((e) => {
  console.error(`verify:acl: ${reason(e)}`);
  process.exit(1);
});
