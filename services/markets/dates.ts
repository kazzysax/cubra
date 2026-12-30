// Close-time policy for imported markets. The contract voids (refunds) an imported market with no outcome
// RESOLUTION_TIMEOUT after its close, so the close must be late enough for that window to outlast the source.

const DAY = 86_400;
export const VOID_WINDOW = 30 * DAY; // CubraMarkets.RESOLUTION_TIMEOUT
/** Slack kept between the source's deadline and the void: its oracle takes time, and ours runs on a schedule. */
export const RESOLVE_MARGIN = 7 * DAY;
export const MAX_DURATION = 365 * DAY; // CubraMarkets.MAX_MARKET_DURATION

export interface CloseInput {
  now: number;
  /** The close we would like, unix seconds. */
  preferred: number;
  /** Latest time the source is expected to have its result. */
  resolveBy: number;
  /** Betting may not stay open past this (the start of the deciding event). Defaults to resolveBy. */
  latestClose?: number;
}

/** The preferred close, moved later if the void window needs it; or why no safe close exists. */
export function safeCloseTime({ now, preferred, resolveBy, latestClose = resolveBy }: CloseInput): { closeTime: number } | { skip: string } {
  const closeTime = Math.max(preferred, resolveBy - VOID_WINDOW + RESOLVE_MARGIN);
  const iso = (t: number) => new Date(t * 1000).toISOString().slice(0, 10);
  if (closeTime <= now) return { skip: `close ${iso(closeTime)} is in the past` };
  // A day inside the cap, so the create transaction cannot land past it.
  if (closeTime > now + MAX_DURATION - DAY) return { skip: `needs a close of ${iso(closeTime)}, past the contract's one-year cap` };
  if (closeTime > latestClose) return { skip: `needs a close of ${iso(closeTime)} to outlast the source (${iso(resolveBy)}), but betting must end by ${iso(latestClose)}` };
  return { closeTime };
}
