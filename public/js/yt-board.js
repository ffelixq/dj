// The DJ board for YouTube songs: pads that jump to saved places, loops, small steps and speed. Keys do the same on a laptop.
import { $, h } from './ui.js';
import { named, phone, RATES, tube } from './yt-decks.js';
import { songs } from './yt-songs.js';
import { clockTime } from './youtube.js';

const SIDES = ['Left', 'Right'], PADS = [['1', '2', '3', '4'], ['7', '8', '9', '0']], KEYS = [{ play: 'F', back: 'A', on: 'S', loop: 'V' }, { play: 'J', back: 'K', on: 'L', loop: 'N' }], STEP = 5;
// A pad with a saved place jumps there. An empty one saves this moment.
function pad(d, n) {
  if (!d.song || !d.ready) return; const p = d.song.parts[n + 1]; if (p) return tube.jump(d, p.start);
  const t = Math.round(tube.place(d) * 10) / 10; d.song.parts.push({ name: `Cue ${d.song.parts.length}`, start: t, end: null }); songs.keep(d.song); tube.say(`Saved ${clockTime(t)} of ${named(d.song)} on pad ${PADS[d.i][d.song.parts.length - 2]}.`);
}
const key = k => h('kbd', { ariaHidden: 'true' }, k), press = (d, text, k, act, more = {}) => h('button', { type: 'button', ariaLabel: `${text}, ${SIDES[d.i].toLowerCase()} side`, onclick: act, ...more }, h('span', {}, text), key(k));
const sides = tube.decks.map(d => {
  const k = KEYS[d.i], pads = PADS[d.i].map((name, n) => h('button', { type: 'button', className: 'pad', onclick: () => pad(d, n) }, h('span', { className: 'n' }), h('span', { className: 'at' }), key(name)));
  const loop = press(d, 'Loop', k.loop, () => tube.repeat(d)), rate = h('select', { ariaLabel: `Speed, ${SIDES[d.i].toLowerCase()} side`, onchange: e => tube.speed(d, +e.target.value) }, RATES.map(r => h('option', { value: r }, r === 1 ? 'Normal speed' : `${r} times the speed`))), play = press(d, 'Play', k.play, () => tube.toggle(d.i), { className: 'go' });
  const name = h('h3', {}), box = h('div', { className: 'ytside' }, name, h('div', { className: 'pads' }, pads), h('div', { className: 'keysrow' }, play, press(d, `Back ${STEP} s`, k.back, () => tube.jump(d, tube.place(d) - STEP)), press(d, `On ${STEP} s`, k.on, () => tube.jump(d, tube.place(d) + STEP)), loop), rate);
  return { d, box, name, pads, loop, rate, play };
});
export const board = h('div', { id: 'yt-board' }, h('div', { className: 'two' }, sides.map(s => s.box)),
  h('p', { className: 'quiet' }, 'A pad jumps to a place you saved. Press an empty pad to save this moment. A loop repeats 4 bars when the song’s speed is known, and 8 seconds otherwise. YouTube may leave a tiny gap when it jumps.'),
  h('p', { className: 'quiet keys' }, `Keys: ${phone ? '' : 'the left and right arrows move the crossfader, and '}Space fades. Click beside the videos first.`));
const put = (e, t) => { if (e.textContent !== t) e.textContent = t; };
export function drawBoard() {
  for (const { d, box, name, pads, loop, rate, play } of sides) {
    const live = d.i === tube.live, off = !d.song || !d.ready; box.classList.toggle('live', live); put(name, d.song ? named(d.song) : `${SIDES[d.i]} side is empty`);
    pads.forEach((b, n) => { const p = d.song?.parts[n + 1]; b.classList.toggle('empty', !p); b.disabled = off; put(b.children[0], p ? p.name : 'Save here'); put(b.children[1], p ? clockTime(p.start) : ''); b.ariaLabel = p ? `Jump to ${p.name}, ${clockTime(p.start)}, ${SIDES[d.i].toLowerCase()} side` : `Save this moment on pad ${PADS[d.i][n]}, ${SIDES[d.i].toLowerCase()} side`; });
    loop.setAttribute('aria-pressed', String(!!d.loop)); put(play.children[0], tube.on(d) ? 'Pause' : 'Play'); play.ariaLabel = `${tube.on(d) ? 'Pause' : 'Play'}, ${SIDES[d.i].toLowerCase()} side`; for (const b of [...box.querySelectorAll('.keysrow button'), rate]) b.disabled = off || !!tube.busy; rate.value = d.rate;
  }
}
const root = $('youtube'), cross = by => { tube.slide(Math.max(0, Math.min(1, Math.round((tube.x + by) * 100) / 100))); tube.rest(); };
const ACT = { Space: () => tube.fade(), ...(!phone && { ArrowLeft: () => cross(-.05), ArrowRight: () => cross(.05) }) };
tube.decks.forEach((d, i) => { const c = k => (/\d/.test(k) ? `Digit${k}` : `Key${k}`), k = KEYS[i]; PADS[i].forEach((name, n) => { ACT[c(name)] = () => pad(d, n); }); ACT[c(k.play)] = () => tube.toggle(i); ACT[c(k.back)] = () => tube.jump(d, tube.place(d) - STEP); ACT[c(k.on)] = () => tube.jump(d, tube.place(d) + STEP); ACT[c(k.loop)] = () => tube.repeat(d); });
addEventListener('keydown', e => {
  if (root.hidden || root.dataset.pane !== 'booth' || e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input,select,textarea') || e.target.closest('button,a,summary') && /Space|Enter/.test(e.code)) return;
  const act = ACT[e.code]; if (!act || e.repeat && !/Arrow/.test(e.code)) return; e.preventDefault(); act();
});
