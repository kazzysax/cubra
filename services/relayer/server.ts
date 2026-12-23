// The relayer's HTTP API. No IP addresses, no request logs, no cookies:
// - nothing here reads the peer address (req.socket.remoteAddress) or any forwarding header;
// - there is no access log, and errors are answered without being logged;
// - no response ever sets a cookie, and request cookies are ignored;
// - CORS without credentials; responses are no-store and send no referrer.
//
//   GET  /health                         counts only
//   GET  /config                         the public policy (caps, batch interval)
//   POST /gas     {"address": "0x…"}     202 queued for the next batch | 200 enough already
//   POST /payout  {"round": 3, "destination": "0x…"}   200 paid (USDC: unwrap finalized)
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { publicConfig, type RelayerConfig } from './config.ts';
import { RelayerError, type Relayer } from './core.ts';

const MAX_BODY = 2048;

function readJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((ok, fail) => {
    const type = String(req.headers['content-type'] ?? '');
    if (!type.toLowerCase().startsWith('application/json')) return fail(new RelayerError(415, 'send application/json'));
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        fail(new RelayerError(413, 'body too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try {
        ok(JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null'));
      } catch {
        fail(new RelayerError(400, 'body is not JSON'));
      }
    });
    req.on('error', () => fail(new RelayerError(400, 'bad request')));
  });
}

export function relayerServer(relayer: Relayer, config: RelayerConfig): Server {
  const reply = (res: ServerResponse, status: number, body: unknown) => {
    const text = status === 204 ? '' : JSON.stringify(body);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(text),
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'Access-Control-Allow-Origin': config.allowOrigin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'content-type',
      'Access-Control-Max-Age': '600',
      ...(config.allowOrigin === '*' ? {} : { Vary: 'Origin' }),
    });
    res.end(text);
  };

  const server = createServer({ requestTimeout: 120_000, headersTimeout: 10_000 }, async (req, res) => {
    const path = (req.url ?? '/').split('?')[0];
    try {
      if (req.method === 'OPTIONS') return reply(res, 204, null);
      if (req.method === 'GET' && path === '/health') return reply(res, 200, relayer.health());
      if (req.method === 'GET' && path === '/config') return reply(res, 200, publicConfig(config));
      if (req.method === 'POST' && path === '/gas') {
        const r = await relayer.requestGas(await readJson(req));
        return reply(res, r.status === 'queued' ? 202 : 200, r);
      }
      if (req.method === 'POST' && path === '/payout') return reply(res, 200, await relayer.payout(await readJson(req)));
      return reply(res, 404, { error: 'not found' });
    } catch (e) {
      // Not logged: an error may name the address the caller sent.
      if (e instanceof RelayerError) return reply(res, e.status, { error: e.message });
      return reply(res, 500, { error: 'internal error' });
    }
  });
  server.on('clientError', (_e, socket) => socket.destroy()); // malformed HTTP: drop, no log
  return server;
}

export function listen(server: Server, port: number, host: string): Promise<number> {
  return new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(port, host, () => ok((server.address() as AddressInfo).port));
  });
}
