// Finds the singing in a song, piece by piece, on this device. Each piece is ready to use as soon as it is done.
// Only the singing is stored. The instrumental is the song with the singing taken away, so both always line up exactly.
import { SIZE } from './stem-math.js';

export const PIECE = 441000, JOIN = 22050, SIDE = Math.floor((SIZE - PIECE - JOIN) / 2), DOWNLOAD = 54.2e6;
const pieces = b => Math.ceil(b.length / PIECE);

export class Stems extends EventTarget {
  // state: off, loading, ready or failed. pace: seconds of work for each second of music.
  constructor(make = () => new Worker(new URL('./stem-work.js', import.meta.url), { type: 'module' })) { super(); Object.assign(this, { make, state: 'off', got: 0, pace: 0, asks: [], problem: '', job: 0 }); }
  tell(kind = 'change') { this.dispatchEvent(new Event(kind)); }
  send(data, move = []) { return new Promise((ok, no) => { this.wait = { id: ++this.job, ok, no }; this.worker.postMessage({ id: this.job, ...data }, move); }); }
  open() {
    if (this.opening) return this.opening;
    this.state = 'loading'; this.got = 0; this.problem = ''; this.tell();
    this.opening = (async () => {
      try {
        const w = this.worker = this.make();
        w.onmessage = ({ data }) => { if (data.got) { this.got = data.got; this.tell(); } else if (data.id === this.wait?.id) data.error ? this.wait.no(new Error(data.error)) : this.wait.ok(data.ok); };
        w.onerror = e => { e.preventDefault?.(); this.wait?.no(new Error(e.message || 'It could not start.')); };
        await this.send({}); this.state = 'ready'; this.tell(); this.run();
      } catch (e) { this.fail(e); throw e; }
    })();
    this.opening.catch(() => {}); return this.opening;
  }
  fail(e) { this.close(); this.state = 'failed'; this.problem = e.message; this.asks = []; this.tell(); }
  close() { clearTimeout(this.idle); this.worker?.terminate(); this.worker = this.opening = null; this.state = 'off'; }
  // Asks for the singing between two places in a song, in seconds. An ask with the same name replaces the last one. Lower order goes first.
  need(name, item, from, to, order = 1) {
    const a = Math.max(0, Math.floor(from * item.buffer.sampleRate / PIECE)), z = Math.min(pieces(item.buffer), Math.ceil(to * item.buffer.sampleRate / PIECE));
    this.asks = [...this.asks.filter(q => q.name !== name), { name, item, a, z, order }].sort((p, q) => p.order - q.order); this.open().then(() => this.run(), () => {});
  }
  // Resolves when an ask is done
  until(name) {
    return new Promise((ok, no) => { const look = () => { const q = this.asks.find(x => x.name === name), end = f => { this.removeEventListener('change', look); f(); };
      if (this.state === 'failed') return end(() => no(new Error(this.problem))); if (!q) return end(() => no(new Error('It is no longer needed.')));
      for (let i = q.a; i < q.z; i++) if (!q.item.vox?.has(i)) return; end(ok); }; this.addEventListener('change', look); look(); });
  }
  // About how many seconds an ask still needs, up to 10
  left(name) { const q = this.asks.find(x => x.name === name); let n = 0; for (let i = q?.a; i < q?.z; i++) if (!q.item.vox?.has(i)) n++; return n && this.state !== 'failed' ? Math.min(10, (this.state === 'ready' ? 1 : 4) + n * (this.pace || .3) * 10) : 0; }
  drop(name) { if (this.asks.some(q => q.name === name)) { this.asks = this.asks.filter(q => q.name !== name); } }
  // How far the singing is known without a break, in seconds, starting from a place in the song
  reach(item, from) { const sr = item.buffer.sampleRate; let i = Math.max(0, Math.floor(from * sr / PIECE)); if (!item.vox?.has(i)) return from; while (item.vox.has(i)) i++; return Math.min(item.buffer.length, i * PIECE) / sr; }
  covers(item, from, to) { return this.reach(item, from) >= Math.min(to, item.buffer.duration) - .001; }
  async run() {
    if (this.busy || this.state !== 'ready') return; this.busy = true; clearTimeout(this.idle);
    try {
      for (;;) {
        let job = null; for (const q of this.asks) { for (let i = q.a; i < q.z && !job; i++) if (!q.item.vox?.has(i)) job = { q, i }; if (job) break; }
        if (!job) break;
        const { q: { item }, i } = job, t = performance.now(); await this.piece(item, i); const pace = (performance.now() - t) / 1000 / (PIECE / item.buffer.sampleRate);
        this.pace = this.pace ? .6 * this.pace + .4 * pace : pace; this.tell('piece'); this.tell();
      }
      // Frees about 400 MB when it has not been needed for a while. Opening it again takes about a second.
      this.idle = setTimeout(() => { if (!this.busy) { this.close(); this.tell(); } }, 120000);
    } catch (e) { this.fail(e); } finally { this.busy = false; }
  }
  async piece(item, i) {
    const { buffer } = item, two = buffer.numberOfChannels > 1, from = i * PIECE - SIDE, len = Math.min(PIECE, buffer.length - i * PIECE);
    const cut = c => { const x = new Float32Array(SIZE), a = Math.max(0, from); x.set(buffer.getChannelData(c).subarray(a, Math.min(buffer.length, from + SIZE)), a - from); return x; };
    const l = cut(0), r = two ? cut(1) : l.slice(), out = await this.send({ l, r }, [l.buffer, r.buffer]);
    const all = item.vox ??= new Map(), tails = item.voxTails ??= new Map(), made = new AudioBuffer({ length: len, numberOfChannels: two ? 2 : 1, sampleRate: buffer.sampleRate }), before = tails.get(i - 1);
    for (let c = 0; c < made.numberOfChannels; c++) {
      const x = out[c].subarray(SIDE, SIDE + len);
      if (before) for (let k = 0; k < Math.min(JOIN, len); k++) { const u = k / JOIN; x[k] = x[k] * u + before[c][k] * (1 - u); }
      made.copyToChannel(x, c);
    }
    tails.delete(i - 1); tails.set(i, out.map(c => c.slice(SIDE + PIECE, SIDE + PIECE + JOIN))); all.set(i, made);
  }
}
// The singing between two samples of a song, or null when part of it is not known yet
export function gather(item, a, z) {
  if (!item.vox) return null; const n = item.buffer.numberOfChannels > 1 ? 2 : 1, out = Array.from({ length: n }, () => new Float32Array(z - a)), end = Math.min(z, item.buffer.length);
  for (let i = Math.max(0, Math.floor(a / PIECE)); i * PIECE < end; i++) { const p = item.vox.get(i); if (!p) return null; const from = Math.max(a, i * PIECE), to = Math.min(end, i * PIECE + p.length); for (let c = 0; c < n; c++) out[c].set(p.getChannelData(c).subarray(from - i * PIECE, to - i * PIECE), from - a); }
  return out;
}
