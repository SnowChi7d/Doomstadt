'use strict';
// Postgres adapter, used on Vercel (works with Neon, Supabase or any Postgres).
// The `pg` package is only loaded inside connect(), so the local SQLite server needs no npm install.
const toPg = sql => { let i = 0; return sql.replace(/\?/g, () => '$' + (++i)); }; // our SQL uses ?, Postgres wants $1, $2 ...

function fromPool(pool) {
  return {
    kind: 'postgres',
    async get(sql, p = []) { return (await pool.query(toPg(sql), p)).rows[0]; },
    async all(sql, p = []) { return (await pool.query(toPg(sql), p)).rows; },
    async run(sql, p = []) { await pool.query(toPg(sql), p); },
    async exec(sql) { await pool.query(sql); }
  };
}

function connect(url) {
  const { Pool } = require('pg');
  const local = /localhost|127\.0\.0\.1/.test(url);
  const opts = { connectionString: url, max: 1, idleTimeoutMillis: 10000, connectionTimeoutMillis: 8000 }; // one connection per serverless instance
  if (!/sslmode=/.test(url) && !local) opts.ssl = true;
  return fromPool(new Pool(opts));
}
module.exports = { toPg, fromPool, connect };
