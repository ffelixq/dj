// The two decks. Plays songs, lines up their beats and carries out transitions on the audio clock.
import { at, clamp } from './analyse.js';
import { speed } from './choose.js';
import { gather, PIECE } from './stems.js';
import { pace, travelled } from './stretch.js';
import { follow, stretch } from './worker-pool.js';

// Converts between the audio clock and a place in the song, including any speed change at the start
export class Line {
  constructor(start, from, shape = null, seconds = 0, next = from) { Object.assign(this, { start, from, shape, seconds, next }); }
  song(clock) { const u = clock - this.start; if (u < 0) return this.from + u * (this.shape?.rate ?? 1); return u < this.seconds ? this.from + travelled(u, this.shape) : this.next + u - this.seconds; }
  clock(song) {
    if (song < this.from) return this.start + (song - this.from) / (this.shape?.rate ?? 1);
    if (!this.seconds || song >= this.next) return this.start + this.seconds + song - this.next;
    let a = 0, b = this.seconds; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; travelled(m, this.shape) < song - this.from ? a = m : b = m; } return this.start + a;
  }
  pace(clock) { const u = clock - this.start; return u < this.seconds && this.shape ? pace(Math.max(0, u), this.shape) : 1; }
  // The moments its speed starts or stops changing
  get turns() { const s = this.shape; return s ? (s.knots?.map(k => k[0]) ?? [s.hold, s.hold + s.glide]).map(u => this.start + u) : []; }
}
const curve = (from, to, n = 33) => new Float32Array(n).map((_, i) => { const u = i / (n - 1); return from * Math.cos(u * Math.PI / 2) + to * Math.sin(u * Math.PI / 2); });
const SPLIT = [20, 14000]; // where a filter sweep starts and ends, in hertz
export const PARTS = { full: [1, 0], instrumental: [1, -1], vocals: [0, 1] }; // how much of the whole song and of its singing each version uses

export const evened = track => clamp(.16 / track.loud, .2, 2) * .8; // brings every song to about the same loudness

