import test from 'node:test';
import assert from 'node:assert/strict';
import { Deck, inTime, loopAt, matched, Pair, PIECE, wrap } from '../public/js/board-deck.js';
import { blend, eqKnob, eqLevel, exact, leading, meet, pads } from '../public/js/board-engine.js';
import { Line } from '../public/js/mixer.js';

const SR = 44100, near = (a, b, d, m = '') => assert.ok(Math.abs(a - b) <= d, `${m} ${a} should be within ${d} of ${b}`);
const tone = (n, f = 220) => new Float32Array(n).map((_, i) => .4 * Math.sin(2 * Math.PI * f * i / SR));
// Two decks with a song of `secs` seconds each. bars in seconds.
function pair(barA = 2, barB = 2, secs = 60, wave = tone) {
  const p = new Pair(SR), x = wave(secs * SR); [barA, barB].forEach((bar, d) => { p.post({ do: 'load', d, id: d + 1, len: x.length, bar: bar * SR, start: (.3 + d * .2) * SR, level: 1 }); for (let i = 0; i * PIECE < x.length; i++) p.post({ do: 'piece', d, id: d + 1, i, chs: [x.slice(i * PIECE, (i + 1) * PIECE)] }); });
  p.run = n => { const L = [new Float32Array(n), new Float32Array(n)]; for (let o = 0; o < n; o += 128) { const outs = [0, 1].map(() => [new Float32Array(128), new Float32Array(128)]); p.render(outs, 128); outs.forEach((q, i) => L[i].set(q[0].subarray(0, Math.min(128, n - o)), o)); } return L; }; p.x = x; return p;
}
const apart = p => { const [a, b] = p.decks.map(d => (d.pos - d.start) / d.bar); return ((b - a) - Math.round(b - a)) * p.decks[0].bar / p.decks[0].rate / SR * 1000; }; // milliseconds between the bars
const corner = x => { let m = 0; for (let i = 2; i < x.length; i++) m = Math.max(m, Math.abs(x[i] - 2 * x[i - 1] + x[i - 2])); return m; };

