// Practice mix: the learner mixes two songs by hand, hears what the app would have done, and compares the two.
import { at, average } from './analyse.js';
import { style } from './choose.js';
import { begin, heard, join, quiet, two } from './lesson-sound.js';
import { scoreMix } from './lessons.js';
import { Mixer } from './mixer.js';
import { my } from './state.js';
import { h } from './ui.js';
import { moving } from './waves.js';

const BEFORE = 6, BARS = 4, SR = 44100, REST = { al: 0, am: 0, ah: 0, av: 1, bl: 0, bm: 0, bh: 0, bv: 1, x: 0 }, KNOB = { l: 'low', m: 'mid', h: 'high', v: 'volume' };
const button = (text, onclick, props = {}) => h('button', { type: 'button', onclick, ...props }, text);

// Renders a mix to sound, faster than it plays: the app's own, or the learner's moves repeated at the same moments
async function render(t, plan, moves, seconds) {
  const off = new OfflineAudioContext(2, Math.ceil(seconds * SR), SR), mix = new Mixer(off), a = mix.voice('a', t.a, plan.t0, plan.from); mix.go(a, plan);
  for (const m of moves ?? []) { // the same smoothing as the live desk
    const go = (p, v) => p.setTargetAtTime(v, m.clock, .02);
    if (m.knob === 'x') { go(mix.decks.a.cross.gain, Math.cos(m.value * Math.PI / 2)); go(mix.decks.b.cross.gain, Math.sin(m.value * Math.PI / 2)); } else { const d = mix.decks[m.knob[0]], k = KNOB[m.knob[1]]; go(k === 'volume' ? d.volume.gain : d[k].gain, m.value); }
  }
  return off.startRendering();
}
export function levels(buffer, from, bar, n) { const x = buffer.getChannelData(0), y = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : x; return Array.from({ length: n }, (_, k) => { const i0 = Math.max(0, Math.round((from + k * bar) * buffer.sampleRate)), i1 = Math.min(x.length, Math.round((from + (k + 1) * bar) * buffer.sampleRate)); let e = 0, c = 0; for (let i = i0; i < i1; i += 3) { e += (x[i] ** 2 + y[i] ** 2) / 2; c++; } return Math.sqrt(e / (c || 1)); }); }