export class Mixer {
  constructor(ctx, out = ctx.destination) {
    this.ctx = ctx; this.out = out; this.master = ctx.createGain(); this.echoes = new Set();
    const limit = ctx.createDynamicsCompressor(), end = this.end = ctx.createGain(); end.gain.value = .89; // sharp hits can pass the limiter by about 1 decibel
    Object.entries({ threshold: -3, knee: 0, ratio: 20, attack: .002, release: .12 }).forEach(([k, v]) => { limit[k].value = v; });
    this.master.connect(limit).connect(end).connect(out);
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
  hush() { for (const e of this.echoes) e(); }

  // Plays an item from a place in the song. `made` is the speed-matched opening, if there is one.
  voice(deck, item, start, from, made = null) {
    const { ctx } = this, sr = ctx.sampleRate, [whole, sung, gain, dry] = Array.from({ length: 4 }, () => ctx.createGain()), shelf = ctx.createBiquadFilter(), level = evened(item.track), nodes = [];
    start = Math.round(start * sr) / sr; shelf.type = 'lowshelf'; shelf.frequency.value = 180; gain.gain.value = level; sung.gain.value = 0;
    whole.connect(shelf); sung.connect(shelf); shelf.connect(gain).connect(dry).connect(this.decks[deck].low);
    const play = (buffer, when, offset, into = whole) => { const s = ctx.createBufferSource(); s.buffer = buffer; s.connect(into); s.start(when, offset); nodes.push(s); return s; };
    if (made) play(made.buffer, start, 0);
    const line = made ? new Line(start, from, made.shape, made.seconds, made.next) : new Line(start, from), last = play(item.buffer, start + line.seconds, line.next);
    const v = { deck, item, line, made, gain, shelf, dry, whole, sung, level, nodes, play, part: 'full', heard: new Set(), ended: false, stop: when => { v.over = when ?? 0; for (const s of nodes) try { s.stop(when); } catch { /* already stopped */ } } };
    last.onended = () => { v.ended = true; for (const n of [whole, sung, shelf, gain, dry]) n.disconnect(); };
    this.decks[deck].voice = v; this.dub(v); return v;
  }
  // Puts the singing found so far next to the song, on the same samples. It stays silent until a part is chosen.
  dub(v) {
    const { item, line, made, heard } = v; if (!item.vox || v.ended || v.over !== undefined) return;
    const sr = this.ctx.sampleRate, soon = Math.ceil((this.ctx.currentTime + .03) * sr), S = Math.round(line.start * sr), next = Math.round(line.next * sr), after = S + Math.round(line.seconds * sr);
    const add = (buffer, when, offset) => { if (when < soon) { offset += soon - when; when = soon; } if (offset < buffer.length) v.play(buffer, when / sr, offset / sr, v.sung); };
    if (made && !heard.has('made') && soon < after) { if (made.vox) { heard.add('made'); add(made.vox, S, 0); } else this.dubMade(item, made).then(ok => ok && this.dub(v), () => {}); }
    for (const [i, buffer] of item.vox) if (!heard.has(i)) { heard.add(i); const off = Math.max(0, next - i * PIECE); if (off < buffer.length) add(buffer, after + i * PIECE + off - next, off); }
  }
  // The speed-matched opening of the singing. Resolves to false when the singing there is not known yet.
  async dubMade(item, made) {
    if (made.vox) return true; const chs = gather(item, made.a, made.z); if (!chs) return false;
    const { out } = await (made.dubbing ??= follow(chs, this.ctx.sampleRate, made.cuts)), b = this.ctx.createBuffer(out.length, out[0].length, this.ctx.sampleRate);
    out.forEach((c, i) => b.copyToChannel(c, i)); made.vox = b; return true;
  }
  // Is the singing in place under a voice right now?
  dubbed(v) { return !v.made || v.heard.has('made') || this.ctx.currentTime > v.line.start + v.line.seconds; }
  // Switches a playing song between its versions without moving it
  part(v, name, when = this.ctx.currentTime, over = .06) {
    const [w, s] = PARTS[name], [w0, s0] = PARTS[v.part]; if (name === v.part) return; v.part = name;
    for (const [p, a, b] of [[v.whole.gain, w0, w], [v.sung.gain, s0, s]]) { p.cancelScheduledValues(when); if (over) { p.setValueAtTime(a, when); p.linearRampToValueAtTime(b, when + over); } else p.setValueAtTime(b, when); }
  }

  // Works out the clock times for bringing `item` in as voice `a` leaves at bar `exit`
  plan(a, item, { exit, bar, style, bars, max = .08 }) {
    const A = a.item.track, B = item.track, { line } = a, out = at(A, exit), land = line.clock(out), beat = (land - line.clock(at(A, exit - 4))) / 4;
    // k: how fast the next song must run for each unit of speed of the song that is playing, which may still be easing back itself
    let k = speed(1 / beat, 1 / B.bar) * beat / A.bar; const match = Math.abs(k * line.pace(land) - 1) <= max; if (!match) k = 1;
    const lead = style === 'cut' || style === 'echo' || !match ? 0 : Math.min(bars, exit) * beat, begin = land - lead;
    const want = at(B, bar) - (match ? k * (out - line.song(begin)) : 0), from = Math.max(0, want), start = lead ? line.clock(out - (at(B, bar) - from) / k) : land - (at(B, bar) - from);
    const hold = land - start + (style === 'hand' ? 32 * beat : style === 'echo' ? 2 * beat : 0), speeds = t => (match ? k * line.pace(style === 'echo' ? Math.min(t, land) : t) : 1), rate = speeds(land), glide = 12 * beat;
    const knots = [start, ...line.turns.filter(t => t > start && t < start + hold), start + hold].map(t => [t - start, speeds(t)]), steady = knots.every(q => Math.abs(q[1] - rate) < 1e-6);
    const shape = knots.some(q => Math.abs(q[1] - 1) > .0005) ? { rate: knots[0][1], hold, glide, ...(!steady && { knots: [...knots, [hold + glide, 1]] }) } : null;
    return { item, exit, bar, style: match || style === 'echo' ? style : 'cut', match, land, begin, start, from, rate, shape, beat, echo: [A.bar / line.pace(land) / 4, B.bar / rate / 4] };
  }
  async prepare(p) {
    if (!p.shape) return p;
    const { buffer } = p.item, sr = buffer.sampleRate, first = Math.round(p.from * sr), pad = Math.min(first, Math.ceil(sr * .02)), need = Math.ceil((travelled(p.shape.hold + p.shape.glide, p.shape) + .3) * sr);
    const chs = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, c) => buffer.getChannelData(c).slice(first - pad, first + need));
    const r = await stretch(chs, sr, pad, p.shape), made = this.ctx.createBuffer(r.out.length, r.out[0].length, sr);
    r.out.forEach((c, i) => made.copyToChannel(c, i));
    p.made = { buffer: made, shape: p.shape, seconds: r.seconds, next: (first - pad + r.next) / sr, cuts: r.cuts, a: first - pad, z: first + need };
    await this.dubMade(p.item, p.made); return p;
  }
  // Puts a prepared plan on the audio clock
  go(a, p) {
    const deck = a.deck === 'a' ? 'b' : 'a', b = this.voice(deck, p.item, p.start, p.from, p.made), { land, begin } = p, len = land - begin, t = Math.max(this.ctx.currentTime, Math.min(p.start, begin)), A = a.gain.gain, B = b.gain.gain, la = a.level, lb = b.level;
    this.from = a.deck; A.setValueAtTime(la, t);
    if (p.style === 'hand') { this.crossfade(0); return b; }
    if (!len) { B.setValueAtTime(0, t); B.setValueAtTime(0, land - .004); B.linearRampToValueAtTime(lb, land); A.setValueAtTime(la, land - .004); A.linearRampToValueAtTime(0, land + .004); if (p.style === 'echo') this.echo(a, land, ...p.echo); }
    else if (p.style === 'bass' || p.style === 'instrumental') {
      const mid = land - len / 2, ea = a.shelf.gain, eb = b.shelf.gain;
      // The singing goes first, over the beat before the new song comes in
      if (p.style === 'instrumental') { const from = Math.max(t, begin - p.beat / 4); this.part(a, 'instrumental', from, Math.max(.06, begin - from)); }
      B.setValueAtTime(0, t); B.setValueAtTime(0, begin); B.linearRampToValueAtTime(lb * .8, mid); B.linearRampToValueAtTime(lb, land);
      A.setValueAtTime(la, mid); A.linearRampToValueAtTime(0, land);
      eb.setValueAtTime(-30, t); eb.setValueAtTime(-30, mid - .02); eb.linearRampToValueAtTime(0, mid + .02); ea.setValueAtTime(0, mid - .02); ea.linearRampToValueAtTime(-30, mid + .02);
    } else if (p.style === 'filter') {
      // One moving split: the new song plays below it and the old song above it, so only one of them has the bass
      const { ctx } = this, [f0, f1] = SPLIT, filter = (v, type) => { const f = ctx.createBiquadFilter(), g = ctx.createGain(); f.type = type; f.Q.value = -3; f.frequency.setValueAtTime(f0, t); f.frequency.setValueAtTime(f0, begin); f.frequency.exponentialRampToValueAtTime(f1, land); g.gain.value = 0; v.gain.connect(f).connect(g).connect(this.decks[v.deck].low); return g.gain; };
      const wa = filter(a, 'highpass'), wb = filter(b, 'lowpass'), swap = (wet, dry, when, w) => { wet.setValueAtTime(1 - w, when); wet.linearRampToValueAtTime(w, when + .03); dry.setValueAtTime(w, when); dry.linearRampToValueAtTime(1 - w, when + .03); };
      swap(wa, a.dry.gain, begin, 1); b.dry.gain.setValueAtTime(0, t); wb.setValueAtTime(1, t); swap(wb, b.dry.gain, land, 0);
      B.setValueAtTime(0, t); B.setValueAtTime(0, begin); B.linearRampToValueAtTime(lb, begin + p.beat / 4); A.setValueAtTime(la, land - len / 4); A.linearRampToValueAtTime(0, land);
    } else { B.setValueAtTime(0, t); B.setValueCurveAtTime(curve(0, lb), begin, len); A.setValueCurveAtTime(curve(la, 0), begin, len); }
    a.stop(land + .1); return b;
  }
  // Repeats the last beat of a song after it stops, quieter each time and without its bass.
  // last: the length of that beat. beat: the length of a beat in the new song, so the repeats fall on its beats.
  echo(a, land, last, beat) {
    const { ctx } = this, send = ctx.createGain(), first = ctx.createDelay(2), thin = ctx.createBiquadFilter(), out = ctx.createGain(), end = land + 8 * beat, nodes = [send, first, thin, out];
    thin.type = 'highpass'; thin.frequency.value = 300; thin.Q.value = -3; first.delayTime.value = last;
    send.gain.value = 0; send.gain.setValueAtTime(0, Math.max(ctx.currentTime, land - last - .005)); send.gain.linearRampToValueAtTime(1, land - last + .005); send.gain.setValueAtTime(1, land - .01); send.gain.linearRampToValueAtTime(0, land);
    a.gain.connect(send).connect(first).connect(thin); out.connect(this.decks[a.deck].low);
    // Separate delays, because a loop would arrive about 3 ms later each time round in some browsers
    for (let k = 0; k < 8; k++) { const wait = ctx.createDelay(8 * beat), quiet = ctx.createGain(); wait.delayTime.value = k * beat; quiet.gain.value = .6 ** k; thin.connect(wait).connect(quiet).connect(out); nodes.push(wait, quiet); }
    out.gain.setValueAtTime(.75, Math.max(ctx.currentTime, land - last)); out.gain.setValueAtTime(.75, end - 2 * beat); out.gain.linearRampToValueAtTime(0, end);
    const clock = ctx.createConstantSource(), done = () => { this.echoes.delete(done); clock.onended = null; for (const n of nodes) n.disconnect(); }; this.echoes.add(done); clock.onended = done; clock.start(); clock.stop(end + .1);
  }
}
