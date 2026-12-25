// The sound of the DJ board: two decks that read decoded songs from any place at any speed.
// It runs in an AudioWorklet, so it has no imports. The same classes and sums run in tests and on the screen's side.
export const PIECE = 441000; // songs arrive in pieces this long, the same size as the pieces of singing from stems.js
const TAPS = 16, STEPS = 1024, MOST = 12; // MOST: the fastest a hand can spin a song
// Reads between samples with a windowed sinc. Step 0 is one exact sample, so a song at its own speed passes unchanged.
const SINC = (() => {
  const t = new Float32Array(TAPS * STEPS), i0 = x => { let s = 1, q = 1; for (let k = 1; k < 25; k++) { q *= (x / 2 / k) ** 2; s += q; } return s; };
  for (let p = 0; p < STEPS; p++) { let sum = 0; for (let j = 0; j < TAPS; j++) { const x = j - 7 - p / STEPS, w = Math.abs(x) < 8 ? i0(8 * Math.sqrt(1 - (x / 8) ** 2)) / i0(8) : 0; sum += t[p * TAPS + j] = (Math.abs(x) < 1e-9 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x)) * w; } for (let j = 0; j < TAPS; j++) t[p * TAPS + j] /= sum; }
  for (let j = 0; j < TAPS; j++) t[j] = j === 7 ? 1 : 0; return t;
})();

// The speed a deck needs to match another, allowing for half and double time. Bars are the lengths of one bar.
export function matched(rate, barA, barB) { let r = rate * barB / barA; while (r > 1.42) r /= 2; while (r < .71) r *= 2; return r; }
// The place nearest to `want` where deck `d` is in time with deck `o`: beats on beats and bars on bars.
// d and o are { pos, rate, start, bar, trim }. trim is how far the DJ nudged a deck to correct it.
export function inTime(d, o, want) {
  const each = Math.round(4 * (d.rate / d.bar) / (o.rate / o.bar)) / 4, off = each * (o.pos - o.start - o.trim) / o.bar - (want - d.start - d.trim) / d.bar;
  const p = want + (off - Math.round(off)) * d.bar; return p < 0 ? p + d.bar : p;
}
// A loop of some beats that starts on the beat nearest to a place
export function loopAt(pos, start, bar, beats) { const beat = bar / 4, a = Math.max(0, start + Math.round((pos - start) / beat) * beat); return { a, z: a + beats * beat }; }
export const wrap = (pos, { a, z }) => (pos < z ? pos : a + (pos - a) % (z - a));

export class Deck {
  constructor(sr) {
    Object.assign(this, { sr, id: 0, len: 0, bar: sr * 2, start: 0, level: 1, song: [[], []], sung: [[], []], pos: 0, rate: 1, base: 1, bend: 0, lean: 0, v: 0, trim: 0, playing: false, held: false, grip: 0, loop: null, sync: false, g: 0, dg: 0, amp: 1,
      whole: 1, voice: 0, toWhole: 1, toVoice: 0, dry: false, echo: false, send: 0, tail: 0, at: 0, delay: sr / 2, el: 0, er: 0, filter: false, mix: 0, f: 20, s: new Float64Array(4), l: 0, r: 0 });
    this.ghosts = Array.from({ length: 4 }, () => ({ pos: 0, v: 0, g: 0, dg: 0 })); this.ring = [new Float32Array(Math.ceil(sr * 2.5)), new Float32Array(Math.ceil(sr * 2.5))];
    this.smooth = 1 - Math.exp(-1 / (sr * .012)); this.hand = 1 - Math.exp(-1 / (sr * .004)); this.step = 1 / (sr * .05);
  }
  load({ id, len, bar, start, level, pos = 0, rate = 1 }) { Object.assign(this, { id, len, bar, start, level, pos, rate, base: rate, v: 0, trim: 0, playing: false, held: false, loop: null, bend: 0, lean: 0, g: 0, dg: 0, song: [[], []], sung: [[], []] }); for (const q of this.ghosts) q.g = 0; }
  piece({ id, sung, i, chs }) { if (id !== this.id) return; const to = sung ? this.sung : this.song; to[0][i] = chs[0]; to[1][i] = chs[1] ?? chs[0]; }
  // The sound now being heard fades away from where it is, so nothing ever stops or jumps with a click
  leave(n) { if (this.g <= 0 || !this.v) return; const q = this.ghosts.reduce((a, b) => (b.g < a.g ? b : a)); q.pos = this.pos; q.v = this.v; q.g = this.g * this.amp; q.dg = q.g / n; }
  enter(n) { this.g = 0; this.dg = 1 / n; this.amp = 1; }
  jump(pos, n = 200) { if (this.playing || this.held) { this.leave(n); this.enter(n); } this.pos = this.grip = Math.max(0, Math.min(this.len - 1, pos)); }
  play(on, n = 200) { if (on === this.playing) return; if (on && this.pos >= this.len - 1) return; if (!on) { if (!this.held) { this.leave(n); this.g = 0; this.v = 0; } this.playing = false; } else { this.playing = true; this.base = this.rate; if (!this.held) { this.lean = 0; this.v = this.rate; this.enter(n); } } }
  grab() { if (this.held) return; this.held = true; this.grip = this.pos; if (!this.playing) { this.v = 0; this.amp = 0; this.g = 1; this.dg = 0; } }
  drop() { if (!this.held) return; this.held = false; if (!this.playing) { this.leave(200); this.g = 0; this.v = 0; } else { this.base = this.rate; this.lean = 0; this.back = this.v; } }
  get beat() { return this.bar / 4; }

