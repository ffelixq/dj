// The filter buttons on the Music screen: all songs, favourites and each playlist, and the tools for the playlist that is open.
import { keep, music, my, set, view } from './state.js';
import { copiesOf } from './copies.js';
import { $, h, say, time } from './ui.js';

// pick: 'all', 'own' (the DJ's own files), 'liked' or the id of a playlist. mode: '' shows its songs, 'add' chooses songs for it, 'edit' changes it.
export const shelf = { pick: 'all', mode: '', naming: false, draw() {} };
let order = null; // the playlist being played in order
const isOwn = s => copiesOf(s).some(c => c.source === 'own');
const files = () => music.lists.all.filter(p => !p.tube); // lists of YouTube songs are on the YouTube side
export const opened = () => music.lists.get(shelf.pick);
export const inside = p => { const by = new Map(music.songs.map(s => [s.id, s])); return p.songs.map(id => by.get(id)).filter(Boolean); };
// The songs to show, before searching and filtering
export const listed = () => { const p = opened(); return shelf.pick === 'own' ? music.songs.filter(isOwn) : shelf.pick === 'liked' ? music.songs.filter(s => s.liked) : p && shelf.mode !== 'add' ? inside(p) : music.songs; };
const button = (k, props, text) => { const b = h('button', { type: 'button', ...props }, text); b.dataset.k = k; return b; };
const safe = work => async e => { e?.preventDefault?.(); try { await work(e); } catch (x) { say(x.message); } };
const go = (pick, mode = '') => { Object.assign(shelf, { pick, mode, naming: false }); shelf.draw(); };

// Draws again, keeping the keyboard where it was and any name being typed
function redraw(box, kids, spare) {
  const at = box.contains(document.activeElement) ? document.activeElement.dataset.k : null, name = box.querySelector('input'), typed = name && name.value !== name.defaultValue ? { k: name.dataset.k, text: name.value } : null;
  box.replaceChildren(...kids.filter(Boolean)); const all = [...box.querySelectorAll('[data-k]')], find = k => all.find(b => b.dataset.k === k && !b.disabled);
  if (typed && find(typed.k)) find(typed.k).value = typed.text;
  if (at) (find(at) ?? find(at.replace(/^(up|down) /, m => (m === 'up ' ? 'down ' : 'up '))) ?? find(spare))?.focus();
}
export function drawPlaylists() {
  if (!['all', 'own', 'liked'].includes(shelf.pick) && !opened()) Object.assign(shelf, { pick: 'all', mode: '' });
  const chip = (pick, name) => button(`list ${pick}`, { ariaPressed: String(shelf.pick === pick), onclick: () => go(pick) }, name);
  redraw($('lists'), [chip('all', 'All songs'), music.songs.some(isOwn) && chip('own', 'My files'), chip('liked', 'Favourites'), ...files().map(p => chip(p.id, p.name)), button('new', { className: 'text', ariaExpanded: String(shelf.naming), onclick: () => { shelf.naming = !shelf.naming; shelf.draw(); $('newlist')?.focus(); } }, 'New playlist')], `list ${shelf.pick}`);
  const p = opened(), only = my.event.playlist && music.lists.get(my.event.playlist);
  redraw($('listtools'), [shelf.naming && naming(), p && tools(p), only && only !== p && h('p', { className: 'note' }, `The app only suggests songs from ${only.name}. `, button('whole', { className: 'text', onclick: () => limit(null) }, 'Use all my songs'))], 'edit');
  $('listtools').hidden = !$('listtools').children.length;
}
const naming = () => h('form', { className: 'group name', onsubmit: safe(async () => { const p = await music.lists.create($('newlist').value); $('newlist').value = ''; go(p.id, 'add'); say(`Made ${p.name}. Now choose its songs.`); }) }, h('label', {}, 'Name of the new playlist', h('input', { type: 'text', id: 'newlist', maxLength: 60, 'data-k': 'newlist' })), h('button', {}, 'Create playlist'));
function limit(p) { my.event.playlist = p?.id ?? null; keep(); drawPlaylists(); say(p ? `Suggestions now only use ${p.name}.` : 'Suggestions use your whole library again.'); }

function tools(p) {
  const songs = inside(p), n = songs.length, only = my.event.playlist === p.id;
  if (shelf.mode === 'add') return h('div', { className: 'head group' }, h('p', {}, h('strong', {}, `Choose songs for ${p.name}. `), `${n} so far.`), button('done', { className: 'chosen', onclick: () => go(p.id) }, 'Done'));
  if (shelf.mode === 'edit') return edit(p, songs);
  return h('div', { className: 'acts' }, n > 0 && button('start', { ariaLabel: `Play this playlist: ${p.name}`, onclick: () => start(p) }, 'Play this playlist'), button('add', { onclick: () => go(p.id, 'add') }, 'Add songs'),
    (n > 0 || only) && button('only', { ariaPressed: String(only), ariaLabel: `Only use this playlist: ${p.name}`, onclick: () => limit(only ? null : p) }, 'Only use this playlist'), button('edit', { className: 'text', ariaLabel: `Edit ${p.name}`, onclick: () => go(p.id, 'edit') }, 'Edit playlist'),
    n > 0 && h('span', { className: 'quiet' }, time(songs.reduce((t, s) => t + s.seconds, 0)), only && '. The app only suggests songs from this playlist.'));
}
function edit(p, songs) {
  return h('div', { className: 'group' }, h('div', { className: 'head' }, h('h2', {}, `Edit ${p.name}`), button('done', { className: 'chosen', onclick: () => go(p.id) }, 'Done')),
    h('form', { className: 'name', onsubmit: safe(async () => { const box = $('listname'), name = box.value; box.value = box.defaultValue; await music.lists.rename(p.id, name); say('Playlist renamed.'); }) }, h('label', {}, 'Name', h('input', { type: 'text', id: 'listname', defaultValue: p.name, maxLength: 60, 'data-k': `name ${p.id}` })), h('button', {}, 'Rename'),
      button('delete', { className: 'text', onclick: safe(async () => { if (!confirm(`Delete the playlist ${p.name}? Its songs stay in your library.`)) return; if (order === p.id) order = null; if (my.event.playlist === p.id) { my.event.playlist = null; keep(); } await music.lists.remove(p.id); go('all'); say(`Deleted ${p.name}. Its songs are still in your library.`); }) }, 'Delete playlist')),
    songs.length > 0 && h('ol', { className: 'rows' }, songs.map((s, i) => h('li', {}, h('div', {}, h('div', { className: 't' }, `${i + 1}. ${s.title}`), h('div', { className: 'quiet' }, `${s.artist || 'Your file'}, ${time(s.seconds)}`)), h('div', { className: 'acts' },
      button(`up ${s.id}`, { disabled: !i, ariaLabel: `Move ${s.title} up`, onclick: safe(() => step(p, s, -1)) }, 'Up'), button(`down ${s.id}`, { disabled: i === songs.length - 1, ariaLabel: `Move ${s.title} down`, onclick: safe(() => step(p, s, 1)) }, 'Down'), button(`take ${s.id}`, { ariaLabel: `Take ${s.title} out of ${p.name}`, onclick: safe(async () => { await music.lists.take(p.id, s.id); say(`Took ${s.title} out of ${p.name}.`); }) }, 'Take out'))))));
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
