'use strict';
// Rebuilds catalog.json (the six title groups and the "main" list) from the title list inside public/index.html.
// Run `node tools/make-catalog.js` after adding or removing titles, so the server's score checks stay in step with the page.
const fs = require('node:fs'), path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
const code = html.match(/<script>([\s\S]*)<\/script>/)[1];
const mk = () => new Proxy(function () {}, { get: (t, k) => k === 'value' ? 'any' : k === Symbol.toPrimitive ? () => '0' : k === 'children' ? [] : k === 'getContext' ? () => new Proxy({}, { get: () => () => ({ addColorStop() {}, width: 10 }), set: () => true }) : k === 'classList' ? { toggle() {}, add() {}, remove() {} } : k === 'style' ? { setProperty() {} } : mk(), set: () => true, apply: () => mk() });
Object.assign(global, { document: { getElementById: () => mk(), body: { classList: { toggle() {}, add() {}, remove() {} } }, documentElement: { style: { setProperty() {} } }, createElement: () => mk(), fonts: null },
  localStorage: { getItem: () => null, setItem() {} }, window: global, innerWidth: 800, innerHeight: 600, addEventListener() {}, requestAnimationFrame() {}, setInterval() {}, setTimeout() {}, fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }) });
const out = new Function(code + ';return {total:D.length,main:MAIN.map(x=>x.id),groups:GR.slice(1).map(g=>g.map(x=>x.id))}')();
const groups = {};
out.groups.forEach((g, i) => { groups[i + 1] = g; });
fs.writeFileSync(path.join(__dirname, '../catalog.json'), JSON.stringify({ total: out.total, main: out.main, groups }));
console.log('catalog.json: ' + out.total + ' titles in ' + out.groups.length + ' groups (' + out.groups.map(g => g.length).join(', ') + '), ' + out.main.length + ' main titles');
process.exit(0);