  read(p, whole, voice) {
    if (p < 0 || p >= this.len) return;
    let i = Math.floor(p), k = Math.round((p - i) * STEPS); if (k === STEPS) { k = 0; i++; } const c = (i / PIECE) | 0, o = i - c * PIECE;
    for (let n = 0; n < 2; n++) {
      const [w, x] = n ? [voice, this.sung] : [whole, this.song]; if (!w) continue; const a = x[0][c], b = x[1][c]; if (!a) continue;
      if (!k) { this.l += w * a[o]; this.r += w * b[o]; continue; }
      let l = 0, r = 0; const t = k * TAPS;
      if (o >= 7 && o + 8 < a.length) for (let j = 0, q = o - 7; j < TAPS; j++, q++) { const s = SINC[t + j]; l += a[q] * s; r += b[q] * s; }
      else for (let j = 0; j < TAPS; j++) { const q = i - 7 + j, d = (q / PIECE) | 0, e = q - d * PIECE, u = q < 0 ? undefined : x[0][d]; if (u && e < u.length) { l += u[e] * SINC[t + j]; r += x[1][d][e] * SINC[t + j]; } }
      this.l += w * l; this.r += w * r;
    }
  }
  render(L, R, from, to) {
    const { sr, ring } = this, size = ring[0].length;
    // Singing that is not known yet cannot be taken away, so the full song plays until it is
    const need = this.toVoice !== 0, ahead = Math.min(this.len - 1, Math.max(0, this.pos + this.v * sr * .06)); this.dry = need && !(this.sung[0][(ahead / PIECE) | 0] && this.sung[0][(Math.max(0, this.pos) / PIECE) | 0]);
    const tw = this.dry ? 1 : this.toWhole, tv = this.dry ? 0 : this.toVoice, move = (x, y) => (Math.abs(y - x) <= this.step ? y : x + Math.sign(y - x) * this.step);
    const sweep = Math.exp(Math.log(this.filter ? 900 / 20 : 20 / 900) / (sr * .35)), target = Math.min(size - 2, this.beat / Math.max(.25, this.base)); let G = 0;
    for (let n = from; n < to; n++) {
      this.whole = move(this.whole, tw); this.voice = move(this.voice, tv); this.l = this.r = 0;
      if (this.playing || this.held) {
        if (!this.held && this.loop && this.pos >= this.loop.z) { this.leave(200); this.pos = wrap(this.pos, this.loop); this.enter(200); }
        if (this.held) { const want = Math.max(-MOST, Math.min(MOST, (this.grip - this.pos) / (sr * .012))); this.v += (want - this.v) * this.hand; this.amp += (Math.min(1, Math.abs(this.v) * 12) - this.amp) * .01; }
        else {
          this.base += (this.rate - this.base) * this.smooth; if (Math.abs(this.rate - this.base) < 1e-9) this.base = this.rate;
          this.lean += (this.bend - this.lean) * this.smooth; if (Math.abs(this.bend - this.lean) < 1e-7) this.lean = this.bend;
          this.v = this.base * (1 + this.lean); this.trim += this.base * this.lean; if (this.amp < 1) this.amp = Math.min(1, this.amp + .005);
          if (this.back !== undefined) { this.back += (this.v - this.back) * this.smooth / 2; if (Math.abs(this.back - this.v) < 1e-4) this.back = undefined; else this.v = this.back; }
        }
        if (this.g < 1) this.g = this.dg ? Math.min(1, this.g + this.dg) : this.g;
        const g = this.g * this.amp; if (g > 1e-6) { this.read(this.pos, this.whole * g, this.voice * g); }
        this.pos += this.v;
        if (this.held) this.pos = Math.max(0, Math.min(this.len - 1, this.pos));
        else if (this.pos >= this.len) { this.playing = false; this.pos = this.len - 1; this.g = 0; this.v = 0; this.ended = true; }
      }
      for (const q of this.ghosts) if (q.g > 0) { this.read(q.pos, this.whole * q.g, this.voice * q.g); q.pos += q.v; q.g -= q.dg; }
      let l = this.l, r = this.r;
      if (this.filter || this.mix > 0) { // a high-pass that closes from the bass up
        this.mix = move(this.mix, this.filter || this.f > 25 ? 1 : 0); this.f = Math.max(20, Math.min(900, this.f * sweep)); if (!G || !(n & 15)) G = Math.tan(Math.PI * this.f / sr);
        const s = this.s, K = 1.1, D = 1 / (1 + G * (G + K));
        for (let c = 0; c < 2; c++) { const x = c ? r : l, i = c * 2, hp = (x - (K + G) * s[i] - s[i + 1]) * D, bp = G * hp + s[i], lp = G * bp + s[i + 1]; s[i] = 2 * bp - s[i]; s[i + 1] = 2 * lp - s[i + 1]; const y = x + (hp - x) * this.mix; if (c) r = y; else l = y; }
        if (!this.mix) s.fill(0);
      }
      if (this.echo || this.tail > 0) { // repeats on the beat, quieter each time and without bass
        if (!this.tail) { ring[0].fill(0); ring[1].fill(0); this.el = this.er = 0; this.delay = target; }
        this.tail = this.echo ? sr * 8 : this.tail - 1; this.send = move(this.send, this.echo ? 1 : 0); this.delay += (target - this.delay) * .0005; if (Math.abs(target - this.delay) < .01) this.delay = target;
        const p = this.at - this.delay + size, i = Math.floor(p), k = p - i, a = i % size, b = (i + 1) % size, x = ring[0][a] * (1 - k) + ring[0][b] * k, y = ring[1][a] * (1 - k) + ring[1][b] * k;
        this.el += (x - this.el) * .04; this.er += (y - this.er) * .04; const wl = x - this.el, wr = y - this.er;
        ring[0][this.at] = l * this.send + wl * .6; ring[1][this.at] = r * this.send + wr * .6; this.at = (this.at + 1) % size; l += wl * .65; r += wr * .65;
      }
      L[n] = l * this.level; R[n] = r * this.level;
    }
  }
}

