// Chooses what to play next, where to cut in, when to leave and how to mix. Pure maths, so it is easy to test.
import { average, at, clamp, cos } from './analyse.js';
import { reader } from './crowd.js';
import { compare } from './library.js';

export const EVENTS = {
  party: { name: 'House party', energy: .65, genres: ['Pop', 'House', 'Hip hop'] },
  club: { name: 'Club night', energy: .8, genres: ['House', 'Techno', 'EDM'] },
  wedding: { name: 'Wedding', energy: .55, genres: ['Pop', 'Disco', 'Soul'] },
  bar: { name: 'Bar or lounge', energy: .35, genres: ['Lounge', 'Funk', 'Soul'] },
  workout: { name: 'Workout', energy: .85, genres: ['EDM', 'Drum and bass', 'Hip hop'] },
  practice: { name: 'Practice', energy: .6, genres: [] },
};
export const AGES = { mixed: { name: 'Mixed ages' }, teens: { name: 'Under 18', age: 15 }, young: { name: '18 to 25', age: 21 }, adult: { name: '26 to 40', age: 33 }, mid: { name: '41 to 60', age: 50 }, senior: { name: 'Over 60', age: 67 } };
export const SHAPES = { build: 'Build up through the night', steady: 'Keep it steady', waves: 'Rise and fall in waves', down: 'Wind down' };
export const GENRES = ['House', 'Techno', 'Trance', 'EDM', 'Drum and bass', 'Dubstep', 'Hip hop', 'Pop', 'Disco', 'Funk', 'Soul', 'R&B', 'Rock', 'Latin', 'Reggae', 'Jazz', 'Lounge', 'Ambient'];
const ALSO = { edm: ['electronic', 'electro', 'dance'], drumandbass: ['drumnbass', 'dnb', 'jungle'], hiphop: ['rap', 'trap'], rb: ['rnb'], lounge: ['chillout', 'chill', 'downtempo'], latin: ['salsa', 'reggaeton', 'bossanova'], ambient: ['newage'] };
const flat = s => String(s).toLowerCase().replace(/[^a-z]/g, '');
export const hasGenre = (song, wanted) => { const w = flat(wanted), all = [w, ...(ALSO[w] ?? [])]; return (song.genres ?? []).some(g => { const f = flat(g); return all.some(x => f === x || (x.length > 3 && f.includes(x))); }); };

// How much familiar music counts. Adventurous also rewards a clear step away from the event's genres.
export const DARE = { safe: { name: 'Safe, music they know', known: 1.5, surprise: -.5 }, balanced: { name: 'Balanced', known: 1, surprise: 0 }, adventurous: { name: 'Adventurous, with surprises', known: .4, surprise: .5 } };
// The app cannot hear lyrics. It only knows what the DJ marked and what the title says.
export const isExplicit = song => song.explicit ?? /\bexplicit\b|[([]\s*dirty(\s+(version|mix|edit))?\s*[)\]]/i.test(song.title ?? '');

// How much faster the next song must play to match, allowing for half and double time
export function speed(aBpm, bBpm) { let r = aBpm / bBpm; while (r > 1.42) r /= 2; while (r < .71) r *= 2; return r; }

// The energy the event plan wants, 0 to 1, at a point (0 to 1) through the set
export function planned(event, through) {
  const base = EVENTS[event.type]?.energy ?? .6, p = clamp(through, 0, 1);
  return clamp(base + { build: -.25 + .4 * p, steady: 0, waves: .15 * Math.sin(p * 6 * Math.PI), down: .1 - .4 * p }[event.shape ?? 'build'], .05, 1);
}

