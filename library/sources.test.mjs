// The sample answers follow each platform's documentation. Only Jamendo has been checked against the real service.
import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../server.mjs';
import { ccmixter, connect, openverse, wikimedia } from './sources.mjs';
import { allowed } from './api.mjs';

const UUID = 'eab8a6e2-0ac8-4615-9e0d-ebde30523783', by = 'https://creativecommons.org/licenses/by/3.0/';
const jam = (id, more = {}) => ({ id, name: 'Glow', artist_name: 'Ann', duration: 200, license_ccurl: by, audio: `https://prod-1.storage.jamendo.com/?trackid=${id}`, shareurl: `https://www.jamendo.com/track/${id}`, ...more });
const ov = (id, more = {}) => ({ id, title: 'River', creator: 'Bo', source: 'wikimedia_audio', foreign_landing_url: 'https://commons.wikimedia.org/w/index.php?curid=5', duration: 180000, license: 'by', license_url: by, url: 'https://upload.wikimedia.org/a/River.ogg', genres: ['jazz'], bit_rate: 192000, ...more });
const cm = (id, more = {}) => ({ upload_id: id, upload_name: 'I dunno', user_name: 'grapes', user_real_name: 'Grapes', license_url: by, file_page_url: `https://ccmixter.org/files/grapes/${id}`, upload_tags: 'media,remix,bpm_090_095', upload_extra: { usertags: 'hip_hop,instrumental', bpm: '90' },
  files: [{ file_name: 'dunno.zip', file_format_info: { 'default-ext': 'zip' }, download_url: 'https://ccmixter.org/x.zip' }, { file_name: 'dunno.mp3', file_format_info: { 'default-ext': 'mp3', ps: '2:45' }, download_url: 'https://ccmixter.org/content/grapes/dunno.mp3' }], ...more });
const wm = (id, info = {}, more = {}) => ({ pageid: id, ns: 6, title: 'File:Night Train.ogg', index: 1, imageinfo: [{ url: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Night_Train.ogg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:Night_Train.ogg', size: 4800000, duration: 200, mime: 'application/ogg', extmetadata: { LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0' }, Artist: { value: '<a href="//x">Cy &amp; Co</a>' } }, ...info }], ...more });
const answers = body => async (u, o) => { answers.last = { url: new URL(u), ...o }; return Response.json(body); };

test('Openverse: Jamendo songs keep their Jamendo number, others keep their own page', async () => {
  const f = answers({ results: [ov(UUID), ov('b', { source: 'jamendo', foreign_landing_url: 'https://www.jamendo.com/track/77' })] });
  const [a, b] = await openverse(f).search('x', { limit: 40 });
  assert.deepEqual([a.key, a.seconds, a.kbps, a.licence.mix, b.key, b.source], [`openverse:${UUID}`, 180, 192, true, 'jamendo:77', 'jamendo']);
  assert.equal(answers.last.url.searchParams.get('page_size'), '20');
  assert.equal((await openverse(f, { withJamendo: false }).search('x'))[1].key, 'openverse:b');
});
test('ccMixter: reads the mp3, its length and its licence', async () => {
  const [t, nc] = await ccmixter(answers([cm(16626), cm(2, { license_url: 'http://creativecommons.org/licenses/nc-sampling+/1.0/' }), cm(3, { upload_extra: { nsfw: true } })])).search('x', { limit: 40 });
  assert.deepEqual([t.key, t.artist, t.seconds, t.audio, t.genres], ['ccmixter:16626', 'Grapes', 165, 'https://ccmixter.org/content/grapes/dunno.mp3', ['hip hop', 'instrumental']]);
  assert.equal(nc.licence.mix, false); assert.equal(answers.last.url.searchParams.get('limit'), '10');
});
test('Wikimedia Commons: cleans names, skips midi, blocks unknown licences', async () => {
  const [t, none, ...rest] = await wikimedia(answers({ query: { pages: [wm(9, { extmetadata: {} }, { index: 2 }), wm(8), wm(7, { mime: 'audio/midi' })] } })).search('jazz');
  assert.deepEqual([t.key, t.title, t.artist, t.licence.code, t.kbps], ['wikimedia:8', 'Night Train', 'Cy & Co', 'by-sa', 192]);
  assert.equal(none.licence.mix, false); assert.equal(rest.length, 0);
  assert.deepEqual(await wikimedia(answers({ batchcomplete: true })).search('nothing'), []);
});
test('the setting decides which platforms are used, and only verified ones are on without it', async () => {
  const names = env => connect(env).sources.map(s => s.id);
  assert.deepEqual(names({ JAMENDO_CLIENT_ID: 'x' }), ['jamendo']);
  assert.deepEqual(names({ JAMENDO_CLIENT_ID: 'x', MUSIC_SOURCES: 'Wikimedia, jamendo,nonsense' }), ['jamendo', 'wikimedia']);
  assert.deepEqual(names({ MUSIC_SOURCES: 'jamendo,ccmixter' }), ['ccmixter']);
  await connect({ APP_CONTACT: 'https://example.org' }, answers({})).ask('https://a.example/'); assert.equal(answers.last.headers['user-agent'], 'DJApp/0.2 (https://example.org)');
});
test('only exact https hosts are allowed', () => {
  const s = { hosts: ['upload.wikimedia.org'] };
  assert.equal(allowed('https://upload.wikimedia.org/a', s), true);
  for (const u of ['http://upload.wikimedia.org/a', 'https://upload.wikimedia.org.evil.example/a', 'https://x.upload.wikimedia.org/a', 'https://upload.wikimedia.org:8443/a', 'https://a@upload.wikimedia.org/a', 'nonsense', null]) assert.equal(allowed(u, s), false, String(u));
});

