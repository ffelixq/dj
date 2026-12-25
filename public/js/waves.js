// Draws the two moving waveforms on one shared clock, so matching beats line up across both decks.
import { at } from './analyse.js';
import { FONT, tint } from './theme.js';
const RATE = 150, made = new WeakMap();
export function peaks(buffer) {
  if (made.has(buffer)) return made.get(buffer);
  const x = buffer.getChannelData(0), step = buffer.sampleRate / RATE, p = new Float32Array(Math.ceil(x.length / step));
  for (let i = 0; i < p.length; i++) { let m = 0; for (let j = Math.floor(i * step), e = Math.min(x.length, j + step); j < e; j += 3) m = Math.max(m, Math.abs(x[j])); p[i] = m; }
  made.set(buffer, p); return p;
}
export function fit(c) { const d = Math.min(2, devicePixelRatio || 1), w = c.clientWidth, h = c.clientHeight; if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d); } const g = c.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h); return { g, w, h }; }

// view = { item, line, mix: [begin, land] }, up: beats grow away from the seam between the decks
export function moving(c, view, clock, up) {
  const { g, w, h } = fit(c); if (!view) return;
  const { item, line, mix } = view, pps = w < 600 ? 55 : 80, mid = w * .3, t = item.track, p = peaks(item.buffer), when = x => clock + (x - mid) / pps;
  if (mix) { const a = mid + (mix[0] - clock) * pps, b = mid + (mix[1] - clock) * pps; g.fillStyle = tint('zone'); g.fillRect(a, 0, Math.max(2, b - a), h); }
  g.fillStyle = tint('text');
  const top = 1 / Math.max(.2, t.loud * 3.2);
  for (let x = 0; x < w; x += 3) { const s = line.song(when(x)); if (s < 0 || s > item.buffer.duration) continue; const v = Math.min(1, (p[Math.floor(s * RATE)] || 0) * top) * (h - 16); g.globalAlpha = x < mid ? .55 : 1; g.fillRect(x, up ? h - v : 0, 2, v); }
  g.globalAlpha = 1;
  const beat = t.bar / 4, first = Math.max(0, Math.floor((line.song(when(0)) - t.start) / beat)), last = Math.min(t.n * 4, Math.ceil((line.song(when(w)) - t.start) / beat));
  for (let i = first; i <= last; i++) { const x = mid + (line.clock(t.start + i * beat) - clock) * pps, bar = i % 4 === 0; g.fillStyle = tint('ground'); g.fillRect(x - .5, up ? 0 : h - (bar ? 14 : 6), bar ? 2 : 1, bar ? 14 : 6); if (bar) { g.fillStyle = tint('text'); g.font = `700 12px ${FONT}`; g.textAlign = 'left'; g.fillText(i / 4 + 1, x + 5, up ? 11 : h - 3); } }
  g.fillStyle = tint('ground'); g.fillRect(mid - 2, 0, 4, h); g.fillStyle = tint('text'); g.fillRect(mid - 1, 0, 2, h);
}
// The whole song at a glance, with marks for the exit or the cuts
export function whole(c, item, { place, marks = [], range }) {
  const { g, w, h } = fit(c); if (!item) return; const t = item.track, D = item.buffer?.duration ?? item.song.seconds, X = s => s / D * w;
  if (range) { g.fillStyle = tint('row'); g.fillRect(X(at(t, range[0])), 0, X(at(t, range[1])) - X(at(t, range[0])), h); }
  g.fillStyle = tint('text'); t.wave.forEach((v, i) => { const y = Math.max(1, v * (h - 14)); g.globalAlpha = place !== undefined && i / 400 * D < place ? .45 : 1; g.fillRect(i * w / 400, h - y, Math.max(1, w / 400 - .8), y); }); g.globalAlpha = 1;
  g.font = `700 12px ${FONT}`; for (const m of marks) { const x = X(at(t, m.bar)); g.fillStyle = tint('text'); g.fillRect(x - 1, 0, m.on ? 3 : 1.5, h); const right = x > w - 60; g.textAlign = right ? 'right' : 'left'; g.fillText(m.name, x + (right ? -5 : 5), 11); }
  if (place !== undefined) { g.fillStyle = tint('ground'); g.fillRect(X(place) - 2, 0, 4, h); g.fillStyle = tint('text'); g.fillRect(X(place) - 1, 0, 2, h); }
}

// ---- The Mix screen: one song running into the next ----

