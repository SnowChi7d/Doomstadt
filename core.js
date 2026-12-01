'use strict';
/**
 * All backend logic, independent of where it runs. Used by:
 *   server.js      (plain Node server, SQLite)
 *   api/*.js       (Vercel functions, Postgres) through lib/vercel.js
 * It only talks to the database through db.get / db.all / db.run / db.exec.
 */
const crypto = require('node:crypto');
const CAT = require('../catalog.json');
const SCHEMA = require('./schema');

const BANNED = () => (process.env.BANNED_WORDS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
const ADMIN_TOKEN = () => process.env.ADMIN_TOKEN || '';

// ---------------------------------------------------------------- scoring (mirrors the page, so scores cannot be faked)
// The title list is split into six groups (see catalog.json). Ranks follow the tiers; the percentage is
// titles ticked out of all titles, minus 2 points per missed quiz question.
function computeScore(seenB64, quiz) {
  const buf = Buffer.from(seenB64 || '', 'base64');
  const has = id => (id >> 3) < buf.length && ((buf[id >> 3] >> (id & 7)) & 1) === 1;
  const groups = CAT.groups;
  let n = 0;
  for (let g = 1; g <= 6; g++) n += groups[g].filter(has).length;
  const main = CAT.main.filter(has).length;                 // core MCU list plus the essentials
  const rest = groups[2].filter(has).length;                // the rest of the MCU
  const done = g => groups[g].every(has);
  const upTo = k => { for (let g = 1; g <= k; g++) if (!done(g)) return false; return true; };
  const base = n / CAT.total * 100;
  const failed = quiz == null ? 0 : 10 - quiz / 10;
  const pct = Math.max(0, Math.round((base - 2 * failed) * 10) / 10);
  let rank = 'Unranked';
  if (main >= 5) rank = 'Civilian';                         // Tier 1: any 5 main titles
  if (done(1)) rank = 'Defender';                           // Tier 2: all 17 essentials
  if (done(1) && rest >= 15) rank = 'Thunderbolt';          // Tier 3: essentials plus 15 other MCU titles
  if (upTo(2)) rank = 'The Fantastic Four';                 // Tier 4: the full MCU
  if (upTo(3)) rank = 'The X-Men';                          // Tier 5: plus retconned
  if (upTo(4)) rank = 'Avenger';                            // Tier 6: plus pre-MCU and other worlds
  if (upTo(5)) rank = 'You Are Doom';                       // Tier 7: plus animation
  const all = upTo(6);
  if (all) rank = 'Watcher';                                // Tier 8: plus stage, parks and comics (100%)
  if (all && quiz != null) {
    if (quiz >= 70) rank = 'The One Above All';
    else if (quiz >= 50) rank = 'The Living Tribunal';
  }
  return { pct, rank };
}

// ---------------------------------------------------------------- helpers
const sha256 = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const httpError = (status, message) => Object.assign(new Error(message), { status });

function cleanText(s, max) {
  return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
function checkWords(s) {
  const low = s.toLowerCase();
  if (BANNED().some(w => low.includes(w))) throw httpError(400, 'That text is not allowed.');
}

let schemaReady = new WeakMap();
async function ensureSchema(db) {
  if (!schemaReady.has(db)) {
    schemaReady.set(db, (async () => {
      try { await db.exec(SCHEMA); }
      catch (e) { await new Promise(r => setTimeout(r, 300)); await db.exec(SCHEMA); } // two cold starts creating tables at once: retry once
    })());
  }
  try { await schemaReady.get(db); } catch (e) { schemaReady.delete(db); throw e; }
}

// Rate limits live in the database, so they hold even when many serverless instances are running.
async function limit(db, key, max, windowMs) {
  const t = Date.now();
  await db.run('INSERT INTO hits (k, ts) VALUES (?, ?)', [key, t]);
  const r = await db.get('SELECT COUNT(*) AS n FROM hits WHERE k = ? AND ts > ?', [key, t - windowMs]);
  if (Number(r.n) > max) throw httpError(429, 'Too many requests. Slow down a little.');
  if (Math.random() < 0.02) await db.run('DELETE FROM hits WHERE ts < ?', [t - 3600e3]);
}

async function makeCode(db) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no look-alike characters
  for (let tries = 0; tries < 50; tries++) {
    let c = '';
    for (let i = 0; i < 6; i++) c += chars[crypto.randomInt(chars.length)];
    if (!(await db.get('SELECT 1 AS x FROM users WHERE code = ?', [c]))) return c;
  }
  throw httpError(500, 'Could not create a friend code.');
}

async function authUser(db, headers) {
  const m = /^Bearer\s+([A-Za-z0-9_-]{20,100})$/.exec(headers.authorization || '');
  if (!m) throw httpError(401, 'unauthorized');
  const u = await db.get('SELECT * FROM users WHERE token_hash = ?', [sha256(m[1])]);
  if (!u || Number(u.banned)) throw httpError(401, 'unauthorized');
  return u;
}

function requireAdmin(headers) {
  const a = Buffer.from(sha256(headers['x-admin-token'] || '')), b = Buffer.from(sha256(ADMIN_TOKEN()));
  if (!ADMIN_TOKEN() || !crypto.timingSafeEqual(a, b)) throw httpError(403, 'Forbidden.');
}

// ---------------------------------------------------------------- routes
// each handler gets { db, body, headers, ip } and returns the JSON to send
const routes = {
  'POST /api/register': async ({ db, body, ip }) => {
    await limit(db, 'reg:' + sha256(ip).slice(0, 16), 10, 3600e3);
    const name = cleanText(body.name, 20) || 'Agent';
    checkWords(name);
    const token = crypto.randomBytes(32).toString('base64url');
    const id = crypto.randomBytes(9).toString('base64url');
    const code = await makeCode(db), t = Date.now();
    await db.run('INSERT INTO users (id, token_hash, code, name, created, updated) VALUES (?,?,?,?,?,?)', [id, sha256(token), code, name, t, t]);
    return { id, token, code };
  },

  'POST /api/board': async ({ db, body, headers }) => {
    const u = await authUser(db, headers); await limit(db, 'w:' + u.id, 60, 60e3);
    const name = cleanText(body.name, 20) || u.name;
    checkWords(name);
    const seen = typeof body.seen === 'string' && /^[A-Za-z0-9+/=]{0,200}$/.test(body.seen) ? body.seen : '';
    let quiz = body.quiz == null ? null : Math.round(Number(body.quiz));
    if (quiz != null && !(quiz >= 0 && quiz <= 100)) quiz = null;
    if (quiz != null) quiz = Math.round(quiz / 10) * 10;
    const { pct, rank } = computeScore(seen, quiz);
    await db.run('UPDATE users SET name = ?, seen = ?, quiz = ?, pct = ?, rank_name = ?, updated = ? WHERE id = ?', [name, seen, quiz, pct, rank, Date.now(), u.id]);
    return { pct, rank };
  },

  'GET /api/state': async ({ db }) => {
    const board = (await db.all('SELECT id, name, pct, rank_name, code FROM users WHERE banned = 0 AND pct > 0 ORDER BY pct DESC LIMIT 5000'))
      .map(r => ({ id: r.id, name: r.name, pct: Number(r.pct), rank: r.rank_name, code: r.code }));
    const theories = (await db.all('SELECT t.user_id AS id, t.body AS body, u.name AS name FROM theories t JOIN users u ON u.id = t.user_id WHERE t.hidden = 0 AND u.banned = 0 ORDER BY t.updated DESC LIMIT 500'))
      .map(r => ({ id: r.id, text: r.body, name: r.name }));
    const byVoter = {};
    for (const r of await db.all('SELECT voter_id, author_id, score FROM theory_votes')) {
      (byVoter[r.voter_id] = byVoter[r.voter_id] || {})['t_' + r.author_id] = Number(r.score);
    }
    return { board, theories, tvotes: Object.values(byVoter) };
  },

  'PUT /api/theory': async ({ db, body, headers }) => {
    const u = await authUser(db, headers); await limit(db, 'w:' + u.id, 60, 60e3);
    const text = cleanText(body.text, 160);
    if (!text) throw httpError(400, 'Write something first.');
    checkWords(text);
    await db.run('INSERT INTO theories (user_id, body, updated) VALUES (?,?,?) ON CONFLICT (user_id) DO UPDATE SET body = excluded.body, updated = excluded.updated', [u.id, text, Date.now()]);
    return { ok: true };
  },

  'PUT /api/theory-votes': async ({ db, body, headers }) => {
    const u = await authUser(db, headers); await limit(db, 'w:' + u.id, 120, 60e3);
    const votes = body.votes && typeof body.votes === 'object' ? body.votes : {};
    const authors = new Set((await db.all('SELECT user_id FROM theories LIMIT 1000')).map(r => r.user_id));
    const mine = {};
    for (const r of await db.all('SELECT author_id, score FROM theory_votes WHERE voter_id = ?', [u.id])) mine[r.author_id] = Number(r.score);
    for (const k of Object.keys(votes).slice(0, 200)) {
      const m = /^t_([A-Za-z0-9_-]{1,40})$/.exec(k), s = Number(votes[k]);
      if (!m || m[1] === u.id || !Number.isInteger(s) || s < 1 || s > 5 || !authors.has(m[1]) || mine[m[1]] === s) continue; // only changed, valid votes are written
      await db.run('INSERT INTO theory_votes (voter_id, author_id, score) VALUES (?,?,?) ON CONFLICT (voter_id, author_id) DO UPDATE SET score = excluded.score', [u.id, m[1], s]);
    }
    return { ok: true };
  },

  'POST /api/report': async ({ db, body, headers }) => {
    const u = await authUser(db, headers); await limit(db, 'w:' + u.id, 30, 60e3);
    const id = cleanText(body.id, 40);
    if (!id || id === u.id) throw httpError(400, 'Nothing to report.');
    await db.run('INSERT INTO reports (reporter_id, author_id) VALUES (?,?) ON CONFLICT DO NOTHING', [u.id, id]);
    const n = Number((await db.get('SELECT COUNT(*) AS n FROM reports WHERE author_id = ?', [id])).n);
    if (n >= 3) await db.run('UPDATE theories SET hidden = 1 WHERE user_id = ?', [id]); // hidden after 3 different reporters
    return { ok: true };
  },

  'GET /api/healthz': async ({ db }) => { await db.get('SELECT 1 AS x'); return { ok: true, db: db.kind }; }
};

// Admin endpoints: send the header  x-admin-token: <ADMIN_TOKEN>
const adminRoutes = [
  ['GET', /^\/api\/admin\/stats$/, async db => ({
    users: Number((await db.get('SELECT COUNT(*) AS n FROM users')).n),
    theories: Number((await db.get('SELECT COUNT(*) AS n FROM theories')).n),
    hidden: Number((await db.get('SELECT COUNT(*) AS n FROM theories WHERE hidden = 1')).n)
  })],
  ['DELETE', /^\/api\/admin\/theory\/([A-Za-z0-9_-]{1,40})$/, async (db, m) => { await db.run('DELETE FROM theories WHERE user_id = ?', [m[1]]); return { ok: true }; }],
  ['POST', /^\/api\/admin\/ban\/([A-Za-z0-9_-]{1,40})$/, async (db, m) => { await db.run('UPDATE users SET banned = 1 WHERE id = ?', [m[1]]); return { ok: true }; }],
  ['POST', /^\/api\/admin\/unhide\/([A-Za-z0-9_-]{1,40})$/, async (db, m) => {
    await db.run('UPDATE theories SET hidden = 0 WHERE user_id = ?', [m[1]]);
    await db.run('DELETE FROM reports WHERE author_id = ?', [m[1]]);
    return { ok: true };
  }]
];

/**
 * dispatch(db, { method, url, body, headers, ip }) -> { status, json, headers }
 * Never throws: errors become { status, json: { error } }.
 */
async function dispatch(db, req) {
  try {
    const pathname = new URL(req.url, 'http://localhost').pathname.replace(/^\/healthz$/, '/api/healthz');
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    if (JSON.stringify(body).length > 20000) throw httpError(413, 'Request too large.');
    const headers = {};
    for (const [k, v] of Object.entries(req.headers || {})) headers[k.toLowerCase()] = Array.isArray(v) ? v[0] : v;
    await ensureSchema(db);
    const ctx = { db, body, headers, ip: req.ip || 'unknown' };
    const key = req.method + ' ' + pathname;
    if (routes[key]) {
      const json = await routes[key](ctx);
      // the public state is the same for everyone, so a CDN may keep it for a few seconds
      return { status: 200, json, headers: key === 'GET /api/state' ? { 'Cache-Control': 'public, s-maxage=5, stale-while-revalidate=15' } : { 'Cache-Control': 'no-store' } };
    }
    if (pathname.startsWith('/api/admin/')) {
      requireAdmin(headers);
      for (const [method, re, fn] of adminRoutes) {
        const m = re.exec(pathname);
        if (method === req.method && m) return { status: 200, json: await fn(db, m), headers: { 'Cache-Control': 'no-store' } };
      }
    }
    return { status: pathname.startsWith('/api/') ? 404 : 405, json: { error: pathname.startsWith('/api/') ? 'Not found' : 'Method not allowed' } };
  } catch (e) {
    const status = e.status || 500;
    if (status === 500) console.error(e);
    return { status, json: { error: status === 500 ? 'Server error' : e.message } };
  }
}

module.exports = { computeScore, dispatch, SCHEMA, CAT, httpError };