export function practice(box, tools) {
  let n, j, t, moves = [], over = true, made = null, value = { ...REST };
  const read = h('p', { className: 'reading' }, 'Press Start'), source = h('p', { className: 'quiet' }), result = h('div', {}), inputs = {};
  const slide = (id, name, min, max, step) => h('label', { className: 'slide' }, name, inputs[id] = h('input', { type: 'range', min, max, step, value: REST[id], ariaLabel: id === 'x' ? name : `${name}, song ${id[0].toUpperCase()}`, oninput: e => turn(id, +e.target.value) }));
  const wave = { a: h('canvas', { className: 'wave', ariaHidden: 'true' }), b: h('canvas', { className: 'wave', ariaHidden: 'true' }) }, title = { a: h('strong', {}, 'Song A'), b: h('strong', {}, 'Song B') };
  const deck = k => h('div', { className: `pane ${k}` }, k === 'b' && wave.b, title[k], h('div', { className: 'knobs' }, slide(k + 'l', 'Bass', -30, 6, 1), slide(k + 'm', 'Mid', -24, 6, 1), slide(k + 'h', 'High', -30, 6, 1), slide(k + 'v', 'Volume', 0, 1, .01)), k === 'a' && wave.a);
  function turn(id, v) { value[id] = v; if (!n || n.over || !j) return; if (id === 'x') j.mix.crossfade(v); else j.mix.set(id[0], KNOB[id[1]], v); if (!over) moves.push({ clock: n.ctx.currentTime, t: heard(n.ctx), knob: id, value: v }); }
  const start = button('Start', async () => {
    if (n) return quiet(); start.disabled = true; read.textContent = 'Getting the songs ready'; result.replaceChildren(); made = null;
    try {
      const m = await begin(() => { n = null; start.textContent = 'Start'; read.textContent = 'Press Start'; for (const c of Object.values(wave)) c.getContext('2d').clearRect(0, 0, 1e5, 1e4); }); if (!m) { read.textContent = 'Press Start'; return; }
      t = await two(); if (m.over) return; j = null; const q = await join(m, t.a, t.b, { exit: t.exit, bar: t.cut.bar, style: 'hand', bars: BARS, before: BEFORE, after: 14 }); if (!q) return;
      n = m; j = q; moves = []; over = false; start.textContent = 'Stop'; title.a.textContent = `Song A: ${t.a.song.title}`; title.b.textContent = `Song B: ${t.b.song.title}`; source.textContent = t.own ? 'Both songs are from your library.' : 'Using simple practice sounds.';
      for (const [id, v] of Object.entries(value)) if (id !== 'x' && v !== REST[id]) turn(id, v); // the learner may set the EQ first
      inputs.x.value = 0; value.x = 0; tools.say('Song B is lined up for you. Bring it in before song A’s part ends, and keep only one bass at a time.');
      const draw = () => { if (n !== m || m.over) return; const c = heard(m.ctx), left = (j.land - c) / j.beat, mix = [j.begin, j.land]; moving(wave.a, { item: t.a, line: j.voice.line, mix }, c, true); moving(wave.b, { item: t.b, line: j.next.line, mix }, c, false);
        const text = left > BARS * 4 ? `Blend starts in ${Math.ceil(left / 4 - BARS)} ${Math.ceil(left / 4 - BARS) === 1 ? 'bar' : 'bars'}` : left > 0 ? `Blend now. The part ends in ${Math.ceil(left)} beats` : 'The part has ended. Finish the mix'; if (!over && read.textContent !== text) read.textContent = text;
        if (!over && (value.x >= .99 && c > j.land + 4 * j.beat || left < -40)) finish(); else requestAnimationFrame(draw); }; draw();
    } catch (e) { quiet(); tools.say(`The practice mix could not start. ${e.message}`); } finally { start.disabled = false; }
  }, { className: 'solid' });

  async function finish() {
    over = true; const my_ = moves, live = j, song = t, end = live.land + 12 * live.beat; quiet(); read.textContent = 'Comparing with the app';
    try {
      const { bar } = song.cut, here = average(song.a.track, song.exit - 4, song.exit).r, how = style(true, song.cut.notes, here, song.cut.r, { ...my.prefs, style: my.prefs.style === 'hand' ? 'auto' : my.prefs.style }), len = how.style === 'cut' ? 0 : how.bars;
      // The app's version starts at the same place in song A, so both can be compared bar by bar
      const planner = new Mixer(new OfflineAudioContext(2, 1, SR)), line = { clock: s => s - live.from + live.t0 }, app = await planner.prepare(planner.plan({ item: song.a, line }, song.b, { exit: song.exit, bar, style: how.style, bars: Math.min(len, BEFORE + BARS - 1), max: .12 }));
      const hand = await planner.prepare(planner.plan({ item: song.a, line }, song.b, { exit: song.exit, bar, style: 'hand', bars: BARS, max: .12 })), extra = { t0: live.t0, from: live.from }, first = live.begin - 8 * live.beat, count = Math.round((end - first) / (4 * live.beat));
      const [mine, theirs] = await Promise.all([render(song, { ...hand, ...extra }, my_, end), render(song, { ...app, ...extra }, null, end)]), size = 4 * live.beat; made = { mine, theirs, first };
      const s = scoreMix(my_.map(m => (m.knob === 'x' ? m : { ...m, knob: { al: 'a', bl: 'b' }[m.knob] ?? '-' })), { begin: live.begin, land: live.land, end, beat: live.beat }, levels(mine, first, size, count), levels(theirs, first, size, count));
      result.replaceChildren(h('h3', {}, 'How it went'), h('ul', { className: 'told' }, s.notes.map(x => h('li', {}, h('strong', {}, `${x.name}: ${x.good ? 'good' : 'to work on'}. `), x.text))), h('p', {}, `The app would have used a ${{ bass: 'bass swap', fade: 'smooth blend', cut: 'hard cut' }[how.style] ?? how.style}${len ? ` over ${app.style === 'cut' ? 0 : Math.min(len, BEFORE + BARS - 1)} bars` : ''}. ${how.why}`), h('div', { className: 'acts' }, listen('Hear yours', 'mine'), listen('Hear the app’s', 'theirs')));
      read.textContent = s.good ? 'A clean mix' : 'Finished'; tools.say(s.good ? 'All three checks are good. Listen to both versions.' : 'Listen to both versions, then try once more.', s.good); if (s.good) tools.win(); result.querySelector('button').focus();
    } catch (e) { read.textContent = 'Finished'; tools.say(`The two versions could not be compared. ${e.message}`); }
  }
  const listen = (text, which) => { let m = null; const b = button(text, async () => { if (m) return quiet(); const got = made; m = await begin(() => { m = null; b.textContent = text; }); if (!m) return; b.textContent = 'Stop'; const s = m.ctx.createBufferSource(); s.buffer = got[which]; s.connect(m.ctx.destination); s.start(0, Math.max(0, got.first)); s.onended = () => m && quiet(); }); return b; };
  box.append(h('div', { className: 'acts' }, start, button('Reset the EQ', () => { for (const id of Object.keys(REST)) if (id !== 'x') { inputs[id].value = REST[id]; turn(id, REST[id]); } })), read, h('div', { className: 'mixpair' }, deck('a'), deck('b')), slide('x', 'Crossfader: A on the left, B on the right', 0, 1, .01), source, result);
}
