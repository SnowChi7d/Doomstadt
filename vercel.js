'use strict';
// Adapts Vercel's (req, res) functions to lib/core.js. Every file in /api re-exports this handler.
const { dispatch, httpError } = require('./core');

let cached;
function defaultGetDb() {
  if (!cached) {
    const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    if (!url) throw httpError(503, 'Database is not configured. Set DATABASE_URL in Vercel.');
    cached = require('./db-pg').connect(url);
  }
  return cached;
}

function makeHandler(getDb) {
  return async function handler(req, res) {
    let out;
    try {
      const db = getDb();
      let body = req.body;
      if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
      const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
      const ip = String(req.headers['x-real-ip'] || fwd || (req.socket && req.socket.remoteAddress) || 'unknown');
      out = await dispatch(db, { method: req.method, url: req.url || '/', body: body || {}, headers: req.headers || {}, ip });
    } catch (e) {
      out = { status: e.status || 500, json: { error: e.status ? e.message : 'Server error' } };
      if (!e.status) console.error(e);
    }
    res.statusCode = out.status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    for (const [k, v] of Object.entries(out.headers || {})) res.setHeader(k, v);
    res.end(JSON.stringify(out.json));
  };
}

module.exports = makeHandler(defaultGetDb);
module.exports.makeHandler = makeHandler;
