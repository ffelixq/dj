import test from 'node:test';
import assert from 'node:assert/strict';
import { best, copiesOf, Index, merge, playing, remember, setApart, setTogether, split, use } from '../public/js/copies.js';
import { ownFile, platform, readLicence } from '../public/js/library.js';
import { Playlists } from '../public/js/playlists.js';
import { kind, readTags } from '../public/js/tags.js';
import { rank } from '../public/js/choose.js';
import { analyse, energy, SR } from '../public/js/analyse.js';

const lic = c => readLicence(`https://creativecommons.org/licenses/${c}/3.0/`), T = n => ({ bpm: n });
// A song exactly as the first version of the app saved it
const old = (n, more = {}) => ({ id: `jamendo:${n}`, key: `jamendo:${n}`, source: 'jamendo', title: 'Glow', artist: 'Ann', seconds: 200, isrc: null, genres: ['house'], year: 2010, licence: lic('by-nc'), licenceUrl: 'u' + n, page: `https://www.jamendo.com/track/${n}`, track: T(n), energy: .5, added: 1, versions: 1, ...more });
const own = (n, more = {}) => ({ id: `own:${n}`, key: `own:${n}`, source: 'own', title: 'Glow', artist: 'Ann', seconds: 207, licence: ownFile, genres: [], track: T(n), energy: .7, added: 2, ...more });

test('songs from the first version still work and are not changed by looking', () => {
  const s = old(1), was = JSON.stringify(s); assert.deepEqual([playing(s), copiesOf(s).length, platform(s), best(s)], ['jamendo:1', 1, 'Jamendo', 'jamendo:1']); new Index([s]).maybe(s); assert.equal(JSON.stringify(s), was);
});
test('merge keeps every licence and credit, plays the best copy, and splits again', () => {
  const a = old(1, { liked: true }), b = own(2, { mustPlay: true }); merge(a, b);
  assert.deepEqual(a.copies.map(c => [c.id, c.licence.code, c.page]), [['jamendo:1', 'by-nc', 'https://www.jamendo.com/track/1'], ['own:2', 'own-file', undefined]]);
  assert.equal(best(a), 'own:2'); use(a, 'own:2');
  assert.deepEqual([a.id, a.key, a.track.bpm, a.energy, a.seconds, a.page, a.liked, a.mustPlay], ['jamendo:1', 'own:2', 2, .7, 207, null, true, true]);
  use(a, 'jamendo:1'); assert.deepEqual([a.track.bpm, a.page, a.licenceUrl, a.by], [1, 'https://www.jamendo.com/track/1', 'u1', 'Ann']); use(a, 'own:2');
  const part = split(a, 'own:2', 'own:2');
  assert.deepEqual([part.id, part.track.bpm, part.source, a.key, a.track.bpm, a.copies.length], ['own:2', 2, 'own', 'jamendo:1', 1, 1]);
});
test('a paid event never plays a non-commercial copy, and copies that failed are skipped', () => {
  const a = old(1, { kbps: 320 }); merge(a, old(3, { licence: lic('by'), kbps: 128 }));
  assert.equal(best(a), 'jamendo:1'); assert.equal(best(a, { paid: true }), 'jamendo:3'); assert.equal(best(a, { skip: new Set(['jamendo:1']) }), 'jamendo:3'); assert.equal(best(a, { paid: true, skip: new Set(['jamendo:3']) }), null);
});
test('copies that were not studied cannot be used by mistake', () => { const a = old(1); assert.equal(remember(a, [{ id: 'jamendo:9', licence: lic('by') }]), true); assert.equal(remember(a, [{ id: 'jamendo:9' }]), false); assert.throws(() => use(a, 'jamendo:9')); assert.equal(a.track.bpm, 1); });
test('both answers about a possible duplicate are remembered', () => {
  const a = old(1), b = own(2), apart = new Set(); assert.equal(new Index([a, b], apart).maybe(a), b); assert.equal(new Index([a, b]).maybe(b), a);
  setApart(apart, a, b); const saved = new Set(JSON.parse(JSON.stringify([...apart]))); assert.equal(new Index([a, b], saved).maybe(a), undefined); assert.equal(new Index([a, b], saved).maybe(b), undefined);
  assert.equal(new Index([a], saved).twin({ ...b, seconds: 200 }), undefined); setTogether(saved, a, b); assert.equal(new Index([a], saved).twin({ ...b, seconds: 200 }), a);
});
test('a search result is recognised by any copy, and a corrected name is checked again', () => {
  const a = old(1); remember(a, [{ id: 'openverse:x', title: 'Glow', artist: 'Ann', licence: lic('by') }]); assert.equal(new Index([a]).twin({ id: 'openverse:x', title: 'Other' }), a);
  const b = own(2, { title: 'track 01', artist: '' }); assert.equal(new Index([a, b]).maybe(b), undefined); b.title = 'Glow'; b.artist = 'Ann'; assert.equal(new Index([a, b]).maybe(b), a);
});
test('1,000 songs are checked for duplicates quickly', () => {
  const many = Array.from({ length: 1000 }, (_, i) => old(i, { title: `Song ${i % 500}`, artist: `Artist ${i % 500}`, seconds: 200 + (i >= 500 ? 5 : 0) })), t = performance.now(), ix = new Index(many); const hits = many.filter(s => ix.maybe(s)).length;
  assert.equal(hits, 1000); assert.ok(performance.now() - t < 1500);
});
test('playlists', async () => {
  let saved; const l = new Playlists(all => { saved = JSON.stringify(all); }), p = await l.create('  Friday '); for (const s of ['a', 'b', 'c', 'a']) await l.add(p.id, s);
  await assert.rejects(l.create('friday')); await assert.rejects(l.create(' ')); await l.move(p.id, 'c', -1); await l.move(p.id, 'a', -1); assert.deepEqual(p.songs, ['a', 'c', 'b']);
  await l.swap('c', 'a'); assert.deepEqual(p.songs, ['a', 'b']); await l.swap('b'); await l.rename(p.id, 'FRIDAY'); assert.deepEqual(JSON.parse(saved), [{ id: p.id, name: 'FRIDAY', songs: ['a'] }]); await l.remove(p.id); assert.equal(saved, '[]');
});

