// The crowd buttons on the Mix screen, the review after a set, past sets, and "Why does this matter?".
import { EVENTS } from './choose.js';
import { evidence, partAt, review, reviewText } from './crowd.js';
import { explain, LESSONS } from './lessons.js';
import { crowd, music, my, screens, set, view } from './state.js';
import * as store from './store.js';
import { $, h, say } from './ui.js';

const save = () => store.put('settings', { live: crowd.live, past: crowd.past }, 'sets').catch(() => {});
store.get('settings', 'sets').then(s => { crowd.load(s); if (s?.live) save(); sets(); }).catch(() => {});

// What people are hearing right now. In the second half of a mix that is the new song.
function heard() {
  const c = set.coming, into = c && c.style !== 'cut' && (c.style === 'hand' ? c.x > .5 : set.clock > ((c.begin ?? c.land) + c.land) / 2), v = into ? c.voice : set.now;
  return v && { song: v.item.song, track: v.item.track, place: v.line.song(set.clock), turn: set.played.length + (into ? 1 : 0) };
}
let answer = null; // what the last tap did
// A song the app chose can change. A song the DJ chose never does.
function rechoose() {
  const n = set.next, top = set.list.find(p => !p.song.broken); if (!n?.byApp || set.busy || !top || top.song.id === n.song.id) return false;
  if (n.plan && Math.min(n.plan.start, n.plan.begin) - set.clock < 10) return false; // too close to swap safely
  set.clear(); set.choose(top.song, { byApp: true }); return true;
}
function tap(kind) {
  const now = heard(), t = now && crowd.tap(kind, now); if (!t) return;
  const why = kind === 'losing' && evidence(t, crowd.taps, music.songs, { song: now.song, played: set.played, through: set.through, goal: set.goal }, my.event);
  set.suggest(); const swapped = kind === 'losing' && rechoose(), mine = set.next && !set.next.byApp;
  const move = why && { genre: `Suggestions now move away from ${why.genre}`, energy: `Suggestions now get ${why.up > 0 ? 'livelier' : 'calmer'}`, era: `Suggestions now move to ${why.aim < t.song.year ? 'older' : 'newer'} songs` }[why.way];
  say(''); if (kind === 'losing') screens.booth.open('songs');
  answer = { kind, text: kind === 'working' ? `Noted: ${t.song.title} is working. The next songs stay close to it.` : `${move ? `${move}, because ${why.because}.` : 'Noted, but your library has nothing clearly different to offer. Add more music.'}${swapped ? ' The app changed its next song.' : mine ? ` You chose ${set.next.song.title}, so it stays next.` : ''}` };
  draw();
}
// Mixes at the next good point. Without a next song it takes the best one.
export async function mixOut() {
  if (set.busy) return say('A mix is already happening.');
  if (set.state !== 'playing') return say('Press Resume first.');
  const top = set.list.find(p => !p.song.broken);
  if (!set.next) { if (!top) return say('No other song fits right now. Add more music.'); await set.choose(top.song, { byApp: true }); }
  for (let i = 0; i < 100 && set.next && !set.next.item; i++) await new Promise(ok => setTimeout(ok, 100));
  if (!set.next?.item) return; set.mixNow(); if (answer) answer.text = `Mixing into ${set.next?.song.title ?? 'the next song'} at the next good point.`; answer && (answer.kind = 'done'); draw();
}
function undo() { const t = crowd.undo(); answer = null; if (!t) return; set.suggest(); rechoose(); say(`Undone. The tap on ${t.song.title} no longer counts.`); draw(); $('crowd').querySelector('button')?.focus(); }

const working = h('button', { className: 'feel', onclick: () => tap('working') }, 'Working'), losing = h('button', { className: 'feel', onclick: () => tap('losing') }, 'Losing them'), reply = h('p', { role: 'status' }), extra = h('div', { className: 'acts' });
$('crowd').append(working, losing); $('answer').append(reply, extra);
let was = '';
function draw() {
  const on = !!set.now; $('crowd').hidden = !on; if (!on) answer = null;
  const text = answer?.text ?? '', tapped = crowd.taps.length > 0 && (!!answer || crowd.taps.at(-1).song.id === set.now?.item.song.id); $('answer').hidden = !on || !text && !tapped; if (reply.textContent !== text) reply.textContent = text; reply.hidden = !text;
  working.classList.toggle('chosen', answer?.kind === 'working'); losing.classList.toggle('chosen', answer?.kind === 'losing');
  const key = `${answer?.kind}${tapped}${set.busy}`; if (key === was) return; was = key;
  extra.replaceChildren(...[answer?.kind === 'losing' && h('button', { disabled: set.busy, onclick: mixOut }, 'Mix out now'), tapped && h('button', { onclick: undo }, 'Undo last tap')].filter(Boolean));
}

