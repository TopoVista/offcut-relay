import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import test from 'node:test';
import { DEFAULT_SCENARIO, SCENARIOS, planScenario } from './engine.mjs';
import { createServer } from './server.mjs';

async function listen(t) {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  return server.address().port;
}
function call(port, path, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method, headers, agent: false }, res => {
      res.setEncoding('utf8');
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, data }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end(body);
  });
}

test('health check is JSON, no-store, and omits sensitive process information', async t => {
  const port = await listen(t);
  const res = await call(port, '/healthz');
  assert.equal(res.status, 200);
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.match(res.headers['content-type'], /^application\/json/);
  assert.deepEqual(JSON.parse(res.data), { status: 'ok' });
});

test('public index and every canned plan match the actual local engine', async t => {
  const port = await listen(t);
  const list = await call(port, '/api/demo', { headers: { Origin: 'https://standalone.example' } });
  assert.equal(list.status, 200);
  assert.equal(list.headers['access-control-allow-origin'], '*');
  assert.equal(list.headers['x-content-type-options'], 'nosniff');
  assert.deepEqual(JSON.parse(list.data), {
    schemaVersion: 1,
    defaultScenarioId: DEFAULT_SCENARIO.id,
    scenarios: SCENARIOS.map(({ id, title }) => ({ id, title })),
  });
  for (const scenario of SCENARIOS) {
    const result = await call(port, `/api/demo/${scenario.id}`);
    assert.equal(result.status, 200);
    assert.match(result.headers['cache-control'], /^public/);
    assert.deepEqual(JSON.parse(result.data), { schemaVersion: 1, ...planScenario(scenario) });
  }
});

test('unknown routes and traversal-like targets expose no private data', async t => {
  const port = await listen(t);
  for (const path of ['/', '/api/demo/unknown', '/api/demo/%2e%2e', '/api/demo/../healthz', '/api/demo/engine.mjs']) {
    const res = await call(port, path);
    assert.equal(res.status, 404);
    assert.deepEqual(JSON.parse(res.data), { error: 'not_found' });
  }
});

test('only allowlisted methods return content; GET with payload is rejected', async t => {
  const port = await listen(t);
  const head = await call(port, '/api/demo', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.ok(Number(head.headers['content-length']) > 0);
  assert.equal(head.data, '');
  const options = await call(port, '/api/demo', { method: 'OPTIONS' });
  assert.equal(options.status, 204);
  assert.equal(options.data, '');
  assert.equal(options.headers['access-control-allow-methods'], 'GET, HEAD, OPTIONS');
  assert.equal(options.headers['access-control-allow-origin'], '*');
  const patch = await call(port, '/api/demo', { method: 'PATCH' });
  assert.equal(patch.status, 405);
  assert.equal(patch.headers.allow, 'GET, HEAD, OPTIONS');
  const getWithBody = await call(port, '/api/demo', {
    headers: { 'Content-Length': 2 },
    body: '{}',
  });
  assert.equal(getWithBody.status, 400);
});

test('query strings cannot recompute or change fixture data', async t => {
  const port = await listen(t);
  const normal = await call(port, '/api/demo/kerf-boundary');
  const injected = await call(port, '/api/demo/kerf-boundary?kerfMm=1000&maxNodes=0');
  assert.equal(injected.status, 200);
  assert.equal(injected.data, normal.data);
  const long = await call(port, '/api/demo?' + 'a'.repeat(257));
  assert.equal(long.status, 414);
  assert.deepEqual(JSON.parse(long.data), { error: 'uri_too_long' });
});
