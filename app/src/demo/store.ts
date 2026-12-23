/**
 * Demo data: an in-browser stand-in for the contracts, clearly labelled in the UI.
 * It keeps the same rules as the real thing (sealed handles, decrypt only your own values, failed bets become 0)
 * so every screen can be designed and reviewed before contracts/exports exists. Nothing here touches a chain.
 */
import { getAddress, keccak256, toHex, zeroAddress, zeroHash, type Address, type Hex } from 'viem';
import type {
  Clear,
  CubraActions,
  CubraReads,
  Deadlines,
  Market,
  OnStage,
  Params,
  Position,
  SealedHandles,
  VoidReason,
} from '../data/types';
import { ALREADY_PAID, MarketKind, MarketState } from '../data/types';

export const DEMO_ACCOUNT: Address = getAddress('0x5ea1ed0000000000000000000000000000c0b4a7');
export const DEMO_ORACLE: Address = getAddress('0x0ac1e00000000000000000000000000000000097');
export const DEMO_MARKETS: Address = getAddress('0xc0b4a00000000000000000000000000000000001');
export const DEMO_VAULT: Address = getAddress('0xc0b4a00000000000000000000000000000000002');
export const DEMO_CUSDC: Address = getAddress('0xc0b4a00000000000000000000000000000000003');
export const DEMO_USDC: Address = getAddress('0xc0b4a00000000000000000000000000000000004');

const U = 1_000_000n;
const DAY = 86400;
const H = 3600;

interface DemoPosition {
  stakeYes: Hex;
  stakeNo: Hex;
  claimed: boolean;
  publicYes: boolean;
  publicNo: boolean;
  payout: Hex;
}

interface State {
  version: number;
  seq: number;
  markets: Market[];
  /** "The KMS": handle -> clear value. The UI only reads it through decrypt(). */
  kms: Record<Hex, string>;
  usdc: string;
  cusdc: Hex;
  vault: Hex;
  positions: Record<string, DemoPosition>;
  mine: string[];
  permit: boolean;
  /**
   * The sealed "minimum met" bit per market, made at the first settlement step (H-02). Decryptable only by an
   * account that has claimed in that market; never public.
   */
  met: Record<string, Hex>;
  /** Which timeout cancelled a market (the chain tells this from public events and views). */
  voids: Record<string, VoidReason>;
  /** When the outcome became final, for the settlement timeout (the contract keeps resolvedAt). */
  resolvedAt: Record<string, number>;
}

const KEY = 'cubra.demo.v6';

function newHandle(s: State, value: Clear): Hex {
  s.seq += 1;
  const h = keccak256(toHex(`cubra-demo-${s.seq}-${Math.random()}`));
  s.kms[h] = typeof value === 'boolean' ? (value ? 'true' : 'false') : value.toString();
  return h;
}

function clearOf(s: State, h: Hex): Clear {
  if (h === zeroHash) return 0n;
  const v = s.kms[h];
  if (v === 'true') return true;
  if (v === 'false') return false;
  return BigInt(v ?? '0');
}