// The best parts of song b to bring in after song a leaves at bar `exit`
export function cuts(a, exit, b, { lift = 0, learned = {} } = {}) {
  const here = average(a, exit - 4, exit), want = clamp(here.r + (lift > 0 ? .25 : lift < 0 ? -.35 : 0), .15, 1.1), total = Object.values(learned).reduce((x, y) => x + y, 0);
  return b.S.filter(s => s.z - s.a >= 4 && b.n - s.a >= 28).map(s => {
    const inn = average(b, s.a, s.a + 4), notes = cos(here.c, inn.c), change = b.nov[s.a] || 0, d = inn.r - here.r;
    const score = 1.6 * (1 - Math.min(1, Math.abs(inn.r - want) * 1.4)) + 1.4 * notes + .5 * Math.min(1, change) + (s.peak && lift >= 0 ? .35 : 0) - (s.a === 0 ? .3 : 0) + (total >= 5 ? .4 * (learned[s.label] ?? 0) / total : 0);
    const why = [d > .12 ? 'more energy than the part before it' : d < -.12 ? 'less energy than the part before it' : 'about the same energy as the part before it',
      notes > .88 ? 'notes fit closely' : notes > .75 ? 'notes fit fairly well' : 'notes may clash'];
    if (change > .35) why.push('starts at a clear change in the song');
    if (s.rep > .85) why.push('this part returns elsewhere');
    return { bar: s.a, end: s.z, label: s.label, score, notes, r: inn.r, why, moved: false };
  }).sort((p, q) => q.score - p.score).slice(0, 4);
}

// Where to leave a song that came in at bar `entry`. It leaves at the end of a part, close to the length the DJ likes.
const PLAY = { short: 60, medium: 120, long: 200, full: 1e4 };
export function leave(t, entry, length = 'medium') {
  const least = entry + 24, last = Math.max(least, t.n - 1), goal = Math.min(PLAY[length] ?? 120, (t.n - entry) * t.bar);
  const options = t.S.filter(s => s.z >= least && s.z <= last);
  if (!options.length) return Math.min(t.n, Math.max(entry + 8, entry + Math.floor((t.n - entry) / 4) * 4));
  const score = s => -1.2 * Math.abs((s.z - entry) * t.bar - goal) / goal + .3 * s.rep + .2 * s.r;
  return options.reduce((p, q) => (score(q) > score(p) ? q : p)).z;
}

// A mixing style for this pair. "auto" lets the app decide. from and to: how loud the parts either side are, 0 to about 1.
export function style(match, notes, from, to, prefs) {
  const bars = Number(prefs.bars) || null, usual = prefs.style && prefs.style !== 'auto' ? prefs.style : null, none = s => s === 'cut' || s === 'echo';
  if (!match) return usual === 'cut' || !usual && to - from > .25 ? { style: 'cut', bars: 0, why: 'A hard cut, because the speeds are too far apart to blend.' } : { style: 'echo', bars: 0, why: 'The old song echoes away, because the speeds are too far apart to blend.' };
  if (usual) return { style: usual, bars: none(usual) ? 0 : bars ?? 4, why: 'Your usual transition.' };
  if (notes < .7) return to - from < -.2 ? { style: 'echo', bars: 0, why: 'The old song echoes away, because the next part is quieter and the notes may clash if they overlap.' } : { style: 'cut', bars: 0, why: 'A hard cut, because the notes may clash if they overlap.' };
  if (from < .65 && to < .8) return { style: 'fade', bars: bars ?? 8, why: 'A long blend, because both parts are calm.' };
  if (to - from > .2) return { style: 'filter', bars: bars ?? 4, why: 'A filter sweep, because the next part has more energy and the sweep builds up to it.' };
  if (prefs.voices) return { style: 'instrumental', bars: bars ?? 4, why: 'An instrumental blend: the old song loses its singing first, so two singers never clash.' };
  return { style: 'bass', bars: bars ?? 4, why: 'A bass swap, so the two bass lines never play together.' };
}

