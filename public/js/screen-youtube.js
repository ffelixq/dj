// The Mix screen for YouTube songs, with the two players on top. The Music screen shares it (yt-library.js), so a playing video stays in view while the DJ looks for the next song.
import { evidence } from './crowd.js';
import { pastSets, report, size } from './screen-crowd.js';
import { crowd, my, screens, view } from './state.js';
import { $, h, say, sentence } from './ui.js';
import { board, drawBoard } from './yt-board.js';
import { named, phone, savePrefs, tube } from './yt-decks.js';
import { draw as drawLibrary, facts, library } from './yt-library.js';
import { PLAYS } from './yt-pick.js';
import { broken, songs } from './yt-songs.js';
import { chosen } from './why.js';
import { clockTime, seconds } from './youtube.js';

const root = $('youtube'), SIDES = ['Left', 'Right'], LENGTHS = [2, 4, 8, 12], TABS = { songs: 'Next song', board: 'Board', fades: 'Fades', more: 'More' };
const put = (e, text) => { if (e.textContent !== text) e.textContent = text; };
const small = (text, act, more) => h('button', { type: 'button', onclick: act, ...more }, text);
let open = -1, tab = 'songs', answer = null, fresh = null;

// ---- The two players
const sides = tube.decks.map(d => {
  const e = { d, when: h('p', { className: 'when' }), title: h('h2', {}), by: h('p', { className: 'by' }), clock: h('span', { className: 'clock' }), parts: h('div', { className: 'parts' }) };
  e.play = small('Play', () => tube.toggle(d.i)); e.start = small('Back to start', () => tube.jump(d, tube.part(d).start)); e.edit = small('', () => { open = open === d.i ? -1 : d.i; draw(); });
  e.volume = h('input', { type: 'range', min: 0, max: 100, value: 100, ariaLabel: `${SIDES[d.i]} volume`, oninput: v => { d.own = +v.target.value; tube.apply(); } });
  e.box = h('section', { className: 'ytdeck', ariaLabel: `${SIDES[d.i]} player` }, e.when, e.title, e.by, d.frame, h('div', { className: 'acts' }, e.play, e.start, e.clock), !phone && h('label', { className: 'vol' }, 'Volume', e.volume), e.edit, e.parts); return e;
});
const working = small('Working', () => tap('working'), { className: 'feel' }), losing = small('Losing them', () => tap('losing'), { className: 'feel' });
const stage = h('div', { className: 'up ytstage' }, h('div', { className: 'ytdecks' }, sides.map(e => e.box)),
  h('label', { className: 'ytcross', hidden: phone }, h('span', { className: 'sr' }, 'Crossfader'), h('span', { ariaHidden: 'true' }, 'Left'), h('input', { type: 'range', id: 'yt-cross', min: 0, max: 1, step: .01, value: 0, oninput: e => tube.slide(+e.target.value), onchange: () => tube.rest() }), h('span', { ariaHidden: 'true' }, 'Right')),
  h('div', { className: 'act' }, h('div', { className: 'say' }, h('span', { id: 'yt-told' }), h('small', { id: 'yt-hint', role: 'status' }), h('small', { id: 'yt-because', className: 'quiet' })), h('button', { id: 'yt-go', className: 'main', onclick: () => tube.fade() }), h('div', { id: 'yt-crowd', role: 'group', ariaLabel: 'How is the crowd?' }, h('span', {}, 'How is the crowd?'), working, losing)),
  h('div', { id: 'yt-answer', hidden: true }));