function seed(): State {
  const now = Math.floor(Date.now() / 1000);
  const s: State = {
    version: 6,
    seq: 0,
    markets: [],
    kms: {},
    usdc: (2_500n * U).toString(),
    cusdc: zeroHash,
    vault: zeroHash,
    positions: {},
    mine: [],
    permit: false,
    met: {},
    voids: {},
    resolvedAt: {},
  };
  s.cusdc = newHandle(s, 640n * U);
  s.vault = newHandle(s, 1_250n * U);

  const creatorA = getAddress('0x7a11ce00000000000000000000000000000000a1');
  const creatorB = getAddress('0xb0b0000000000000000000000000000000000b0b');
  type Seed = [kind: MarketKind, state: MarketState, q: string, cat: string, res: string, close: number, extra?: Partial<Market>];
  const d = (t: number) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(t * 1000));
  const t = {
    bnb: now + 10 * DAY + 5 * H,
    fed: now + 38 * DAY,
    ars: now + 11 * DAY,
    ship: now + 6 * H + 20 * 60,
    film: now + 41 * DAY,
    warm: now + 52 * DAY,
    btc: now + 40 * DAY,
    g20: now + 24 * DAY,
    eth: now - 1 * DAY,
    jobs: now - 4 * DAY,
    game: now - 3 * DAY,
    chess: now - 6 * DAY,
  };
  const seeds: Seed[] = [
    [MarketKind.Imported, MarketState.Open, `Will BNB close above $900 on ${d(t.bnb)}?`, 'Crypto', `BNB/USDT daily close on a major exchange, ${d(t.bnb)} (UTC)`, t.bnb],
    [MarketKind.Imported, MarketState.Open, 'Will the Fed cut rates at its next meeting?', 'Economy', 'The FOMC statement published after the meeting', t.fed],
    [MarketKind.Imported, MarketState.Open, `Will Arsenal top the Premier League table on ${d(t.ars)}?`, 'Sports', `Official league table at 00:00 UTC, ${d(t.ars)}`, t.ars],
    [MarketKind.Imported, MarketState.Open, `Will Starship reach orbit before ${d(t.ship)}?`, 'Science', 'Launch provider’s mission update', t.ship],
    [MarketKind.Imported, MarketState.Open, 'Will a film gross over $1bn worldwide this season?', 'Culture', `Box office tracker totals on ${d(t.film)}`, t.film],
    [MarketKind.Imported, MarketState.Open, 'Will next month be the warmest on record for that month?', 'Weather', 'Monthly global temperature report', t.warm],
    [MarketKind.Imported, MarketState.Open, `Will BTC trade above $120,000 before ${d(t.btc)}?`, 'Crypto', 'Spot price on a major exchange, any time before close (UTC)', t.btc],
    [MarketKind.Imported, MarketState.Open, `Will the next G20 summit date be announced by ${d(t.g20)}?`, 'Politics', 'Official G20 presidency announcement', t.g20],
    [MarketKind.Imported, MarketState.AwaitingOutcome, `Will ETH close above $4,000 on ${d(t.eth)}?`, 'Crypto', `ETH/USDT daily close on a major exchange, ${d(t.eth)} (UTC)`, t.eth],
    [MarketKind.Imported, MarketState.Settling, 'Will the latest jobs report beat expectations?', 'Economy', 'Official release vs consensus estimate', t.jobs, { outcome: true, settleDone: 41, settleTotal: 64 }],
    [MarketKind.Imported, MarketState.Settled, `Will the Lakers beat the Celtics on ${d(t.game)}?`, 'Sports', 'Final score, official league site', t.game, { outcome: true, settleDone: 64, settleTotal: 64 }],
    // Settled below the minimum (H-02): it looks like any settled market; each claim pays back the exact stake, and
    // only a bettor who has claimed can decrypt that it was a refund.
    [MarketKind.Imported, MarketState.Settled, 'Will a new chess world champion be crowned this year?', 'Culture', 'FIDE announcement', t.chess, { outcome: false, settleDone: 64, settleTotal: 64 }],
    [MarketKind.Community, MarketState.Open, 'Will the BNB privacy hackathon get over 200 submissions?', 'Tech', 'Count shown on the hackathon page at the deadline, 15 Jan 23:59 UTC', now + 25 * DAY, { creator: creatorA }],
    [MarketKind.Community, MarketState.Open, 'Will it snow in London on New Year’s Day?', 'Weather', 'Met Office daily summary for 1 Jan', now + 10 * DAY + 2 * H, { creator: creatorB }],
    [MarketKind.Community, MarketState.Open, 'Will a Zama-powered app pass 10,000 users by March?', 'Tech', 'Public user count from the app’s own dashboard, 1 Mar', now + 70 * DAY, { creator: creatorA }],
    [MarketKind.Community, MarketState.Proposed, 'Will the Cubra demo video be under 3 minutes?', 'Tech', 'Length of the video in the final submission', now - 2 * DAY, { creator: DEMO_ACCOUNT, outcome: true, proposedAt: now - 5 * H }],
    [MarketKind.Community, MarketState.Challenged, 'Will the city marathon record fall this year?', 'Sports', 'Official race results', now - 5 * DAY, { creator: creatorB, outcome: false, proposedAt: now - 2 * DAY }],
    // Settlement stalled after the outcome and the settlement timeout passed: cancelled, exact refunds.
    [MarketKind.Imported, MarketState.Voided, 'Will the comet be visible to the naked eye this month?', 'Science', 'Observatory bulletin at month end', now - 45 * DAY, { createdAt: now - 60 * DAY, outcome: true, settleDone: 27, settleTotal: 64 }],
  ];
  // Imported markets mirror public Predict.fun markets. These demo ones are illustrative, so their source link goes
  // to predict.fun itself rather than to a market page that may not exist.
  const PREDICT = 'https://predict.fun';
  seeds.forEach(([kind, state, question, category, resolution, closeTime, extra], i) => {
    s.markets.push({
      id: BigInt(i),
      kind,
      state,
      question,
      category,
      resolution: kind === MarketKind.Imported ? `${resolution}. Source: ${PREDICT}` : resolution,
      creator: kind === MarketKind.Imported ? DEMO_ORACLE : creatorA,
      createdAt: Math.min(now - 9 * DAY, closeTime - DAY),
      closeTime,
      proposedAt: 0,
      outcome: false,
      settleDone: 0,
      settleTotal: 64,
      ...extra,
    });
  });

  const pos = (id: number, yes: bigint, no: bigint, opts: Partial<DemoPosition> = {}) => {
    s.positions[`${id}`] = {
      stakeYes: newHandle(s, yes),
      stakeNo: newHandle(s, no),
      claimed: false,
      publicYes: false,
      publicNo: false,
      payout: zeroHash,
      ...opts,
    };
    s.mine.push(`${id}`);
  };
  pos(0, 250n * U, 0n);
  pos(2, 0n, 80n * U, { publicNo: true });
  pos(9, 120n * U, 0n);
  pos(10, 300n * U, 0n);
  // Below the minimum: the keeper already claimed for the demo wallet (claimFor), paying back the exact stake.
  pos(11, 0n, 45n * U, { claimed: true, payout: newHandle(s, 45n * U) });
  // The keeper already claimed this refund for the demo wallet (claimFor): ready to reveal, nothing to do.
  pos(17, 60n * U, 0n, { claimed: true, payout: newHandle(s, 60n * U) });
  s.met['9'] = newHandle(s, true);
  s.met['10'] = newHandle(s, true);
  s.met['11'] = newHandle(s, false);
  s.met['17'] = newHandle(s, true);
  s.voids['17'] = 'settlement';
  s.resolvedAt['11'] = t.chess + 2 * H;
  s.resolvedAt['9'] = t.jobs + 2 * H;
  s.resolvedAt['10'] = t.game + 2 * H;
  s.resolvedAt['17'] = now - 44 * DAY + 2 * H;
  return s;
}