// Ranks songs for the moment. now = { song, track, exit, through, goal, played }, event and prefs come from the DJ.
export function rank(songs, now, event, prefs, year = new Date().getFullYear()) {
  const current = now.song.energy, target = now.goal === 'up' ? clamp(current + .2, 0, 1) : now.goal === 'down' ? clamp(current - .25, 0, 1) : now.goal === 'same' ? current : planned(event, now.through ?? 0);
  const lift = target - current > .08 ? 1 : target - current < -.08 ? -1 : 0, max = (Number(prefs.tempo) || 8) / 100, liked = event.genres ?? [], age = AGES[event.age]?.age;
  const dare = DARE[event.dare] ?? DARE.balanced, crowd = reader(event.crowd, songs, now, event);
  const out = [];
  for (const song of songs) {
    const t = song.track;
    if (!t || song.hidden || song.id === now.song.id) continue;
    if (now.played?.some(p => p.id === song.id || compare(p, song) === 'same')) continue;
    if ((event.avoid ?? []).some(g => hasGenre(song, g))) continue;
    if (event.paid && song.licence?.commercial === false) continue;
    if (event.clean && isExplicit(song)) continue;
    const parts = cuts(now.track, now.exit, t, { lift, learned: prefs.learned });
    if (!parts.length) continue;
    const r = speed(now.track.bpm, t.bpm), off = Math.abs(r - 1), match = off <= max, genre = liked.find(g => hasGenre(song, g)), best = parts[0], gap = song.energy - target, reasons = [];
    let score = 2 * (match ? 1 - .6 * off / max : -.4) + .5 * best.score + 1.6 * (1 - Math.min(1, Math.abs(gap) * 2.2));
    reasons.push(match ? off < .005 ? 'same speed' : `${(off * 100).toFixed(off < .0995 ? 1 : 0)}% speed change` : `speed is ${(off * 100).toFixed(0)}% apart, so the two cannot overlap for long`);
    reasons.push(best.notes > .88 ? 'notes fit closely' : best.notes > .75 ? 'notes fit fairly well' : 'notes may clash');
    if (Math.abs(gap) < .12) reasons.push(lift > 0 ? 'lifts the energy' : lift < 0 ? 'cools things down' : 'keeps the energy where you want it');
    else reasons.push(gap > 0 ? 'more energetic than planned' : 'calmer than planned');
    if (genre) { score += 1.1 * dare.known; reasons.push(`${genre} suits this event`); }
    else if (dare.surprise && liked.length && song.genres?.length) { score += dare.surprise; if (dare.surprise > 0) reasons.push('a surprise outside the genres you picked'); }
    if (age && song.year) { const was = song.year - (year - age); if (was >= 10 && was <= 25 || (age < 25 && year - song.year <= 5)) { score += .5 * dare.known; reasons.push('from this crowd’s younger years'); } }
    if (song.liked) { score += .5 * dare.known; reasons.push('one of your favourites'); }
    if (song.mustPlay) { score += 3; reasons.unshift('on your must-play list'); }
    if (now.played?.at(-1)?.artist === song.artist || now.song.artist === song.artist) score -= .6;
    const felt = crowd?.(song); if (felt) { score += felt.score; if (felt.why) reasons.unshift(felt.why); }
    out.push({ song, score, cuts: parts, match, rate: r, reasons, mix: style(match, best.notes, average(now.track, now.exit - 4, now.exit).r, best.r, prefs) });
  }
  return out.sort((p, q) => q.score - p.score);
}

// Opening song: close to the first planned energy, in a wanted genre
export function opener(songs, event) {
  const want = planned(event, 0), ok = songs.filter(s => s.track && !s.hidden && !(event.avoid ?? []).some(g => hasGenre(s, g)) && !(event.paid && s.licence?.commercial === false) && !(event.clean && isExplicit(s)));
  const score = s => -Math.abs(s.energy - want) * 2 + ((event.genres ?? []).some(g => hasGenre(s, g)) ? .8 : 0) + (s.liked ? .3 : 0);
  return ok.sort((p, q) => score(q) - score(p))[0] ?? null;
}
export { at };
