'use strict';
// Tests the Vercel path (lib/vercel.js + the Postgres adapter) without a real Postgres:
// a stand-in "pg pool" behaves like one (numbered $1 placeholders, COUNT returned as text) but stores data in SQLite.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
process.env.ADMIN_TOKEN = 'vercel-test-secret';
process.env.BANNED_WORDS = 'badword';
delete process.env.DATABASE_URL; delete process.env.POSTGRES_URL;
const { fromPool, toPg } = require('../lib/db-pg');
const { makeHandler } = require('../lib/vercel');
const CAT = require('../catalog.json');

function fakePool() {
  const raw = new DatabaseSync(':memory:');
  return {
    async query(sql, params) {
      if (params === undefined) { raw.exec(sql); return { rows: [] }; }          // multi-statement schema
      const q = sql.replace(/\$\d+/g, '?');                                          // $1, $2 ... back to positional
      if (/^\s*select/i.test(q)) {
        const rows = raw.prepare(q).all(...params).map(r => { const o = { ...r }; if ('n' in o) o.n = String(o.n); return o; }); // pg returns COUNT as text
        return { rows };
      }
      raw.prepare(q).run(...params); return { rows: [] };
    }
  };
}
const db = fromPool(fakePool());
const handler = makeHandler(() => db);
const G = (...gs) => [].concat(...gs.map(g => CAT.groups[g]));
const bits = ids => { const by = new Uint8Array(Math.ceil(CAT.total / 8)); ids.forEach(k => { by[k >> 3] |= 1 << (k & 7); }); return Buffer.from(by).toString('base64'); };
function call(h, method, url, body, headers = {}) {
  return new Promise(resolve => {
    const res = { headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(s) { resolve({ status: this.statusCode, json: JSON.parse(s), headers: this.headers }); } };
    h({ method, url, body, headers: { 'x-forwarded-for': '9.9.9.9', ...headers }, socket: {} }, res);
  });
}
const auth = t => ({ authorization: 'Bearer ' + t });

test('placeholders are converted for Postgres', () => {
  assert.equal(toPg('SELECT 1 WHERE a = ? AND b = ?'), 'SELECT 1 WHERE a = $1 AND b = $2');
});

test('SQL stays portable between SQLite and Postgres', () => {
  const src = ['core.js', 'schema.js'].map(f => fs.readFileSync(path.join(__dirname, '../lib', f), 'utf8')).join('\n');
  for (const bad of [/INSERT OR/i, /PRAGMA/i, /AUTOINCREMENT/i, /\bIFNULL\(/i, /datetime\('now'\)/i])
    assert.ok(!bad.test(src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')), 'not portable: ' + bad);
});

test('missing database setting gives a clear error, not a crash', async () => {
  const r = await call(require('../api/state.js'), 'GET', '/api/state');
  assert.equal(r.status, 503); assert.match(r.json.error, /DATABASE_URL/);
});

test('full flow through the Vercel handler on a Postgres-style adapter', async () => {
  const h = await call(handler, 'GET', '/healthz');
  assert.deepEqual(h.json, { ok: true, db: 'postgres' });
  const a = (await call(handler, 'POST', '/api/register', { name: 'Alice' })).json;
  const b = (await call(handler, 'POST', '/api/register', { name: 'Bob' })).json;
  assert.match(a.code, /^[A-Z2-9]{6}$/);
  assert.equal((await call(handler, 'POST', '/api/register', { name: 'badword' })).status, 400);
  assert.equal((await call(handler, 'POST', '/api/board', { seen: '' })).status, 401);

  const r = await call(handler, 'POST', '/api/board', { name: 'Alice', seen: bits(G(1, 2)), pct: 999 }, auth(a.token));
  assert.deepEqual(r.json, { pct: 30, rank: 'The Fantastic Four' });
  await call(handler, 'POST', '/api/board', { name: 'Bob', seen: bits(CAT.main.slice(0, 6)) }, auth(b.token));
  const st = await call(handler, 'GET', '/api/state');
  assert.equal(st.json.board[0].name, 'Alice'); assert.equal(st.json.board[0].rank, 'The Fantastic Four'); assert.equal(typeof st.json.board[0].pct, 'number');
  assert.match(st.headers['cache-control'], /s-maxage=5/);

  await call(handler, 'PUT', '/api/theory', { text: 'Doom <b>wins</b>' }, auth(a.token));
  await call(handler, 'PUT', '/api/theory-votes', { votes: { ['t_' + a.id]: 5 } }, auth(b.token));
  await call(handler, 'PUT', '/api/theory-votes', { votes: { ['t_' + a.id]: 5 } }, auth(b.token)); // same vote again: nothing changes
  const st2 = (await call(handler, 'GET', '/api/state')).json;
  assert.deepEqual(st2.tvotes, [{ ['t_' + a.id]: 5 }]);
  assert.ok(!/[<>]/.test(st2.theories[0].text));

  const c = (await call(handler, 'POST', '/api/register', { name: 'Cy' })).json, d = (await call(handler, 'POST', '/api/register', { name: 'Di' })).json;
  for (const u of [b, c, d]) await call(handler, 'POST', '/api/report', { id: a.id }, auth(u.token));
  assert.equal((await call(handler, 'GET', '/api/state')).json.theories.length, 0);

  assert.equal((await call(handler, 'GET', '/api/admin/stats')).status, 403);
  const adm = { 'x-admin-token': 'vercel-test-secret' };
  assert.equal((await call(handler, 'GET', '/api/admin/stats', {}, adm)).json.hidden, 1);
  await call(handler, 'POST', '/api/admin/unhide/' + a.id, {}, adm);
  assert.equal((await call(handler, 'GET', '/api/state')).json.theories.length, 1);
  await call(handler, 'POST', '/api/admin/ban/' + b.id, {}, adm);
  assert.equal((await call(handler, 'POST', '/api/board', { name: 'Bob', seen: '' }, auth(b.token))).status, 401);
  assert.equal((await call(handler, 'DELETE', '/api/admin/theory/' + a.id, {}, adm)).status, 200);
  assert.equal((await call(handler, 'GET', '/api/nothing')).status, 404);
});

test('registration is rate limited from the database', async () => {
  let last;
  for (let i = 0; i < 12; i++) last = await call(handler, 'POST', '/api/register', { name: 'x' + i }, { 'x-forwarded-for': '8.8.8.8' });
  assert.equal(last.status, 429);
});
