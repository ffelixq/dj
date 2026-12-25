// Plays the DJ board: takes the running set over, carries out what the hands do, and gives the set back.
import { at, clamp } from './analyse.js';
import { matched, PIECE, wrap } from './board-deck.js';
import { cuts, leave, opener, rank } from './choose.js';
import { evened } from './mixer.js';
import { DOWNLOAD } from './stems.js';

export const FURTHEST = .12; // beyond this speed change two songs do not line up well
const KEYS = ['a', 'b'], SIDES = ['left', 'right'], OFF = -40;
// Knobs run from 0 (off) through 50 (unchanged) to 100
export const eqLevel = v => (v >= 50 ? (v - 50) / 50 * 6 : OFF * ((50 - v) / 50) ** 1.5);
export const eqKnob = db => Math.round(db >= 0 ? 50 + Math.min(6, db) / 6 * 50 : 50 - 50 * Math.min(1, db / OFF) ** (1 / 1.5));
export const loudness = (d, side, x) => (d.playing ? d.volume * (side ? Math.sin(x * Math.PI / 2) : Math.cos(x * Math.PI / 2)) : 0);
// The leading deck is the one people hear most. It changes only when the other is clearly louder.
export function leading(lead, decks, x) { const [a, b] = decks.map((d, i) => loudness(d, i, x)), mine = lead ? b : a, other = lead ? a : b; return other > .05 && other > mine * 1.15 ? 1 - lead : lead; }

const NAMES = { 'Likely chorus or drop': 'Likely chorus', 'High-energy part': 'High energy', 'Medium-energy part': 'Mid energy' };
// The four best places to start a song: the cuts that fit after the other song, then its other parts
export function pads(track, other, exit, learned = {}) {
  const best = other ? cuts(other, exit, track, { learned }) : [], rest = [...track.S].sort((p, q) => (q.peak ? 1 : 0) - (p.peak ? 1 : 0) || (track.nov?.[q.a] ?? 0) - (track.nov?.[p.a] ?? 0)).map(s => ({ bar: s.a, end: s.z, label: s.label }));
  const out = []; for (const c of [...best, ...rest]) if (out.length < 4 && !out.some(q => q.bar === c.bar)) out.push({ bar: c.bar, end: c.end, name: NAMES[c.label] ?? c.label, label: c.label, time: at(track, c.bar) }); return out;
}

// When and how to bring deck B in as deck A leaves. Times are in samples. a and b are { pos, rate, start, bar, trim, n, group }, in samples and bars.
export function blend(a, b, now, { cue, bars = 4, soon = .4, sr }) {
  const place = (a.pos - a.start - a.trim) / a.bar, frame = bar => now + (a.start + a.trim + bar * a.bar - a.pos) / a.rate, near = place + soon * sr * a.rate / a.bar, g = a.group ?? 0;
  const rate = matched(a.rate, a.bar, b.bar), match = Math.abs(rate - 1) <= FURTHEST + .001;
  let begin = Math.ceil((near - g) / 4) * 4 + g; if (begin + bars > a.n) begin = Math.ceil(near); // the song ends soon, so do not wait for the next group of bars
  bars = match ? Math.max(0, Math.min(bars, a.n - begin)) : 0; if (!bars) return { match, cut: true, rate: match ? rate : 1, begin: frame(begin), mid: frame(begin), land: frame(begin), start: frame(begin), from: cue };
  const t = { match, cut: false, rate, begin: frame(begin), mid: frame(begin + bars / 2), land: frame(begin + bars) }, from = cue - (t.land - t.begin) * rate;
  return { ...t, start: from < 0 ? t.begin - from / rate : t.begin, from: Math.max(0, from) };
}

// The clock and place of a deck, in the form the set uses
class Hand {
  constructor(board, i) { this.board = board; this.i = i; }
  get turns() { return []; }
  song(clock) { return this.board.place(this.i, clock); }
  pace() { return this.board.now(this.i).v || 1; }
  clock(song) { const { ctx } = this.board, t = ctx.currentTime; return t + (song - this.song(t)) / this.pace(); }
}

const blank = () => ({ item: null, song: null, loading: null, cuts: [], cut: -1, playing: false, rate: 1, sync: false, loop: 0, beats: 4, eq: { high: 50, mid: 50, low: 50 }, was: { high: 50, mid: 50, low: 50 }, volume: 1, vocals: true, music: true, echo: false, filter: false, phones: false, counted: false });
export class Board extends EventTarget {
  constructor(set) { super(); Object.assign(this, { set, on: false, wanted: false, decks: [blank(), blank()], x: 0, lead: 0, mixing: null, waiting: '', job: Promise.resolve(), id: 0, state: null }); set.stems.addEventListener('piece', () => this.sing()); set.stems.addEventListener('change', () => { if (this.on) { this.voices(); this.tell(); } }); }
  tell() { this.dispatchEvent(new Event('change')); }
  say(text) { this.dispatchEvent(new CustomEvent('say', { detail: text })); }
  get ctx() { return this.set.ctx; }
  get frame() { return this.ctx.currentTime * this.ctx.sampleRate; }
  send(...m) { this.node?.port.postMessage(m); }
  now(i) { return this.state?.decks[i] ?? { pos: 0, v: 0, rate: 1 }; }
  // Where a deck is in its song, in seconds, worked out from the last report
  place(i, clock = this.ctx?.currentTime ?? 0) { const s = this.now(i), d = this.decks[i], sr = this.ctx?.sampleRate ?? 44100; if (!d.item || s.id !== d.id) return d.parked ?? 0; let p = s.pos + s.v * (clock * sr - this.state.frame); if (s.loop && s.pos < s.loop.z) p = wrap(p, s.loop); return clamp(p / sr, 0, d.item.buffer.duration); }

