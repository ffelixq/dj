// The Event screen: who the set is for and how the DJ likes to mix.
import { AGES, EVENTS, GENRES, SHAPES } from './choose.js';
import { keep, music, my, screens, set, view } from './state.js';
import { $, h, say } from './ui.js';

function setup() {
  const tick = (box, name, type, list, on) => { const f = $(box); f.replaceChildren(f.querySelector('legend'), ...list.map(([value, text]) => h('label', {}, h('input', { type, name, value, checked: on(value) }), text))); };
  tick('types', 'type', 'radio', Object.entries(EVENTS).map(([k, v]) => [k, v.name]), v => v === my.event.type);
  tick('ages', 'age', 'radio', Object.entries(AGES).map(([k, v]) => [k, v.name]), v => v === my.event.age);
  tick('genres', 'genres', 'checkbox', GENRES.map(g => [g, g]), v => my.event.genres.includes(v));
  tick('avoid', 'avoid', 'checkbox', GENRES.map(g => [g, g]), v => my.event.avoid.includes(v));
  const f = $('setup').elements; f.shape.replaceChildren(...Object.entries(SHAPES).map(([value, t]) => h('option', { value }, t)));
  f.shape.value = my.event.shape; f.minutes.value = my.event.minutes; f.paid.checked = my.event.paid; for (const k of ['style', 'bars', 'play', 'tempo']) f[k].value = my.prefs[k];
  const top = Object.entries(my.prefs.learned).sort((a, b) => b[1] - a[1])[0], n = Object.values(my.prefs.learned).reduce((a, b) => a + b, 0);
  $('learned').replaceChildren(...(n ? [`Learned from ${n} ${n === 1 ? 'cut' : 'cuts'} you chose. Most often: ${top[0].toLowerCase()}. ${n < 5 ? 'It starts to shape suggestions after 5. ' : ''}`, h('button', { type: 'button', onclick: () => { my.prefs.learned = {}; keep(); setup(); } }, 'Forget this')] : ['As you choose cuts, the app learns which parts you like.']));
}
$('setup').onchange = ({ target: t }) => {
  if (t.name === 'type') { my.event.type = t.value; my.event.genres = [...EVENTS[t.value].genres]; }
  else if (t.name === 'genres' || t.name === 'avoid') { const other = t.name === 'genres' ? 'avoid' : 'genres'; my.event[t.name] = t.checked ? [...event[t.name], t.value] : my.event[t.name].filter(g => g !== t.value); if (t.checked) my.event[other] = my.event[other].filter(g => g !== t.value); }
  else if (t.name === 'paid') my.event.paid = t.checked; else if (t.name in my.event) my.event[t.name] = t.value; else my.prefs[t.name] = t.value;
  const { name, value } = t; keep(); setup(); document.querySelector(`#setup [name=${name}]${t.type === 'radio' || t.type === 'checkbox' && name !== 'paid' ? `[value="${value}"]` : ''}`)?.focus();
};
$('setup').onsubmit = e => e.preventDefault();
$('pick').onclick = () => view(music.songs.length ? 'booth' : 'music');

// Finds songs for the event, starts as soon as two are ready, and keeps adding while it plays
$('build').onclick = async () => {
  const b = $('build'); b.disabled = true; set.auto = true; my.event.playlist = null; // a built set uses the whole library
  try {
    await set.open(); view('booth');
    const wanted = my.event.genres.length ? my.event.genres : ['House', 'Pop', 'Funk'], tags = { 'Drum and bass': 'drumnbass', 'Hip hop': 'hiphop', 'R&B': 'rnb', EDM: 'electronic' };
    say('Finding songs for your event');
    const lists = await Promise.allSettled(wanted.slice(0, 4).map(g => music.search(tags[g] ?? g.toLowerCase(), { tag: true, paid: my.event.paid }))), found = [];
    // The genre that found a song is kept, because Jamendo does not always list it
    for (let i = 0; i < 40; i++) lists.forEach((l, k) => { const s = l.value?.[i]; if (s && !found.some(f => f.id === s.id) && !music.twin({ ...s, key: s.id })) found.push({ ...s, genres: [...new Set([...s.genres, wanted[k]])] }); });
    if (!found.length && music.songs.length < 2) throw new Error(lists.find(l => l.reason)?.reason.message ?? 'No songs were found. Choose other genres, or add your own files.');
    let started = false; const begin = async () => { if (!started && music.songs.length >= 2) { started = true; await set.start(); } }; await begin();
    for (const s of found.slice(0, 10)) { try { await music.addFound(s); } catch (e) { say(`Skipped ${s.title}. ${e.message}`); } await begin(); if (set.now) set.suggest(); }
    say(`${music.songs.length} songs are ready.`);
  } catch (e) { say(e.message); } finally { b.disabled = false; }
};
screens.event = setup;
