// Song search and song sound. worker.mjs calls this after the passcode check.
import { searchAll } from '../public/js/library.js';
import { connect } from './sources.mjs';

const LARGEST = 60e6, LONGEST = 900, SHORTEST = 60; // bytes, seconds
const list = names => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
export const allowed = (address, source) => { try { const u = new URL(address); return u.protocol === 'https:' && !u.port && !u.username && !u.password && source.hosts.includes(u.hostname); } catch { return false; } };

// What the browser gets for one copy of a song. The sound's address is never sent.
const show = t => ({ id: t.key, source: t.source, title: t.title || 'Untitled', artist: t.artist || '', seconds: t.seconds, genres: t.genres, year: t.year ?? null, kbps: t.kbps, licence: t.licence, licenceUrl: t.licenceUrl, page: t.page });
const fits = t => t.seconds >= SHORTEST && t.seconds <= LONGEST;

// Follows a redirect only when it stays on this platform's own hosts
async function openSound(address, source, ask, signal) {
  for (let hop = 0; hop < 4; hop++) {
    if (!allowed(address, source)) return null;
    const r = await ask(address, { signal, redirect: 'manual' });
    if (![301, 302, 303, 307, 308].includes(r.status)) return r;
    await r.body?.cancel(); address = new URL(r.headers.get('location') ?? '', address).href;
  }
  return null;
}
// Stops a song that turns out larger than allowed
const limited = body => { let n = 0; return body.pipeThrough(new TransformStream({ transform(part, out) { n += part.byteLength; n > LARGEST ? out.error(new Error('This song is too large.')) : out.enqueue(part); } })); };

// The name of a YouTube video, from YouTube's public address for embedding. It needs no key. Nothing else is asked of YouTube here.
async function title(id, ask, reply) {
  if (!/^[\w-]{11}$/.test(id)) return reply(404, { error: 'That is not a YouTube video.' });
  let r; try { r = await ask('https://www.youtube.com/oembed?' + new URLSearchParams({ format: 'json', url: 'https://www.youtube.com/watch?v=' + id }), { signal: AbortSignal.timeout(8000) }); } catch { return reply(502, { error: 'YouTube did not answer.' }); }
  if (r.status === 401 || r.status === 403) return reply(403, { error: 'Its owner only allows it on YouTube itself.' }); if (r.status === 404 || r.status === 400) return reply(404, { error: 'The video was removed or is private.' }); if (!r.ok) return reply(502, { error: 'YouTube did not answer.' });
  const { title: name = '', author_name: by = '' } = await r.json(); return reply(200, { title: String(name).slice(0, 200), by: String(by).slice(0, 100) });
}
export async function musicApi(url, req, env, reply) {
  if (req.method !== 'GET') return null;
  if (url.pathname.startsWith('/api/youtube/')) return title(url.pathname.slice(13), env.FETCH ?? fetch, reply);
  const { sources, ask } = connect(env, (u, o) => (env.FETCH ?? fetch)(u, o));
  const off = () => reply(503, { error: 'No music platform is set up on this server.' });

  if (url.pathname === '/api/sources') return reply(200, { sources: sources.map(({ id, name, home, note }) => ({ id, name, home, note })) });

  if (url.pathname === '/api/search') {
    if (!sources.length) return off();
    const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100);
    if (!q) return reply(400, { error: 'Type something to search for.' });
    const { songs, problems } = await searchAll(sources, q, { limit: 40, commercial: url.searchParams.get('paid') === '1', tag: url.searchParams.get('tag') === '1' });
    if (problems.length) console.error('search', problems);
    if (problems.length === sources.length) return reply(502, { error: `${list(problems.map(p => p.name))} did not answer. Try again.` });
    return reply(200, { songs: songs.filter(s => fits(s.play)).map(s => ({ ...show(s.play), copies: s.copies.filter(c => c.licence.mix).map(show) })), problems: problems.map(({ source, name }) => ({ source, name })) });
  }

  const [, from, id] = url.pathname.match(/^\/api\/audio\/([a-z]{1,20}):([\w-]{1,40})$/) ?? [], source = sources.find(s => s.id === from);
  if (!from) return null;
  if (!source || !source.ids.test(id)) return reply(404, { error: source ? 'Not found' : 'This music platform is switched off on this server.' });
  // Only the song's number comes from the browser. The address and the licence always come from the platform.
  let track; try { track = await source.get(id, { signal: AbortSignal.timeout(8000) }); } catch (e) { console.error('song', from, e.message); return reply(502, { error: `${source.name} did not answer. Try again.` }); }
  if (!track) return reply(404, { error: `${source.name} no longer has this song.` });
  if (!track.licence.mix || !track.audio || !allowed(track.audio, source)) return reply(403, { error: 'This song cannot be mixed.' });
  const up = await openSound(track.audio, source, ask, req.signal), type = up?.headers.get('content-type') ?? '', size = Number(up?.headers.get('content-length')) || 0;
  if (!up?.ok || !up.body || /html|json|xml/.test(type)) { await up?.body?.cancel(); return reply(502, { error: `${source.name} could not send this song.` }); }
  if (size > LARGEST) { await up.body.cancel(); return reply(413, { error: 'This song is too large.' }); }
  const known = size && !up.headers.get('content-encoding'), head = { 'content-type': /^(audio\/[\w.+-]+|application\/ogg)/.exec(type)?.[0] ?? 'audio/mpeg' };
  if (known) head['content-length'] = String(size);
  return new Response(known ? up.body : limited(up.body), { headers: { ...head, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
}
