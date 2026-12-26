// The list of YouTube songs
import assert from 'node:assert/strict';
import test from 'node:test';
import { clockTime, following, fresh, inOrder, links, merge, move, remove, seconds, stale, volumes } from './public/js/youtube.js';
import worker from './worker.mjs';

test('finds the videos in every kind of link', () => {
  const id = 'dQw4w9WgXcQ'; for (const l of [`https://www.youtube.com/watch?v=${id}`, `https://youtu.be/${id}?si=abc`, `https://m.youtube.com/watch?app=desktop&v=${id}&list=RD`, `https://music.youtube.com/watch?v=${id}`, `youtube.com/shorts/${id}`, `https://www.youtube.com/embed/${id}`]) assert.deepEqual(links(l), [{ id, from: 0 }], l);
  assert.deepEqual(links(`https://youtu.be/${id}?t=83`), [{ id, from: 83 }]); assert.deepEqual(links(`https://www.youtube.com/watch?v=${id}&t=1m5s`), [{ id, from: 65 }]);
  assert.deepEqual(links(`https://youtu.be/${id} https://youtu.be/4NRXx6U8ABQ?t=9`).map(l => [l.id, l.from]), [[id, 0], ['4NRXx6U8ABQ', 9]]); assert.deepEqual(links(`https://youtu.be/${id}https://youtu.be/4NRXx6U8ABQ`).length, 2); assert.equal(links(`https://youtu.be/${id} https://youtu.be/${id}`).length, 1);
  for (const no of ['blinding lights', 'https://www.youtube.com/playlist?list=PL123', 'https://example.com/watch?v=dQw4w9WgXcQ']) assert.deepEqual(links(no), []);
});
test('reads and writes times', () => { assert.equal(seconds('1:23'), 83); assert.equal(seconds(' 45 '), 45); assert.equal(seconds('1:02:03'), 3723); for (const no of ['', 'a', '1:75', '-3', '1:2:3:4']) assert.equal(seconds(no), null); assert.equal(clockTime(83.9), '1:23'); assert.equal(clockTime(3723), '1:02:03'); });
test('the crossfader keeps the loudness steady and is silent at each end', () => { assert.deepEqual(volumes(0), [100, 0]); assert.deepEqual(volumes(1), [0, 100]); assert.deepEqual(volumes(.5), [71, 71]); assert.deepEqual(volumes(1, [100, 50]), [0, 50]); assert.deepEqual(volumes(0, [100, 100], .5), [50, 0]); });
const list = (...ids) => ({ songs: Object.fromEntries(ids.map((id, i) => [id, fresh(id, 0, i + 1)])), gone: {} });
test('the next song follows the list, wraps round and skips what does not play', () => { const l = list('a', 'b', 'c'); assert.equal(following(l, 'a').id, 'b'); assert.equal(following(l, 'c').id, 'a'); assert.equal(following(l, 'a', new Set(['b'])).id, 'c'); assert.equal(following(list('a'), 'a'), null); assert.equal(following(l, 'gone').id, 'a'); move(l, 'c', -1, 9); assert.deepEqual(inOrder(l).map(s => s.id), ['a', 'c', 'b']); move(l, 'a', -1, 9); assert.equal(inOrder(l)[0].id, 'a'); });
test('two devices end up with the same list, whichever asks first', () => {
  const a = list('a', 'b'), b = structuredClone(a); remove(a, 'a', 50); b.songs.b.title = 'new'; b.songs.b.at = 60; b.songs.c = fresh('c', 0, 70);
  const one = merge(a, b), two = merge(b, a); assert.equal(JSON.stringify(one), JSON.stringify(two)); assert.deepEqual(Object.keys(one.songs), ['b', 'c']); assert.equal(one.songs.b.title, 'new'); assert.equal(JSON.stringify(merge(one, one)), JSON.stringify(one));
  assert.deepEqual(Object.keys(merge({ songs: {}, gone: {} }, b).songs).length, 3, 'an empty device loses nothing'); const back = structuredClone(one); back.songs.a = fresh('a', 0, 99); assert.ok(merge(one, back).songs.a, 'a song can be added again');
});
test('titles are asked for again before 30 days', () => { assert.ok(stale({ named: 0 }, Date.now())); assert.ok(!stale({ named: Date.now() - 864e5 }, Date.now())); });
test('the server asks YouTube for a title and says why a song cannot play', async () => {
  const asked = [], ask = async (id, r) => { const res = await worker.fetch(new Request('http://x/api/youtube/' + id), { OPEN: 1, FETCH: async u => { asked.push(String(u)); return r; } }); return [res.status, await res.json()]; };
  assert.deepEqual(await ask('dQw4w9WgXcQ', Response.json({ title: 'Song', author_name: 'Singer', html: '<x>' })), [200, { title: 'Song', by: 'Singer' }]); assert.ok(asked[0].startsWith('https://www.youtube.com/oembed?')); assert.ok(asked[0].includes('dQw4w9WgXcQ'));
  assert.equal((await ask('dQw4w9WgXcQ', new Response('', { status: 401 })))[0], 403); assert.equal((await ask('dQw4w9WgXcQ', new Response('', { status: 404 })))[0], 404); assert.equal((await ask('dQw4w9WgXcQ', new Response('', { status: 500 })))[0], 502); asked.length = 0; assert.equal((await ask('short', new Response('')))[0], 404); assert.equal(asked.length, 0);
});