  async build() {
    if (this.node && this.node.context === this.ctx) return; const { ctx } = this;
    if (!ctx.audioWorklet) throw new Error('This browser cannot play the board. Update it, or use Simple view.');
    await ctx.audioWorklet.addModule(new URL('./board-deck.js', import.meta.url)); const node = this.node = new AudioWorkletNode(ctx, 'board', { numberOfInputs: 0, numberOfOutputs: 2, outputChannelCount: [2, 2] });
    // Each output needs its own gain. Chrome repeats 3 ms of sound when something else joins or leaves an input that one of several outputs feeds directly.
    KEYS.forEach((k, i) => { const own = ctx.createGain(); node.connect(own, i); own.connect(this.set.mix.decks[k].low); });
    node.port.onmessage = ({ data }) => this.heard(data); node.onprocessorerror = () => { this.broken = true; this.say('The board stopped working. Go back to Simple view.'); };
  }
  heard(state) {
    this.state = state; let change = false;
    state.decks.forEach((s, i) => { const d = this.decks[i]; if (s.id !== d.id || d.due > state.frame) return; const loop = !!s.loop; if (d.playing !== s.playing || d.sync !== s.sync || Math.abs(d.rate - s.rate) > 1e-9 || !!d.loop !== loop || d.dry !== s.dry) change = true; Object.assign(d, { playing: s.playing, sync: s.sync, rate: s.rate, loop: loop ? d.loop || d.beats : 0, dry: s.dry }); if (s.ended) this.say(`${d.song.title} has ended.`); });
    this.follow(); if (change) this.tell();
  }

  // Opening and closing wait for each other, so quick taps cannot mix them up
  open() { this.wanted = true; return this.job = this.job.then(() => this.take()).catch(e => { this.waiting = ''; this.say(`The board could not start. ${e.message}`); this.tell(); }); }
  close() { this.wanted = false; this.release(); return this.job = this.job.then(() => this.give()).catch(e => { this.silence(); this.on = false; this.set.board = false; this.autoBack(); this.say(`The set could not carry on by itself. ${e.message}`); }); }