// ---- Below the players
const goal = h('select', { id: 'yt-goal', onchange: e => { tube.goal = e.target.value; tube.rethink(); draw(); } }, [['plan', 'Follow the plan'], ['up', 'Lift it'], ['same', 'Keep it level'], ['down', 'Cool it down']].map(([v, t]) => h('option', { value: v }, t)));
const choice = (name, id, options, change) => h('label', {}, name, h('select', { id, onchange: e => { change(e.target.value); savePrefs(); tube.rethink(); draw(); } }, options.map(([v, t]) => h('option', { value: v }, t))));
const panes = {
  songs: h('div', {}, h('div', { className: 'head' }, h('label', { className: 'goal' }, 'Next energy', goal)), h('div', { id: 'yt-ideas' })), board,
  fades: h('div', {}, h('div', { className: 'fields fades' }, !phone && choice('Fade for', 'yt-long', LENGTHS.map(n => [n, `${n} seconds`]), v => { my.prefs.ytfade = +v; }), choice('Play each song for', 'yt-play', Object.entries(PLAYS).map(([k, v]) => [k, v[0]]), v => { my.prefs.ytplay = v; })),
    h('label', { className: 'switch' }, h('input', { type: 'checkbox', role: 'switch', id: 'yt-auto', onchange: e => { my.prefs.ytauto = e.target.checked; tube.tail = 1; tube.apply(); savePrefs(); draw(); } }), 'Keep playing by itself'),
    h('p', { className: 'quiet' }, 'When a song ends, it fades out and the next one starts. YouTube only lets one video start by itself, so songs overlap only when you press Fade now or move the crossfader. A part you set yourself always plays to its own end.')),
  more: h('div', { id: 'yt-morepane' }, h('div', { className: 'acts' }, small('End set', finish, { id: 'yt-end' })), h('div', { id: 'yt-review' }), h('details', { id: 'yt-history' }, h('summary', {}, 'Played so far'), h('ol', {}), small('Copy the song list', copy)), h('details', { id: 'yt-sets', hidden: true }, h('summary', {}), h('div', {})),
    h('p', { className: 'quiet' }, phone ? 'On an iPad or iPhone, a web page cannot change the volume of a video, so songs switch over instead of fading.' : 'YouTube songs play through its own player, so they cannot go to your headphones only, and the vocals and bass cannot be changed. Ads may play.')) };
const tabs = h('div', { className: 'tabs', role: 'group', ariaLabel: 'Options' }, Object.entries(TABS).map(([k, name]) => h('button', { type: 'button', 'data-tab': k, onclick: () => { tab = k; draw(); } }, name)));
root.append(h('h1', { className: 'sr', id: 'yt-name' }, 'Mix'), stage, h('div', { id: 'yt-mix', className: 'low' }, h('div', { id: 'yt-empty', className: 'empty' }, h('h2', {}, 'Save some songs first'), h('p', {}, 'Add YouTube songs in Music. Then the app suggests what to play next, and you can fade between them here.'), h('div', { className: 'acts' }, small('Add songs', () => view('music'), { className: 'main' }))), tabs, Object.values(panes)), library);
pastSets($('yt-sets'));

function words() {
  const { a: d, b: o, busy } = tube, n = songs.all.length; let a, b = '', c = '';
  if (busy === 'waiting') { a = `Starting ${named(o.song)}`; b = 'If an ad plays, skip it when you can. The fade begins when the song does.'; } else if (busy) { a = `Fading into ${named(o.song)}`; b = phone ? '' : 'Move the crossfader to take over.'; }
  else if (!d.song && !o.song) { a = n ? 'Choose a song to start' : 'Your library is empty'; b = n ? 'Press Play next on a song below.' : ''; }
  else if (tube.on(d)) { const left = tube.left(d); a = d.loop ? `${named(d.song)} is looping` : tube.end(d) ? `${named(d.song)} has ${clockTime(left)} left` : `${named(d.song)} is playing`; b = !o.song ? 'Choose the next song below.' : tube.auto ? `Then ${named(o.song)} starts by itself. Press Fade now to blend them sooner.` : `Press Fade now to blend into ${named(o.song)}.`;
    if (o.song) c = { app: chosen(o.reasons, true), dj: 'You chose the next song.', set: 'The next song comes from your planned set.', list: 'The next song follows your playlist.' }[o.src]; }
  else { a = 'Ready when you are'; b = d.song ? `Press Play to start ${named(d.song)}.` : ''; }
  put($('yt-told'), a); put($('yt-hint'), tube.news || b); put($('yt-because'), c ?? '');
}

