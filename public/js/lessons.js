// The lessons: their words, their simple practice sounds and how each exercise is scored. Pure maths, so it is easy to test.
import { KEYS, clamp, mean } from './analyse.js';

export const LESSONS = [
  { id: 'beats', title: 'Counting beats and bars', about: 'Count along in fours', text: ['Most dance music counts in fours: four beats make one bar.', 'Bars come in groups too, often of four or eight, and new parts usually start on the first beat of a group.', 'Feel the beat first, because every mix depends on it.'], ask: 'Can you tap in time with the beat?', task: 'Press Start, then tap along. You see how early or late each tap is.' },
  { id: 'speed', title: 'Matching speed', about: 'Get two songs in step', text: ['Speed is counted in beats per minute, or BPM.', 'When two songs run at different speeds, their beats slide apart and it sounds like stumbling.', 'Small changes are hard to notice, so DJs nudge one song until both speeds agree.'], ask: 'Can you make both loops run at the same speed?', task: 'Press Start. Then move the slider until the two loops lock together.' },
  { id: 'keys', title: 'Matching notes', about: 'Avoid sour overlaps', text: ['Every song is built around a group of notes, called its key.', 'When two songs share most of their notes, they can overlap and still sound like one song.', 'When their notes sit right next to each other, the overlap sounds sour.'], ask: 'Which of these two joins clashes?', task: 'Play both joins, then say which one clashes.' },
  { id: 'cut', title: 'Choosing a cut', about: 'Pick where the next song comes in', text: ['A cut is the place where the next song comes in.', 'It works best at the start of a part, such as a chorus, because that is where listeners expect something new.', 'Starting a bar early or late feels like a mistake, even to people who cannot say why.'], ask: 'Where does a new part of the song start?', task: 'Tap the song where a new part starts, then check it.' },
  { id: 'bass', title: 'Swapping the bass', about: 'Keep the low end clean', text: ['Two bass lines at once sound muddy and can overload the speakers.', 'So bring the new song in without its bass, then swap: take the old bass out as you put the new bass in.', 'Do it on the first beat of a bar.'], ask: 'Can you swap the bass right on the beat?', task: 'Press Start. When the count reaches zero, turn song A’s bass off and song B’s bass on.' },
  { id: 'energy', title: 'Planning energy', about: 'Give the night a shape', text: ['A good set has a shape. If every song is at full power, nothing feels big and people tire.', 'Many sets start gently, grow step by step, and save the strongest songs for later.'], ask: 'Which order gives the night the right shape?', task: 'Listen to the five clips and put them in order.' },
  { id: 'crowd', title: 'Reading a crowd', about: 'See when to change things', text: ['Watch what people do: are they moving, coming in, or drifting to the bar?', 'One quiet moment is not a problem, but a floor that keeps thinning is.', 'When you lose them, change one clear thing, such as the genre or the energy.'], ask: 'How does this crowd feel, and what would you play next?', task: 'Read what is happening, then say how the crowd feels.' },
];

// One plain sentence for a reason the app gives, and the lesson that teaches it
const WHY = [
  [/losing them|was working/, 'What people do on the floor tells you more than any plan, so the next songs follow it for a while.', 'crowd'],
  [/speed/, 'When two songs run at the same speed their beats stay together, so people can keep dancing through the change.', 'speed'],
  [/notes/, 'Songs that share notes can overlap smoothly, while clashing notes sound sour.', 'keys'],
  [/energ|lifts|cools|calmer/, 'The energy of each song shapes the night, so it should rise and fall on purpose.', 'energy'],
  [/bass/, 'Two bass lines at once sound muddy, so only one should play at a time.', 'bass'],
  [/part|chorus|cut\b/, 'A new song feels natural when it comes in at the start of a part.', 'cut'],
  [/suits this event|favourite|younger years|surprise/, 'People tend to dance more to music that suits them, and a surprise now and then keeps it fresh.', 'crowd'],
];
export const explain = reason => { const w = WHY.find(([r]) => r.test(reason)); return w && { text: w[1], lesson: w[2] }; };

