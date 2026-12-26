// The Music screen: one search box for the library and for new songs, the songs themselves, and what is playing.
import { GENRES, hasGenre } from './choose.js';
import { place, platform } from './library.js';
import { panel } from './screen-song.js';
import { drawPlaylists, listed, opened, shelf } from './screen-playlists.js';
import { keep, music, my, screens, set, view } from './state.js';
import { sources } from './yt-library.js';
import { $, credit, h, link, lively, say, time } from './ui.js';

$('musictop').append(sources('files'));
const STEP = 60, FEW = 6; // rows drawn at a time, so a big library stays quick. While searching only a few, so new songs stay in sight
const list = names => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
const songs = n => `${n} ${n === 1 ? 'song' : 'songs'}`;
// Redraws a list and puts the keyboard back on the button it was on
function redraw(box, kids) { const was = document.activeElement, at = box.contains(was) && was.dataset.k, on = box.contains(was); box.replaceChildren(...kids); if (on && was.isConnected) was.focus(); else if (at) [...box.querySelectorAll('[data-k]')].find(e => e.dataset.k === at && !e.disabled)?.focus(); }
const button = (k, props, ...kids) => { const b = h('button', { type: 'button', ...props }, ...kids); b.dataset.k = k; return b; };
const words = () => $('q').value.trim();
const svg = (box, d) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS(s.namespaceURI, 'path'); s.setAttribute('viewBox', box); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', d); s.append(p); return s; };

// ---- New songs on the music platforms ----
const PAUSE = 900, APART = 1500, MORE = 8; // milliseconds between typing and searching, and between two searches: the server allows 60 a minute
let found = [], asked = 0, timer = 0, last = 0, want = null, showing = MORE;
const working = new Set(), refused = new Map(), known = new Map(), fresh = new Set(); // fresh: added from this search, so they stay where they are
async function add(s) {
  working.add(s.id); refused.delete(s.id); results();
  try { const r = await music.addFound(s); if (r) { fresh.add(r.id); say(`Added ${s.title}.`); } } catch (e) { refused.set(s.id, e.message); say(`Could not add ${s.title}. ${e.message}`); }
  working.delete(s.id); library(); results(); if (set.now) set.suggest();
}
function results() {
  $('new').hidden = !words(); if ($('new').hidden) return;
  redraw($('found'), found.slice(0, showing).map(s => {
    const have = music.twin(s), also = [...new Set((s.copies ?? []).map(platform))].filter(p => p !== platform(s)), more = [s.source === 'openverse' && 'found through Openverse', also.length && `also on ${list(also)}`].filter(Boolean).map(t => ', ' + t).join('');
    return h('li', {}, h('div', { className: 'what' }, h('div', { className: 't' }, s.title), h('div', { className: 'quiet' }, credit(s), more), refused.has(s.id) && h('div', { className: 'bad' }, `Could not be added. ${refused.get(s.id)}`)), h('div', { className: 'facts' }, [s.genres?.slice(0, 2).join(', '), time(s.seconds)].filter(Boolean).join(', ')),
      h('div', { className: 'tail' }, button(`add ${s.id}`, { disabled: !!have || working.has(s.id), className: 'one', onclick: () => add(s), ariaLabel: `Add ${s.title}` }, have ? 'Added' : working.has(s.id) ? 'Adding' : 'Add')));
  }));
  $('morefound').hidden = found.length <= showing;
}
const tell = t => { $('looking').textContent = t; $('looking').hidden = !t; };
async function look() {
  clearTimeout(timer); const q = words(), key = `${my.event.paid} ${q.toLowerCase()}`; if (!q || key === want) return;
  const me = ++asked, show = r => { found = r.songs; showing = MORE; const quiet = r.problems.map(p => p.name); tell(quiet.length ? `${list(quiet)} did not answer, so songs from there are missing. Press Enter to try again.` : found.length ? '' : 'No new songs found. Try a broader word, such as a genre.'); results(); if (quiet.length) want = null; };
  want = key; if (known.has(key)) return show(known.get(key));
  last = Date.now(); found = []; results(); tell('Looking for new songs');
  try { const r = await music.lookup(q, { paid: my.event.paid }); if (!r.problems.length) known.set(key, r); if (me === asked) show(r); } catch (x) { if (me === asked) { want = null; tell(x.message); } }
}
$('q').oninput = () => {
  clearTimeout(timer); asked++; want = null; fresh.clear(); refused.clear(); shown = 0; const q = words(); library();
  if (q.length < 2) { found = []; tell(q ? 'Type a little more, or press Enter, to look for new songs.' : ''); } else { tell('Looking for new songs'); found = []; timer = setTimeout(look, Math.max(PAUSE, last + APART - Date.now())); }
  results();
};
$('find').onsubmit = e => { e.preventDefault(); look(); };
$('morefound').onclick = () => { const at = showing; showing += 20; results(); $('found').children[at]?.querySelector('button')?.focus(); };
(async () => {
  try { const all = await music.sources(); $('platforms').replaceChildren(...(all.length ? ['Free songs that allow remixing, with credit to the artist. From ', ...all.flatMap((s, i) => [i ? i === all.length - 1 ? ' and ' : ', ' : '', link(s.name, s.home)]), '.', ...all.filter(s => s.note).map(s => ` ${s.note}`)] : ['No music platform is set up on this server. You can still add your own files.'])); } catch { /* the search itself says what is wrong */ }
})();

