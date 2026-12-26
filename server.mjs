// Runs the same app as worker.mjs on a computer, for building and testing.
import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import worker from './worker.mjs';

const TYPES = { html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', webmanifest: 'application/manifest+json', woff2: 'font/woff2', wasm: 'application/wasm', onnx: 'application/octet-stream', json: 'application/json', txt: 'text/plain; charset=utf-8' };
const root = new URL('./public/', import.meta.url);
// Stands in for Cloudflare's file serving. Only files that really are in public/ can be opened.
export const ASSETS = { async fetch(req) {
  const path = decodeURIComponent(new URL(req.url).pathname), name = path === '/' ? 'index.html' : path.slice(1), type = TYPES[name.split('.').pop()];
  const files = (await readdir(root, { recursive: true })).map(f => f.replaceAll('\\', '/'));
  return type && files.includes(name) ? new Response(await readFile(new URL(name, root)), { headers: { 'content-type': type, 'cache-control': 'no-store' } }) : new Response('Not found', { status: 404 });
} };

export function app(env) {
  return createServer(async (req, res) => {
    const stop = new AbortController(); res.on('close', () => stop.abort());
    try {
      const body = ['GET', 'HEAD'].includes(req.method) ? undefined : Readable.toWeb(req);
      const headers = new Headers(Object.entries(req.headers).filter(([, v]) => typeof v === 'string')); headers.set('cf-connecting-ip', req.socket.remoteAddress ?? 'local');
      const r = await worker.fetch(new Request(new URL(req.url, `http://${req.headers.host ?? 'localhost'}`), { method: req.method, headers, body, duplex: body && 'half', signal: stop.signal }), { ASSETS, ...env });
      const out = Object.fromEntries(r.headers); if (r.headers.getSetCookie().length) out['set-cookie'] = r.headers.getSetCookie();
      res.writeHead(r.status, out); r.body ? await pipeline(Readable.fromWeb(r.body), res) : res.end();
    } catch (e) { if (!res.headersSent) { res.writeHead(500); res.end(); } else res.destroy(); if (!stop.signal.aborted) console.error(e.message); }
  });
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const port = Number(process.env.PORT) || 4173, host = process.env.HOST || '127.0.0.1';
  if (host !== '127.0.0.1' && !process.env.APP_PASSCODE) { console.error('Set APP_PASSCODE before opening this app to other people.'); process.exit(1); }
  // Accounts are kept in a file next to this one. They need Node 22.5 or later, and stay off without it.
  let DB; try { DB = (await import('./local-db.mjs')).localDb(process.env.ACCOUNTS_DB || fileURLToPath(new URL('./accounts.local.sqlite', import.meta.url))); } catch (e) { console.error('Accounts are off:', e.message); }
  const { localFiles } = await import('./local-files.mjs'), FILES = localFiles(process.env.FILES_DIR || fileURLToPath(new URL('./files.local', import.meta.url)));
  app({ DB, FILES, ACCOUNTS: process.env.ACCOUNTS, JAMENDO_CLIENT_ID: process.env.JAMENDO_CLIENT_ID, MUSIC_SOURCES: process.env.MUSIC_SOURCES, APP_CONTACT: process.env.APP_CONTACT, YOUTUBE_KEY: process.env.YOUTUBE_KEY, APP_PASSCODE: process.env.APP_PASSCODE, OPEN: !process.env.APP_PASSCODE }).listen(port, host, () => console.log(`DJ app: http://localhost:${port}`));
}
