'use strict';
// SQLite adapter (Node's built-in node:sqlite). Used by server.js for local runs and any host with a disk.
const fs = require('node:fs'), path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

function open(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const raw = new DatabaseSync(path.join(dir, 'doom.db'));
  raw.exec('PRAGMA journal_mode = WAL;');
  return wrap(raw);
}
function wrap(raw) {
  return {
    kind: 'sqlite',
    raw,
    async get(sql, p = []) { return raw.prepare(sql).get(...p); },
    async all(sql, p = []) { return raw.prepare(sql).all(...p); },
    async run(sql, p = []) { raw.prepare(sql).run(...p); },
    async exec(sql) { raw.exec(sql); }
  };
}
module.exports = { open, wrap };
