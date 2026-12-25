// Changes speed without changing pitch, by overlapping short slices at their best-matching offset (WSOLA).
// The speed holds at `rate` for `hold` seconds, then glides back to normal over `glide` seconds.
// `knots`, when given, is a list of [seconds, speed] to pass through instead, so a song can follow another that is still changing speed.
export function travelled(u, { rate, hold, glide, knots }) {
  if (knots) {
    let d = 0;
    for (let i = 0; i + 1 < knots.length && u > knots[i][0]; i++) { const [a, p] = knots[i], [b, q] = knots[i + 1], v = Math.min(u, b) - a; d += p * v + (b > a ? (q - p) * v * v / (2 * (b - a)) : 0); }
    return d + Math.max(0, u - knots.at(-1)[0]);
  }
  if (u <= hold) return u * rate;
  const v = Math.min(u - hold, glide), rest = Math.max(0, u - hold - glide);
  return hold * rate + rate * v + (glide ? (1 - rate) * v * v / (2 * glide) : 0) + rest;
}
// The speed at a moment
export function pace(u, { rate, hold, glide, knots }) {
  const k = knots ?? [[0, rate], [hold, rate], [hold + glide, 1]]; if (u <= k[0][0]) return k[0][1];
  for (let i = 0; i + 1 < k.length; i++) if (u <= k[i + 1][0]) { const [a, p] = k[i], [b, q] = k[i + 1]; return b > a ? p + (q - p) * (u - a) / (b - a) : q; }
  return 1;
}

// chs: one Float32Array per channel. from: first sample to play. Returns the new sound, the sample to carry on from, and where each slice came from.
export function stretch(chs, sr, from, shape) {
  const W = Math.round(sr * .08) & ~1, H = W / 2, M = Math.round(sr * .01), K = Math.ceil((shape.hold + shape.glide) * sr / H), n = K * H;
  const out = chs.map(() => new Float32Array(n)), x = chs[0], y = chs[1] || x, win = new Float32Array(W).map((_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / W));
  const match = (want, ref) => {
    // Offsets close to the wanted place win ties, which keeps the beat steady
    let own = 1e-9; for (let i = 0; i < W; i += 4) own += ((x[ref + i] || 0) + (y[ref + i] || 0)) ** 2;
    const like = (d, step) => { let v = 0, q = 1e-9; for (let i = 0; i < W; i += step) { const j = want + d + i, k = ref + i, p = (x[j] || 0) + (y[j] || 0); v += p * ((x[k] || 0) + (y[k] || 0)); q += p * p; } return v / Math.sqrt(q * own * 4 / step) - .15 * (d / M) ** 2; };
    let b = [-1e9, 0]; for (let d = -M; d <= M; d += 6) { const v = like(d, 8); if (v > b[0]) b = [v, d]; }
    const c = b[1]; b = [-1e9, 0]; for (let d = c - 6; d <= c + 6; d++) { const v = like(d, 4); if (v > b[0]) b = [v, d]; }
    return want + b[1];
  };
  let pos = from; const cuts = new Int32Array(K);
  for (let k = 0; k < K; k++) {
    if (k) pos = match(from + Math.round(travelled(k * H / sr, shape) * sr), pos + H);
    cuts[k] = pos;
  }
  lay(chs, out, cuts, W, win); return { out, next: pos + H, seconds: n / sr, cuts };
}
function lay(chs, out, cuts, W, win) { const H = W / 2, n = out[0].length; cuts.forEach((pos, k) => { for (let c = 0; c < out.length; c++) for (let i = 0, o = k * H; i < W && o + i < n; i++) out[c][o + i] += (chs[c][pos + i] || 0) * (k || i >= H ? win[i] : 1); }); }
// Stretches another version of the same song with the same slices, so the two stay sample for sample together
export function follow(chs, sr, cuts) {
  const W = Math.round(sr * .08) & ~1, out = chs.map(() => new Float32Array(cuts.length * W / 2));
  lay(chs, out, cuts, W, new Float32Array(W).map((_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / W))); return { out };
}