  async take() {
    const { set } = this; if (this.on || !this.wanted) return; const auto = this.auto ||= set.auto; set.auto = false; set.hush?.();
    const starting = () => set.state === 'playing' && set.now && set.now.line.start > set.clock - .06; // a song that was just given back has to be under way first
    while (this.wanted && (set.state === 'loading' || set.coming && set.coming.style !== 'hand' || starting())) { this.waiting = set.state === 'loading' ? 'The first song is loading. The board is ready in a moment.' : set.coming ? 'A mix is running. You can play as soon as it finishes.' : ''; this.tell(); await new Promise(ok => setTimeout(ok, 60)); }
    if (!this.wanted) { this.waiting = ''; this.autoBack(); return; }
    const paused = set.state === 'paused'; if (!set.now) await set.open(); await this.build(); if (!this.wanted || set.coming && set.coming.style !== 'hand') { this.waiting = ''; return this.wanted ? this.take() : this.autoBack(); }
    const { mix, ctx } = set, sr = ctx.sampleRate; this.decks = [blank(), blank()]; this.on = true; clearTimeout(this.tidy); this.turn = set.turn; this.mixing = null; this.state = null;
    this.decks.forEach((d, i) => { const k = set.knobs?.[KEYS[i]]; if (k) { for (const q of ['high', 'mid', 'low']) d.eq[q] = d.was[q] = eqKnob(k[q]); d.volume = k.volume; } for (const q of ['high', 'mid', 'low']) mix.set(KEYS[i], q, eqLevel(d.eq[q])); });
    const voices = [set.now, set.coming?.voice].filter(Boolean), hand = set.coming, planned = set.next, exit = set.exit;
    this.lead = set.now ? KEYS.indexOf(set.now.deck) : 0; mix.from = 'a'; this.x = hand ? (this.lead ? 1 - hand.x : hand.x) : this.lead; mix.crossfade(this.x);
    voices.forEach((v, n) => {
      const i = KEYS.indexOf(v.deck), d = this.decks[i], want = v.want ?? 'full'; Object.assign(d, { item: v.item, song: v.item.song, counted: !n, vocals: want !== 'instrumental', music: want !== 'vocals' });
      if (v.ended) return; const T = paused ? Math.ceil(ctx.currentTime * sr) : meet(v, ctx.currentTime + .15, sr), pos = paused ? v.line.song(ctx.currentTime) * sr : exact(v, T, sr);
      d.rate = Math.abs(v.line.pace(T / sr) - 1) < 5e-4 ? 1 : v.line.pace(T / sr); this.fill(i, pos, n ? null : set.now.item); const parts = this.parts(d, T / sr, pos / sr);
      if (parts) this.send({ do: 'parts', d: i, ...parts });
      if (paused) { v.gain.gain.cancelScheduledValues(0); v.gain.gain.value = 0; v.stop(0); return; }
      const fade = v.made && T / sr < v.line.start + v.line.seconds ? 900 : 441, g = v.gain.gain; this.send({ do: 'play', d: i, on: true, pos, free: true, at: T, fade }); d.playing = true; d.due = T + 128;
      g.cancelScheduledValues(T / sr - .01); g.setValueAtTime(v.level, T / sr); g.linearRampToValueAtTime(0, (T + fade) / sr); v.stop((T + fade) / sr + .01);
    });
    set.coming = null; set.lend(); if (set.now) { const { entry } = set; this.lent(this.lead); Object.assign(set, { entry, exit }); set.suggest(); }
    if (hand && voices[1]) this.send({ do: 'sync', d: 1 - this.lead, on: true, soft: true });
    if (paused) { set.state = 'playing'; await ctx.resume(); }
    this.waiting = ''; clearInterval(this.timer); this.timer = setInterval(() => this.tick(), 100); this.sing(); this.voices(); set.tell(); this.tell();
    if (auto) this.say('Auto waits while you play. You have the decks now.');
    if (!set.now) { const s = opener(set.songs(), set.event()); if (!s) { this.say('Add some songs in Music first.'); return; } await this.load(0, s, { place: 0 }); if (this.on && this.wanted) this.ready(1); }
    else if (!voices[1]) planned ? this.load(1 - this.lead, planned.song, { cut: planned.cuts[planned.cut] }) : this.ready(1 - this.lead);
  }
  // What the rest of the app sees as the playing song while the board is open
  lent(i) { const d = this.decks[i], { set } = this, t = d.item.track; set.now = { deck: KEYS[i], item: d.item, line: new Hand(this, i), part: 'full', want: 'full', over: 0, ended: false, board: true, level: evened(t), stop: () => this.silence() }; set.entry = Math.max(0, Math.round((this.place(i) - t.start) / t.bar)); set.exit = Math.max(leave(t, set.entry, set.prefs().play), Math.min(t.n, set.entry + 8)); }

  autoBack() { if (this.auto) this.set.auto = true; this.auto = false; }

  async give() {
    const { set, ctx } = this; if (!this.on) return; if (this.wanted) return;
    clearInterval(this.timer); this.stopMix(); const mine = () => set.turn === this.turn;
    this.decks.forEach((d, i) => this.send({ do: 'drop', d: i }, { do: 'bend', d: i, by: 0 }, { do: 'loop', d: i }, { do: 'echo', d: i, on: false }, { do: 'filter', d: i, on: false }, { do: 'cancel', tag: 'mix' }));
    if (ctx.state === 'running') await new Promise(ok => setTimeout(ok, 110 + Math.max(0, ...this.decks.map(d => ((d.due ?? 0) - this.frame) / ctx.sampleRate * 1000)))); this.leaveCue();
    const end = () => { this.on = false; for (const n of ['deck-a', 'deck-b']) set.stems.drop(n); for (const d of this.decks) if (d.item && d.item !== set.now?.item && d.item !== set.next?.item) d.item.vox = d.item.voxTails = null; this.autoBack(); clearTimeout(this.tidy); this.tidy = setTimeout(() => { if (!this.on) for (let i = 0; i < 2; i++) this.send({ do: 'load', d: i, id: 0, len: 0, bar: 1e5, start: 0, level: 0 }); }, 1500); this.tell(); };
    if (!mine() || !set.now) { this.silence(); set.board = false; this.knobsBack(); set.mix?.handsOff(); end(); set.tell(); return; }
    const i = this.lead, d = this.decks[i], o = this.decks[1 - i], k = KEYS[i], sr = ctx.sampleRate, { mix } = set; if (!d.counted) this.count(i);
    if (this.place(i) > d.item.buffer.duration - 1) { set.stop(); this.knobsBack(); end(); set.say('The set has finished.'); return; }
    if (o.playing) this.send({ do: 'play', d: 1 - i, on: false, fade: sr * .4 });
    const playing = d.playing && ctx.state === 'running', rate = this.now(i).v || d.rate, bent = Math.abs(rate - 1) > 5e-4, beat = d.item.track.bar / 4 / rate;
    if (!playing) { set.state = 'paused'; await ctx.suspend(); }
    let T, p; for (let lead = !playing ? .005 : bent ? .7 : .2; ; lead += 1.5) {
      T = Math.ceil((ctx.currentTime + lead) * sr); const from = playing ? this.place(i, T / sr) : this.place(i);
      p = { item: d.item, from, shape: bent ? { rate, hold: beat, glide: 12 * beat } : null }; await mix.prepare(p); if (T / sr > ctx.currentTime + .03 || !playing || lead > 5) break;
    }
    if (!mine()) { this.silence(); end(); return; }
    const fade = bent ? 900 : 441, late = playing ? Math.max(T / sr, ctx.currentTime + .01) : T / sr, v = mix.voice(k, d.item, late, p.from, p.made), g = v.gain.gain; g.setValueAtTime(0, ctx.currentTime); g.setValueAtTime(0, late); g.linearRampToValueAtTime(v.level, late + fade / sr);
    this.send({ do: 'play', d: i, on: false, at: Math.round(late * sr), fade }); v.want = d.vocals === d.music ? 'full' : d.vocals ? 'vocals' : 'instrumental'; if (v.want !== 'full' && mix.dubbed(v) && set.able(v, p.from)) mix.part(v, v.want, 0, 0);
    setTimeout(() => { if (!this.on) mix.handsOff(); }, o.playing ? 450 : 0); this.knobsBack(); const fresh = o.song && !o.counted && !set.played.some(s => s.id === o.song.id) ? o : null, stub = set.next?.board;
    if (stub) set.next = null; set.giveBack(v, set.entry, set.exit); end(); set.tell();
    if (fresh && !set.next) { const cut = fresh.cuts[fresh.cut]; await set.choose(fresh.song); const n = set.next, j = n?.song.id === fresh.song.id && cut ? n.cuts.findIndex(c => c.bar === cut.bar) : -1; if (j > 0) set.cut(j); }
  }
  // The mixer goes back to what Simple view shows
  knobsBack() { const { set, ctx } = this; if (!set.mix) return; KEYS.forEach(k => { for (const q of ['high', 'mid', 'low', 'volume']) { const p = q === 'volume' ? set.mix.decks[k].volume.gain : set.mix.decks[k][q].gain; p.cancelScheduledValues(0); p.setTargetAtTime(set.knobs?.[k][q] ?? (q === 'volume' ? 1 : 0), ctx.currentTime, .15); } }); }
  silence() { for (let i = 0; i < 2; i++) this.send({ do: 'cancel', tag: 'mix' }, { do: 'play', d: i, on: false }, { do: 'echo', d: i, on: false }, { do: 'drop', d: i }); }
  release() { if (this.on) for (let i = 0; i < 2; i++) this.send({ do: 'bend', d: i, by: 0 }, { do: 'drop', d: i }); }

