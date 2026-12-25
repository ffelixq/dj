// Runs a set: what is playing, what comes next, and when to mix. The screen only shows this and calls its actions.
import { at } from './analyse.js';
import { cuts, leave, opener, rank, style } from './choose.js';
import { Mixer } from './mixer.js';

const LOCK = 3; // seconds before a transition when it can no longer change
export class DJSet extends EventTarget {
  // songs(): the library. sound(song): its audio as an ArrayBuffer. event() and prefs(): the DJ's settings.
  constructor({ songs, sound, event, prefs, context = () => new AudioContext({ latencyHint: 'playback' }) }) {
    super(); Object.assign(this, { songs, sound, event, prefs, context, state: 'idle', auto: false, goal: 'plan', played: [], now: null, next: null, list: [], cache: new Map(), turn: 0, note: '' });
  }
  tell(kind = 'change') { this.dispatchEvent(new Event(kind)); }
  say(text) { this.note = text; this.tell(); }
  get clock() { return this.ctx?.currentTime ?? 0; }
  get place() { return this.now ? this.now.line.song(this.clock) : 0; }
  get through() { return this.began === undefined ? 0 : (this.clock - this.began) / ((Number(this.event().minutes) || 60) * 60); }
  get exitClock() { return this.now.line.clock(at(this.now.item.track, this.exit)); }
  get busy() { return !!this.coming; } // a transition is on the clock

  async open() { if (!this.ctx) { this.ctx = this.context(); this.mix = new Mixer(this.ctx); for (const k of ['a', 'b']) for (const [knob, v] of Object.entries(this.knobs?.[k] ?? {})) this.mix.set(k, knob, v); } await this.ctx.resume(); }
  async load(song) {
    const have = this.cache.get(song.id); if (have) { this.cache.delete(song.id); this.cache.set(song.id, have); return have; }
    const job = (async () => { const buffer = await this.ctx.decodeAudioData(await this.sound(song)); return { song, track: song.track, buffer }; })(); // sound() may switch to another copy, with its own track
    this.cache.set(song.id, job); job.catch(() => this.cache.delete(song.id));
    for (const k of this.cache.keys()) if (this.cache.size > 3 && k !== this.now?.item.song.id && k !== this.next?.song.id && k !== song.id) this.cache.delete(k);
    return job;
  }

  async start(song = opener(this.songs(), this.event())) {
    if (!song) throw new Error('Add some songs first.');
    this.stop(); this.state = 'loading'; this.say(`Loading ${song.title}`);
    const me = ++this.turn;
    try {
      await this.open(); const item = await this.load(song); if (me !== this.turn) return;
      const t = this.clock + .15; this.now = this.mix.voice('a', item, t, 0); this.began = t; this.entry = 0; this.state = 'playing'; this.played = [song];
      this.exit = leave(item.track, 0, this.prefs().play); this.timer = setInterval(() => this.tick(), 200); this.note = ''; this.suggest(); this.tell('played');
    } catch (e) { if (me === this.turn) { this.state = 'idle'; this.say(`Could not play ${song.title}. ${e.message}`); } throw e; }
  }
  stop() { this.turn++; clearInterval(this.timer); this.hush?.(); for (const v of [this.now, this.coming?.voice]) v?.stop(); if (this.mix) this.mix.handsOff(); Object.assign(this, { now: null, next: null, coming: null, list: [], state: 'idle', played: [], began: undefined, note: '' }); this.tell(); }
  async pause() { if (this.state === 'playing') { this.state = 'paused'; await this.ctx.suspend(); } else if (this.state === 'paused') { this.hush?.(); this.state = 'playing'; await this.ctx.resume(); } this.tell(); }

