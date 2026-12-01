'use strict';
// Starts the real server on a temporary database and exercises every endpoint.
process.env.DATA_DIR = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'doom-'));
process.env.ADMIN_TOKEN = 'test-admin-secret';
process.env.BANNED_WORDS = 'badword';
const test = require('node:test'), assert = require('node:assert/strict');
const { server, computeScore } = require('../server.js');
const CAT = require('../catalog.json');
let base;
test.before(async () => { await new Promise(r => server.listen(0, r)); base = 'http://127.0.0.1:' + server.address().port; });
test.after(() => { server.closeAllConnections(); server.close(); });

const call = async (method, url, body, token, extra = {}) => {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch {}
  return { status: r.status, body: j };
};
const bits = ids => { const by = new Uint8Array(Math.ceil(CAT.total / 8)); ids.forEach(k => { by[k >> 3] |= 1 << (k & 7); }); return Buffer.from(by).toString('base64'); };
const G = (...gs) => [].concat(...gs.map(g => CAT.groups[g]));   // all titles in the given groups

test('static files and safety', async () => {
  const home = await fetch(base + '/');
  assert.equal(home.status, 200); assert.match(await home.text(), /Doom/);
  assert.equal((await fetch(base + '/media/bg1.jpg')).status, 200);
  assert.equal((await fetch(base + '/..%2fserver.js')).status, 403);
  assert.equal((await fetch(base + '/nope')).status, 404);
  assert.equal((await call('GET', '/healthz')).body.ok, true);
  assert.equal((await call('GET', '/api/healthz')).body.db, 'sqlite');
});

test('rank rules follow the tier table', () => {
  assert.equal(CAT.groups[1].length, 17);                                   // the 17 essentials
  assert.deepEqual(computeScore('', null), { pct: 0, rank: 'Unranked' });
  assert.equal(computeScore(bits(CAT.main.slice(0, 4)), null).rank, 'Unranked');
  assert.equal(computeScore(bits(CAT.main.slice(0, 5)), null).rank, 'Civilian');                  // Tier 1
  assert.equal(computeScore(bits(G(1)), null).rank, 'Defender');                                  // Tier 2
  assert.equal(computeScore(bits(G(1).concat(CAT.groups[2].slice(0, 14))), null).rank, 'Defender');
  assert.equal(computeScore(bits(G(1).concat(CAT.groups[2].slice(0, 15))), null).rank, 'Thunderbolt'); // Tier 3
  assert.equal(computeScore(bits(G(1, 2)), null).rank, 'The Fantastic Four');                     // Tier 4
  assert.equal(computeScore(bits(G(1, 2, 3)), null).rank, 'The X-Men');                           // Tier 5
  assert.equal(computeScore(bits(G(1, 2, 3, 4)), null).rank, 'Avenger');                          // Tier 6
  assert.equal(computeScore(bits(G(1, 2, 3, 4, 5)), null).rank, 'You Are Doom');                  // Tier 7
  assert.deepEqual(computeScore(bits(G(1, 2, 3, 4, 5, 6)), null), { pct: 100, rank: 'Watcher' }); // Tier 8
  assert.equal(computeScore(bits(G(1, 2, 3, 4, 5, 6)), 100).rank, 'The One Above All');
  assert.equal(computeScore(bits(G(1, 2, 3, 4, 5, 6)), 50).rank, 'The Living Tribunal');
  assert.deepEqual(computeScore(bits(G(1, 2, 3, 4, 5, 6)), 60), { pct: 92, rank: 'The Living Tribunal' }); // 4 missed questions = 8 points
  assert.notEqual(computeScore(bits(G(2, 3, 4, 5, 6)), null).rank, 'Watcher');                    // skipping the essentials blocks every tier above Civilian
});

test('accounts, board, friends, theories, reports, admin', async () => {
  const a = (await call('POST', '/api/register', { name: 'Alice' })).body;
  const b = (await call('POST', '/api/register', { name: 'Bob' })).body;
  assert.match(a.code, /^[A-Z2-9]{6}$/);
  assert.equal((await call('POST', '/api/register', { name: 'badword' })).status, 400);
  assert.equal((await call('POST', '/api/board', { name: 'x', seen: '' })).status, 401);

  // the server computes the score from the ticked titles, so a client cannot post a made-up percentage
  const r = await call('POST', '/api/board', { name: 'Alice', seen: bits(G(1, 2)), pct: 9999, rank: 'Hacker' }, a.token);
  assert.deepEqual(r.body, { pct: 30, rank: 'The Fantastic Four' });
  await call('POST', '/api/board', { name: 'Bob', seen: bits(CAT.main.slice(0, 6)) }, b.token);
  let st = (await call('GET', '/api/state')).body;
  assert.equal(st.board[0].name, 'Alice'); assert.equal(st.board[0].code, a.code); assert.equal(st.board.length, 2);
  assert.equal(st.votes, undefined);                                         // the polls are gone

  assert.equal((await call('PUT', '/api/theory', { text: '' }, a.token)).status, 400);
  assert.equal((await call('PUT', '/api/theory', { text: 'this has a badword in it' }, a.token)).status, 400);
  await call('PUT', '/api/theory', { text: 'Doom <b>wins</b>' }, a.token);
  st = (await call('GET', '/api/state')).body;
  assert.ok(!/[<>]/.test(st.theories[0].text)); // angle brackets are removed
  await call('PUT', '/api/theory-votes', { votes: { ['t_' + a.id]: 5, ['t_' + b.id]: 3 } }, b.token);
  await call('PUT', '/api/theory-votes', { votes: { ['t_' + a.id]: 5 } }, a.token); // own theory: ignored
  st = (await call('GET', '/api/state')).body;
  assert.deepEqual(st.tvotes, [{ ['t_' + a.id]: 5 }]);

  // three different people reporting hides the theory
  const c = (await call('POST', '/api/register', { name: 'Cy' })).body, d = (await call('POST', '/api/register', { name: 'Di' })).body;
  for (const u of [b, c, d]) await call('POST', '/api/report', { id: a.id }, u.token);
  assert.equal((await call('GET', '/api/state')).body.theories.length, 0);

  assert.equal((await call('GET', '/api/admin/stats')).status, 403);
  assert.equal((await call('GET', '/api/admin/stats', null, null, { 'x-admin-token': 'wrong' })).status, 403);
  const adm = { 'x-admin-token': 'test-admin-secret' };
  assert.equal((await call('GET', '/api/admin/stats', null, null, adm)).body.hidden, 1);
  await call('POST', '/api/admin/unhide/' + a.id, null, null, adm);
  assert.equal((await call('GET', '/api/state')).body.theories.length, 1);
  await call('POST', '/api/admin/ban/' + b.id, null, null, adm);
  assert.equal((await call('POST', '/api/board', { name: 'Bob', seen: '' }, b.token)).status, 401);
});

test('rate limit on registration', async () => {
  let last;
  for (let i = 0; i < 12; i++) last = await call('POST', '/api/register', { name: 'x' + i });
  assert.equal(last.status, 429);
});
