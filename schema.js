'use strict';
// One schema for both databases. Only plain SQL that SQLite and Postgres both understand.
module.exports = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT 'Agent',
  seen TEXT NOT NULL DEFAULT '',
  quiz INTEGER,
  pct DOUBLE PRECISION NOT NULL DEFAULT 0,
  rank_name TEXT NOT NULL DEFAULT 'Unranked',
  banned INTEGER NOT NULL DEFAULT 0,
  created BIGINT NOT NULL,
  updated BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS users_token ON users(token_hash);
CREATE INDEX IF NOT EXISTS users_pct ON users(pct DESC);
CREATE TABLE IF NOT EXISTS theories (
  user_id TEXT PRIMARY KEY,
  body TEXT NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0,
  updated BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS theory_votes (
  voter_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  score INTEGER NOT NULL,
  PRIMARY KEY (voter_id, author_id)
);
CREATE TABLE IF NOT EXISTS reports (
  reporter_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  PRIMARY KEY (reporter_id, author_id)
);
CREATE TABLE IF NOT EXISTS hits (k TEXT NOT NULL, ts BIGINT NOT NULL);
CREATE INDEX IF NOT EXISTS hits_k ON hits(k, ts);
`;
