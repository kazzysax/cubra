// Which new markets to add, spread over how soon they close. Pure: no network, no chain.

const DAY = 86_400;
export type Bucket = 'day' | 'week' | 'month' | 'later';
export const BUCKETS: Bucket[] = ['day', 'week', 'month', 'later'];

/** The app's time sections (app/src/routes/Markets.tsx): daily is within two days, then 7, 31 and later. */
export function bucketOf(closeTime: number, now: number): Bucket {
  const left = closeTime - now;
  return left <= 2 * DAY ? 'day' : left <= 7 * DAY ? 'week' : left <= 31 * DAY ? 'month' : 'later';
}

export interface Pickable {
  question: string;
  closeTime: number;
  /** Source event: at most MAX_PER_EVENT markets each. */
  eventId: string;
  /** League, asset, city...: at most MAX_PER_GROUP markets each. */
  group: string;
  volume: number;
}

export const MAX_PER_EVENT = 2;
export const MAX_PER_GROUP = 6;

/** Up to `need` candidates, taking the time sections in turn, the busiest first within each. */
export function pickByTime<T extends Pickable>(candidates: T[], now: number, need: number): T[] {
  const queues = BUCKETS.map((b) =>
    candidates.filter((c) => bucketOf(c.closeTime, now) === b).sort((x, y) => y.volume - x.volume || x.question.localeCompare(y.question)),
  );
  const events = new Map<string, number>();
  const groups = new Map<string, number>();
  const seen = new Set<string>();
  const out: T[] = [];
  let moved = true;
  while (out.length < need && moved) {
    moved = false;
    for (const queue of queues) {
      if (out.length >= need) break;
      let c = queue.shift();
      while (c && (seen.has(c.question) || (events.get(c.eventId) ?? 0) >= MAX_PER_EVENT || (groups.get(c.group) ?? 0) >= MAX_PER_GROUP)) c = queue.shift();
      if (!c) continue;
      seen.add(c.question);
      events.set(c.eventId, (events.get(c.eventId) ?? 0) + 1);
      groups.set(c.group, (groups.get(c.group) ?? 0) + 1);
      out.push(c);
      moved = true;
    }
  }
  return out;
}
