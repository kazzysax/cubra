// One command for the whole local stack:
//   Hardhat node (8545, with the fhevm cleartext stack) -> CubraLocal Ignition deploy -> test USDC minted,
//   shielded to cUSDC and deposited for the Hardhat accounts -> curated + community markets seeded
//   -> keeper -> Phase 2 relayer (8590) -> app dev server (5173, if app/ has a `dev` script) -> summary.
//
//   npm run dev:stack                     # foreground; Ctrl+C stops everything it started
//   npm run dev:stack -- --detach         # leave it running in the background; stop with npm run dev:stop
//   Options: --no-keeper  --no-relayer  --no-app  --no-seed  --no-bets  --port <n> (node on another port; default 8545;
//            the relayer then listens on <n> + 45)
//            --reuse (deploy onto a node already there instead of starting one; refused by default)
//
// Then: npm run dev:warp -- --help (move chain time so markets close), npm run e2e.
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, openSync, readFileSync, unlinkSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { LOCAL_ROLES, REPO_DIR, runDirFor, SERVICES_DIR, CONTRACTS_DIR, checkDeployed, getNetwork, loadAddresses, localAccount, publicClientFor, walletClientFor } from '../lib/network.ts';
import { chainNow, reason } from '../lib/tx.ts';
import { createImportedMarkets, loadCurated } from '../markets/create.ts';
import { erc20Abi, marketsAbi } from '../lib/abi.ts';
import { send, type Sender } from '../lib/tx.ts';
import { deployLocal, NODE_PORT, portOf, fmtUsdc, fundAccount, localCloseTimes, localLog, rpcChainId, seedBets, seedCommunity, startNode, stopGroup, usdc, isOurStackNode, pidOnPort } from './local.ts';

const argv = process.argv.slice(2);
const flag = (f: string) => argv.includes(f);
const APP_PORT = 5173;
/** Phase 2 relayer: 8590 next to the node on 8545 (node port + 45 for a stack on another port). */
const relayerPortFor = (nodePort: number) => nodePort + 45;
const APP_DIR = join(REPO_DIR, 'app');

/** Who gets what on the local chain. Bettors #2-#7 have money in the vault; #10 only cUSDC (to try deposits). */
const FUNDING = [
  { index: LOCAL_ROLES.admin, role: 'admin (deployer)', mint: 0n, shield: 0n, deposit: 0n },
  { index: LOCAL_ROLES.oracle, role: 'oracle', mint: usdc(1_000), shield: 0n, deposit: 0n },
  ...LOCAL_ROLES.bettors.map((i) => ({ index: i, role: 'bettor', mint: usdc(10_000), shield: usdc(5_000), deposit: usdc(1_000) })),
  { index: LOCAL_ROLES.creator, role: 'community market creator', mint: usdc(10_000), shield: usdc(1_000), deposit: 0n },
  { index: LOCAL_ROLES.keeper, role: 'keeper (gas only)', mint: 0n, shield: 0n, deposit: 0n },
  { index: LOCAL_ROLES.relayer, role: 'Phase 2 relayer (gas only: tops up profiles, pays out rounds)', mint: 0n, shield: 0n, deposit: 0n },
  { index: LOCAL_ROLES.newcomer, role: 'newcomer (cUSDC, nothing deposited yet)', mint: usdc(10_000), shield: usdc(2_000), deposit: 0n },
];

