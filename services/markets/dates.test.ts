// npm run test:markets
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { RESOLVE_MARGIN, VOID_WINDOW, safeCloseTime } from './dates.ts';

const t = (s: string) => Date.parse(s) / 1000;
const now = t('2026-12-30T00:00:00Z');

test('a close that already covers the source is kept', () => {
  assert.deepEqual(safeCloseTime({ now, preferred: t('2027-03-16T00:00:00Z'), resolveBy: t('2027-03-18T00:00:00Z') }), { closeTime: t('2027-03-16T00:00:00Z') });
});

test('a close too early for the void window is moved later', () => {
  const resolveBy = t('2027-05-30T00:00:00Z');
  assert.deepEqual(safeCloseTime({ now, preferred: t('2027-03-31T00:00:00Z'), resolveBy }), { closeTime: resolveBy - VOID_WINDOW + RESOLVE_MARGIN });
});

test('skips what cannot be covered: runoff after betting must end, the one-year cap, the past', () => {
  const runoff = { now, preferred: t('2027-10-22T00:00:00Z'), resolveBy: t('2027-11-22T00:00:00Z'), latestClose: t('2027-10-23T00:00:00Z') };
  assert.ok('skip' in safeCloseTime(runoff));
  assert.ok('skip' in safeCloseTime({ now, preferred: now + 100, resolveBy: t('2028-06-01T00:00:00Z') }));
  assert.ok('skip' in safeCloseTime({ now, preferred: now - 100, resolveBy: now + 100 }));
});

test('every curated market outlasts its source and is within a year of creation', async () => {
  const doc = JSON.parse(await readFile(new URL('./curated.json', import.meta.url), 'utf8'));
  for (const m of doc.markets) {
    assert.ok(m.closeTime + VOID_WINDOW >= t(m.resolveBy) + RESOLVE_MARGIN, m.question);
    assert.ok(m.closeTime < t(doc.sourceFetchedAt) + 365 * 86_400, m.question);
  }
});