const date = s => new Date(s.at).toLocaleString([], { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
export function report(s, tag = 'h3') {
  const r = review(s), list = (name, rows, none) => [h(tag, {}, name), rows.length ? h('ul', { className: 'told' }, rows.map(x => h('li', {}, h('strong', {}, x.title), h('span', { className: 'quiet' }, ` ${x.text}`)))) : h('p', { className: 'quiet' }, none)];
  return [h('div', { className: 'two' }, h('div', {}, list('What worked', r.worked, 'You did not tap Working in this set.')), h('div', {}, list('Where you lost them', r.lost, 'You did not tap Losing them in this set.'))),
    h(tag, {}, 'What was played'), h('ol', { className: 'told' }, r.songs.map(x => h('li', {}, x.title, x.artist && h('span', { className: 'quiet' }, ` by ${x.artist}`)))),
    h('div', { className: 'acts' }, h('button', { ariaLabel: `Copy the review of ${s.name}, ${date(s)}`, onclick: async () => { try { await navigator.clipboard.writeText(reviewText(s, date(s))); say('Copied the review.'); } catch { say('The browser blocked copying.'); } } }, 'Copy'),
      h('button', { ariaLabel: `Delete ${s.name}, ${date(s)}`, onclick: () => { if (!confirm('Delete this set from your past sets?')) return; if (fresh === s) { fresh = null; $('review').replaceChildren(); } crowd.forget(s.id); say('Deleted.'); } }, 'Delete'))];
}
export const size = s => { const r = review(s); return `${r.minutes} ${r.minutes === 1 ? 'minute' : 'minutes'}, ${s.songs.length} ${s.songs.length === 1 ? 'song' : 'songs'}`; };
let fresh = null; const opened = new Set(), places = [$('sets')];
export const pastSets = box => { places.push(box); sets(); }; // the YouTube side shows them too
function sets() { for (const box of places) {
  box.hidden = !crowd.past.length; box.querySelector('summary').textContent = `Past sets, ${crowd.past.length}`;
  box.querySelector('div').replaceChildren(...crowd.past.map(s => h('details', { open: opened.has(s.id), ontoggle: e => { e.target.open ? opened.add(s.id) : opened.delete(s.id); } }, h('summary', {}, `${s.name}, ${date(s)}`), h('p', { className: 'quiet' }, size(s)), report(s))));
} }
set.addEventListener('played', () => {
  if (set.played.length === 1) { crowd.begin(EVENTS[my.event.type]?.name ?? 'Set'); fresh = null; answer = null; $('review').replaceChildren(); }
  crowd.played(set.played.at(-1)); if (answer && answer.kind !== 'losing') answer = null; else if (answer) answer = { kind: 'done', text: 'The new song is on. Tap again if anything changes.' }; draw();
});
set.addEventListener('change', () => {
  if (set.state === 'idle' && crowd.live && !crowd.live.tube) { fresh = crowd.end(); $('review').replaceChildren(...(fresh ? [h('h2', {}, 'How the set went'), h('p', { className: 'quiet' }, `${fresh.name}, ${size(fresh)}. It is kept in Past sets below.`), ...report(fresh)] : [])); }
  draw();
});
crowd.addEventListener('change', () => { save(); sets(); });
draw(); sets();

// One plain sentence for each reason, with the lesson that teaches it
const asked = new Set();
export function whys(p) {
  const list = [...new Map(p.reasons.map(explain).filter(Boolean).map(x => [x.text, x])).values()]; if (!list.length) return null;
  return h('details', { className: 'why', open: asked.has(p.song.id), ontoggle: e => { e.target.open ? asked.add(p.song.id) : asked.delete(p.song.id); } }, h('summary', {}, 'Why does this matter?', h('span', { className: 'sr' }, ` ${p.song.title}`)),
    h('ul', {}, list.map(x => h('li', {}, x.text, ' ', h('button', { type: 'button', className: 'text', onclick: () => { screens.learn.lesson = x.lesson; view('learn'); } }, `Lesson: ${LESSONS.find(l => l.id === x.lesson).title.toLowerCase()}`)))));
}
