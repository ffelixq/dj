// Talks to Spotify for the Spotify page: signing in, searching, playlists and what to play. No screen code, so it can be tested.
// Spotify's rules (developer.spotify.com/policy): its songs play whole and alone. They are never mixed, cut, analysed or put next to other music services.
const ACCOUNTS = 'https://accounts.spotify.com', API = 'https://api.spotify.com/v1/';
const SCOPES = 'streaming user-read-email user-read-private user-read-playback-state user-modify-playback-state playlist-read-private playlist-read-collaborative user-library-read';
const KEY = 'dj-spotify', STEP = 'dj-spotify-step';
const enc = b => btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', ''), random = n => enc(crypto.getRandomValues(new Uint8Array(n)));
const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
export const goodId = s => /^[0-9a-f]{32}$/i.test(s);
export const challenge = async verifier => enc(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
export const here = () => location.origin + location.pathname;

// ---- Signing in, without a secret (PKCE) ----
export async function connect(id) {
  const step = { id, verifier: random(64), state: random(16) }; localStorage.setItem(STEP, JSON.stringify(step));
  location.assign(`${ACCOUNTS}/authorize?` + new URLSearchParams({ client_id: id, response_type: 'code', redirect_uri: here(), state: step.state, scope: SCOPES, code_challenge_method: 'S256', code_challenge: await challenge(step.verifier) }));
}
async function ask(fields) {
  let r; try { r = await fetch(`${ACCOUNTS}/api/token`, { method: 'POST', body: new URLSearchParams(fields) }); } catch { throw new Error('Spotify could not be reached. Check your connection.'); }
  const d = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(d.error_description || d.error || `Spotify answered ${r.status}.`), { gone: d.error === 'invalid_grant' }); return d;
}
const keep = (id, d, was) => localStorage.setItem(KEY, JSON.stringify({ id, access: d.access_token, refresh: d.refresh_token ?? was?.refresh, until: Date.now() + d.expires_in * 1000 }));
// Finishes the sign-in when Spotify sends the browser back. Resolves to true when it did.
export async function arrive() {
  const q = new URLSearchParams(location.search), step = read(STEP); if (!q.has('code') && !q.has('error')) return false;
  history.replaceState(null, '', location.pathname); localStorage.removeItem(STEP);
  if (q.has('error')) throw new Error(q.get('error') === 'access_denied' ? 'You did not allow the connection, so nothing changed.' : `Spotify answered: ${q.get('error')}.`);
  if (!step || step.state !== q.get('state')) throw new Error('That sign-in did not start here. Press Connect Spotify again.');
  keep(step.id, await ask({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: here(), client_id: step.id, code_verifier: step.verifier })); return true;
}
export const connected = () => !!read(KEY)?.refresh;
export const leave = () => { localStorage.removeItem(KEY); localStorage.removeItem(STEP); };
export async function token(fresh = false) {
  const job = async () => {
    const t = read(KEY); if (!t?.refresh) throw Object.assign(new Error('Connect Spotify first.'), { signin: true }); if (t.until - Date.now() > 60000 && fresh !== t.access) return t.access;
    try { keep(t.id, await ask({ grant_type: 'refresh_token', refresh_token: t.refresh, client_id: t.id }), t); } catch (e) { if (!e.gone) throw e; leave(); throw Object.assign(new Error('Spotify needs you to connect again. It asks for this every six months.'), { signin: true }); }
    return read(KEY).access;
  };
  return globalThis.navigator?.locks ? navigator.locks.request('dj-spotify', job) : job(); // a used refresh token may stop working, so one tab at a time
}
export async function api(path, { method = 'GET', query, body } = {}, tries = 0) {
  const t = await token(), url = new URL(path, API); for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined) url.searchParams.set(k, v);
  let r; try { r = await fetch(url, { method, headers: { authorization: `Bearer ${t}`, ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) }); } catch { throw new Error('Spotify could not be reached. Check your connection.'); }
  if (r.status === 401 && !tries) { await token(t); return api(path, { method, query, body }, 1); }
  if (r.status === 429) { const wait = Number(r.headers.get('retry-after')) || 2; if (wait <= 5 && tries < 2) { await new Promise(ok => setTimeout(ok, wait * 1000)); return api(path, { method, query, body }, tries + 1); } throw new Error(`Spotify asks to wait ${wait < 90 ? `${wait} seconds` : `${Math.ceil(wait / 60)} minutes`} before trying again.`); }
  const text = await r.text(); let d = null; try { d = text ? JSON.parse(text) : null; } catch { /* some answers are plain text */ }
  if (!r.ok) throw Object.assign(new Error(r.status === 403 ? `Spotify refused this. It needs Spotify Premium, and your Spotify account must be the owner of the app or on its user list. (${d?.error?.message ?? 'no reason given'})` : d?.error?.message ?? `Spotify answered ${r.status}.`), { status: r.status }); return d;
}