/** Every child gets its own process group (Windows: stopped as a PID tree), so stopping it also stops whatever it spawned. */
function startChild(runDir: string, name: string, cmd: string, args: string[], cwd: string, env: NodeJS.ProcessEnv): ChildProcess {
  const fd = openSync(join(runDir, `${name}.log`), 'w');
  return spawn(cmd, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', fd, fd], detached: true, windowsHide: true });
}

async function main() {
  const log = localLog('stack');
  const detach = flag('--detach');
  const net = getNetwork('local');
  const url = net.rpcUrl;
  const RUN_DIR = runDirFor(net); // dev/.run/<port>/: logs, records and pids of this stack only
  await mkdir(RUN_DIR, { recursive: true });
  const runRel = relative(SERVICES_DIR, RUN_DIR);
  const children: { name: string; child: ChildProcess }[] = [];
  // App and keeper first, node last, each given a few seconds before SIGKILL.
  const stopAll = async () => {
    for (const { name, child } of [...children].reverse()) log.info(`${name}: ${await stopGroup(child.pid)}`);
    try {
      unlinkSync(join(RUN_DIR, 'stack.json'));
    } catch {}
  };

  // 1. Node
  const existing = await rpcChainId(url);
  if (existing !== undefined && !flag('--reuse')) {
    const pid = pidOnPort(portOf(url));
    throw new Error(
      isOurStackNode(url)
        ? `The stack is already running on ${url}. Stop it first: npm run dev:stop`
        : `Something that dev:stack did not start answers on ${url} (chain ${existing}${pid ? `, pid ${pid}` : ''}), maybe someone else's node. ` +
            `Ask its owner to stop it, run on another port (--port 8547), or pass --reuse to deploy onto it.`,
    );
  }
  if (existing === undefined) {
    const node = await startNode(log, portOf(url), true);
    children.push({ name: 'node', child: node });
  } else log.info(`reusing the node on ${url}`);

  try {
    const publicClient = publicClientFor(net);
    // 2. Contracts
    const deployed = await deployLocal(log, url, { allowUsedChain: flag('--reuse') });
    const addrs = loadAddresses(net);
    await checkDeployed(publicClient, addrs);
    const exportsFile = join(CONTRACTS_DIR, 'exports', 'deployments.31337.json');
    if (existsSync(exportsFile)) {
      const exp = readFileSync(exportsFile, 'utf8').toLowerCase();
      const mismatch = (['markets', 'vault', 'cUSDC', 'USDC'] as const).filter((k) => !exp.includes(addrs[k].toLowerCase()));
      if (mismatch.length) log.warn(`contracts/exports/deployments.31337.json does not list this run's ${mismatch.join(', ')}: apps reading it may point elsewhere`);
    }

    // 3. Money
    for (const f of FUNDING) {
      if (f.mint === 0n) continue;
      await fundAccount(net, publicClient, addrs, localAccount(f.index), f);
    }
    log.info(`funded ${FUNDING.filter((f) => f.mint > 0n).length} accounts (USDCMock, cUSDC, vault deposits)`);

    // 4. Markets
    let seeded: { imported: number; community: number; bets: number; betIds: bigint[] } = { imported: 0, community: 0, bets: 0, betIds: [] };
    if (!flag('--no-seed')) {
      const admin = localAccount(LOCAL_ROLES.admin);
      // Liquidity behind team markets: 1,000 USDC each for the ones that get orders.
      const s: Sender = { publicClient, walletClient: walletClientFor(net, admin), account: admin };
      await send(s, { address: addrs.USDC, abi: erc20Abi, functionName: 'mint', args: [admin.address, usdc(20_000)] });
      await send(s, { address: addrs.USDC, abi: erc20Abi, functionName: 'approve', args: [addrs.markets, usdc(20_000)] });
      await send(s, { address: addrs.markets, abi: marketsAbi, functionName: 'addLiquidity', args: [usdc(20_000)] });
      const curated = await loadCurated();
      const closes = localCloseTimes(curated, await chainNow(publicClient));
      const r = await createImportedMarkets({ publicClient, walletClient: walletClientFor(net, admin), account: admin }, addrs.markets, curated, {
        closeTimeFor: (_m, i) => closes[i],
        even: true,
        log: localLog('markets'),
      });
      const c = await seedCommunity(net, publicClient, addrs, localAccount(LOCAL_ROLES.creator), localLog('markets'));
      // Demo bets on the soonest-closing imported markets and the first community market.
      const betIds = flag('--no-bets') ? [] : [...r.created.slice(0, 4).map((x) => x.id), ...c.slice(0, 1)];
      const bets = betIds.length ? await seedBets(net, publicClient, addrs, betIds, localLog('markets')) : 0;
      seeded = { imported: r.created.length, community: c.length, bets, betIds };
    }

    // 5. Keeper
    if (!flag('--no-keeper')) {
      const k = startChild(RUN_DIR, 'keeper', process.execPath, ['--import', 'tsx', 'keeper/index.ts', '--network', 'local'], SERVICES_DIR, { CUBRA_RPC_URL: url });
      children.push({ name: 'keeper', child: k });
    }

    // 5b. Phase 2 relayer (gas top-ups, payouts, round closing). Its HTTP API has no logs; see relayer/README.md.
    let relayerUrl = '';
    if (!flag('--no-relayer')) {
      const rport = relayerPortFor(portOf(url));
      const rl = startChild(RUN_DIR, 'relayer', process.execPath, ['--import', 'tsx', 'relayer/index.ts', '--network', 'local', '--listen', String(rport)], SERVICES_DIR, { CUBRA_RPC_URL: url });
      children.push({ name: 'relayer', child: rl });
      relayerUrl = `http://127.0.0.1:${rport}`;
      const t = Date.now();
      while (Date.now() - t < 20_000 && !(await fetch(`${relayerUrl}/health`).then((r) => r.ok, () => false))) await new Promise((r) => setTimeout(r, 300));
      if (!(await fetch(`${relayerUrl}/health`).then((r) => r.ok, () => false))) log.warn(`the relayer did not answer on ${relayerUrl} within 20 s; see services/${runRel}/relayer.log`);
    }

    // 6. App (the frontend agent's app/, in its local-node mode, on 5173; its own dev script uses 5174)
    let appUrl = '';
    const vite = join(APP_DIR, 'node_modules', 'vite', 'bin', 'vite.js');
    if (!flag('--no-app') && existsSync(join(APP_DIR, 'package.json'))) {
      if (!existsSync(vite)) log.warn('app/node_modules is missing: run npm install in app/ first; skipping the app');
      else {
        const config = join(SERVICES_DIR, 'dev', 'vite.stack.config.mjs'); // app's config + its own cache dir
        const viteArgs = ['--config', config, '--configLoader', 'native', '--port', String(APP_PORT), '--strictPort', '--host', '127.0.0.1', '--mode', 'local-node'];
        const a = startChild(RUN_DIR, 'app', process.execPath, [vite, ...viteArgs], APP_DIR, {
          VITE_CUBRA_MODE: 'local',
          VITE_LOCAL_RPC: url,
          CUBRA_VITE_CACHE_DIR: join(RUN_DIR, 'vite-cache'),
          ...(relayerUrl ? { VITE_RELAYER_URL: relayerUrl } : {}), // Phase 2 only; the app ignores it while VITE_PHASE2 is off
        });
        children.push({ name: 'app', child: a });
        appUrl = `http://127.0.0.1:${APP_PORT}/`;
        const t = Date.now();
        while (Date.now() - t < 30_000) {
          if (await fetch(appUrl).then((r) => r.ok, () => false)) break;
          await new Promise((r) => setTimeout(r, 500));
        }
        if (!(await fetch(appUrl).then((r) => r.ok, () => false))) log.warn(`the app did not answer on ${appUrl} within 30 s; see services/${runRel}/app.log`);
      }
    }

    await writeFile(
      join(RUN_DIR, 'stack.json'),
      JSON.stringify({ startedAt: new Date().toISOString(), rpcUrl: url, detached: detach, pids: Object.fromEntries(children.map((c) => [c.name, c.child.pid])) }, null, 2) + '\n',
    );

    // 7. Summary
    const lines = [
      '',
      'Cubra local stack is running',
      `  RPC        ${url}  (chain 31337, Hardhat node + fhevm cleartext stack; SDK: hardhat preset + cleartext())`,
      `  Markets    ${addrs.markets}`,
      `  Vault      ${addrs.vault}`,
      `  cUSDC      ${addrs.cUSDC}  (local cUSDCMock, ERC-7984 wrapper)`,
      `  USDC       ${addrs.USDC}  (local USDCMock, open mint)`,
      `  ACL        ${addrs.acl}`,
      `  Seeded     ${seeded.imported} imported + ${seeded.community} community markets; ${seeded.bets} demo bets on #${seeded.betIds.join(', #') || '-'}`,
      `  Keeper     ${flag('--no-keeper') ? 'not started' : `running as #${LOCAL_ROLES.keeper} ${localAccount(LOCAL_ROLES.keeper).address} (also closes Phase 2 rounds)`}`,
      `  Relayer    ${relayerUrl ? `${relayerUrl}  (Phase 2: POST /gas, POST /payout, GET /config; #${LOCAL_ROLES.relayer} ${localAccount(LOCAL_ROLES.relayer).address}; no request logs)` : 'not started (--no-relayer)'}`,
      `  App        ${appUrl ? `${appUrl}  (app/ in local-node mode; reads contracts/exports/deployments.31337.json)` : 'not started (--no-app, or app/ not installed)'}`,
      `  Records    ${relative(REPO_DIR, join(RUN_DIR, 'deployments.31337.json'))}; logs in ${relative(REPO_DIR, RUN_DIR)}/`,
      `  Accounts   (Hardhat test mnemonic; private keys are listed at the top of services/${runRel}/node.log)`,
      ...FUNDING.map(
        (f) =>
          `    #${f.index} ${localAccount(f.index).address}  ${f.role}${f.mint ? `: ${fmtUsdc(f.mint - f.shield)} USDC, ${fmtUsdc(f.shield - f.deposit)} cUSDC, ${fmtUsdc(f.deposit)} in vault` : ''}`,
      ),
      '  Time       npm run dev:warp -- 1h   |   npm run dev:warp -- --close-next   |   npm run dev:warp -- --list',
      '  Outcome    npm run dev:resolve -- <id> yes|no   (oracle #1 for imported, creator #8 proposes for community)',
      detach ? `  Stop       npm run dev:stop${portOf(url) === NODE_PORT ? '' : ` -- --port ${portOf(url)}`}` : '  Stop       Ctrl+C',
      '',
    ];
    console.log(lines.join('\n'));
    void deployed;
  } catch (e) {
    await stopAll();
    throw e;
  }

  if (detach) {
    for (const { child } of children) child.unref();
    process.exit(0);
  }
  let stopping = false;
  const onStop = () => {
    if (stopping) return;
    stopping = true;
    log.info('stopping the stack');
    void stopAll().then(() => process.exit(0));
  };
  process.on('SIGINT', onStop);
  process.on('SIGTERM', onStop);
  for (const { name, child } of children)
    child.on('exit', (code) => {
      if (!stopping && code !== null && code !== 0) log.warn(`${name} exited with code ${code}; see services/${runRel}/${name}.log`);
    });
  await new Promise(() => {});
}

main().catch((e) => {
  console.error(`dev:stack: ${reason(e)}`);
  process.exit(1);
});