let state: State = load();
const listeners = new Set<() => void>();

function load(): State {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw, (_k, v) => (typeof v === 'string' && /^__big:/.test(v) ? BigInt(v.slice(6)) : v)) as State;
      if (parsed.version === 6) return parsed;
    }
  } catch {
    /* fresh seed */
  }
  return seed();
}

function save() {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(state, (_k, v) => (typeof v === 'bigint' ? `__big:${v}` : v)));
  } catch {
    /* private mode */
  }
  for (const l of listeners) l();
}

export function resetDemo() {
  state = seed();
  save();
}

export function onDemoChange(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fakeTx = (): Hex => keccak256(toHex(`tx-${Math.random()}`));

async function tx(on: OnStage, ms = 900) {
  on('wallet');
  await wait(650);
  const hash = fakeTx();
  on('confirming', { txHash: hash });
  await wait(ms);
}

function market(id: bigint): Market {
  const m = state.markets.find((x) => x.id === id);
  if (!m) throw new Error('Unknown market');
  return m;
}

const nowS = () => Math.floor(Date.now() / 1000);

/** Like the contract (H-02): close needs no transaction; from closeTime an Open market reports AwaitingOutcome. */
function view(m: Market): Market {
  return m.state === MarketState.Open && nowS() >= m.closeTime ? { ...m, state: MarketState.AwaitingOutcome } : { ...m };
}

/** Like the contract: resolve and propose revert CubraBettingStillOpen before close. */
function afterClose(id: bigint) {
  if (nowS() < market(id).closeTime) throw new Error('The contract refused it: betting is still open. Nothing was taken.');
}

/** The demo account may decrypt a market's "minimum met" bit only once it has claimed there. */
function metAllowed(handle: Hex): boolean {
  const k = Object.keys(state.met).find((id) => state.met[id] === handle);
  return k === undefined || Boolean(state.positions[k]?.claimed);
}

function addSealed(h: Hex, delta: bigint): Hex {
  return newHandle(state, (clearOf(state, h) as bigint) + delta);
}

export const demoParams: Params = {
  oracle: DEMO_ACCOUNT, // the demo wallet plays the oracle too
  admin: DEMO_ACCOUNT, // the demo wallet plays the team, so Team tools can be reviewed
  bondToken: DEMO_USDC,
  creatorBond: 10n * U,
  challengeBond: 10n * U,
  challengeWindow: DAY,
  creatorDeadline: 2 * DAY,
  feeBps: 0,
  minBettors: 3,
  minStake: U,
  settleStepsPerTx: 13,
  resolutionTimeout: 30 * DAY,
  settlementTimeout: 30 * DAY,
};

export const demoReads: CubraReads = {
  async markets() {
    return state.markets.map(view);
  },
  async market(id) {
    const m = state.markets.find((x) => x.id === id);
    return m && view(m);
  },
  async marketsOf() {
    return state.mine.map((k) => BigInt(k));
  },
  async position(id): Promise<Position> {
    const p = state.positions[`${id}`];
    if (!p) return { stakeYes: zeroHash, stakeNo: zeroHash, claimed: false, publicYes: false, publicNo: false };
    return { stakeYes: p.stakeYes, stakeNo: p.stakeNo, claimed: p.claimed, publicYes: p.publicYes, publicNo: p.publicNo };
  },
  async payout(id) {
    return { handle: state.positions[`${id}`]?.payout ?? zeroHash, contract: DEMO_MARKETS };
  },
  async vaultBalance() {
    return { handle: state.vault, contract: DEMO_VAULT };
  },
  async cusdcBalance() {
    return { handle: state.cusdc, contract: DEMO_CUSDC };
  },
  async usdcBalance() {
    return BigInt(state.usdc);
  },
  async params() {
    return demoParams;
  },
  async minimumMetHandle(id) {
    return state.met[`${id}`] ?? zeroHash;
  },
  async deadlines(id): Promise<Deadlines> {
    // Like the contract (H-02): a community creator's deadline counts from close, known from creation, and the
    // resolution timeout runs from close too. voidableAfter follows the state, 0 outside the four that can time out.
    const m = view(market(id));
    const resolvedAt = state.resolvedAt[`${id}`] ?? m.closeTime + DAY;
    const s = m.state;
    return {
      proposeBy: m.kind === MarketKind.Community ? m.closeTime + demoParams.creatorDeadline : 0,
      challengeUntil: m.proposedAt ? m.proposedAt + demoParams.challengeWindow : 0,
      voidableAfter:
        s === MarketState.AwaitingOutcome || s === MarketState.Challenged
          ? m.closeTime + demoParams.resolutionTimeout
          : s === MarketState.Resolved || s === MarketState.Settling
            ? resolvedAt + demoParams.settlementTimeout
            : 0,
    };
  },
  async sealedHandles(id): Promise<SealedHandles> {
    const h = (k: string) => keccak256(toHex(`sealed-${id}-${k}`));
    return { poolYes: h('poolYes'), poolNo: h('poolNo'), qualYes: h('qualYes'), qualNo: h('qualNo'), multiplier: h('q') };
  },
  async isAllowed(handle, account) {
    // Simulated ACL, shaped like the contracts': the markets contract may compute on every handle it holds; the
    // demo account may decrypt only its own values; nobody else may decrypt anything.
    if (account === DEMO_MARKETS) return true;
    return account === DEMO_ACCOUNT && handle in state.kms && metAllowed(handle);
  },
  async isPublic() {
    // Like the contracts (H-02): no value is ever made publicly decryptable.
    return false;
  },
  async bettorCount() {
    // Demo markets have no real bettors to count, and the app never invents counts.
    return null;
  },
  async voidReason(m) {
    return state.voids[`${m.id}`] ?? null;
  },
  async vaultBinding() {
    // Simulated, shaped like the bound contracts: one markets contract, no owner.
    return { markets: DEMO_MARKETS, owner: zeroAddress, pendingOwner: zeroAddress, marketsVault: DEMO_VAULT };
  },
  async publicGrants() {
    // Simulated, like the contracts: they never make a value publicly decryptable.
    return { count: 0, fromBlock: 0n };
  },
};

export const demoActions: CubraActions = {
  async resetPrivate() {
    state.permit = false;
    save();
  },
  async mintUsdc(amount, on) {
    await tx(on);
    state.usdc = (BigInt(state.usdc) + amount).toString();
    save();
    on('done');
  },
  async shield(amount, on) {
    if (amount > BigInt(state.usdc)) throw new Error('Not enough USDC in your wallet.');
    on('approve');
    await tx(on, 600);
    await tx(on);
    state.usdc = (BigInt(state.usdc) - amount).toString();
    state.cusdc = addSealed(state.cusdc, amount);
    save();
    on('done');
  },
  async deposit(amount, on) {
    on('encrypting');
    await wait(1100);
    await tx(on);
    // Like the contract: a deposit larger than the balance moves an encrypted 0.
    const bal = clearOf(state, state.cusdc) as bigint;
    const moved = amount <= bal ? amount : 0n;
    state.cusdc = addSealed(state.cusdc, -moved);
    state.vault = addSealed(state.vault, moved);
    save();
    on('done');
  },
  async withdraw(amount, on) {
    on('encrypting');
    await wait(1000);
    await tx(on);
    const bal = clearOf(state, state.vault) as bigint;
    const moved = amount <= bal ? amount : 0n;
    state.vault = addSealed(state.vault, -moved);
    state.cusdc = addSealed(state.cusdc, moved);
    save();
    on('done');
  },
  async unshield(amount, on) {
    on('encrypting');
    await wait(900);
    await tx(on);
    on('proof');
    await wait(900);
    on('finalizing', { txHash: fakeTx() });
    await wait(900);
    const bal = clearOf(state, state.cusdc) as bigint;
    const moved = amount <= bal ? amount : 0n;
    state.cusdc = addSealed(state.cusdc, -moved);
    state.usdc = (BigInt(state.usdc) + moved).toString();
    save();
    on('done');
  },
  async bet(id, isYes, amount, hideSide, on) {
    const m = market(id);
    if (view(m).state !== MarketState.Open) throw new Error('Betting is closed for this market.');
    on('encrypting');
    await wait(1300);
    await tx(on, 1100);
    const bal = clearOf(state, state.vault) as bigint;
    const amt = amount <= bal ? amount : 0n; // encrypted 0 when short, same path
    state.vault = addSealed(state.vault, -amt);
    const k = `${id}`;
    const p = state.positions[k] ?? {
      stakeYes: newHandle(state, 0n),
      stakeNo: newHandle(state, 0n),
      claimed: false,
      publicYes: false,
      publicNo: false,
      payout: zeroHash,
    };
    if (isYes) p.stakeYes = addSealed(p.stakeYes, amt);
    else p.stakeNo = addSealed(p.stakeNo, amt);
    if (!hideSide) {
      if (isYes) p.publicYes = true;
      else p.publicNo = true;
    }
    state.positions[k] = p;
    if (!state.mine.includes(k)) state.mine.push(k);
    save();
    on('done');
  },
  async claim(id, on) {
    const m = market(id);
    const p = state.positions[`${id}`];
    if (!p) throw new Error('Nothing to claim.');
    if (p.claimed) {
      // Like the chain: the keeper may have claimed it already; read first, send nothing.
      on('done', { note: ALREADY_PAID });
      return;
    }
    await tx(on, 1200);
    let payout: bigint;
    if (m.state === MarketState.Voided) payout = (clearOf(state, p.stakeYes) as bigint) + (clearOf(state, p.stakeNo) as bigint);
    else if (m.state === MarketState.Settled) {
      // Like the contract: select(met, winnings, stakeYes + stakeNo), with the same steps either way.
      const met = clearOf(state, state.met[`${id}`] ?? zeroHash) === true;
      const win = (clearOf(state, m.outcome ? p.stakeYes : p.stakeNo) as bigint) || 0n;
      const stake = (clearOf(state, p.stakeYes) as bigint) + (clearOf(state, p.stakeNo) as bigint);
      payout = met ? (win * 1_734_000n) / 1_000_000n : stake; // demo multiplier, never shown
    } else throw new Error('Claims open once the market is settled or voided.');
    p.claimed = true;
    p.payout = newHandle(state, payout);
    state.vault = addSealed(state.vault, payout);
    save();
    on('done');
  },
  async createCommunity(question, category, closeTime, resolution, on) {
    if (BigInt(state.usdc) < demoParams.creatorBond) throw new Error('You need 10 USDC in your wallet for the bond.');
    on('approve');
    await tx(on, 600);
    await tx(on);
    state.usdc = (BigInt(state.usdc) - demoParams.creatorBond).toString();
    state.markets.push({
      id: BigInt(state.markets.length),
      kind: MarketKind.Community,
      state: MarketState.Open,
      question,
      category,
      resolution,
      creator: DEMO_ACCOUNT,
      createdAt: Math.floor(Date.now() / 1000),
      closeTime,
      proposedAt: 0,
      outcome: false,
      settleDone: 0,
      settleTotal: 64,
    });
    save();
    on('done');
  },
  async createImported(question, category, closeTime, resolution, on) {
    await tx(on);
    state.markets.push({
      id: BigInt(state.markets.length),
      kind: MarketKind.Imported,
      state: MarketState.Open,
      question,
      category,
      resolution,
      creator: DEMO_ORACLE,
      createdAt: Math.floor(Date.now() / 1000),
      closeTime,
      proposedAt: 0,
      outcome: false,
      settleDone: 0,
      settleTotal: 64,
    });
    save();
    on('done');
  },
  async proposeOutcome(id, outcome, on) {
    afterClose(id);
    await tx(on);
    Object.assign(market(id), { state: MarketState.Proposed, outcome, proposedAt: Math.floor(Date.now() / 1000) });
    save();
    on('done');
  },
  async challenge(id, on) {
    on('approve');
    await tx(on, 600);
    await tx(on);
    state.usdc = (BigInt(state.usdc) - demoParams.challengeBond).toString();
    market(id).state = MarketState.Challenged;
    save();
    on('done');
  },
  async finalize(id, on) {
    const m = market(id);
    const d = await demoReads.deadlines(id);
    const now = nowS();
    m.state = view(m).state;
    if (m.state === MarketState.Proposed) {
      if (now < d.challengeUntil) throw new Error('The contract refused it: the challenge window is still open. Nothing was taken.');
    } else if (!d.voidableAfter || now < d.voidableAfter) throw new Error('The contract refused it: too early. Nothing was taken.');
    await tx(on);
    if (m.state === MarketState.Proposed) {
      m.state = MarketState.Resolved;
      state.resolvedAt[`${id}`] = now;
    } else {
      state.voids[`${id}`] = m.state === MarketState.Resolved || m.state === MarketState.Settling ? 'settlement' : 'resolution';
      m.state = MarketState.Voided;
    }
    save();
    on('done');
  },
  async decideChallenge(id, outcome, on) {
    await tx(on);
    Object.assign(market(id), { state: MarketState.Resolved, outcome });
    state.resolvedAt[`${id}`] = Math.floor(Date.now() / 1000);
    save();
    on('done');
  },
  async resolve(id, outcome, on) {
    afterClose(id);
    await tx(on);
    Object.assign(market(id), { state: MarketState.Resolved, outcome });
    state.resolvedAt[`${id}`] = Math.floor(Date.now() / 1000);
    save();
    on('done');
  },
  async resolveOverdue(id, outcome, on) {
    afterClose(id);
    await tx(on);
    Object.assign(market(id), { state: MarketState.Resolved, outcome });
    state.resolvedAt[`${id}`] = Math.floor(Date.now() / 1000);
    save();
    on('done');
  },
  async settleStep(id, maxSteps, on) {
    await tx(on, 1400);
    const m = market(id);
    // The first step computes the sealed "minimum met" bit. Demo markets stand in for big ones: met.
    if (m.settleDone === 0 && !state.met[`${id}`]) state.met[`${id}`] = newHandle(state, true);
    m.settleDone = Math.min(m.settleTotal, m.settleDone + Math.min(maxSteps, demoParams.settleStepsPerTx));
    m.state = m.settleDone >= m.settleTotal ? MarketState.Settled : MarketState.Settling;
    save();
    on('done');
  },
  async decrypt(items, on) {
    if (!state.permit) {
      on('permit');
      await wait(1100);
      state.permit = true;
      save();
    }
    on('decrypting');
    await wait(800);
    const out: Record<Hex, Clear> = {};
    for (const i of items) {
      if ((!(i.handle in state.kms) || !metAllowed(i.handle)) && i.handle !== zeroHash) throw new Error('Not allowed: this value is not yours to decrypt.');
      out[i.handle] = clearOf(state, i.handle);
    }
    on('done');
    return out;
  },
};