  suggest() {
    if (!this.now) return;
    const now = { song: this.now.item.song, track: this.now.item.track, exit: this.exit, through: this.through, goal: this.goal, played: this.played };
    this.list = rank(this.songs(), now, this.event(), this.prefs()); this.tell();
  }
  // Puts a song on the other deck, ready to mix
  async choose(song, { byApp = false } = {}) {
    if (!this.now || this.busy) return;
    const pick = this.list.find(p => p.song.id === song.id) ?? rank([song], { song: this.now.item.song, track: this.now.item.track, exit: this.exit, through: this.through, goal: this.goal, played: [] }, { ...this.event(), avoid: [], paid: false }, this.prefs())[0];
    if (!pick) { this.say(`${song.title} is too short to mix in.`); return; }
    const next = this.next = { song, cuts: pick.cuts.map(c => ({ ...c })), cut: 0, reasons: pick.reasons, mix: pick.mix, item: null, byApp }; this.tell();
    try { const item = await this.load(song); if (this.next === next) { next.item = item; this.replan(); } }
    catch (e) { if (this.next === next) { this.next = null; song.broken = true; this.list = this.list.filter(p => p.song.id !== song.id); this.say(`Could not load ${song.title}. ${e.message}`); } }
  }
  clear() { if (!this.busy) { this.next = null; this.tell(); } }
  cut(i) { if (this.next && !this.busy) { this.next.cut = i; this.restyle(); } }
  moveCut(bar) { const n = this.next; if (!n?.item || this.busy) return; const c = n.cuts[n.cut]; c.bar = Math.max(0, Math.min(bar, n.item.track.n - 8)); c.end = Math.max(c.end, c.bar + 4); c.moved = true; this.replan(); }
  restyle() { const n = this.next, c = n.cuts[n.cut], here = this.now.item.track.B[this.exit - 1]?.r ?? 1; if (!n.set) n.mix = style(n.plan?.match ?? true, c.notes, here, c.r, this.prefs()); this.replan(); }
  transition(name, bars) { const n = this.next; if (!n || this.busy) return; n.set = true; n.mix = { style: name, bars: name === 'cut' ? 0 : Number(bars) || 4, why: '' }; this.replan(); }
  setExit(bar) {
    if (!this.now || this.busy) return; const t = this.now.item.track, soon = Math.ceil((this.now.line.song(this.clock + 6) - t.start) / t.bar);
    this.exit = Math.max(soon, Math.min(t.n, Math.max(4, bar))); if (this.next) this.recut(); this.suggest();
  }
  // Leaves at the next group of four bars that still gives time to blend
  mixNow() { const t = this.now?.item.track; if (!t || !this.next?.item || this.busy) return; const bars = this.next.mix.style === 'cut' ? 0 : this.next.mix.bars, soon = (this.now.line.song(this.clock + LOCK + 1.5) - t.start) / t.bar + bars; this.exit = Math.min(t.n, this.entry + Math.ceil((soon - this.entry) / 4) * 4); this.recut(); this.suggest(); }
  recut() { const n = this.next, keep = n.cuts[n.cut], fresh = cuts(this.now.item.track, this.exit, n.song.track, { learned: this.prefs().learned }); if (!keep.moved && fresh.length) { const i = fresh.findIndex(c => c.bar === keep.bar); n.cuts = fresh; n.cut = Math.max(0, i); } this.replan(); }

