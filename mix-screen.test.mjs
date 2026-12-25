// The picture on the Mix screen: how loud each song is drawn, and how much time it shows
import assert from 'node:assert/strict';
import test from 'node:test';
import { levels, scale } from './public/js/waves.js';

test('every transition starts with only the old song and ends with only the new one', () => {
  for (const style of ['bass', 'instrumental', 'fade', 'filter', 'echo', 'cut']) {
    assert.deepEqual(levels(style, -1), [1, 0], style); assert.deepEqual(levels(style, 1), [0, 1], style);
    for (let u = 0; u < 1; u += .05) for (const v of levels(style, u)) assert.ok(v >= 0 && v <= 1, `${style} at ${u}`);
  }
});
test('a mix by hand follows the crossfader, not the clock', () => {
  assert.deepEqual(levels('hand', -.5, .5), [1, 0]); const [a, b] = levels('hand', 5, 0); assert.equal(a, 1); assert.equal(b, 0); assert.ok(levels('hand', .1, 1)[1] === 1);
});
test('the coming mix always fits on the screen, and the picture only moves closer as it comes nearer', () => {
  for (const w of [390, 820, 1360]) { let was = 0; for (let wait = 400; wait >= 0; wait--) { const s = scale(w, wait, 8); assert.ok(wait * s <= .48 * w + 1e-9); assert.ok(s >= was); was = s; } assert.ok(8 * was < .2 * w); }
});
