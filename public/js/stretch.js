// Changes speed without changing pitch, by overlapping short slices at their best-matching offset (WSOLA).
// The speed holds at `rate` for `hold` seconds, then glides back to normal over `glide` seconds.
export function travelled(u, { rate, hold, glide }) {
  if (u <= hold) return u * rate;
  const v = Math.min(u - hold, glide), rest = Math.max(0, u - hold - glide);
  return hold * rate + rate * v + (glide ? (1 - rate) * v * v / (2 * glide) : 0) + rest;
}

// chs: one Float32Array per channel. from: first sample to play. Returns the new sound and the sample to carry on from.
export function stretch(chs, sr, from, shape) {
  const W = Math.round(sr * .08) & ~1, H = W / 2, M = Math.round(sr * .01), K = Math.ceil((shape.hold + shape.glide) * sr / H), n = K * H;
  const out = chs.map(() => new Float32Array(n)), x = chs[0], y = chs[1] || x, win = new Float32Array(W).map((_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / W));
  const match = (want, ref) => {
    const like = (d, step) => { let v = 0, q = 1e-9; for (let i = 0; i < W; i += step) { const j = want + d + i, k = ref + i, p = (x[j] || 0) + (y[j] || 0); v += p * ((x[k] || 0) + (y[k] || 0)); q += p * p; } return v / Math.sqrt(q); };
    let b = [-1e9, 0]; for (let d = -M; d <= M; d += 6) { const v = like(d, 8); if (v > b[0]) b = [v, d]; }
    const c = b[1]; b = [-1e9, 0]; for (let d = c - 6; d <= c + 6; d++) { const v = like(d, 4); if (v > b[0]) b = [v, d]; }
    return want + b[1];
  };
  let pos = from;
  for (let k = 0; k < K; k++) {
    if (k) pos = match(from + Math.round(travelled(k * H / sr, shape) * sr), pos + H);
    for (let c = 0; c < out.length; c++) for (let i = 0, o = k * H; i < W && o + i < n; i++) out[c][o + i] += (chs[c][pos + i] || 0) * (k || i >= H ? win[i] : 1);
  }
  return { out, next: pos + H, seconds: n / sr };
}
