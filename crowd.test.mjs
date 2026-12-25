import test from 'node:test';
import assert from 'node:assert/strict';
import { isExplicit, opener, rank } from './public/js/choose.js';
import { Crowd, evidence, PAST, review, reviewText } from './public/js/crowd.js';

// A small made-up song: `n` bars, two parts, all in the same key
const track = (bpm = 124, n = 64) => { const c = [1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0], B = Array.from({ length: n }, () => ({ e: .1, h: .3, r: .9, c })); return { bpm, bar: 240 / bpm, start: 0, n, B, nov: B.map(() => 0), key: [0, 1], S: [0, 32].map(a => ({ a, z: a + 32, r: .9, c, rep: 0, peak: false, label: a ? 'Likely chorus or drop' : 'High-energy part' })) }; };
const song = (id, energy, genres = ['House'], more = {}) => ({ id, key: id, title: `Song ${id}`, artist: `Artist ${id}`, seconds: 120 + 20 * id.charCodeAt(0), energy, genres, track: track(), licence: {}, ...more });
const event = { type: 'club', age: 'mixed', genres: ['House', 'Pop'], avoid: [], shape: 'steady', minutes: 60 }, prefs = { style: 'auto', tempo: '8', learned: {} };
const now = (s, more = {}) => ({ song: s, track: s.track, exit: 32, through: .5, goal: 'plan', played: [s], ...more });
const tap = (kind, s, turn = 1) => ({ kind, song: s, turn, at: 0, place: 10, part: 'Quiet part', energy: s.energy, genre: s.genres[0] });
const order = (songs, n, e) => rank(songs, n, e, prefs, 2026).map(p => p.song.id).join('');