  // Puts a song's sound on a deck. The part around its place goes first, so it can start straight away.
  fill(i, pos, other = this.decks[1 - i].item, cut = null) {
    const d = this.decks[i], { buffer, track } = d.item, sr = buffer.sampleRate, id = d.id = ++this.id, n = Math.ceil(buffer.length / PIECE), first = Math.floor(pos / PIECE), two = buffer.numberOfChannels > 1; d.cuts = pads(track, other?.track, other ? this.set.now?.item === other ? this.set.exit : leave(other.track, 0, this.set.prefs().play) : 0, this.set.prefs().learned);
    if (cut) d.cuts = [{ bar: cut.bar, end: cut.end, name: cut.moved ? 'Your cut' : NAMES[cut.label] ?? cut.label, label: cut.label, time: at(track, cut.bar) }, ...d.cuts.filter(c => c.bar !== cut.bar)].slice(0, 4); // the one the DJ or the app picked comes first
    d.sent = new Set(); d.parked = pos / sr;
    this.send({ do: 'load', d: i, id, len: buffer.length, bar: track.bar * sr, start: track.start * sr, level: evened(track), pos, rate: d.rate });
    const order = [...new Set([first, first + 1, ...d.cuts.map(c => Math.floor(c.time * sr / PIECE)), ...Array.from({ length: n }, (_, q) => (first + q) % n)])].filter(q => q < n);
    const give = q => { const chs = Array.from({ length: two ? 2 : 1 }, (_, c) => buffer.getChannelData(c).slice(q * PIECE, (q + 1) * PIECE)); this.node.port.postMessage([{ do: 'piece', d: i, id, i: q, chs }], chs.map(c => c.buffer)); };
    order.splice(0, 2).forEach(give); const more = () => { if (d.id !== id || !this.on || !order.length) return; give(order.shift()); setTimeout(more, 4); }; more();
  }
  async load(i, song, { cut = null, place = null, sync = true } = {}) {
    const d = this.decks[i], { set } = this; if (d.playing && (i === this.lead || loudness(d, i, this.x) > .05)) { this.say(`${d.song.title} is playing on the ${SIDES[i]} deck. Pause it first, or load the other deck.`); return false; }
    const me = d.loading = { song }; this.tell(); let item;
    try { item = await set.load(song); } catch (e) { if (d.loading === me && this.decks[i] === d) { d.loading = null; set.fault(song); this.say(`Could not load ${song.title}. ${e.message}`); this.tell(); } return false; }
    const gone = () => d.loading !== me || !this.on || this.decks[i] !== d; if (gone()) return false;
    if (d.playing) { this.send({ do: 'play', d: i, on: false }); await new Promise(ok => setTimeout(ok, 40)); if (gone()) return false; } if (this.mixing) this.stopMix();
    const old = d.item; if (old && old !== item && old !== this.decks[1 - i].item) old.vox = old.voxTails = null;
    Object.assign(d, { ...blank(), eq: d.eq, was: d.was, volume: d.volume, beats: d.beats, phones: d.phones, item, song }); this.send({ do: 'echo', d: i, on: false }, { do: 'filter', d: i, on: false }, { do: 'parts', d: i, whole: 1, voice: 0 });
    this.fill(i, 0, this.decks[1 - i].item, cut); d.cut = place === null && d.cuts.length ? 0 : -1;
    const pos = place ?? d.cuts[d.cut]?.time ?? 0; d.parked = pos; this.send({ do: 'jump', d: i, pos: pos * item.buffer.sampleRate });
    const o = this.decks[1 - i]; if (sync && o.item && this.fits(i)) { d.sync = true; this.send({ do: 'sync', d: i, on: true, soft: true }); } else this.send({ do: 'sync', d: i, on: false });
    this.voices(); this.shadow(); this.tell(); return true;
  }
  // The rest of the app must know which songs are on the decks
  shadow() { const { set } = this, o = this.decks[1 - this.lead]; if (!set.now || set.next && !set.next.board) return; set.next = o.item && !o.counted ? { song: o.song, item: o.item, cuts: o.cuts.map(c => ({ ...c, end: c.end, why: [], notes: 1, r: 1 })), cut: Math.max(0, o.cut), reasons: [], mix: { style: 'bass', bars: 4, why: '' }, byApp: true, board: true } : null; }
  fits(i) { const d = this.decks[i], o = this.decks[1 - i]; return !!d.item && !!o.item && Math.abs(matched(o.rate, o.item.track.bar, d.item.track.bar) - 1) <= FURTHEST; }
  // The best next songs for what is playing, without the ones on the decks
  ideas() {
    const { set } = this, here = this.decks[this.lead], busy = this.decks.map(d => d.loading?.song.id ?? d.song?.id); if (!here.item) return [];
    const list = set.now ? set.list : rank(set.songs(), { song: here.song, track: here.item.track, exit: leave(here.item.track, 0, set.prefs().play), through: 0, goal: set.goal, played: [] }, set.event(), set.taste); return list.filter(p => !busy.includes(p.song.id) && !p.song.broken);
  }
  async ready(i) { const mine = this.set.next && !this.set.next.board ? this.set.next : null, pick = mine ?? this.ideas()[0]; if (mine) this.set.next = null; if (!pick) { this.say('No more songs fit. Tap a song title to choose one yourself.'); return false; } return await this.load(i, pick.song, { cut: pick.cuts?.[mine?.cut ?? 0] }); }

