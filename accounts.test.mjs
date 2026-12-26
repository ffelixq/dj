import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { LIMITS } from './accounts.mjs';
import { cbor, plainSignature } from './passkey.mjs';
import { app } from './server.mjs';
import { pack, Sync, unpack } from './public/js/sync.js';
let localDb; try { ({ localDb } = await import('./local-db.mjs')); } catch { /* Node without node:sqlite */ }
const skip = !localDb && 'needs node:sqlite'; LIMITS.tries = 1e4;
const sha = b => createHash('sha256').update(b).digest(), b64 = b => Buffer.from(b).toString('base64url');

// A pretend device that holds one passkey
const head = (major, n) => (n < 24 ? Buffer.from([major << 5 | n]) : n < 256 ? Buffer.from([major << 5 | 24, n]) : Buffer.from([major << 5 | 25, n >> 8, n & 255]));
const cb = v => (typeof v === 'number' ? (v >= 0 ? head(0, v) : head(1, -1 - v)) : typeof v === 'string' ? Buffer.concat([head(3, v.length), Buffer.from(v)]) : v instanceof Map ? Buffer.concat([head(5, v.size), ...[...v].flatMap(([k, x]) => [cb(k), cb(x)])]) : Buffer.concat([head(2, v.length), v]));
class Device {
  constructor(origin, { rsa = false } = {}) { this.origin = origin; this.rsa = rsa; this.id = randomBytes(32); this.count = 0; this.flags = 0x05; this.pair = rsa ? generateKeyPairSync('rsa', { modulusLength: 2048 }) : generateKeyPairSync('ec', { namedCurve: 'P-256' }); }
  client(type, challenge, more) { return Buffer.from(JSON.stringify({ type, challenge, origin: this.origin, crossOrigin: false, ...more })); }
  data(rpId, flags) { const n = Buffer.alloc(4); n.writeUInt32BE(this.count); return Buffer.concat([sha(rpId), Buffer.from([flags]), n]); }
  make({ publicKey: k }, { client = {}, flags = this.flags, alg } = {}) {
    this.user = k.user.id; const j = this.pair.publicKey.export({ format: 'jwk' }), d = s => Buffer.from(s, 'base64url');
    const cose = this.rsa ? new Map([[1, 3], [3, alg ?? -257], [-1, d(j.n)], [-2, d(j.e)]]) : new Map([[1, 2], [3, alg ?? -7], [-1, 1], [-2, d(j.x)], [-3, d(j.y)]]);
    const auth = Buffer.concat([this.data(k.rp.id, flags | 0x40), Buffer.alloc(16), Buffer.from([0, 32]), this.id, cb(cose)]);
    return { id: b64(this.id), response: { clientDataJSON: b64(this.client('webauthn.create', k.challenge, client)), attestationObject: b64(cb(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', auth]]))) } };
  }
  use({ publicKey: k }, { client = {}, flags = this.flags, rpId = k.rpId, still = false, spoil } = {}) {
    if (!still) this.count++; const c = this.client('webauthn.get', k.challenge, client), a = this.data(rpId, flags), s = sign('sha256', Buffer.concat([a, sha(c)]), this.pair.privateKey); if (spoil) s[s.length - 1] ^= 1;
    return { id: b64(this.id), response: { clientDataJSON: b64(c), authenticatorData: b64(a), signature: b64(s), userHandle: this.user } };
  }
}
const run = async (fn, opts = {}) => { const DB = localDb(), s = app({ OPEN: true, DB, ACCOUNTS: 'on', ...opts }); await new Promise(r => s.listen(0, '127.0.0.1', r)); try { await fn(`http://localhost:${s.address().port}`, DB); } finally { s.closeAllConnections(); s.close(); } };
// A pretend browser: keeps the cookie and sends what a real one sends
const browser = (base, more = {}) => { let jar = ''; const ask = async (path, body, headers = {}) => {
  const r = await fetch(`${base}/api/${path}`, { method: body ? 'POST' : 'GET', headers: { ...(body && { 'content-type': 'application/json', origin: base, 'sec-fetch-site': 'same-origin' }), cookie: jar, ...more, ...headers }, body: body && JSON.stringify(body) });
  const c = r.headers.get('set-cookie'); if (c) jar = c.split(';')[0]; return { status: r.status, set: c, body: await r.json() }; }; ask.jar = () => jar; return ask; };
const join = async (base, name = 'Ann', o) => { const ask = browser(base), dev = new Device(base, o), start = (await ask('account/signup/start', { name })).body, r = await ask('account/signup/finish', { name, credential: dev.make(start) }); assert.equal(r.status, 200, JSON.stringify(r.body)); return { ask, dev, code: r.body.code, id: r.body.user.id, first: r }; };
const signin = async (ask, dev, o) => ask('account/signin/finish', { credential: dev.use((await ask('account/signin/start', {})).body, o) });
const rows = async (DB, id) => { let n = 0; for (const { name } of (await DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT IN ('d1_migrations')").all()).results) n += (await DB.prepare(`SELECT * FROM ${name}`).all()).results.filter(r => JSON.stringify(r).includes(id)).length; return n; };
const rec = (id, updated, data = '{"title":"x"}') => ({ id, updated, data });

for (const rsa of [false, true]) test(`sign up, out and in with ${rsa ? 'RS256' : 'ES256'}`, { skip }, () => run(async (b, DB) => {
  const { ask, dev, code, first } = await join(b, '  Ann  ', { rsa });
  assert.match(first.set, /^__Host-dj=[\w-]{43}; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=\d+$/); assert.equal(first.body.user.name, 'Ann'); assert.match(code, /^([0-9A-Z]{4}-){5}[0-9A-Z]{4}$/);
  const dump = JSON.stringify([(await DB.prepare('SELECT * FROM users').all()).results, (await DB.prepare('SELECT * FROM sessions').all()).results]); assert.ok(!dump.includes(code) && !dump.includes(ask.jar().split('=')[1]));
  const old = ask.jar(); await ask('account/signout', {}); assert.equal((await ask('account')).body.user, undefined); assert.equal((await browser(b, { cookie: old })('account')).body.user, undefined);
  assert.equal((await signin(ask, dev)).body.user.name, 'Ann');
}));
test('a challenge works once, for one purpose, for five minutes', { skip }, () => run(async (b, DB) => {
  const { ask, dev } = await join(b), other = browser(b), start = (await other('account/signin/start', {})).body, credential = dev.use(start);
  assert.equal((await other('account/signin/finish', { credential })).status, 200); assert.equal((await browser(b)('account/signin/finish', { credential })).status, 400);
  const s2 = (await other('account/signin/start', {})).body; assert.equal((await other('account/signin/finish', { credential: dev.use(s2, { spoil: true }) })).status, 400); assert.equal((await other('account/signin/finish', { credential: dev.use(s2) })).status, 400, 'a failed try uses it up');
  const s3 = (await other('account/signin/start', {})).body; assert.equal((await ask('account/confirm/finish', { credential: dev.use(s3) })).status, 400);
  const s4 = (await other('account/signin/start', {})).body; await DB.prepare('UPDATE challenges SET expires = 1').run(); assert.equal((await other('account/signin/finish', { credential: dev.use(s4) })).status, 400);
  assert.equal((await other('account/signin/finish', { credential: dev.use({ publicKey: { challenge: b64(randomBytes(32)), rpId: 'localhost' } }) })).status, 400);
}));
test('refuses the wrong origin, site, signature, type, frame, and a missing touch or check', { skip }, () => run(async b => {
  const { dev } = await join(b), ask = browser(b);
  for (const [name, o] of Object.entries({ origin: { client: { origin: 'https://evil.example' } }, 'origin with our name in it': { client: { origin: b + '.evil.example' } }, site: { rpId: 'evil.example' }, signature: { spoil: true }, type: { client: { type: 'webauthn.create' } }, frame: { client: { crossOrigin: true } }, 'top origin': { client: { topOrigin: 'https://evil.example' } }, 'no touch': { flags: 4 }, 'no check': { flags: 1 }, 'backed up but never could be': { flags: 0x15 }, 'became shareable': { flags: 0x0d } })) assert.equal((await signin(ask, dev, o)).status, 400, name);
  assert.equal((await ask('account')).body.user, undefined); assert.equal((await signin(ask, dev)).status, 200);
  for (const o of [{ client: { origin: 'https://evil.example' } }, { flags: 1 }, { flags: 4 }, { alg: -8 }]) { const a = browser(b), d = new Device(b), s = (await a('account/signup/start', { name: 'Eve' })).body; assert.equal((await a('account/signup/finish', { name: 'Eve', credential: d.make(s, o) })).status, 400); }
  // somebody else's key with Ann's passkey id
  const thief = new Device(b); thief.id = dev.id; thief.count = 99; thief.user = dev.user; assert.equal((await signin(ask, thief)).status, 400);
}));
test('the counter must go up, unless the passkey never counts or is shared', { skip }, () => run(async b => {
  const { dev } = await join(b), ask = browser(b); assert.equal((await signin(ask, dev)).status, 200); assert.equal((await signin(ask, dev, { still: true })).status, 400); dev.count = 0; assert.equal((await signin(ask, dev, { still: true })).status, 400);
  const zero = await join(b, 'Zed'); for (let i = 0; i < 2; i++) assert.equal((await signin(ask, zero.dev, { still: true })).status, 200);
  const a = browser(b), d = new Device(b); d.flags = 0x1d; await a('account/signup/finish', { name: 'Syd', credential: d.make((await a('account/signup/start', { name: 'Syd' })).body) }); assert.equal((await signin(a, d)).status, 200); d.count = 0; assert.equal((await signin(a, d)).status, 200);
}));
test('posts from other sites are refused', { skip }, () => run(async (b, DB) => {
  const { ask, id } = await join(b);
  for (const h of [{ origin: 'https://evil.example' }, { origin: 'null' }, { origin: '' }, { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }, { 'content-type': 'text/plain' }]) { assert.equal((await ask('account/delete', {}, h)).status, 403, JSON.stringify(h)); assert.equal((await ask('sync', { records: [rec('song/own:1', 5)] }, h)).status, 403); }
  assert.ok(await rows(DB, id) >= 3); assert.equal((await fetch(b + '/api/account/delete', { headers: { cookie: ask.jar() } })).status, 404);
  assert.equal((await fetch(b + '/api/sync', { method: 'PUT', headers: { cookie: ask.jar(), origin: b, 'content-type': 'application/json' }, body: '{}' })).status, 405);
}));
test('nobody can reach another person’s data', { skip }, () => run(async (b, DB) => {
  const ann = await join(b), bob = await join(b, 'Bob'); await ann.ask('sync', { records: [rec('song/own:1', 5, '{"title":"secret"}')] });
  assert.deepEqual((await bob.ask('sync?since=0')).body.records, []); assert.ok(!JSON.stringify((await bob.ask('account/data')).body).includes(ann.id)); assert.equal((await browser(b)('sync?since=0')).status, 401); assert.equal((await browser(b)('account/data')).status, 401);
  await bob.ask('sync', { records: [{ ...rec('song/own:1', 9, '{"title":"bob"}'), user_id: ann.id }] }); assert.match((await ann.ask('sync?since=0')).body.records[0].data, /secret/);
  assert.equal((await bob.ask('account/passkeys/start', {})).status, 200); assert.equal((await bob.ask('account/passkeys/remove', { id: b64(ann.dev.id) })).status, 409);
  // Bob finishes a challenge made for Ann, and confirms with his own passkey for her
  const s = (await ann.ask('account/passkeys/start', {})).body; assert.equal((await bob.ask('account/passkeys/finish', { credential: new Device(b).make(s) })).status, 403);
  const c = (await ann.ask('account/confirm/start', {})).body; assert.equal((await ann.ask('account/confirm/finish', { credential: bob.dev.use(c) })).status, 404);
  const own = (await bob.ask('account/passkeys/start', {})).body; assert.equal((await bob.ask('account/passkeys/finish', { credential: ann.dev.make(own) })).status, 409, 'a passkey belongs to one account');
  await bob.ask('account/delete', {}); assert.equal(await rows(DB, bob.id), 0); assert.ok(await rows(DB, ann.id) >= 4);
}));
test('passkeys: add, remove, keep the last, and confirm after a while', { skip }, () => run(async (b, DB) => {
  const { ask, dev } = await join(b), two = new Device(b); assert.equal((await ask('account/passkeys/remove', { id: b64(dev.id) })).status, 409);
  assert.equal((await ask('account/passkeys/finish', { credential: two.make((await ask('account/passkeys/start', {})).body) })).body.passkeys.length, 2);
  const phone = browser(b); assert.equal((await signin(phone, two)).status, 200); await DB.prepare('UPDATE sessions SET confirmed = 1').run();
  for (const [p, body] of [['passkeys/start', {}], ['passkeys/remove', { id: b64(two.id) }], ['code/new', {}], ['delete', {}]]) assert.equal((await ask('account/' + p, body)).body.confirm, true, p);
  assert.equal((await ask('account/confirm/finish', { credential: dev.use((await ask('account/confirm/start', {})).body) })).status, 200);
  assert.equal((await ask('account/passkeys/remove', { id: b64(two.id) })).body.passkeys.length, 1); assert.equal((await phone('account')).body.user, undefined, 'its session ended'); assert.equal((await signin(phone, two)).status, 404);
}));
test('recovery works once, makes a new code and ends other sessions', { skip }, () => run(async b => {
  const { ask, code, id } = await join(b), lost = browser(b), dev = new Device(b); assert.equal((await lost('account/recover/start', { code: 'AAAA-AAAA' })).status, 404);
  const typed = code.toLowerCase().replaceAll('-', ' '), s1 = (await lost('account/recover/start', { code: typed })).body, s2 = (await lost('account/recover/start', { code })).body;
  const r = await lost('account/recover/finish', { credential: dev.make(s1) }); assert.equal(r.status, 200); assert.equal(r.body.user.id, id); assert.equal(r.body.passkeys.length, 2); assert.notEqual(r.body.code, code);
  const again = new Device(b); assert.equal((await lost('account/recover/finish', { credential: again.make(s2) })).status, 400); assert.equal((await signin(browser(b), again)).status, 404, 'no passkey was left behind');
  assert.equal((await lost('account/recover/start', { code })).status, 404); assert.equal((await ask('account')).body.user, undefined); assert.equal((await signin(browser(b), dev)).status, 200);
}));
test('sign out everywhere, and sessions run out', { skip }, () => run(async (b, DB) => {
  const { ask, dev } = await join(b), two = browser(b); await signin(two, dev); await two('account/signout/all', {}); assert.equal((await ask('account')).body.user, undefined);
  await signin(two, dev); await DB.prepare('UPDATE sessions SET expires = 1').run(); assert.equal((await two('sync?since=0')).status, 401);
}));
test('deleting removes every row', { skip }, () => run(async (b, DB) => {
  const { ask, id } = await join(b); await ask('sync', { records: [rec('song/own:1', 5), rec('setting/event', 5)] }); await ask('account/passkeys/start', {}); assert.ok(await rows(DB, id) >= 6);
  const r = await ask('account/delete', {}); assert.equal(r.status, 200); assert.equal(await rows(DB, id), 0); assert.match(r.set, /Max-Age=0/);
  for (const t of ['users', 'passkeys', 'sessions', 'challenges', 'records']) assert.equal((await DB.prepare(`SELECT COUNT(*) AS n FROM ${t}`).first()).n, 0, t);
}));
test('saving: newest wins, deletions are remembered, bad input and full accounts are refused', { skip }, () => run(async (b, DB) => {
  const { ask, id } = await join(b), put = async (...records) => ask('sync', { records }); await put(rec('song/a:1', 10, '"new"')); assert.equal((await put(rec('song/a:1', 9, '"old"'))).body.saved, 0); await put(rec('song/a:1', 10, '"tie"')); assert.equal((await ask('sync?since=0')).body.records[0].data, '"new"');
  await put({ id: 'song/a:1', updated: 20, deleted: true }); await put(rec('song/a:1', 15)); const p = (await ask('sync?since=0')).body; assert.equal(p.records[0].deleted, 1); assert.equal(p.records[0].data, ''); assert.deepEqual((await ask('sync?since=' + p.seq)).body.records, []);
  await put(rec('song/a:2', Date.now() + 1e9)); assert.ok((await ask('sync?since=' + p.seq)).body.records[0].updated <= Date.now(), 'a clock in the future is held back');
  for (const r of [rec('nope/a', 1), rec("song/'; DROP TABLE users", 1), rec('song/a', 0), rec('song/a', 'x'), { id: 'song/a', updated: 3 }, { id: 'song/a', updated: 3, data: {} }, null]) assert.equal((await put(r)).status, 400); assert.equal((await put(rec('song/a', 1, 'x'.repeat(LIMITS.record + 1)))).status, 413); assert.equal((await put(rec('song/a', 1), rec('song/a', 2))).status, 400);
  for (let i = 0; i < 3; i++) await put(...Array.from({ length: 25 }, (_, k) => rec(`song/b:${i}-${k}`, 5))); let since = 0, n = 0; for (let more = true; more;) { const q = (await ask('sync?since=' + since)).body; n += q.records.length; since = q.seq; more = q.more; } assert.equal(n, 77);
  const u = await DB.prepare('SELECT items, bytes FROM users WHERE id = ?').bind(id).first(), real = await DB.prepare('SELECT COUNT(*) FILTER (WHERE deleted = 0) AS items, SUM(LENGTH(data)) AS bytes FROM records').first(); assert.deepEqual(u, real);
  await DB.prepare('UPDATE users SET items = ?').bind(LIMITS.items).run(); assert.equal((await put(rec('song/c:1', 5))).status, 507); assert.equal((await put({ id: 'song/b:0-0', updated: 50, deleted: true })).status, 200, 'removing still works');
}));
test('the site passcode and accounts work together', { skip }, () => run(async b => {
  assert.equal((await fetch(b + '/api/account')).status, 401); const basic = { authorization: 'Basic ' + btoa('dj:open') }, ask = browser(b, basic), dev = new Device(b); assert.equal((await ask('account')).body.on, true);
  assert.equal((await ask('account/signup/finish', { name: 'Ann', credential: dev.make((await ask('account/signup/start', { name: 'Ann' })).body) })).status, 200); await ask('account/signout', {});
  const r = await fetch(b + '/api/sync', { headers: basic }); assert.equal(r.status, 401); assert.equal(r.headers.get('www-authenticate'), null, 'must not bring the passcode box back');
}, { OPEN: false, APP_PASSCODE: 'open' }));
test('without a database accounts are off and the rest works', () => run2(async b => { assert.deepEqual(await (await fetch(b + '/api/account')).json(), { on: false }); assert.equal((await fetch(b + '/api/sync')).status, 503); assert.equal((await fetch(b + '/')).status, 200); }));
async function run2(fn) { const s = app({ OPEN: true }); await new Promise(r => s.listen(0, '127.0.0.1', r)); try { await fn(`http://localhost:${s.address().port}`); } finally { s.closeAllConnections(); s.close(); } }
test('broken data from a passkey is refused', () => {
  for (const b of [[], [0xa1], [0x5a, 255, 255, 255, 255], [0xa2, 1, 1, 1, 2], [0x1b], Array(20).fill(0x81)]) assert.throws(() => cbor(Uint8Array.from(b)));
  for (const b of [[], [0x30, 6, 2, 1, 1, 2, 1], [0x30, 7, 2, 1, 1, 2, 1, 1, 9]]) assert.throws(() => plainSignature(Uint8Array.from(b))); assert.equal(plainSignature(Uint8Array.from([0x30, 6, 2, 1, 1, 2, 1, 2]))[63], 2);
});

// Two pretend devices running the real sync code against the real server code
const track = () => ({ bpm: 123.456789012, start: .123456789, bar: 1.94, n: 2, wave: [.123456], nov: [.98765], bd: [0, 2], B: [{ e: .123456, h: .2, r: 1.23456, c: [1234.5678, 2] }], S: [{ a: 0, z: 1234, r: .55555, label: 'Intro', c: [1.23456] }] });
const song = (id, more = {}) => ({ id, key: id, source: id.startsWith('own') ? 'own' : 'jamendo', title: id, artist: 'Zoë 🎧', track: track(), added: 1, ...more });
function device(ask, clock = { t: 1000 }) {
  const box = { songs: new Map(), files: new Map(), settings: new Map() }, copy = v => structuredClone(v);
  const store = { get: async (s, k) => copy(box[s].get(k)), put: async (s, v, k) => { box[s].set(k ?? v.id, copy(v)); }, remove: async (s, k) => { box[s].delete(k); } };
  const music = { songs: [], tell() {}, async add(s) { s.updated = ++clock.t; await store.put('songs', s); this.songs = [...this.songs.filter(x => x.id !== s.id), s]; }, async save(s) { s.updated = ++clock.t; await store.put('songs', s); }, async remove(s) { await store.remove('songs', s.id); this.songs = this.songs.filter(x => x.id !== s.id); } };
  const d = { box, music, clock, my: { event: { type: 'party' }, prefs: { style: 'auto', sink: 'mine' } }, down: false };
  d.sync = new Sync({ store, music, my: d.my, now: () => ++clock.t, api: async (p, body) => { if (d.down) throw Object.assign(new Error('No connection.'), { offline: true }); const r = await ask(p, body); if (d.lose) { d.lose = false; throw new Error('Cut off'); } if (r.status !== 200) throw Object.assign(new Error(r.body.error), r.body); r.body.now = clock.t; return r.body; } });
  d.find = id => music.songs.find(s => s.id === id); d.ids = () => music.songs.map(s => s.id).sort().join(); return d;
}
const pair = async (b, fn) => { const { ask, dev, id } = await join(b), ask2 = browser(b); await signin(ask2, dev); const clock = { t: 1000 }; await fn(device(ask, clock), device(ask2, clock), id); };
test('songs survive packing', async () => {
  const s = song('jamendo:1', { broken: true }), r = await unpack(await pack(s)); assert.equal(r.broken, undefined); assert.equal(r.artist, s.artist); assert.equal(r.track.bpm, s.track.bpm); assert.equal(r.track.start, s.track.start); assert.equal(r.track.S[0].z, 1234); assert.equal(r.track.B[0].c[0], 1230); assert.deepEqual(r.track.bd, [0, 2]);
});
test('two devices share songs, favourites, settings and deletions', { skip }, () => run(b => pair(b, async (A, B, id) => {
  await A.music.add(song('jamendo:1')); await A.music.add(song('own:1')); A.my.event.type = 'club'; await A.sync.start(id); assert.equal(A.sync.status, 'done', A.sync.note);
  await B.music.add(song('jamendo:2')); await B.sync.start(id); assert.equal(B.ids(), 'jamendo:1,jamendo:2'); assert.equal(B.sync.away[0].title, 'own:1'); assert.equal(B.my.event.type, 'club'); assert.equal(B.my.prefs.sink, 'mine');
  await A.sync.run(); assert.equal(A.ids(), 'jamendo:1,jamendo:2,own:1');
  A.find('own:1').liked = true; await A.music.save(A.find('own:1')); await A.sync.run(); await B.sync.run(); await B.music.add(song('own:1')); await B.sync.run(); assert.equal(B.find('own:1').liked, true, 'adding the file joins it to what was known'); assert.equal(B.sync.away.length, 0);
  await A.music.remove(A.find('jamendo:1')); await A.music.remove(A.find('own:1')); await A.sync.run(); await B.sync.run(); assert.equal(B.ids(), 'jamendo:2,own:1', 'own file waits for an answer'); assert.equal(B.sync.parted[0].id, 'own:1'); await A.sync.run(); assert.equal(A.ids(), 'jamendo:2');
  await B.sync.keepParted(B.find('own:1')); await B.sync.run(); await A.sync.run(); assert.equal(A.sync.away[0].id, 'own:1'); await B.sync.run(); assert.equal(B.sync.parted.length, 0);
  B.my.prefs.style = 'cut'; await B.sync.run(); await A.sync.run(); assert.equal(A.my.prefs.style, 'cut');
})));
test('colours and finished lessons follow the account, and no finished lesson is lost', { skip }, () => run(b => pair(b, async (A, B, id) => {
  A.my.learn = { done: { beat: 1 }, delay: .1, simple: true }; B.my.learn = { done: { bass: 2 }, delay: .2, simple: false }; A.my.prefs.colours = 'red'; await A.sync.start(id); await B.sync.start(id);
  assert.equal(B.my.prefs.colours, 'red'); assert.deepEqual(Object.keys(B.my.learn.done).sort(), ['bass', 'beat']); assert.equal(B.my.learn.delay, .2, 'the sound delay belongs to one device');
  await A.sync.run(); assert.deepEqual(Object.keys(A.my.learn.done).sort(), ['bass', 'beat']); const seq = A.box.settings.get('sync').seq; await B.sync.run(); await A.sync.run(); assert.equal(A.box.settings.get('sync').seq, seq, 'both devices agree, so nothing more is sent');
})));
test('one person’s devices: own songs come along once their file is online, and a removal goes everywhere', { skip }, () => run(b => pair(b, async (A, B, id) => {
  const there = new Set(); for (const d of [A, B]) { d.sync.personal = true; d.sync.online = x => there.has(x); }
  await A.music.add(song('own:1')); await A.music.add(song('own:2')); there.add('own:1'); await A.sync.start(id); await B.sync.start(id); assert.equal(B.ids(), 'own:1'); assert.equal(B.sync.away[0].title, 'own:2');
  there.add('own:2'); await B.sync.run(); assert.equal(B.ids(), 'own:1,own:2', 'it appears when its file has been uploaded'); assert.equal(B.sync.away.length, 0);
  await B.music.remove(B.find('own:1')); await B.sync.run(); await A.sync.run(); assert.equal(A.ids(), 'own:2'); assert.equal(A.sync.parted.length, 0);
})));
test('changes made offline catch up, and the newest wins on both', { skip }, () => run(b => pair(b, async (A, B, id) => {
  for (const n of [1, 2, 3]) await A.music.add(song('jamendo:' + n)); await A.sync.start(id); await B.sync.start(id); A.down = B.down = true;
  A.find('jamendo:1').liked = true; await A.music.save(A.find('jamendo:1')); await B.music.remove(B.find('jamendo:1')); await B.sync.run(); assert.equal(B.sync.status, 'offline');
  await B.music.remove(B.find('jamendo:2')); await B.sync.run(); A.find('jamendo:2').liked = true; await A.music.save(A.find('jamendo:2')); await A.sync.run(); A.my.event.type = 'bar'; await A.sync.run(); B.my.event.type = 'wedding'; await B.sync.run();
  A.down = B.down = false; await A.sync.run(); await B.sync.run(); await A.sync.run(); assert.equal(A.ids(), 'jamendo:2,jamendo:3'); assert.equal(B.ids(), A.ids()); assert.equal(B.find('jamendo:2').liked, true); assert.equal(A.my.event.type, 'wedding');
})));
test('a failed sync loses nothing here and does not repeat itself wrongly', { skip }, () => run(b => pair(b, async (A, B, id) => {
  for (let i = 0; i < 60; i++) await A.music.add(song('jamendo:' + i)); A.lose = true; await A.sync.start(id); assert.equal(A.sync.status, 'failed'); assert.equal(A.music.songs.length, 60);
  let n = 0; const ask = A.sync.api; A.sync.api = async (p, body) => { if (body && ++n === 2) A.lose = true; return ask(p, body); }; await A.sync.run(); assert.equal(A.sync.status, 'failed'); await A.sync.run(); assert.equal(A.sync.status, 'done'); assert.equal(A.music.songs.length, 60);
  await B.sync.start(id); assert.equal(B.music.songs.length, 60); assert.equal(B.find('jamendo:7').track.bpm, track().bpm);
  // storage cleared in one browser is not a deletion
  B.box.settings.clear(); B.box.songs.clear(); B.music.songs = []; await B.sync.start(id); assert.equal(B.music.songs.length, 60); await A.sync.run(); assert.equal(A.music.songs.length, 60);
  // another tab added a song that this tab has not seen
  await A.box.songs.set('jamendo:99', song('jamendo:99')); const st = A.box.settings.get('sync'); st.sent['song/jamendo:99'] = 5; await A.sync.run(); assert.deepEqual(A.box.settings.get('sync').gone, {});
})));
const saved = d => d.sync.store.put('settings', d.music.lists.all, 'playlists'); // the app saves playlists after every change
test('playlists and songs with several copies sync too, when the library has them', { skip }, () => run(b => pair(b, async (A, B, id) => {
  for (const d of [A, B]) { d.music.lists = { all: [] }; d.music.apart = new Set(); }
  const two = song('jamendo:5', { copies: [{ id: 'jamendo:5', source: 'jamendo' }, { id: 'own:5', source: 'own', track: track() }] }); await A.music.add(two); A.music.lists.all.push({ id: 'list:1', name: 'Warm up', songs: ['jamendo:5'] }); await saved(A); await A.sync.start(id); await B.sync.start(id);
  assert.equal(B.ids(), 'jamendo:5', 'another copy can play here'); assert.equal(B.find('jamendo:5').copies[1].track.bpm, track().bpm); assert.equal(B.music.lists.all[0].name, 'Warm up');
  B.music.lists.all[0].name = 'Opening'; B.music.lists.all.push({ id: 'list:2', name: 'Late', songs: [] }); await saved(B); await B.sync.run(); await A.sync.run(); assert.deepEqual(A.music.lists.all.map(p => p.name), ['Opening', 'Late']);
  A.music.lists.all = A.music.lists.all.slice(1); await saved(A); await A.sync.run(); await B.sync.run(); assert.deepEqual(B.music.lists.all.map(p => p.name), ['Late']); await A.sync.run(); assert.equal(A.music.lists.all.length, 1);
})));
test('a session that ran out keeps the changes for later', { skip }, () => run(b => (async () => {
  const { ask, dev, id } = await join(b), A = device(ask); await A.music.add(song('jamendo:1')); await A.sync.start(id); await ask('account/signout/all', {}); await A.music.remove(A.find('jamendo:1')); await A.sync.run(); assert.equal(A.sync.status, 'signin'); await A.sync.stop();
  await signin(ask, dev); await A.sync.start(id); assert.equal(A.ids(), ''); assert.equal((await ask('sync?since=0')).body.records.find(r => r.id === 'song/jamendo:1').deleted, 1);
  await A.sync.stop({ forget: true }); assert.equal(await A.sync.foreign(id), false); await A.music.add(song('jamendo:2')); assert.equal(await A.sync.foreign('someone'), true);
})()));

const lists = d => { d.music.lists = { all: [] }; d.music.apart = new Set(); };
test('signing in again joins playlists instead of bringing an old one back', { skip }, () => run(b => pair(b, async (A, B, id) => {
  lists(A); lists(B); A.music.lists.all.push({ id: 'list:1', name: 'Wed', songs: ['s1'] }); await saved(A); await A.sync.start(id); await B.sync.start(id); await B.sync.stop({ forget: true });
  A.music.lists.all[0].songs.push('s2', 's3'); await saved(A); await A.sync.run(); B.music.lists.all[0].songs.push('s4'); await saved(B); await B.sync.start(id); await A.sync.run();
  for (const d of [A, B]) assert.deepEqual(d.music.lists.all[0].songs, ['s1', 's2', 's3', 's4']);
})));
test('a second tab does not undo what the first one changed', { skip }, () => run(async b => {
  const { ask, id } = await join(b), clock = { t: 1000 }, A = device(ask, clock), T = device(ask, clock); lists(A); lists(T); T.sync.store = A.sync.store; await A.sync.start(id); await T.sync.start(id);
  A.music.lists.all.push({ id: 'list:1', name: 'Wed', songs: ['s1'] }); await saved(A); A.my.event.type = 'wedding'; await A.sync.store.put('settings', A.my.event, 'event'); await A.sync.run(); await T.sync.run();
  const records = (await ask('sync?since=0')).body.records; assert.ok(!records.find(r => r.id === 'playlist/list:1').deleted); assert.equal(JSON.parse(records.find(r => r.id === 'setting/event').data).type, 'wedding');
}));
test('removing songs frees a full account', { skip }, () => run(b => pair(b, async (A, B, id) => {
  const most = LIMITS.items; try {
    for (let i = 0; i < 10; i++) await A.music.add(song('jamendo:' + i)); LIMITS.items = 13; await A.sync.start(id); for (let i = 10; i < 16; i++) await A.music.add(song('jamendo:' + i)); await A.sync.run(); assert.equal(A.sync.status, 'failed');
    for (let i = 0; i < 8; i++) await A.music.remove(A.find('jamendo:' + i)); await A.sync.run(); assert.equal(A.sync.status, 'done', A.sync.note);
  } finally { LIMITS.items = most; }
})));
test('an own file added offline survives a newer change elsewhere', { skip }, () => run(b => pair(b, async (A, B, id) => {
  await A.music.add(song('jamendo:5', { copies: [{ id: 'jamendo:5', source: 'jamendo' }] })); await A.sync.start(id); await B.sync.start(id); B.down = true;
  const s = B.find('jamendo:5'); s.copies = [...s.copies, { id: 'own:5', source: 'own' }]; await B.music.save(s); A.find('jamendo:5').liked = true; await A.music.save(A.find('jamendo:5')); await A.sync.run(); B.down = false; await B.sync.run(); await A.sync.run();
  for (const d of [A, B]) { assert.deepEqual(d.find('jamendo:5').copies.map(c => c.id), ['jamendo:5', 'own:5']); assert.ok(d.find('jamendo:5').liked); }
})));
