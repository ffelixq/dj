// Who hears what, and the plain sentences about the next song
import assert from 'node:assert/strict';
import test from 'node:test';
import { choices, ears, same } from './public/js/outputs.js';
import { chosen, how } from './public/js/why.js';

const all = [{ deviceId: 'default', label: 'Default - AirPods', groupId: 'g1' }, { deviceId: 'a', label: 'AirPods', groupId: 'g1' }, { deviceId: 'b', label: 'Speaker', groupId: 'g2' }];
test('a split cable counts as headphones, also where a browser cannot choose an output', () => { assert.equal(ears({ split: true, sink: '' }), 'split'); assert.equal(ears({ sink: '' }), ''); assert.equal(ears({}), ''); });
test('it notices when the room and the headphones are the same output', () => {
  assert.equal(same(all, { sink: 'a' }), true); assert.equal(same(all, { sink: 'a', room: 'b' }), false); assert.equal(same(all, { sink: 'b' }), false); assert.equal(same(all, { sink: 'b', room: 'b' }), true); assert.equal(same(all, { sink: 'a', split: true }), false); assert.equal(same(all, {}), false); assert.deepEqual(choices(all).map(d => d.deviceId), ['a', 'b']);
});
test('the reason for a song is one plain sentence, with doubts after it', () => {
  assert.equal(chosen(['same speed', 'notes fit closely', 'lifts the energy']), 'The app chose it because it has the same speed, its notes fit this song and it lifts the energy.');
  assert.equal(chosen(['3.1% speed change', 'notes may clash', 'House suits this event'], false), 'You chose it. Its speed is close and House suits this event. The notes may clash.');
  assert.equal(chosen(['close to Blue, which was working', 'speed is 14% apart, so the two cannot overlap for long']), 'The app chose it because it is close to Blue, which was working. The speeds are too far apart to blend.');
  assert.equal(chosen([], false), 'You chose it.');
});
test('every transition has a plain description', () => { for (const s of ['bass', 'instrumental', 'fade', 'filter', 'echo', 'cut', 'hand']) assert.ok(how(s, 7.6).length > 20, s); assert.match(how('fade', 7.6), /about 8 seconds/); assert.match(how('fade', .4), /1 second\./); });