  play(i) { const d = this.decks[i]; if (!d.item) { this.say(d.loading ? `${d.loading.song.title} is still loading.` : 'Tap the title to choose a song first.'); return; } if (this.mixing && d.playing) this.stopMix(); d.playing = !d.playing; this.send({ do: 'play', d: i, on: d.playing }); this.tell(); }
  cut(i, n) { const d = this.decks[i], c = d.cuts[n]; if (!c) return; d.cut = n; if (d.loop) d.loop = 0; this.send({ do: 'jump', d: i, pos: c.time * this.ctx.sampleRate }); this.shadow(); this.tell(); }
  nudge(i, by) { const d = this.decks[i]; if (!d.item) return; if (d.playing) this.send({ do: 'bend', d: i, by: by * .04 }); else if (by) this.send({ do: 'move', d: i, by: by * .02 * this.ctx.sampleRate }); }
  bend(i, by) { this.send({ do: 'bend', d: i, by }); }
  grab(i) { this.send({ do: 'grab', d: i }); }
  drag(i, seconds) { this.send({ do: 'drag', d: i, by: seconds * this.ctx.sampleRate }); }
  drop(i) { this.send({ do: 'drop', d: i }); }
  speed(i, percent) { const d = this.decks[i]; if (!d.item) return; d.rate = 1 + percent / 100; d.sync = false; this.send({ do: 'rate', d: i, rate: d.rate }); this.tell(); }
  sync(i) {
    const d = this.decks[i], o = this.decks[1 - i]; if (d.sync) { d.sync = false; this.send({ do: 'sync', d: i, on: false }); this.tell(); return; }
    if (!d.item || !o.item) { this.say('Sync needs a song on both decks.'); return; } if (!this.fits(i)) { this.say('These two songs are too far apart in speed to line up.'); return; }
    d.sync = true; o.sync = false; this.send({ do: 'sync', d: i, on: true }); this.tell();
  }
  loop(i, beats = this.decks[i].loop ? 0 : this.decks[i].beats) { const d = this.decks[i]; if (!d.item) return; d.loop = beats; this.send({ do: 'loop', d: i, beats }); this.tell(); }
  length(i, beats) { const d = this.decks[i]; d.beats = beats; if (d.loop) this.loop(i, beats); this.tell(); }
  echo(i) { const d = this.decks[i]; d.echo = !d.echo; this.send({ do: 'echo', d: i, on: d.echo }); this.tell(); }
  filter(i) { const d = this.decks[i]; d.filter = !d.filter; this.send({ do: 'filter', d: i, on: d.filter }); this.tell(); }