// ---- Scoring ----
const middle = a => { const s = [...a].sort((p, q) => p - q), n = s.length >> 1; return s.length % 2 ? s[n] : (s[n - 1] + s[n]) / 2; };
// Seconds from the nearest beat: below zero is early, above zero is late
export const offBeat = (t, start, step) => { const u = (t - start) / step; return (u - Math.round(u)) * step; };
export const early = ms => (Math.abs(ms) < 10 ? 'right on it' : `${Math.abs(Math.round(ms))} ms ${ms < 0 ? 'early' : 'late'}`);
export function scoreTaps(times, start, step) {
  const ms = times.map(t => offBeat(t, start, step) * 1000), lean = middle(ms), spread = middle(ms.map(v => Math.abs(v - lean))), average = mean(ms.map(Math.abs));
  // A steady lean is more often the headphones than the person
  return { average, lean, spread, steady: Math.abs(lean) > 45 && spread < 30, good: average <= 60 };
}
// How a loop at bpm b, played at `rate`, moves against bpm a
export function drift(a, b, rate) { const off = b * rate - a; return { off, locked: Math.abs(off / a) < .002, perMinute: Math.abs(off) }; }

const DEEP = -12; // below this many decibels a bass line hardly counts
// How long both bass lines, and neither, could be heard. moves: [{ t, knob: 'a' | 'b' | 'x', value }] in time order.
export function bassTimes(moves, from, to, { a = 0, b = -30, x = null } = {}) {
  const now = { a, b, x }; let t = from, both = 0, none = 0, aOff = null, bOn = null;
  const on = k => now[k] > DEEP && (now.x === null || (k === 'a' ? Math.cos(now.x * Math.PI / 2) : Math.sin(now.x * Math.PI / 2)) > .35);
  const spend = until => { const d = clamp(until, from, to) - t; if (d > 0) { if (on('a') && on('b')) both += d; if (!on('a') && !on('b')) none += d; t += d; } };
  for (const m of moves) { spend(m.t); const was = [on('a'), on('b')]; now[m.knob] = m.value; if (was[0] && !on('a')) aOff = m.t; if (!was[1] && on('b')) bOn = m.t; }
  spend(to); return { both, none, aOff: on('a') ? null : aOff, bOn: on('b') ? bOn : null };
}
const beats = v => { const n = Math.round(Math.abs(v) * 10) / 10; return `${n} ${n === 1 ? 'beat' : 'beats'}`; };
export function scoreSwap(moves, land, beat) {
  const r = bassTimes(moves, land - 16 * beat, land + 8 * beat), done = r.aOff !== null && r.bOn !== null, off = done ? (r.aOff + r.bOn) / 2 - land : null, both = r.both / beat, none = r.none / beat, say = [];
  if (!done) return { done, good: false, off, both, none, text: r.aOff === null && r.bOn === null ? 'The bass was never swapped. Turn A’s bass off and B’s bass on when the count reaches zero.' : r.aOff === null ? 'Song A’s bass was still on, so the two bass lines ran together. Turn it off as B’s bass comes in.' : 'Song B’s bass never came in, so the floor lost its low end.' };
  const u = off / beat; say.push(Math.abs(u) <= .25 ? 'Right on the bar.' : `The swap was ${beats(u)} (${Math.abs(Math.round(off * 1000))} ms) ${u < 0 ? 'early' : 'late'}.`);
  say.push(both > .3 ? `Both bass lines played together for ${beats(both)}.` : none > .3 ? `There was no bass for ${beats(none)}.` : 'The hand-over was clean.');
  return { done, good: Math.abs(u) <= 1 && both <= 1.5 && none <= 1.5, off, both, none, text: say.join(' ') };
}
// A whole mix by hand. mine and app are loudness for each bar, measured from the real sound of both versions.
export function scoreMix(moves, { begin, land, end, beat }, mine, app) {
  let cross = null, finish = null, x = 0; for (const m of moves) if (m.knob === 'x') { if (x < .5 && m.value >= .5) cross = m.t; if (m.value < .5) cross = null; if (x < .95 && m.value >= .95) finish = m.t; if (m.value < .95) finish = null; x = m.value; }
  const bass = bassTimes(moves, begin, end, { a: 0, b: 0, x: 0 }), both = bass.both / beat, notes = [];
  if (cross === null) notes.push({ name: 'Timing', good: false, text: 'You did not reach the other song. Slide the crossfader all the way to B.' });
  else { const off = cross < begin ? (cross - begin) / beat : cross > land ? (cross - land) / beat : 0, good = Math.abs(off) <= 1;
    notes.push({ name: 'Timing', good, off, text: `${good ? 'You changed songs at the right moment, before the old part ended.' : `You changed songs ${beats(off)} ${off < 0 ? 'before the blend should start' : 'after the old part ended'}.`}${finish === null ? ' The crossfader did not reach the end, so song A was still faintly there.' : ''}` }); }
  notes.push({ name: 'Bass', good: both <= 2, both, text: both <= .3 ? 'The two bass lines never played together.' : `Both bass lines played together for ${beats(both)}. The app aims for none. Take one bass down before the other comes in.` });
  let worst = 0, at = 0; mine.forEach((v, i) => { const d = 20 * Math.log10(Math.max(v, 1e-4) / Math.max(app[i] ?? v, 1e-4)); if (Math.abs(d) > Math.abs(worst)) { worst = d; at = i; } });
  notes.push({ name: 'Loudness', good: Math.abs(worst) < 3, worst, bar: at, text: Math.abs(worst) < 3 ? 'The volume stayed close to the app’s version all the way.' : `In bar ${at + 1} of the mix yours was ${Math.abs(worst).toFixed(0)} dB ${worst < 0 ? 'quieter' : 'louder'} than the app’s, which people would ${Math.abs(worst) > 5 ? 'clearly notice' : 'just notice'}.` });
  return { notes, good: notes.every(n => n.good) };
}
// Where a chosen bar sits against the nearest start of a part
export function scoreCut(track, bar) {
  const starts = track.S.filter(s => s.a > 0), near = starts.reduce((p, s) => (Math.abs(s.a - bar) < Math.abs(p.a - bar) ? s : p), starts[0]); if (!near) return { good: false, off: null };
  return { good: near.a === bar, off: bar - near.a, bar: near.a, label: near.label };
}
// up: 1 when the energy should rise, -1 when it should fall. Finds neighbours that go the wrong way.
export function scoreOrder(energies, up) { const wrong = []; for (let i = 1; i < energies.length; i++) if ((energies[i] - energies[i - 1]) * up < -.02) wrong.push(i); return { good: !wrong.length, wrong }; }

