import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import sample from '../sample.js';
import P from '../engine.js';
import worker from '../dist/server/index.js';
import { randomBytes } from 'node:crypto';
const origin = 'https://example.test';
const sql = readFileSync('drizzle/0000_workspace.sql', 'utf8');
const key = randomBytes(32).toString('hex');
function create() {
  const db = new DatabaseSync(':memory:');
  db.exec(sql);
  const DB = {
    prepare: (s) => ({
      bind: (...args) => ({
        first: () => db.prepare(s).get(...args),
        run: () => ({ meta: db.prepare(s).run(...args) }),
      }),
    }),
  };
  const call = (method, body, rev = 0, headers = {}) =>
    worker.fetch(
      new Request(origin + '/api/workspace', {
        method,
        headers: {
          'X-Workspace-Key': key,
          'Content-Type': 'application/json',
          'If-Match': String(rev),
          ...headers,
        },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      }),
      { DB },
    );
  return { db, DB, call };
}
test('API · new, read, update, delete, isolation, migration repeatability', async () => {
  const { call, db } = create();
  db.exec(sql);
  const state = sample();
  state.months['2027-01'] = P.generate(state, '2027-01');
  assert.equal((await call('GET')).status, 404);
  assert.equal((await call('PUT', state)).status, 201);
  assert.equal((await call('PUT', state)).status, 409);
  assert.equal(
    (await call('GET', undefined, 0, { 'X-Workspace-Key': randomBytes(32).toString('hex') }))
      .status,
    404,
  );
  assert.deepEqual(await (await call('GET')).json(), { revision: 1, snapshot: state });
  assert.notEqual(db.prepare('SELECT key_hash FROM workspaces').get().key_hash, key);
  state.pods.p0.lead = "Riya O'Brien";
  assert.equal((await call('PUT', state, 1)).status, 200);
  assert.equal((await call('DELETE', undefined, 1)).status, 409);
  assert.deepEqual((await (await call('GET')).json()).snapshot, state);
  assert.equal((await call('DELETE', undefined, 2)).status, 200);
  assert.equal((await call('GET')).status, 404);
  db.close();
});
test('API · concurrent writes cannot overwrite the same revision twice', async () => {
  const { call } = create();
  await call('PUT', sample());
  const results = await Promise.all([call('PUT', sample(), 1), call('PUT', sample(), 1)]);
  assert.deepEqual(results.map((x) => x.status).sort(), [200, 409]);
});
test('API · unexpected bodies, origins, verbs, header and size checks', async () => {
  const { call } = create();
  for (const [args, code] of [
    [['POST'], 405],
    [['GET', undefined, 0, { Origin: 'https://other.test' }], 403],
    [['GET', undefined, 0, { 'X-Workspace-Key': '' }], 401],
    [['PUT', {}, -1], 428],
    [['PUT', {}, 0, { 'Content-Type': 'text/plain' }], 415],
    [['PUT', '{'], 400],
    [['PUT', {}], 422],
    [['PUT', 'x'.repeat(1000001)], 413],
    [['PUT', sample(), 0, { 'Content-Length': '1000001' }], 413],
  ])
    assert.equal((await call(...args)).status, code);
});
test('API · rejects invalid finalization and dangling IDs atomically', async () => {
  const { call } = create(),
    s = sample();
  s.months['2027-01'] = P.generate(s, '2027-01');
  assert.equal((await call('PUT', s)).status, 201);
  s.final['2027-01'] = true;
  assert.equal((await call('PUT', s, 1)).status, 422);
  s.final['2027-01'] = false;
  delete s.people.e0;
  assert.equal((await call('PUT', s, 1)).status, 422);
  assert.equal((await (await call('GET')).json()).revision, 1);
});
test('API · database failure returns a generic non-cacheable error', async () => {
  const { call, db } = create();
  db.close();
  const res = await call('PUT', sample());
  assert.equal(res.status, 503);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await res.json(), { error: 'Workspace storage unavailable' });
});
test('Deployment · serve only the asset allowlist with correct headers', async () => {
  for (const path of [
    '/',
    '/index.html',
    '/engine.js',
    '/style.css',
    '/inter.woff2',
    '/app.js',
    '/cloud.js',
    '/schema.js',
    '/icons.js',
    '/sample.js',
    '/logo.svg',
  ]) {
    const res = await worker.fetch(new Request(origin + path), {});
    assert.equal(res.status, 200);
    assert.match(res.headers.get('Content-Security-Policy'), /object-src 'none'/);
    assert.deepEqual(
      Buffer.from(await res.arrayBuffer()),
      readFileSync(path === '/' ? 'index.html' : path.slice(1)),
    );
  }
  assert.equal((await worker.fetch(new Request(origin + '/other'), {})).status, 404);
  assert.equal((await worker.fetch(new Request(origin + '/', { method: 'POST' }), {})).status, 405);
});

test('API · full checkpoint store rejects more creates while allowing updates', async () => {
  const { db, call } = create();
  assert.equal((await call('PUT', sample())).status, 201);
  const add = db.prepare('INSERT INTO workspaces VALUES(?,1,?,0)');
  for (let i = 0; i < 249; i++) add.run(String(i).padStart(64, '0'), '{}');
  assert.equal(
    (await call('PUT', sample(), 0, { 'X-Workspace-Key': randomBytes(32).toString('hex') })).status,
    507,
  );
  assert.equal((await call('PUT', sample(), 1)).status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM workspaces').get().n, 250);
  db.close();
});