// ---- The DJ's own files ----
const SOUND = /\.(mp3|m4a|aac|flac|wav|ogg|oga|opus|aiff?|webm)$/i, FOLDERS = 'webkitdirectory' in HTMLInputElement.prototype;
$('addfolder').hidden = !FOLDERS;
$('files').onchange = $('folder').onchange = e => { const files = [...e.target.files]; e.target.value = ''; take(files); };
// Files can also be dropped anywhere on the page
const dropped = e => e.dataTransfer?.types.includes('Files');
addEventListener('dragover', e => { if (dropped(e)) e.preventDefault(); });
addEventListener('drop', e => { if (!dropped(e)) return; e.preventDefault(); if ($('music').hidden) view('music'); take([...e.dataTransfer.files]); });
async function take(all) {
  // A folder also holds covers and hidden files, so those are left out without a word
  const files = all.length > 1 ? all.filter(f => SOUND.test(f.name) && !f.name.startsWith('.')) : all; if (!files.length) return all.length ? say('There are no sound files in there.') : undefined; let ok = 0; const bad = []; const kept = music.keepStorage().catch(() => false);
  await Promise.all(files.map(f => music.addFile(f).then(r => { if (r) ok++; }).catch(x => bad.push(`${f.name}: ${x.message}`))));
  if (bad.length) say(`Added ${ok}. Could not add ${bad.slice(0, 3).join(' ')}${bad.length > 3 ? ` And ${bad.length - 3} more.` : ''}`); else if (ok > 1 || ok && files.length > 1) say(`Added ${songs(ok)}.`); else if (ok && !/instead|copy|back/.test($('note').textContent)) say('Added 1 song.');
  await kept; first(); space(); if (set.now) set.suggest();
}
const size = b => (b < 1e6 ? 'less than 1 MB' : b < 1e9 ? `${Math.round(b / 1e6)} MB` : `${(b / 1e9).toFixed(1)} GB`);
// Safari on an iPad or iPhone can clear a site that is not opened for a week, unless it was added to the Home Screen
const apple = /iPad|iPhone/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1, installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const week = () => apple && !installed && !music.keptOnline?.() && h('p', { className: 'note' }, 'On an iPad or iPhone, add this app to your Home Screen first: press Share, then Add to Home Screen. Open it from there and add your songs. Otherwise Safari may delete them if you do not open the app for a week.');
async function space() {
  const s = await music.space().catch(() => null); if (!s) return $('space').replaceChildren();
  $('space').replaceChildren(...[week()].filter(Boolean), `Saved music uses ${size(s.usage)} of about ${size(s.quota)} available. `, ...(s.kept ? ['This browser has agreed to keep it until you delete it.'] : ['This browser may delete it if the device runs out of space. ', button('keep', { className: 'text', onclick: async () => { const yes = await music.keepStorage().catch(() => false); await space(); say(yes ? 'This browser will keep your music.' : 'This browser said no for now. It may agree after you have used the app for a while, or if you bookmark or install it.'); } }, 'Ask it to keep my music')]));
}
// The first visit
function first() {
  const none = !music.songs.length, busy = music.waiting > 0; $('first').hidden = !none || !!words(); $('shelf').hidden = none; $('saved').hidden = none;
  if (none) $('first').replaceChildren(h('h2', {}, busy ? 'Studying your first songs' : 'Add your first songs'), h('p', {}, busy ? 'The app listens to each song to find its beat and its parts. This takes a few seconds for each one.' : 'Choose files from this device, or search above for free songs that allow remixing. The app remembers them.'),
    week(),
    !busy && h('div', { className: 'acts' }, h('span', { className: 'quiet' }, 'Or try'), ...['House', 'Disco', 'Funk', 'Pop'].map(g => h('button', { type: 'button', onclick: () => { $('q').value = g; $('q').oninput(); look(); $('q').focus(); } }, g))));
}

