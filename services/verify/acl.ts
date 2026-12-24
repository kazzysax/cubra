// Public ACL check (SPEC §6; rewritten for challenger finding M-04). Anyone can run it against the deployed
// contracts with no key and no trust in us. It reads Zama's ACL contract and our contracts directly.
//
// What it proves, and how far:
//  1. Vault binding (C-01). Only the bound markets contract can debit or credit balances, so vault.markets()
//     must be the deployed CubraMarkets, and nobody may be able to change it: vault.owner() and pendingOwner()
//     are 0x0 (bindMarkets renounced it) and the code has no setter. With logs, exactly one MarketsBound event.
//  2. Every persistent grant our contracts ever made (list-independent). Each FHE.allow is an ACL `Allowed(caller,
//     account, handle)` event and each public grant an `AllowedForDecryption` event. The tool reads ALL of them
//     whose caller is the markets or the vault contract and checks each one: the account must be one of our own
//     contracts, or the account the call acted for, as named by our own event in the same transaction (Bet,
//     Claimed, also from claimFor, Deposited, Withdrew; this holds for smart-contract wallets and relayers too).
//     The sealed "minimum met" bit is stricter: only the markets contract, or the account a Claimed event in the
//     same transaction names. Nothing is ever made public (H-02): any AllowedForDecryption by our contracts, or
//     on any of our handles by anyone, is a FAIL. (Public grants by other contracts on their own handles, like
//     cUSDC unwraps, are listed as INFO.)
//     Grants of a value can only come from someone already allowed on it, and our contracts are where every
//     value starts, so this covers the pools, counters, multiplier, divisor, remainder and counted flags too,
//     including those no view exposes. What a user does with their own data afterwards is their choice: a value
//     its owner shared themselves (an ACL grant whose caller is the owner) is reported as INFO, not FAIL.
//  3. Per handle, from views: each market's sealed handles (pools, counters, multiplier) are not public and no
//     account but the markets contract was granted them; its "minimum met" bit is held only by the markets
//     contract and the accounts that have claimed, and is not public; each bettor's stakes and payout, and each participant's
//     vault balance, are allowed to their owner and granted to nobody else. Every bettor of every market comes
//     from the bettorCount / bettorsOf views; depositors who never bet come from Deposited events (logs).
//  4. Phase 2 rounds (a vault with ICubraVaultRounds): each round's size (the anonymity set), and every slot handle
//     (encrypted profile or destination, and amount) held by the vault only, by no depositor, profile,
//     destination, relayer or admin, and never public. Grants the vault makes to a profile must be in a
//     transaction whose DepositRoundClaimed, WithdrawalRequested or WithdrawalCancelled names it, and to a wallet
//     only in its own DepositRefunded (a stuck round's refund); a round deposit grants the wallet nothing. USDC payout amounts, which cUSDC itself makes public when a payout unwraps, are listed as INFO.
// Parts 1, 3 and 4 need no logs (part 4 lists round users from the vault's events when logs are there); part 2 needs eth_getLogs (the ACL's events have no view). On an RPC without logs
// (the public BSC testnet RPC) part 2 is PARTIAL and part 3 cross-checks against the roles, every bettor and
// --accounts, and lists them. CUBRA_LOGS_RPC_URL points log reads at an RPC that serves them; --from-block (or
// CUBRA_FROM_BLOCK) is where to start (the deployment block).
//
//   npm run verify:acl                         # local node on 8545 (--port <n> for another), every market
//   npm run verify:acl -- --market 3
//   npm run verify:acl -- --network bscTestnet --from-block <deploy block> [--accounts 0xabc,0xdef] [--keeper 0x…]
//   Options: --json, --strict (warnings count as not verified too)
// Exit code: 1 if any check FAILs; 2 if the result is PARTIAL (or, with --strict, has a WARN); else 0.
import { decodeEventLog, getAddress, isAddress, type Address, type Hex } from 'viem';
import { aclAbi, marketsAbi, MarketState, stateName, vaultAbi } from '../lib/abi.ts';
import { bettorsOf as listBettors, logsClientFor, scanLogs } from '../lib/bets.ts';
import { LOCAL_ROLES, getNetwork, loadAddresses, localAccount, networkFromArgs, publicClientFor } from '../lib/network.ts';
import { allRounds, roundLabel, roundParams, vaultHasRounds } from '../lib/rounds.ts';
import { hasFunction, reason } from '../lib/tx.ts';

