// Proof-of-work challenges for the relayer (scheme in lib/relayerProtocol.ts). Stateless issue (HMAC with a key that
// lives in memory only and changes at every restart), one-time use (a set of used challenges until they expire).
// No address is kept: the used set holds challenge strings only.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Address } from 'viem';
import { checkPow, POW_ROUTES, type PowChallenge, type PowRoute } from '../lib/relayerProtocol.ts';
import { RelayerError } from './errors.ts';

const MAX_USED = 200_000;

export class PowIssuer {
  private key = randomBytes(32);
  private used = new Map<string, number>(); // challenge -> expiresAt

  constructor(
    readonly bits: Record<PowRoute, number>,
    private ttlSeconds: number,
    private now: () => number = () => Math.floor(Date.now() / 1000),
  ) {}

  private mac(route: PowRoute, subject: Address, expiresAt: number, bits: number, rand: string): string {
    return createHmac('sha256', this.key).update(`${route}|${subject.toLowerCase()}|${expiresAt}|${bits}|${rand}`).digest('hex').slice(0, 32);
  }

  route(v: unknown): PowRoute {
    if (typeof v !== 'string' || !(POW_ROUTES as readonly string[]).includes(v)) throw new RelayerError(400, `route must be one of ${POW_ROUTES.join(', ')}`);
    return v as PowRoute;
  }

  /** GET /pow?route=…&subject=0x…; `bits` defaults to the route's base difficulty. */
  issue(route: PowRoute, subject: Address, bits = this.bits[route]): PowChallenge {
    const expiresAt = this.now() + this.ttlSeconds;
    const rand = randomBytes(12).toString('hex');
    const challenge = `${expiresAt}.${bits}.${rand}.${this.mac(route, subject, expiresAt, bits, rand)}`;
    return { route, subject, challenge, bits, expiresAt };
  }

  /** Throws a 403 unless `pow` solves a challenge this relayer issued for (route, subject), unexpired and unused. */
  verify(pow: unknown, route: PowRoute, subject: Address, minBits = this.bits[route]): void {
    const p = pow as { challenge?: unknown; nonce?: unknown } | undefined;
    if (!p || typeof p.challenge !== 'string' || (typeof p.nonce !== 'string' && typeof p.nonce !== 'number'))
      throw new RelayerError(400, `this request needs a proof of work: GET /pow?route=${route}&subject=<address>, then send {challenge, nonce} as "pow"`);
    const m = /^(\d{1,12})\.(\d{1,2})\.([0-9a-f]{24})\.([0-9a-f]{32})$/.exec(p.challenge);
    if (!m) throw new RelayerError(403, 'malformed proof-of-work challenge');
    const [, exp, b, rand, mac] = m;
    const expiresAt = Number(exp);
    const bits = Number(b);
    const want = Buffer.from(this.mac(route, subject, expiresAt, bits, rand), 'hex');
    if (!timingSafeEqual(want, Buffer.from(mac, 'hex'))) throw new RelayerError(403, 'this challenge was not issued for this route and address');
    const now = this.now();
    if (expiresAt < now) throw new RelayerError(403, 'the proof-of-work challenge has expired; ask for a new one');
    if (bits < minBits) throw new RelayerError(403, 'the proof-of-work challenge is easier than this route needs now; ask for a new one');
    if (this.used.has(p.challenge)) throw new RelayerError(403, 'this proof of work was already used; ask for a new challenge');
    if (!checkPow(p.challenge, route, subject, String(p.nonce), bits)) throw new RelayerError(403, 'the proof of work does not solve the challenge');
    this.prune(now);
    if (this.used.size >= MAX_USED) throw new RelayerError(503, 'the relayer is busy; try again in a few minutes');
    this.used.set(p.challenge, expiresAt);
  }

  private prune(now: number) {
    if (this.used.size < 1000) return;
    for (const [c, exp] of this.used) if (exp < now) this.used.delete(c);
  }
}
