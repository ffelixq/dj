// The Music screen: add songs, search for new ones and look after the library.
import { music, my, screens, set, view } from './state.js';
import { $, credit, facts, h, say, time } from './ui.js';

let found = [];
const working = new Set();
async function add(s) { working.add(s.id); results(); try { const r = await music.addFound(s); if (r) say(`Added ${s.title}.`); } catch (e) { say(`Could not add ${s.title}. ${e.message}`); } working.delete(s.id); results(); if (set.now) set.suggest(); }
function results() { $('found').replaceChildren(...found.map(s => { const have = music.twin({ ...s, key: s.id }); return h('li', {}, h('div', {}, h('div', { className: 't' }, s.title), h('div', { className: 'quiet' }, credit({ ...s, source: 'jamendo' }), `, ${time(s.seconds)}${s.genres.length ? ', ' + s.genres.slice(0, 2).join(', ') : ''}`)), h('button', { disabled: !!have || working.has(s.id), onclick: () => add(s), ariaLabel: `Add ${s.title}` }, have ? 'Added' : working.has(s.id) ? 'Studying' : 'Add')); })); }
let asked = 0;
$('find').onsubmit = async e => { e.preventDefault(); const q = $('q').value.trim(), me = ++asked; if (!q) return say('Type an artist, song or genre first.'); say('Searching'); try { const r = await music.search(q, { paid: my.event.paid }); if (me !== asked) return; found = r; results(); say(r.length ? `${r.length} songs found.` : 'No songs found. Try a broader word.'); } catch (x) { if (me === asked) say(x.message); } };
$('files').onchange = async e => { const list = [...e.target.files]; e.target.value = ''; let ok = 0; const bad = []; await Promise.all(list.map(f => music.addFile(f).then(r => { if (r) ok++; }).catch(x => bad.push(`${f.name}: ${x.message}`)))); if (bad.length) say(`Added ${ok}. Could not add ${bad.join(' ')}`); else if (ok) say(`Added ${ok} ${ok === 1 ? 'song' : 'songs'}.`); if (set.now) set.suggest(); };
function library() {
  const q = $('filter').value.toLowerCase(), by = $('sort').value, get = { added: s => -s.added, title: s => s.title.toLowerCase(), bpm: s => s.track.bpm, energy: s => -s.energy }[by];
  const list = music.songs.filter(s => `${s.title} ${s.artist} ${s.genres.join(' ')}`.toLowerCase().includes(q)).sort((a, b) => (get(a) < get(b) ? -1 : 1));
  $('count').textContent = `Library, ${music.songs.length} ${music.songs.length === 1 ? 'song' : 'songs'}`;
  $('library').replaceChildren(...(list.length ? list.map(s => { const twin = music.maybe(s); return h('li', {}, h('div', {}, h('div', { className: 't' }, s.title), h('div', { className: 'quiet' }, credit(s)), h('div', { className: 'quiet' }, `${facts(s)}, ${time(s.seconds)}${s.genres.length ? ', ' + s.genres.slice(0, 2).join(', ') : ''}`), twin && h('div', {}, `Might be the same song as ${twin.title} (${time(twin.seconds)}). Remove one if so.`)),
    h('div', { className: 'acts' }, h('button', { onclick: () => play(s), ariaLabel: `${set.now ? 'Play next' : 'Play'}: ${s.title}` }, set.now ? 'Play next' : 'Play'), h('button', { ariaPressed: String(!!s.liked), ariaLabel: `Favourite ${s.title}`, className: s.liked ? 'solid' : '', onclick: () => { s.liked = !s.liked; music.save(s); } }, 'Favourite'),
      h('select', { ariaLabel: `More for ${s.title}`, style: 'width:104px', onchange: e => more(s, e.target.value) }, h('option', { value: '' }, 'More'), h('option', { value: 'half' }, 'Beat is too fast: halve it'), h('option', { value: 'double' }, 'Beat is too slow: double it'), h('option', { value: 'remove' }, 'Remove from library')))); })
    : [h('li', { className: 'empty' }, h('div', {}, music.songs.length ? 'Nothing matches that filter.' : 'Your library is empty. Choose files or search for songs above.'))]));
}
async function more(s, what) { try { if (what === 'remove') { if (s.source !== 'own' || confirm(`Remove ${s.title} and its saved file from this browser?`)) await music.remove(s); else library(); } else if (what) { await music.rescale(s, what === 'half' ? .5 : 2); say(`${s.title} is now ${music.songs.find(x => x.id === s.id).track.bpm.toFixed(0)} BPM.`); } } catch (e) { say(e.message); library(); } }
async function play(s) { try { if (set.now) { view('booth'); await set.choose(s); } else { set.start(s).catch(() => {}); view('booth'); } } catch (e) { say(e.message); } }
$('filter').oninput = $('sort').onchange = library;
music.addEventListener('change', e => { if (e.detail) say(e.detail); if (!$('music').hidden) { library(); results(); } });
screens.music = library;