// The strongest three notes the app hears in some bars, and the pair that rubs, if any
export function threeNotes(track, a, b) { const c = new Array(12).fill(0); for (const v of track.B.slice(a, b)) v.c.forEach((x, i) => { c[i] += x; }); return c.map((v, i) => [v, i]).sort((p, q) => q[0] - p[0]).slice(0, 3).map(x => x[1]).sort((p, q) => p - q); }
export function rub(p, q) { for (const i of p) for (const j of q) { const d = Math.abs(i - j); if ((d === 1 || d === 11) && !p.includes(j) && !q.includes(i)) return [KEYS[i], KEYS[j]]; } return null; }

// ---- Simple practice sounds, made in the browser ----
export const RATE = 22050;
const MINOR = [[0, 3, 7], [-4, 0, 3], [3, 7, 10], [-2, 2, 5]], hz = m => 440 * 2 ** ((m - 69) / 12);
const FULL = [['intro', 8], ['verse', 16], ['chorus', 16], ['break', 8], ['chorus', 16]];
export const SOUNDS = {
  a: { title: 'Practice song A', genres: ['House'], bpm: 122, root: 57, plan: FULL, seed: 7 },
  b: { title: 'Practice song B', genres: ['House'], bpm: 125, root: 57, plan: [['intro', 8], ['chorus', 16], ['break', 8], ['chorus', 24]], seed: 11 },
  clash: { title: 'Practice song C', genres: ['House'], bpm: 125, root: 58, plan: [['intro', 8], ['chorus', 16], ['break', 8], ['chorus', 24]], seed: 13 },
  drums: { title: 'Drum loop', genres: [], bpm: 120, root: 57, plan: [['drums', 8]], seed: 5 },
  e1: { title: 'Soft and slow', genres: ['Lounge'], bpm: 88, root: 60, plan: [['intro', 32]], seed: 3 },
  e2: { title: 'Easy groove', genres: ['Soul'], bpm: 98, root: 57, plan: [['intro', 4], ['verse', 28]], seed: 17 },
  e3: { title: 'Steady groove', genres: ['Disco'], bpm: 112, root: 55, plan: [['intro', 4], ['verse', 28]], seed: 19 },
  e4: { title: 'Bright and busy', genres: ['House'], bpm: 122, root: 57, plan: [['verse', 4], ['chorus', 28]], seed: 23 },
  e5: { title: 'Full power', genres: ['Techno'], bpm: 134, root: 58, plan: [['hard', 32]], seed: 29 },
};
export function make({ bpm, root, plan, seed }) {
  const sr = RATE, beat = 60 / bpm, n = plan.reduce((s, p) => s + p[1], 0), x = new Float32Array(Math.ceil((n * 4 * beat + .5) * sr)); let rnd = seed, bar = 0;
  const noise = () => (rnd = rnd * 16807 % 2147483647) / 1073741823 - 1, add = (t, d, f) => { const o = Math.round(t * sr), m = Math.min(x.length - o, Math.floor(d * sr)); for (let i = 0; i < m; i++) x[o + i] += f(i / sr); };
  for (const [kind, len] of plan) for (let b = 0; b < len; b++, bar++) {
    const T = bar * 4 * beat, ch = MINOR[bar % 4].map(v => root + v), hard = kind === 'hard', big = kind === 'chorus' || hard, drums = kind === 'drums', kick = kind !== 'break', mid = kind === 'verse';
    for (let q = 0; q < 4; q++) {
      const t = T + q * beat; if (kick) add(t, .25, s => .5 * Math.exp(-s * 14) * Math.sin(2 * Math.PI * (48 * s + 9 * (1 - Math.exp(-s * 35)))));
      if (kick && q % 2) add(t, .12, s => (drums ? .3 : .14) * Math.exp(-s * 28) * noise()); if (big || mid || drums) add(t + beat / 2, .05, s => (hard ? .2 : .08) * Math.exp(-s * 70) * noise());
      if (hard) for (const w of [.25, .75]) add(t + beat * w, .04, s => .14 * Math.exp(-s * 80) * noise());
      if (big || mid) add(t + beat / 2, beat * .45, s => .2 * Math.exp(-s * 5) * Math.sin(2 * Math.PI * hz(ch[0] - 24) * s));
    }
    if (drums) continue;
    for (const m of ch) { const f = hz(m), g = big ? .075 : kind === 'intro' ? .025 : .045; add(T, 4 * beat, s => g * Math.min(1, s * 30) * Math.min(1, (4 * beat - s) * 30) * (Math.sin(2 * Math.PI * f * s) + (big ? .5 * Math.sin(4 * Math.PI * f * s) : 0))); }
    if (big) [0, 2, 1, 2, 0, 1, 2, 1].forEach((k, i) => add(T + i * beat / 2, beat * .45, s => .11 * Math.exp(-s * 5) * Math.sin(2 * Math.PI * hz(ch[k] + 12) * s)));
  }
  return x;
}
// Half the rate, which is what the song study expects
export const half = x => new Float32Array(x.length >> 1).map((_, i) => (x[2 * i] + x[2 * i + 1]) / 2);
