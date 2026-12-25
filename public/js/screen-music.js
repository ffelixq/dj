// The Music screen: add songs, search for new ones and look after the library.
import { GENRES, hasGenre } from './choose.js';
import { place, platform } from './library.js';
import { panel } from './screen-song.js';
import { drawPlaylists, opened } from './screen-playlists.js';
import { keep, music, my, screens, set, view } from './state.js';
import { $, credit, facts, h, link, lively, say, time } from './ui.js';

const STEP = 60; // rows drawn at a time, so a big library stays quick
const list = names => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
const songs = n => `${n} ${n === 1 ? 'song' : 'songs'}`;
// Redraws a list and puts the keyboard back on the button it was on
export function redraw(box, kids) { const was = document.activeElement, at = box.contains(was) && was.dataset.k, inside = box.contains(was); box.replaceChildren(...kids); if (inside && was.isConnected) was.focus(); else if (at) [...box.querySelectorAll('[data-k]')].find(e => e.dataset.k === at && !e.disabled)?.focus(); }
const button = (k, props, ...kids) => { const b = h('button', { type: 'button', ...props }, ...kids); b.dataset.k = k; return b; };
const genres = s => (s.genres?.length ? ', ' + s.genres.slice(0, 2).join(', ') : '');

// Finding new songs
let found = [], asked = 0;
const working = new Set();
async function add(s) { working.add(s.id); results(); try { const r = await music.addFound(s); if (r) say(`Added ${s.title}.`); } catch (e) { say(`Could not add ${s.title}. ${e.message}`); } working.delete(s.id); results(); if (set.now) set.suggest(); }
function results() {
  redraw($('found'), found.map(s => {
    const have = music.twin(s), also = [...new Set((s.copies ?? []).map(platform))].filter(p => p !== platform(s)), through = s.source === 'openverse' ? ', found through Openverse' : '';
    return h('li', {}, h('div', {}, h('div', { className: 't' }, s.title), h('div', { className: 'quiet' }, credit(s), `${through}, ${time(s.seconds)}${genres(s)}`), also.length > 0 && h('div', { className: 'quiet' }, `Also on ${list(also)}`)),
      button(`add ${s.id}`, { disabled: !!have || working.has(s.id), onclick: () => add(s), ariaLabel: `Add ${s.title}` }, have ? 'Added' : working.has(s.id) ? 'Studying' : 'Add'));
  }));
}
$('find').onsubmit = async e => {
  e.preventDefault(); const q = $('q').value.trim(), me = ++asked; if (!q) return say('Type an artist, song or genre first.'); say('Searching');
  try {
    const r = await music.lookup(q, { paid: my.event.paid }); if (me !== asked) return; found = r.songs; results();
    const quiet = r.problems.map(p => p.name); $('silent').hidden = !quiet.length; $('silent').textContent = quiet.length ? `${list(quiet)} did not answer, so songs from there are missing. Search again to retry.` : '';
    say(found.length ? `${songs(found.length)} found.` : quiet.length ? 'No songs found on the platforms that answered.' : 'No songs found. Try a broader word.');
  } catch (x) { if (me === asked) say(x.message); }
};
async function platforms() {
  try { const all = await music.sources(); if (all.length) $('platforms').replaceChildren('Independent songs that allow remixing, from ', ...all.flatMap((s, i) => [i ? i === all.length - 1 ? ' and ' : ', ' : '', link(s.name, s.home)]), '.', ...all.filter(s => s.note).map(s => ` ${s.note}`)); else $('platforms').textContent = 'No music platform is set up on this server. You can still add your own files.'; } catch { /* the search itself says what is wrong */ }
}
platforms();

