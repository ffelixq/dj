// Splits a stretch of sound into its singing and everything else. Pure maths around a trained model, which is passed in.
export const N = 4096, HOP = 1024, FRAMES = 512, BINS = 1024, SIZE = N + HOP * (FRAMES - 1); // samples the model looks at in one go
const co = new Float64Array(N / 2).map((_, i) => Math.cos(2 * Math.PI * i / N)), si = new Float64Array(N / 2).map((_, i) => -Math.sin(2 * Math.PI * i / N));
const rev = new Uint16Array(N).map((_, i) => { let r = 0; for (let b = 0; b < 12; b++) if (i >> b & 1) r |= 1 << (11 - b); return r; });
const win = new Float64Array(N).map((_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / N));

// In place. The input must already be in bit-reversed order.
function fft(re, im) {
  for (let s = 2; s <= N; s *= 2) { const h = s / 2, k = N / s; for (let i = 0; i < N; i += s) for (let j = 0; j < h; j++) { const c = co[j * k], d = si[j * k], p = i + j, q = p + h, a = re[q] * c - im[q] * d, b = im[q] * c + re[q] * d; re[q] = re[p] - a; im[q] = im[p] - b; re[p] += a; im[p] += b; } }
}

// l and r hold SIZE samples each. model(spectrum) resolves to [singing, backing], both the size of the spectrum.
// Resolves to the singing in both channels. Taking it away from the song leaves the instrumental.
export async function singing(l, r, model) {
  const re = new Float64Array(N), im = new Float64Array(N), keepRe = new Float32Array(FRAMES * N), keepIm = new Float32Array(FRAMES * N), spec = new Float32Array(2 * FRAMES * BINS);
  for (let f = 0; f < FRAMES; f++) { // both channels share one transform
    for (let i = 0; i < N; i++) { re[rev[i]] = l[f * HOP + i] * win[i]; im[rev[i]] = r[f * HOP + i] * win[i]; }
    fft(re, im); keepRe.set(re, f * N); keepIm.set(im, f * N);
    for (let k = 0; k < BINS; k++) { const m = (N - k) % N; spec[f * BINS + k] = Math.hypot(re[k] + re[m], im[k] - im[m]) / 2; spec[(FRAMES + f) * BINS + k] = Math.hypot(im[k] + im[m], re[m] - re[k]) / 2; }
  }
  const [voice, rest] = await model(spec), out = [new Float32Array(SIZE), new Float32Array(SIZE)], share = [new Float64Array(N / 2 + 1), new Float64Array(N / 2 + 1)];
  for (let f = 0; f < FRAMES; f++) {
    for (let c = 0; c < 2; c++) {
      const o = (c * FRAMES + f) * BINS; let top = 0;
      for (let k = 0; k < BINS; k++) { const v = voice[o + k] ** 2, b = rest[o + k] ** 2, m = (v + 5e-11) / (v + b + 1e-10); share[c][k] = m; if (k >= BINS / 2) top += m; }
      share[c].fill(top / (BINS / 2), BINS); // the model stops at 11 kHz, so the highest sounds follow the ones just below
    }
    for (let k = 0; k <= N / 2; k++) {
      const m = (N - k) % N, a = keepRe[f * N + k], b = keepIm[f * N + k], c = keepRe[f * N + m], d = keepIm[f * N + m], p = share[0][k] / 2, q = share[1][k] / 2;
      const lr = (a + c) * p, li = (b - d) * p, rr = (b + d) * q, ri = (c - a) * q;
      // left + i × right for this bin and its mirror, conjugated so the same transform runs backwards
      re[rev[k]] = lr - ri; im[rev[k]] = -(li + rr); re[rev[m]] = lr + ri; im[rev[m]] = -(rr - li);
    }
    fft(re, im);
    for (let i = 0; i < N; i++) { const w = win[i] / (N * 1.5); out[0][f * HOP + i] += re[i] * w; out[1][f * HOP + i] -= im[i] * w; }
  }
  return out;
}
