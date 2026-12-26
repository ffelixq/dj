// Everything the server asks YouTube. Names of videos need no key. Search and playlists use the owner's free Google key, kept on the server as YOUTUBE_KEY.
// YouTube gives a key 100 searches a day, and 10,000 small questions a day for everything else.
const API = 'https://www.googleapis.com/youtube/v3/', ID = /^[\w-]{11}$/, LIST = /^[\w-]{10,60}$/;
export const length = iso => { const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso ?? ''); return m ? (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0) : 0; };
const text = (s, n) => String(s ?? '').slice(0, n);

// The name of one video, from YouTube's public address for embedding
async function title(id, ask, reply) {
  if (!ID.test(id)) return reply(404, { error: 'That is not a YouTube video.' });
  let r; try { r = await ask('https://www.youtube.com/oembed?' + new URLSearchParams({ format: 'json', url: 'https://www.youtube.com/watch?v=' + id }), { signal: AbortSignal.timeout(8000) }); } catch { return reply(502, { error: 'YouTube did not answer.' }); }
  if (r.status === 401 || r.status === 403) return reply(403, { error: 'Its owner only allows it on YouTube itself.' }); if (r.status === 404 || r.status === 400) return reply(404, { error: 'The video was removed or is private.' }); if (!r.ok) return reply(502, { error: 'YouTube did not answer.' });
  const { title: name = '', author_name: by = '' } = await r.json(); return reply(200, { title: text(name, 200), by: text(by, 100) });
}

class Refused extends Error { constructor(status, message) { super(message); this.status = status; } }
async function api(path, query, env, ask) {
  let r; try { r = await ask(API + path + '?' + new URLSearchParams(query), { headers: { 'x-goog-api-key': env.YOUTUBE_KEY }, signal: AbortSignal.timeout(9000) }); } catch { throw new Refused(502, 'YouTube did not answer. Try again.'); }
  if (r.ok) return r.json(); const e = await r.json().catch(() => null), why = e?.error?.errors?.[0]?.reason ?? e?.error?.status ?? ''; console.error('youtube', path, r.status, why);
  if (/quota|rateLimit|RESOURCE_EXHAUSTED/i.test(why)) throw new Refused(429, 'YouTube’s free searches for today are used up. They come back at midnight in California, which is 3 or 4 pm in Singapore. You can still paste links.');
  if (r.status === 404) throw new Refused(404, 'YouTube cannot find it, or it is private.'); if (r.status === 400 || r.status === 403) throw new Refused(503, 'YouTube does not accept the Google key. Check that the key is right and allowed to use YouTube Data API v3.'); throw new Refused(502, 'YouTube did not answer. Try again.');
}
// Names, lengths and whether each video may play here, 50 at a time
async function about(ids, env, ask) {
  const out = []; for (let i = 0; i < ids.length; i += 50) for (const v of (await api('videos', { part: 'snippet,contentDetails,status', id: ids.slice(i, i + 50).join(','), maxResults: 50 }, env, ask)).items ?? []) out.push({ id: v.id, title: text(v.snippet?.title, 200), by: text(v.snippet?.channelTitle, 100), seconds: length(v.contentDetails?.duration), plays: v.status?.embeddable !== false && v.snippet?.liveBroadcastContent !== 'live' });
  return ids.map(id => out.find(v => v.id === id)).filter(Boolean);
}
export async function youtube(url, env, ask, reply) {
  const [, what, more] = url.pathname.slice(5).split('/'), q = url.searchParams;
  if (!['search', 'list', 'names'].includes(what) || more !== undefined) return title(url.pathname.slice(13), ask, reply);
  if (!env.YOUTUBE_KEY) return reply(503, { error: 'Searching YouTube here needs a free Google key.', key: false });
  try {
    if (what === 'search') {
      const words = (q.get('q') ?? '').trim().slice(0, 100); if (!words) return reply(400, { error: 'Type something to search for.' });
      const r = await api('search', { part: 'id', type: 'video', videoCategoryId: 10, videoEmbeddable: 'true', maxResults: 25, q: words }, env, ask), ids = (r.items ?? []).map(i => i.id?.videoId).filter(id => ID.test(id ?? ''));
      return reply(200, { songs: ids.length ? (await about(ids, env, ask)).filter(v => v.plays) : [] });
    }
    if (what === 'list') {
      const id = q.get('id') ?? ''; if (!LIST.test(id)) return reply(404, { error: 'That is not a YouTube playlist.' }); const ids = []; let page, name = '';
      name = text((await api('playlists', { part: 'snippet', id }, env, ask)).items?.[0]?.snippet?.title, 60);
      do { const r = await api('playlistItems', { part: 'contentDetails', playlistId: id, maxResults: 50, ...(page && { pageToken: page }) }, env, ask); for (const i of r.items ?? []) if (ID.test(i.contentDetails?.videoId ?? '')) ids.push(i.contentDetails.videoId); page = r.nextPageToken; } while (page && ids.length < 200);
      const all = await about([...new Set(ids)].slice(0, 200), env, ask); return reply(200, { name, songs: all.filter(v => v.plays), blocked: all.filter(v => !v.plays).length, more: !!page });
    }
    const ids = (q.get('ids') ?? '').split(',').filter(id => ID.test(id)).slice(0, 50); return reply(200, { songs: ids.length ? await about(ids, env, ask) : [] });
  } catch (e) { if (!(e instanceof Refused)) throw e; return reply(e.status, { error: e.message }); }
}
