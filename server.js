'use strict';
/**
 * Doom Readiness: plain Node server (API + static files) with a SQLite file.
 * Use this to run locally or on any host that has a disk. On Vercel the same logic runs
 * as functions in /api with Postgres instead (see README). No npm packages needed here.
 * Requires Node 22.13 or newer (built-in node:sqlite).
 *
 * Environment variables (all optional):
 *   PORT          port to listen on (default 3000)
 *   DATA_DIR      folder for the SQLite file (default ./data). Put it on a persistent disk in production.
 *   ADMIN_TOKEN   secret for /api/admin/*. Admin is switched off when empty.
 *   BANNED_WORDS  comma-separated words rejected in names and theories
 *   TRUST_PROXY   set to 1 behind a proxy so client IPs are read from x-forwarded-for
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { dispatch, computeScore } = require('./lib/core');
const sqlite = require('./lib/db-sqlite');

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const PUBLIC_DIR = path.join(__dirname, 'public');
const db = sqlite.open(DATA_DIR);

function clientIp(req) {
  if (TRUST_PROXY && req.headers['x-forwarded-for']) return String(req.headers['x-forwarded-for']).split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}
function readBody(req) {
  return new Promise((resolve) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > 30000) { resolve({ tooBig: true }); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { resolve({ bad: true }); } });
    req.on('error', () => resolve({ bad: true }));
  });
}
function send(res, status, body, headers = {}) {
  const isJson = typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(status, { 'Content-Type': isJson ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', ...headers });
  res.end(isJson ? JSON.stringify(body) : body);
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.mp4': 'video/mp4', '.mp3': 'audio/mpeg', '.txt': 'text/plain; charset=utf-8' };

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return send(res, 403, 'Forbidden');
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'Not found');
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Content-Length': st.size,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/') || url.pathname === '/healthz') {
      let body = {};
      if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
        body = await readBody(req);
        if (body.tooBig) return send(res, 413, { error: 'Request too large.' });
        if (body.bad) return send(res, 400, { error: 'Invalid JSON.' });
      }
      const out = await dispatch(db, { method: req.method, url: req.url, body, headers: req.headers, ip: clientIp(req) });
      return send(res, out.status, out.json, out.headers || {});
    }
    if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res, url.pathname);
    return send(res, 405, { error: 'Method not allowed' });
  } catch (e) {
    console.error(e);
    send(res, 500, { error: 'Server error' });
  }
});

if (require.main === module) {
  server.listen(PORT, () => console.log('Doom Readiness listening on port ' + PORT + ', data in ' + DATA_DIR));
}
module.exports = { server, computeScore, db };
