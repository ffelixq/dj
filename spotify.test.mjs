// The Spotify page: signing in, searching for an event, and lining songs up
import assert from 'node:assert/strict';
import test from 'node:test';
import { challenge, goodId, lineUp, searches, song } from './public/js/spotify.js';

const s = (title, lead, more = {}) => ({ uri: 'spotify:track:' + title, title, lead, artist: lead, seconds: 200, explicit: false, ...more });
test('the sign-in code matches the standard example', async () => { assert.equal(await challenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'); });
test('a client ID is 32 letters and numbers', () => { assert.ok(goodId('a1'.repeat(16))); for (const x of ['', 'abc', 'g'.repeat(32), 'a'.repeat(33)]) assert.ok(!goodId(x)); });
test('searches follow the genres and ages of the event', () => {
  assert.deepEqual(searches({ genres: ['House', 'R&B'], avoid: ['R&B'] }, 33, 2026), [{ genre: 'House', q: 'genre:"house" year:2003-2018', plain: 'house year:2003-2018' }]);
  assert.equal(searches({ genres: [] }, undefined, 2026)[0].q, 'genre:"pop"'); assert.match(searches({ genres: ['Pop'] }, 15, 2026)[0].q, /2021-2026$/, 'never past this year');
});
test('a line-up takes turns, fills the time, and keeps explicit songs and repeats out', () => {
  const a = ['A1', 'A2', 'A3', 'A4'].map((t, i) => s(t, 'a' + i)), b = [s('B1', 'x'), s('B2', 'x'), s('B3', 'x'), s('Rude', 'y', { explicit: true })];
  assert.deepEqual(lineUp([a, b], { minutes: 10 }).map(q => q.title), ['A1', 'B1', 'A2']); const all = lineUp([a, b], { minutes: 600, clean: true }).map(q => q.title);
  assert.deepEqual(all, ['A1', 'B1', 'A2', 'B2', 'A3', 'A4'], 'two by one artist at most, none explicit'); assert.equal(lineUp([[s('Song', 'a'), s('Song (Remastered)', 'a'), s('Other', 'b')]], { minutes: 60 }).length, 2);
  assert.deepEqual(lineUp([[], []], { minutes: 60 }), []);
});
test('only whole playable songs are used', () => {
  const t = { type: 'track', uri: 'u', name: 'N', artists: [{ name: 'A' }, { name: 'B' }], duration_ms: 60000, album: { images: [{ url: 'big' }, { url: 'small' }] }, external_urls: { spotify: 'l' } };
  const r = song(t); assert.equal(r.artist, 'A, B'); assert.equal(r.art, 'big'); assert.equal(r.cover, 'small'); for (const x of [null, { ...t, is_local: true }, { ...t, is_playable: false }, { ...t, type: 'episode' }]) assert.equal(song(x), null);
});