  // Prepares the sound for the transition ahead of time
  async replan() {
    const n = this.next; if (!n?.item || !this.now) return;
    const me = n.me = Symbol(), p = this.mix.plan(this.now, n.item, { exit: this.exit, bar: n.cuts[n.cut].bar, ...n.mix, max: (Number(this.prefs().tempo) || 8) / 100 });
    n.plan = p; n.ready = false; this.tell();
    try { await this.mix.prepare(p); if (n.me === me) { n.ready = true; this.tell(); } } catch (e) { if (n.me === me) this.say(`Could not match the speed. ${e.message}`); }
  }
  tick() {
    if (this.state !== 'playing' || !this.now) return;
    const { clock } = this, t = this.now.item.track, end = this.now.line.clock(this.now.item.buffer.duration);
    if (this.coming) {
      const c = this.coming;
      if (c.style === 'hand' ? c.x >= .995 || this.now.ended : clock >= c.land + .05) this.arrive();
      this.tell('frame'); return;
    }
    const left = this.exitClock - clock;
    if (!this.next && (this.auto ? this.list.length && left < 60 : end - clock < 25)) {
      const pick = this.list.find(p => !p.song.broken);
      if (pick) { if (!this.auto) this.note = `You had not chosen a song, so the app picked ${pick.song.title}.`; this.choose(pick.song, { byApp: true }); }
      else if (!this.warned) { this.warned = true; this.say('No more songs fit. Add more music, or loosen your settings.'); }
    }
    const n = this.next, first = n?.plan ? Math.min(n.plan.start, n.plan.begin) - clock : left;
    if (n?.ready && first < LOCK) { if (first > .1) this.launch(); else this.later(); }
    else if (first < LOCK) this.later();
    if (this.now.ended && !this.next) { this.stop(); this.say('The set has finished.'); }
  }
  // Not ready in time, so carry on for four more bars
  later() { const t = this.now.item.track; if (this.exit + 4 <= t.n) { this.exit += 4; if (this.next) this.replan(); } else if (this.next?.ready && this.next.plan.style !== 'cut') { this.next.mix = { style: 'cut', bars: 0, why: 'A hard cut, because the song is about to end.' }; this.replan(); } else if (this.next?.item && this.now.ended) this.rescue(); }
  // The song ran out before the next was ready: start the next one straight away
  rescue() { const n = this.next, b = this.now.deck === 'a' ? 'b' : 'a', voice = this.mix.voice(b, n.item, this.clock + .05, at(n.item.track, n.cuts[n.cut].bar)); this.coming = { voice, land: this.clock, style: 'cut', next: n }; this.arrive(); }
  launch() { const n = this.next, p = n.plan, voice = this.mix.go(this.now, p); this.coming = { voice, land: p.land, begin: p.begin, style: p.style, next: n, x: 0 }; this.tell(); }
  crossfade(x) { if (this.coming?.style === 'hand') { this.coming.x = x; this.mix.crossfade(x); if (x >= .995) this.tick(); } }
  arrive() {
    const { voice, next, style: how } = this.coming, old = this.now;
    if (how === 'hand') { old.stop(this.clock + .1); setTimeout(() => !this.coming && this.mix.handsOff(), 300); }
    this.now = voice; this.entry = next.cuts[next.cut].bar; this.coming = null; this.next = null; this.warned = false; this.played.push(next.song); this.last = { from: old.item.song, next };
    this.exit = leave(voice.item.track, this.entry, this.prefs().play);
    if (how === 'hand') this.exit = Math.max(this.exit, Math.min(voice.item.track.n, Math.ceil((this.place - voice.item.track.start) / voice.item.track.bar) + 16));
    this.goal = 'plan'; this.note = ''; this.suggest(); this.tell('played');
  }

  // Plays one transition on its own: four bars before, the mix, then eight bars after
  async preview(i, { sink = '' } = {}) {
    this.hush?.(); const n = this.next; if (!n?.item || this.busy) return;
    const ctx = this.context(), was = this.state === 'playing' && !sink; let over = false, tm;
    const done = () => { if (over) return; over = true; clearTimeout(tm); ctx.close(); this.hush = null; this.hearing = null; if (was && this.state === 'paused') { this.state = 'playing'; this.ctx.resume(); } this.tell(); };
    this.hush = done; this.hearing = i;
    if (was) { this.state = 'paused'; await this.ctx.suspend(); } this.tell();
    try {
      if (sink) await ctx.setSinkId(sink); await ctx.resume();
      const c = n.cuts[i], m = i === n.cut || n.set ? n.mix : style(n.plan.match, c.notes, this.now.item.track.B[this.exit - 1]?.r ?? 1, c.r, this.prefs()), hear = m.style === 'hand' ? { style: 'bass', bars: m.bars } : m;
      const mix = new Mixer(ctx), t = this.now.item.track, from = Math.max(0, at(t, this.exit - hear.bars - 4)), first = mix.plan({ item: this.now.item, line: { clock: s => s - from } }, n.item, { exit: this.exit, bar: c.bar, ...hear, max: (Number(this.prefs().tempo) || 8) / 100 });
      const made = await mix.prepare(first); if (over) return;
      const t0 = ctx.currentTime + .15 + Math.max(0, -first.start), a = mix.voice('a', this.now.item, t0, from), p = { ...made, land: first.land + t0, begin: first.begin + t0, start: first.start + t0 };
      mix.go(a, p); const end = p.land + 8 * first.beat; mix.master.gain.setValueAtTime(1, end - .6); mix.master.gain.linearRampToValueAtTime(0, end); this.landing = Math.round(p.land - ctx.currentTime); this.tell();
      tm = setTimeout(done, (end - ctx.currentTime + .1) * 1000);
    } catch (e) { done(); this.say(`Could not play the preview. ${e.message}`); }
  }
}