// ---- Songs ----
export const song = t => (t?.type === 'track' && t.uri && !t.is_local && t.is_playable !== false ? { uri: t.uri, title: t.name, artist: t.artists.map(a => a.name).join(', '), lead: t.artists[0]?.name ?? '', seconds: t.duration_ms / 1000, explicit: !!t.explicit, cover: t.album?.images?.at(-1)?.url ?? '', art: t.album?.images?.[0]?.url ?? '', link: t.external_urls?.spotify ?? '' } : null);
const songs = list => (list ?? []).map(song).filter(Boolean);
export const search = async (q, offset = 0) => { const d = await api('search', { query: { q, type: 'track', limit: 10, offset } }); return { songs: songs(d.tracks?.items), more: !!d.tracks?.next }; };
export const playlists = async (offset = 0) => { const d = await api('me/playlists', { query: { limit: 20, offset } }); return { lists: (d.items ?? []).filter(Boolean).map(p => ({ id: p.id, name: p.name, count: (p.items ?? p.tracks)?.total, link: p.external_urls?.spotify ?? '' })), more: !!d.next }; };
// id: a playlist, or 'liked'
export const inside = async (id, offset = 0, limit = 20) => { const d = await api(id === 'liked' ? 'me/tracks' : `playlists/${encodeURIComponent(id)}/items`, { query: { limit, offset } }); return { songs: songs(d.items?.map(i => i.item ?? i.track)), more: !!d.next, next: offset + limit }; };

// ---- Songs for the event ----
// What to search for. The years are when guests were about 10 to 25, because Spotify gives no speed, key or energy to go by.
export function searches({ genres = [], avoid = [] }, age, year = new Date().getFullYear()) {
  const from = age && year - age + 10, years = age ? ` year:${from}-${Math.min(year, from + 15)}` : '', list = genres.filter(g => !avoid.includes(g)).slice(0, 6);
  return (list.length ? list : ['Pop']).map(g => ({ genre: g, q: `genre:"${g.toLowerCase()}"${years}`, plain: `${g.toLowerCase()}${years}` }));
}
const same = s => `${s.title.replace(/\s*[(\[-].*$/, '').toLowerCase()}|${s.lead.toLowerCase()}`;
// Takes turns between the genres until the event is filled. At most two songs by one artist, never one after the other.
export function lineUp(lists, { minutes = 60, clean = false } = {}) {
  const left = lists.map(l => l.filter(s => !(clean && s.explicit))), out = [], seen = new Set(), by = new Map(); let time = 0, turn = 0, idle = 0;
  while (time < minutes * 60 && idle < left.length) {
    const l = left[turn++ % left.length], i = l.findIndex(s => !seen.has(same(s)) && (by.get(s.lead) ?? 0) < 2 && out.at(-1)?.lead !== s.lead); if (i < 0) { idle++; continue; }
    const [s] = l.splice(i, 1); idle = 0; seen.add(same(s)); by.set(s.lead, (by.get(s.lead) ?? 0) + 1); out.push(s); time += s.seconds;
  }
  return out;
}
export async function forEvent(event, age) {
  const want = searches(event, age), need = Math.ceil(event.minutes / 3), pages = Math.min(5, Math.max(1, Math.ceil(need * 1.5 / want.length / 10))), lists = [];
  for (const w of want) { const l = []; let q = w.q; for (let p = 0; p < pages; p++) { let r = await search(q, p * 10); if (!p && !r.songs.length) r = await search(q = w.plain); l.push(...r.songs); if (!r.more) break; } lists.push(l); }
  return lineUp(lists, event);
}
