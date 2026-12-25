import test from 'node:test';
import assert from 'node:assert/strict';
import { label } from '../public/js/analyse.js';
import { credits, rules, songList } from '../public/js/recorder.js';
import { style } from '../public/js/choose.js';
import { Line, Mixer } from '../public/js/mixer.js';
import { singing, SIZE } from '../public/js/stem-math.js';
import { gather, PIECE, Stems } from '../public/js/stems.js';
import { follow, pace, stretch, travelled } from '../public/js/stretch.js';

const near = (a, b, d, m) => assert.ok(Math.abs(a - b) <= d, `${m ?? ''} ${a} should be within ${d} of ${b}`);
const track = (bar, start = 0, n = 100) => ({ bar, start, n });

test('distance travelled is the speed added up, with and without a list of speeds', () => {
  const plain = { rate: 1.06, hold: 5, glide: 8 }, listed = { ...plain, knots: [[0, 1.06], [5, 1.06], [13, 1]] }, bent = { rate: 1.1, hold: 6, glide: 4, knots: [[0, 1.1], [2, 1.04], [6, 1.04], [10, 1]] };
  for (const u of [0, 1, 5, 9, 13, 20]) near(travelled(u, plain), travelled(u, listed), 1e-9);
  let d = 0; for (let i = 0; i < 12000; i++) d += pace((i + .5) / 1000, bent) / 1000; near(d, travelled(12, bent), 1e-6);
});

test('the next song keeps in time with a song that is still easing back to its own speed', () => {
  const shape = { rate: 1.08, hold: 0, glide: 24 }, A = { item: { track: track(2) }, line: new Line(10, 8, shape, 24, 8 + travelled(24, shape)) };
  for (const style of ['bass', 'fade', 'filter', 'instrumental', 'hand']) for (const bars of [2, 4, 8]) {
    const B = track(1.95, .3), p = Mixer.prototype.plan(A, { track: B }, { exit: 12, bar: 9, style, bars, max: .08 }), line = new Line(p.start, p.from, p.shape, p.shape.hold + p.shape.glide, p.from + travelled(p.shape.hold + p.shape.glide, p.shape));
    assert.equal(p.style, style); near(line.song(p.land), .3 + 9 * 1.95, 1e-6);
    for (let k = 0; k <= bars * 4; k++) { const clock = A.line.clock((12 - k / 4) * 2); near(((line.song(clock) - .3) / 1.95 - 9 + k / 4) * 1.95, 0, .001, `${style} beat ${k}`); }
  }
});

test('a song that starts inside the blend still lands on its beat', () => {
  const A = { item: { track: track(2) }, line: new Line(0, 0) }, p = Mixer.prototype.plan(A, { track: track(1.96, .5) }, { exit: 20, bar: 1, style: 'bass', bars: 4 });
  assert.equal(p.from, 0); near(new Line(p.start, 0, p.shape, 99).song(40), .5 + 1.96, 1e-6);
});

test('speeds too far apart: only an echo or a cut', () => {
  const A = { item: { track: track(2) }, line: new Line(0, 0) }, B = { track: track(1.6) };
  assert.equal(Mixer.prototype.plan(A, B, { exit: 20, bar: 8, style: 'filter', bars: 4 }).style, 'cut');
  const p = Mixer.prototype.plan(A, B, { exit: 20, bar: 8, style: 'echo', bars: 0 }); assert.equal(p.style, 'echo'); assert.equal(p.shape, null); near(p.start, 40, 1e-9); near(p.from, 12.8, 1e-9);
});

test('a second version stretched with the same slices adds up exactly', () => {
  const sr = 8000, x = new Float32Array(sr * 6).map((_, i) => Math.sin(i * .11) * .4 + Math.sin(i * .031) * .2), v = x.map((s, i) => s * (.5 + .4 * Math.sin(i / 900))), shape = { rate: 1.05, hold: 1, glide: 2 };
  const all = stretch([x], sr, 100, shape), one = follow([v], sr, all.cuts).out[0], rest = follow([x.map((s, i) => s - v[i])], sr, all.cuts).out[0];
  assert.equal(one.length, all.out[0].length); for (let i = 0; i < one.length; i += 97) near(one[i] + rest[i], all.out[0][i], 1e-5);
});

test('separation: the shares add up to the song, and each channel stays on its side', async () => {
  const l = new Float32Array(SIZE).map((_, i) => .3 * Math.sin(i * .05)), r = new Float32Array(SIZE).map((_, i) => .2 * Math.sin(i * .02 + 1));
  const all = await singing(l, r, async s => [s, new Float32Array(s.length)]), half = await singing(l, r, async s => [s, s]);
  for (let i = 5000; i < SIZE - 5000; i += 777) { near(all[0][i], l[i], 2e-4); near(all[1][i], r[i], 2e-4); near(half[0][i], l[i] / 2, 2e-4); }
});

