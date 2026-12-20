/** Offcut Relay: public, read-only JSON reference plans for bundled synthetic fixtures. */
import { createServer as createHttpServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DEFAULT_SCENARIO, SCENARIOS, planScenario } from './engine.mjs';

const SCHEMA_VERSION = 1;
const METHODS = 'GET, HEAD, OPTIONS';
const SYNTHETIC_PLAN_CACHE = 'public, max-age=300';
const MAX_TARGET_LENGTH = 256;
const BASE_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};
const NO_BODY = {
  allow: METHODS,
  'Access-Control-Allow-Methods': METHODS,
  'Access-Control-Max-Age': '600',
};

// Materialize only the bundled fixtures at startup. User-controlled request
// data never reaches the planner, filesystem, database, or an external service.
const fixtureBodies = new Map(SCENARIOS.map(scenario => [
  scenario.id,
  Buffer.from(JSON.stringify({ schemaVersion: SCHEMA_VERSION, ...planScenario(scenario) })),
]));
const indexBody = Buffer.from(JSON.stringify({
  schemaVersion: SCHEMA_VERSION,
  defaultScenarioId: DEFAULT_SCENARIO.id,
  scenarios: SCENARIOS.map(({ id, title }) => ({ id, title })),
}));
const healthBody = Buffer.from(JSON.stringify({ status: 'ok' }));
const jsonError = error => Buffer.from(JSON.stringify({ error }));
const errors = {
  400: jsonError('bad_request'),
  404: jsonError('not_found'),
  405: jsonError('method_not_allowed'),
  414: jsonError('uri_too_long'),
  417: jsonError('expectation_failed'),
};

function reply(req, res, status, body, cache = 'no-store', extra = {}) {
  res.writeHead(status, {
    ...BASE_HEADERS,
    'Cache-Control': cache,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(body.length),
    ...extra,
  });
  res.end(req.method === 'HEAD' ? undefined : body);
}

function handle(req, res) {
  if (req.headers['transfer-encoding'] || Number(req.headers['content-length']) > 0) {
    return reply(req, res, 400, errors[400], 'no-store', { Connection: 'close' });
  }
  const target = req.url ?? '';
  if (target.length > MAX_TARGET_LENGTH) {
    return reply(req, res, 414, errors[414]);
  }
  const pathname = target.split('?', 1)[0];
  const match = /^\/api\/demo\/([a-z0-9-]{1,64})$/.exec(pathname);
  const body =
    pathname === '/healthz' ? healthBody :
    pathname === '/api/demo' ? indexBody :
    match ? fixtureBodies.get(match[1]) :
    undefined;
  if (!body) return reply(req, res, 404, errors[404]);
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { ...BASE_HEADERS, ...NO_BODY, 'Cache-Control': 'no-store' });
    return res.end();
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return reply(req, res, 405, errors[405], 'no-store', { Allow: METHODS });
  }
  return reply(req, res, 200, body, pathname === '/healthz' ? 'no-store' : SYNTHETIC_PLAN_CACHE);
}

export function createServer() {
  const server = createHttpServer({
    maxHeaderSize: 8 * 1024,
    requestTimeout: 10_000,
    headersTimeout: 8_000,
    keepAliveTimeout: 5_000,
  }, handle);
  server.maxRequestsPerSocket = 100;
  server.on('checkContinue', (req, res) =>
    reply(req, res, 417, errors[417], 'no-store', { Connection: 'close' }));
  server.on('checkExpectation', (req, res) =>
    reply(req, res, 417, errors[417], 'no-store', { Connection: 'close' }));
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT ?? 10000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error('PORT must be an integer between 1 and 65535.');
    process.exitCode = 1;
  } else {
    const server = createServer();
    server.on('error', () => {
      console.error('Offcut Relay could not start its HTTP listener.');
      process.exitCode = 1;
    });
    server.listen(port, '0.0.0.0', () => console.log(`Offcut Relay HTTP listening on port ${port}`));
    for (const signal of ['SIGINT', 'SIGTERM']) {
      process.once(signal, () => server.close());
    }
  }
}
