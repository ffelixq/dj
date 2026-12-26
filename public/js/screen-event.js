// The Event screen: who the set is for and how the DJ likes to mix.
import { AGES, DARE, EVENTS, GENRES, hasGenre, isExplicit, leave, SHAPES } from './choose.js';
import { LENGTHS, night, summary } from './event-plan.js';
import { keep, music, my, screens, set, tube, view } from './state.js';
import { $, h, say } from './ui.js';
import { tube as decks } from './yt-decks.js';
import { songs } from './yt-songs.js';

const LINES = 160; // in the drawing of the night. Phones show every second one.
$('night').append(...Array.from({ length: LINES }, () => h('i')));
let part = 'crowd'; // the group of settings on screen
const YES = [['no', 'No'], ['yes', 'Yes']], names = o => Object.entries(o).map(([k, v]) => [k, v.name ?? v]);

// The songs of the music that is in use, and how a change to one is saved
const library = () => (tube() ? songs.all : music.songs), mark = (s, explicit) => (tube() ? songs.set(s.id, { explicit }) : music.save(Object.assign(s, { explicit })));
const SAID = { found: $('foundin').textContent, paid: $('paidnote').textContent };
function setup() {
  const yt = tube(); $('foundin').textContent = yt ? `Building a set puts your saved YouTube songs in order for this event${songs.search ? ', and finds more on YouTube when you have too few' : ''}. The Mix screen plays them one after another.` : SAID.found;
  $('paidnote').textContent = yt ? 'YouTube is for personal use, so its songs are not meant for a paid event. For one, switch to My files and Jamendo on the Music screen.' : SAID.paid; $('styles').hidden = $('learned').hidden = yt; $('tubestyle').hidden = !yt;
  const e = my.event, tick = (name, type, list, on, box = name) => { const f = $(box); f.replaceChildren(f.querySelector('legend'), ...list.map(([value, text]) => h('label', {}, h('input', { type, name, value, className: 'sr', checked: on(value) }), text))); }, one = (name, list, now, box) => tick(name, 'radio', list, v => v === String(now), box);
  one('type', names(EVENTS), e.type, 'types'); one('age', names(AGES), e.age, 'ages'); one('paid', YES, e.paid ? 'yes' : 'no'); one('clean', YES, e.clean ? 'yes' : 'no');
  for (const k of ['genres', 'avoid']) tick(k, 'checkbox', GENRES.map(g => [g, g]), v => e[k].includes(v));
  one('dare', names(DARE), e.dare); one('shape', names(SHAPES), e.shape); one('minutes', names(LENGTHS), e.minutes); marked();
  const f = $('setup').elements; for (const k of ['style', 'bars', 'play', 'tempo']) f[k].value = my.prefs[k];
  const top = Object.entries(my.prefs.learned).sort((a, b) => b[1] - a[1])[0], n = Object.values(my.prefs.learned).reduce((a, b) => a + b, 0);
  $('learned').replaceChildren(h('h2', {}, 'What the app has learned'), h('p', { className: 'quiet' }, n ? `Learned from ${n} ${n === 1 ? 'cut' : 'cuts'} you chose. Most often: ${top[0].toLowerCase()}.${n < 5 ? ' It starts to shape suggestions after 5.' : ''}` : 'Nothing yet. As you choose cuts, the app learns which parts you like.'), ...(n ? [h('button', { type: 'button', onclick: () => { my.prefs.learned = {}; keep(); setup(); $('learned').querySelector('h2').focus(); } }, 'Forget this')] : []));
  $('learned').querySelector('h2').tabIndex = -1;
  for (const b of $('parts').children) { const on = b.dataset.part === part; b.setAttribute('aria-pressed', on); $(`part-${b.dataset.part}`).hidden = !on; }
  // The drawing
  const plan = night(e, LINES), level = v => (v < .38 ? 'calm' : v < .62 ? 'medium' : 'high'), peak = plan.indexOf(Math.max(...plan)) / (LINES - 1);
  [...$('night').children].forEach((line, i) => { line.style.setProperty('--e', plan[i].toFixed(3)); });
  $('night').ariaLabel = `Planned energy: ${e.shape === 'steady' ? `${level(plan[0])} all the way through` : e.shape === 'waves' ? `in waves between ${level(Math.min(...plan))} and ${level(Math.max(...plan))}` : `${level(plan[0])} at the start, ${level(plan.at(-1))} at the end, highest ${peak < .5 ? 'at the start' : 'at the end'}`}.`;
  $('ending').textContent = LENGTHS[e.minutes] ?? `${e.minutes} minutes`; $('summary').textContent = summary(e);
}
$('parts').onclick = e => { const p = e.target.dataset.part; if (p) { part = p; setup(); } };
// Lets the DJ mark songs as explicit. The app cannot hear lyrics, so nothing else is claimed.
function marked() {
  const n = library().filter(isExplicit).length; $('marks').textContent = `Mark explicit songs${n ? `, ${n} marked` : ''}`;
  if (!$('marks').parentElement.open) return;
  const q = $('markfind').value.trim().toLowerCase(), list = library().filter(s => `${s.title} ${s.artist}`.toLowerCase().includes(q)).sort((a, b) => isExplicit(b) - isExplicit(a) || a.title.localeCompare(b.title));
  $('marklist').replaceChildren(...(list.length ? list.slice(0, 50).map(s => h('li', {}, h('label', { className: 'check' }, h('input', { type: 'checkbox', checked: isExplicit(s), onchange: async e => { e.stopPropagation(); try { await mark(s, e.target.checked); } catch (x) { say(x.message); } if (set.now) set.suggest(); $('marks').textContent = `Mark explicit songs, ${library().filter(isExplicit).length} marked`; } }), h('span', {}, s.title, s.artist && h('span', { className: 'quiet' }, ` by ${s.artist}`))))) : [h('li', { className: 'quiet' }, library().length ? 'No song matches.' : 'Your library is empty. Add music first.')]), list.length > 50 && h('li', { className: 'quiet' }, 'Showing the first 50. Type a title to find others.') || '');
}
$('marks').parentElement.ontoggle = marked; $('markfind').oninput = marked; $('markfind').onchange = e => e.stopPropagation();
$('setup').onchange = ({ target: t }) => {
  if (!making) $('making').hidden = true; // news about an earlier set
  if (t.name === 'type') { my.event.type = t.value; my.event.genres = [...EVENTS[t.value].genres]; }
  else if (t.name === 'genres' || t.name === 'avoid') { const other = t.name === 'genres' ? 'avoid' : 'genres'; my.event[t.name] = t.checked ? [...my.event[t.name], t.value] : my.event[t.name].filter(g => g !== t.value); if (t.checked) my.event[other] = my.event[other].filter(g => g !== t.value); }
  else if (t.name === 'paid' || t.name === 'clean') my.event[t.name] = t.value === 'yes'; else if (t.name in my.event) my.event[t.name] = t.value; else my.prefs[t.name] = t.value;
  const { name, value } = t; keep(); setup(); document.querySelector(`#setup [name=${name}]${t.type === 'radio' || t.type === 'checkbox' ? `[value="${value}"]` : ''}`)?.focus();
};
$('setup').onsubmit = e => e.preventDefault();
$('pick').onclick = () => view(library().length ? 'booth' : 'music');