// How loud each song really is during a mix: [playing, next], from 0 to 1. u runs from 0 at the start of the mix to 1 at its end, and x is the crossfader.
export function levels(style, u, x = 0) {
  if (style === 'hand') return u < 0 ? [1, 0] : [Math.cos(x * Math.PI / 2), Math.sin(x * Math.PI / 2)];
  if (u >= 1) return [0, 1]; if (u < 0 || style === 'cut' || style === 'echo') return [1, 0];
  if (style === 'fade') return [Math.cos(u * Math.PI / 2), Math.sin(u * Math.PI / 2)];
  // The sweep's split moves evenly through the octaves, so each song's share of them is close to what is heard
  if (style === 'filter') return [Math.sqrt(1 - u) * Math.min(1, 4 - 4 * u), Math.sqrt(u)];
  return [Math.min(1, 2 - 2 * u), u < .5 ? 1.6 * u : .8 + .4 * (u - .5)]; // bass swap and instrumental blend
}

// The time on screen. The mix always starts at the same place on the right and the playhead moves towards it.
// While the mix is far away more time is shown. Each time half of that has passed, the picture moves in closer.
const ZONE = .52, EDGE = .04;
export function scale(w, wait, lead) { const best = w * .16 / Math.min(14, Math.max(6.5, lead || 7)), room = (ZONE - EDGE) * w; let pps = best; while (wait * pps > room) pps /= 2; return pps; }

const calm = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
export class Flow {
  constructor(canvas) { this.c = canvas; }
  // s = { clock, a, b, begin, land, end, style, beat, echo, x, free }. a and b are { item, line, level }. Without b, the song's own continuation shows in a quiet colour.
  draw(s) {
    const { g, w, h } = fit(this.c); if (!w) return; const { clock, a, b, begin, land, end, style } = s;
    let pps = scale(w, begin - clock, land - begin), head = ZONE * w - (begin - clock) * pps; if (head > .9 * w) head = .9 * w; // a long mix by hand
    const key = `${a.item.song.id} ${Math.round(begin * 4)} ${pps}`, now = performance.now();
    if (key !== this.key) { this.from = this.key && w === this.w && !calm?.matches ? { pps: this.pps, head: this.head } : null; this.since = now; this.key = key; this.w = w; }
    if (this.from) { const u = Math.min(1, (now - this.since) / 900), e = 1 - (1 - u) ** 4; if (u >= 1) this.from = null; else { pps = Math.exp(Math.log(this.from.pps) * (1 - e) + Math.log(pps) * e); head = this.from.head * (1 - e) + head * e; } }
    this.pps = pps; this.head = head;
    const X = t => head + (t - clock) * pps, step = w < 600 ? 6 : 8, n = Math.ceil(w / step), left = clock - head / pps, zone = [X(begin), Math.max(X(end), X(begin) + 6)];
    g.fillStyle = tint('zone'); g.fillRect(zone[0], 0, zone[1] - zone[0], h);
    // Bar heights only change when the picture does, so most frames just move the playhead
    const mark = [w, h, pps.toFixed(3), (left * 20).toFixed(0), a.item.song.id, b?.item.song.id, b?.line.start.toFixed(2), a.level, b?.level, begin.toFixed(2), land.toFixed(2), style, s.x].join();
    if (mark !== this.mark) {
      this.mark = mark; const A = this.A = new Float32Array(n), B = this.B = new Float32Array(n), C = this.C = new Float32Array(n), pa = peaks(a.item.buffer), pb = b && peaks(b.item.buffer), all = (p, v) => Float32Array.from({ length: n }, (_, i) => height(p, v, left + i * step / pps, left + (i + 1) * step / pps)), rawA = all(pa, a), rawB = b && all(pb, b);
      const most = Math.max(.4, ...rawA, ...rawB ?? []); crisp(rawA, most); if (rawB) crisp(rawB, most);
      for (let i = 0; i < n; i++) {
        const t0 = left + i * step / pps, t1 = t0 + step / pps, t = (t0 + t1) / 2, u = t >= land ? 1 : t < begin ? -1 : (t - begin) / (land - begin), [la, lb] = b ? levels(style, u, s.x) : [t < land ? 1 : 0, 0];
        if (t0 >= a.line.start || a.line.from > 0) { const v = rawA[i]; A[i] = v * la; if (!b && t >= land) C[i] = v; }
        if (b && t1 > b.line.start) B[i] = rawB[i] * lb;
        // An echo repeats the last beat of the old song, quieter each time
        if (b && style === 'echo' && t >= land && t < land + 8 * s.echo[1]) { const k = Math.floor((t - land) / s.echo[1]), into = (t - land) % s.echo[1]; if (into < s.echo[0]) A[i] = Math.max(A[i], height(pa, a, land - s.echo[0] + into, land - s.echo[0] + into + step / pps) / most * .75 * .6 ** k); }
      }
    }
    const wide = step * .58, room = h - 44, mid = h / 2, bars = (v, colour, all) => { g.fillStyle = tint(colour); for (let i = 0; i < n; i++) { if (!v[i]) continue; const x = i * step, y = Math.max(3, v[i] * room); g.globalAlpha = all * (x + step / 2 < head ? .5 : 1); g.fillRect(x + (step - wide) / 2, mid - y / 2, wide, y); } g.globalAlpha = 1; };
    bars(this.C, 'line', 1); bars(this.A, 'now', 1); g.globalCompositeOperation = 'lighter'; bars(this.B, 'next', 1); g.globalCompositeOperation = 'source-over';
    // The beats of both songs in the mix, the playing song on top and the next one below. When they line up, the mix fits.
    if (b && style !== 'cut' && style !== 'echo') for (const [v, colour, top] of [[a, 'now', true], [b, 'next', false]]) {
      const t = v.item.track, beat = t.bar / 4, every = beat * pps < 7 ? 4 : 1; g.fillStyle = tint(colour); if (t.bar * pps < 7) continue;
      const lo = Math.ceil((v.line.song(begin) - t.start) / beat - .1), hi = Math.floor((v.line.song(end) - t.start) / beat + .1);
      for (let i = Math.ceil(lo / every) * every; i <= hi; i += every) { const x = X(v.line.clock(t.start + i * beat)), y = i % 4 ? 6 : 13; g.fillRect(x - 1, top ? 0 : h - y, 2, y); }
    }
    g.fillStyle = tint('text'); g.fillRect(head - 1.5, 0, 3, h);
  }
}
// How loud the sound between two moments is, as it will come out of the speakers
function height(p, { item, line, level }, t0, t1) {
  const i0 = Math.floor(line.song(t0) * RATE), i1 = Math.max(i0 + 1, Math.ceil(line.song(t1) * RATE)); if (i1 <= 0 || i0 >= p.length) return 0;
  let top = 0, sum = 0, n = 0; for (let i = Math.max(0, i0), e = Math.min(p.length, i1); i < e; i++) { top = Math.max(top, p[i]); sum += p[i]; n++; }
  return n ? (.45 * top + .55 * sum / n) * level : 0;
}
// Makes bars fill the height, and makes the difference between neighbours easier to see, so a loud part is not one flat block
function crisp(v, most) {
  const was = v.map(x => x / most); for (let i = 0; i < v.length; i++) { let sum = 0, n = 0; for (let j = Math.max(0, i - 4); j <= Math.min(v.length - 1, i + 4); j++) { sum += was[j]; n++; } v[i] = was[i] ? Math.min(1, Math.max(.03, (was[i] * .88 + 1.4 * (was[i] - sum / n)) ** 1.25 || 0)) : 0; }
}

