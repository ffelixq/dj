// The two decks. Plays songs, lines up their beats and carries out transitions on the audio clock.
import { at, clamp } from './analyse.js';
import { speed } from './choose.js';
import { travelled } from './stretch.js';
import { stretch } from './worker-pool.js';

// Converts between the audio clock and a place in the song, including any speed change at the start
export class Line {
  constructor(start, from, shape = null, seconds = 0, next = from) { Object.assign(this, { start, from, shape, seconds, next }); }
  song(clock) { const u = clock - this.start; if (u < 0) return this.from + u * (this.shape?.rate ?? 1); return u < this.seconds ? this.from + travelled(u, this.shape) : this.next + u - this.seconds; }
  clock(song) {
    if (song < this.from) return this.start + (song - this.from) / (this.shape?.rate ?? 1);
    if (!this.seconds || song >= this.next) return this.start + this.seconds + song - this.next;
    let a = 0, b = this.seconds; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; travelled(m, this.shape) < song - this.from ? a = m : b = m; } return this.start + a;
  }
}
const curve = (from, to, n = 33) => new Float32Array(n).map((_, i) => { const u = i / (n - 1); return from * Math.cos(u * Math.PI / 2) + to * Math.sin(u * Math.PI / 2); });

export class Mixer {
  constructor(ctx, out = ctx.destination) {
    this.ctx = ctx; this.master = ctx.createGain();
    const limit = ctx.createDynamicsCompressor(); Object.entries({ threshold: -3, knee: 0, ratio: 20, attack: .002, release: .12 }).forEach(([k, v]) => { limit[k].value = v; });
    this.master.connect(limit).connect(out);
    this.decks = Object.fromEntries(['a', 'b'].map(k => {
      const [low, mid, high] = [['lowshelf', 200], ['peaking', 1000], ['highshelf', 4000]].map(([type, f]) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; return n; });
      mid.Q.value = .7; const volume = ctx.createGain(), cross = ctx.createGain();
      low.connect(mid).connect(high).connect(volume).connect(cross).connect(this.master);
      return [k, { low, mid, high, volume, cross, voice: null }];
    }));
  }
  // EQ is in decibels, volume from 0 to 1
  set(deck, knob, value) { const p = knob === 'volume' ? this.decks[deck].volume.gain : this.decks[deck][knob].gain; p.setTargetAtTime(value, this.ctx.currentTime, .02); }
  crossfade(x) { const t = this.ctx.currentTime; this.decks[this.from].cross.gain.setTargetAtTime(Math.cos(x * Math.PI / 2), t, .02); this.decks[this.from === 'a' ? 'b' : 'a'].cross.gain.setTargetAtTime(Math.sin(x * Math.PI / 2), t, .02); }
  handsOff() { for (const k of ['a', 'b']) { const g = this.decks[k].cross.gain; g.cancelScheduledValues(0); g.setTargetAtTime(1, this.ctx.currentTime, .02); } }

  // Plays an item from a place in the song. `made` is the speed-matched opening, if there is one.
  voice(deck, item, start, from, made = null) {
    const { ctx } = this, gain = ctx.createGain(), shelf = ctx.createBiquadFilter(), level = clamp(.16 / item.track.loud, .2, 2) * .8, nodes = [], grid = 1 / ctx.sampleRate;
    start = Math.round(start / grid) * grid; shelf.type = 'lowshelf'; shelf.frequency.value = 180; gain.gain.value = level; shelf.connect(gain).connect(this.decks[deck].low);
    const play = (buffer, when, offset) => { const s = ctx.createBufferSource(); s.buffer = buffer; s.connect(shelf); s.start(when, offset); nodes.push(s); return s; };
    if (made) play(made.buffer, start, 0);
    const line = made ? new Line(start, from, made.shape, made.seconds, made.next) : new Line(start, from), last = play(item.buffer, start + line.seconds, line.next);
    const v = { deck, item, line, gain, shelf, level, nodes, ended: false, stop: when => { for (const s of nodes) try { s.stop(when); } catch { /* already stopped */ } } };
    last.onended = () => { v.ended = true; shelf.disconnect(); gain.disconnect(); };
    this.decks[deck].voice = v; return v;
  }

  // Works out the clock times for bringing `item` in as voice `a` leaves at bar `exit`
  plan(a, item, { exit, bar, style, bars, max = .08 }) {
    const A = a.item.track, B = item.track, land = a.line.clock(at(A, exit)), beat = (land - a.line.clock(at(A, exit - 4))) / 4;
    let rate = speed(1 / beat, 1 / B.bar); const match = Math.abs(rate - 1) <= max; if (!match) rate = 1;
    const lead = style === 'cut' || !match ? 0 : Math.min(bars, exit) * beat, want = at(B, bar) - lead * rate, from = Math.max(0, want), start = land - (at(B, bar) - from) / rate;
    const hold = land - start + (style === 'hand' ? 32 * beat : 0), shape = Math.abs(rate - 1) > .0005 ? { rate, hold, glide: 12 * beat } : null;
    return { item, exit, bar, style: match ? style : 'cut', match, land, begin: land - lead, start, from, rate, shape, beat };
  }
  async prepare(p) {
    if (!p.shape) return p;
    const { buffer } = p.item, sr = buffer.sampleRate, first = Math.round(p.from * sr), pad = Math.min(first, Math.ceil(sr * .02)), need = Math.ceil((travelled(p.shape.hold + p.shape.glide, p.shape) + .3) * sr);
    const chs = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, c) => buffer.getChannelData(c).slice(first - pad, first + need));
    const r = await stretch(chs, sr, pad, p.shape), made = this.ctx.createBuffer(r.out.length, r.out[0].length, sr);
    r.out.forEach((c, i) => made.copyToChannel(c, i));
    p.made = { buffer: made, shape: p.shape, seconds: r.seconds, next: (first - pad + r.next) / sr }; return p;
  }
  // Puts a prepared plan on the audio clock
  go(a, p) {
    const deck = a.deck === 'a' ? 'b' : 'a', b = this.voice(deck, p.item, p.start, p.from, p.made), { land, begin } = p, len = land - begin, t = Math.max(this.ctx.currentTime, Math.min(p.start, begin)), A = a.gain.gain, B = b.gain.gain, la = a.level, lb = b.level;
    this.from = a.deck; A.setValueAtTime(la, t);
    if (p.style === 'hand') { this.crossfade(0); return b; }
    if (!len) { B.setValueAtTime(0, t); B.setValueAtTime(0, land - .004); B.linearRampToValueAtTime(lb, land); A.setValueAtTime(la, land - .004); A.linearRampToValueAtTime(0, land + .004); }
    else if (p.style === 'bass') {
      const mid = land - len / 2, ea = a.shelf.gain, eb = b.shelf.gain;
      B.setValueAtTime(0, t); B.setValueAtTime(0, begin); B.linearRampToValueAtTime(lb * .8, mid); B.linearRampToValueAtTime(lb, land);
      A.setValueAtTime(la, mid); A.linearRampToValueAtTime(0, land);
      eb.setValueAtTime(-30, t); eb.setValueAtTime(-30, mid - .02); eb.linearRampToValueAtTime(0, mid + .02); ea.setValueAtTime(0, mid - .02); ea.linearRampToValueAtTime(-30, mid + .02);
    } else { B.setValueAtTime(0, t); B.setValueCurveAtTime(curve(0, lb), begin, len); A.setValueCurveAtTime(curve(la, 0), begin, len); }
    a.stop(land + .1); return b;
  }
}
