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
  RoundInfo,
  RoundReads,
  RoundRules,
  SealedHandles,
  VoidReason,
} from '../data/types';
import { ALREADY_PAID, MarketKind, MarketState } from '../data/types';
import { PHASE2, PROFILE_LOCKED } from '../config/phase';
import { profileState } from '../profile/store';
import { CURATED } from './curated';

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
  /** Phase 2: the simulated vault v2 rounds. Other wallets' slots are counts only; this browser's carry amounts. */
  dRounds: DemoRound[];
  wRounds: DemoRound[];
  /** Phase 2: what payouts sent to addresses other than the demo wallet (one-time addresses). */
  elsewhere: Record<string, { cusdc: string; usdc: string }>;
}

interface DemoSlot {
  index: number;
  /** The profile (deposit) or destination (withdrawal), encrypted on the real vault. */
  who: Address;
  amount: string;
  /** Who filed the slot (the wallet for deposits, the profile for withdrawals), public on the real vault. */
  from?: Address;
  /** Taken back after the round got stuck (refundDeposit / cancelWithdrawal). */
  back?: boolean;
}

interface DemoRound {
  slots: number;
  openedAt: number;
  closed: boolean;
  toUSDC: boolean;
  mine: DemoSlot[];
  /** Profiles that claimed (deposit rounds) or destinations paid (withdrawal rounds). Public on the real vault. */
  done: string[];
  /** Stuck and left behind: takes no new slots, never closes (vault round 2). */
  left?: boolean;
}

