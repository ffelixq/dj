import test from 'node:test';
import assert from 'node:assert/strict';
import { AGES, EVENTS, planned, SHAPES } from './public/js/choose.js';
import { LENGTHS, night, summary } from './public/js/event-plan.js';

const event = { type: 'party', age: 'mixed', genres: ['Pop', 'House', 'Hip hop'], avoid: [], shape: 'build', minutes: 60, paid: false, clean: false };
test('the drawing is the real energy plan', () => {
  for (const type of Object.keys(EVENTS)) for (const shape of Object.keys(SHAPES)) { const e = { ...event, type, shape }, n = night(e, 5); assert.deepEqual(n, [0, .25, .5, .75, 1].map(p => planned(e, p))); assert.ok(n.every(v => v > 0 && v <= 1)); }
  assert.ok(night(event, 9).at(-1) > night(event, 9)[0]); assert.ok(night({ ...event, shape: 'down' }, 9).at(-1) < night({ ...event, shape: 'down' }, 9)[0]);
});
test('the sentence says what was chosen', () => {
  assert.equal(summary(event), 'Pop, house and hip hop for mixed ages, building up over 1 hour.');
  assert.equal(summary({ ...event, genres: [], age: 'teens', shape: 'steady', minutes: '30' }), 'Any music for under 18s, at a steady energy for 30 minutes.');
  assert.equal(summary({ ...event, genres: ['House', 'EDM', 'R&B', 'Drum and bass'], age: 'young', paid: true, clean: true, shape: 'waves', minutes: '240' }), 'House, EDM, R&B and drum and bass, clean songs only, for a paid event with ages 18 to 25, rising and falling over 4 hours.');
  assert.equal(summary({ ...event, genres: ['Pop', 'Disco', 'Soul', 'Funk', 'Jazz'], age: 'senior', shape: 'down' }), 'Pop, disco, soul and 2 more for over 60s, winding down over 1 hour.');
  for (const age of Object.keys(AGES)) for (const minutes of Object.keys(LENGTHS)) assert.doesNotMatch(summary({ ...event, age, minutes }), /undefined|NaN/);
});