const x = song('x', .8), a = song('a', .8), b = song('b', .78), c = song('c', .76, ['Pop']), d = song('d', .8, ['Techno']), lib = [x, a, b, c, d];
test('Losing them moves the next songs to another genre and says why', () => {
  assert.equal(order(lib, now(x), event)[0], 'a');
  const list = rank(lib, now(x), { ...event, crowd: [tap('losing', x)] }, prefs, 2026);
  assert.equal(list[0].song.id, 'c'); assert.match(list[0].reasons[0], /a change from House, which was losing them/);
});
test('the effect fades over later songs and then is gone', () => {
  const after = turn => { const played = [x, ...Array.from({ length: turn - 1 }, (_, i) => song('q' + i, .5))]; return rank(lib, now(song('y', .8, ['Funk']), { played }), { ...event, crowd: [tap('losing', x)] }, prefs, 2026).find(p => p.song.id === 'a').score; };
  const none = rank(lib, now(song('y', .8, ['Funk'])), event, prefs, 2026).find(p => p.song.id === 'a').score, drop = [1, 2, 3, 4, 5].map(t => none - after(t));
  assert.ok(drop[0] > drop[1] && drop[1] > drop[2] && drop[2] > .2, String(drop)); assert.ok(Math.abs(drop[3]) < 1e-9 && Math.abs(drop[4]) < 1e-9);
});
test('a tap never brings in an avoided genre, a song the event cannot use, or an explicit one', () => {
  const list = rank([...lib, song('p', .8, ['Funk'], { licence: { commercial: false } }), song('e', .8, ['Funk'], { explicit: true })], now(x), { ...event, avoid: ['Pop', 'Techno'], paid: true, clean: true, crowd: [tap('losing', x)] }, prefs, 2026).map(p => p.song.id);
  assert.deepEqual(list.sort(), ['a', 'b']);
});
test('an avoided genre is not promised as a change either', () => {
  assert.notEqual(evidence(tap('losing', x), [], lib, now(x), { ...event, avoid: ['Pop', 'Techno'] })?.way, 'genre');
});
test('the event still counts for more than the crowd', () => {
  // Same genre as the lost song but wanted, against an unwanted genre: the wanted one stays ahead
  const s = order([x, a, d], now(x), { ...event, crowd: [tap('losing', x)] }); assert.equal(s, 'ad');
});
test('what worked decides the direction: calmer when calm songs worked', () => {
  const w = song('w', .4), hot = song('h', .9), n = now(hot, { played: [w, hot] }), taps = [tap('working', w, 1), tap('losing', hot, 2)], e = evidence(taps[1], taps, [w, hot, a, song('m', .45)], n, event);
  assert.equal(e.way, 'energy'); assert.equal(e.up, -1); assert.match(e.because, /calmer/);
  const m = r => rank([a, song('m', .45)], n, r, prefs, 2026).find(p => p.song.id === 'm'); assert.ok(m({ ...event, crowd: taps }).score > m(event).score); assert.match(m({ ...event, crowd: taps }).reasons[0], /calmer than Song h/);
});
test('era is used when the crowd grew up with other songs', () => {
  const s = song('n', .8, ['House'], { year: 2024 }), old = song('o', .8, ['House'], { year: 1985 }), e = evidence(tap('losing', s), [], [s, old], now(s), { ...event, age: 'senior' });
  assert.equal(e.way, 'era');
});
test('the DJ setting the next energy is not overridden', () => {
  const calm = song('m', .3), hot = song('h', .85); for (const goal of ['up', 'same', 'down']) assert.notEqual(evidence(tap('losing', x), [], [calm, hot], now(x, { goal }), event)?.way, 'energy');
});
test('Working keeps the direction, and undo takes it all back', () => {
  const k = new Crowd(); k.begin('Club night', 1); k.played(d, 2); k.tap('working', { song: d, track: d.track, place: 70, turn: 1 }, 3);
  const e2 = { ...event, genres: [] }, before = order(lib, now(d), e2), after = rank(lib.concat(song('t', .8, ['Techno'])), now(d), { ...e2, crowd: k.taps }, prefs, 2026);
  assert.equal(after[0].song.id, 't'); assert.match(after[0].reasons[0], /was working/); assert.equal(k.taps[0].part, 'Likely chorus or drop');
  k.undo(); assert.equal(order(lib, now(d), { ...e2, crowd: k.taps }), before);
});
test('a double press counts once, and changing your mind replaces the effect', () => {
  const k = new Crowd(), s = { song: x, track: x.track, place: 5, turn: 1 }; k.begin('Party', 0); assert.ok(k.tap('losing', s, 1000)); assert.equal(k.tap('losing', s, 1200), null); k.tap('working', s, 9000); assert.equal(k.taps.length, 2);
  const list = rank(lib, now(x), { ...event, crowd: k.taps }, prefs, 2026); assert.equal(list[0].song.id, 'a'); assert.ok(!list.some(p => p.reasons.join().includes('losing')));
});
test('review, copy text, and only the last sets are kept', () => {
  const k = new Crowd(); for (let i = 0; i < PAST + 3; i++) { k.begin('Party', i * 1e6); k.played(x, i * 1e6); k.tap('losing', { song: x, track: x.track, place: 65, turn: 1 }, i * 1e6 + 5000); k.played(c, i * 1e6 + 1); k.end(i * 1e6 + 600000); }
  assert.equal(k.past.length, PAST); const r = review(k.past[0]); assert.equal(r.minutes, 10); assert.equal(r.lost.length, 1); assert.match(reviewText(k.past[0], 'today'), /Losing them\nSong x by Artist x, at 1:05, likely chorus or drop, energy 80 of 100, House\n\nPlayed\n1\. Song x/);
  k.forget(k.past[0].id); assert.equal(k.past.length, PAST - 1); k.begin('Empty', 0); k.played(x, 0); assert.equal(k.end(1), null);
  const again = new Crowd(); again.load(structuredClone({ live: { id: 5, at: 5, name: 'Cut short', songs: [{ ...x, at: 9 }, { ...a, at: 60005 }], taps: [] }, past: k.past })); assert.equal(again.past[0].name, 'Cut short'); assert.equal(again.live, null); assert.equal(review(again.past[0]).minutes, 1);
});
test('clean songs only', () => {
  for (const [t, yes] of [['Night (Explicit)', true], ['Night [Dirty Version]', true], ['Dirty Dancing', false], ['Night', false]]) assert.equal(isExplicit({ title: t }), yes);
  assert.equal(isExplicit({ title: 'Night (Explicit)', explicit: false }), false); assert.equal(isExplicit({ title: 'Night', explicit: true }), true);
  const bad = song('z', .8, ['House'], { explicit: true }); assert.ok(!order([a, bad], now(x), { ...event, clean: true }).includes('z')); assert.ok(order([a, bad], now(x), event).includes('z')); assert.equal(opener([bad, c], { ...event, clean: true }).id, 'c');
});
test('how adventurous changes the balance of known and surprising', () => {
  const top = dare => order([a, song('s', .8, ['Funk'])], now(x), { ...event, dare }); assert.equal(top('safe')[0], 'a'); assert.equal(top('balanced')[0], 'a'); assert.equal(top('adventurous')[0], 's');
});