const u32 = (n, little) => { const b = Buffer.alloc(4); little ? b.writeUInt32LE(n) : b.writeUInt32BE(n); return b; }, L = s => Buffer.concat([u32(Buffer.byteLength(s), true), Buffer.from(s)]);
const comment = () => Buffer.concat([L('maker'), u32(4, true), L('TITLE=Café'), L('artist=Zoë'), L('GENRE=House'), L('DATE=2012-05-01')]);
const box = (name, ...kids) => { const b = Buffer.concat(kids); return Buffer.concat([u32(b.length + 8), Buffer.from(name, 'latin1'), b]); }, fact = (name, text) => box(name, box('data', u32(1), u32(0), Buffer.from(text)));
test('tags from FLAC, Ogg and M4A, and damaged files fall back to the name', () => {
  const c = comment(), want = { title: 'Café', artist: 'Zoë', year: 2012, isrc: null, genres: ['House'] };
  const flac = Buffer.concat([Buffer.from('fLaC'), Buffer.from([0, 0, 0, 34]), Buffer.alloc(34), Buffer.from([0x84, 0, c.length >> 8, c.length & 255]), c]); assert.deepEqual(readTags(flac, 'x.flac'), want);
  assert.deepEqual(readTags(Buffer.concat([Buffer.from('OggS'), Buffer.alloc(40), Buffer.from('\x03vorbis'), c]), 'x.ogg'), want); assert.deepEqual(readTags(Buffer.concat([Buffer.from('OggS'), Buffer.alloc(40), Buffer.from('OpusTags'), c]), 'x.opus'), want);
  const m4a = Buffer.concat([box('ftyp', Buffer.from('M4A \0\0\0\0')), box('mdat', Buffer.alloc(500)), box('moov', box('mvhd', Buffer.alloc(20)), box('udta', box('meta', u32(0), box('hdlr', Buffer.alloc(25)), box('ilst', fact('\xa9nam', 'Café'), fact('\xa9ART', 'Zoë'), fact('\xa9gen', 'House'), fact('\xa9day', '2012')))))]); assert.deepEqual(readTags(m4a, 'x.m4a'), want);
  for (const b of [flac, m4a]) for (let n = 0; n < b.length; n += 7) readTags(b.subarray(0, n), 'x');
  assert.equal(readTags(m4a.subarray(0, 700), '01 Ann - Glow.m4a').title, 'Glow');
});
test('says what a file is', () => {
  assert.equal(kind(Buffer.concat([u32(20), Buffer.from('ftypM4P ')]), 'x.m4a'), 'locked'); assert.equal(kind(Buffer.from('hello there, text'), 'x.pdf'), 'not sound'); assert.equal(kind(Buffer.from([0x30, 0x26, 0xb2, 0x75]), 'x.wma'), 'WMA'); assert.equal(kind(Buffer.from('fLaC'), 'x'), 'FLAC');
});
test('must-play songs are lifted, say so, and stop once played', () => {
  const x = new Float32Array(SR * 90).map((_, i) => Math.exp(-(i % (SR / 2)) / 900) * Math.sin(i / 20)), track = analyse(x), song = (id, more) => ({ id, key: id, title: id, artist: id, seconds: 90, genres: [], energy: energy(track), track, licence: ownFile, ...more });
  const now = song('now'), a = song('a'), b = song('b', { mustPlay: true }), go = played => rank([now, a, b], { song: now, track, exit: 16, through: 0, played }, { type: 'party', genres: [], avoid: [] }, {});
  const r = go([now]); assert.equal(r[0].song.id, 'b'); assert.match(r[0].reasons[0], /must-play/); assert.deepEqual(go([now, b]).map(p => p.song.id), ['a']);
});

test('Jamendo names are shown without web page codes', async () => {
  const { plain } = await import('./sources.mjs');
  assert.equal(plain('Tom &amp;amp; Ann'), 'Tom & Ann'); assert.equal(plain('Don&#039;t &lt;3'), "Don't <3"); assert.equal(plain('R&B'), 'R&B');
});
