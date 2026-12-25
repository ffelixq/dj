// The server. Cloudflare runs it online and server.mjs runs it on a computer.
// Rules: passcode first, no songs that forbid changes, Jamendo hosts only, and no song is saved here.
import { searchAll } from './public/js/library.js';
import { jamendo } from './library/sources.mjs';
import { accounts, isAccounts } from './accounts.mjs';

const plainHeaders = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
const reply = (status, body, more = {}) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...plainHeaders, ...more } });
const isJamendo = u => { const { protocol, hostname } = new URL(u); return protocol === 'https:' && (hostname === 'jamendo.com' || hostname.endsWith('.jamendo.com')); };
const digest = async s => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const same = async (a, b) => { const [x, y] = await Promise.all([digest(a), digest(b)]); let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i]; return d === 0; };
// Counts per running copy of the app, so this only slows down abuse.
const hits = new Map();
const busy = key => { const now = Date.now(), list = (hits.get(key) ?? []).filter(t => now - t < 60000); list.push(now); if (hits.size > 5000) hits.clear(); hits.set(key, list); return list.length > 60; };
const passcodeFrom = req => { try { return atob((req.headers.get('authorization') ?? '').replace(/^Basic /, '')).split(':').slice(1).join(':'); } catch { return ''; } };

export default {
  async fetch(req, env) {
    try {
      const url = new URL(req.url), ip = req.headers.get('cf-connecting-ip') ?? 'local';
      if (url.pathname === '/health') return reply(200, { ok: true });
      if (!env.APP_PASSCODE && !env.OPEN) return reply(503, { error: 'The passcode is not set up.' });
      if (!env.OPEN && !await same(passcodeFrom(req), env.APP_PASSCODE)) {
        if (busy(`login ${ip}`)) return reply(429, { error: 'Too many tries. Wait a minute.' });
        return reply(401, 'Passcode needed', { 'content-type': 'text/plain', 'www-authenticate': 'Basic realm="DJ app", charset="UTF-8"' });
      }
      if (isAccounts(url.pathname)) return accounts(req, env, url, ip);
      if (req.method !== 'GET') return reply(405, { error: 'Not allowed' });
      // Cloudflare serves the files in public/
      if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
      if (!env.JAMENDO_CLIENT_ID) return reply(503, { error: 'Jamendo is not set up on this server.' });
      if (busy(ip)) return reply(429, { error: 'Too many requests. Wait a minute.' });
      const source = jamendo(env.JAMENDO_CLIENT_ID, (u, o) => (env.FETCH ?? fetch)(u, o));
      if (url.pathname === '/api/search') {
        const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100);
        if (!q) return reply(400, { error: 'Type something to search for.' });
        const { songs, problems } = await searchAll([source], q, { limit: 40, commercial: url.searchParams.get('paid') === '1', tag: url.searchParams.get('tag') === '1' });
        if (problems.length) { console.error('search', problems); return reply(502, { error: 'Jamendo did not answer. Try again.' }); }
        return reply(200, { songs: songs.filter(s => s.seconds >= 30 && s.seconds <= 900).map(s => ({ id: s.play.key, title: s.title, artist: s.artist, seconds: s.seconds, genres: s.play.genres, year: s.play.year, licence: s.play.licence, licenceUrl: s.play.licenceUrl, page: s.play.page, versions: s.copies.length })) });
      }
      const id = url.pathname.match(/^\/api\/audio\/jamendo:(\d{1,12})$/)?.[1];
      if (!id) return reply(404, { error: 'Not found' });
      const track = await source.get(id, { signal: AbortSignal.timeout(8000) });
      if (!track?.licence.mix || !track.audio || !isJamendo(track.audio)) return reply(403, { error: 'This song cannot be mixed.' });
      const up = await (env.FETCH ?? fetch)(track.audio, { signal: req.signal });
      if (!up.ok || !up.body || (up.url && !isJamendo(up.url))) return reply(502, { error: 'Jamendo could not send this song.' });
      const head = { 'content-type': 'audio/mpeg', ...plainHeaders };
      if (up.headers.get('content-length') && !up.headers.get('content-encoding')) head['content-length'] = up.headers.get('content-length');
      return new Response(up.body, { headers: head });
    } catch (e) { console.error(e.message); return reply(502, { error: 'Something went wrong. Try again.' }); }
  },
};