// Both decks on one clock, so matching them is exact to the sample
export class Pair {
  constructor(sr) { this.decks = [new Deck(sr), new Deck(sr)]; this.queue = []; this.now = 0; }
  get linked() { return this.decks.some(d => d.sync); }
  // A synced deck keeps the speed of the other
  follow() { const i = this.decks.findIndex(d => d.sync); if (i < 0) return; const d = this.decks[i], o = this.decks[1 - i]; if (d.len && o.len) d.rate = matched(o.rate, o.bar, d.bar); }
  place(i, want) { const d = this.decks[i], o = this.decks[1 - i]; return this.linked && o.playing && !o.held && d.len && o.len ? inTime(d, o, want) : want; }
  post(m) { if (m.at > this.now) { this.queue.push(m); this.queue.sort((a, b) => a.at - b.at); } else this.apply(m); }
  apply(m) {
    const i = m.d, d = this.decks[i], o = this.decks[1 - i];
    switch (m.do) {
      case 'load': d.load(m); this.follow(); d.base = d.rate; break;
      case 'piece': d.piece(m); break;
      case 'play': {
        if (m.on === d.playing) break; const late = m.at === undefined ? 0 : Math.max(0, this.now - m.at);
        if (m.on) { if (m.pos !== undefined) d.pos = m.pos; if (m.free) d.pos += late * d.rate; else d.pos = Math.min(d.len - 1, this.place(i, d.pos)); }
        d.play(m.on, m.fade); break;
      }
      case 'jump': { if (d.loop && (m.pos < d.loop.a || m.pos >= d.loop.z)) d.loop = null; d.jump(d.playing ? this.place(i, m.pos) : m.pos, m.fade); if (d.playing) { d.base = d.rate; d.back = undefined; } break; }
      case 'rate': d.sync = false; d.rate = m.rate; this.follow(); break;
      case 'sync': {
        d.sync = m.on; if (!m.on) break; o.sync = false; this.follow(); if (m.soft) break; d.trim = 0; o.trim = 0;
        if (d.playing && !d.held) { d.jump(this.place(i, d.pos)); d.base = d.rate; d.back = undefined; if (o.playing) o.base = o.rate; } break;
      }
      case 'loop': {
        const was = d.loop; if (!m.beats) { d.loop = null; if (was && (was.z - was.a) / d.bar % 1 > 1e-6 && d.playing && !d.held && this.linked && o.playing) d.jump(this.place(i, d.pos)); break; }
        d.loop = was ? { a: was.a, z: was.a + m.beats * d.beat } : loopAt(d.pos, d.start + d.trim, d.bar, m.beats); if (d.loop.z > d.len) { d.loop = was; break; }
        if (d.pos >= d.loop.z) d.jump(wrap(d.pos, d.loop)); break;
      }
      case 'bend': d.bend = m.by; break;
      case 'move': if (!d.playing) d.jump(d.pos + m.by); break;
      case 'grab': d.grab(); break;
      case 'drag': if (d.held) d.grip = Math.max(0, Math.min(d.len - 1, d.grip + m.by)); break;
      case 'drop': { const was = d.held; d.drop(); if (d.loop && d.pos >= d.loop.z) d.pos = wrap(d.pos, d.loop); if (was && d.playing && this.linked && o.playing && !o.held) { d.jump(this.place(i, d.pos)); d.back = undefined; } break; }
      case 'parts': d.toWhole = m.whole; d.toVoice = m.voice; break;
      case 'echo': d.echo = m.on; break;
      case 'filter': d.filter = m.on; break;
      case 'cancel': this.queue = this.queue.filter(q => q.tag !== m.tag); break;
    }
  }
  render(outs, n) {
    let from = 0; const end = this.now + n, first = this.now;
    while (from < n) {
      while (this.queue.length && this.queue[0].at <= this.now) { this.apply(this.queue.shift()); this.told = true; }
      const to = this.queue.length && this.queue[0].at < end ? Math.max(from + 1, Math.ceil(this.queue[0].at - first)) : n;
      this.decks.forEach((d, i) => d.render(outs[i][0], outs[i][1], from, to)); from = to; this.now = first + to;
    }
  }
  report() { return { frame: this.now, decks: this.decks.map(d => { const ended = d.ended; d.ended = false; return { id: d.id, pos: d.pos, v: d.held ? 0 : d.playing ? d.base : 0, rate: d.rate, playing: d.playing, held: d.held, loop: d.loop && { ...d.loop }, dry: d.dry, sync: d.sync, trim: d.trim, ended }; }) }; }
}

if (globalThis.registerProcessor) registerProcessor('board', class extends AudioWorkletProcessor {
  constructor() { super(); this.pair = new Pair(sampleRate); this.last = 0; this.port.onmessage = ({ data }) => { this.pair.now = currentFrame; for (const m of data) { this.pair.post(m); if (m.do !== 'piece') this.pair.told = true; } }; }
  process(_, outs) {
    const p = this.pair; p.now = currentFrame; p.render(outs, outs[0][0].length);
    if (p.told || p.now - this.last > 1700) { p.told = false; this.last = p.now; this.port.postMessage(p.report()); } return true;
  }
});
