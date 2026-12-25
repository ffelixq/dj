// One song can have several copies: the DJ's own file, and the same recording on different platforms.
// Every copy keeps its own licence and credit. One copy is the one that plays, and song.key says which.
// Songs saved before copies existed have no `copies`; copiesOf() fills that in. Pure logic, so it is easy to test.
import { bestCopy, compare, signature } from './library.js';

const FACTS = ['source', 'title', 'artist', 'seconds', 'isrc', 'kbps', 'genres', 'year', 'licence', 'licenceUrl', 'page'];
const STUDY = ['track', 'energy', 'scale']; // what was learned from the sound, which differs slightly for each copy
const pick = (from, names) => Object.fromEntries(names.filter(k => from[k] !== undefined).map(k => [k, from[k]]));

export const playing = song => song.key ?? song.id;
export const copyOf = (t, id = t.id ?? t.key) => ({ id, ...pick(t, FACTS) });
export const copiesOf = song => song.copies ?? [copyOf(song, playing(song))];
export const studied = (song, id) => id === playing(song) ? !!song.track : !!copiesOf(song).find(c => c.id === id)?.track;

// Remembers more copies of a song without changing which one plays. Returns true if any were new.
export function remember(song, more) {
  const have = copiesOf(song), fresh = more.filter((c, i) => !have.some(o => o.id === c.id) && more.findIndex(o => o.id === c.id) === i);
  song.copies = [...have, ...fresh]; return fresh.length > 0;
}

// The copy that should play. `skip` holds copies that did not load.
export function best(song, { paid = false, skip = new Set() } = {}) {
  const now = playing(song), ok = copiesOf(song).filter(c => !(paid && c.licence.commercial === false) && !skip.has(c.id));
  return bestCopy(ok.sort((a, b) => (b.id === now) - (a.id === now)))?.id ?? null;
}

// Makes a studied copy the one that plays. The song keeps its id, title and marks.
export function use(song, id) {
  const now = playing(song); if (id === now) return song;
  song.copies = copiesOf(song).map(c => (c.id === now ? { ...c, ...pick(song, STUDY) } : c));
  const next = song.copies.find(c => c.id === id); if (!next?.track) throw new Error('This copy has not been studied yet.');
  for (const k of STUDY) delete song[k];
  Object.assign(song, pick(next, [...STUDY, 'source', 'seconds', 'isrc', 'kbps', 'licence']), { key: id, page: next.page ?? null, licenceUrl: next.licenceUrl ?? null, by: next.artist });
  for (const k of STUDY) delete next[k];
  return song;
}

// Puts every copy of `other` into `song`
export function merge(song, other) {
  const from = copiesOf(other).map(c => (c.id === playing(other) ? { ...c, ...pick(other, STUDY) } : c));
  remember(song, from);
  song.liked = !!(song.liked || other.liked); song.mustPlay = !!(song.mustPlay || other.mustPlay);
  song.genres = [...(song.genres ?? []), ...(other.genres ?? [])].filter((g, i, all) => all.findIndex(x => x.toLowerCase() === g.toLowerCase()) === i);
  return song;
}

// Takes one studied copy out and makes it a song of its own, with the id `newId`
export function split(song, id, newId) {
  if (copiesOf(song).length < 2) throw new Error('This song has only one copy.');
  if (id === playing(song)) { const other = song.copies.find(c => c.id !== id && c.track); if (!other) throw new Error('The other copy has not been studied yet.'); use(song, other.id); }
  const { track, energy, scale, ...copy } = song.copies.find(c => c.id === id);
  if (!track) throw new Error('This copy has not been studied yet.');
  song.copies = song.copies.filter(c => c.id !== id);
  return { ...copy, genres: copy.genres?.length ? copy.genres : [...(song.genres ?? [])], id: newId, key: id, track, energy, ...(scale && { scale }), copies: [copy], added: song.added };
}

const pair = (a, b) => [a, b].sort().join(' ');
// Every way to look at a song: how the DJ named it, and how each platform names it
const views = s => { const id = playing(s), own = { key: id, title: s.title, artist: s.artist, seconds: s.seconds, isrc: s.isrc }; return [own, ...(s.copies ?? []).map(c => ({ ...c, key: c.id })).filter(c => c.key !== id || c.title !== s.title || c.artist !== s.artist)]; };

// Finds twins quickly in a big library. `apart` holds the pairs the DJ said are different songs.
export class Index {
  constructor(songs, apart = new Set()) {
    this.apart = apart; this.ids = new Map(); this.codes = new Map(); this.names = new Map();
    for (const s of songs) this.add(s);
  }
  add(song) {
    for (const c of copiesOf(song)) this.ids.set(c.id, song);
    for (const v of views(song)) { if (v.isrc) this.codes.set(v.isrc.toUpperCase(), song); const n = signature(v); if (n) this.names.set(n, (this.names.get(n) ?? new Set()).add(song)); }
  }
  different(ids, song) { return copiesOf(song).some(c => ids.some(i => this.apart.has(pair(i, c.id)))); }
  // The song in the library that is surely the same as this copy
  twin(t) {
    const id = t.key ?? t.id, all = [id, ...(t.copies ?? []).map(c => c.id)];
    for (const i of all) if (this.ids.has(i)) return this.ids.get(i);
    const code = t.isrc && this.codes.get(t.isrc.toUpperCase()); if (code && !this.different(all, code)) return code;
    return [...(this.names.get(signature(t)) ?? [])].find(s => !this.different(all, s) && views(s).some(v => compare(v, { ...t, key: id }) === 'same'));
  }
  // Another song in the library that looks like the same recording
  maybe(song) {
    const mine = views(song), ids = copiesOf(song).map(c => c.id), seen = new Set(mine.flatMap(v => [...(this.names.get(signature(v)) ?? [])]));
    return [...seen].find(s => s.id !== song.id && !this.different(ids, s) && views(s).some(v => mine.some(m => compare(m, v) !== 'different')));
  }
}
export function setApart(apart, a, b) { for (const x of copiesOf(a)) for (const y of copiesOf(b)) if (x.id !== y.id) apart.add(pair(x.id, y.id)); }
export function setTogether(apart, a, b) { for (const x of copiesOf(a)) for (const y of copiesOf(b)) apart.delete(pair(x.id, y.id)); }
