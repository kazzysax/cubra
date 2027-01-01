/** Amounts are 6 decimals (USDCMock, cUSDCMock, vault balances). */
export const DECIMALS = 6;
const UNIT = 10n ** BigInt(DECIMALS);

export function formatAmount(v: bigint, opts: { decimals?: number } = {}): string {
  const d = opts.decimals ?? 2;
  const neg = v < 0n;
  const abs = neg ? -v : v;
  const whole = abs / UNIT;
  const frac = abs % UNIT;
  const fracStr = frac.toString().padStart(DECIMALS, '0').slice(0, d);
  const wholeStr = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}${wholeStr}${d > 0 ? '.' + fracStr : ''}`;
}

/** Parse a user-typed amount ("1,250.5") into 6-decimal units. Returns undefined if invalid. */
export function parseAmount(s: string): bigint | undefined {
  const t = s.replace(/[,\s]/g, '');
  if (!/^\d*(\.\d*)?$/.test(t) || t === '' || t === '.') return undefined;
  const [w, f = ''] = t.split('.');
  if (f.length > DECIMALS) return undefined;
  return BigInt(w || '0') * UNIT + BigInt((f + '0'.repeat(DECIMALS)).slice(0, DECIMALS));
}

/** A price in basis points as whole percent. */
export const pct = (bps: number) => `${Math.round(bps / 100)}%`;
/** The price of one share in cents (a share pays 1 cUSDC). */
export const cents = (bps: number) => `${(bps / 100).toFixed(bps % 100 ? 1 : 0)}¢`;

export const toUnits = (n: number) => BigInt(Math.round(n * 1e6));

export function shortAddress(a?: string, head = 6, tail = 4): string {
  if (!a) return '';
  const l = a.toLowerCase();
  return `${l.slice(0, head)}…${l.slice(-tail)}`;
}

export function shortHandle(h?: string): string {
  if (!h) return '';
  return `${h.slice(0, 6)}…${h.slice(-4)}`;
}

const dateFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const dateTimeFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const fullFmt = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZoneName: 'short',
});

export const formatDate = (unix: number) => dateFmt.format(new Date(unix * 1000));
export const formatDateTime = (unix: number) => dateTimeFmt.format(new Date(unix * 1000));
export const formatFull = (unix: number) => fullFmt.format(new Date(unix * 1000));

/** "in 3 days", "in 5 h", "2 days ago" */
export function relative(unix: number, now = Date.now() / 1000): string {
  const d = unix - now;
  const a = Math.abs(d);
  let s: string;
  if (a < 60) s = `${Math.round(a)} s`;
  else if (a < 3600) s = `${Math.round(a / 60)} min`;
  else if (a < 86400) s = `${Math.round(a / 3600)} h`;
  else {
    const days = Math.round(a / 86400);
    s = `${days} day${days === 1 ? '' : 's'}`;
  }
  return d >= 0 ? `in ${s}` : `${s} ago`;
}

export function duration(seconds: number): string {
  if (seconds % 86400 === 0) return `${seconds / 86400} day${seconds === 86400 ? '' : 's'}`;
  if (seconds % 3600 === 0) return `${seconds / 3600} h`;
  return `${Math.round(seconds / 60)} min`;
}

const closeFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' });
/** "31 Jan, 18:00 UTC": full local time with zone, no seconds. */
export const formatClose = (unix: number) => closeFmt.format(new Date(unix * 1000));