  eq(i, band, v, touch = true) { const d = this.decks[i]; if (this.mixing && band === 'low' && touch) this.stopMix(); d.eq[band] = clamp(v, 0, 100); this.set.mix?.set(KEYS[i], band, eqLevel(d.eq[band])); this.tell(); }
  kill(i, band) { if (this.mixing && band === 'low') this.stopMix(); const d = this.decks[i], v = d.eq[band]; if (v) d.was[band] = v; this.eq(i, band, v ? 0 : d.was[band] || 50); }
  volume(i, v) { this.decks[i].volume = clamp(v, 0, 1); this.set.mix?.set(KEYS[i], 'volume', this.decks[i].volume); this.follow(); this.tell(); }
  cross(x) { if (this.mixing) this.stopMix(); this.x = clamp(x, 0, 1); if (this.set.mix) { this.set.mix.from = 'a'; this.set.mix.crossfade(this.x); } this.follow(); this.tell(); }

  // Vocals and Music. The singing is found piece by piece, so a part can take a while to be ready.
  part(i, name) { const d = this.decks[i]; if (!d.item) return; if (this.set.stems.state === 'failed') this.set.stems.state = 'off'; d[name] = !d[name]; this.voices(); this.tell(); }
  parts(d, clock, from) { if (d.vocals && d.music) return { whole: 1, voice: 0 }; if (!d.vocals && !d.music) return { whole: 0, voice: 0 }; return this.set.able({ item: d.item }, from) ? d.vocals ? { whole: 0, voice: 1 } : { whole: 1, voice: -1 } : null; }
  voices() {
    if (!this.on) return; const { stems } = this.set;
    this.decks.forEach((d, i) => {
      if (!d.item) return; const name = `deck-${KEYS[i]}`, here = this.place(i), need = d.vocals !== d.music; if (need && stems.state === 'failed') { d.vocals = d.music = true; this.say('Vocals could not be separated on this device, so the full song plays.'); }
      if (d.vocals !== d.music) { if (d.asked !== d.item || !stems.asks.some(q => q.name === name) || Math.abs(here - (d.askedAt ?? 0)) > 30 && !stems.covers(d.item, here, here + 10)) { d.asked = d.item; d.askedAt = here; stems.need(name, d.item, here, d.item.buffer.duration, i === this.lead ? 1 : 2); } } else { stems.drop(name); d.asked = null; }
      const p = this.parts(d, 0, here); d.split = !need || !!p; const key = p ? `${p.whole}${p.voice}` : `10`; if (d.using !== `${d.id}:${key}`) { d.using = `${d.id}:${key}`; this.send({ do: 'parts', d: i, ...(p ?? { whole: 1, voice: 0 }) }); }
    });
  }
  // How far the separation is, in words, and what to expect of it
  progress() {
    const { stems } = this.set, off = d => d.item && d.vocals !== d.music, d = this.decks.find(d => off(d) && (!d.split || d.dry)), MB = Math.round(DOWNLOAD / 1e6);
    if (!d) { const q = this.decks.find(off); return !q ? '' : q.vocals ? 'Some instruments may still be heard.' : 'Some of the singing may still be heard.'; }
    const part = d.vocals ? 'Music stays' : 'Vocals stay';
    if (stems.state === 'loading') return stems.got < DOWNLOAD * .97 ? `${part} on until the separation tool has loaded: ${Math.round(stems.got / DOWNLOAD * 100)}% of ${MB} MB, only the first time.` : `${part} on while the separation tool starts.`;
    const here = this.place(this.decks.indexOf(d)), D = d.item.buffer.duration; return `${part} on until enough of ${d.song.title} is separated${stems.pace > .9 ? `. This device is slow at it: ${Math.round((stems.reach(d.item, here) - here) / Math.max(1, D - here) * 100)}% done` : ''}.`;
  }
  // Sends the singing found so far to the decks
  sing() { if (this.on) { this.decks.forEach((d, i) => { if (d.item?.vox) for (const [n, b] of d.item.vox) if (!d.sent.has(n)) { d.sent.add(n); const chs = Array.from({ length: b.numberOfChannels }, (_, c) => b.getChannelData(c).slice()); this.node.port.postMessage([{ do: 'piece', d: i, id: d.id, sung: true, i: n, chs }], chs.map(c => c.buffer)); } }); this.voices(); } }

