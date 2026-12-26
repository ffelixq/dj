// What the DJ says about the crowd, and what that does to the next songs. Pure logic: no camera, no microphone, no screen.
import { AGES, hasGenre, isExplicit, planned } from './choose.js';
import { clamp, mean } from './analyse.js';

// How much a tap still counts while the same song plays, one song later, and so on. Then it is forgotten.
export const FADE = [1, .6, .3];
export const PAST = 20; // sets kept

const shares = (a, b) => (a.genres ?? []).some(g => hasGenre(b, g));
const title = g => g[0].toUpperCase() + g.slice(1);
// The last word on each song counts
const latest = taps => [...new Map(taps.map(t => [t.song.id, t])).values()];

// Works out why a song may have lost the crowd, from what worked in this set, or else from the event.
// Only points at a change that the library can really offer. Returns null when it has nothing different.
export function evidence(tap, taps, songs, now, event, year = new Date().getFullYear()) {
  const s = tap.song, all = latest(taps), good = all.filter(t => t.kind === 'working' && t.song.id !== s.id).map(t => t.song), lost = all.filter(t => t.kind === 'losing' && t.song.id !== s.id).map(t => t.song);
  const free = !now.goal || now.goal === 'plan', others = songs.filter(o => o.id !== s.id && o.id !== now.song?.id && !o.hidden && !now.played?.some(p => p.id === o.id) && !(event.avoid ?? []).some(g => hasGenre(o, g)) && !(event.clean && isExplicit(o)) && !(event.paid && o.licence?.commercial === false));
  const found = [], genre = (event.genres ?? []).find(g => hasGenre(s, g)) ?? s.genres?.[0];
  if (genre && others.some(o => o.genres?.length && !shares(s, o))) {
    const wanted = event.genres?.length ? event.genres.some(g => hasGenre(s, g)) : true, again = lost.filter(o => shares(s, o)).length;
    const size = good.length ? (good.some(o => shares(s, o)) ? 0 : .9) : wanted ? .5 : 1;
    found.push({ way: 'genre', size: Math.min(1.2, size + (size ? .3 * again : 0)), genre: title(genre), because: good.length && size ? 'the songs that worked were a different genre' : !wanted ? 'it is not one of the genres you picked' : again ? 'another song in this genre also lost them' : 'there is no clearer clue yet, and a new genre is a clear change' });
  }
  if (free) { // when the DJ has set the next energy, the crowd does not change it
    const aim = good.length ? mean(good.map(g => g.energy)) : planned(event, now.through ?? 0), gap = aim - s.energy, turn = Math.abs(gap) < .08 ? (s.energy > .6 ? -1 : 1) : Math.sign(gap);
    const can = d => others.some(o => (o.energy - s.energy) * d > .08), up = can(turn) ? turn : can(-turn) ? -turn : 0;
    if (up) found.push({ way: 'energy', up, size: up === turn ? Math.min(1.2, Math.abs(gap) / .25) : .05, because: Math.abs(gap) >= .08 && up === turn ? `${good.length ? 'the songs that worked were' : 'your plan for this point is'} ${up > 0 ? 'livelier' : 'calmer'}` : 'a change of energy is what your library can offer' });
  }
  const age = AGES[event.age]?.age, years = good.map(g => g.year).filter(Boolean), aim = years.length ? mean(years) : age ? year - age + 17 : null;
  if (s.year && aim) { const off = Math.abs(s.year - aim), slack = years.length ? 0 : 8;
    if (off - slack > 4 && others.some(o => o.year && Math.abs(o.year - aim) < off - 4)) found.push({ way: 'era', aim, size: Math.min(1.2, (off - slack) / 12), because: years.length ? `the songs that worked were ${s.year > aim ? 'older' : 'newer'}` : `this crowd grew up with ${s.year > aim ? 'older' : 'newer'} songs` }); }
  return found.sort((p, q) => q.size - p.size)[0] ?? null;
}

