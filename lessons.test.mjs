import test from 'node:test';
import assert from 'node:assert/strict';
import { analyse, energy } from './public/js/analyse.js';
import { cuts, leave } from './public/js/choose.js';
import { bassTimes, drift, explain, half, LESSONS, make, offBeat, rub, scoreCut, scoreMix, scoreOrder, scoreSwap, scoreTaps, SOUNDS, threeNotes } from './public/js/lessons.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
test('taps with known offsets are read exactly', () => {
  const beat = 60 / 122, on = off => Array.from({ length: 16 }, (_, i) => 3.2 + i * beat + off(i) / 1000);
  let r = scoreTaps(on(() => 25), 3.2, beat); near(r.average, 25, 1e-6); near(r.lean, 25, 1e-6); assert.ok(r.good && !r.steady);
  r = scoreTaps(on(i => (i % 2 ? 40 : -40)), 3.2, beat); near(r.average, 40, 1e-6); near(r.lean, 0, 1e-6); assert.ok(!r.steady);
  r = scoreTaps(on(() => 120), 3.2, beat); assert.ok(!r.good && r.steady); near(r.lean, 120, 1e-6);
  near(offBeat(3.2 + 5 * beat - .03, 3.2, beat), -.03);
});
test('loops lock only when the speeds agree', () => { assert.ok(drift(120, 126, 120 / 126).locked); assert.ok(!drift(120, 126, 1).locked); near(drift(120, 126, 1).off, 6); assert.ok(drift(120, 126, .952).locked); });
test('a bass swap is scored on its timing and overlap', () => {
  const beat = .5, land = 20, m = (t, knob, value) => ({ t, knob, value });
  let r = scoreSwap([m(20.05, 'a', -30), m(20.05, 'b', 0)], land, beat); assert.ok(r.good); near(r.off, .05); near(r.both, 0); assert.match(r.text, /Right on the bar. The hand-over was clean/);
  r = scoreSwap([m(18, 'b', 0), m(22, 'a', -30)], land, beat); near(r.both, 8); assert.ok(!r.good);
  r = scoreSwap([m(19, 'a', -30), m(22, 'b', 0)], land, beat); near(r.none, 6); near(r.off, .5); assert.ok(!r.good); assert.match(r.text, /1 beat \(500 ms\) late.*no bass for 6 beats/);
  assert.match(scoreSwap([m(20, 'b', 0)], land, beat).text, /ran together/); assert.match(scoreSwap([], land, beat).text, /never swapped/);
  // A slow slide counts from where the bass stops being heard
  near(bassTimes([m(1, 'a', -6), m(2, 'a', -11), m(3, 'a', -13)], 0, 10).aOff, 3);
});
test('a mix by hand is scored on timing, bass and loudness', () => {
  const w = { begin: 10, land: 18, end: 26, beat: .5 }, x = (t, value) => ({ t, knob: 'x', value }), flat = [.1, .1, .1, .1];
  let r = scoreMix([{ t: 5, knob: 'b', value: -30 }, x(12, .4), x(14, .6), { t: 14, knob: 'a', value: -30 }, { t: 14, knob: 'b', value: 0 }, x(17, 1)], w, flat, flat); assert.ok(r.good, JSON.stringify(r));
  r = scoreMix([x(20, .6), x(21, 1)], w, [.1, .05, .1, .1], flat); assert.deepEqual(r.notes.map(n => n.good), [false, true, false]); near(r.notes[0].off, 4); near(r.notes[2].worst, -6.02, .01); assert.match(r.notes[2].text, /bar 2 of the mix yours was 6 dB quieter/);
  r = scoreMix([x(11, .5), x(16, 1)], w, flat, flat); near(r.notes[1].both, 10); assert.ok(!r.notes[1].good);
  assert.ok(!scoreMix([], w, flat, flat).good);
});
test('the engine reads the practice songs the way they were made', () => {
  const made = Object.fromEntries(['a', 'b', 'clash'].map(k => [k, analyse(half(make(SOUNDS[k])))]));
  for (const [k, t] of Object.entries(made)) { near(t.bpm, SOUNDS[k].bpm, .1); assert.ok(offBeat(t.start, 0, t.bar / 4) < .03, `${k} starts at ${t.start}`); assert.equal(scoreCut(t, 8).good, true, k + JSON.stringify(t.bd)); }
  assert.match(made.a.cam, /^8/); // A minor and C major share all their notes
  assert.equal(scoreCut(made.b, 10).off, 2);
  const exit = leave(made.a, 0), fit = cuts(made.a, exit, made.b)[0], bad = cuts(made.a, exit, made.clash)[0]; assert.ok(fit.notes > .85 && bad.notes < .7, `${fit.notes} ${bad.notes}`);
  assert.ok(rub(threeNotes(made.a, 8, 9), threeNotes(made.clash, 8, 9))); assert.equal(rub([0, 4, 7], [0, 4, 7]), null);
});
test('the five energy clips really rise, by the app’s own measure', () => { const e = ['e1', 'e2', 'e3', 'e4', 'e5'].map(k => energy(analyse(half(make(SOUNDS[k]))))); assert.ok(scoreOrder(e, 1).good && e.every((v, i) => !i || v - e[i - 1] > .03), String(e)); assert.deepEqual(scoreOrder([.2, .6, .4, .8], 1).wrong, [2]); });
test('every reason the app gives leads to a lesson that exists', () => {
  for (const r of ['same speed', '3.1% speed change', 'speed is 20% apart, so it needs a hard cut', 'notes may clash', 'lifts the energy', 'cools things down', 'calmer than planned', 'House suits this event', 'one of your favourites', 'from this crowd’s younger years', 'a change from House, which was losing them', 'a surprise outside the genres you picked']) assert.ok(LESSONS.some(l => l.id === explain(r)?.lesson), r);
  assert.equal(explain('something else entirely'), undefined);
});
