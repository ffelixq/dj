// The Music screen for YouTube songs: one box to search the library, paste links and find new songs, then the songs, playlists and what is known about each song.
import { GENRES, hasGenre } from './choose.js';
import { KEYS } from './analyse.js';
import { keep, music, my, source, view } from './state.js';
import { $, h, lively, link, say } from './ui.js';
import { named, tube } from './yt-decks.js';
import { keyName, nameOf, stays, tapped } from './yt-pick.js';
import { broken, songs } from './yt-songs.js';
import { clockTime, links, playlist } from './youtube.js';

const STEP = 60, FEW = 8, HEART = 'M12 20.5C5 15.5 3 12 3 8.8A4.8 4.8 0 0 1 12 6.6a4.8 4.8 0 0 1 9 2.2c0 3.2-2 6.7-9 11.7z';
const LEVELS = [['calm', 'Calm', .25], ['medium energy', 'Medium', .5], ['high energy', 'High', .8]], many = n => `${n} ${n === 1 ? 'song' : 'songs'}`;
const button = (k, props, ...kids) => { const b = h('button', { type: 'button', ...props }, ...kids); b.dataset.k = k; return b; };
const safe = work => async e => { e?.preventDefault?.(); try { await work(e); } catch (x) { say(x.message); } };
const heart = () => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS(s.namespaceURI, 'path'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', HEART); s.append(p); return s; };
// Redraws a list and puts the keyboard back on the button it was on, without losing text that is being typed
function redraw(box, kids) { const was = document.activeElement, at = box.contains(was) && was.dataset.k; box.replaceChildren(...kids.flat().filter(Boolean)); if (at) (was.isConnected ? was : [...box.querySelectorAll('[data-k]')].find(e => e.dataset.k === at && !e.disabled))?.focus({ preventScroll: true }); }
const picture = id => h('img', { src: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`, alt: '', loading: 'lazy', width: 128, height: 72 });
const words = () => $('ym-q').value.trim(), isLink = q => links(q).length > 0 || !!playlist(q) && /youtu/.test(q);
export const sources = now => h('div', { className: 'chips sources', role: 'group', ariaLabel: 'Which music to use' }, [['youtube', 'YouTube'], ['files', 'My files and Jamendo']].map(([id, name]) => h('button', { type: 'button', ariaPressed: String(id === now), onclick: () => id !== now && source(id) }, name)));

let shown = 0, open = null, tab = 'facts', found = null, looking = '', asked = 0, naming = false, news = '';
const shelf = { pick: 'all', mode: '' }, results = new Map(), opened = () => songs.lists.find(p => p.id === shelf.pick);
const inside = p => p.songs.map(id => songs.view(id)).filter(Boolean), go = (pick, mode = '') => { Object.assign(shelf, { pick, mode }); naming = false; shown = 0; draw(); };
const tell = t => { news = t; $('ym-news').textContent = t; $('ym-news').hidden = !t; };

// ---- The screen
const pick = (id, name, ...options) => h('label', {}, name, h('select', { id, oninput: () => { shown = 0; draw(); } }, options.map(([v, t]) => h('option', { value: v }, t)))), number = (id, name) => h('label', {}, name, h('input', { type: 'number', id, min: 40, max: 220, inputMode: 'numeric', placeholder: 'Any', oninput: () => { shown = 0; draw(); } })), tick = (id, name) => h('label', { className: 'check' }, h('input', { type: 'checkbox', id, oninput: () => { shown = 0; draw(); } }), name);
const FILTERS = ['ym-genre', 'ym-energy', 'ym-slow', 'ym-fast', 'ym-must', 'ym-never', 'ym-bare'], isOn = f => ($(f).type === 'checkbox' ? $(f).checked : $(f).value);
export const library = h('div', { id: 'yt-music' },
  h('div', { className: 'up' }, h('div', { className: 'title' }, h('h1', {}, 'Your music'), sources('youtube')),
    h('form', { id: 'ym-find', role: 'search', onsubmit: safe(go2) }, h('input', { type: 'text', id: 'ym-q', ariaLabel: 'Search your songs, find new ones, or paste a YouTube link', placeholder: 'Search, or paste a YouTube link', maxLength: 6000, autocomplete: 'off', enterKeyHint: 'go', oninput: typed }), h('button', { id: 'ym-go', className: 'main' }, 'Search YouTube'), h('a', { id: 'ym-out', className: 'button main', target: '_blank', rel: 'noopener', hidden: true }, 'Look on YouTube')),
    h('p', { id: 'ym-news', role: 'status', hidden: true })),
  h('div', { className: 'low' }, h('div', { id: 'ym-first', className: 'empty', hidden: true }), h('div', { id: 'ym-new', hidden: true }),
    h('div', { id: 'ym-shelf' }, h('div', { className: 'head' }, h('div', { id: 'ym-lists', className: 'chips', role: 'group', ariaLabel: 'Which songs to show' }), h('button', { type: 'button', id: 'ym-tune', className: 'text', ariaExpanded: 'false', 'aria-controls': 'ym-filters', onclick: e => { const f = $('ym-filters'); f.hidden = !f.hidden; e.target.setAttribute('aria-expanded', String(!f.hidden)); } }, 'Sort and filter')),
      h('div', { id: 'ym-filters', className: 'group', hidden: true }, pick('ym-sort', 'Sort by', ['added', 'Newest first'], ['title', 'Title'], ['by', 'Artist'], ['bpm', 'Speed'], ['energy', 'Energy'], ['year', 'Year']), pick('ym-genre', 'Genre', ['', 'Any']), pick('ym-energy', 'Energy', ['', 'Any'], ...LEVELS.map(([v, t]) => [v, t])), number('ym-slow', 'Slowest BPM'), number('ym-fast', 'Fastest BPM'), tick('ym-must', 'Must play only'), tick('ym-never', 'Never play only'), tick('ym-bare', 'Speed or genre missing'), button('clear', { onclick: () => { for (const f of FILTERS) $(f).type === 'checkbox' ? $(f).checked = false : $(f).value = ''; draw(); } }, 'Clear filters')),
      h('div', { id: 'ym-tools' }), h('p', { id: 'ym-count', className: 'quiet' }), h('ol', { id: 'ym-list', className: 'rows' }), h('button', { type: 'button', id: 'ym-more', hidden: true, onclick: () => { const at = $('ym-list').children.length; shown += STEP; draw(); $('ym-list').children[at]?.querySelector('button')?.focus(); } })),
    h('p', { className: 'quiet', id: 'ym-about' }, 'Songs play from YouTube, and nothing is downloaded. Year and genre come from ', link('MusicBrainz', 'https://musicbrainz.org'), ', and speed, key and energy from ', link('ReccoBeats', 'https://reccobeats.com'), '. They are not from YouTube, and the app never measures the sound itself.')));

// ---- Finding and adding
function typed() {
  const q = words(); asked++; looking = ''; if (found && found.q !== q) found = null; tell(''); shown = 0;
  const l = isLink(q), out = !!q && !l && songs.search === false; $('ym-go').hidden = out; $('ym-out').hidden = !out; $('ym-out').href = 'https://www.youtube.com/results?' + new URLSearchParams({ search_query: q }); $('ym-go').textContent = l ? 'Save' : 'Search YouTube'; draw();
}
async function go2() {
  const q = words(); if (!q) return $('ym-q').focus();
  if (isLink(q)) { tell('Saving'); const r = await songs.add(q, tell); $('ym-q').value = ''; const p = opened(); if (p && r.added.length && !r.list) { for (const id of r.added) await music.lists.add(p.id, id); } typed(); if (r.list) go(r.list.id); return tell([r.added.length && !r.list ? `Saved ${r.added.length === 1 ? named(songs.get(r.added[0])) : many(r.added.length)}${p ? ` to ${p.name}` : ''}.` : '', ...r.notes].filter(Boolean).join(' ')); }
  if (/^https?:|youtu\.?be/.test(q)) return tell('That link has no song in it. Open one song on YouTube and copy its link.');
  if (songs.search === false) return $('ym-out').click(); await search(q);
}
export async function search(q) {
  const me = ++asked, k = q.toLowerCase(); $('ym-q').value = q; if (results.has(k)) { found = results.get(k); looking = ''; return draw(); } looking = 'Searching YouTube'; found = null; draw();
  try { const r = await songs.ask('search?' + new URLSearchParams({ q })); results.set(k, { q, songs: r.songs }); if (me === asked) { found = results.get(k); looking = r.songs.length ? '' : 'YouTube found nothing. Try other words.'; } } catch (e) { if (me === asked) { looking = e.message; if (songs.search === false) typed(); } } draw();
}
const save = v => safe(async () => { songs.put(v); await songs.keep(songs.get(v.id)); const p = opened(); if (p) await music.lists.add(p.id, v.id); say(''); tell(`Saved ${v.title}${p ? ` to ${p.name}` : ''}.`); songs.facts(); });
function drawNew() {
  const box = $('ym-new'); box.hidden = !looking && !found; if (box.hidden) return;
  redraw(box, [h('h2', {}, 'From YouTube'), looking && h('p', { role: 'status' }, looking), found && h('ol', { className: 'rows' }, found.songs.map(v => { const have = songs.get(v.id); return h('li', { className: 'tuberow new' }, picture(v.id), h('div', {}, h('div', { className: 't' }, link(v.title, `https://www.youtube.com/watch?v=${v.id}`)), h('div', { className: 'quiet' }, v.by)), h('div', { className: 'facts' }, clockTime(v.seconds)), h('div', { className: 'tail' }, button(`save ${v.id}`, { className: 'one', disabled: !!have, ariaLabel: `Save ${v.title}`, onclick: save(v) }, have ? 'Saved' : 'Save'), button(`next ${v.id}`, { className: 'one', ariaLabel: `Play ${v.title} next`, onclick: async () => { if (!songs.get(v.id)) await save(v)(); play(songs.view(v.id)); } }, tube.playing ? 'Play next' : 'Play'))); }))]);
}

// ---- The songs
function filtered() {
  const q = isLink(words()) ? [] : words().toLowerCase().split(/\s+/).filter(Boolean), [genre, energy, slow, fast, must, never, bare] = FILTERS.map(isOn), sort = $('ym-sort').value, p = opened(), all = shelf.pick === 'liked' ? songs.all.filter(s => s.liked) : p && shelf.mode !== 'add' ? inside(p) : songs.all;
  const get = { added: s => -s.song.order, title: s => nameOf(s.title, s.by).song.toLowerCase(), by: s => s.artist.toLowerCase(), bpm: s => s.bpm ?? 1e3, energy: s => -(s.energy ?? -1), year: s => -(s.year ?? 0) }[sort];
  const out = all.filter(s => { const t = `${s.title} ${s.by} ${s.artist} ${s.genres.join(' ')}`.toLowerCase(); return q.every(w => t.includes(w)) && (!genre || hasGenre(s, genre)) && (!energy || s.energy !== null && lively(s.energy) === energy) && (!slow || s.bpm >= +slow) && (!fast || s.bpm && s.bpm <= +fast) && (!must || s.mustPlay) && (!never || s.hidden) && (!bare || !s.bpm || !s.genres.length); });
  return { all, out: sort === 'added' && p && shelf.mode !== 'add' ? out : out.map(s => [get(s), s]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(x => x[1]) };
}
export const facts = s => [s.bpm && `${Math.round(s.bpm)} BPM`, keyName(s.key), s.energy !== null && lively(s.energy), s.genres.slice(0, 2).join(', '), s.year].filter(Boolean).join(', ');
const role = s => { const { a, b } = tube; return a.song?.id === s.id && tube.on(a) ? 'now' : b.song?.id === s.id && (tube.on(a) || tube.busy) ? 'next' : ''; };
function play(s) { const is = role(s); if (is === 'now') return tell(`${s.title} is playing now.`); if (tube.busy) return tell('A fade is on right now. Choose again when it has finished.'); if (broken.has(s.id)) return tell(`${s.title} does not play here. ${broken.get(s.id)}`); if (tube.playing) { tube.choose(s.id); return tell(`${s.title} is up next.`); } tube.wish = tube.a.i; tube.a.song = null; tube.x = tube.live; tube.load(tube.a.i, s.id, 'dj'); if (tube.b.song?.id === s.id || !tube.b.song) tube.follow(); view('booth'); }
function row(s) {
  const here = open === s.id, target = shelf.mode === 'add' && opened(), has = target && target.songs.includes(s.id), is = role(s), no = broken.get(s.id), text = is === 'now' ? 'Playing' : is === 'next' ? 'Up next' : tube.playing ? 'Play next' : 'Play', about = facts(s);
  const li = h('li', { className: `tuberow${here ? ' open' : ''}` }, picture(s.id), h('div', {}, h('div', { className: 't' }, link(s.title, s.page)), h('div', { className: 'quiet' }, no ? `${s.by}. ${no}` : s.by)),
    h('div', { className: 'facts' }, about || (songs.now === s.id ? 'Looking up speed and genre' : !s.song.facts && (s.song.tries ?? 0) < 6 ? 'Speed and genre to come' : 'Speed and genre not known'), s.mustPlay && h('strong', {}, 'Must play'), s.hidden && h('strong', {}, 'Never play')),
    button(`like ${s.id}`, { className: 'heart', ariaPressed: String(s.liked), ariaLabel: `Favourite: ${s.title}`, onclick: () => songs.set(s.id, { liked: !s.liked }) }, heart()),
    h('div', { className: 'tail' }, target ? button(`put ${s.id}`, { className: 'one', ariaPressed: String(has), ariaLabel: `${s.title} in ${target.name}`, onclick: safe(async () => { await (has ? music.lists.take(target.id, s.id) : music.lists.add(target.id, s.id)); draw(); }) }, has ? 'Added' : 'Add') : button(`play ${s.id}`, { className: 'one play', ariaLabel: `${text}: ${s.title}`, disabled: !!no, onclick: () => play(s) }, text), button(`more ${s.id}`, { className: 'text', ariaExpanded: String(here), ariaLabel: `${here ? 'Close' : 'More about'} ${s.title}`, onclick: () => { open = here ? null : s.id; draw(); } }, here ? 'Close' : 'More')), here && panel(s));
  if (is) li.dataset.role = is; return li;
}

// ---- One song in detail
let taps = []; const SAID = { you: 'set by you' }, whence = f => (f ? SAID[f] ?? `from ${f}` : 'not known');
function panel(s) {
  const tabs = [['facts', 'About the song'], ['lists', 'Playlists']], flag = (key, text, also) => h('label', { className: 'switch' }, h('input', { type: 'checkbox', role: 'switch', 'data-k': key, checked: !!s[key], ariaLabel: `${text} ${s.title}`, onchange: e => songs.set(s.id, { [key]: e.target.checked, ...(e.target.checked && also) }) }), text);
  return h('div', { className: 'more', role: 'group', ariaLabel: `More about ${s.title}`, onkeydown: e => { if (e.key === 'Escape') { open = null; draw(); } } },
    h('div', { className: 'head' }, h('div', { className: 'acts' }, flag('mustPlay', 'Must play', { hidden: false }), flag('hidden', 'Never play', { mustPlay: false }), flag('explicit', 'Explicit')), button('remove', { className: 'text', ariaLabel: `Remove ${s.title} from your library`, onclick: safe(async () => { if (tube.on(tube.a) && tube.a.song?.id === s.id) return tell('It is playing now. Remove it when it has finished.'); if (!confirm(`Remove ${s.title} from your library and playlists, with its saved parts?`)) return; for (const d of tube.decks) if (d.song?.id === s.id) { d.player?.stopVideo?.(); d.song = null; } open = null; await songs.remove(s.id); tube.tell(); tell(`Removed ${s.title}.`); }) }, 'Remove from library')),
    h('div', { className: 'tabs', role: 'group' }, tabs.map(([id, name]) => button(`tab ${id}`, { ariaPressed: String(tab === id), onclick: () => { tab = id; draw(); } }, name))),
    tab === 'lists' ? h('div', { className: 'inlists' }, songs.lists.length ? songs.lists.map(p => h('label', { className: 'check' }, h('input', { type: 'checkbox', 'data-k': `in ${p.id}`, checked: p.songs.includes(s.id), onchange: safe(e => (e.target.checked ? music.lists.add(p.id, s.id) : music.lists.take(p.id, s.id))) }), p.name)) : h('p', { className: 'quiet' }, 'You have no playlists yet. Press New playlist above your songs to make one.')) : about(s));
}
function about(s) {
  const f = s.song.facts, ask = s.song.ask ?? nameOf(s.title, s.by), field = (name, from, input) => h('label', {}, h('span', {}, name, h('span', { className: 'quiet whence' }, `, ${whence(from)}`)), input), box = (k, props) => { const e = h('input', { type: 'text', ...props }); e.dataset.k = k; return e; }, choice = (k, props, options, now) => { const e = h('select', props, options.map(([v, t]) => h('option', { value: v, selected: v === now }, t))); e.dataset.k = k; return e; }, mine = change => { songs.mine(s.id, change); tube.rethink(); };
  const level = s.energy === null ? '' : lively(s.energy), beat = button('tap', { onclick: e => { const t = e.timeStamp; if (t - (taps.at(-1) ?? t) > 2500 || taps.id !== s.id) { taps = []; taps.id = s.id; } taps.push(t); const bpm = tapped(taps); e.currentTarget.querySelector('span').textContent = bpm ? `${bpm} BPM, keep tapping` : `Tap ${Math.max(1, 5 - taps.length)} more`; clearTimeout(taps.end); taps.end = setTimeout(() => { if (bpm) mine({ bpm }); else beat.querySelector('span').textContent = 'Tap the beat'; taps = []; }, 2000); } }, h('span', {}, 'Tap the beat'));
  return h('div', { className: 'about' }, h('div', { className: 'fields' },
    h('div', { className: 'speed' }, field('Speed in BPM', s.from.bpm, box('bpm', { inputMode: 'decimal', value: s.bpm ? Math.round(s.bpm * 10) / 10 : '', placeholder: 'Not known', onchange: e => { const v = parseFloat(e.target.value); if (e.target.value.trim() && !(v >= 40 && v <= 240)) return tell('Write a speed between 40 and 240.'); mine({ bpm: v || null }); } })), beat),
    field('Energy', s.from.energy, choice('energy', { onchange: e => mine({ energy: LEVELS.find(l => l[0] === e.target.value)?.[2] ?? null }) }, [['', 'Not known'], ...LEVELS.map(([v, t]) => [v, t])], level)),
    field('Key', s.from.key, choice('key', { onchange: e => mine({ key: e.target.value ? e.target.value.split(' ').map(Number) : null }) }, [['', 'Not known'], ...KEYS.flatMap((_, i) => [0, 1].map(m => [`${i} ${m}`, keyName([i, m])]))], s.key ? s.key.join(' ') : '')),
    field('Genres, with commas between', s.from.genres, box('genres', { value: s.genres.join(', '), placeholder: 'Not known', maxLength: 200, onchange: e => { const g = [...new Set(e.target.value.split(',').map(x => x.trim()).filter(Boolean))].slice(0, 8); mine({ genres: g.length ? g : null }); } })),
    field('Year', s.from.year, box('year', { inputMode: 'numeric', value: s.year ?? '', placeholder: 'Not known', maxLength: 4, onchange: e => { const v = +e.target.value; if (e.target.value.trim() && !(v >= 1900 && v <= 2100)) return tell('Write a year such as 2013.'); mine({ year: v || null }); } }))),
    h('p', { className: 'quiet' }, songs.now === s.id ? 'Looking it up now.' : f?.found ? `The databases matched it with ${f.title} by ${f.artist}. If that is another song, correct the names below.` : f ? 'The databases do not know this song. Correct the names below and look again, or fill in what you know.' : 'It has not been looked up yet. The databases are sometimes busy, so the app tries again by itself.'),
    h('form', { className: 'lookup', onsubmit: safe(async e => { const { song, artist } = e.target.elements; if (!song.value.trim() || !artist.value.trim()) return tell('Fill in the song and the artist.'); const x = songs.get(s.id); x.ask = { song: song.value.trim(), artist: artist.value.trim() }; delete x.facts; await songs.keep(x); await songs.facts(s.id); tube.rethink(); }) }, h('label', {}, 'Song', box('ask song', { name: 'song', value: ask.song, maxLength: 150 })), h('label', {}, 'Artist', box('ask artist', { name: 'artist', value: ask.artist, maxLength: 150 })), button('again', { type: 'submit' }, 'Look it up again'), s.song.mine && Object.keys(s.song.mine).length > 0 && button('unset', { className: 'text', onclick: () => songs.set(s.id, { mine: {} }) }, 'Undo my changes')));
}

// ---- Playlists
export function startList(p) {
  const list = inside(p).filter(s => !broken.has(s.id) && !s.hidden); if (!list.length) return tell('No song in this playlist can play here.'); if (tube.playing && !confirm(`Stop what is playing and start ${p.name}?`)) return;
  view('booth'); tube.begin([list[0].id], p.id);
}
function tools(p) {
  const list = inside(p), only = my.event.tubelist === p.id, step = (s, by) => safe(async () => { await music.lists.move(p.id, s.id, by); draw(); });
  if (shelf.mode === 'add') return h('div', { className: 'head group' }, h('p', {}, h('strong', {}, `Choose songs for ${p.name}. `), `${list.length} so far. New songs you save now go in it too.`), button('done', { className: 'chosen', onclick: () => go(p.id) }, 'Done'));
  if (shelf.mode === 'edit') return h('div', { className: 'group' }, h('div', { className: 'head' }, h('h2', {}, `Edit ${p.name}`), button('done', { className: 'chosen', onclick: () => go(p.id) }, 'Done')),
    h('form', { className: 'name', onsubmit: safe(async e => { await music.lists.rename(p.id, e.target.elements.name.value); draw(); tell('Playlist renamed.'); }) }, h('label', {}, 'Name', h('input', { type: 'text', name: 'name', value: p.name, maxLength: 60, 'data-k': 'listname' })), h('button', {}, 'Rename'), button('delete', { className: 'text', onclick: safe(async () => { if (!confirm(`Delete the playlist ${p.name}? Its songs stay in your library.`)) return; if (only) limit(null); await music.lists.remove(p.id); go('all'); tell(`Deleted ${p.name}. Its songs are still in your library.`); }) }, 'Delete playlist')),
    h('ol', { className: 'rows' }, list.map((s, i) => h('li', {}, h('div', {}, h('div', { className: 't' }, `${i + 1}. ${s.title}`), h('div', { className: 'quiet' }, s.by)), h('div', { className: 'acts' }, button(`up ${s.id}`, { disabled: !i, ariaLabel: `Move ${s.title} up`, onclick: step(s, -1) }, 'Up'), button(`down ${s.id}`, { disabled: i === list.length - 1, ariaLabel: `Move ${s.title} down`, onclick: step(s, 1) }, 'Down'), button(`take ${s.id}`, { ariaLabel: `Take ${s.title} out of ${p.name}`, onclick: safe(async () => { await music.lists.take(p.id, s.id); draw(); }) }, 'Take out'))))));
  return h('div', { className: 'acts' }, list.length > 0 && button('start', { onclick: () => startList(p) }, 'Play this playlist'), button('add', { onclick: () => go(p.id, 'add') }, 'Add songs'), (list.length > 0 || only) && button('only', { ariaPressed: String(only), onclick: () => limit(only ? null : p) }, 'Only use this playlist'), button('edit', { className: 'text', onclick: () => go(p.id, 'edit') }, 'Edit playlist'),
    list.length > 0 && h('span', { className: 'quiet' }, `${list.some(s => !s.seconds) ? 'About ' : ''}${Math.round(list.reduce((t, s) => t + stays({ ...s.song, part: 0, parts: [{ start: 0, end: null }] }), 0) / 60)} minutes`));
}
function limit(p) { my.event.tubelist = p?.id ?? null; keep(); tube.rethink(); draw(); tell(p ? `Suggestions now only use ${p.name}.` : 'Suggestions use all your songs again.'); }

// ---- Drawing
export function draw() {
  if ($('youtube').hidden || $('youtube').dataset.pane !== 'music') return; if (!['all', 'liked'].includes(shelf.pick) && !opened()) Object.assign(shelf, { pick: 'all', mode: '' });
  const typing = document.activeElement?.matches?.('input[type=text],input[type=number],select') && $('ym-list').contains(document.activeElement), none = !songs.all.length, p = opened(), only = my.event.tubelist && music.lists.get(my.event.tubelist); drawNew();
  $('ym-first').hidden = !none || !!found || !!looking; $('ym-shelf').hidden = none; $('ym-about').hidden = none;
  if (none) return redraw($('ym-first'), [h('h2', {}, 'Save your first songs'), h('p', {}, songs.search ? 'Search for a song above and press Save, or paste a YouTube link.' : 'Type a song name above to find it on YouTube, copy its link and paste it here. You can paste many links at once.'), h('p', { className: 'quiet' }, 'The app looks up the speed, key, energy and genre of each song, then suggests what to play next.')]);
  const g = $('ym-genre'), was = g.value, names = GENRES.filter(x => songs.all.some(s => hasGenre(s, x))); if (g.dataset.all !== names.join()) { g.dataset.all = names.join(); g.replaceChildren(h('option', { value: '' }, 'Any'), ...names.map(n => h('option', { value: n }, n))); g.value = names.includes(was) ? was : ''; }
  const chip = (id, name) => button(`list ${id}`, { ariaPressed: String(shelf.pick === id), onclick: () => go(id) }, name);
  redraw($('ym-lists'), [chip('all', 'All songs'), chip('liked', 'Favourites'), ...songs.lists.map(q => chip(q.id, q.name)), button('new', { className: 'text', ariaExpanded: String(naming), onclick: () => { naming = !naming; draw(); $('ym-tools').querySelector('input')?.focus(); } }, 'New playlist')]);
  if (!($('ym-tools').contains(document.activeElement) && document.activeElement.matches('input'))) redraw($('ym-tools'), [naming && h('form', { className: 'group name', onsubmit: safe(async e => { const q = await music.lists.create(e.target.elements.name.value, { tube: true }); document.activeElement.blur(); go(q.id, 'add'); tell(`Made ${q.name}. Now choose its songs.`); }) }, h('label', {}, 'Name of the new playlist', h('input', { type: 'text', name: 'name', maxLength: 60 })), h('button', {}, 'Create playlist')), p && tools(p), only && only !== p && h('p', { className: 'note' }, `The app only suggests songs from ${only.name}. `, button('whole', { className: 'text', onclick: () => limit(null) }, 'Use all my songs'))]);
  $('ym-tools').hidden = !$('ym-tools').children.length; const { all, out } = filtered(), n = FILTERS.filter(isOn).length, max = (words() ? FEW : STEP) + shown, left = out.length - max, edit = shelf.mode === 'edit';
  $('ym-tune').textContent = n ? `Sort and filter, ${n} on` : 'Sort and filter'; $('ym-sort').options[0].textContent = p && shelf.mode !== 'add' ? 'Playlist order' : 'Newest first'; const todo = songs.looking ? Object.values(my.youtube.songs).filter(s => s.named && !s.facts).length : 0;
  $('ym-count').textContent = `${out.length === all.length ? many(all.length) : `${out.length} of ${many(all.length)}`}${todo ? `. Looking up the facts of ${many(todo)}` : ''}`; $('ym-count').hidden = edit; $('ym-list').hidden = edit; $('ym-more').hidden = left <= 0 || edit; $('ym-more').textContent = `Show ${Math.min(STEP, left)} more of ${left}`;
  if (typing || taps.length) return; // a field that is being filled in stays as it is
  redraw($('ym-list'), out.length ? out.slice(0, max).map(row) : [h('li', { className: 'none' }, h('p', {}, words() && !isLink(words()) ? 'Nothing you saved matches.' : n ? 'No song fits these filters. Change them or clear them.' : shelf.pick === 'liked' ? 'No favourites yet. Press the heart on a song to add it.' : 'No songs in this playlist yet. Press Add songs to choose some.'))]);
}
let sign = '';
tube.addEventListener('change', () => { const s = tube.decks.map(d => `${d.song?.id}${tube.on(d)}`).join() + tube.live + tube.busy; if (s !== sign) { sign = s; draw(); } }); songs.addEventListener('change', draw);
library.addEventListener('focusout', e => { if (e.target.matches('.about input, .about select')) setTimeout(draw, 50); });
