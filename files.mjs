// Keeps the owner's own sound files online, so they play on every device. Needs a Cloudflare R2 bucket as env.FILES.
// Without it, own files stay in the browser where they were added. Only for the personal app: with accounts on, this stays off.
const NAME = /^\/api\/files\/(own:[0-9a-f]{24})$/;
// A hard limit on all files together, set by the owner. R2 is free up to 10 GB a month. Cloudflare takes at most 100 MB in one request.
export const MOST = { all: 2e9, one: 95e6 };
export const isFiles = path => path === '/api/files' || path.startsWith('/api/files/');
async function list(bucket) {
  const files = {}; let cursor; do { const page = await bucket.list({ limit: 1000, cursor }); for (const o of page.objects) files[o.key] = o.size; cursor = page.truncated ? page.cursor : null; } while (cursor); return files;
}
export async function files(req, env, url, reply) {
  const on = !!env.FILES && env.ACCOUNTS !== 'on', id = url.pathname.match(NAME)?.[1];
  if (req.method === 'GET' && url.pathname === '/api/files') return reply(200, on ? { on, files: await list(env.FILES), most: MOST } : { on });
  if (!on) return reply(503, { error: 'Online storage for your own files is not switched on yet.' });
  if (!id) return reply(404, { error: 'Not found' });
  if (req.method === 'GET') { const o = await env.FILES.get(id); return o ? new Response(o.body, { headers: { 'content-type': 'application/octet-stream', 'content-length': String(o.size), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } }) : reply(404, { error: 'This file is not online yet. Open the app on the device that has it.' }); }
  // Only this app's own pages may change anything
  if (req.headers.get('origin') !== (env.APP_ORIGIN || url.origin) || !['same-origin', null].includes(req.headers.get('sec-fetch-site'))) return reply(403, { error: 'That request did not come from this app.' });
  if (req.method === 'DELETE') { await env.FILES.delete(id); return reply(200, { ok: true }); }
  if (req.method !== 'PUT') return reply(405, { error: 'Not allowed' });
  const size = Number(req.headers.get('content-length')); if (!Number.isSafeInteger(size) || size <= 0 || !req.body) return reply(400, { error: 'That file could not be read.' });
  if (size > MOST.one) return reply(413, { error: 'This file is larger than 95 MB, so it stays on this device.' });
  const all = await list(env.FILES), used = Object.entries(all).reduce((n, [k, s]) => n + (k === id ? 0 : s), 0);
  if (used + size > MOST.all) return reply(507, { error: 'Online storage has reached its 2 GB limit, so new songs stay on this device. Remove some songs to make room.' });
  await env.FILES.put(id, req.body); return reply(200, { ok: true });
}
