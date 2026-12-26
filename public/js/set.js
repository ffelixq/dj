// Runs a set: what is playing, what comes next, and when to mix. The screen only shows this and calls its actions.
import { at } from './analyse.js';
import { cuts, leave, opener, rank, style } from './choose.js';
import { evened, Line, Mixer } from './mixer.js';
import { canPick, side, toEars } from './outputs.js';
import { Stems } from './stems.js';

const LOCK = 3; // seconds before a transition when it can no longer change
const WHY = { instrumental: 'The old song loses its singing first, so two singers never clash.', echo: 'The old song echoes away in time while the new one starts.', filter: 'The old song thins out while the new one fills in from the bass up.' };
export class DJSet extends EventTarget {
  // songs(): the library. sound(song): its audio as an ArrayBuffer. event() and prefs(): the DJ's settings.
  constructor({ songs, sound, event, prefs, context = () => new AudioContext({ latencyHint: 'interactive', sampleRate: 44100 }), stems = new Stems() }) {
    super(); Object.assign(this, { songs, sound, event, prefs, context, stems, state: 'idle', auto: false, goal: 'plan', played: [], now: null, next: null, list: [], cache: new Map(), faults: new Map(), rest: 0, turn: 0, note: '' });
    stems.addEventListener('piece', () => this.dub()); stems.addEventListener('change', () => { if (stems.state === 'failed') { this.unsplit(); this.tell(); } else this.tell('voices'); });
  }
  tell(kind = 'change') { if (this.cued && (this.coming || this.cued !== this.next)) return this.hush(); this.dispatchEvent(new Event(kind)); }
  say(text) { this.note = text; this.tell(); }
  get clock() { return this.ctx?.currentTime ?? 0; }
  get place() { return this.now ? this.now.line.song(this.clock) : 0; }
  get through() { return this.began === undefined ? 0 : (this.clock - this.began) / ((Number(this.event().minutes) || 60) * 60); }
  get exitClock() { return this.now.line.clock(at(this.now.item.track, this.exit)); }
  // The DJ's settings, without instrumental blends on a device that cannot separate singing or is too slow for it
  get taste() { const p = this.prefs(), no = this.stems.state === 'failed' || this.stems.pace > 1.5; return no ? { ...p, voices: false, style: p.style === 'instrumental' ? 'auto' : p.style } : p; }
  get busy() { return !!this.coming; } // a transition is on the clock

