// Fills the board up to --target open team markets, spread over daily, weekly, monthly and later closes, and shows what
// the project wallets hold. Run through `npm run markets:topup`, which reads the candidates first (about 8 minutes).
//
//   npm run markets:topup -- --network bscTestnet           # list and balances only: sends nothing, needs no key
//   npm run markets:topup -- --network bscTestnet --yes     # create them: needs CUBRA_ADMIN_KEY_FILE
//   --target 100   open team markets wanted
//   --per-category 50   instead: fill every category up to this many open team markets
//   --also 0x..    extra wallet to show balances for (for example the keeper); may be repeated
//
// It writes curated-topup.json before sending. Commit and push that file: the oracle reads it to resolve these markets.
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatEther, formatUnits, getAddress, parseAbi, type Address } from 'viem';
import { MarketKind, MarketState, marketsAbi } from '../lib/abi.ts';
import { getNetwork, loadAddresses, publicClientFor, roleAccount, walletClientFor, LOCAL_ROLES } from '../lib/network.ts';
import { chainNow, makeLogger, reason, type Sender } from '../lib/tx.ts';
import { createImportedMarkets } from './create.ts';
import type { CuratedMarket } from './curate.ts';
import { safeCloseTime } from './dates.ts';
import { readAll } from './fetch-all.ts';
import { judge } from './import-all.ts';
import { bucketOf, pickByTime, BUCKETS, type Pickable } from './pick.ts';

const here = dirname(fileURLToPath(import.meta.url));
const FILE = join(here, 'curated-topup.json');
const views = parseAbi(['function owner() view returns (address)', 'function oracle() view returns (address)', 'function balanceOf(address) view returns (uint256)']);

interface Entry {
  sourceId: string;
  question: string;
  sourceQuestion: string;
  category: string;
  closeTime: number;
  closeTimeIso: string;
  sourceEndDate: string;
  /** Stored on chain as the market's resolution text. */
  sourceRef: string;
}

/** The on-chain resolution text: what decides the market, without pointing at rules the reader cannot open. */
const resolutionText = (decidedBy: string) =>
  decidedBy
    .replace(/,? (per|as defined in) the market rules/g, '')
    .replace(/,? from the station named in the rules/g, '')
    .replace(/ named leaderboard \(LMArena\)/g, ' LMArena leaderboard');

