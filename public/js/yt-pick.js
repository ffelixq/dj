// Chooses YouTube songs: what the app knows about each one, and what should play next. Pure logic, so it can be tested on its own.
// The app cannot hear YouTube, so it only uses what the DJ set and what the song databases say, and it says so when it knows nothing.
import { KEYS, clamp } from './analyse.js';
import { AGES, DARE, hasGenre, isExplicit, planned, speed } from './choose.js';
import { reader } from './crowd.js';
import { plain } from './library.js';

// "The Weeknd - Blinding Lights (Official Video)" is the song Blinding Lights by The Weeknd
const EXTRA = /\b(official|video|audio|lyrics?|visuali[sz]er|music video|m\/?v|hd|hq|4k|remaster(ed)?( in)?( \d+k| hd)?|explicit|clean|full song|color coded|with lyrics)\b/i, KEEP = /\b(remix|mix|edit|live|acoustic|instrumental|cover|karaoke|sped up|slowed|bootleg|mashup|demo|version)\b/i;
export function nameOf(title, by = '') {
  let t = String(title ?? '').replace(/[([【「][^)\]】」]*[)\]】」]/g, m => (KEEP.test(m) && !/official\s+(music\s+)?(lyrics?\s+)?(video|audio|version)/i.test(m) ? m : EXTRA.test(m) || /^[([]\s*(feat|ft|prod|with)\b/i.test(m) ? ' ' : m)).replace(/\s+\|\s+.*$/, '').replace(/\s(?:feat\.?|ft\.?|featuring)\s.*$/i, '').replace(/\s+(official\s+)?(music\s+|lyrics?\s+)?(video|audio)\s*$/i, '').replace(/["“”]/g, '').replace(/\s+/g, ' ').trim();
  const channel = String(by ?? '').replace(/\s*-\s*Topic$/i, '').replace(/\s*VEVO$/i, m => (m.startsWith(' ') ? '' : '')).trim(), topic = /-\s*Topic$/i.test(by ?? '');
  const cut = topic ? null : t.match(/^(.+?)\s+[-–—:]\s+(.+)$/) ?? t.match(/^(.+?)\s*[–—]\s*(.+)$/);
  return cut ? { artist: cut[1].replace(/\s(?:feat\.?|ft\.?)\s.*$/i, '').trim(), song: cut[2].trim() } : { artist: channel.replace(/([a-z])([A-Z])/g, '$1 $2'), song: t };
}

// Everything known about a song. What the DJ set always wins over what a database said.
const FROM = ['bpm', 'key', 'energy', 'genres', 'year'];
export function see(s) {
  const mine = s.mine ?? {}, facts = s.facts ?? {}, name = nameOf(s.title, s.by), out = { id: s.id, title: s.title || 'YouTube song', by: s.by ?? '', artist: facts.artist ?? name.artist, liked: !!s.liked, mustPlay: !!s.mustPlay, hidden: !!s.hidden, explicit: s.explicit, seconds: s.long ?? null, page: `https://www.youtube.com/watch?v=${s.id}`, from: {}, song: s };
  for (const k of FROM) { const own = mine[k] !== undefined && mine[k] !== null; out[k] = own ? mine[k] : facts[k] ?? null; if (own) out.from[k] = 'you'; else if (out[k] !== null) out.from[k] = facts.from?.[k] ?? 'a song database'; }
  out.genres ??= []; return out;
}
export const keyName = key => (key ? `${KEYS[key[0]]} ${key[1] ? 'minor' : 'major'}` : '');
// Where a key sits on the circle that DJs use: neighbours share almost all their notes
const wheel = ([k, minor]) => ((minor ? k + 3 : k) * 7) % 12;
export function keysFit(a, b) { if (!a || !b) return null; const d = Math.abs(wheel(a) - wheel(b)), gap = Math.min(d, 12 - d); return gap === 0 || gap === 1 && a[1] === b[1]; }

const PAIRS = 1500;
// Remembers that the DJ mixed these two, so the app suggests it again
export function learn(pairs, a, b, now) { const k = `${a}>${b}`, was = pairs[k]; pairs[k] = { n: (was?.n ?? 0) + 1, at: now }; const all = Object.keys(pairs); if (all.length > PAIRS) for (const old of all.sort((x, y) => pairs[x].at - pairs[y].at).slice(0, all.length - PAIRS)) delete pairs[old]; }
const around = (n, word) => `${n} ${n === 1 ? word : word + 's'}`;

// May this song play at this event at all?
export const allowed = (s, event) => !s.hidden && !(event.avoid ?? []).some(g => hasGenre(s, g)) && !(event.clean && isExplicit(s));
const same = (a, b) => plain(a.artist) !== '' && plain(a.artist) === plain(b.artist);
// The same song can be saved as two videos
const twin = (a, b) => { const x = nameOf(a.title, a.by), y = nameOf(b.title, b.by); return plain(x.song) !== '' && plain(x.song) === plain(y.song) && plain(x.artist) === plain(y.artist); };

// Ranks songs for this moment. now = { song (the one playing, or null at the start), through, goal, played: [songs] }.
export function rankTube(songs, now, event, pairs = {}, year = new Date().getFullYear()) {
  const cur = now.song, plan = planned(event, now.through ?? 0), base = cur?.energy ?? plan, target = now.goal === 'up' ? clamp(base + .2, 0, 1) : now.goal === 'down' ? clamp(base - .25, 0, 1) : now.goal === 'same' ? base : plan;
  const lift = target - base > .08 ? 1 : target - base < -.08 ? -1 : 0, liked = event.genres ?? [], age = AGES[event.age]?.age, dare = DARE[event.dare] ?? DARE.balanced;
  const calm = s => ({ ...s, energy: s.energy ?? base }), crowd = cur ? reader(event.crowd, songs.map(calm), { ...now, song: calm(cur) }, event) : null, out = []; // a song with no known energy counts as no change
  for (const song of songs) {
    if (song.id === cur?.id || !allowed(song, event) || now.played?.some(p => p.id === song.id || twin(p, song)) || cur && twin(cur, song)) continue;
    let score = 0; const reasons = [], missing = [];
    if (cur?.bpm && song.bpm) { const off = Math.abs(speed(cur.bpm, song.bpm) - 1); score += 2 * (off <= .08 ? 1 - .6 * off / .08 : -.4); reasons.push(off < .01 ? 'same speed' : off <= .04 ? 'nearly the same speed' : off <= .08 ? 'close in speed' : `speed is ${Math.round(off * 100)}% apart, so keep the fade short`); } else if (!song.bpm) missing.push('speed');
    const fit = keysFit(cur?.key, song.key); if (fit !== null) { score += fit ? .7 : -.3; reasons.push(fit ? 'keys fit' : 'keys may clash'); }
    if (song.energy !== null) { const gap = song.energy - target; score += 1.6 * (1 - Math.min(1, Math.abs(gap) * 2.2)); reasons.push(Math.abs(gap) < .12 ? lift > 0 ? 'lifts the energy' : lift < 0 ? 'cools things down' : 'keeps the energy where you want it' : gap > 0 ? 'more energetic than planned' : 'calmer than planned'); } else { score += .6; missing.push('energy'); }
    const genre = liked.find(g => hasGenre(song, g)); if (genre) { score += 1.1 * dare.known; reasons.push(`${genre} suits this event`); } else if (dare.surprise && liked.length && song.genres.length) { score += dare.surprise; if (dare.surprise > 0) reasons.push('a surprise outside the genres you picked'); } else if (!song.genres.length) missing.push('genre');
    if (age && song.year) { const was = song.year - (year - age); if (was >= 10 && was <= 25 || age < 25 && year - song.year <= 5) { score += .5 * dare.known; reasons.push('from this crowd’s younger years'); } }
    if (song.liked) { score += .5 * dare.known; reasons.push('one of your favourites'); }
    const mixed = cur && pairs[`${cur.id}>${song.id}`]; if (mixed) { score += Math.min(1.5, .6 + .3 * mixed.n); reasons.unshift(`you mixed these two ${mixed.n === 1 ? 'before' : around(mixed.n, 'time')}`); }
    if (song.mustPlay) { score += 3; reasons.unshift('on your must-play list'); }
    if (cur && same(cur, song) || now.played?.length && same(now.played.at(-1), song)) score -= .6;
    const felt = crowd?.(calm(song)); if (felt) { score += felt.score; if (felt.why) reasons.unshift(felt.why); }
    out.push({ song, score, reasons, missing });
  }
  return out.sort((p, q) => q.score - p.score || (p.song.id < q.song.id ? -1 : 1));
}

export const PLAYS = { full: ['The whole song', 0], short: ['About 1 minute', 60], medium: ['About 2 minutes', 120], long: ['About 3 minutes', 200] };
export const USUAL = 210; // seconds, for a song whose length is not known yet
// How long a song stays on with the part that is chosen
export function stays(song, play = 'full') { const s = song.song ?? song, p = s.parts?.[Math.min(s.part ?? 0, s.parts.length - 1)] ?? { start: 0, end: null }, all = p.end ?? s.long ?? USUAL, most = PLAYS[play]?.[1]; return Math.max(1, p.end === null && most ? Math.min(all - p.start, most) : all - p.start); }
// A whole set in order: each song is the best one after the song before it
export function planSet(songs, event, pairs = {}, { play = 'full', most = 60 } = {}) {
  const goal = Number(event.minutes) * 60 || 3600, out = []; let time = 0;
  while (time < goal && out.length < most) { const top = rankTube(songs, { song: out.at(-1) ?? null, through: time / goal, goal: 'plan', played: out }, { ...event, crowd: [] }, pairs)[0]; if (!top) break; out.push(top.song); time += stays(top.song, play); }
  return { songs: out, seconds: time };
}
// The speed from taps on the beat, or null until there are enough even ones
export function tapped(times) { const t = times.slice(-16); if (t.length < 5) return null; const gaps = t.slice(1).map((x, i) => x - t[i]), mean = (t.at(-1) - t[0]) / gaps.length; if (gaps.some(g => Math.abs(g - mean) > mean * .35)) return null; const bpm = 60000 / mean; return bpm >= 40 && bpm <= 240 ? Math.round(bpm) : null; }
