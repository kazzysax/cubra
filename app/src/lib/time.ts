import { useEffect, useState } from 'react';
import { formatDate } from './format';

/**
 * The chain's clock can run ahead of this browser's (a local node after `evm_increaseTime`). Phases and countdowns
 * follow the chain, so the app never offers a bet the contract would refuse. 0 on testnet in practice.
 */
let offset = 0;
const listeners = new Set<() => void>();
export function setClockOffset(seconds: number) {
  const next = Math.max(0, Math.round(seconds));
  if (Math.abs(next - offset) < 5) return;
  offset = next;
  listeners.forEach((l) => l());
}
export const chainNow = () => Math.floor(Date.now() / 1000) + offset;

/** Current chain time in unix seconds, refreshed every `ms` and when the clock offset changes. */
export function useNow(ms = 30_000): number {
  const [now, setNow] = useState(chainNow);
  useEffect(() => {
    const tick = () => setNow(chainNow());
    const t = setInterval(tick, ms);
    listeners.add(tick);
    return () => {
      clearInterval(t);
      listeners.delete(tick);
    };
  }, [ms]);
  return now;
}

/** "42m left", "5h 12m left", "2d 4h left", or "Closes 31 Jan" when further out. */
export function timeLeft(close: number, now: number): string {
  const d = close - now;
  if (d <= 0) return 'Closed';
  if (d < 3600) return `${Math.max(1, Math.floor(d / 60))}m left`;
  if (d < 86400) return `${Math.floor(d / 3600)}h ${Math.floor((d % 3600) / 60)}m left`;
  if (d < 7 * 86400) return `${Math.floor(d / 86400)}d ${Math.floor((d % 86400) / 3600)}h left`;
  return `Closes ${formatDate(close)}`;
}

/** Card meta: "Closes in 2d 4h" (under 7 days), else "Closes 9 Jan". */
export function closesIn(close: number, now: number): string {
  if (close <= now) return 'Closed';
  if (close - now < 7 * 86400) return `Closes in ${countdown(close, now)}`;
  return `Closes ${formatDate(close)}`;
}

/** Short countdown for a deadline: "2d 4h", "5h 12m", "12m". */
export function countdown(until: number, now: number): string {
  const d = Math.max(0, until - now);
  if (d < 3600) return `${Math.max(d > 0 ? 1 : 0, Math.floor(d / 60))}m`;
  if (d < 86400) return `${Math.floor(d / 3600)}h ${Math.floor((d % 3600) / 60)}m`;
  return `${Math.floor(d / 86400)}d ${Math.floor((d % 86400) / 3600)}h`;
}
