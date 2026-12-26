// The server. Cloudflare runs it online and server.mjs runs it on a computer.
// Rules: passcode first, no songs that forbid changes, sound only from listed platforms, and only the owner's own files are saved here.
import { musicApi } from './library/api.mjs';
import { accounts, isAccounts } from './accounts.mjs';
import { files, isFiles } from './files.mjs';

const plainHeaders = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
const reply = (status, body, more = {}) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...plainHeaders, ...more } });
const digest = async s => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const same = async (a, b) => { const [x, y] = await Promise.all([digest(a), digest(b)]); let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i]; return d === 0; };
// Counts per running copy of the app, so this only slows down abuse.
const hits = new Map();
const recent = key => (hits.get(key) ?? []).filter(t => Date.now() - t < 60000);
const busy = key => { const now = Date.now(), list = recent(key); list.push(now); if (hits.size > 5000) hits.clear(); hits.set(key, list); return list.length > 60; };
const passcodeFrom = req => { try { return atob((req.headers.get('authorization') ?? '').replace(/^Basic /, '')).split(':').slice(1).join(':'); } catch { return ''; } };

export default {
  async fetch(req, env) {
    try {
      const url = new URL(req.url), ip = req.headers.get('cf-connecting-ip') ?? 'local';
      if (url.pathname === '/health') return reply(200, { ok: true });
      if (!env.APP_PASSCODE && !env.OPEN) return reply(503, { error: 'The passcode is not set up.' });
      const tries = `login ${ip}`, locked = !env.OPEN && recent(tries).length >= 60; // too many wrong tries: do not even look at the passcode
      if (locked || !env.OPEN && !await same(passcodeFrom(req), env.APP_PASSCODE)) {
        if (locked || req.headers.has('authorization') && busy(tries)) return reply(429, { error: 'Too many tries. Wait a minute.' });
        return reply(401, 'Passcode needed', { 'content-type': 'text/plain', 'www-authenticate': 'Basic realm="DJ app", charset="UTF-8"' });
      }
      if (isAccounts(url.pathname)) return accounts(req, env, url, ip);
      if (isFiles(url.pathname)) return await files(req, env, url, reply);
      if (req.method !== 'GET') return reply(405, { error: 'Not allowed' });
      // Cloudflare serves the files in public/
      if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
      if (busy(ip)) return reply(429, { error: 'Too many requests. Wait a minute.' });
      return await musicApi(url, req, env, reply) ?? reply(404, { error: 'Not found' });
    } catch (e) { console.error(e.message); return reply(502, { error: 'Something went wrong. Try again.' }); }
  },
};