// ---- Saved parts of a song
function editor(d) {
  const song = d.song, p = tube.part(d), now = () => tube.part(d), show = q => (q === null ? '' : clockTime(q)), bad = t => { tube.say(t); }, wrong = 'The end has to come after the start.', save = change => { Object.assign(now(), change); songs.keep(d.song); const b = sides[d.i].parts.querySelector('[aria-pressed=true]'); if (b) put(b, now().name); draw(); };
  const field = (label, key, none) => h('div', { className: 'mark' }, h('label', {}, label, h('input', { type: 'text', inputMode: 'numeric', value: show(p[key]), 'data-mark': key, placeholder: none, onchange: e => { const v = e.target.value.trim(), s = v || key === 'start' ? seconds(v || '0') : null, no = v && s === null ? 'Write a time as 1:23.' : key === 'end' && s !== null && s <= now().start || key === 'start' && now().end !== null && s >= now().end ? wrong : ''; if (no) { e.target.value = show(now()[key]); return bad(no); } tube.news = ''; save({ [key]: s }); e.target.value = show(now()[key]); } })), small('Set to now', () => { const t = Math.round(tube.place(d) * 10) / 10; if (key === 'start' ? now().end !== null && t >= now().end : t <= now().start) return bad(wrong); tube.news = ''; save({ [key]: t }); sides[d.i].parts.querySelector(`[data-mark=${key}]`).value = show(t); }, { ariaLabel: `Set the ${label.toLowerCase()} to this moment` }));
  return [h('div', { className: 'chips', role: 'group', ariaLabel: `Parts of ${named(song)}` }, song.parts.map((q, i) => small(q.name, () => choose(d, i), { ariaPressed: String(q === p) })), small('New part', () => { const { song } = d; song.parts.push({ name: `Part ${song.parts.length}`, start: Math.floor(tube.place(d)), end: null }); choose(d, song.parts.length - 1); })),
    h('div', { className: 'marks2' }, h('label', {}, 'Name', h('input', { type: 'text', value: p.name, maxLength: 40, onchange: e => { save({ name: e.target.value.trim() || 'Part' }); e.target.value = now().name; } })), field('Start', 'start', '0:00'), field('End', 'end', 'End of song')), song.parts.length > 1 && p !== song.parts[0] && small('Remove this part', () => { d.song.parts.splice(d.song.parts.indexOf(now()), 1); choose(d, 0); }, { className: 'text' })].filter(Boolean);
}
function choose(d, i) { d.song.part = i; songs.keep(d.song); d.over = false; if (d.ready && !tube.on(d)) d.player.cueVideoById({ videoId: d.song.id, startSeconds: tube.part(d).start }); draw(true); } // a song that is playing goes on, and the new part counts from the next start

// ---- The crowd
function tap(kind) {
  const t = tube.tap(kind); if (!t) return; const cur = songs.view(tube.a.song.id), calm = s => ({ ...s, energy: s.energy ?? cur.energy ?? .6 }), why = kind === 'losing' && evidence({ ...t, song: calm(t.song) }, crowd.taps, tube.pool.map(calm), { song: cur, played: tube.played, through: tube.through, goal: tube.goal }, my.event);
  const known = why && (why.way !== 'energy' || cur.energy !== null), swapped = kind === 'losing' && tube.rethink(), move = known && { genre: `Suggestions now move away from ${why.genre}`, energy: `Suggestions now get ${why.up > 0 ? 'livelier' : 'calmer'}`, era: `Suggestions now move to ${why.aim < t.song.year ? 'older' : 'newer'} songs` }[why.way]; if (kind === 'losing') tab = 'songs';
  answer = { kind, text: kind === 'working' ? `Noted: ${t.song.title} is working. The next songs stay close to it.` : `${move ? `${move}, because ${why.because}.` : 'Noted, but your library has nothing clearly different to offer. Add more songs, or fill in the genre and energy of the ones you have.'}${swapped ? ' The app changed its next song.' : tube.b.song && tube.b.src !== 'app' ? ` ${named(tube.b.song)} stays next.` : ''}` }; draw();
}
function undo() { const t = crowd.undo(); answer = null; if (!t) return; tube.rethink(); say(`Undone. The tap on ${t.song.title} no longer counts.`); draw(); working.focus(); }
tube.addEventListener('played', () => { answer = null; if (tube.played.length === 1) { fresh = null; $('yt-review').replaceChildren(); } tube.rethink(); draw(); });