// Reads the taps for this moment. Returns a function that gives a song { score, why }, or null when no tap counts any more.
// The most a tap can move a song is about 1.1, less than a genre or energy that the event asks for.
export function reader(taps, songs, now, event) {
  if (!taps?.length) return null;
  const turn = now.played?.length || taps.at(-1).turn, live = latest(taps).map(t => ({ ...t, weight: FADE[Math.max(0, turn - t.turn)] ?? 0 })).filter(t => t.weight);
  if (!live.length) return null;
  const views = live.map(t => ({ ...t, sign: t.kind === 'losing' ? evidence(t, taps, songs, now, event) : null })), free = !now.goal || now.goal === 'plan';
  return song => {
    let score = 0; const why = [];
    for (const { kind, song: s, weight: w, sign } of views) {
      if (kind === 'working') {
        const near = free ? 1 - Math.min(1, Math.abs(song.energy - s.energy) / .2) : 0, same = shares(s, song), era = s.year && song.year && Math.abs(s.year - song.year) <= 5;
        score += w * (.4 * near + (same ? .4 : 0) + (era ? .15 : 0)); if (same && near > .3 || near > .7 && !s.genres?.length) why.push(`close to ${s.title}, which was working`);
      } else if (sign?.way === 'genre') {
        if (shares(s, song)) score -= w; else if (song.genres?.length) why.push(`a change from ${sign.genre}, which was losing them`); else score -= .4 * w;
      } else if (sign?.way === 'energy') {
        const x = clamp((song.energy - s.energy) * sign.up / .2, -1, 1); score += .55 * w * x; if (x > .4) why.push(`${sign.up > 0 ? 'livelier' : 'calmer'} than ${s.title}, which was losing them`);
      } else if (sign?.way === 'era') {
        const x = song.year ? clamp((Math.abs(s.year - sign.aim) - Math.abs(song.year - sign.aim)) / 10, -1, 1) : 0; score += .5 * w * x; if (x > .4) why.push(`${song.year > s.year ? 'newer' : 'older'} than ${s.title}, which was losing them`);
      }
    }
    return { score, why: why.at(-1) };
  };
}

// The part of the song at a place, in plain words
export const partAt = (track, place) => { const bar = Math.floor((place - track.start) / track.bar); return (track.S.find(s => bar >= s.a && bar < s.z) ?? (bar < 0 ? track.S[0] : track.S.at(-1)))?.label ?? ''; };
const small = s => ({ id: s.id, title: s.title, artist: s.artist ?? '', genres: s.genres ?? [], year: s.year ?? null, energy: s.energy, page: s.page ?? null });

// One set at a time: its taps and songs, plus the sets before it
export class Crowd extends EventTarget {
  live = null; past = [];
  get taps() { return this.live?.taps ?? []; }
  tell() { this.dispatchEvent(new Event('change')); }
  begin(event, at = Date.now()) { this.end(at); this.live = { id: at, name: event, at, songs: [], taps: [] }; }
  played(song, at = Date.now()) { this.live?.songs.push({ ...small(song), at }); this.tell(); }
  tap(kind, { song, track, place, turn }, at = Date.now()) {
    if (!this.live) return null; const last = this.taps.at(-1);
    if (last && last.kind === kind && last.song.id === song.id && at - last.at < 1500) return null; // a double press
    const tap = { kind, at, turn, song: small(song), place, part: partAt(track, place), energy: song.energy, genre: song.genres?.[0] ?? '' };
    this.live.taps.push(tap); this.tell(); return tap;
  }
  undo() { const t = this.live?.taps.pop() ?? null; if (t) this.tell(); return t; }
  // A set is worth keeping when a second song played or the DJ said something about the crowd
  end(at = Date.now()) { const s = this.live; this.live = null; if (!s) return null; if (s.songs.length < 2 && !s.taps.length) { this.tell(); return null; } s.end = at; this.past = [s, ...this.past].slice(0, PAST); this.tell(); return s; }
  forget(id) { this.past = this.past.filter(s => s.id !== id); this.tell(); }
  // A set that was running when the page closed is kept as a past set
  load(saved) { if (!saved) return; this.past = [...this.past, ...(saved.past ?? [])]; const s = saved.live; if (s && (s.songs.length > 1 || s.taps.length)) { s.end = Math.max(s.at, ...s.songs.map(x => x.at), ...s.taps.map(x => x.at)); this.past = [s, ...this.past]; } this.past = this.past.slice(0, PAST); this.tell(); }
}

const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export function review(set) {
  const line = t => ({ title: t.song.title, artist: t.song.artist, text: [`at ${clock(Math.max(0, t.place))}`, t.part.toLowerCase(), Number.isFinite(t.energy) && `energy ${Math.round(t.energy * 100)} of 100`, t.genre && title(t.genre)].filter(Boolean).join(', ') });
  return { minutes: Math.max(1, Math.round((set.end - set.at) / 60000)), worked: set.taps.filter(t => t.kind === 'working').map(line), lost: set.taps.filter(t => t.kind === 'losing').map(line), songs: set.songs };
}
export function reviewText(set, when = new Date(set.at).toLocaleString()) {
  const r = review(set), list = (name, rows) => [name, ...(rows.length ? rows.map(x => `${x.title}${x.artist ? ` by ${x.artist}` : ''}, ${x.text}`) : ['No taps']), ''];
  return [`${set.name}, ${when}`, `${r.minutes} ${r.minutes === 1 ? 'minute' : 'minutes'}, ${r.songs.length} ${r.songs.length === 1 ? 'song' : 'songs'}`, '', ...list('Working', r.worked), ...list('Losing them', r.lost), 'Played', ...r.songs.map((s, i) => `${i + 1}. ${s.title}${s.artist ? ` by ${s.artist}` : ''}${s.page ? ` ${s.page}` : ''}`)].join('\n');
}
