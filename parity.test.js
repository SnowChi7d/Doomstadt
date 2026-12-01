'use strict';
// Checks that the server's score and rank always match what the page itself calculates.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
process.env.DATA_DIR = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'doomp-'));
const { computeScore } = require('../server.js');
test('page and server agree', () => {
  const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  const code = html.match(/<script>([\s\S]*)<\/script>/)[1];
  const mk = () => new Proxy(function () {}, { get: (t, k) => k === 'value' ? 'any' : k === Symbol.toPrimitive ? () => '0' : k === 'children' ? [] : k === 'getContext' ? () => new Proxy({}, { get: () => () => ({ addColorStop() {}, width: 10 }), set: () => true }) : k === 'classList' ? { toggle() {}, add() {}, remove() {} } : k === 'style' ? { setProperty() {} } : mk(), set: () => true, apply: () => mk() });
  Object.assign(global, { document: { getElementById: () => mk(), body: { classList: { toggle() {}, add() {}, remove() {} } }, documentElement: { style: { setProperty() {} } }, createElement: () => mk() },
    localStorage: { getItem: () => null, setItem() {} }, window: global, innerWidth: 800, innerHeight: 600, addEventListener() {}, requestAnimationFrame() {}, setInterval() {}, setTimeout() {}, fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }) });
  const page = new Function(code + ';return {ST,stats,D,CORE,EXTRA}')();
  const rnd = (n) => { let s = n; return () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296; };
  const r = rnd(7);
  for (let i = 0; i < 300; i++) {
    const p = r();
    page.ST.seen = {}; const ids = [];
    page.D.forEach(x => { if (r() < (i % 3 === 0 ? 1 : p)) { page.ST.seen[x.id] = 1; ids.push(x.id); } });
    page.ST.quiz = i % 4 === 0 ? undefined : [0, 30, 50, 60, 70, 100][i % 6]; if (page.ST.quiz === undefined) delete page.ST.quiz;
    const by = new Uint8Array(Math.ceil(page.D.length / 8)); ids.forEach(k => { by[k >> 3] |= 1 << (k & 7); });
    const a = page.stats(), b = computeScore(Buffer.from(by).toString('base64'), page.ST.quiz == null ? null : page.ST.quiz);
    assert.equal(b.pct, a.pct, 'pct case ' + i); assert.equal(b.rank, a.rank, 'rank case ' + i);
  }
});