test('a deck at its own speed passes the song unchanged, across pieces too', () => {
  const p = pair(); p.post({ do: 'jump', d: 0, pos: PIECE - 1000 }); p.post({ do: 'play', d: 0, on: true }); const [L] = p.run(3000);
  for (let i = 300; i < 3000; i++) assert.equal(L[i], p.x[PIECE - 1000 + i]); assert.equal(p.decks[0].pos, PIECE - 1000 + 3072);
});
test('a changed speed keeps the sound clean and the place exact', () => {
  const p = pair(); p.post({ do: 'rate', d: 0, rate: 1.05 }); p.post({ do: 'play', d: 0, on: true }); const [L] = p.run(44032);
  near(p.decks[0].pos, 44032 * 1.05, 1e-4); for (let i = 1000; i < 40000; i += 37) near(L[i], .4 * Math.sin(2 * Math.PI * 220 * i * 1.05 / SR), .0005);
});
test('sync matches speed, beats and bars, and holds', () => {
  const p = pair(1.875, 2.087); p.post({ do: 'jump', d: 0, pos: 7.77 * SR }); p.post({ do: 'jump', d: 1, pos: 20 * SR }); p.post({ do: 'play', d: 0, on: true }); p.run(12800); p.post({ do: 'play', d: 1, on: true }); p.run(6400); assert.ok(Math.abs(apart(p)) > 1);
  p.post({ do: 'sync', d: 1, on: true }); near(p.decks[1].rate, 2.087 / 1.875, 1e-12); p.run(128); near(apart(p), 0, 1e-6);
  p.run(SR * 5); near(apart(p), 0, 1e-6, 'after 5 seconds'); p.post({ do: 'rate', d: 0, rate: 1.03 }); p.run(SR * 3); near(apart(p), 0, 1e-6, 'after the leader changed speed'); near(p.decks[1].v / p.decks[0].v, 2.087 / 1.875, 1e-9);
  p.post({ do: 'jump', d: 1, pos: 9 * SR }); p.run(1280); near(apart(p), 0, 1e-6, 'after a cut'); near(p.decks[1].pos, 9 * SR, 1.1 * SR);
});
test('sync works at half and double time', () => {
  assert.equal(matched(1, 2, 4), 1); assert.equal(matched(1, 2, 1), 1); near(matched(1, 2, 3.9), .975, 1e-12);
  const o = { pos: 10.5, rate: 1, start: 0, bar: 2, trim: 0 }, slow = { rate: .975, start: 0, bar: 3.9, trim: 0 }; const at = inTime(slow, o, 7.8) / 3.9; near(at % 1, (5.25 / 2) % 1, 1e-9);
});
test('a loop starts on the nearest beat and never drifts', () => {
  const l = loopAt(10.1, 0, 2, 4); near(l.a, 10, 1e-9); near(l.z, 12, 1e-9); near(wrap(12.3, l), 10.3, 1e-9); near(loopAt(10.4, 0, 2, 1).a, 10.5, 1e-9);
  const p = pair(1.875, 2.087); p.post({ do: 'play', d: 0, on: true }); p.run(6400); p.post({ do: 'sync', d: 1, on: true }); p.post({ do: 'jump', d: 1, pos: 12 * SR }); p.post({ do: 'play', d: 1, on: true }); p.run(12800); p.post({ do: 'loop', d: 1, beats: 4 }); const { a, z } = p.decks[1].loop;
  for (let k = 0; k < 40; k++) { p.run(12800); assert.ok(p.decks[1].pos < z); } assert.ok(p.decks[1].pos >= a); near(apart(p), 0, 1e-6);
  p.post({ do: 'loop', d: 1, beats: 1 }); p.run(6400); p.post({ do: 'loop', d: 1, beats: 0 }); p.run(1280); near(apart(p), 0, 1e-6, 'bars meet again after a loop of one beat');
});
test('a nudge moves the song a little, and later cuts keep it', () => {
  const p = pair(); p.post({ do: 'play', d: 0, on: true }); p.post({ do: 'sync', d: 1, on: true }); p.post({ do: 'play', d: 1, on: true }); p.run(12800); p.post({ do: 'bend', d: 1, by: .04 }); p.run(8832); p.post({ do: 'bend', d: 1, by: 0 }); p.run(12800);
  const moved = apart(p); near(moved, 8, .3); p.post({ do: 'jump', d: 1, pos: 20 * SR }); p.run(1280); near(apart(p), moved, 1e-6); const q = pair(); q.post({ do: 'move', d: 0, by: 882 }); assert.equal(q.decks[0].pos, 882);
});
test('cuts, loops, scratching, play and pause make no clicks', () => {
  const p = pair(), usual = corner(p.x.subarray(0, 5000)); p.post({ do: 'jump', d: 0, pos: 5 * SR }); p.post({ do: 'play', d: 0, on: true }); const out = [p.run(4096)[0]]; const go = m => { p.post({ d: 0, ...m }); out.push(p.run(4096)[0]); };
  go({ do: 'jump', pos: 11.123 * SR }); go({ do: 'loop', beats: 1 }); for (let i = 0; i < 5; i++) out.push(p.run(4096)[0]); go({ do: 'loop', beats: 0 }); go({ do: 'play', on: false }); go({ do: 'play', on: true }); go({ do: 'grab' }); for (let i = 0; i < 20; i++) go({ do: 'drag', by: 300 * (i % 5 - 2) }); go({ do: 'drop' });
  const all = new Float32Array(out.length * 4096); out.forEach((x, i) => all.set(x, i * 4096)); assert.ok(corner(all) < usual * 4, `${corner(all)} against ${usual}`); assert.ok(all.every(v => Math.abs(v) < .6));
});
test('a held wheel follows the hand, and a synced song falls back in time', () => {
  const p = pair(); p.post({ do: 'jump', d: 1, pos: 10 * SR }); p.post({ do: 'grab', d: 1 }); p.post({ do: 'drag', d: 1, by: -5000 }); p.run(12800); near(p.decks[1].pos, 10 * SR - 5000, 5); p.post({ do: 'drop', d: 1 }); p.run(1280); near(p.decks[1].pos, 10 * SR - 5000, 5);
  p.post({ do: 'play', d: 0, on: true }); p.post({ do: 'sync', d: 1, on: true }); p.post({ do: 'play', d: 1, on: true }); p.run(6400); p.post({ do: 'grab', d: 1 }); p.post({ do: 'drag', d: 1, by: -9000 }); p.run(6400); p.post({ do: 'drop', d: 1 }); p.run(6400); near(apart(p), 0, 1e-6);
});
test('singing that is not known yet leaves the full song playing', () => {
  const p = pair(), half = i => p.x.slice(i * PIECE, (i + 1) * PIECE).map(v => v / 2); p.post({ do: 'piece', d: 0, id: 1, sung: true, i: 0, chs: [half(0)] }); p.post({ do: 'jump', d: 0, pos: 1000 }); p.post({ do: 'play', d: 0, on: true }); p.post({ do: 'parts', d: 0, whole: 1, voice: -1 }); p.run(6400);
  let at = p.decks[0].pos, [L] = p.run(1280); for (let i = 0; i < 1280; i++) near(L[i], p.x[at + i] / 2, 1e-6); p.post({ do: 'jump', d: 0, pos: 2 * PIECE + 100 }); p.run(6400); at = p.decks[0].pos; [L] = p.run(1280); assert.ok(p.decks[0].dry); for (let i = 0; i < 1280; i++) near(L[i], p.x[at + i], 1e-6);
});
test('things planned ahead happen on their exact sample, also when the message is late', () => {
  const p = pair(); p.post({ do: 'play', d: 0, on: true, pos: 5000, free: true, at: 1000 }); p.run(1280); near(p.decks[0].pos, 5280, 1e-9); p.post({ do: 'play', d: 1, on: true, pos: 5000, free: true, at: 1000 }); near(p.decks[1].pos, 5280, 1e-9); p.post({ do: 'play', d: 0, on: false, at: 5000, tag: 'mix' }); p.post({ do: 'cancel', tag: 'mix' }); p.run(6400); assert.ok(p.decks[0].playing);
});
test('echo repeats the last beat after a song stops, and dies away', () => {
  const p = pair(2, 2); p.post({ do: 'jump', d: 0, pos: 5 * SR }); p.post({ do: 'play', d: 0, on: true }); p.post({ do: 'echo', d: 0, on: true }); p.run(SR); p.post({ do: 'play', d: 0, on: false }); p.post({ do: 'echo', d: 0, on: false }); p.run(1280);
  const size = x => Math.sqrt(x.reduce((a, b) => a + b * b, 0) / x.length), one = size(p.run(12800)[0]); assert.ok(one > .01); p.run(SR * 8); assert.ok(size(p.run(12800)[0]) < one / 100);
});