async function main() {
  const argv = process.argv.slice(2);
  const log = makeLogger('topup');
  const net = getNetwork();
  const send = argv.includes('--yes');
  const t = argv.indexOf('--target');
  const target = t >= 0 ? Number(argv[t + 1]) : 100;
  if (!Number.isInteger(target) || target < 1 || target > 500) throw new Error('--target needs a whole number from 1 to 500');

  const addrs = loadAddresses(net);
  const publicClient = publicClientFor(net);
  const read = <T>(address: Address, functionName: 'owner' | 'oracle' | 'balanceOf', args: [Address] | [] = []) =>
    publicClient.readContract({ address, abi: views, functionName, args: args as any }) as Promise<T>;

  const admin = await read<Address>(addrs.markets, 'owner');
  const wallets: [string, Address][] = [['admin', admin], ['oracle', await read<Address>(addrs.markets, 'oracle')]];
  argv.forEach((a, i) => a === '--also' && wallets.push(['also', getAddress(argv[i + 1])]));
  for (const [role, w] of wallets) {
    const bnb = formatEther(await publicClient.getBalance({ address: w }));
    const usdc = formatUnits(await read<bigint>(addrs.USDC, 'balanceOf', [w]), 6);
    log.info(`${role.padEnd(6)} ${w}: ${bnb} tBNB, ${usdc} test USDC`);
  }

  const now = Number(await chainNow(publicClient));
  const count = (await publicClient.readContract({ address: addrs.markets, abi: marketsAbi, functionName: 'marketCount' })) as bigint;
  const rows: any[] = [];
  for (let off = 0n; off < count; off += 50n)
    rows.push(...((await publicClient.readContract({ address: addrs.markets, abi: marketsAbi, functionName: 'getMarkets', args: [off, 50n] })) as any[]));
  const team = rows.filter((m) => Number(m.kind) === MarketKind.Imported);
  const open = team.filter((m) => Number(m.state) === MarketState.Open && Number(m.closeTime) > now);
  const pc = argv.indexOf('--per-category');
  const perCategory = pc >= 0 ? Number(argv[pc + 1]) : 0;
  if (pc >= 0 && (!Number.isInteger(perCategory) || perCategory < 1 || perCategory > 100)) throw new Error('--per-category needs a whole number from 1 to 100');
  const need = perCategory ? Number.MAX_SAFE_INTEGER : Math.max(0, target - open.length);
  log.info(`${open.length} team markets are open; adding ${perCategory ? `up to ${perCategory} per category` : `up to ${need}`}`);
  if (!need) return;

  const have = new Set<string>(team.map((m) => m.question));
  const candidates: (Entry & Pickable)[] = [];
  for (const m of await readAll()) {
    if (have.has(m.question) || Buffer.byteLength(m.question) > 512) continue;
    const hit = judge(m, now * 1000);
    if (typeof hit === 'string') continue;
    const close = safeCloseTime({
      now,
      preferred: Math.floor(hit.closeMs / 1000),
      resolveBy: Math.floor(Date.parse(m.endDate!) / 1000),
      latestClose: Math.floor(hit.decidingMs / 1000),
    });
    if ('skip' in close) continue;
    candidates.push({
      sourceId: m.id,
      question: m.question,
      sourceQuestion: m.question,
      category: hit.category,
      closeTime: close.closeTime,
      closeTimeIso: new Date(close.closeTime * 1000).toISOString(),
      sourceEndDate: m.endDate!,
      sourceRef: resolutionText(hit.decidedBy),
      eventId: m.event?.id ?? m.id,
      group: `${hit.family}|${hit.group}`,
      volume: m.volumeNum ?? 0,
    });
  }
  const chosen = perCategory
    ? [...new Set(candidates.map((c) => c.category))].flatMap((category) =>
        pickByTime(
          candidates.filter((c) => c.category === category),
          now,
          Math.max(0, perCategory - open.filter((m) => m.category === category).length),
        ),
      )
    : pickByTime(candidates, now, need);
  for (const category of new Set(candidates.map((c) => c.category)))
    log.info(`${category}: ${open.filter((m) => m.category === category).length} open, adding ${chosen.filter((c) => c.category === category).length}`);
  for (const b of BUCKETS) log.info(`${b}: ${chosen.filter((c) => bucketOf(c.closeTime, now) === b).length} of ${candidates.filter((c) => bucketOf(c.closeTime, now) === b).length} candidates`);
  for (const c of chosen) log.info(`  [${c.category}] ${c.question} (closes ${c.closeTimeIso.slice(0, 16)}Z)`);
  if (!chosen.length) return;

  try {
    const sample = chosen[0];
    const gas = await publicClient.estimateContractGas({
      address: addrs.markets,
      abi: marketsAbi,
      functionName: 'createImported',
      args: [sample.question, sample.category, BigInt(sample.closeTime), sample.sourceRef, 5000],
      account: admin,
    });
    log.info(`gas: about ${formatEther(gas * BigInt(chosen.length) * (await publicClient.getGasPrice()))} tBNB from the admin wallet`);
  } catch (e) {
    log.warn(`could not estimate gas: ${reason(e)}`);
  }
  if (!send) {
    log.info('nothing sent. Rerun with --yes and CUBRA_ADMIN_KEY_FILE to create them.');
    return;
  }

  const account = roleAccount(net, 'CUBRA_ADMIN', LOCAL_ROLES.admin);
  if (account.address.toLowerCase() !== admin.toLowerCase()) throw new Error(`${account.address} is not the admin of this contract (${admin})`);
  const sender: Sender = { publicClient, walletClient: walletClientFor(net, account), account };

  // Written first, so a run that stops halfway still leaves the oracle a mapping for whatever did get created.
  const kept: Entry[] = await readFile(FILE, 'utf8').then((s) => JSON.parse(s).markets, () => []);
  const byId = new Map(kept.map((e) => [e.sourceId, e]));
  for (const { eventId, group, volume, ...entry } of chosen) byId.set(entry.sourceId, entry);
  await writeFile(FILE, JSON.stringify({ about: 'Team markets added by `npm run markets:topup`. The oracle reads this; do not edit by hand.', markets: [...byId.values()] }, null, 2) + '\n');

  const r = await createImportedMarkets(sender, addrs.markets, chosen as unknown as CuratedMarket[], { minLeadSeconds: 7200n, log });
  log.info(`${r.created.length} created, ${r.skipped.length} skipped. Now commit and push services/markets/curated-topup.json.`);
}

main().catch((e) => {
  console.error(`markets:topup: ${reason(e)}`);
  process.exit(1);
});
