// Practice mix: the learner mixes two songs by hand, hears what the app would have done, and compares the two.
import { at, average } from './analyse.js';
import { style } from './choose.js';
import { begin, heard, join, quiet, two } from './lesson-sound.js';
import { scoreMix } from './lessons.js';
import { Line, Mixer } from './mixer.js';
import { my } from './state.js';
import { h } from './ui.js';
import { FONT, tint } from './theme.js';
import { fit, peaks } from './waves.js';

const BEFORE = 6, BARS = 4, SR = 44100, REST = { al: 0, am: 0, ah: 0, av: 1, bl: 0, bm: 0, bh: 0, bv: 1, x: 0 }, KNOB = { l: 'low', m: 'mid', h: 'high', v: 'volume' };
const button = (text, onclick, props = {}) => h('button', { type: 'button', onclick, ...props }, text);

// One song moving past the playhead. The beats sit on the seam between the two songs, so they can be compared, and the band is where the songs should overlap.
function moving(c, { item, line, mix }, clock, up) {
  const { g, w, h } = fit(c); if (!w) return; const t = item.track, p = peaks(item.buffer), pps = w < 600 ? 40 : 70, mid = w * .3, X = v => mid + (v - clock) * pps, step = 6, colour = tint(up ? 'now' : 'next'), beat = t.bar / 4, high = Math.min(1, 1 / Math.max(.2, t.loud * 3.2) || 1);
  g.fillStyle = tint('zone'); g.fillRect(X(mix[0]), 0, X(mix[1]) - X(mix[0]), h); g.fillStyle = colour;
  for (let x = -(((clock * pps) % step) + step) % step; x < w; x += step) { const a = line.song(clock + (x - mid) / pps), b = line.song(clock + (x + step - mid) / pps); if (b < 0 || a > item.buffer.duration) continue; let v = 0; for (let i = Math.max(0, Math.floor(a * 150)); i < b * 150; i++) v = Math.max(v, p[i] || 0); const y = Math.max(2, Math.min(1, v * high) * (h - 26)); g.globalAlpha = x < mid ? .5 : 1; g.fillRect(x, up ? h - 18 - y : 18, step * .6, y); }
  g.globalAlpha = 1; g.font = `700 12px ${FONT}`; const from = Math.max(0, Math.floor((line.song(clock - mid / pps) - t.start) / beat)), to = Math.min(t.n * 4, Math.ceil((line.song(clock + (w - mid) / pps) - t.start) / beat));
  for (let i = from; i <= to; i++) { const x = X(line.clock(t.start + i * beat)), bar = i % 4 === 0, y = bar ? 14 : 7; g.fillRect(x - 1, up ? h - y : 0, bar ? 3 : 2, y); }
  g.fillStyle = tint('text'); g.fillRect(mid - 1, 0, 2, h);
}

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
  const read = h('p', { className: 'reading' }, 'Ready'), source = h('p', { className: 'quiet' }), result = h('div', { className: 'went' }), inputs = {};
  const slide = (id, name, min, max, step) => h('label', { className: 'slide' }, name, inputs[id] = h('input', { type: 'range', min, max, step, value: REST[id], ariaLabel: id === 'x' ? name : `${name}, song ${id[0].toUpperCase()}`, oninput: e => turn(id, +e.target.value) }));
  const wave = { a: h('canvas', { className: 'wave', ariaHidden: 'true' }), b: h('canvas', { className: 'wave', ariaHidden: 'true' }) }, title = { a: h('strong', {}, 'Song A'), b: h('strong', {}, 'Song B') };
  const deck = k => h('div', { className: `deck-${k}` }, k === 'b' && wave.b, title[k], h('div', { className: 'dials' }, slide(k + 'l', 'Bass', -30, 6, 1), slide(k + 'm', 'Mid', -24, 6, 1), slide(k + 'h', 'High', -30, 6, 1), slide(k + 'v', 'Volume', 0, 1, .01)), k === 'a' && wave.a);
  function turn(id, v) { value[id] = v; if (!n || n.over || !j) return; if (id === 'x') j.mix.crossfade(v); else j.mix.set(id[0], KNOB[id[1]], v); if (!over) moves.push({ clock: n.ctx.currentTime, t: heard(n.ctx), knob: id, value: v }); }
  // Before it starts, both songs wait at the place where they will meet
  let ready = null; const rest = () => { if (!ready || n) return; const { a, b, exit, cut } = ready, end = at(a.track, exit), len = BARS * a.track.bar, mix = [2, 2 + len]; moving(wave.a, { item: a, line: new Line(0, end - 2 - len), mix }, 0, true); moving(wave.b, { item: b, line: new Line(2 + len, at(b.track, cut.bar)), mix }, 0, false); };
  two().then(x => { ready = x; title.a.textContent = `Song A: ${x.a.song.title}`; title.b.textContent = `Song B: ${x.b.song.title}`; rest(); }).catch(() => {});
  const seen = new ResizeObserver(rest); seen.observe(wave.a); addEventListener('resize', rest);
  const start = button('Start', async () => {
    if (n) return quiet(); start.disabled = true; read.textContent = 'Getting the songs ready'; result.replaceChildren(); made = null;
    try {
      const m = await begin(() => { n = null; start.textContent = 'Start'; read.textContent = 'Ready'; rest(); }); if (!m) { read.textContent = 'Ready'; return; }
      t = ready = await two(); if (m.over) return; j = null; const q = await join(m, t.a, t.b, { exit: t.exit, bar: t.cut.bar, style: 'hand', bars: BARS, before: BEFORE, after: 14 }); if (!q) return;
      n = m; j = q; if (read.getBoundingClientRect().top < 0) read.scrollIntoView({ block: 'start' }); moves = []; over = false; start.textContent = 'Stop'; title.a.textContent = `Song A: ${t.a.song.title}`; title.b.textContent = `Song B: ${t.b.song.title}`; source.textContent = t.own ? 'Both songs are from your library.' : 'Using simple practice sounds.';
      for (const [id, v] of Object.entries(value)) if (id !== 'x' && v !== REST[id]) turn(id, v); // the learner may set the EQ first
      inputs.x.value = 0; value.x = 0; tools.say('Song B is lined up for you. Bring it in before song A’s part ends, and keep only one bass at a time.');
      const draw = () => { if (n !== m || m.over) return; const c = heard(m.ctx), left = (j.land - c) / j.beat, mix = [j.begin, j.land]; moving(wave.a, { item: t.a, line: j.voice.line, mix }, c, true); moving(wave.b, { item: t.b, line: j.next.line, mix }, c, false);
        const text = left > BARS * 4 ? `Blend starts in ${Math.ceil(left / 4 - BARS)} ${Math.ceil(left / 4 - BARS) === 1 ? 'bar' : 'bars'}` : left > 0 ? `Blend now. The part ends in ${Math.ceil(left)} beats` : 'The part has ended. Finish the mix'; if (!over && read.textContent !== text) read.textContent = text;
        if (!over && (value.x >= .99 && c > j.land + 4 * j.beat || left < -40)) finish(); else requestAnimationFrame(draw); }; draw();
    } catch (e) { quiet(); tools.say(`The practice mix could not start. ${e.message}`); } finally { start.disabled = false; }
  }, { className: 'main' });

  async function finish() {
    over = true; const my_ = moves, live = j, song = t, end = live.land + 12 * live.beat; quiet(); read.textContent = 'Comparing with the app';
    try {
      const { bar } = song.cut, here = average(song.a.track, song.exit - 4, song.exit).r, how = style(true, song.cut.notes, here, song.cut.r, { ...my.prefs, style: my.prefs.style === 'hand' ? 'auto' : my.prefs.style }), len = how.style === 'cut' ? 0 : how.bars;
      // The app's version starts at the same place in song A, so both can be compared bar by bar
      const planner = new Mixer(new OfflineAudioContext(2, 1, SR)), line = new Line(live.t0, live.from), app = await planner.prepare(planner.plan({ item: song.a, line }, song.b, { exit: song.exit, bar, style: how.style, bars: Math.min(len, BEFORE + BARS - 1), max: .12 }));
      const hand = await planner.prepare(planner.plan({ item: song.a, line }, song.b, { exit: song.exit, bar, style: 'hand', bars: BARS, max: .12 })), extra = { t0: live.t0, from: live.from }, first = live.begin - 8 * live.beat, count = Math.round((end - first) / (4 * live.beat));
      const [mine, theirs] = await Promise.all([render(song, { ...hand, ...extra }, my_, end), render(song, { ...app, ...extra }, null, end)]), size = 4 * live.beat; made = { mine, theirs, first };
      const s = scoreMix(my_.map(m => (m.knob === 'x' ? m : { ...m, knob: { al: 'a', bl: 'b' }[m.knob] ?? '-' })), { begin: live.begin, land: live.land, end, beat: live.beat }, levels(mine, first, size, count), levels(theirs, first, size, count));
      result.replaceChildren(h('h2', {}, 'How it went'), h('ul', { className: 'told' }, s.notes.map(x => h('li', {}, h('strong', {}, `${x.name}: ${x.good ? 'good' : 'to work on'}. `), x.text))), h('p', {}, `The app would have used a ${{ bass: 'bass swap', fade: 'smooth blend', cut: 'hard cut' }[how.style] ?? how.style}${len ? ` over ${app.style === 'cut' ? 0 : Math.min(len, BEFORE + BARS - 1)} bars` : ''}. ${how.why}`), h('div', { className: 'acts' }, listen('Hear yours', 'mine'), listen('Hear the app’s', 'theirs')));
      read.textContent = s.good ? 'A clean mix' : 'Finished'; tools.say(s.good ? 'All three checks are good. Listen to both versions.' : 'Listen to both versions, then try once more.', s.good); if (s.good) tools.win(); result.querySelector('button').focus();
    } catch (e) { read.textContent = 'Finished'; tools.say(`The two versions could not be compared. ${e.message}`); }
  }
  const listen = (text, which) => { let m = null; const b = button(text, async () => { if (m) return quiet(); const got = made; m = await begin(() => { m = null; b.textContent = text; }); if (!m) return; b.textContent = 'Stop'; const s = m.ctx.createBufferSource(); s.buffer = got[which]; s.connect(m.ctx.destination); s.start(0, Math.max(0, got.first)); s.onended = () => m && quiet(); }); return b; };
  tools.acts.append(button('Reset the EQ', () => { for (const id of Object.keys(REST)) if (id !== 'x') { inputs[id].value = REST[id]; turn(id, REST[id]); } }), start); box.append(read, h('div', { className: 'mixpair' }, deck('a'), deck('b')), slide('x', 'Crossfader: A on the left, B on the right', 0, 1, .01), source, result); return () => seen.disconnect(); removeEventListener('resize', rest);
}
