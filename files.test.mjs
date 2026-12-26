// The personal app: no sign-in, one shared library, and own sound files kept online
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { MOST } from './files.mjs';
import { localFiles } from './local-files.mjs';
import { app } from './server.mjs';
let localDb, skip = false; try { ({ localDb } = await import('./local-db.mjs')); } catch { skip = 'needs Node 22.5 or later'; }

const ID = 'own:' + 'a'.repeat(24), OTHER = 'own:' + 'b'.repeat(24);
async function run(opts, fn) {
  const folder = mkdtempSync(join(tmpdir(), 'dj-files-')), s = app({ OPEN: true, FILES: localFiles(folder), ...opts }); await new Promise(r => s.listen(0, '127.0.0.1', r)); const b = `http://localhost:${s.address().port}`;
  const ask = (path, method = 'GET', body, headers = {}) => fetch(b + path, { method, body, headers: { origin: b, ...headers } }); try { await fn(ask, b); } finally { s.closeAllConnections(); s.close(); rmSync(folder, { recursive: true }); }
}
test('a file goes up, is listed, comes back the same, and can be deleted', () => run({}, async ask => {
  const sound = crypto.getRandomValues(new Uint8Array(5000)); assert.equal((await ask('/api/files/' + ID, 'PUT', sound)).status, 200);
  const l = await (await ask('/api/files')).json(); assert.deepEqual(l.files, { [ID]: 5000 }); assert.equal(l.on, true);
  assert.deepEqual(new Uint8Array(await (await ask('/api/files/' + ID)).arrayBuffer()), sound); assert.equal((await ask('/api/files/' + OTHER)).status, 404);
  assert.equal((await ask('/api/files/' + ID, 'DELETE')).status, 200); assert.deepEqual((await (await ask('/api/files')).json()).files, {});
}));
test('other sites, odd names, large files and a full store are refused', () => run({}, async ask => {
  for (const m of ['PUT', 'DELETE']) assert.equal((await ask('/api/files/' + ID, m, m === 'PUT' ? 'x' : undefined, { origin: 'https://evil.example' })).status, 403);
  for (const n of ['own:short', 'other', 'own:' + 'z'.repeat(24), ID + '/..']) assert.equal((await ask('/api/files/' + n, 'PUT', 'x')).status, 404); assert.equal((await ask('/api/files/' + ID, 'PUT')).status, 400);
}));
test('uploads stop before the free storage runs out', async () => {
  const kept = [], FILES = { list: async ({ cursor }) => (cursor ? { truncated: false, objects: [{ key: OTHER, size: 10 }] } : { truncated: true, cursor: 'x', objects: [{ key: 'own:' + 'c'.repeat(24), size: MOST.all - 14 }] }), put: async k => kept.push(k) };
  await run({ FILES }, async ask => { assert.equal((await ask('/api/files/' + ID, 'PUT', '12345')).status, 507); assert.equal((await ask('/api/files/' + ID, 'PUT', '1234')).status, 200); assert.equal((await ask('/api/files/' + OTHER, 'PUT', '12345678901234')).status, 200, 'the old copy does not count twice'); assert.equal(kept.length, 2); });
});
test('without storage, or with accounts on, files stay off; the passcode guards them', async () => {
  for (const o of [{ FILES: undefined }, { ACCOUNTS: 'on' }]) await run(o, async ask => { assert.deepEqual(await (await ask('/api/files')).json(), { on: false }); assert.equal((await ask('/api/files/' + ID, 'PUT', 'x')).status, 503); });
  await run({ OPEN: false, APP_PASSCODE: 'open' }, async ask => { for (const p of ['/api/files', '/api/files/' + ID, '/api/account', '/api/sync?since=0']) assert.equal((await ask(p)).status, 401, p); assert.equal((await ask('/api/files', 'GET', undefined, { authorization: 'Basic ' + btoa('x:open') })).status, 200); });
});
test('the personal app syncs without signing in, and has no accounts', { skip }, () => run({ DB: skip ? null : localDb() }, async ask => {
  const post = (p, body, headers) => ask('/api/' + p, 'POST', JSON.stringify(body), { 'content-type': 'application/json', ...headers }), records = [{ id: 'setting/event', updated: 5, data: '{"type":"club"}' }];
  assert.equal((await (await ask('/api/account')).json()).personal, true); assert.equal((await post('sync', { records })).status, 200); assert.equal((await (await ask('/api/sync?since=0')).json()).records[0].data, '{"type":"club"}');
  assert.equal((await post('sync', { records }, { origin: 'https://evil.example' })).status, 403); for (const p of ['account/signup/start', 'account/signin/start', 'account/recover/start', 'account/delete']) assert.equal((await post(p, { name: 'x' })).status, 404, p);
}));
