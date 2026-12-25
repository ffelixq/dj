// The playlists on the Music screen.
import { keep, music, my, set, view } from './state.js';
import { $, h, say, time } from './ui.js';

let open = null, order = null; // the playlist being edited, and the one being played in order
export const opened = () => music.lists.get(open);
const inside = p => p.songs.map(id => music.songs.find(s => s.id === id)).filter(Boolean);
const button = (k, props, text) => { const b = h('button', { type: 'button', ...props }, text); b.dataset.k = k; return b; };
const safe = work => async e => { e?.preventDefault?.(); try { await work(e); } catch (x) { say(x.message); } };

export function drawPlaylists() {
  const box = $('playlists'), at = box.contains(document.activeElement) ? document.activeElement.dataset.k : null, typed = $('newlist')?.value ?? '', name = $('listname'), renamed = name && name.value !== name.defaultValue ? { list: name.dataset.list, text: name.value } : null;
  box.replaceChildren(h('h2', {}, 'Playlists'), music.lists.all.length ? h('ol', { className: 'rows' }, music.lists.all.map(row)) : h('p', { className: 'quiet', style: 'margin-bottom:12px' }, 'Make a playlist, then add songs to it from your library below.'),
    h('form', { className: 'acts new', onsubmit: safe(async () => { const p = await music.lists.create($('newlist').value); $('newlist').value = ''; open = p.id; music.tell(); say(`Made ${p.name}. Add songs to it from your library below.`); }) }, h('input', { type: 'text', id: 'newlist', ariaLabel: 'Name of the new playlist', placeholder: 'Name', maxLength: 60, value: typed, 'data-k': 'newlist' }), h('button', {}, 'Create playlist')));
  if (renamed?.list === open && $('listname')) $('listname').value = renamed.text;
  if (at) { const all = [...box.querySelectorAll('[data-k]')], same = all.find(b => b.dataset.k === at); (same && !same.disabled ? same : all.find(b => b.dataset.k === at.replace(/^(up|down) /, m => (m === 'up ' ? 'down ' : 'up ')) && !b.disabled) ?? all.find(b => b.dataset.k === `open ${open}`))?.focus(); }
}
function row(p) {
  const songs = inside(p), only = my.event.playlist === p.id, here = open === p.id, n = songs.length;
  return h('li', {}, h('div', {}, h('div', { className: 't' }, p.name), h('div', { className: 'quiet' }, n ? `${n} ${n === 1 ? 'song' : 'songs'}, ${time(songs.reduce((t, s) => t + s.seconds, 0))}` : 'No songs yet', only && '. The app only suggests songs from this playlist.')),
    h('div', { className: 'acts' }, button(`start ${p.id}`, { disabled: !n, ariaLabel: `Play this playlist: ${p.name}`, onclick: () => start(p) }, 'Play this playlist'),
      button(`only ${p.id}`, { disabled: !n && !only, ariaPressed: String(only), ariaLabel: `Only use this playlist: ${p.name}`, className: only ? 'solid' : '', onclick: () => { my.event.playlist = only ? null : p.id; keep(); music.tell(); say(only ? 'Suggestions use your whole library again.' : `Suggestions now only use ${p.name}.`); } }, 'Only use this playlist'),
      button(`open ${p.id}`, { ariaExpanded: String(here), ariaLabel: `${here ? 'Close' : 'Edit'} ${p.name}`, onclick: () => { open = here ? null : p.id; music.tell(); } }, here ? 'Close' : 'Edit')),
    here && h('div', { className: 'panel' },
      h('form', { className: 'fields', onsubmit: safe(async () => { const name = $('listname').value; $('listname').value = $('listname').defaultValue; await music.lists.rename(p.id, name); say('Playlist renamed.'); }) }, h('label', {}, 'Name', h('input', { type: 'text', id: 'listname', defaultValue: p.name, maxLength: 60, 'data-list': p.id, 'data-k': 'listname' })), h('button', {}, 'Rename'),
        button(`delete ${p.id}`, { onclick: safe(async () => { if (!confirm(`Delete the playlist ${p.name}? Its songs stay in your library.`)) return; open = null; if (order === p.id) order = null; if (my.event.playlist === p.id) { my.event.playlist = null; keep(); } await music.lists.remove(p.id); say(`Deleted ${p.name}. Its songs are still in your library.`); }) }, 'Delete playlist')),
      n ? h('ol', { className: 'rows' }, songs.map((s, i) => h('li', {}, h('div', {}, h('div', { className: 't' }, `${i + 1}. ${s.title}`), h('div', { className: 'quiet' }, `${s.artist || 'Your file'}, ${time(s.seconds)}`)), h('div', { className: 'acts' },
        button(`up ${s.id}`, { disabled: !i, ariaLabel: `Move ${s.title} up`, onclick: safe(() => step(p, s, -1)) }, 'Up'), button(`down ${s.id}`, { disabled: i === n - 1, ariaLabel: `Move ${s.title} down`, onclick: safe(() => step(p, s, 1)) }, 'Down'), button(`take ${s.id}`, { ariaLabel: `Take ${s.title} out of ${p.name}`, onclick: safe(async () => { await music.lists.take(p.id, s.id); say(`Took ${s.title} out of ${p.name}.`); }) }, 'Take out'))))) : h('p', {}, 'Press Add to playlist next to a song in your library below.')));
}
async function step(p, s, by) { await music.lists.move(p.id, s.id, by); say(`${s.title} is now number ${p.songs.indexOf(s.id) + 1}.`); }

// Plays a playlist from the top. Each next song is put on the free deck, and the DJ can still choose another.
const allowed = s => !(my.event.paid && s.licence?.commercial === false);
async function start(p) {
  if (set.now && !confirm(`Stop the set that is playing and start ${p.name}?`)) return;
  const first = (music.forEvent(my.event), inside(p).find(allowed)); if (!first) return say('No song in this playlist allows paid events.');
  my.event.playlist = p.id; keep(); order = p.id; view('booth');
  try { await set.start(first); } catch { order = null; /* the set already said why */ }
}
set.addEventListener('played', () => {
  const p = music.lists.get(order); if (!p) return; const now = set.now?.item.song;
  if (set.played.length === 1 && now && now.id !== inside(p).find(allowed)?.id) { order = null; return; } // another set was started
  const next = inside(p).find(s => allowed(s) && !s.broken && !set.played.some(q => q.id === s.id)); if (next) set.choose(next, { byApp: true }); else set.say(`That was the last song of ${p.name}. Turn off "Only use this playlist" in Music to hear others.`);
});