test('separation knows how far it has got', () => {
  const buffer = { length: PIECE * 3 + 1000, sampleRate: 44100, duration: (PIECE * 3 + 1000) / 44100, numberOfChannels: 1 }, piece = n => ({ length: n, getChannelData: () => new Float32Array(n).fill(.5) }), item = { buffer }, s = new Stems(() => {});
  assert.equal(s.reach(item, 5), 5); assert.equal(gather(item, 0, 10), null);
  item.vox = new Map([[0, piece(PIECE)], [1, piece(PIECE)], [3, piece(1000)]]); assert.equal(s.reach(item, 5), 20); assert.ok(s.covers(item, 5, 20)); assert.ok(!s.covers(item, 5, 21));
  assert.equal(gather(item, PIECE - 10, PIECE + 10)[0].every(v => v === .5), true); assert.equal(gather(item, PIECE, 2 * PIECE + 1), null);
  item.vox.set(2, piece(PIECE)); assert.ok(s.covers(item, 0, 999));
});

test('each transition is suggested for a reason', () => {
  const pick = (m, n, a, b, p = {}) => style(m, n, a, b, { style: 'auto', bars: '', ...p }).style;
  assert.equal(pick(false, .9, .9, .9), 'echo'); assert.equal(pick(false, .9, .5, .9), 'cut'); assert.equal(pick(false, .9, .9, .9, { style: 'cut' }), 'cut'); assert.equal(pick(true, .5, .9, .9), 'cut'); assert.equal(pick(true, .5, .9, .5), 'echo');
  assert.equal(pick(true, .9, .5, .5), 'fade'); assert.equal(pick(true, .9, .7, 1), 'filter'); assert.equal(pick(true, .9, .9, .9), 'bass'); assert.equal(pick(true, .9, .9, .9, { voices: true }), 'instrumental'); assert.equal(style(true, .9, .9, .9, { style: 'echo' }).bars, 0);
});

// Bars with a loudness and a chord, enough for label()
const song = plan => { const B = [], S = []; for (const [n, r, chords, noise = 0] of plan) { const a = B.length; for (let i = 0; i < n; i++) { const c = new Array(12).fill(.2); for (const d of [0, 4, 7]) c[(chords[i % chords.length] + d) % 12] += 1; c[(B.length * 7) % 12] += noise; B.push({ r, c, h: .2 }); } S.push({ a, z: B.length, r }); } const t = { n: B.length, B, S }; label(t); return S.map(s => s.label); };
const V = [0, 9, 5, 7], C = [5, 7, 0, 9], hot = l => l.map(x => +x.startsWith('Likely'));

test('likely choruses: loud, returning and standing out', () => {
  assert.deepEqual(hot(song([[8, .5, V], [16, .75, V], [16, 1, C], [16, .75, V], [16, 1, C], [8, .5, V]])), [0, 0, 1, 0, 1, 0]);
  // the verse is almost as loud and shares its chords
  assert.deepEqual(hot(song([[8, .6, V], [16, .9, V], [16, 1, V], [8, .4, V], [8, .9, V], [16, 1, V], [8, .6, V]])), [0, 0, 1, 0, 0, 1, 0]);
  // stays loud throughout: nothing stands out
  assert.deepEqual(hot(song([[16, .97, V], [16, 1, C], [16, .98, V], [16, 1, C], [16, .97, V]])), [0, 0, 0, 0, 0]);
  // one louder part that never returns does not hide the choruses
  assert.deepEqual(hot(song([[8, .5, V], [16, .7, V], [16, .9, C], [16, .7, V], [16, .9, C], [8, 1.1, [1, 6, 2, 10, 3, 8, 11, 4]], [16, .9, C], [8, .4, V]])), [0, 0, 1, 0, 1, 0, 0, 0]);
});

test('credits and conditions of a recorded set', () => {
  const cc = (title, code) => ({ title, artist: 'Ana', source: 'jamendo', page: 'https://www.jamendo.com/track/1', licenceUrl: 'https://creativecommons.org/licenses/' + code + '/3.0/', licence: { code, credit: true, commercial: !code.includes('nc'), shareAlike: code.includes('sa') } }), own = { title: 'Mine', artist: '', source: 'own', licence: { code: 'own-file' } };
  const list = [{ song: cc('One', 'by'), at: 0 }, { song: own, at: 61 }, { song: cc('Two', 'by-nc-sa'), at: 125 }];
  assert.match(songList(list), /^0:00 One by Ana\n1:01 Mine\n2:05 Two by Ana$/);
  assert.match(credits(list), /"One" by Ana, https:\S+track\/1, licensed under CC BY 3\.0, https:\S+/); assert.match(credits(list), /CC BY-NC-SA 3\.0/); assert.doesNotMatch(credits(list), /Mine/); assert.match(credits(list), /mixed/);
  const r = rules(list).join(' '); assert.match(r, /permission/); assert.match(r, /money/); assert.match(r, /same licence/);
  assert.equal(rules([{ song: cc('One', 'by') }]).length, 1); assert.match(rules([{ song: cc('A', 'by-sa') }, { song: cc('B', 'by-nc-sa') }]).join(' '), /cannot both/); assert.equal(credits([{ song: own }]), '');
});
