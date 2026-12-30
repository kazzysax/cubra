import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bucketOf, pickByTime, MAX_PER_EVENT } from './pick.ts';

const now = 1_000_000;
const c = (question: string, days: number, eventId = question, volume = 1) => ({ question, closeTime: now + days * 86_400, eventId, group: eventId, volume });

test('buckets', () => {
  assert.deepEqual([1, 5, 20, 90].map((d) => bucketOf(now + d * 86_400, now)), ['day', 'week', 'month', 'later']);
});

test('takes the sections in turn, caps an event, never repeats a question', () => {
  const list = [c('a', 1), c('b', 1), c('c', 5), c('d', 20), c('e', 90), c('e', 90), c('f', 90, 'x'), c('g', 90, 'x'), c('h', 90, 'x')];
  assert.deepEqual(pickByTime(list, now, 4).map((m) => m.question), ['a', 'c', 'd', 'e']);
  const all = pickByTime(list, now, 100);
  assert.equal(all.filter((m) => m.eventId === 'x').length, MAX_PER_EVENT);
  assert.equal(new Set(all.map((m) => m.question)).size, all.length);
});
