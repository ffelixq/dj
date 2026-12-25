// Sends heavy jobs to work.js. Mixing jobs have their own worker, so a long analysis never delays a transition.
const make = () => { const w = new Worker(new URL('./work.js', import.meta.url), { type: 'module' }), wait = new Map(); let n = 0;
  w.onmessage = ({ data }) => { const p = wait.get(data.id); wait.delete(data.id); data.error ? p?.no(new Error(data.error)) : p?.ok(data.ok); };
  w.onerror = e => { for (const p of wait.values()) p.no(new Error(e.message || 'The sound tools could not start.')); wait.clear(); };
  return (job, args, move = []) => new Promise((ok, no) => { wait.set(++n, { ok, no }); w.postMessage({ id: n, job, args }, move); }); };
let study, mix;
export const analyse = (x, scale) => (study ??= make())('analyse', [x, scale], [x.buffer]);
export const stretch = (chs, sr, from, shape) => (mix ??= make())('stretch', [chs, sr, from, shape], chs.map(c => c.buffer));
export const follow = (chs, sr, cuts) => (mix ??= make())('follow', [chs, sr, cuts], chs.map(c => c.buffer));