// ---- Sorting and filters ----
const FILTERS = ['f-platform', 'f-genre', 'f-energy', 'f-slow', 'f-fast', 'f-must', 'f-paid'];
let shown = 0, open = null, openPanel = null, drawn = -1; // shown: how many more rows than usual
function choices() {
  const fill = (id, names) => { const f = $(id), was = f.value; f.replaceChildren(h('option', { value: '' }, 'Any'), ...names.map(n => h('option', { value: n }, n))); f.value = names.includes(was) ? was : ''; };
  fill('f-platform', [...new Set(music.songs.map(platform))].sort()); fill('f-genre', GENRES.filter(g => music.songs.some(s => hasGenre(s, g))));
}
function filtered() {
  const q = words().toLowerCase().split(/\s+/).filter(Boolean), [from, genre, energy] = FILTERS.map(f => $(f).value), slow = +$('f-slow').value || 0, fast = +$('f-fast').value || 999, must = $('f-must').checked, paid = $('f-paid').checked, sort = $('sort').value, inOrder = sort === 'added' && opened() && shelf.mode !== 'add';
  const get = { added: s => -s.added, title: s => s.title.toLowerCase(), artist: s => (s.artist || '\uffff').toLowerCase(), bpm: s => s.track.bpm, energy: s => -s.energy }[sort];
  const out = listed().filter(s => { const all = `${s.title} ${s.artist} ${(s.genres ?? []).join(' ')}`.toLowerCase(), bpm = Math.round(s.track.bpm);
    return q.every(w => all.includes(w)) && !(q.length && fresh.has(s.id)) && (!from || platform(s) === from) && (!genre || hasGenre(s, genre)) && (!energy || lively(s.energy) === energy) && bpm >= slow && bpm <= fast && (!must || s.mustPlay) && (!paid || s.licence.commercial !== false); });
  return inOrder ? out : out.map(s => [get(s), s]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(p => p[1]);
}

// ---- The songs ----
const shapes = new WeakMap();
function wave(s) { // 80 bars from the 400 the app keeps for each song
  const w = s.track.wave ?? []; let d = shapes.get(w);
  if (d === undefined) { const n = 80, k = w.length / n, top = Math.max(.01, ...w); d = ''; for (let i = 0; i < n && k; i++) { let m = 0; for (let j = Math.floor(i * k); j < (i + 1) * k; j++) m = Math.max(m, w[j] ?? 0); const y = Math.max(1, m / top * 19); d += `M${i * 5 + 2.5} ${(20 - y).toFixed(1)}v${(2 * y).toFixed(1)}`; } shapes.set(w, d); }
  const e = svg('0 0 400 40', d); e.setAttribute('preserveAspectRatio', 'none'); e.setAttribute('class', 'wave'); return e;
}
const HEART = 'M12 20.5C5 15.5 3 12 3 8.8A4.8 4.8 0 0 1 12 6.6a4.8 4.8 0 0 1 9 2.2c0 3.2-2 6.7-9 11.7z';
const role = s => (set.now?.item.song.id === s.id ? 'now' : set.next?.song.id === s.id ? 'next' : '');
// Says on each row what is happening to its song, without drawing the list again
function mark(li, s) {
  const b = li.querySelector('.play'), is = role(s), text = is === 'now' ? 'Playing' : is === 'next' ? 'Up next' : set.now ? 'Play next' : 'Play';
  if (is) li.dataset.role = is; else delete li.dataset.role;
  if (b && b.textContent !== text) { b.textContent = text; b.ariaLabel = `${text}: ${s.title}`; is ? b.setAttribute('aria-disabled', 'true') : b.removeAttribute('aria-disabled'); }
}
function row(s) {
  const twin = music.maybe(s), here = open === s.id, target = shelf.mode === 'add' && opened(), has = target && target.songs.includes(s.id);
  // Text being typed is kept unless something about this song changed
  const sign = here && JSON.stringify([s.title, s.artist, s.genres, s.key, s.mustPlay, s.track.bpm, s.copies?.map(c => c.id), music.lists.all.map(p => [p.name, p.songs.includes(s.id)])]);
  if (here && openPanel?.sign !== sign) openPanel = { sign, node: panel(s, () => toggle(s)) };
  const li = h('li', { className: 'mine' }, h('div', { className: 'what' }, h('div', { className: 't' }, s.title), h('div', { className: 'quiet' }, credit(s))), wave(s),
    h('div', { className: 'facts' }, `${s.track.bpm.toFixed(0)} BPM, ${lively(s.energy)}, ${time(s.seconds)}`, s.mustPlay && h('strong', {}, 'Must play')),
    button(`like ${s.id}`, { className: 'heart', ariaPressed: String(!!s.liked), ariaLabel: `Favourite: ${s.title}`, onclick: () => like(s) }, svg('0 0 24 24', HEART)),
    h('div', { className: 'tail' }, target ? button(`put ${s.id}`, { className: 'one', ariaPressed: String(has), ariaLabel: `${s.title} in ${target.name}`, onclick: () => (has ? music.lists.take(target.id, s.id) : music.lists.add(target.id, s.id)).catch(e => say(e.message)) }, has ? 'Added' : 'Add') : button(`play ${s.id}`, { className: 'one play', onclick: () => play(s) }),
      button(`more ${s.id}`, { className: 'text', ariaExpanded: String(here), ariaLabel: `${here ? 'Close' : 'More about'} ${s.title}`, onclick: () => toggle(s) }, here ? 'Close' : 'More')),
    twin && h('div', { className: 'twin' }, h('p', {}, `Might be the same song as ${twin.title}${twin.artist ? ` by ${twin.artist}` : ''}, ${time(twin.seconds)}, from ${place(twin)}.`),
      h('div', { className: 'acts' }, button(`same ${s.id}`, { ariaLabel: `Same song, merge ${s.title} with ${twin.title} from ${place(twin)}`, onclick: () => decide(s, twin, true) }, 'Same song, merge'), button(`apart ${s.id}`, { ariaLabel: `${s.title} and ${twin.title} are different songs`, onclick: () => decide(s, twin, false) }, 'Different songs'))),
    here && openPanel.node);
  li.song = s; mark(li, s); return li;
}
async function decide(s, twin, same) { try { if (same) { const r = await music.join(s, twin); say(`Merged. ${r.title} now has ${r.copies.length} copies, and the one from ${place(r)} plays. You can split them again under More.`); } else { await music.different(s, twin); say('Noted. They will stay separate.'); } if (set.now) set.suggest(); } catch (e) { say(e.message); } }
async function like(s) { s.liked = !s.liked; try { await music.save(s); if (set.now) set.suggest(); } catch (e) { say(e.message); } }
function toggle(s) { open = open === s.id ? null : s.id; openPanel = null; library(); const at = open ? openPanel?.node.querySelector('.tabs button[aria-pressed=true]') : [...$('library').querySelectorAll('[data-k]')].find(b => b.dataset.k === `more ${s.id}`); at?.focus(); }
function nothing() {
  if (words()) return h('p', {}, shelf.pick === 'all' || shelf.mode === 'add' ? 'Nothing in your library matches.' : 'Nothing here matches. ', shelf.pick !== 'all' && shelf.mode !== 'add' && button('wider', { className: 'text', onclick: () => { Object.assign(shelf, { pick: 'all', mode: '' }); library(); } }, 'Search all my songs'));
  if (FILTERS.some(on)) return h('p', {}, 'No song fits these filters. Change them or clear them.');
  return h('p', {}, shelf.pick === 'own' ? 'None of your own files yet. Press Add my files.' : shelf.pick === 'liked' ? 'No favourites yet. Press the heart on a song to add it.' : 'No songs in this playlist yet. Press Add songs to choose some.');
}
const on = f => ($(f).type === 'checkbox' ? $(f).checked : $(f).value);
function library() {
  if (drawn !== music.version) { drawn = music.version; choices(); if (my.event.playlist && !music.lists.get(my.event.playlist)?.songs.length) { my.event.playlist = null; keep(); } }
  first(); if (!music.songs.length) return $('library').replaceChildren(); drawPlaylists();
  const all = filtered(), n = FILTERS.filter(on).length, max = (words() ? FEW : STEP) + shown, total = listed().length, left = all.length - max;
  $('tune').textContent = n ? `Sort and filter, ${n} on` : 'Sort and filter'; $('sort').options[0].textContent = opened() && shelf.mode !== 'add' ? 'Playlist order' : 'Newest first';
  $('count').textContent = all.length === total ? songs(total) : `${all.length} of ${songs(total)}`; $('count').hidden = shelf.mode === 'edit' || !all.length; $('library').hidden = shelf.mode === 'edit'; $('showmore').hidden = left <= 0 || shelf.mode === 'edit';
  redraw($('library'), all.length ? all.slice(0, max).map(row) : [h('li', { className: 'none' }, nothing())]);
  if (left > 0) $('showmore').textContent = `Show ${Math.min(STEP, left)} more of ${left}`;
}
$('showmore').onclick = () => { const at = $('library').children.length; shown += STEP; library(); $('library').children[at]?.querySelector('button')?.focus(); };
async function play(s) {
  const is = role(s); if (is) return say(is === 'now' ? `${s.title} is playing now.` : `${s.title} is already up next.`);
  if (!set.now) { set.start(s).catch(() => {}); return view('booth'); }
  if (set.busy) return say('A mix is happening right now. Choose the next song when it has finished.');
  try { const was = set.note; await set.choose(s); if (set.next?.song.id === s.id) say(`${s.title} is up next.`); else if (set.note && set.note !== was) say(set.note); } catch (e) { say(e.message); }
}
const again = () => { shown = 0; library(); };
shelf.draw = again; $('sort').onchange = again;
for (const f of FILTERS) $(f).oninput = again;
$('f-clear').onclick = () => { for (const f of FILTERS) $(f).type === 'checkbox' ? $(f).checked = false : $(f).value = ''; again(); };
$('tune').onclick = () => { const f = $('filters'); f.hidden = !f.hidden; $('tune').setAttribute('aria-expanded', !f.hidden); };

// ---- What is playing ----
function bar() {
  const now = set.now?.item.song, next = set.next?.song, sign = now && [now.title, next?.title, set.state].join('\n'), box = $('nowbar'); box.hidden = !now; if (!now || box.dataset.sign === sign) return;
  box.dataset.sign = sign; box.replaceChildren(h('p', {}, h('strong', { className: 'now' }, now.title), set.state === 'paused' ? ' is paused' : ' is playing', next && h('span', { className: 'then' }, '. ', h('strong', { className: 'next' }, next.title), ' is up next')), button('back', { onclick: () => view('booth') }, 'Back to the mix'));
}
const follow = () => { if ($('music').hidden) return; bar(); for (const li of $('library').children) if (li.song) mark(li, li.song); };
set.addEventListener('change', follow); set.addEventListener('played', follow);
music.addEventListener('change', e => { if (e.detail) say(e.detail); if ($('music').hidden) return; if (drawn !== music.version) { library(); results(); } else first(); });
screens.music = () => { library(); results(); space(); bar(); };
