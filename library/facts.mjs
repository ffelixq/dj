// Facts about a well-known song that YouTube does not give: genre and year from MusicBrainz, speed, key and energy from ReccoBeats.
// Neither needs a key. A fact is only used when the title and the artist both match, and the app always says where it came from.
import { plain, splitTitle } from '../public/js/library.js';

const MB = 'https://musicbrainz.org/ws/2/', RB = 'https://api.reccobeats.com/v1/audio-features', GAP = 1100, TRIES = 5; // MusicBrainz allows one request a second
const pause = ms => new Promise(ok => setTimeout(ok, ms)), quoted = s => `"${String(s).replace(/["\\]/g, ' ')}"`;
let line = Promise.resolve();
// One at a time, a second apart, whoever asks
const turn = (job, gap) => { const run = line.then(job); line = run.catch(() => {}).then(() => pause(gap)); return run; };

const credit = r => (r['artist-credit'] ?? []).map(a => a.name + (a.joinphrase ?? '')).join(''), whole = s => ` ${plain(s)} `;
export const sameArtist = (a, b) => { const x = whole(a), y = whole(b); return x.trim() !== '' && y.trim() !== '' && (x.includes(y) || y.includes(x)); };
const remaster = v => v.replace(/\b(\d{4} )?remaster(ed)?( \d{4})?\b|\b(radio|original|album|single|extended) (edit|mix|version)\b/g, '').trim();
// The recordings that really are this song. Live, karaoke and remix versions only count when the video is one too.
export function matching(found, song, artist) {
  const want = splitTitle(song);
  return found.filter(r => { const t = splitTitle(r.title), odd = /\b(live|karaoke|cover|remix|demo|instrumental|a ?cappella)\b/i; return want.base && t.base === want.base && remaster(t.version) === remaster(want.version) && sameArtist(credit(r), artist) && !(odd.test(r.disambiguation ?? '') && !odd.test(song)); });
}
// The labels most people gave. One person's odd label is left out when others agree on something else.
const named = (list, least = 1) => { const all = [...(list ?? [])].filter(g => g.count >= least).sort((a, b) => b.count - a.count); return all.filter(g => g.count >= all[0].count / 3).map(g => g.name); };
const middle = list => [...list].sort((a, b) => a.tempo - b.tempo)[Math.floor((list.length - 1) / 2)];

export async function songFacts(song, artist, { ask, agent = 'dj-app/1.0', gap = GAP }) {
  // MusicBrainz often says "busy" to servers that share an address with others, so a refused question is asked again a little later
  const once = path => turn(async () => { const r = await ask(MB + path + '&fmt=json', { headers: { 'user-agent': agent, accept: 'application/json' }, signal: AbortSignal.timeout(9000) }); if (!r.ok) { await r.body?.cancel(); throw Object.assign(new Error(`MusicBrainz answered ${r.status}`), { final: r.status === 400 || r.status === 404 }); } return r.json(); }, gap);
  const get = async path => { for (let i = 1; ; i++) try { return await once(path); } catch (e) { if (e.final || i === TRIES) throw e; await pause(gap * i); } };
  const look = async (s, a) => matching((await get('recording?' + new URLSearchParams({ query: `recording:${quoted(splitTitle(s).base || s)} AND artist:${quoted(a)}`, limit: 50 }))).recordings ?? [], s, a);
  let list = await look(song, artist); if (!list.length) { list = await look(artist, song); if (!list.length) return { found: false }; } // some titles put the song first
  const years = list.map(r => +String(r['first-release-date'] ?? '').slice(0, 4)).filter(Boolean), id = list[0]['artist-credit']?.[0]?.artist?.id, codes = [...new Set(list.flatMap(r => r.isrcs ?? []))].slice(0, 20);
  const out = { found: true, title: list[0].title, artist: credit(list[0]), year: years.length ? Math.min(...years) : null, genres: [], from: {} }; if (out.year) out.from.year = 'MusicBrainz';
  const own = named(list.flatMap(r => r.genres ?? r.tags ?? []), 2), theirs = id ? await get(`artist/${encodeURIComponent(id)}?inc=genres`).then(a => named(a.genres), () => []) : [];
  out.genres = [...new Set([...own, ...theirs])].slice(0, 5); if (out.genres.length) out.from.genres = 'MusicBrainz';
  if (codes.length) try {
    const r = await ask(`${RB}?ids=${codes.map(encodeURIComponent).join(',')}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(9000) }); if (!r.ok) throw new Error(`ReccoBeats answered ${r.status}`);
    const all = ((await r.json()).content ?? []).filter(f => f.tempo > 40 && f.tempo < 250), f = middle(all);
    if (f) { out.bpm = Math.round(f.tempo * 10) / 10; out.from.bpm = 'ReccoBeats'; if (f.key >= 0 && f.key < 12) { out.key = [f.key, f.mode === 0 ? 1 : 0]; out.from.key = 'ReccoBeats'; } if (f.energy >= 0 && f.energy <= 1) { out.energy = Math.round(f.energy * 100) / 100; out.from.energy = 'ReccoBeats'; } }
  } catch (e) { console.error('facts', e.message); out.later = true; }
  return out;
}
