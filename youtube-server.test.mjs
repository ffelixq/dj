// What the server asks YouTube and the song databases, with stand-ins for all of them
import assert from 'node:assert/strict';
import test from 'node:test';
import { matching, sameArtist } from './library/facts.mjs';
import { length } from './library/youtube.mjs';
import worker from './worker.mjs';

const get = async (path, FETCH, more = {}) => { const r = await worker.fetch(new Request('http://x' + path), { OPEN: 1, FACTS_GAP: 0, FETCH, ...more }); return [r.status, await r.json()]; };
const rec = (title, name, more = {}) => ({ title, 'artist-credit': [{ name, artist: { id: 'artist-1' } }], ...more });

test('reads lengths', () => { assert.equal(length('PT3M20S'), 200); assert.equal(length('PT1H2M3S'), 3723); assert.equal(length('P0D'), 0); assert.equal(length(undefined), 0); });
test('only takes facts from the same song by the same artist', () => {
  const all = [rec('Get Lucky', 'Daft Punk feat. Pharrell Williams'), rec('Get Lucky (live)', 'Daft Punk'), rec('Get Lucky', 'Karaoke Stars'), rec('Get Lucky (radio edit)', 'Daft Punk'), rec('Get Lucky', 'Daft Punk', { disambiguation: 'live at the Grammys' }), rec('Lucky', 'Daft Punk')];
  assert.deepEqual(matching(all, 'Get Lucky', 'Daft Punk').map(r => all.indexOf(r)), [0, 3]); assert.deepEqual(matching(all, 'Get Lucky (Live)', 'Daft Punk').map(r => all.indexOf(r)), [1]); assert.ok(!sameArtist('', 'x')); assert.ok(!sameArtist('Usher', 'Ush')); assert.ok(sameArtist('Beyoncé', 'beyonce'));
});
test('puts the facts together and says where each came from', async () => {
  const asked = [], FETCH = async (u, o) => { u = String(u); asked.push(u); if (u.includes('/recording?')) { assert.match(o.headers['user-agent'], /^dj-app/); return Response.json({ recordings: [rec('Get Lucky', 'Daft Punk', { 'first-release-date': '2013-04-19', isrcs: ['USQX91300108'] }), rec('Get Lucky', 'Daft Punk', { 'first-release-date': '2014' })] }); } if (u.includes('/artist/')) return Response.json({ genres: [{ name: 'house', count: 9 }, { name: 'disco', count: 12 }, { name: 'noise', count: 0 }] }); return Response.json({ content: [{ tempo: 116.07, key: 6, mode: 0, energy: .811 }] }); };
  assert.deepEqual(await get('/api/facts?song=Get+Lucky&artist=Daft+Punk', FETCH), [200, { found: true, title: 'Get Lucky', artist: 'Daft Punk', year: 2013, genres: ['disco', 'house'], from: { year: 'MusicBrainz', genres: 'MusicBrainz', bpm: 'ReccoBeats', key: 'ReccoBeats', energy: 'ReccoBeats' }, bpm: 116.1, key: [6, 1], energy: .81 }]); assert.equal(asked.length, 3);
  assert.deepEqual(await get('/api/facts?song=x&artist=y', async () => Response.json({ recordings: [] })), [200, { found: false }]); assert.equal((await get('/api/facts?song=x&artist=y', async () => new Response('', { status: 503 })))[0], 502); assert.equal((await get('/api/facts?song=x', async () => assert.fail()))[0], 400);
  const half = await get('/api/facts?song=Get+Lucky&artist=Daft+Punk', async (u, o) => (String(u).includes('reccobeats') ? new Response('', { status: 429 }) : FETCH(u, o))); assert.equal(half[1].bpm, undefined); assert.equal(half[1].later, true); assert.equal(half[1].year, 2013);
});
const video = (id, more = {}) => ({ id, snippet: { title: 'Song ' + id, channelTitle: 'Singer' }, contentDetails: { duration: 'PT3M' }, status: { embeddable: true }, ...more });
test('search needs the key, keeps it on the server, and leaves out videos that cannot play here', async () => {
  assert.deepEqual(await get('/api/youtube/search?q=hi', async () => assert.fail()), [503, { error: 'Searching YouTube here needs a free Google key.', key: false }]);
  const ids = ['aaaaaaaaaaa', 'bbbbbbbbbbb'], [status, body] = await get('/api/youtube/search?q=hi', async (u, o) => { assert.ok(!String(u).includes('secret')); assert.equal(o.headers['x-goog-api-key'], 'secret'); return Response.json(String(u).includes('/search?') ? { items: ids.map(videoId => ({ id: { videoId } })) } : { items: [video(ids[1], { status: { embeddable: false } }), video(ids[0])] }); }, { YOUTUBE_KEY: 'secret' });
  assert.equal(status, 200); assert.deepEqual(body.songs, [{ id: ids[0], title: 'Song ' + ids[0], by: 'Singer', seconds: 180, plays: true }]); assert.ok(!JSON.stringify(body).includes('secret'));
  const over = await get('/api/youtube/search?q=hi', async () => Response.json({ error: { errors: [{ reason: 'quotaExceeded' }] } }, { status: 403 }), { YOUTUBE_KEY: 'secret' }); assert.equal(over[0], 429); assert.match(over[1].error, /used up/);
  assert.deepEqual((await get('/api/sources', async () => assert.fail(), { YOUTUBE_KEY: 'secret' }))[1].youtube, { search: true });
});
test('brings in a whole playlist', async () => {
  const [status, body] = await get('/api/youtube/list?id=PL1234567890', async u => { u = String(u); return Response.json(u.includes('/playlists?') ? { items: [{ snippet: { title: 'Party' } }] } : u.includes('/playlistItems?') ? u.includes('pageToken') ? { items: [{ contentDetails: { videoId: 'bbbbbbbbbbb' } }] } : { nextPageToken: 'p2', items: [{ contentDetails: { videoId: 'aaaaaaaaaaa' } }] } : { items: [video('aaaaaaaaaaa'), video('bbbbbbbbbbb')] }); }, { YOUTUBE_KEY: 'k' });
  assert.equal(status, 200); assert.equal(body.name, 'Party'); assert.deepEqual(body.songs.map(s => s.id), ['aaaaaaaaaaa', 'bbbbbbbbbbb']);
});