  async phones(i, sink) {
    const d = this.decks[i], { ctx, set } = this; if (d.phones) d.phones = false;
    else {
      if (!('setSinkId' in AudioContext.prototype)) { this.say('This browser cannot send sound to a second output. Chrome on a computer can.'); return; }
      if (!sink) { this.say('Go to Simple view and choose your headphones first.'); return; }
      try { if (!this.cue) { const to = ctx.createMediaStreamDestination(), out = new AudioContext({ latencyHint: 'interactive' }); this.cue = { to, out, sink: '', gains: KEYS.map(k => { const g = ctx.createGain(); g.gain.value = 0; set.mix.decks[k].high.connect(g).connect(to); return g; }) }; out.createMediaStreamSource(to.stream).connect(out.destination); }
        if (this.cue.sink !== sink) { await this.cue.out.setSinkId(sink); this.cue.sink = sink; } await this.cue.out.resume(); d.phones = true; } catch { this.leaveCue(); this.say('Your headphones could not be used. Plug them in, or choose them again in Simple view.'); this.tell(); return; }
    }
    this.cue?.gains[i].gain.setTargetAtTime(d.phones ? 1 : 0, ctx.currentTime, .01); this.tell();
  }
  leaveCue() { const c = this.cue; this.cue = null; for (const d of this.decks) d.phones = false; if (c) { c.gains.forEach((g, i) => { try { this.set.mix.decks[KEYS[i]].high.disconnect(g); } catch { /* already gone */ } }); c.out.close(); } }

  // A blend on the beat from the playing deck to the other, with a bass swap halfway. Pressing it again before it starts calls it off.
  async mixNow() {
    if (!this.on || this.asking) return; if (this.mixing) { if (this.frame < Math.min(this.mixing.begin, this.mixing.start)) { this.stopMix(); this.say('Mix called off.'); } return; }
    const i = this.lead, o = 1 - i, a = this.decks[i], b = this.decks[o]; if (!a.playing) { this.say('Press Play on a deck first.'); return; }
    if (!b.item || b.loading || b.counted && !b.playing) { this.asking = true; this.say('Getting the next song ready.'); try { if (b.loading) { while (b.loading && this.on) await new Promise(ok => setTimeout(ok, 60)); if (!b.item) return; } else if (!await this.ready(o)) return; await new Promise(ok => setTimeout(ok, 60)); } finally { this.asking = false; } if (!this.on || this.lead !== i || !a.playing) return; this.say(''); }
    const sr = this.ctx.sampleRate, A = this.now(i), B = this.now(o), info = (d, s) => ({ pos: this.place(d === a ? i : o) * sr, rate: s.v || s.rate, start: d.item.track.start * sr, bar: d.item.track.bar * sr, trim: s.trim ?? 0, n: d.item.track.n, group: (d.item.track.bd?.[1] ?? 0) % 4 });
    if (a.loop) this.loop(i, 0); if (this.fits(o) && !b.sync) { b.sync = true; a.sync = false; this.send({ do: 'sync', d: o, on: true, soft: !b.playing }); }
    const now = this.frame, p = blend({ ...info(a, A), pos: this.place(i, now / sr) * sr }, info(b, B), now, { cue: this.place(o) * sr, sr }); if (b.volume < .3) this.volume(o, Math.max(.8, a.volume)); if (!b.eq.low) this.eq(o, 'low', b.was.low || 50, false);
    this.mixing = { ...p, from: i, to: o, x0: this.x, x1: o, sr }; const m = this.mixing, beat = info(a, A).bar / 4 / (A.v || 1);
    if (!b.playing) this.send({ do: 'play', d: o, on: true, pos: p.from, at: p.start, free: p.cut, tag: 'mix' });
    if (p.cut) { m.over = p.land + 6 * beat; this.send({ do: 'echo', d: i, on: true, at: p.land - beat, tag: 'mix' }, { do: 'play', d: i, on: false, at: p.land, tag: 'mix' }, { do: 'echo', d: i, on: false, at: p.land + 4, tag: 'mix' }); }
    else { m.over = p.land + .06 * sr; this.send({ do: 'play', d: i, on: false, at: p.land + .04 * sr, tag: 'mix' }); }
    this.ride(); this.tell();
  }
  ride() { // puts the faders on the audio clock
    const m = this.mixing, { mix } = this.set, t = f => f / m.sr, [L, O] = [m.from, m.to].map(i => ({ c: mix.decks[KEYS[i]].cross.gain, low: mix.decks[KEYS[i]].low.gain, eq: eqLevel(this.decks[i].eq.low), side: i })), gain = (side, x) => (side ? Math.sin(x * Math.PI / 2) : Math.cos(x * Math.PI / 2)), now = this.ctx.currentTime;
    for (const d of [L, O]) { d.c.cancelScheduledValues(0); d.c.setValueAtTime(gain(d.side, m.x0), now); }
    if (m.cut) { const a = t(m.land); O.c.setValueAtTime(gain(O.side, m.x0), a - .003); O.c.linearRampToValueAtTime(1, a + .001); L.c.setValueAtTime(gain(L.side, m.x0), a); L.c.linearRampToValueAtTime(0, t(m.over)); return; }
    const from = t(m.start), a = Math.max(now + .01, t(m.begin)), len = t(m.land) - a; for (const d of [L, O]) d.c.setValueCurveAtTime(new Float32Array(65).map((_, k) => gain(d.side, m.x0 + (m.x1 - m.x0) * k / 64)), a, len);
    const e = Math.max(now + .005, Math.min(from, a) - .05), mid = t(m.mid); for (const d of [L, O]) { d.low.cancelScheduledValues(0); d.low.setValueAtTime(d.eq, now); }
    O.low.setValueAtTime(O.eq, e); O.low.linearRampToValueAtTime(OFF, e + .04); O.low.setValueAtTime(OFF, mid - .02); O.low.linearRampToValueAtTime(O.eq, mid + .02); L.low.setValueAtTime(L.eq, mid - .02); L.low.linearRampToValueAtTime(OFF, mid + .02); L.low.setValueAtTime(OFF, t(m.over)); L.low.linearRampToValueAtTime(L.eq, t(m.over) + .05);
  }
  // Where the faders are right now during a mix, for the screen and for hands that take over
  riding() { const m = this.mixing; if (!m) return null; const f = this.frame; if (m.cut) return { x: f < m.land ? m.x0 : m.x1, low: null }; return { x: m.x0 + (m.x1 - m.x0) * clamp((f - m.begin) / (m.land - m.begin), 0, 1), low: f < Math.min(m.begin, m.start) ? null : f < m.mid ? m.to : m.from }; }
  stopMix() {
    const m = this.mixing; if (!m) return; const at = this.riding(), { mix } = this.set, t = this.ctx.currentTime, begun = this.frame >= Math.min(m.begin, m.start); this.mixing = null; this.send({ do: 'cancel', tag: 'mix' }, { do: 'echo', d: m.from, on: this.decks[m.from].echo }); this.x = at.x;
    KEYS.forEach((k, i) => { const c = mix.decks[k].cross.gain, l = mix.decks[k].low.gain, d = this.decks[i]; c.cancelScheduledValues(0); c.setValueAtTime(i ? Math.sin(at.x * Math.PI / 2) : Math.cos(at.x * Math.PI / 2), t); if (at.low === i && begun) { d.was.low = d.eq.low || 50; d.eq.low = 0; } if (!m.cut) { l.cancelScheduledValues(0); l.setValueAtTime(eqLevel(d.eq.low), t); } }); this.follow(); this.tell();
  }