test('Mix now starts on a group of four bars and lands the cut on a bar', () => {
  const a = { pos: 21.3 * SR, rate: 1, start: .3 * SR, bar: 2 * SR, trim: 0, n: 100, group: 0 }, b = { rate: 1, start: .1 * SR, bar: 2.1 * SR, trim: 0 }, m = blend(a, b, 1000, { cue: (.1 + 16 * 2.1) * SR, sr: SR });
  near(m.begin, 1000 + (.3 + 12 * 2 - 21.3) * SR, 1e-6); near(m.land - m.begin, 8 * SR, 1e-6); near(m.from + (m.land - m.start) * m.rate, (.1 + 16 * 2.1) * SR, 1e-6); assert.equal(m.cut, false);
  const early = blend(a, b, 1000, { cue: .1 * SR, sr: SR }); assert.equal(early.from, 0); near((early.land - early.start) * early.rate, .1 * SR, 1e-6); assert.equal(blend(a, { ...b, bar: 2.5 * SR }, 0, { cue: 0, sr: SR }).cut, true); assert.equal(blend({ ...a, n: 11 }, b, 0, { cue: 0, sr: SR }).cut, true);
});
test('the leading song is the louder one, without flickering', () => {
  const d = [{ playing: true, volume: 1 }, { playing: true, volume: 1 }]; assert.equal(leading(0, d, 0), 0); assert.equal(leading(0, d, .52), 0); assert.equal(leading(0, d, .7), 1); assert.equal(leading(1, d, .48), 1); assert.equal(leading(0, [{ playing: false, volume: 1 }, d[1]], .5), 1); assert.equal(leading(0, [{ playing: false, volume: 1 }, d[1]], 0), 0);
});
test('knobs and decibels agree', () => { assert.equal(eqLevel(50), 0); assert.equal(eqLevel(100), 6); assert.equal(eqLevel(0), -40); for (const db of [-30, -12, -3, 0, 4, 6]) near(eqLevel(eqKnob(db)), db, 1); });
test('every song gets up to four different pads', () => {
  const B = Array.from({ length: 60 }, () => ({ r: 1, h: 1, c: new Array(12).fill(1) })), S = [0, 8, 16, 32, 48].map((a, i, l) => ({ a, z: l[i + 1] ?? 60, label: 'Quiet part', r: 1 })), t = { start: .5, bar: 2, n: 60, B, S, nov: new Array(60).fill(0) };
  assert.equal(pads(t).length, 4); const p = pads(t, t, 32); assert.equal(new Set(p.map(c => c.bar)).size, 4); assert.equal(p[0].time, .5 + p[0].bar * 2);
});
test('taking over finds the exact sample a voice is at', () => {
  const v = { line: new Line(1, 5), made: null }; assert.equal(exact(v, 3 * SR, SR), 7 * SR); assert.equal(meet(v, 3, SR), 3 * SR);
  const H = 1764, cuts = [0, 1700, 3500, 5290], made = { a: 1000, cuts }, line = new Line(1, 1000 / SR, { rate: 1.02, hold: .1, glide: .06 }, 4 * H / SR, (1000 + 5290 + H) / SR), w = { line, made };
  assert.equal(meet(w, 1.05, SR), SR + 2 * H); assert.equal(exact(w, SR + 2 * H, SR), 1000 + 1700 + H); assert.equal(exact(w, SR + 4 * H + 10, SR), 1000 + 5290 + H + 10);
});