// The DJ's own files
$('files').onchange = async e => {
  const files = [...e.target.files]; e.target.value = ''; if (!files.length) return; let ok = 0; const bad = []; const kept = music.keepStorage().catch(() => false);
  await Promise.all(files.map(f => music.addFile(f).then(r => { if (r) ok++; }).catch(x => bad.push(`${f.name}: ${x.message}`))));
  if (bad.length) say(`Added ${ok}. Could not add ${bad.slice(0, 3).join(' ')}${bad.length > 3 ? ` And ${bad.length - 3} more.` : ''}`); else if (ok > 1 || ok && files.length > 1) say(`Added ${songs(ok)}.`); else if (ok && !/instead|copy|back/.test($('note').textContent)) say('Added 1 song.');
  await kept; space(); if (set.now) set.suggest();
};
const size = b => (b < 1e6 ? 'less than 1 MB' : b < 1e9 ? `${Math.round(b / 1e6)} MB` : `${(b / 1e9).toFixed(1)} GB`);
async function space() {
  const s = await music.space().catch(() => null); if (!s) return $('space').replaceChildren();
  $('space').replaceChildren(`Saved music uses ${size(s.usage)} of about ${size(s.quota)} available. `, ...(s.kept ? ['This browser has agreed to keep it until you delete it.'] : ['This browser may delete it if the device runs out of space. ', button('keep', { onclick: async () => { const yes = await music.keepStorage().catch(() => false); await space(); say(yes ? 'This browser will keep your music.' : 'This browser said no for now. It may agree after you have used the app for a while, or if you bookmark or install it.'); } }, 'Ask it to keep my music')]));
}