  follow() { const x = this.riding()?.x ?? this.x, l = leading(this.lead, this.decks, x); if (l !== this.lead) { this.lead = l; this.since = this.ctx.currentTime; this.tell(); } }
  // A song counts as played once people have heard it as the main song for a moment
  count(i) {
    const { set } = this, d = this.decks[i], first = !set.now, old = set.now?.item.song; if (set.next && !set.next.board && set.next.song.id === d.song.id || set.next?.board) set.next = null; this.lent(i); const again = d.counted; d.counted = true;
    if (first) { set.state = 'playing'; set.began = this.ctx.currentTime; set.played = []; } if (again) { set.suggest(); this.shadow(); return; }
    set.played.push(d.song); if (old) set.last = { from: old, next: { song: d.song, cuts: d.cuts, cut: Math.max(0, d.cut), byApp: true } }; set.suggest(); set.tell('played'); this.shadow();
  }
  tick() {
    if (!this.on || this.ctx.state !== 'running') return; const { set } = this; if (set.turn !== this.turn) return;
    this.follow(); const i = this.lead, d = this.decks[i], m = this.mixing;
    if (d.playing && d.item && (!set.now || set.now.item !== d.item) && (!set.now || this.ctx.currentTime - (this.since ?? 0) > 1.5)) this.count(i);
    if (m && this.frame > m.over + .06 * m.sr) { this.mixing = null; this.x = m.x1; if (set.now?.item !== this.decks[m.to].item) this.count(m.to); this.lead = m.to; this.tell(); this.ready(m.from).then(ok => ok && this.on && this.say(`${this.decks[m.from].song.title} is ready on the ${SIDES[m.from]} deck.`)); }
    if (d.playing && !m && !this.decks[1 - i].playing && !d.loop) { const left = (d.item.buffer.duration - this.place(i)) / d.rate; if (left < 25 && d.warned !== d.id) { d.warned = d.id; this.say(`${d.song.title} ends in ${Math.round(left)} seconds. Press Mix now to bring in the next song.`); } }
    if (!(this.n = (this.n ?? 0) + 1 & 7)) this.voices(); this.dispatchEvent(new Event('tick'));
  }
}

// The exact sample a playing voice is at. Inside a speed-matched opening, that is the slice being heard.
export function exact(v, T, sr) {
  const { line, made } = v, start = Math.round(line.start * sr), i = T - start, n = Math.round(line.seconds * sr); if (!made || i >= n) return Math.round(line.next * sr) + i - n;
  const H = Math.round(sr * .08) / 2 & ~0, k = Math.floor(i / H) - 1; return k < 0 ? line.song(T / sr) * sr : made.a + made.cuts[k] + i - k * H;
}
// The first good moment to take a voice over. Inside a speed-matched opening, that is where one slice plays alone.
export function meet(v, when, sr) {
  const T = Math.ceil(when * sr), { line, made } = v, start = Math.round(line.start * sr), n = Math.round(line.seconds * sr); if (!made || T >= start + n) return T; const H = Math.round(sr * .08) / 2 & ~0; return start + Math.ceil((T - start) / H) * H;
}
