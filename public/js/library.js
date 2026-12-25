// One library built from many music sources.
// A source is { id, search(query, { limit, signal }) => Promise<Track[]> }.
// A Track is one copy of a song on one platform. A Song groups copies of the same recording.

const VERSION = /\b(remix|mix|edit|live|acoustic|instrumental|a ?cappella|acapella|karaoke|cover|demo|remaster(?:ed)?|extended|radio|dub|version|bootleg|vip|sped up|slowed)\b/i;

export const plain = s => String(s ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/&/g, ' and ').replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// "Song (Club Mix) [feat. X]" becomes { base: "song", version: "club mix" }.
export function splitTitle(title) {
  const versions = [];
  let base = String(title ?? '').replace(/[([]([^)\]]*)[)\]]/g, (whole, inner) => {
    if (/^\s*(feat|ft|featuring)\b/i.test(inner)) return ' ';
    if (VERSION.test(inner)) { versions.push(plain(inner)); return ' '; }
    return whole;
  });
  base = base.replace(/\s(?:feat\.?|ft\.?|featuring)\s.*$/i, '');
  const dash = base.match(/^(.*\S)\s+[-–]\s+(.+)$/);
  if (dash && VERSION.test(dash[2])) { base = dash[1]; versions.push(plain(dash[2])); }
  return { base: plain(base), version: versions.sort().join(' ') };
}

// What a Creative Commons licence address allows. Anything unknown is treated as not allowed.
export function readLicence(url) {
  const m = String(url ?? '').toLowerCase().match(/creativecommons\.org\/(licenses|publicdomain)\/([a-z-]+)/);
  if (!m) return { code: 'unknown', mix: false, commercial: false, credit: true, shareAlike: false };
  const code = m[2], parts = code.split('-'), open = m[1] === 'publicdomain';
  const known = open || parts[0] === 'by';
  return { code, mix: known && !parts.includes('nd'), commercial: known && !parts.includes('nc'), credit: !open, shareAlike: parts.includes('sa') };
}

// The short name of a licence, for credits
export const licenceName = l => ({ zero: 'CC0', mark: 'Public domain', unknown: 'Licence unknown', 'own-file': 'Your file' })[l.code] ?? `CC ${l.code.toUpperCase()}`;

// The platform a song's page is on. Openverse finds songs that live on other platforms, so the page decides.
const PLATFORMS = { 'jamendo.com': 'Jamendo', 'commons.wikimedia.org': 'Wikimedia Commons', 'ccmixter.org': 'ccMixter', 'freesound.org': 'Freesound' };
export function platform(song) {
  if (song.source === 'own') return 'Your files';
  let host = ''; try { host = new URL(song.page).hostname; } catch { /* no page */ }
  return Object.entries(PLATFORMS).find(([d]) => host === d || host.endsWith('.' + d))?.[1] ?? { jamendo: 'Jamendo', wikimedia: 'Wikimedia Commons', ccmixter: 'ccMixter', openverse: 'Openverse' }[song.source] ?? (host || 'Unknown');
}
// The same, inside a sentence
export const place = song => (song.source === 'own' ? 'your files' : platform(song));

export const ownFile = { code: 'own-file', mix: true, commercial: null, credit: false, shareAlike: false };

// Two copies can only be the same song when this matches (or their ISRC does), so it makes a fast index
export const signature = t => { const { base, version } = splitTitle(t.title), artist = plain(t.artist); return base && artist ? `${base}|${version}|${artist}` : ''; };

// 'same', 'maybe' (ask the DJ) or 'different'.
export function compare(a, b) {
  if (a.key === b.key) return 'same';
  if (a.isrc && b.isrc) return a.isrc.toUpperCase() === b.isrc.toUpperCase() ? 'same' : 'different';
  const s = splitTitle(a.title), t = splitTitle(b.title);
  if (!s.base || s.base !== t.base || s.version !== t.version) return 'different';
  if (plain(a.artist) !== plain(b.artist) || !plain(a.artist)) return 'different';
  if (!a.seconds || !b.seconds) return 'maybe';
  const gap = Math.abs(a.seconds - b.seconds);
  return gap <= 2 ? 'same' : gap <= 10 ? 'maybe' : 'different';
}

const usable = (t, need) => t.licence.mix && (!need.commercial || t.licence.commercial === true);

// Own files first, then higher quality.
export function bestCopy(copies, need = {}) {
  return copies.filter(t => usable(t, need))
    .sort((a, b) => (b.source === 'own') - (a.source === 'own') || (b.kbps ?? 0) - (a.kbps ?? 0))[0] ?? null;
}

export function group(tracks) {
  const songs = [];
  for (const t of tracks) {
    // Every copy must match, so a chain of near matches cannot pull two recordings together.
    const home = songs.find(s => s.copies.some(c => c.key === t.key) || s.copies.every(c => compare(c, t) === 'same'));
    if (!home) songs.push({ id: t.key, title: t.title, artist: t.artist, seconds: t.seconds, copies: [t], maybe: [] });
    else if (!home.copies.some(c => c.key === t.key)) home.copies.push(t);
  }
  for (const s of songs) s.maybe = songs.filter(o => o !== s && s.copies.some(a => o.copies.some(b => compare(a, b) === 'maybe'))).map(o => o.id);
  return songs;
}

// Search every source at once. One slow or broken source does not stop the others.
export async function searchAll(sources, query, { limit = 20, timeout = 7000, commercial = false, tag = false } = {}) {
  const settled = await Promise.allSettled(sources.map(s => s.search(query, { limit, tag, signal: AbortSignal.timeout(timeout) })));
  const problems = [], lists = [];
  settled.forEach((r, i) => r.status === 'fulfilled' ? lists.push(r.value) : problems.push({ source: sources[i].id, name: sources[i].name ?? sources[i].id, message: String(r.reason?.message ?? r.reason) }));
  // Take turns so the first source does not fill the top of the list.
  const mixed = [];
  for (let i = 0; i < Math.max(0, ...lists.map(l => l.length)); i++) for (const l of lists) if (l[i]) mixed.push(l[i]);
  const songs = group(mixed).map(s => ({ ...s, play: bestCopy(s.copies, { commercial }) }));
  return { songs: songs.filter(s => s.play), blocked: songs.filter(s => !s.play).length, problems };
}