// Filters
const FILTERS = ['f-platform', 'f-genre', 'f-energy', 'f-slow', 'f-fast', 'f-must', 'f-paid'];
let shown = STEP, open = null, openPanel = null, drawn = -1;
function choices() {
  const fill = (id, names) => { const f = $(id), was = f.value; f.replaceChildren(h('option', { value: '' }, 'Any'), ...names.map(n => h('option', { value: n }, n))); f.value = names.includes(was) ? was : ''; };
  fill('f-platform', [...new Set(music.songs.map(platform))].sort()); fill('f-genre', GENRES.filter(g => music.songs.some(s => hasGenre(s, g))));
}
function filtered() {
  const words = $('filter').value.toLowerCase().split(/\s+/).filter(Boolean), [from, genre, energy] = FILTERS.map(f => $(f).value), slow = +$('f-slow').value || 0, fast = +$('f-fast').value || 999, must = $('f-must').checked, paid = $('f-paid').checked;
  const get = { added: s => -s.added, title: s => s.title.toLowerCase(), artist: s => (s.artist || '\uffff').toLowerCase(), bpm: s => s.track.bpm, energy: s => -s.energy }[$('sort').value];
  return music.songs.filter(s => { const all = `${s.title} ${s.artist} ${s.genres.join(' ')}`.toLowerCase(), bpm = Math.round(s.track.bpm);
    return words.every(w => all.includes(w)) && (!from || platform(s) === from) && (!genre || hasGenre(s, genre)) && (!energy || lively(s.energy) === energy) && bpm >= slow && bpm <= fast && (!must || s.mustPlay) && (!paid || s.licence.commercial !== false); })
    .map(s => [get(s), s]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(p => p[1]);
}

// The library
function row(s) {
  const twin = music.maybe(s), here = open === s.id, target = opened(), listed = target?.songs.includes(s.id);
  // Text being typed is kept unless something about this song changed
  const sign = here && JSON.stringify([s.title, s.artist, s.genres, s.key, s.copies?.map(c => c.id), music.lists.all.map(p => [p.name, p.songs.includes(s.id)])]);
  if (here && openPanel?.sign !== sign) openPanel = { sign, node: panel(s, () => toggle(s)) };
  return h('li', {}, h('div', {}, h('div', { className: 't' }, s.title), h('div', { className: 'quiet' }, credit(s), s.copies?.length > 1 && `. ${s.copies.length} copies`), h('div', { className: 'quiet' }, `${facts(s)}, ${time(s.seconds)}${genres(s)}`)),
    h('div', { className: 'acts' }, target && button(`list ${s.id}`, { disabled: listed, onclick: () => music.lists.add(target.id, s.id), ariaLabel: `Add ${s.title} to ${target.name}` }, listed ? 'In playlist' : 'Add to playlist'),
      button(`play ${s.id}`, { onclick: () => play(s), ariaLabel: `${set.now ? 'Play next' : 'Play'}: ${s.title}` }, set.now ? 'Play next' : 'Play'),
      button(`must ${s.id}`, { ariaPressed: String(!!s.mustPlay), ariaLabel: `Must play ${s.title}`, className: s.mustPlay ? 'solid' : '', onclick: () => mark(s, 'mustPlay') }, 'Must play'),
      button(`like ${s.id}`, { ariaPressed: String(!!s.liked), ariaLabel: `Favourite ${s.title}`, className: s.liked ? 'solid' : '', onclick: () => mark(s, 'liked') }, 'Favourite'),
      button(`more ${s.id}`, { ariaExpanded: String(here), ariaLabel: `Edit ${s.title}`, onclick: () => toggle(s) }, here ? 'Close' : 'Edit')),
    twin && h('div', { className: 'twin' }, h('span', {}, `Might be the same song as ${twin.title}${twin.artist ? ` by ${twin.artist}` : ''}, ${time(twin.seconds)}, from ${place(twin)}.`),
      h('div', { className: 'acts' }, button(`same ${s.id}`, { ariaLabel: `Same song, merge ${s.title} with ${twin.title} from ${place(twin)}`, onclick: () => decide(s, twin, true) }, 'Same song, merge'), button(`apart ${s.id}`, { ariaLabel: `${s.title} and ${twin.title} are different songs`, onclick: () => decide(s, twin, false) }, 'Different songs'))),
    here && openPanel.node);
}
async function decide(s, twin, same) { try { if (same) { const r = await music.join(s, twin); say(`Merged. ${r.title} now has ${r.copies.length} copies, and the one from ${place(r)} plays. You can split them again under Edit.`); } else { await music.different(s, twin); say('Noted. They will stay separate.'); } if (set.now) set.suggest(); } catch (e) { say(e.message); } }
async function mark(s, what) { s[what] = !s[what]; try { await music.save(s); if (set.now) set.suggest(); } catch (e) { say(e.message); } }
function toggle(s) { open = open === s.id ? null : s.id; openPanel = null; library(); if (open) openPanel?.node.querySelector('input')?.focus(); else [...$('library').querySelectorAll('[data-k]')].find(b => b.dataset.k === `more ${s.id}`)?.focus(); }
function library() {
  if (drawn !== music.version) { drawn = music.version; choices(); if (my.event.playlist && !music.lists.get(my.event.playlist)?.songs.length) { my.event.playlist = null; keep(); } drawPlaylists(); }
  const all = filtered(), on = FILTERS.filter(f => ($(f).type === 'checkbox' ? $(f).checked : $(f).value)).length;
  $('count').textContent = `Library, ${songs(music.songs.length)}${all.length !== music.songs.length ? `, ${all.length} shown` : ''}`; $('filters').querySelector('summary').textContent = on ? `Filters, ${on} on` : 'Filters';
  redraw($('library'), all.length ? all.slice(0, shown).map(row) : [h('li', { className: 'empty' }, h('div', {}, music.songs.length ? 'Nothing matches. Change the search or clear the filters.' : 'Your library is empty. Choose files or search for songs above.'))]);
  const left = all.length - shown; $('showmore').hidden = left <= 0; if (left > 0) $('showmore').textContent = `Show ${Math.min(STEP, left)} more of ${left}`;
}
$('showmore').onclick = () => { const at = shown; shown += STEP; library(); $('library').children[at]?.querySelector('button')?.focus(); };
async function play(s) { try { if (set.now) { view('booth'); await set.choose(s); } else { set.start(s).catch(() => {}); view('booth'); } } catch (e) { say(e.message); } }
const again = () => { shown = STEP; library(); };
$('filter').oninput = $('sort').onchange = again;
for (const f of FILTERS) $(f).oninput = again;
$('f-clear').onclick = () => { for (const f of FILTERS) $(f).type === 'checkbox' ? $(f).checked = false : $(f).value = ''; $('filter').value = ''; again(); };
music.addEventListener('change', e => { if (e.detail) say(e.detail); if (!$('music').hidden && drawn !== music.version) { library(); results(); } });
screens.music = () => { library(); results(); space(); };
