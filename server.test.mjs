import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from './server.mjs';
const row = (id, lic) => ({ id, name: 'Song ' + id, artist_name: 'Ann', duration: 200, license_ccurl: `http://creativecommons.org/licenses/${lic}/3.0/`, audio: `https://prod-1.storage.jamendo.com/?trackid=${id}`, shareurl: `https://www.jamendo.com/track/${id}` });
const fake = async u => { u = new URL(u); if (u.hostname.includes('storage')) return new Response('sound', { headers: { 'content-length': '5' } });
  const id = u.searchParams.get('id'), rows = id ? [{ ...row(id, id === '2' ? 'by-nd' : 'by'), ...(id === '3' && { audio: 'https://evil.example/x' }) }] : [row('1', 'by'), row('5', 'by-nc')];
  return Response.json({ headers: { status: 'success' }, results: rows }); };
const run = async (opts, fn) => { const s = app({ JAMENDO_CLIENT_ID: 'x', FETCH: fake, OPEN: true, ...opts }); await new Promise(r => s.listen(0, '127.0.0.1', r)); try { await fn(`http://127.0.0.1:${s.address().port}`); } finally { s.closeAllConnections(); s.close(); } };
test('search and song loading', () => run({}, async b => {
  assert.equal((await (await fetch(b + '/api/search?q=a')).json()).songs.length, 2);
  assert.equal((await (await fetch(b + '/api/search?q=a&paid=1')).json()).songs.length, 1);
  assert.equal((await fetch(b + '/api/search?q=')).status, 400);
  assert.equal(await (await fetch(b + '/api/audio/jamendo:1')).text(), 'sound');
}));
test('refuses songs that cannot be mixed, other hosts and bad ids', () => run({}, async b => {
  assert.equal((await fetch(b + '/api/audio/jamendo:2')).status, 403);
  assert.equal((await fetch(b + '/api/audio/jamendo:3')).status, 403);
  assert.equal((await fetch(b + '/api/audio/jamendo:..%2f')).status, 404);
}));
test('passcode', () => run({ OPEN: false, APP_PASSCODE: 'open:sesame' }, async b => {
  assert.equal((await fetch(b + '/')).status, 401);
  assert.equal((await fetch(b + '/', { headers: { authorization: 'Basic ' + btoa('dj:open:sesame') } })).status, 200);
}));
test('stays shut when no passcode is set online', () => run({ OPEN: false }, async b => { assert.equal((await fetch(b + '/')).status, 503); }));
test('serves only the files in public', () => run({}, async b => {
  assert.equal((await fetch(b + '/js/app.js')).status, 200);
  for (const p of ['/server.mjs', '/..%2fserver.mjs', '/js/', '/%2e%2e/package.json']) assert.equal((await fetch(b + p)).status, 404);
}));
test('after too many wrong passcodes even the right one has to wait', () => run({ OPEN: false, APP_PASSCODE: 'party' }, async b => {
  const ask = p => fetch(b + '/', { headers: { authorization: 'Basic ' + btoa('x:' + p) } }).then(r => r.status); await Promise.all(Array.from({ length: 65 }, (_, i) => ask('bad' + i)));
  assert.equal(await ask('party'), 429); assert.equal((await fetch(b + '/health')).status, 200);
}));