const KEY = 'cubra.demo.v7';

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
    version: 8,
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
    dRounds: [],
    wRounds: [],
    elsewhere: {},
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
  // Imported markets: the curated Polymarket markets (src/demo/curated.ts, from services/markets/curated.json), open,
  // with their own close times while those are still ahead; past ones move a few days out so the demo stays usable.
  const curatedSeed = (c: (typeof CURATED)[number], k: number): Seed => [
    MarketKind.Imported,
    MarketState.Open,
    c.question,
    c.category,
    c.sourceRef,
    c.closeTime > now + 6 * H ? c.closeTime : now + (k + 2) * DAY + 5 * H,
  ];
  const seeds: Seed[] = [
    ...CURATED.slice(0, 8).map(curatedSeed),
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
  // Imported markets mirror public Polymarket markets. The sample ones (past states) are illustrative, so their source
  // link goes to polymarket.com itself rather than to a market page that does not exist.
  const POLYMARKET = 'https://polymarket.com';
  seeds.forEach(([kind, state, question, category, resolution, closeTime, extra], i) => {
    s.markets.push({
      id: BigInt(i),
      kind,
      state,
      question,
      category,
      resolution: kind === MarketKind.Imported && !/Source:\s*https?:/i.test(resolution) ? `${resolution}. Source: ${POLYMARKET}` : resolution,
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
  // Phase 2 rounds (simulated other wallets). Deposit round #12 and withdrawal round #7 are open and have run past
  // the window, so one more slot makes them closable.
  const r = (slots: number, openedAt: number, closed: boolean, toUSDC = false): DemoRound => ({ slots, openedAt, closed, toUSDC, mine: [], done: [] });
  [6, 9, 5, 11, 7, 8, 4, 12, 6, 9, 7, 14].forEach((n, i) => s.dRounds.push(r(n, now - (13 - i) * 5 * H, true)));
  s.dRounds.push(r(2, now - 70 * 60, false));
  [5, 3, 8, 4, 6, 3, 9].forEach((n, i) => s.wRounds.push(r(n, now - (8 - i) * 7 * H, true, i % 3 === 1)));
  s.wRounds.push(r(4, now - 75 * 60, false, false));
  s.wRounds.push(r(1, now - 10 * 60, false, true));
  return s;
}

let state: State = load();
const listeners = new Set<() => void>();

function load(): State {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw, (_k, v) => (typeof v === 'string' && /^__big:/.test(v) ? BigInt(v.slice(6)) : v)) as State;
      if (parsed.version === 8) return parsed;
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

/**
 * The bulk Polymarket import, loaded once, on first use. It is not in the saved state (there are hundreds): a market
 * is copied there when it is first opened, so what you do in it is kept.
 */
let imported: Market[] = [];
const importedReady = import('./imported.json').then(({ default: d }) => {
  const createdAt = Math.floor(Date.parse(d.generatedAt) / 1000);
  imported = (d.markets as [string, string, number, number, string, string, string, string][]).map(([id, question, cat, closeTime, rule, slug, image, event]) => ({
    id: BigInt(id),
    kind: MarketKind.Imported,
    state: MarketState.Open,
    question,
    image: image ? `/markets/${image}.webp` : undefined,
    event: event || undefined,
    category: d.categories[cat],
    resolution: `${rule}. Source: https://polymarket.com/event/${slug}`,
    creator: DEMO_ORACLE,
    createdAt,
    closeTime,
    proposedAt: 0,
    outcome: false,
    settleDone: 0,
    settleTotal: 64,
  }));
}, () => undefined);

function market(id: bigint): Market {
  const m = state.markets.find((x) => x.id === id);
  if (m) return m;
  const i = imported.find((x) => x.id === id);
  if (!i) throw new Error('Unknown market');
  const own = { ...i };
  state.markets.push(own);
  return own;
}

/** Ids for markets made here count up from the seeded ones; imported markets keep Polymarket's much larger ids. */
const nextId = () => BigInt(state.markets.filter((m) => m.creator !== DEMO_ORACLE || m.id < 1000n).length);

/** Every market: the saved ones, then imported ones still open that were never opened here. */
function allMarkets(): Market[] {
  const have = new Set(state.markets.map((m) => m.id));
  return [...state.markets, ...imported.filter((m) => m.closeTime > nowS() && !have.has(m.id))];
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
    await importedReady;
    return allMarkets().map(view);
  },
  async market(id) {
    await importedReady;
    const m = state.markets.find((x) => x.id === id) ?? imported.find((x) => x.id === id);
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
    if (account === DEMO_MARKETS || account === DEMO_VAULT) return true;
    if (!(handle in state.kms) || !metAllowed(handle)) return false;
    if (!PHASE2) return account === DEMO_ACCOUNT;
    // Phase 2: the wallet holds only its cUSDC; the open profile holds the bets, payouts and the Cubra balance.
    // Round slots are synthetic handles outside the demo KMS: the vault's alone.
    const p = profileState();
    const isProfile = p.status === 'open' && p.address !== undefined && sameAddr(p.address, account);
    return handle === state.cusdc ? account === DEMO_ACCOUNT : isProfile;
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

// ---------------------------------------------------------------- Phase 2: simulated vault v2 rounds

export const demoRoundRules: RoundRules = { min: 3, max: 40, window: H, stuck: 24 * H };

function roundInfo(r: DemoRound | undefined, id: number): RoundInfo {
  if (!r) return { id: BigInt(id), slots: 0, live: 0, openedAt: 0, closed: false, closable: false, toUSDC: false, refundable: false };
  // Like vault round 2: only live slots (not taken back) count toward closing.
  const live = r.slots - r.mine.filter((x) => x.back).length;
  const refundable = !r.closed && r.slots > 0 && nowS() >= r.openedAt + demoRoundRules.stuck;
  const closable = !r.closed && !r.left && live >= demoRoundRules.min && nowS() >= r.openedAt + demoRoundRules.window;
  return { id: BigInt(id), slots: r.slots, live, openedAt: r.openedAt, closed: r.closed, closable, toUSDC: r.toUSDC, refundable };
}
const openIndex = (rs: DemoRound[], toUSDC?: boolean) => rs.findIndex((r) => !r.closed && !r.left && (toUSDC === undefined || r.toUSDC === toUSDC));
const slotHandle = (kind: string, id: bigint, i: number, part: string) => keccak256(toHex(`slot-${kind}-${id}-${i}-${part}`));

function joinRound(rs: DemoRound[], toUSDC: boolean, slot: Omit<DemoSlot, 'index'>): bigint {
  let i = openIndex(rs, rs === state.wRounds ? toUSDC : undefined);
  // Vault round 2: a stuck open round takes no new slots. Closed first if it can close, else left behind.
  if (i >= 0 && roundInfo(rs[i], i).refundable) {
    if (roundInfo(rs[i], i).closable) rs[i].closed = true;
    else rs[i].left = true;
    i = -1;
  }
  if (i < 0) {
    rs.push({ slots: 0, openedAt: nowS(), closed: false, toUSDC, mine: [], done: [] });
    i = rs.length - 1;
  }
  const r = rs[i];
  r.mine.push({ ...slot, index: r.slots });
  r.slots += 1;
  if (r.slots >= (demoRoundRules.max ?? Infinity)) r.closed = true;
  return BigInt(i);
}

function closeRound(rs: DemoRound[], toUSDC?: boolean) {
  const i = openIndex(rs, toUSDC);
  if (i < 0 || !roundInfo(rs[i], i).closable) throw new Error('The contract refused it: this round can’t close yet. Nothing was sent.');
  rs[i].closed = true;
}

const sameAddr = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function needProfile(): Address {
  const p = profileState();
  if (p.status !== 'open' || !p.address) throw new Error(PROFILE_LOCKED);
  return p.address;
}

/** Like the vault's claim: every slot is checked against the caller on encrypted data; matches are credited and zeroed. */
function claimInto(me: Address, r: DemoRound) {
  let sum = 0n;
  for (const slot of r.mine)
    if (sameAddr(slot.who, me)) {
      sum += BigInt(slot.amount);
      slot.amount = '0';
    }
  state.vault = addSealed(state.vault, sum);
  if (!r.done.some((x) => sameAddr(x, me))) r.done.push(me);
}

/** The profile signs in the browser and sends its own transaction (no wallet prompt). */
async function profileTx(on: OnStage, ms = 900) {
  on('signing');
  await wait(450);
  on('confirming', { txHash: fakeTx() });
  await wait(ms);
}

export const demoRoundReads: RoundReads = {
  async rules() {
    return demoRoundRules;
  },
  async openDepositRound() {
    const i = openIndex(state.dRounds);
    // A stuck open round takes no new slots: the next deposit opens a fresh round.
    return i < 0 || roundInfo(state.dRounds[i], i).refundable ? roundInfo(undefined, state.dRounds.length) : roundInfo(state.dRounds[i], i);
  },
  async depositRound(id) {
    return roundInfo(state.dRounds[Number(id)], Number(id));
  },
  async openWithdrawalRound(toUSDC) {
    const i = openIndex(state.wRounds, toUSDC);
    return i < 0 ? { ...roundInfo(undefined, state.wRounds.length), toUSDC } : roundInfo(state.wRounds[i], i);
  },
  async withdrawalRound(id) {
    return roundInfo(state.wRounds[Number(id)], Number(id));
  },
  async counts() {
    return { deposit: BigInt(state.dRounds.length), withdrawal: BigInt(state.wRounds.length) };
  },
  async hasClaimedDepositRound(id, profile) {
    return (state.dRounds[Number(id)]?.done ?? []).some((x) => sameAddr(x, profile));
  },
  async hasBeenPaidOut(id, destination) {
    return (state.wRounds[Number(id)]?.done ?? []).some((x) => sameAddr(x, destination));
  },
  async depositSlotOf(id, wallet) {
    const s = state.dRounds[Number(id)]?.mine.find((x) => x.from && sameAddr(x.from, wallet));
    return { has: Boolean(s), back: Boolean(s?.back) };
  },
  async withdrawalSlotOf(id, profile) {
    const s = state.wRounds[Number(id)]?.mine.find((x) => x.from && sameAddr(x.from, profile));
    return { has: Boolean(s), back: Boolean(s?.back) };
  },
  async unwrapPending() {
    // The demo finishes a USDC payout's unwrap in the same step.
    return false;
  },
  async depositSlot(id, index) {
    return { who: slotHandle('d', id, index, 'profile'), amount: slotHandle('d', id, index, 'amount') };
  },
  async withdrawalSlot(id, index) {
    return { who: slotHandle('w', id, index, 'destination'), amount: slotHandle('w', id, index, 'amount') };
  },
};

/** Demo: what payouts sent to an address other than the demo wallet. */
export function demoElsewhere(address: Address): { cusdc: bigint; usdc: bigint } {
  const e = Object.entries(state.elsewhere).find(([a]) => sameAddr(a, address))?.[1];
  return { cusdc: BigInt(e?.cusdc ?? '0'), usdc: BigInt(e?.usdc ?? '0') };
}

export const demoActions: CubraActions = {
  async depositToRound(amount, profile, on) {
    on('encrypting');
    await wait(1100);
    await tx(on);
    // Like the vault: the amount cUSDC reports as moved (an encrypted 0 when short) becomes the round's slot.
    const bal = clearOf(state, state.cusdc) as bigint;
    const moved = amount <= bal ? amount : 0n;
    // Like vault v3: one slot per wallet per deposit round.
    const open = openIndex(state.dRounds);
    if (open >= 0 && state.dRounds[open].mine.some((x) => x.from && sameAddr(x.from, DEMO_ACCOUNT)))
      throw new Error('This wallet already has a deposit in the open round. Wait for the next round. Nothing was taken.');
    state.cusdc = addSealed(state.cusdc, -moved);
    const id = joinRound(state.dRounds, false, { who: profile, amount: moved.toString(), from: DEMO_ACCOUNT });
    save();
    on('done');
    return id;
  },
  async closeDepositRound(on) {
    await tx(on, 700);
    closeRound(state.dRounds);
    save();
    on('done');
  },
  async claimDepositRounds(rounds, on) {
    const total = rounds.reduce((n, id) => n + (state.dRounds[Number(id)]?.slots ?? 0), 0);
    if (rounds.length === 0 || total > (demoRoundRules.max ?? 40)) throw new Error('The contract refused it: too many slots for one claim. Nothing was sent.');
    if (rounds.some((id) => !state.dRounds[Number(id)]?.closed)) throw new Error('The contract refused it: this round hasn’t closed yet. Nothing was sent.');
    await profileTx(on, 1100);
    for (const id of rounds) claimInto(needProfile(), state.dRounds[Number(id)]);
    save();
    on('done');
  },
  async claimDepositRound(round, on) {
    const me = needProfile();
    const r = state.dRounds[Number(round)];
    if (!r?.closed) throw new Error('The contract refused it: this round hasn’t closed yet. Nothing was sent.');
    await profileTx(on, 1100);
    claimInto(me, r);
    save();
    on('done');
  },
  async requestWithdrawal(amount, destination, toUSDC, on) {
    const me = needProfile();
    on('encrypting');
    await wait(1000);
    await profileTx(on);
    // Like the vault: debits select(balance >= amount, amount, 0), never a revert on an encrypted condition.
    const bal = clearOf(state, state.vault) as bigint;
    const debit = amount <= bal ? amount : 0n;
    state.vault = addSealed(state.vault, -debit);
    const id = joinRound(state.wRounds, toUSDC, { who: destination, amount: debit.toString(), from: me });
    save();
    on('done');
    return id;
  },
  async closeWithdrawalRound(toUSDC, on) {
    await profileTx(on, 700);
    closeRound(state.wRounds, toUSDC);
    save();
    on('done');
  },
  async payOut(round, destination, on) {
    const r = state.wRounds[Number(round)];
    if (!r?.closed) throw new Error('The vault refused it: this round hasn’t closed yet. Nothing was sent.');
    on('relayer');
    await wait(700);
    on('confirming', { txHash: fakeTx() });
    await wait(900);
    let sum = 0n;
    for (const slot of r.mine)
      if (sameAddr(slot.who, destination)) {
        sum += BigInt(slot.amount);
        slot.amount = '0';
      }
    if (r.toUSDC) {
      on('proof');
      await wait(700);
      on('finalizing', { txHash: fakeTx() });
      await wait(700);
    }
    if (sameAddr(destination, DEMO_ACCOUNT)) {
      if (r.toUSDC) state.usdc = (BigInt(state.usdc) + sum).toString();
      else state.cusdc = addSealed(state.cusdc, sum);
    } else {
      const k = getAddress(destination);
      const e = state.elsewhere[k] ?? { cusdc: '0', usdc: '0' };
      if (r.toUSDC) e.usdc = (BigInt(e.usdc) + sum).toString();
      else e.cusdc = (BigInt(e.cusdc) + sum).toString();
      state.elsewhere[k] = e;
    }
    if (!r.done.some((x) => sameAddr(x, destination))) r.done.push(destination);
    save();
    on('done');
  },
  async refundDeposit(round, on) {
    const r = state.dRounds[Number(round)];
    if (!roundInfo(r, Number(round)).refundable) throw new Error('Not yet: a round can be taken back only once it’s stuck. Nothing was taken.');
    const s = r.mine.find((x) => x.from && sameAddr(x.from, DEMO_ACCOUNT) && !x.back);
    if (!s) throw new Error('Nothing to take back from this round: no slot, or already taken back.');
    await tx(on);
    state.cusdc = addSealed(state.cusdc, BigInt(s.amount));
    s.amount = '0';
    s.back = true;
    save();
    on('done');
  },
  async cancelWithdrawal(round, on) {
    const me = needProfile();
    const r = state.wRounds[Number(round)];
    if (!roundInfo(r, Number(round)).refundable) throw new Error('Not yet: a round can be taken back only once it’s stuck. Nothing was taken.');
    const s = r.mine.find((x) => x.from && sameAddr(x.from, me) && !x.back);
    if (!s) throw new Error('Nothing to take back from this round: no slot, or already taken back.');
    await profileTx(on);
    state.vault = addSealed(state.vault, BigInt(s.amount));
    s.amount = '0';
    s.back = true;
    save();
    on('done');
  },
  async finishPayout(_round, _destination, on) {
    on('relayer');
    await wait(600);
    on('done');
  },
  async oneTimeGas(_round, _destination, on) {
    // The demo has no gas to send; the step shows where the relayer would top up the one-time address.
    on('gas');
    await wait(800);
    on('done');
  },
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
      id: nextId(),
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
      id: nextId(),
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
      // Phase 2: only the wallet's cUSDC opens without the profile.
      if (PHASE2 && i.handle !== state.cusdc && i.handle !== zeroHash && profileState().status !== 'open') throw new Error(PROFILE_LOCKED);
      out[i.handle] = clearOf(state, i.handle);
    }
    on('done');
    return out;
  },
};