// The whole song in thin bars, with one stretch of it lit. line: a place marked in white, as a handle.
export function strip(c, track, seconds, { colour = 'next', lit, line, step = 5, dim = 'dim' }) {
  const { g, w, h } = fit(c); if (!w) return; const n = Math.floor(w / step), { wave } = track, most = Math.max(...wave) || 1, X = s => s / seconds * w;
  for (let i = 0; i < n; i++) { let v = 0; for (let j = Math.floor(i * wave.length / n), e = Math.max(j + 1, Math.floor((i + 1) * wave.length / n)); j < e; j++) v = Math.max(v, wave[j]); const s = (i + .5) / n * seconds, y = Math.max(2, (v / most) ** 1.6 * (h - 4)); g.fillStyle = tint(lit && s >= lit[0] && s < lit[1] ? colour : dim); g.fillRect(i * step + step * .2, (h - y) / 2, step * .6, y); }
  if (line !== undefined) { const x = Math.min(w - 8, Math.max(8, X(line))); g.fillStyle = tint('text'); g.fillRect(x - 1.5, 0, 3, h); g.beginPath(); g.arc(x, h / 2, 8, 0, 7); g.fill(); }
}

// Before anything plays: the opening song, or without music a small drawing of one song running into another
export function still(c, track) {
  if (track) return strip(c, track, track.wave.length, { colour: 'now', lit: [0, 1e9], step: c.clientWidth < 600 ? 6 : 8 });
  const { g, w, h } = fit(c), step = w < 600 ? 6 : 8, n = Math.ceil(w / step); g.globalCompositeOperation = 'lighter';
  for (const [colour, side] of [['now', 0], ['next', 1]]) { g.fillStyle = tint(colour); for (let i = 0; i < n; i++) { const u = i / n, k = Math.min(1, Math.max(0, (u - .4) / .2)), v = (.3 + .7 * Math.abs(Math.sin(i * 1.7 + side * 2) * .55 + Math.sin(i * .31 + side) * .45)) * (.55 + .35 * Math.sin(u * 9 + side)) * (side ? k : 1 - k); if (v > .02) g.fillRect(i * step + step * .2, (h - v * h * .8) / 2, step * .6, v * h * .8); } }
  g.globalCompositeOperation = 'source-over';
}
