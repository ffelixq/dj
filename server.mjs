import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createHash, timingSafeEqual } from 'node:crypto';
import { searchAll } from './library/library.mjs';
import { jamendo } from './library/sources.mjs';

const same = (a, b) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
const send = (res, code, body, type = 'application/json; charset=utf-8') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
const isJamendo = u => { const { protocol, hostname } = new URL(u); return protocol === 'https:' && (hostname === 'jamendo.com' || hostname.endsWith('.jamendo.com')); };

export function app({ clientId, passcode = '', fetcher = fetch, page = new URL('./public/index.html', import.meta.url) }) {
  const source = jamendo(clientId, fetcher), hits = new Map();
  const busy = ip => { const now = Date.now(), list = (hits.get(ip) ?? []).filter(t => now - t < 60000); list.push(now); hits.set(ip, list); if (hits.size > 5000) hits.clear(); return list.length > 60; };
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://app');
      if (url.pathname === '/health') return send(res, 200, { ok: true });
      if (passcode) {
        const given = Buffer.from((req.headers.authorization ?? '').replace(/^Basic /, ''), 'base64').toString().split(':').slice(1).join(':');
        if (busy(`login ${req.socket.remoteAddress}`) && !same(given, passcode)) return send(res, 429, { error: 'Too many tries. Wait a minute.' });
        if (!same(given, passcode)) { res.setHeader('www-authenticate', 'Basic realm="DJ app", charset="UTF-8"'); return send(res, 401, 'Passcode needed', 'text/plain'); }
      }
      if (req.method !== 'GET') return send(res, 405, { error: 'Not allowed' });
      if (url.pathname === '/') return send(res, 200, await readFile(page), 'text/html; charset=utf-8');
      if (!url.pathname.startsWith('/api/')) return send(res, 404, { error: 'Not found' });
      if (!clientId) return send(res, 503, { error: 'Jamendo is not set up on this server.' });
      if (busy(req.socket.remoteAddress)) return send(res, 429, { error: 'Too many requests. Wait a minute.' });
      if (url.pathname === '/api/search') {
        const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100);
        if (!q) return send(res, 400, { error: 'Type something to search for.' });
        const { songs, problems } = await searchAll([source], q, { limit: 40, commercial: url.searchParams.get('paid') === '1' });
        if (problems.length) { console.error('search', problems); return send(res, 502, { error: 'Jamendo did not answer. Try again.' }); }
        return send(res, 200, { songs: songs.filter(s => s.seconds >= 30 && s.seconds <= 900).map(s => ({ id: s.play.key, title: s.title, artist: s.artist, seconds: s.seconds, genres: s.play.genres, licence: s.play.licence, licenceUrl: s.play.licenceUrl, page: s.play.page, versions: s.copies.length })) });
      }
      const id = url.pathname.match(/^\/api\/audio\/jamendo:(\d{1,12})$/)?.[1];
      if (!id) return send(res, 404, { error: 'Not found' });
      const track = await source.get(id, { signal: AbortSignal.timeout(8000) });
      if (!track?.licence.mix || !track.audio || !isJamendo(track.audio)) return send(res, 403, { error: 'This song cannot be mixed.' });
      const stop = new AbortController(); res.on('close', () => stop.abort());
      const up = await fetcher(track.audio, { signal: AbortSignal.any([stop.signal, AbortSignal.timeout(120000)]) });
      if (!up.ok || !up.body || (up.url && !isJamendo(up.url))) return send(res, 502, { error: 'Jamendo could not send this song.' });
      const head = { 'content-type': 'audio/mpeg', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
      if (up.headers.get('content-length') && !up.headers.get('content-encoding')) head['content-length'] = up.headers.get('content-length');
      res.writeHead(200, head);
      await pipeline(Readable.fromWeb(up.body), res);
    } catch (e) {
      if (res.headersSent) return res.destroy();
      console.error(e.message); send(res, 502, { error: 'Something went wrong. Try again.' });
    }
  });
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const port = Number(process.env.PORT) || 4173, host = process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1');
  if (host !== '127.0.0.1' && !process.env.APP_PASSCODE) { console.error('Set APP_PASSCODE before opening this app to other people.'); process.exit(1); }
  app({ clientId: process.env.JAMENDO_CLIENT_ID, passcode: process.env.APP_PASSCODE }).listen(port, host, () => console.log(`DJ app: http://localhost:${port}`));
}