const argv = process.argv.slice(2);
const opt = (name: string) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const ZERO = ('0x' + '00'.repeat(32)) as Hex;
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

type Level = 'OK' | 'FAIL' | 'WARN' | 'PARTIAL' | 'INFO';
interface Finding {
  scope: string;
  what: string;
  level: Level;
  detail: string;
}

async function main() {
  const net = getNetwork(networkFromArgs());
  const publicClient = publicClientFor(net);
  const logs = logsClientFor(net, publicClient);
  const addrs = loadAddresses(net);
  const markets = getAddress(addrs.markets);
  const vault = getAddress(addrs.vault);
  const token = getAddress(addrs.cUSDC);
  const fromBlock = BigInt(opt('--from-block') ?? process.env.CUBRA_FROM_BLOCK ?? '0');
  const read = <T>(address: Address, abi: any, functionName: string, args: readonly unknown[] = []) =>
    publicClient.readContract({ address, abi, functionName, args } as any) as Promise<T>;
  const isAllowed = (h: Hex, who: Address) => read<boolean>(addrs.acl, aclAbi, 'isAllowed', [h, who]);
  const isPublic = (h: Hex) => read<boolean>(addrs.acl, aclAbi, 'isAllowedForDecryption', [h]);

  const findings: Finding[] = [];
  const add = (scope: string, what: string, level: Level, detail: string) => findings.push({ scope, what, level, detail });
  const ours = new Set<Address>([markets, vault]);
  const label = new Map<Address, string>([
    [markets, 'markets contract'],
    [vault, 'vault contract'],
    [token, 'cUSDC token'],
  ]);
  const name = (a: Address) => label.get(a) ?? short(a);

  // ------------------------------------------------------------------ 0. wiring and roles
  const admin = getAddress(await read<Address>(markets, marketsAbi, 'owner'));
  const oracle = getAddress(await read<Address>(markets, marketsAbi, 'oracle'));
  // address(0) once bindMarkets renounced it (or if the vault has no owner at all)
  const vaultOwner = getAddress(await read<Address>(vault, vaultAbi, 'owner').catch(() => '0x0000000000000000000000000000000000000000' as Address));
  label.set(admin, `admin ${short(admin)}`);
  label.set(oracle, `oracle ${short(oracle)}`);
  if (!label.has(vaultOwner)) label.set(vaultOwner, `vault owner ${short(vaultOwner)}`);
  const keeperArg = opt('--keeper') ?? process.env.CUBRA_KEEPER_ADDRESS ?? (net.name === 'local' ? localAccount(LOCAL_ROLES.keeper).address : undefined);
  const keeper = keeperArg && isAddress(keeperArg) ? getAddress(keeperArg) : undefined;
  if (keeper) label.set(keeper, `keeper ${short(keeper)}`);
  const marketsVault = getAddress(await read<Address>(markets, marketsAbi, 'vault'));
  const vaultToken = getAddress(await read<Address>(vault, vaultAbi, 'token'));
  add('wiring', 'markets ↔ vault ↔ cUSDC', marketsVault === vault && vaultToken === token ? 'OK' : 'FAIL', `markets.vault() = ${short(marketsVault)}, vault.token() = ${short(vaultToken)}`);

  // ------------------------------------------------------------------ 1. vault binding (C-01)
  const isMarketNow = (a: Address) => read<boolean>(vault, vaultAbi, 'isMarket', [a]);
  const ZERO_ADDR = '0x0000000000000000000000000000000000000000' as Address;
  let logsOk = true;
  let logsWhy = '';
  const tryLogs = async <T>(f: () => Promise<T>): Promise<T | undefined> => {
    if (!logsOk) return undefined;
    try {
      return await f();
    } catch (e) {
      logsOk = false;
      logsWhy = reason(e).slice(0, 100);
      return undefined;
    }
  };
  // One-time binding (CHANGES.md, C-01): markets() is the only contract that may debit or credit, fixed for good:
  // bindMarkets works once and renounces the vault's ownership in the same call; there is no setter.
  const m = getAddress(await read<Address>(vault, vaultAbi, 'markets').catch(() => ZERO_ADDR));
  add('vault', 'bound to the deployed CubraMarkets, and only to it', m === markets && (await isMarketNow(markets)) ? 'OK' : 'FAIL', m === ZERO_ADDR ? 'vault.markets() is 0x0: not bound (or a vault from before the binding fix)' : `vault.markets() = ${m}${m === markets ? '' : `, expected ${markets}`}`);
  const pending = getAddress(await read<Address>(vault, vaultAbi, 'pendingOwner').catch(() => ZERO_ADDR));
  const setter = await hasFunction(publicClient, vault, 'setMarket(address,bool)');
  add('vault', 'nobody can change the binding', vaultOwner === ZERO_ADDR && pending === ZERO_ADDR && !setter ? 'OK' : 'FAIL', `vault.owner() = ${vaultOwner === ZERO_ADDR ? '0x0' : vaultOwner}, pendingOwner() = ${pending === ZERO_ADDR ? '0x0' : pending}${setter ? ', and the code still has setMarket' : ''}`);
  const ev = await tryLogs(() => scanLogs(logs, { address: vault, event: vaultAbi.find((x: any) => x.name === 'MarketsBound') }, fromBlock));
  if (ev) add('vault', 'bound once', ev.length === 1 && getAddress(ev[0].args.markets) === markets ? 'OK' : 'FAIL', `${ev.length} MarketsBound event(s)${ev.length ? `: ${ev.map((l) => short(l.args.markets)).join(', ')}` : ''}`);
  else add('vault', 'bound once', 'INFO', `no logs (${logsWhy}): MarketsBound not read; not needed, since bindMarkets works once and markets() and owner() above prove the binding`);

  // ------------------------------------------------------------------ participants
  const count = await read<bigint>(markets, marketsAbi, 'marketCount');
  const only = opt('--market');
  const ids = only !== undefined ? [BigInt(only)] : [...Array(Number(count)).keys()].map(BigInt);
  // Bettors from the markets contract's views (bettorCount / bettorsOf): complete, and no logs needed.
  const marketBettors = new Map<bigint, Address[]>();
  for (const id of ids) marketBettors.set(id, await listBettors(publicClient, markets, id));
  const extra = (opt('--accounts') ?? '').split(',').map((a) => a.trim()).filter((a) => isAddress(a)).map((a) => getAddress(a));
  const depositors = new Set<Address>();
  for (const l of (await tryLogs(() => scanLogs(logs, { address: vault, event: vaultAbi.find((x: any) => x.name === 'Deposited') }, fromBlock))) ?? []) depositors.add(getAddress(l.args.account));
  // Phase 2 (vault rounds): profiles (claims, withdrawals), the wallets that deposited into rounds, and payout
  // destinations, from the vault's own events (logs). Profiles are participants like any bettor.
  const rounds = await vaultHasRounds(publicClient, vault);
  const roundWallets = new Set<Address>();
  const roundProfiles = new Set<Address>();
  const destinations = new Set<Address>();
  const usdcPayoutTxs = new Set<Hex>();
  if (rounds) {
    const ev = (n: string) => vaultAbi.find((x: any) => x.type === 'event' && x.name === n);
    for (const l of (await tryLogs(() => scanLogs(logs, { address: vault, event: ev('DepositedToRound') }, fromBlock))) ?? []) roundWallets.add(getAddress(l.args.wallet));
    for (const n of ['DepositRoundClaimed', 'WithdrawalRequested'])
      for (const l of (await tryLogs(() => scanLogs(logs, { address: vault, event: ev(n) }, fromBlock))) ?? []) roundProfiles.add(getAddress(l.args.profile));
    for (const l of (await tryLogs(() => scanLogs(logs, { address: vault, event: ev('PaidOut') }, fromBlock))) ?? []) {
      destinations.add(getAddress(l.args.destination));
      if (l.args.toUSDC) usdcPayoutTxs.add(l.transactionHash);
    }
  }
  const bettorsOf = (id: bigint) => new Set<Address>([...(marketBettors.get(id) ?? []), ...extra]);
  const participants = new Set<Address>([...extra, ...depositors, ...roundProfiles]);
  for (const id of ids) for (const b of bettorsOf(id)) participants.add(b);
  const roles = [...new Set([admin, oracle, vaultOwner, ...(keeper ? [keeper] : [])])].filter((a) => a !== ZERO_ADDR);
  const everyone = [...new Set<Address>([...roles, ...participants, ...roundWallets, ...destinations, vault, token])]; // for list-based fallbacks

  // ------------------------------------------------------------------ 2. every grant our contracts made
  // grantsOf: handle -> accounts our contracts granted it to (persistent). publicHandles: handles made public.
  // sharedBy: handle -> account -> who granted it, for grants users made themselves of data they hold.
  const grantsOf = new Map<Hex, Set<Address>>();
  const publicHandles = new Map<Hex, Address>();
  const sharedBy = new Map<Hex, Map<Address, Address>>();
  const allowedEvent = aclAbi.find((x: any) => x.name === 'Allowed');
  if (logsOk) {
    const allowed = await scanLogs(logs, { address: addrs.acl, event: allowedEvent, args: { caller: [markets, vault] } }, fromBlock);
    const pub = await scanLogs(logs, { address: addrs.acl, event: aclAbi.find((x: any) => x.name === 'AllowedForDecryption') }, fromBlock);
    // Our contracts grant a user only in _keepFor (markets: stake, payout) and _setBalance (vault), and always for
    // the account the call acts for, which our own events in the same transaction name: Bet / BetWithSide,
    // Claimed (also from claimFor), Deposited, Withdrew. So a grant is accepted when the tx names its account.
    // This holds for smart-contract wallets and relayers too, where the tx sender is someone else.
    // Phase 2: DepositRoundClaimed, WithdrawalRequested and WithdrawalCancelled name the profile the vault acts
    // for, PaidOut the destination, DepositRefunded the wallet a stuck round pays back. DepositedToRound is left out
    // on purpose: a round deposit must grant the wallet nothing.
    const ourEvents = [...marketsAbi, ...vaultAbi].filter(
      (x: any) =>
        x.type === 'event' &&
        [
          'Bet',
          'BetWithSide',
          'Claimed',
          'Deposited',
          'Withdrew',
          'DepositRoundClaimed',
          'WithdrawalRequested',
          'WithdrawalCancelled',
          'DepositRefunded',
          'PaidOut',
        ].includes(x.name),
    );
    const namedIn = new Map<Hex, Map<Address, Set<string>>>(); // tx -> account -> names of our events naming it
    const named = async (hash: Hex) => {
      if (!namedIn.has(hash)) {
        const rc = await logs.getTransactionReceipt({ hash });
        const map = new Map<Address, Set<string>>();
        for (const l of rc.logs) {
          if (!ours.has(getAddress(l.address))) continue;
          try {
            const ev = decodeEventLog({ abi: ourEvents as any, data: l.data, topics: l.topics }) as any;
            const who = ev.args?.account ?? ev.args?.profile ?? ev.args?.destination ?? (ev.eventName === 'DepositRefunded' ? ev.args?.wallet : undefined);
            if (who) {
              const a = getAddress(who);
              (map.get(a) ?? map.set(a, new Set()).get(a)!).add(ev.eventName);
            }
          } catch {}
        }
        namedIn.set(hash, map);
      }
      return namedIn.get(hash)!;
    };
    // The sealed "minimum met" bits (H-02): only to the markets contract, or to the account a Claimed event in the
    // same transaction names.
    const metBits = new Set<Hex>();
    for (const id of [...Array(Number(count)).keys()].map(BigInt)) {
      const h = await read<Hex>(markets, marketsAbi, 'minimumMetHandle', [id]);
      if (h !== ZERO) metBits.add(h);
    }
    const bad: string[] = [];
    let toContracts = 0;
    let toUsers = 0;
    let metGrants = 0;
    for (const l of allowed) {
      const caller = getAddress(l.args.caller);
      const account = getAddress(l.args.account);
      const h = l.args.handle as Hex;
      (grantsOf.get(h) ?? grantsOf.set(h, new Set()).get(h)!).add(account);
      const acts = (await named(l.transactionHash)).get(account);
      if (metBits.has(h)) {
        metGrants++;
        if (account === markets || acts?.has('Claimed')) continue;
        bad.push(`"minimum met" ${h.slice(0, 10)}… granted to ${name(account)} in tx ${l.transactionHash.slice(0, 10)}… (block ${l.blockNumber}), not a claim of that account`);
        continue;
      }
      if (ours.has(account)) {
        toContracts++;
        continue;
      }
      if (acts?.size) {
        toUsers++;
        continue;
      }
      bad.push(`${name(caller)} granted a handle to ${name(account)} in tx ${l.transactionHash.slice(0, 10)}… (block ${l.blockNumber}), which acts for ${[...(await named(l.transactionHash)).keys()].map(name).join(', ') || 'no account'}`);
    }
    add('ACL grants', 'every grant by our contracts went to our contracts or the account the call acted for', bad.length ? 'FAIL' : 'OK', bad.length ? bad.slice(0, 5).join('; ') + (bad.length > 5 ? `; and ${bad.length - 5} more` : '') : `${allowed.length} Allowed events scanned: ${toContracts} to our contracts, ${toUsers} to the account named by the same transaction's Bet, Claimed, Deposited, Withdrew, DepositRoundClaimed, WithdrawalRequested, WithdrawalCancelled, DepositRefunded or PaidOut event, ${metGrants} of a "minimum met" bit, each to the markets contract or the claiming account`);

    // Nothing may ever be public (H-02). Our contracts never call makePubliclyDecryptable; other contracts on the
    // same ACL may, for their own handles (cUSDC unwraps reveal the unwrapped amount by design): INFO, unless the
    // handle is one of ours.
    const ourHandles = new Set<Hex>([...metBits]);
    if (rounds) for (const r of await allRounds(publicClient, vault)) for (let i = 0; i < r.slots; i++) for (const h of await read<readonly Hex[]>(vault, vaultAbi, r.kind === 'deposit' ? 'depositSlotHandles' : 'withdrawalSlotHandles', [r.id, BigInt(i)])) if (h !== ZERO) ourHandles.add(h);
    for (const id of [...Array(Number(count)).keys()].map(BigInt)) {
      for (const h of await read<readonly Hex[]>(markets, marketsAbi, 'sealedHandles', [id])) if (h !== ZERO) ourHandles.add(h);
      for (const b of await listBettors(publicClient, markets, id)) {
        const [sy, sn] = await read<readonly [Hex, Hex, boolean, boolean, boolean]>(markets, marketsAbi, 'positionOf', [id, b]);
        for (const h of [sy, sn, await read<Hex>(markets, marketsAbi, 'payoutOf', [id, b])]) if (h !== ZERO) ourHandles.add(h);
      }
    }
    const leaked: string[] = [];
    let elsewhere = 0;
    let usdcPayouts = 0;
    for (const l of pub)
      for (const h of l.args.handlesList as Hex[]) {
        const caller = getAddress(l.args.caller);
        // Phase 2: a USDC payout unwraps; the wrapper (cUSDC) itself makes the burnt amount public, as any unshield.
        if (caller === token && usdcPayoutTxs.has(l.transactionHash) && !ourHandles.has(h)) {
          usdcPayouts++;
          continue;
        }
        if (ours.has(caller) || ourHandles.has(h) || grantsOf.has(h)) {
          publicHandles.set(h, caller);
          leaked.push(`${name(caller)} made ${h.slice(0, 10)}… public (block ${l.blockNumber})`);
        } else elsewhere++;
      }
    add('ACL grants', 'nothing is ever public: no AllowedForDecryption by our contracts or on any of our handles', leaked.length ? 'FAIL' : 'OK', leaked.length ? leaked.slice(0, 5).join('; ') + (leaked.length > 5 ? `; and ${leaked.length - 5} more` : '') : `${pub.length} AllowedForDecryption event(s) on the ACL, none by our contracts or on a handle of ours`);
    if (elsewhere) add('ACL grants', 'public grants by other contracts on their own handles', 'INFO', `${elsewhere} handle(s), e.g. cUSDC unwrap amounts; none is a Cubra handle`);
    if (usdcPayouts) add('ACL grants', 'USDC payout amounts made public by cUSDC (by design: the USDC arriving is public anyway)', 'INFO', `${usdcPayouts} amount(s), one per USDC payout; no slot handle among them`);

    // Grants participants made themselves (sharing what they hold): reported per handle below as INFO.
    const parts = [...participants];
    for (let i = 0; i < parts.length; i += 50)
      for (const l of await scanLogs(logs, { address: addrs.acl, event: allowedEvent, args: { caller: parts.slice(i, i + 50) } }, fromBlock)) {
        const h = l.args.handle as Hex;
        (sharedBy.get(h) ?? sharedBy.set(h, new Map()).get(h)!).set(getAddress(l.args.account), getAddress(l.args.caller));
      }

    // User decryption delegations for our contracts: the user's own choice, listed for transparency.
    try {
      const del = (await scanLogs(logs, { address: addrs.acl, event: aclAbi.find((x: any) => x.name === 'DelegatedForUserDecryption') }, fromBlock)).filter((l) => [markets, vault].includes(getAddress(l.args.contractAddress)));
      if (del.length) add('ACL grants', "user decryption delegations (users' own choice)", 'INFO', del.map((l) => `${short(l.args.delegator)} → ${short(l.args.delegate)}`).join(', '));
    } catch {}
  } else {
    add('ACL grants', 'every grant by our contracts went to our contracts or the account the call acted for', 'PARTIAL', `not checked: needs eth_getLogs (${logsWhy}). Set CUBRA_LOGS_RPC_URL to an RPC that serves logs`);
  }

  // Who besides `allowedOwners` holds `h`. With logs, the scan is complete for our contracts' grants, and the
  // roles and the market's own bettors are cross-checked for anything passed on by someone else (`shared`: by
  // the value's own owner, their choice). Without logs, the address list is all there is.
  // Without logs, a user-owned value held by someone else may be the owner's own share or not: `unknown`.
  const holders = async (h: Hex, allowedOwners: Address[], near: Address[], owner?: Address | Address[]): Promise<{ others: string[]; shared: string[]; unknown: string[]; complete: boolean }> => {
    const owners = owner === undefined ? [] : Array.isArray(owner) ? owner : [owner];
    const others: string[] = [];
    const shared: string[] = [];
    const unknown: string[] = [];
    const seen = new Set<Address>();
    const classify = (a: Address) => {
      if (allowedOwners.includes(a) || seen.has(a)) return;
      seen.add(a);
      const by = sharedBy.get(h)?.get(a);
      if (owners.length && !logsOk) unknown.push(name(a));
      else if (by && owners.includes(by) && !grantsOf.get(h)?.has(a)) shared.push(name(a));
      else others.push(name(a));
    };
    if (logsOk) for (const a of grantsOf.get(h) ?? []) classify(a);
    for (const a of logsOk ? [...new Set([...roles, ...near, ...(sharedBy.get(h)?.keys() ?? [])])] : everyone)
      if (!allowedOwners.includes(a) && !seen.has(a) && (await isAllowed(h, a))) classify(a);
    if (publicHandles.has(h) || (await isPublic(h))) others.push('PUBLIC');
    return { others, shared, unknown, complete: logsOk };
  };
  const scopeNote = (complete: boolean) => (complete ? 'nobody else (all grants scanned)' : `none of these ${everyone.length} addresses`);
  const sharedNote = (shared: string[], unknown: string[] = [], who = 'its owner') =>
    (shared.length ? `; shared by ${who} with ${shared.join(', ')} (their choice)` : '') +
    (unknown.length ? `; also held by ${unknown.join(', ')}: without logs it can't be told whether the owner shared it (rerun with CUBRA_LOGS_RPC_URL)` : '');
  const userLevel = (own: boolean, r: { others: string[]; shared: string[]; unknown: string[] }): Level =>
    !own || r.others.length ? 'FAIL' : r.unknown.length ? 'WARN' : r.shared.length ? 'INFO' : 'OK';

  // ------------------------------------------------------------------ 3. per market, from views
  const sealedNames = ['Yes pool', 'No pool', 'Yes bettor counter', 'No bettor counter', 'settlement multiplier'];
  for (const id of ids) {
    const m = await read<any>(markets, marketsAbi, 'getMarket', [id]);
    const state = Number(m.state);
    const scope = `#${id}`;
    const sealed = await read<readonly Hex[]>(markets, marketsAbi, 'sealedHandles', [id]);
    const bettors = [...bettorsOf(id)];
    const stakeOf = new Map<Address, Hex[]>();
    const claimers: Address[] = [];
    for (const b of bettors) {
      const [sy, sn, claimed] = await read<readonly [Hex, Hex, boolean, boolean, boolean]>(markets, marketsAbi, 'positionOf', [id, b]);
      stakeOf.set(b, [sy, sn]);
      if (claimed) claimers.push(b);
    }
    for (const [k, h] of sealed.entries()) {
      if (h === ZERO) continue;
      const { others, complete } = await holders(h, [markets], bettors);
      // L-02: a market created and first bet in the same block shares the pool's zero handle with that bettor's
      // stake, so the bettor is allowed on it. Its value is only their own stake; the next bet moves the pool on.
      const sameAsOwnStake = others.length > 0 && others.every((o) => bettors.some((b) => name(b) === o && stakeOf.get(b)!.includes(h)));
      add(scope, sealedNames[k], others.length === 0 ? 'OK' : sameAsOwnStake ? 'WARN' : 'FAIL', others.length === 0 ? `decryptable by nobody: ${scopeNote(complete)}` : sameAsOwnStake ? `equals ${others.join(', ')}'s own stake handle (same-block edge case, L-02: reveals only their own stake)` : `granted to ${others.join(', ')}`);
    }
    // The sealed "minimum met" bit (H-02): computed by the first settleStep; then only the markets contract and
    // each account that has claimed may decrypt it, and it is never public.
    const minH = await read<Hex>(markets, marketsAbi, 'minimumMetHandle', [id]);
    if (minH === ZERO)
      add(scope, '"minimum met" bit', state === MarketState.Settling || state === MarketState.Settled ? 'FAIL' : 'OK', state === MarketState.Settling || state === MarketState.Settled ? `missing in state ${stateName(state)}` : 'not computed yet (the first settleStep does it)');
    else {
      // A claimer may pass the bit on themselves (their choice, like sharing their own stake): INFO, not FAIL.
      const r = await holders(minH, [markets, ...claimers], bettors, claimers);
      const cannot = [];
      for (const b of claimers) if (!(await isAllowed(minH, b))) cannot.push(short(b));
      add(
        scope,
        '"minimum met" bit',
        r.others.length ? 'FAIL' : r.unknown.length || cannot.length ? 'WARN' : r.shared.length ? 'INFO' : 'OK',
        r.others.length
          ? `also held by ${r.others.join(', ')}`
          : `sealed: the markets contract and ${claimers.length} claimer(s) only, never public${r.complete ? ' (all grants scanned)' : ''}${cannot.length ? `; claimers who can't read it: ${cannot.join(', ')}` : ''}${sharedNote(r.shared, r.unknown, 'a claimer')}`,
      );
    }
    for (const b of bettors) {
      const [sy, sn] = stakeOf.get(b)!;
      const payout = await read<Hex>(markets, marketsAbi, 'payoutOf', [id, b]);
      for (const [what, h] of [['Yes stake', sy], ['No stake', sn], ['payout', payout]] as const) {
        if (h === ZERO) continue;
        const own = await isAllowed(h, b);
        const r = await holders(h, [b, markets, vault], bettors, b);
        add(scope, `${short(b)} ${what}`, userLevel(own, r), `${own ? 'owner can decrypt' : 'OWNER CANNOT DECRYPT'}; ${r.others.length ? `also: ${r.others.join(', ')}` : r.shared.length || r.unknown.length ? 'no other grant found' : scopeNote(r.complete)}${sharedNote(r.shared, r.unknown)}`);
      }
    }
  }

  // ------------------------------------------------------------------ 4. Phase 2 rounds
  // Every slot handle (encrypted profile or destination, and amount) belongs to the vault only: no depositor,
  // profile, destination, relayer or admin may decrypt it, and it is never public. Round sizes are the anonymity
  // sets: a profile's claim hides among its round's deposits, a payout among its round's requests.
  if (!rounds) add('rounds', 'Phase 2 rounds', 'INFO', 'this vault has no rounds (Phase 1 vault)');
  else {
    const pr = await roundParams(publicClient, vault);
    add('rounds', 'round rules', 'INFO', `a round closes at ${pr.maxRoundSize} slots, or once it has ${pr.minRoundSize} and ${pr.roundWindow} s have passed since its first slot; one still open ${pr.stuckTimeout} s after its first slot is stuck, and its slots can be taken back (refundDeposit, cancelWithdrawal)`);
    const near = [...new Set<Address>([...roundWallets, ...roundProfiles, ...destinations, markets, token])];
    for (const r of await allRounds(publicClient, vault)) {
      const hs: Hex[] = [];
      for (let i = 0; i < r.slots; i++) hs.push(...(await read<readonly Hex[]>(vault, vaultAbi, r.kind === 'deposit' ? 'depositSlotHandles' : 'withdrawalSlotHandles', [r.id, BigInt(i)])));
      const bad: string[] = [];
      let complete = logsOk;
      for (const h of hs) {
        if (h === ZERO) continue;
        if (!(await isAllowed(h, vault))) bad.push(`${h.slice(0, 10)}… not held by the vault`);
        const x = await holders(h, [vault], near);
        complete &&= x.complete;
        for (const o of x.others) bad.push(`${h.slice(0, 10)}… ${o === 'PUBLIC' ? 'is PUBLIC' : `held by ${o}`}`);
      }
      const size = `${r.liveSlots} live of ${r.slots} slot(s), ${r.closed ? 'closed' : r.refundable ? 'stuck (slots can be taken back)' : r.closable ? 'open, closable' : 'open'}`;
      const small = r.closed && BigInt(r.liveSlots) < pr.minRoundSize;
      add('rounds', `${roundLabel(r)}: size and slot handles`, bad.length ? 'FAIL' : small ? 'WARN' : 'OK', bad.length ? bad.slice(0, 5).join('; ') + (bad.length > 5 ? `; and ${bad.length - 5} more` : '') : `${size}${small ? ` (below minRoundSize ${pr.minRoundSize})` : ''}; ${hs.filter((h) => h !== ZERO).length} handle(s), the vault's only, never public: ${scopeNote(complete)}`);
    }
    if (logsOk) add('rounds', 'who used the rounds (public anyway, from the vault events)', 'INFO', `${roundWallets.size} depositing wallet(s), ${roundProfiles.size} profile(s), ${destinations.size} payout destination(s)`);
  }

  // Vault balances (never public, in any phase).
  for (const p of participants) {
    const h = await read<Hex>(vault, vaultAbi, 'balanceOf', [p]);
    if (h === ZERO) continue;
    const own = await isAllowed(h, p);
    const r = await holders(h, [p, vault, markets], [], p);
    add('vault', `${short(p)} balance`, userLevel(own, r), `${own ? 'owner can decrypt' : 'OWNER CANNOT DECRYPT'}; ${r.others.length ? `also: ${r.others.join(', ')}` : r.shared.length || r.unknown.length ? 'no other grant found' : scopeNote(r.complete)}${sharedNote(r.shared, r.unknown)}`);
  }

  // ------------------------------------------------------------------ report
  const n = (l: Level) => findings.filter((f) => f.level === l).length;
  const verdict = n('FAIL') ? 'FAILED' : n('PARTIAL') ? 'PARTIAL' : n('WARN') ? 'OK WITH WARNINGS' : 'VERIFIED';
  if (argv.includes('--json')) console.log(JSON.stringify({ network: net.name, chainId: net.chainId, markets, vault, acl: addrs.acl, logs: logsOk, verdict, findings }, null, 2));
  else {
    console.log(`Cubra ACL check on ${net.name} (chain ${net.chainId})`);
    console.log(`  markets ${markets}  vault ${vault}  ACL ${addrs.acl}`);
    console.log(`  logs: ${logsOk ? `yes, from block ${fromBlock}` : `no (${logsWhy})`}; ${participants.size} participant(s) found${extra.length ? `, ${extra.length} given with --accounts` : ''}\n`);
    let last = '';
    for (const f of findings) {
      if (f.scope !== last && f.scope.startsWith('#')) {
        const m = await read<any>(markets, marketsAbi, 'getMarket', [BigInt(f.scope.slice(1))]);
        console.log(`${f.scope} ${stateName(Number(m.state))}  ${m.question}`);
      }
      last = f.scope;
      console.log(`  ${f.level.padEnd(7)} ${f.scope.startsWith('#') ? '' : `[${f.scope}] `}${f.what}: ${f.detail}`);
    }
    if (!logsOk) console.log(`\n  Checked against these ${everyone.length} addresses only: ${everyone.map(name).join(', ')}`);
    console.log(`\n${verdict}: ${n('OK')} OK, ${n('FAIL')} FAIL, ${n('WARN')} WARN, ${n('PARTIAL')} PARTIAL across ${ids.length} market(s) and ${participants.size} participant(s)`);
  }
  process.exit(n('FAIL') ? 1 : n('PARTIAL') || (argv.includes('--strict') && n('WARN')) ? 2 : 0);
}

main().catch((e) => {
  console.error(`verify:acl: ${reason(e)}`);
  process.exit(1);
});