// ---- What played
function finish() {
  if (tube.playing && !confirm('Stop the music and end this set?')) return; fresh = tube.finish(); answer = null; tab = 'more';
  $('yt-review').replaceChildren(...(fresh ? [h('h2', {}, 'How the set went'), h('p', { className: 'quiet' }, `${fresh.name}, ${size(fresh)}. It is kept in Past sets below.`), ...report(fresh)] : [])); tube.fill(); draw();
}
crowd.addEventListener('change', () => { if (fresh && !crowd.past.includes(fresh)) { fresh = null; $('yt-review').replaceChildren(); } });
async function copy() { try { await navigator.clipboard.writeText(tube.played.map((s, i) => `${i + 1}. ${s.title} ${s.page}`).join('\n')); say('Copied the song list.'); } catch { say('The browser blocked copying.'); } }

// ---- Suggestions
function ideas() {
  const { a, b } = tube, next = b.song && songs.view(b.song.id), on = tube.playing, all = tube.ranked(), top = next && (all.find(p => p.song.id === next.id) ?? { song: next, reasons: b.reasons, missing: [] }), list = [...(top ? [top] : []), ...all.filter(p => p.song.id !== next?.id).slice(0, 6)], waiting = tube.queue.map(id => songs.view(id)).filter(Boolean);
  const key = JSON.stringify([next?.id, on, !!tube.busy, waiting.map(s => s.id), list.map(p => [p.song.id, p.song.title, p.reasons, p.missing, facts(p.song)])]), box = $('yt-ideas'); if (box.key === key) return; box.key = key; const was = box.contains(document.activeElement) && document.activeElement.ariaLabel;
  const row = p => { const is = p === top, why = [...p.reasons, ...(p.missing?.length ? [`${p.missing.join(' and ')} not known yet`] : [])]; return h('li', { className: is ? 'on' : '' }, h('img', { src: `https://i.ytimg.com/vi/${p.song.id}/mqdefault.jpg`, alt: '', loading: 'lazy' }), h('div', {}, h('div', { className: 't' }, p.song.title), h('div', { className: 'quiet' }, [p.song.by, facts(p.song)].filter(Boolean).join('. '))), h('div', {}, sentence(why)), small(is ? 'Playing next' : 'Play next', () => { if (!is) tube.choose(p.song.id); }, { disabled: !!tube.busy, ariaPressed: String(is), ariaLabel: is ? `${p.song.title} plays next` : `Play ${p.song.title} next` })); };
  box.replaceChildren(...(list.length ? [h('ol', { className: 'rows tubeideas' }, list.map(row))] : [h('div', { className: 'empty' }, h('h2', {}, 'No other song fits right now'), h('p', {}, a.song ? 'Everything that suits this event has played. Add more songs, or change the event.' : 'Add more songs, or change the event.'))]),
    waiting.length > 0 && h('details', { className: 'planned' }, h('summary', {}, `Then, from your planned set, ${waiting.length} more`), h('ol', { className: 'told' }, waiting.map(s => h('li', {}, s.title))), small('Let the app choose instead', () => { tube.queue = []; tube.rethink(); draw(); })) || '', h('div', { className: 'acts' }, small('Pick from all your songs', () => view('music'))));
  if (was) [...box.querySelectorAll('button')].find(e => e.ariaLabel === was)?.focus();
}