  async open() { if (!this.ctx) { this.ctx = this.context(); this.mix = new Mixer(this.ctx); for (const k of ['a', 'b']) for (const [knob, v] of Object.entries(this.knobs?.[k] ?? {})) this.mix.set(k, knob, v); await this.route(); } await this.ctx.resume(); }
  // Sends the set to the speakers the DJ chose, or to the left side of a split cable
  async route() {
    if (!this.mix) return; const { room = '', split = false } = this.prefs(), { end } = this.mix, out = split ? this.left ??= side(this.ctx, 0) : this.ctx.destination;
    if (this.mix.out !== out) { end.disconnect(this.mix.out); end.connect(out); this.mix.out = out; }
    if (canPick && this.ctx.sinkId !== undefined) try { const to = split ? '' : room; if (this.ctx.sinkId !== to) await this.ctx.setSinkId(to); } catch { await this.ctx.setSinkId('').catch(() => {}); this.say('Your speakers are not connected, so the music plays through this device’s usual output.'); }
  }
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
      const t = this.clock + .3; this.now = this.mix.voice('a', item, t, 0); this.began = t; this.entry = 0; this.state = 'playing'; this.played = [song];
      this.exit = leave(item.track, 0, this.prefs().play); this.timer = setInterval(() => this.tick(), 200); this.note = ''; this.suggest(); this.tell('played');
    } catch (e) { if (me === this.turn) { this.state = 'idle'; this.say(`Could not play ${song.title}. ${e.message}`); } throw e; }
  }
  stop() { this.turn++; this.board = false; clearInterval(this.timer); this.hush?.(); for (const v of [this.now, this.coming?.voice]) v?.stop(); if (this.mix) { this.mix.handsOff(); this.mix.hush(); } this.stems.asks = []; Object.assign(this, { now: null, next: null, coming: null, list: [], state: 'idle', played: [], began: undefined, note: '' }); this.tell(); }
  async pause() { if (this.state === 'playing') { this.state = 'paused'; await this.ctx.suspend(); } else if (this.state === 'paused') { this.hush?.(); this.state = 'playing'; await this.ctx.resume(); } this.tell(); }

  suggest() {
    if (!this.now) return;
    const now = { song: this.now.item.song, track: this.now.item.track, exit: this.exit, through: this.through, goal: this.goal, played: this.played };
    this.list = rank(this.songs(), now, this.event(), this.taste); this.tell();
  }
  // Puts a song on the other deck, ready to mix
  async choose(song, { byApp = false } = {}) {
    if (!this.now || this.busy) return;
    const pick = this.list.find(p => p.song.id === song.id) ?? rank([song], { song: this.now.item.song, track: this.now.item.track, exit: this.exit, through: this.through, goal: this.goal, played: [] }, { ...this.event(), avoid: [], paid: false, clean: false }, this.taste)[0];
    if (!pick) { this.say(`${song.title} is too short to mix in.`); return; }
    const next = this.next = { song, cuts: pick.cuts.map(c => ({ ...c })), cut: 0, reasons: pick.reasons, mix: pick.mix, item: null, byApp, want: 'full' }; this.tell();
    try { const item = await this.load(song); if (this.next === next) { next.item = item; this.replan(); } }
    catch (e) { if (this.next === next) { this.next = null; this.fault(song); this.say(`Could not load ${song.title}. ${e.message}`); } }
  }
  // A song that did not load is left out for a while: 30 seconds, then twice as long each time. The internet may only be gone for a moment,
  // so the app also waits a little before it tries another song.
  fault(song) {
    const n = this.faults.get(song.id) ?? 0; this.faults.set(song.id, n + 1); song.broken = true; this.rest = Date.now() + 5000; this.list = this.list.filter(p => p.song.id !== song.id);
    const again = setTimeout(() => { song.broken = false; if (this.now && !this.busy) this.suggest(); }, 30000 * 2 ** Math.min(n, 5)); again.unref?.();
  }
  online() { this.faults.clear(); this.rest = 0; for (const s of this.songs()) s.broken = false; if (this.now && !this.busy) this.suggest(); }
  clear() { if (!this.busy) { this.next = null; this.ask(); this.tell(); } }
  cut(i) { if (this.next && !this.busy) { this.next.cut = i; this.restyle(); if (this.cued) this.cue(this.cuedTo); } }
  moveCut(bar) { const n = this.next; if (!n?.item || this.busy) return; const c = n.cuts[n.cut]; c.bar = Math.max(0, Math.min(bar, n.item.track.n - 8)); c.end = Math.max(c.end, c.bar + 4); c.moved = true; this.replan(); }
  restyle() { const n = this.next, c = n.cuts[n.cut], here = this.now.item.track.B[this.exit - 1]?.r ?? 1; if (!n.set) n.mix = style(n.plan?.match ?? true, c.notes, here, c.r, this.taste); this.replan(); }
  transition(name, bars) { const n = this.next; if (!n || this.busy) return; n.set = true; n.mix = { style: name, bars: name === 'cut' || name === 'echo' ? 0 : Number(bars) || 4, why: WHY[name] ?? '' }; this.replan(); }
  setExit(bar) {
    if (!this.now || this.busy) return; const t = this.now.item.track, soon = Math.ceil((this.now.line.song(this.clock + 6) - t.start) / t.bar);
    this.exit = Math.max(soon, Math.min(t.n, Math.max(4, bar))); if (this.next) this.recut(); this.suggest();
  }
  // Leaves at the next group of four bars that still gives time to blend, and to make the instrumental if it takes less than 10 seconds
  mixNow() { const t = this.now?.item.track; if (!t || !this.next?.item || this.busy) return; const bars = this.next.mix.style === 'cut' ? 0 : this.next.mix.bars, wait = this.next.mix.style === 'instrumental' && this.next.plan?.match ? this.stems.left('blend') : 0, soon = (this.now.line.song(this.clock + LOCK + 1.5 + wait) - t.start) / t.bar + bars; this.exit = Math.min(t.n, this.entry + Math.ceil((soon - this.entry) / 4) * 4); this.recut(); this.suggest(); }
  recut() { const n = this.next, keep = n.cuts[n.cut], fresh = cuts(this.now.item.track, this.exit, n.song.track, { learned: this.prefs().learned }); if (!keep.moved && fresh.length) { const i = fresh.findIndex(c => c.bar === keep.bar); n.cuts = fresh; n.cut = Math.max(0, i); } this.replan(); }

  // Prepares the sound for the transition ahead of time
  async replan() {
    const n = this.next; if (!n?.item || !this.now || this.board) return;
    const me = n.me = Symbol(), p = this.mix.plan(this.now, n.item, { exit: this.exit, bar: n.cuts[n.cut].bar, ...n.mix, max: (Number(this.prefs().tempo) || 8) / 100 });
    n.plan = p; n.ready = false; this.ask(); this.tell();
    try { await this.mix.prepare(p); if (n.me === me) { n.ready = true; this.tell(); } } catch (e) { if (n.me === me) this.say(`Could not match the speed. ${e.message}`); }
  }
  tick() {
    if (this.state !== 'playing' || !this.now || this.board) return;
    const { clock } = this, t = this.now.item.track, end = this.now.line.clock(this.now.item.buffer.duration);
    this.settle();
    if (this.coming) {
      const c = this.coming;
      if (c.style === 'hand' ? c.x >= .995 || this.now.ended : clock >= c.land + .05) this.arrive();
      this.tell('frame'); return;
    }
    const left = this.exitClock - clock;
    if (!this.next && Date.now() >= this.rest && (this.auto ? this.list.length && left < 60 : end - clock < 25)) {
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
  launch() {
    const n = this.next, p = n.plan;
    if (p.style === 'instrumental' && !this.split(p)) { p.style = 'bass'; n.mix = { ...n.mix, style: 'bass' }; this.note = 'The instrumental was not ready in time, so this is a bass swap.'; }
    const voice = this.mix.go(this.now, p); voice.want = n.want; if (n.want !== 'full' && this.mix.dubbed(voice) && this.able(voice, p.from)) this.mix.part(voice, n.want, 0, 0);
    this.coming = { voice, land: p.land, begin: p.begin, style: p.style, next: n, x: 0 }; this.tell();
  }
  // The DJ board plays the decks by hand. It borrows the set, and gives it back with the voice that carries on.
  lend() { this.hush?.(); clearInterval(this.timer); this.board = true; this.auto = false; this.next = null; this.ask(); }
  giveBack(voice, entry, exit) {
    Object.assign(this, { board: false, now: voice, entry, warned: false, note: '' }); const { item } = voice, t = item.track, here = Math.ceil((voice.line.song(this.clock) - t.start) / t.bar);
    this.exit = exit > here + 8 ? exit : Math.min(t.n, Math.max(leave(t, entry, this.prefs().play), here + 16)); clearInterval(this.timer); this.timer = setInterval(() => this.tick(), 200); this.ask(); this.suggest(); if (this.next) this.recut();
  }
  crossfade(x) { if (this.coming?.style === 'hand') { this.coming.x = x; this.mix.crossfade(x); if (x >= .995) this.tick(); } }
  arrive() {
    const { voice, next, style: how } = this.coming, old = this.now;
    if (how === 'hand') { old.stop(this.clock + .1); setTimeout(() => !this.coming && this.mix.handsOff(), 300); }
    old.item.vox = old.item.voxTails = null; voice.want ??= next.want; this.now = voice; this.entry = next.cuts[next.cut].bar; this.coming = null; this.next = null; this.warned = false; this.played.push(next.song); this.last = { from: old.item.song, next };
    this.exit = leave(voice.item.track, this.entry, this.prefs().play);
    if (how === 'hand') this.exit = Math.max(this.exit, Math.min(voice.item.track.n, Math.ceil((this.place - voice.item.track.start) / voice.item.track.bar) + 16));
    this.goal = 'plan'; this.note = ''; this.ask(); this.suggest(); this.tell('played');
  }

  // Which version of a song a deck plays: full, instrumental or vocals. The first use downloads the separation tool.
  version(deck, name) {
    const t = this.now?.deck === deck ? this.now : this.coming ? this.coming.voice : this.next; if (!t || this.busy && this.coming.style !== 'hand') return;
    t.want = name; if (name !== 'full') this.stems.open().catch(() => {}); this.ask(); this.settle(); this.tell();
  }
  // Tells the separation tool what is needed, most urgent first
  ask() {
    const { now, next, stems } = this, p = next?.plan, voice = this.coming?.voice;
    if (now && p && !this.coming && next.mix.style === 'instrumental' && p.match) stems.need('blend', now.item, ...this.blend(p), 0); else stems.drop('blend');
    if (now && (now.want ?? 'full') !== 'full') stems.need('now', now.item, now.line.song(this.clock), now.item.buffer.duration, 1); else stems.drop('now');
    const b = voice ?? next; if (b?.item && (b.want ?? 'full') !== 'full') stems.need('next', b.item, voice ? voice.line.song(this.clock) : p?.from ?? 0, b.item.buffer.duration, 2); else stems.drop('next');
  }
  blend(p) { const { line } = this.now; return [line.song(p.begin - p.beat), line.song(p.land + .2)]; }
  split(p) { return this.stems.covers(this.now.item, ...this.blend(p)); }
  // Enough of the singing is known to switch now and never run out
  able(v, from = v.line.song(this.clock)) { const end = v.item.buffer.duration, far = this.stems.reach(v.item, Math.max(0, from)); const { pace } = this.stems, slow = pace * 1.5; return far >= end - .01 || !!pace && far - from > 4 + 10 * slow + (slow < 1 ? 0 : (end - far) * slow); }
  settle() {
    if (!this.mix) return; const both = [this.now, this.coming?.style === 'hand' ? this.coming.voice : null];
    for (const v of both) {
      if (!v?.line || v.ended) continue; const want = v.want ?? 'full', here = v.line.song(this.clock);
      if (v.part !== 'full' && here < v.item.buffer.duration - 1 && this.stems.reach(v.item, Math.max(0, here)) - here < .5) this.mix.part(v, 'full');
      else if (v.part !== want && !(this.coming && this.coming.style !== 'hand') && (want === 'full' || this.mix.dubbed(v) && this.able(v))) this.mix.part(v, want);
    }
  }
  dub() { for (const v of [this.now, this.coming?.voice]) if (v?.line) this.mix.dub(v); const n = this.next; if (n?.plan?.made && !this.coming) this.mix.dubMade(n.item, n.plan.made).catch(() => {}); this.settle(); }
  // The tool could not be used: go back to full songs and ordinary transitions
  unsplit() { for (const v of [this.now, this.coming?.voice, this.next]) if (v) v.want = 'full'; const n = this.next; if (n && !this.coming && n.mix.style === 'instrumental') { n.mix = { style: 'bass', bars: n.mix.bars, why: 'A bass swap, because the vocals could not be separated.' }; if (n.item) this.replan(); } if (this.mix) this.settle(); }

  // Plays the next song on its own, from its chosen cut. With headphones the set carries on for everyone else. Without them it waits.
  async cue(to = '') {
    this.hush?.(); const n = this.next; if (!n?.item || this.busy) return; const ctx = this.context(), was = this.state === 'playing' && !to; let over = false;
    const done = () => { if (over) return; over = true; ctx.close(); this.hush = this.hearing = this.cued = null; if (was && this.state === 'paused') { this.state = 'playing'; this.ctx.resume(); } this.tell(); };
    this.hush = done; this.hearing = 'next'; this.cued = n; this.cuedTo = to; if (was) { this.state = 'paused'; await this.ctx.suspend(); } this.tell();
    try { const out = await toEars(ctx, to); await ctx.resume(); if (over) return; const s = ctx.createBufferSource(), g = ctx.createGain(); g.gain.value = evened(n.item.track); s.buffer = n.item.buffer; s.connect(g).connect(out); s.onended = done; s.start(0, at(n.item.track, n.cuts[n.cut].bar)); } catch (e) { done(); this.say(e.message); }
  }

  // Plays one transition on its own: four bars before, the mix, then eight bars after
  async preview(i, { sink = '' } = {}) {
    this.hush?.(); const n = this.next; if (!n?.item || this.busy) return;
    const c = n.cuts[i], m = i === n.cut || n.set ? n.mix : style(n.plan?.match ?? true, c.notes, this.now.item.track.B[this.exit - 1]?.r ?? 1, c.r, this.taste), hear = m.style === 'hand' ? { style: 'bass', bars: m.bars } : { ...m };
    if (hear.style === 'instrumental') { // the set keeps playing while the instrumental is made
      const { track } = this.now.item, exit = this.exit; this.stems.need('preview', this.now.item, at(track, exit - hear.bars - 2), at(track, exit) + .3, -1); this.hearing = i; this.say('Getting the instrumental ready');
      const stop = this.hush = () => { this.stems.drop('preview'); this.hush = this.hearing = null; this.note = ''; this.tell(); };
      let ok = true; try { await this.stems.until('preview'); } catch { ok = false; } if (this.hush !== stop) return; stop(); if (!ok || this.next !== n || this.exit !== exit || this.busy) return;
    }
    const ctx = this.context(), was = this.state === 'playing' && !sink; let over = false, tm;
    const done = () => { if (over) return; over = true; clearTimeout(tm); ctx.close(); this.hush = null; this.hearing = null; if (was && this.state === 'paused') { this.state = 'playing'; this.ctx.resume(); } this.tell(); };
    this.hush = done; this.hearing = i;
    if (was) { this.state = 'paused'; await this.ctx.suspend(); } this.tell();
    try {
      const out = await toEars(ctx, sink); await ctx.resume();
      const mix = new Mixer(ctx, out), t = this.now.item.track, from = Math.max(0, at(t, this.exit - hear.bars - 4)), first = mix.plan({ item: this.now.item, line: new Line(0, from) }, n.item, { exit: this.exit, bar: c.bar, ...hear, max: (Number(this.prefs().tempo) || 8) / 100 });
      const made = await mix.prepare(first); if (over) return;
      const t0 = ctx.currentTime + .15 + Math.max(0, -first.start), a = mix.voice('a', this.now.item, t0, from), p = { ...made, land: first.land + t0, begin: first.begin + t0, start: first.start + t0 };
      if (this.now.part !== 'full' && this.stems.covers(this.now.item, from, at(t, this.exit))) mix.part(a, this.now.part, 0, 0);
      mix.go(a, p); const end = p.land + 8 * first.beat; mix.master.gain.setValueAtTime(1, end - .6); mix.master.gain.linearRampToValueAtTime(0, end); this.landing = Math.round(p.land - ctx.currentTime); this.tell();
      tm = setTimeout(done, (end - ctx.currentTime + .1) * 1000);
    } catch (e) { done(); this.say(`Could not play the preview. ${e.message}`); }
  }
}
