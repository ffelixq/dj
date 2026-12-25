// Sound for the lessons: practice songs, the learner's own songs, and one player that never talks over a set.
import { at } from './analyse.js';
import { cuts, hasGenre, isExplicit, leave, rank } from './choose.js';
import { half, make, RATE, SOUNDS } from './lessons.js';
import { Mixer } from './mixer.js';
import { music, my, set } from './state.js';

export const progress = { done: {}, delay: 0, simple: false };

// ---- Practice songs and own songs ----
const buffer = x => { const b = new AudioBuffer({ length: x.length, sampleRate: RATE, numberOfChannels: 1 }); b.copyToChannel(x, 0); return b; };
let worker; const made = new Map();
export function simple(name) {
  if (!made.has(name)) made.set(name, new Promise((ok, no) => {
    if (!worker) worker = new Worker(new URL('./lesson-work.js', import.meta.url), { type: 'module' });
    const hear = ({ data }) => { if (data.name !== name) return; worker.removeEventListener('message', hear); if (data.error) return no(new Error(data.error)); const { title, genres } = SOUNDS[name]; ok({ song: { id: 'lesson:' + name, key: 'lesson:' + name, title, artist: '', genres, energy: data.energy, track: data.track, licence: {} }, track: data.track, buffer: buffer(data.x) }); };
    worker.addEventListener('message', hear); worker.onerror = () => no(new Error('The practice sounds could not be made in this browser.')); worker.postMessage(name);
  }));
  made.get(name).catch(() => made.delete(name)); return made.get(name);
}
export const drums = () => made.get('*') ?? made.set('*', Promise.resolve(buffer(make(SOUNDS.drums)))).get('*');
const files = new Map();
export function own(song) { // a decoded song takes a lot of memory, so only two stay
  if (!files.has(song.id)) { files.set(song.id, (async () => ({ song, track: song.track, buffer: await new OfflineAudioContext(2, 1, 44100).decodeAudioData(await music.sound(song)) }))()); files.get(song.id).catch(() => files.delete(song.id)); if (files.size > 2) files.delete(files.keys().next().value); }
  return files.get(song.id);
}
export const mine = () => (progress.simple ? [] : music.songs.filter(s => s.track?.n >= 32 && !s.hidden && !s.broken && !(my.event.clean && isExplicit(s)) && !(my.event.avoid ?? []).some(g => hasGenre(s, g))));
export const shuffle = a => a.map(v => [Math.random(), v]).sort((p, q) => p[0] - q[0]).map(v => v[1]);
// Pairs from the learner's library that can be blended, best notes first
export function pairs() {
  const songs = mine(), out = [];
  for (const a of songs.slice(0, 25)) { const exit = leave(a.track, 0); if (exit < 12) continue; for (const p of rank(songs, { song: a, track: a.track, exit, through: .5, goal: 'same', played: [] }, { type: 'practice', genres: [], avoid: [] }, my.prefs)) if (p.match) out.push({ a, b: p.song, exit, cut: p.cuts[0], notes: p.cuts[0].notes }); }
  return out.sort((p, q) => q.notes - p.notes);
}
// Two songs that blend well: the learner's own when possible, otherwise practice songs
export async function two() {
  const best = pairs()[0]; if (best && best.notes > .8) try { return { a: await own(best.a), b: await own(best.b), exit: best.exit, cut: best.cut, own: true }; } catch { /* use the practice songs */ }
  const [a, b] = await Promise.all([simple('a'), simple('b')]), exit = leave(a.track, 0); return { a, b, exit, cut: cuts(a.track, exit, b.track)[0], own: false };
}

