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
