// Choosing YouTube songs
import assert from 'node:assert/strict';
import test from 'node:test';
import { keysFit, learn, nameOf, planSet, rankTube, see, stays, tapped } from './public/js/yt-pick.js';

test('reads the song and the artist from the names people give videos', () => {
  const is = (title, by, artist, song) => assert.deepEqual(nameOf(title, by), { artist, song }, title);
  is('The Weeknd - Blinding Lights (Official Video)', 'TheWeekndVEVO', 'The Weeknd', 'Blinding Lights'); is('Daft Punk - Get Lucky (Official Audio) ft. Pharrell Williams, Nile Rodgers', 'DaftPunkVEVO', 'Daft Punk', 'Get Lucky'); is('Titanium (feat. Sia)', 'David Guetta - Topic', 'David Guetta', 'Titanium');
  is('Mark Ronson - Uptown Funk (Official Video) ft. Bruno Mars', '', 'Mark Ronson', 'Uptown Funk'); is('ROSÉ & Bruno Mars - APT. (Official Music Video)', 'ROSÉ', 'ROSÉ & Bruno Mars', 'APT.'); is('Avicii - Levels (Skrillex Remix)', '', 'Avicii', 'Levels (Skrillex Remix)'); is('Espresso', 'SabrinaCarpenterVEVO', 'Sabrina Carpenter', 'Espresso'); is('Dua Lipa - Levitating [Official Lyrics Video]', '', 'Dua Lipa', 'Levitating'); is('Adele - Hello | Live at the BBC', '', 'Adele', 'Hello');
});
const song = (id, more = {}) => see({ id, title: `Artist ${id} - Song ${id}`, by: '', parts: [{ name: 'Whole song', start: 0, end: null }], part: 0, facts: { bpm: 120, key: [0, 0], energy: .6, genres: ['pop'], from: { bpm: 'ReccoBeats' }, ...more.facts }, ...more, ...(more.facts && { facts: { bpm: 120, key: [0, 0], energy: .6, genres: ['pop'], ...more.facts } }) });
const event = { type: 'party', genres: ['Pop'], avoid: [], shape: 'steady', minutes: 30, age: 'mixed', dare: 'balanced', crowd: [] }, at = (cur, more = {}) => ({ song: cur, through: 0, goal: 'plan', played: [cur], ...more });
test('the DJ’s own values win, and every value says where it came from', () => { const s = song('a', { mine: { bpm: 100 } }); assert.equal(s.bpm, 100); assert.equal(s.from.bpm, 'you'); assert.equal(s.energy, .6); const none = see({ id: 'x', title: 'T', by: 'B', parts: [] }); assert.equal(none.bpm, null); assert.deepEqual(none.genres, []); assert.deepEqual(none.from, {}); });
test('knows which keys fit', () => { assert.ok(keysFit([0, 0], [9, 1])); assert.ok(keysFit([0, 0], [7, 0])); assert.ok(!keysFit([0, 0], [6, 0])); assert.equal(keysFit(null, [0, 0]), null); });
test('ranks by speed, wishes and past mixes, and never guesses', () => {
  const cur = song('cur'), near = song('near', { facts: { bpm: 121 } }), far = song('far', { facts: { bpm: 150 } }), must = song('must', { facts: { bpm: 150 }, mustPlay: true }), blank = see({ id: 'blank', title: 'X - Y', by: '', parts: [] }), never = song('never', { hidden: true });
  const r = rankTube([cur, far, near, must, blank, never], at(cur), event); assert.deepEqual(r.map(p => p.song.id), ['must', 'near', 'far', 'blank']); assert.ok(r[1].reasons.includes('same speed')); const b = r.at(-1); assert.deepEqual(b.missing, ['speed', 'energy', 'genre']); assert.deepEqual(b.reasons, []);
  const pairs = {}; learn(pairs, 'cur', 'far', 1); learn(pairs, 'cur', 'far', 2); learn(pairs, 'cur', 'far', 3); assert.match(rankTube([far, near], at(cur), event, pairs).find(p => p.song.id === 'far').reasons[0], /3 times/);
  assert.equal(rankTube([near], at(cur, { played: [near, cur] }), event).length, 0, 'a played song does not come back'); assert.equal(rankTube([near], at(cur), { ...event, avoid: ['Pop'] }).length, 0);
  const copy = see({ id: 'copy', title: 'Artist cur - Song cur (Official Video)', by: '', parts: [] }); assert.equal(rankTube([copy], at(cur), event).length, 0, 'nor another video of it');
});
test('the crowd buttons change the next songs, also when some facts are missing', () => {
  const cur = song('cur', { facts: { genres: ['techno'], energy: .7 } }), pop = song('pop'), techno = song('techno', { facts: { genres: ['techno'] } }), blank = see({ id: 'blank', title: 'X - Y', by: '', parts: [] }), tap = kind => ({ ...event, genres: [], crowd: [{ kind, song: cur, turn: 1 }] });
  assert.equal(rankTube([pop, techno, blank], at(cur), tap('losing'))[0].song.id, 'pop'); assert.equal(rankTube([pop, techno, blank], at(cur), tap('working'))[0].song.id, 'techno'); assert.ok(rankTube([blank], at(blank), tap('losing')).every(p => Number.isFinite(p.score)));
});
test('plans a set that fills the time without repeats', () => { const all = Array.from({ length: 20 }, (_, i) => song('s' + i, { long: 200 })), p = planSet(all, event); assert.equal(p.songs.length, 9); assert.equal(new Set(p.songs.map(s => s.id)).size, 9); assert.equal(planSet(all, event, {}, { play: 'short' }).songs.length, 20); assert.equal(planSet([], event).songs.length, 0); assert.equal(stays({ parts: [{ start: 30, end: 90 }], part: 0 }), 60); });
test('finds the speed from taps', () => { assert.equal(tapped([0, 500, 1000, 1500, 2000]), 120); assert.equal(tapped([0, 500]), null); assert.equal(tapped([0, 500, 1000, 3000, 3500]), null); });