// ---- One player at a time ----
let now = null, paused = false, asker = null;
export const listeners = new Set(), told = () => listeners.forEach(f => f());
export const ask = f => { asker = f; };
export const heldSet = () => paused && set.state === 'paused';
export async function carryOn() { quiet(); paused = false; if (set.state === 'paused') await set.pause(); told(); }
export function quiet() { const n = now; now = null; if (n) { n.over = true; clearTimeout(n.timer); n.ctx.close().catch(() => {}); n.done?.(); } }
// Gives { ctx, over } once it is fine to make a sound, or null when the learner says no
export async function begin(done) {
  quiet();
  if (set.state === 'loading') { await asker('Your set is starting. Come back to this when you have a moment.', false); return null; }
  if (set.state === 'playing' && set.coming) { await asker('A mix is happening in your set right now. Try again when it has finished.', false); return null; }
  if (set.hearing !== null && set.hearing !== undefined) set.hush?.();
  if (set.state === 'playing') { if (!await asker('Your set is playing, and people would hear this lesson. Pause the set to practise?', true)) return null; if (set.coming) { await asker('A mix has just started, so the set was not paused. Try again when it has finished.', false); return null; } if (set.state === 'playing') { await set.pause(); paused = true; told(); } }
  const n = now = { ctx: new AudioContext({ latencyHint: 'interactive' }), over: false, done }; await n.ctx.resume(); return n.over ? null : n;
}
// If the set starts again, the lesson falls silent
set.addEventListener('change', () => { if (set.state === 'playing') { paused = false; quiet(); told(); } });

const lag = ctx => ctx.outputLatency || ctx.baseLatency || 0;
// The moment in the sound that the learner hears at a given time on the page's clock
export function heard(ctx, stamp = performance.now()) {
  const guess = ctx.currentTime - lag(ctx) - (performance.now() - stamp) / 1000, o = ctx.getOutputTimestamp?.(); let t = guess;
  if (o?.performanceTime > 0) { const exact = o.contextTime + (stamp - o.performanceTime) / 1000; if (Math.abs(exact - guess) < .1) t = exact; }
  return t - progress.delay;
}

// Plays the end of a, the join, and the start of b with the real mixer. Returns when it lands and ends.
export async function join(n, a, b, { exit, bar, style, bars, before = 3, after = 5, volume = 1 }) {
  const { ctx } = n, mix = new Mixer(ctx), from = Math.max(0, at(a.track, exit - bars - before)), plan = mix.plan({ item: a, line: { clock: s => s - from } }, b, { exit, bar, style, bars, max: .12 }), p = await mix.prepare(plan); if (n.over) return null;
  const t0 = ctx.currentTime + .15 + Math.max(0, -p.start), q = { ...p, land: p.land + t0, begin: p.begin + t0, start: p.start + t0 }, voice = mix.voice('a', a, t0, from), next = mix.go(voice, q), beat = q.beat / 4, end = q.land + after * 4 * beat; // the mixer's plan counts in bars
 
  mix.master.gain.setValueAtTime(volume, end - .5); mix.master.gain.linearRampToValueAtTime(0, end); return { mix, voice, next, ...q, beat, t0, from, end };
}
// Plays part of one song, looped or once
export function clip(n, item, bar, bars, { loop = false, seconds } = {}) {
  const { ctx } = n, s = ctx.createBufferSource(), g = ctx.createGain(), t = ctx.currentTime + .2, from = at(item.track, bar); s.buffer = item.buffer; g.gain.value = Math.min(1.5, .13 / item.track.loud); s.connect(g).connect(ctx.destination);
  if (loop) { s.loop = true; s.loopStart = from; s.loopEnd = at(item.track, bar + bars); } s.start(t, from); if (seconds) { g.gain.setValueAtTime(g.gain.value, t + seconds - .3); g.gain.linearRampToValueAtTime(0, t + seconds); s.stop(t + seconds); } return { source: s, gain: g, t };
}
// The liveliest part of a song
export const lively = t => { const s = t.S.filter(v => v.z - v.a >= 4).sort((p, q) => q.r - p.r)[0] ?? { a: 0, z: Math.min(8, t.n) }; return { a: s.a, bars: Math.min(8, s.z - s.a) }; };