// With YouTube: orders the saved songs for the event. With the Google key it first finds more when there are too few.
async function buildTube() {
  const wanted = my.event.genres.length ? my.event.genres : ['Pop', 'House', 'Funk']; let added = 0; my.event.tubelist = null; keep(); if (songs.search === null) await songs.start();
  let plan = decks.plan(); const goal = Number(my.event.minutes) * 60;
  if (songs.search && plan.seconds < goal * .9) {
    const lists = [], room = Math.min(20, Math.ceil((goal - plan.seconds) / 210)); let why = '';
    for (const g of wanted.slice(0, 3)) { progress('Finding songs on YouTube', g); try { lists.push((await songs.ask('search?' + new URLSearchParams({ q: `${g} hits official video` }))).songs.filter(v => v.seconds >= 90 && v.seconds <= 480 && !songs.get(v.id) && !(my.event.clean && isExplicit(v))).map(v => ({ ...v, g }))); } catch (e) { why = e.message; break; } }
    const some = []; for (let i = 0; i < 25; i++) for (const l of lists) if (l[i] && some.length < room && !some.some(v => v.id === l[i].id)) some.push(l[i]);
    for (const v of some) songs.put(v); if (some.length) await songs.keep(...some.map(v => songs.get(v.id))); added = some.length; songs.facts(); plan = decks.plan(); if (!plan.songs.length && why) throw new Error(why);
  }
  if (plan.songs.length < 2) throw new Error(songs.all.length < 2 ? 'Save at least two YouTube songs in Music first.' : 'Fewer than two of your songs suit this event. Add more in Music, or change the genres you never play.');
  if (decks.playing && !confirm('Stop what is playing and start this set?')) return progress('The set was not started', '', 1, 1);
  const n = Math.round(plan.seconds / 60); my.prefs.ytauto = true; keep(); view('booth'); decks.begin(plan.songs.map(s => s.id)); progress(`Planned ${counted(plan.songs.length)}, about ${counted(n, 'minute')}`, `${added ? `${counted(added)} came from YouTube. ` : ''}${n < Number(my.event.minutes) * .9 ? 'Save more songs to fill the whole set.' : ''}`.trim(), 1, 1);
}
// Finds songs for the event, starts as soon as two are ready, and keeps adding while it plays.
// The steps show here until the music starts, then at the top of the Mix screen, and stay here if the DJ comes back.
let making = null; // { step, detail, at, of } while songs are being added
function progress(step, detail = '', at, of) {
  making = { step, detail, at, of }; $('making').hidden = false; $('step').textContent = step; $('detail').textContent = detail;
  const bar = $('bar'); bar.hidden = at === undefined && of === 0; if (of) { bar.max = of; bar.value = at; } else bar.removeAttribute('value');
  say($('event').hidden ? `${step}${detail ? `. ${detail}` : ''}` : ''); // on this screen the steps have their own place
}
const counted = (n, one = 'song') => `${n} ${n === 1 ? one : one + 's'}`;
// Other news while songs are added ("Studying ...") must not hide how far the set is
music.addEventListener('change', e => { if (e.detail && making?.of) queueMicrotask(() => making?.of && progress(making.step, making.detail, making.at, making.of)); });
// About how many minutes the songs that fit this event last, at the length the DJ plays each one
function lasting() {
  const e = my.event, fit = set.songs().filter(s => s.track && !s.hidden && !e.avoid.some(g => hasGenre(s, g)) && !(e.paid && s.licence?.commercial === false) && !(e.clean && isExplicit(s)));
  return Math.round(fit.reduce((n, s) => n + leave(s.track, 0, my.prefs.play) * s.track.bar, 0) / 60);
}
// How many new songs to add: enough to fill the set, between 10 and 40, because each one is downloaded and studied
const needed = () => Math.max(10, Math.min(40, Math.ceil((Number(my.event.minutes) - lasting()) / { short: 1, medium: 2, long: 3, full: 3.5 }[my.prefs.play])));
$('build').onclick = async () => {
  const b = $('build'); if (making) return;
  if (tube()) { b.disabled = true; try { await buildTube(); } catch (e) { progress('The set was not built', e.message, undefined, 0); } finally { making = null; b.disabled = false; } return; }
  b.disabled = true; b.textContent = 'Building your set'; set.auto = true; my.event.playlist = null; // a built set uses the whole library
  let added = 0; const missed = [];
  try {
    progress('Finding songs for your event'); $('making').scrollIntoView({ block: 'nearest' }); await set.open();
    const wanted = my.event.genres.length ? my.event.genres : ['House', 'Pop', 'Funk'], tags = { 'Drum and bass': 'drumnbass', 'Hip hop': 'hiphop', 'R&B': 'rnb', EDM: 'electronic' };
    let started = false; const begin = async () => { if (!started && music.songs.length >= 2) { started = true; if (!$('event').hidden) view('booth'); if (set.now) set.suggest(); else await set.start(); } }; // a set that is already playing carries on and gets the new songs
    const lists = await Promise.allSettled(wanted.slice(0, 4).map(g => music.search(tags[g] ?? g.toLowerCase(), { tag: true, paid: my.event.paid }))), found = [];
    // The genre that found a song is kept, because Jamendo does not always list it
    for (let i = 0; i < 40; i++) lists.forEach((l, k) => { const s = l.value?.[i]; if (s && !(my.event.clean && isExplicit(s)) && !found.some(f => f.id === s.id) && !music.twin({ ...s, key: s.id })) found.push({ ...s, genres: [...new Set([...s.genres, wanted[k]])] }); });
    if (!found.length && music.songs.length < 2) throw new Error(lists.find(l => l.reason)?.reason.message ?? 'No songs were found. Choose other genres, or add your own files.');
    const some = found.slice(0, needed()), next = s => progress(`Adding song ${some.indexOf(s) + 1} of ${some.length}`, `${s.title}${s.artist ? ` by ${s.artist}` : ''}${music.songs.length < 2 ? '. The music starts when two songs are ready.' : ''}`, some.indexOf(s), some.length);
    if (some.length) next(some[0]); await begin();
    for (const s of some) { next(s); try { if (await music.addFound(s)) added++; } catch (e) { missed.push(`Skipped ${s.title}. ${e.message}`); } await begin(); if (set.now) set.suggest(); }
    if (!started) throw new Error(`Only ${counted(music.songs.length)} could be added, and a set needs two. ${missed[0] ?? 'Choose other genres, or add your own files.'}`);
    const minutes = lasting(), short = minutes < Number(my.event.minutes) * .9;
    progress(`${added ? `Added ${counted(added)}` : 'No new songs were found'}. Your library has ${music.songs.length}`, `${short ? `The songs that fit last about ${counted(minutes, 'minute')}. Add more in Music to fill the set.` : ''}${missed.length ? ` ${missed.join(' ')}` : ''}`.trim(), 1, 1);
  } catch (e) { progress('The set was not built', e.message, undefined, 0); } finally { making = null; b.disabled = false; b.textContent = 'Build and play a set'; }
};
screens.event = () => { if (making) say(''); setup(); }; // the steps are shown on the screen itself
