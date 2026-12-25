import test from 'node:test';
import assert from 'node:assert/strict';
import { compare, group, readLicence, searchAll, splitTitle, bestCopy } from '../public/js/library.js';
import { jamendo, openverse, myMusic } from './sources.mjs';

const by = readLicence('https://creativecommons.org/licenses/by/3.0/');
const T = (key, title, artist, seconds, more = {}) => ({ key, source: key.split(':')[0], title, artist, seconds, licence: by, ...more });

test('same recording on two platforms merges', () => {
  assert.equal(compare(T('a:1', 'Café Nights (feat. Mia)', 'DJ Zoë', 200), T('b:1', 'Cafe Nights', 'dj zoe', 201)), 'same');
});
test('remixes, live versions and other artists stay separate', () => {
  const a = T('a:1', 'Glow', 'Ann', 200);
  for (const b of [T('b:1', 'Glow (Club Mix)', 'Ann', 200), T('b:2', 'Glow - Live', 'Ann', 200), T('b:3', 'Glow', 'Ben', 200), T('b:4', 'Glow', 'Ann', 260)]) assert.equal(compare(a, b), 'different');
  assert.equal(compare(T('a:1', 'Glow (Club Mix)', 'Ann', 200), T('b:1', 'Glow [Club Mix]', 'Ann', 200)), 'same');
});
test('uncertain pairs are flagged, not merged', () => {
  const s = group([T('a:1', 'Glow', 'Ann', 200), T('b:1', 'Glow', 'Ann', 207), T('c:1', 'Glow', 'Ann', null)]);
  assert.equal(s.length, 3); assert.equal(s[0].maybe.length, 2);
});
test('near matches cannot chain together', () => {
  assert.equal(group([T('a:1', 'Glow', 'Ann', 200), T('b:1', 'Glow', 'Ann', 202), T('c:1', 'Glow', 'Ann', 204)]).length, 2);
});
test('titles in other scripts and titles with a dash still work', () => {
  assert.equal(compare(T('a:1', '夜曲', '周杰倫', 226), T('b:1', '夜曲', '周杰倫', 226)), 'same');
  assert.equal(compare(T('a:1', '夜曲', '周杰倫', 226), T('b:1', '晴天', '周杰倫', 226)), 'different');
  assert.equal(splitTitle('Vienna - Ink').base, 'vienna ink');
});
test('licences', () => {
  assert.deepEqual([by.mix, by.commercial], [true, true]);
  assert.equal(readLicence('https://creativecommons.org/licenses/by-nd/3.0/').mix, false);
  assert.equal(readLicence('https://creativecommons.org/licenses/by-nc-sa/3.0/').commercial, false);
  assert.equal(readLicence('').mix, false);
  assert.equal(readLicence('https://creativecommons.org/licenses/sampling+/1.0/').mix, false);
});
test('the copy played is one the licence allows', () => {
  const nc = T('a:1', 'Glow', 'Ann', 200, { kbps: 320, licence: readLicence('https://creativecommons.org/licenses/by-nc/3.0/') }), ok = T('b:1', 'Glow', 'Ann', 200, { kbps: 128 });
  assert.equal(bestCopy([nc, ok]).key, 'a:1'); assert.equal(bestCopy([nc, ok], { commercial: true }).key, 'b:1');
});
test('search merges Jamendo, Openverse and own files, and survives a broken source', async () => {
  const lic = 'https://creativecommons.org/licenses/by/3.0/';
  const fetcher = async u => ({ ok: true, json: async () => String(u).includes('jamendo.com')
    ? { headers: { status: 'success' }, results: [{ id: '366912', name: "Club's House DJ", artist_name: 'Felixjd', duration: 396, license_ccurl: lic, audio: 'x', shareurl: 'y' }, { id: '9', name: 'No Mix', artist_name: 'Z', duration: 100, license_ccurl: 'https://creativecommons.org/licenses/by-nd/3.0/' }] }
    : { results: [{ id: 'u1', source: 'jamendo', foreign_landing_url: 'https://www.jamendo.com/track/366912', title: "Club's House DJ", creator: 'Felixjd', duration: 396000, license_url: lic, url: 'x' }] } });
  const r = await searchAll([jamendo('id', fetcher), openverse(fetcher), myMusic([{ id: 1, title: 'Clubs House DJ', artist: 'Felixjd', seconds: 396.07 }]), { id: 'down', search: async () => { throw new Error('offline'); } }], 'house');
  assert.equal(r.songs.length, 1); assert.equal(r.songs[0].play.source, 'own'); assert.equal(r.songs[0].copies.length, 2);
  assert.equal(r.blocked, 1); assert.equal(r.problems[0].source, 'down');
});
