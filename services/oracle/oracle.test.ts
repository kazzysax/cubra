// Unit tests: mocked Polymarket API and a fake chain. npm run test:oracle
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeFunctionData, type Address } from 'viem';
import { MarketKind, MarketState, marketsAbi } from '../lib/abi.ts';
import type { Sender } from '../lib/tx.ts';
import { findSource, runOracle, type SourceEntry } from './core.ts';
import { judge, type GammaMarket } from './polymarket.ts';

const source: SourceEntry = {
  sourceId: '42',
  question: 'Cubra wording?',
  sourceQuestion: 'Source wording?',
  sourceRef: 'Official result. Source: https://gamma-api.polymarket.com/markets/42',
};
const yes: GammaMarket = {
  id: '42',
  question: 'Source wording?',
  outcomes: '["Yes", "No"]',
  outcomePrices: '["1", "0"]',
  closed: true,
  umaResolutionStatus: 'resolved',
  umaResolutionStatuses: '[]',
};

test('final Yes and final No', () => {
  assert.deepEqual(judge(yes, source), { final: true, outcome: true });
  assert.deepEqual(judge({ ...yes, outcomePrices: '["0", "1"]', umaResolutionStatuses: '["proposed"]' }, source), { final: true, outcome: false });
});

test('everything else is skipped', () => {
  const bad: [string, GammaMarket][] = [
    ['50/50', { ...yes, outcomePrices: '["0.5", "0.5"]' }],
    ['near 1 is not 1', { ...yes, outcomePrices: '["0.999", "0.001"]' }],
    ['both zero', { ...yes, outcomePrices: '["0", "0"]' }],
    ['disputed now', { ...yes, umaResolutionStatus: 'disputed' }],
    ['disputed before', { ...yes, umaResolutionStatuses: '["proposed","disputed","proposed"]' }],
    ['only proposed', { ...yes, umaResolutionStatus: 'proposed', closed: false }],
    ['closed without UMA status', { ...yes, umaResolutionStatus: null }],
    ['still trading', { ...yes, closed: false, umaResolutionStatus: undefined, outcomePrices: '["0.3", "0.7"]' }],
    ['resolved but not closed', { ...yes, closed: false }],
    ['closed as a string', { ...yes, closed: 'true' }],
    ['outcomes swapped', { ...yes, outcomes: '["No", "Yes"]' }],
    ['other outcomes', { ...yes, outcomes: '["Up", "Down"]' }],
    ['another id', { ...yes, id: '43' }],
    ['question changed', { ...yes, question: 'Something else?' }],
    ['garbage prices', { ...yes, outcomePrices: 'oops' }],
    ['garbage history', { ...yes, umaResolutionStatuses: 'oops' }],
    ['empty', {}],
  ];
  for (const [name, m] of bad) assert.equal(judge(m, source).final, false, name);
});

test('mapping needs the question, the sourceRef and the id to agree', () => {
  const m = { question: source.question, resolution: source.sourceRef };
  assert.equal(findSource(m, [source]), source);
  assert.equal(findSource({ ...m, question: 'other' }, [source]), undefined);
  assert.equal(findSource({ ...m, resolution: source.sourceRef + '0' }, [source]), undefined);
  assert.equal(findSource(m, [{ ...source, sourceId: '43' }]), undefined);
  assert.equal(findSource(m, [source, { ...source }]), undefined);
});

const ORACLE = '0x1111111111111111111111111111111111111111' as Address;

function fake(states: number[], over: Record<string, unknown> = {}) {
  const rows = states.map((state, i) => ({ id: BigInt(i), kind: MarketKind.Imported, state, question: source.question, resolution: source.sourceRef, ...over }));
  const sent: string[] = [];
  const publicClient = {
    readContract: async ({ functionName, args }: any) =>
      functionName === 'oracle' ? ORACLE
      : functionName === 'marketCount' ? BigInt(rows.length)
      : functionName === 'getMarkets' ? rows
      : functionName === 'getMarket' ? rows[Number(args[0])]
      : [0n, 0n, 0n],
    getBlock: async () => ({ timestamp: 1000n }),
    simulateContract: async (req: any) => ({ request: req }),
    waitForTransactionReceipt: async () => ({ status: 'success', gasUsed: 1n }),
  };
  const walletClient = {
    writeContract: async (req: any) => {
      sent.push(`${req.functionName}(${req.args.join(',')})`);
      const row = rows[Number(req.args[0])];
      row.state = req.functionName === 'closeNow' ? MarketState.AwaitingOutcome : MarketState.Proposed;
      return '0x01';
    },
  };
  return { rows, sent, sender: { publicClient, walletClient, account: { address: ORACLE } } as unknown as Sender };
}
const quiet = { debug() {}, info() {}, warn() {}, error() {} };
const run = (f: ReturnType<typeof fake>, api: GammaMarket | Error, dryRun = false) =>
  runOracle({ markets: ORACLE, sender: f.sender, log: quiet, sources: [source], dryRun, fetchMarket: async () => { if (api instanceof Error) throw api; return api; } });

test('closes early, resolves, and a second run does nothing', async () => {
  const f = fake([MarketState.Open, MarketState.AwaitingOutcome, MarketState.Proposed, MarketState.Challenged, MarketState.Settled, MarketState.Voided]);
  const r = await run(f, yes);
  assert.deepEqual(f.sent, ['closeNow(0)', 'resolve(0,true)', 'resolve(1,true)']);
  assert.deepEqual(r.skipped.map((s) => s.id), [3n]); // the challenge is left to a person
  await run(f, yes);
  assert.equal(f.sent.length, 3);
});

test('dry run sends nothing', async () => {
  const f = fake([MarketState.Open]);
  const r = await run(f, yes, true);
  assert.deepEqual(r.actions.map((a) => a.action), ['closeNow', 'resolve']);
  assert.deepEqual(f.sent, []);
});

test('API failure, unresolved source and wrong mapping send nothing', async () => {
  const f = fake([MarketState.AwaitingOutcome]);
  assert.equal((await run(f, new Error('HTTP 500'))).errors.length, 1);
  assert.equal((await run(f, { ...yes, outcomePrices: '["0.5", "0.5"]' })).skipped.length, 1);
  const g = fake([MarketState.AwaitingOutcome], { question: 'not curated' });
  assert.equal((await run(g, yes)).skipped.length, 1);
  assert.deepEqual([...f.sent, ...g.sent], []);
});

test('refuses a key that is not the oracle', async () => {
  const f = fake([MarketState.Open]);
  (f.sender.account as any).address = '0x2222222222222222222222222222222222222222';
  await assert.rejects(run(f, yes), /is not the oracle/);
});
