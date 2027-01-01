// Creates the curated markets as imported markets (`createImported`, admin only).
//
//   npm run markets:create                                # local node, close times as curated
//   --even                                                 # open every market at 50% instead of the source's price
//   npm run markets:create -- --dry-run                   # print, send nothing
//   npm run markets:create -- --network bscTestnet --yes  # testnet: needs CUBRA_ADMIN_KEY_FILE and --yes
//
// `--replace 2,3` treats those on-chain ids as absent, to recreate a wrongly dated market (closeNow it first).
// Idempotent: a market whose question already exists on the contract is skipped, so a rerun only adds
// what is missing. Markets that would close within --min-lead-hours (default 2) are skipped too.
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Address } from 'viem';
import { MarketKind, marketsAbi } from '../lib/abi.ts';
import { getNetwork, loadAddresses, publicClientFor, roleAccount, walletClientFor, LOCAL_ROLES } from '../lib/network.ts';
import { chainNow, makeLogger, reason, send, type Sender } from '../lib/tx.ts';
import type { CuratedMarket } from './curate.ts';
import { fetchGammaMarket } from '../oracle/polymarket.ts';

const here = dirname(fileURLToPath(import.meta.url));

export async function loadCurated(): Promise<CuratedMarket[]> {
  const hand = JSON.parse(await readFile(join(here, 'curated.json'), 'utf8')).markets;
  const more = await readFile(join(here, 'curated-topup.json'), 'utf8').then((t) => JSON.parse(t).markets, () => []);
  return [...hand, ...more];
}

export interface CreateResult {
  created: { id: bigint; question: string; closeTime: bigint }[];
  skipped: { question: string; why: string }[];
}

/** The source's current YES price in basis points, so a market opens at sensible odds. 50% if it can't be read. */
export async function openingPrice(sourceId: string | undefined): Promise<number> {
  if (!sourceId || !/^\d+$/.test(sourceId)) return 5000;
  try {
    const prices = JSON.parse((await fetchGammaMarket(sourceId)).outcomePrices as string) as string[];
    const bps = Math.round(Number(prices[0]) * 10_000);
    return Number.isFinite(bps) ? Math.min(9800, Math.max(200, bps)) : 5000;
  } catch {
    return 5000;
  }
}

/** Questions already on the contract (any kind), so reruns don't duplicate. */
export async function existingQuestions(s: Sender, markets: Address, replace: bigint[] = []): Promise<Set<string>> {
  const count = (await s.publicClient.readContract({ address: markets, abi: marketsAbi, functionName: 'marketCount' })) as bigint;
  const qs = new Set<string>();
  for (let off = 0n; off < count; off += 50n) {
    const views = (await s.publicClient.readContract({ address: markets, abi: marketsAbi, functionName: 'getMarkets', args: [off, 50n] })) as any[];
    for (const v of views) if (!replace.includes(v.id)) qs.add(`${Number(v.kind)}|${v.question}`);
  }
  return qs;
}

/**
 * Creates each market with createImported. `closeTimeFor` lets the local stack move close times
 * (curated times are real-world dates). Returns created ids in order.
 */
export async function createImportedMarkets(
  s: Sender,
  markets: Address,
  list: CuratedMarket[],
  opts: { closeTimeFor?: (m: CuratedMarket, i: number) => bigint; minLeadSeconds?: bigint; dryRun?: boolean; replace?: bigint[]; even?: boolean; log?: ReturnType<typeof makeLogger> } = {},
): Promise<CreateResult> {
  const log = opts.log ?? makeLogger('markets');
  const res: CreateResult = { created: [], skipped: [] };
  const have = await existingQuestions(s, markets, opts.replace);
  const now = await chainNow(s.publicClient);
  for (const [i, m] of list.entries()) {
    const closeTime = opts.closeTimeFor ? opts.closeTimeFor(m, i) : BigInt(m.closeTime);
    if (have.has(`${MarketKind.Imported}|${m.question}`)) {
      res.skipped.push({ question: m.question, why: 'already on the contract' });
      continue;
    }
    if (closeTime <= now + (opts.minLeadSeconds ?? 0n)) {
      res.skipped.push({ question: m.question, why: `closes too soon (${new Date(Number(closeTime) * 1000).toISOString()})` });
      continue;
    }
    if (opts.dryRun) {
      log.info(`would create [${m.category}] ${m.question} closing ${new Date(Number(closeTime) * 1000).toISOString()}`);
      continue;
    }
    try {
      const openPrice = opts.even ? 5000 : await openingPrice((m as { sourceId?: string }).sourceId);
      const { hash } = await send(s, {
        address: markets,
        abi: marketsAbi,
        functionName: 'createImported',
        args: [m.question, m.category, closeTime, m.sourceRef, openPrice],
      });
      const receipt = await s.publicClient.getTransactionReceipt({ hash });
      const count = (await s.publicClient.readContract({ address: markets, abi: marketsAbi, functionName: 'marketCount' })) as bigint;
      const id = count - 1n; // ids are dense and 0-based (CHANGES.md); we send one at a time
      res.created.push({ id, question: m.question, closeTime });
      log.info(`created #${id} [${m.category}] ${m.question} (block ${receipt.blockNumber})`);
    } catch (e) {
      res.skipped.push({ question: m.question, why: reason(e) });
      log.warn(`failed: ${m.question}: ${reason(e)}`);
    }
  }
  return res;
}

async function main() {
  const argv = process.argv.slice(2);
  const log = makeLogger('markets');
  const net = getNetwork();
  const dryRun = argv.includes('--dry-run');
  if (net.name !== 'local' && !dryRun && !argv.includes('--yes'))
    throw new Error(`Creating markets on ${net.name} sends real transactions: rerun with --yes (or --dry-run first)`);
  const addrs = loadAddresses(net);
  const account = roleAccount(net, 'CUBRA_ADMIN', LOCAL_ROLES.admin);
  const publicClient = publicClientFor(net);
  const sender: Sender = { publicClient, walletClient: walletClientFor(net, account), account };
  const leadIdx = argv.indexOf('--min-lead-hours');
  const minLeadSeconds = BigInt(Math.round(Number(leadIdx >= 0 ? argv[leadIdx + 1] : 2) * 3600));
  log.info(`network ${net.name}, markets ${addrs.markets}, admin ${account.address}${dryRun ? ' (dry run)' : ''}`);
  const list = await loadCurated();
  const repIdx = argv.indexOf('--replace');
  const replace = repIdx >= 0 ? argv[repIdx + 1].split(',').map(BigInt) : [];
  const r = await createImportedMarkets(sender, addrs.markets, list, { minLeadSeconds, dryRun, replace, even: argv.includes('--even'), log });
  log.info(`${r.created.length} created, ${r.skipped.length} skipped`);
  for (const s of r.skipped) log.info(`  skipped: ${s.question}: ${s.why}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(`markets:create: ${reason(e)}`);
    process.exit(1);
  });
}