const sound = (more = {}) => new Response('sound', { headers: { 'content-type': 'audio/mpeg', 'content-length': '5', ...more } });
const run = async (world, fn, env = {}) => {
  const seen = [], s = app({ JAMENDO_CLIENT_ID: 'x', MUSIC_SOURCES: 'jamendo,openverse,wikimedia,ccmixter', OPEN: true, FETCH: async (u, o) => { u = new URL(u); seen.push([u, o]); return world(u, o); }, ...env });
  await new Promise(r => s.listen(0, '127.0.0.1', r)); try { await fn(p => fetch(`http://127.0.0.1:${s.address().port}${p}`), seen); } finally { s.closeAllConnections(); s.close(); }
};
const world = u => {
  if (u.hostname === 'api.jamendo.com') return Response.json({ headers: { status: 'success' }, results: [jam(u.searchParams.get('id') ?? '1')] });
  if (u.hostname === 'api.openverse.org') return Response.json(u.pathname === '/v1/audio/' ? { results: [ov(UUID, { title: 'Glow', creator: 'Ann', duration: 201000 })] } : ov(UUID));
  if (u.hostname === 'commons.wikimedia.org') return Response.json({ query: { pages: [wm(8)] } });
  if (u.pathname === '/api/query') throw new Error('offline');
  return sound();
};
test('one list from every platform, copies kept, and the silent platform is named', () => run(world, async get => {
  const r = await (await get('/api/search?q=a')).json();
  assert.deepEqual(r.songs.map(s => s.title), ['Glow', 'Night Train']); assert.deepEqual(r.songs[0].copies.map(c => c.id), ['jamendo:1', `openverse:${UUID}`]);
  assert.deepEqual(r.problems, [{ source: 'ccmixter', name: 'ccMixter' }]); assert.ok(!JSON.stringify(r).includes('storage.jamendo'));
  assert.deepEqual((await (await get('/api/sources')).json()).sources.map(s => s.name), ['Jamendo', 'Openverse', 'Wikimedia Commons', 'ccMixter']);
}));
test('when no platform answers it says so', () => run(() => { throw new Error('offline'); }, async get => { const r = await get('/api/search?q=a'); assert.equal(r.status, 502); assert.match((await r.json()).error, /^Jamendo, Openverse, Wikimedia Commons and ccMixter did not answer/); }));
test('each platform gives its own sound, and a switched-off one gives none', async () => {
  await run(world, async get => { for (const id of ['jamendo:1', `openverse:${UUID}`, 'wikimedia:8']) assert.equal(await (await get('/api/audio/' + id)).text(), 'sound'); assert.equal((await get('/api/audio/ccmixter:1')).status, 502); assert.equal((await get('/api/audio/openverse:1')).status, 404); assert.equal((await get('/api/audio/https://evil.example/x')).status, 404); });
  await run(world, async (get, seen) => { assert.equal((await get('/api/audio/wikimedia:8')).status, 404); assert.equal(seen.length, 0); }, { MUSIC_SOURCES: '' });
});
test('redirects stay on the platform', async () => {
  const to = where => u => (u.hostname === 'prod-1.storage.jamendo.com' && !u.searchParams.has('moved') ? new Response(null, { status: 302, headers: { location: where } }) : u.hostname === 'evil.example' ? sound() : world(u));
  await run(to('https://evil.example/x'), async (get, seen) => { assert.equal((await get('/api/audio/jamendo:1')).status, 502); assert.ok(!seen.some(([u]) => u.hostname === 'evil.example')); assert.equal(seen.at(-1)[1].redirect, 'manual'); });
  await run(to('/?moved=1'), async get => assert.equal(await (await get('/api/audio/jamendo:1')).text(), 'sound'));
  await run(to('/?again=1'), async get => assert.equal((await get('/api/audio/jamendo:1')).status, 502));
});
test('refuses very large songs and pages that are not sound', async () => {
  const give = r => u => (u.hostname.includes('storage') ? r() : world(u));
  await run(give(() => sound({ 'content-length': '70000000' })), async get => assert.equal((await get('/api/audio/jamendo:1')).status, 413));
  await run(give(() => new Response('<html>', { headers: { 'content-type': 'text/html' } })), async get => assert.equal((await get('/api/audio/jamendo:1')).status, 502));
  let n = 0; const endless = () => new Response(new ReadableStream({ pull(c) { n++ < 100 ? c.enqueue(new Uint8Array(1e6)) : c.close(); } }), { headers: { 'content-type': 'audio/mpeg' } });
  await run(give(endless), async get => { await assert.rejects(async () => (await get('/api/audio/jamendo:1')).arrayBuffer()); assert.ok(n < 75); });
});