// ---- Drawing
function draw(all = false) {
  if (root.hidden) return; const { live: now, busy, playing: any } = tube, mix = root.dataset.pane === 'booth', none = !songs.all.length; put($('yt-name'), mix ? 'Mix' : 'Music');
  root.classList.toggle('playing', any || !!busy); stage.hidden = none && !any || !mix && !any && !busy;
  for (const e of sides) {
    const { d } = e, s = d.song, playing = tube.on(d); e.box.classList.toggle('live', d.i === now); put(e.when, !s ? SIDES[d.i] : playing && d.i === now ? 'Playing now' : busy ? 'Coming in now' : d.i === now ? 'First' : 'Next'); put(e.title, s ? named(s) : 'Empty'); put(e.by, s?.by ?? ''); put(e.play, playing ? 'Pause' : 'Play'); e.play.disabled = !d.ready || !s || !!busy; e.start.disabled = e.play.disabled; e.edit.hidden = !s; if (!s) { e.parts.hidden = true; put(e.clock, ''); continue; }
    put(e.edit, open === d.i ? 'Done' : `Part: ${tube.part(d).name}`); e.edit.setAttribute('aria-expanded', String(open === d.i)); e.parts.hidden = open !== d.i;
    const key = JSON.stringify([s.id, s.part, s.parts.length, open === d.i]); if (open === d.i && (all || e.parts.key !== key)) { const f = e.parts.contains(document.activeElement) && document.activeElement, n = f && [...e.parts.querySelectorAll('button,input')].indexOf(f); e.parts.key = key; e.parts.replaceChildren(...editor(d)); if (f) [...e.parts.querySelectorAll('button,input')][n]?.focus(); }
  }
  const { a, b } = tube, go = $('yt-go'); put(go, busy === 'fading' ? 'Fading' : busy ? 'Starting' : tube.on(a) ? phone ? 'Switch now' : 'Fade now' : 'Play'); go.disabled = !!busy || (tube.on(a) ? !b.ready || !b.song || broken.has(b.song.id) : !(a.song ? a : b).ready); if (!phone && !tube.hand) $('yt-cross').value = tube.x;
  $('yt-crowd').hidden = !crowd.live?.tube || !tube.on(a) || !mix; working.classList.toggle('chosen', answer?.kind === 'working'); losing.classList.toggle('chosen', answer?.kind === 'losing'); $('yt-answer').hidden = !answer || !mix; if (answer && $('yt-answer').key !== answer) { $('yt-answer').key = answer; $('yt-answer').replaceChildren(h('p', { role: 'status' }, answer.text), h('div', { className: 'acts' }, answer.kind === 'losing' && small('Fade out now', () => tube.fade()), small('Undo last tap', undo))); }
  words(); if (!mix) return;
  $('yt-empty').hidden = !none; tabs.hidden = none; for (const [k, e] of Object.entries(panes)) e.hidden = none || k !== tab; for (const e of tabs.children) e.setAttribute('aria-pressed', String(e.dataset.tab === tab)); if (none) return;
  if (tab === 'songs') { goal.value = tube.goal; ideas(); } if (tab === 'board') drawBoard(); if (tab === 'fades') { if (!phone) $('yt-long').value = my.prefs.ytfade ?? 4; $('yt-play').value = my.prefs.ytplay ?? 'full'; $('yt-auto').checked = tube.auto; }
  if (tab === 'more') { $('yt-end').hidden = !tube.played.length; const list = $('yt-history'); list.hidden = !tube.played.length; const key = tube.played.length; if (list.key !== key) { list.key = key; list.querySelector('ol').replaceChildren(...tube.played.map(s => h('li', {}, s.title))); } }
}
tube.addEventListener('change', () => draw()); songs.addEventListener('change', () => { if (!tube.busy && !root.hidden) tube.rethink(); draw(); });
tube.addEventListener('tick', () => { for (const e of sides) { const { d } = e; if (!d.song) continue; const L = tube.long(d); put(e.clock, L ? `${clockTime(tube.place(d))} of ${clockTime(L)}` : tube.part(d).start ? `Starts at ${clockTime(tube.part(d).start)}` : ''); } words(); });

screens.youtube = name => {
  if (typeof name === 'string') root.dataset.pane = name; else songs.tell(); // without a name: another device changed something
  if (typeof name === 'string') { tube.news = ''; tube.come(); songs.start(); } if (root.dataset.pane === 'booth') tube.fill(); draw(); drawLibrary();
};
