// Runs the separation model, away from the screen and the mixing jobs. Files are kept by the browser after the first download.
import { FRAMES, BINS, singing } from './stem-math.js';
const from = name => new URL(`../voices/${name}`, import.meta.url).href;
let sessions, ort;
async function bytes(name, seen) {
  let keep; try { keep = await caches.open('voices-1'); } catch { /* this browser does not allow it */ }
  const have = await keep?.match(from(name)); if (have) { const b = new Uint8Array(await have.arrayBuffer()); seen(b.length); return b; }
  const r = await fetch(from(name)); if (!r.ok) throw new Error(`The server answered ${r.status}.`);
  const parts = []; let n = 0; for (const reader = r.body.getReader(); ;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); n += value.length; seen(value.length); }
  const b = new Uint8Array(n); n = 0; for (const p of parts) { b.set(p, n); n += p.length; }
  try { await keep?.put(from(name), new Response(b)); } catch { /* storage is full, so it downloads again next time */ }
  return b;
}
async function open() {
  let got = 0, told = 0; const seen = n => { got += n; if (got - told > 5e5) { told = got; postMessage({ got }); } };
  const [wasm, voice, rest] = await Promise.all(['ort.wasm', 'vocals.onnx', 'backing.onnx'].map(n => bytes(n, seen)));
  ort = await import('../voices/ort.js'); ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 2)) : 1; ort.env.wasm.wasmPaths = { mjs: from('ort-wasm.js') }; ort.env.wasm.wasmBinary = wasm.buffer;
  sessions = []; for (const m of [voice, rest]) sessions.push(await ort.InferenceSession.create(m, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }));
}
const model = async spec => { const out = []; for (const s of sessions) { const x = new ort.Tensor('float32', spec, [2, 1, FRAMES, BINS]), r = await s.run({ x }); out.push(await r.y.getData()); } return out; };
onmessage = async ({ data: { id, l, r } }) => {
  try { if (!l) { await open(); postMessage({ id, ok: true }); } else { const ok = await singing(l, r, model); postMessage({ id, ok }, ok.map(c => c.buffer)); } }
  catch (e) { postMessage({ id, error: e.message || String(e) }); }
};
