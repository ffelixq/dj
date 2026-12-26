// The YouTube screen: two official YouTube players as two decks. It only uses the controls that YouTube documents for its player.
// Rules it keeps: the sound is never changed or taken out, both players stay in view and uncovered, and only one of them ever starts by itself.
import { my, screens, set } from './state.js';
import * as store from './store.js';
import { $, h } from './ui.js';
import { clockTime, following, fresh, inOrder, links, merge, move, NO, remove, seconds, stale, volumes } from './youtube.js';

const root = $('youtube'), LENGTHS = [2, 4, 8, 12], TAIL = 3, SIDES = ['Left', 'Right'];
const phone = /iPad|iPhone/.test(navigator.userAgent) || /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1; // Apple does not let a page change the volume of a video there
const put = (e, text) => { if (e.textContent !== text) e.textContent = text; }, wait = ms => new Promise(ok => setTimeout(ok, ms));
const decks = [0, 1].map(i => ({ i, song: null, player: null, ready: false, own: 100, el: {} })), broken = new Map();
let x = 0, busy = '', turn = 0, tail = 1, news = '', open = -1;
const live = () => (x < .5 ? 0 : 1), on = d => d.ready && [1, 3].includes(d.player.getPlayerState()), named = s => s.title || 'YouTube song', part = d => d.song.parts[Math.min(d.song.part, d.song.parts.length - 1)];
const place = d => (d.ready ? d.player.getCurrentTime() || 0 : 0), long = d => (d.ready ? d.player.getDuration() || 0 : 0), end = d => part(d).end ?? long(d);
function apply() { const v = volumes(x, decks.map(d => d.own), tail); decks.forEach((d, i) => d.ready && d.player.setVolume(v[i])); }

// ---- Keeping the list
async function keep(song) { if (song) song.at = Date.now(); my.youtube = merge(my.youtube, { songs: {}, gone: {} }); await store.put('settings', my.youtube, 'youtube'); dispatchEvent(new Event('saved')); }
async function name(song) {
  const r = await fetch('/api/youtube/' + song.id).catch(() => null), d = await r?.json().catch(() => null);
  if (r?.ok) { Object.assign(song, { title: d.title, by: d.by, named: Date.now() }); broken.delete(song.id); return ''; } if (r && [403, 404].includes(r.status)) return d?.error ?? 'It cannot play here.'; return null; // null: not known, so let the player find out
}
async function add(text) {
  const found = links(text); if (!found.length) return false; let n = 0; const no = []; news = found.length > 1 ? `Adding ${found.length} songs` : 'Adding the song'; draw();
  for (const { id, from } of found) {
    const have = my.youtube.songs[id]; if (have) { if (from && !have.parts.some(p => p.start === from)) { have.parts.push({ name: `From ${clockTime(from)}`, start: from, end: null }); await keep(have); } no.push(`${named(have)} is already in your list.`); continue; }
    const song = fresh(id, from, Date.now() + n), why = await name(song); if (why) { no.push(`That video was not added. ${why}`); continue; } my.youtube.songs[id] = song; await keep(song); n++;
  }
  const last = inOrder(my.youtube).at(-1); news = [n === 1 ? `Added ${named(last)}.` : n ? `Added ${n} songs.` : '', ...no].filter(Boolean).join(' '); if (n) for (const d of decks) if (!d.song) { const s = inOrder(my.youtube).find(s => !decks.some(q => q.song?.id === s.id)); if (s) load(d.i, s); } draw(); return true;
}

// ---- The players
let script = null;
const api = () => script ??= new Promise((ok, no) => { const fail = () => { script = null; no(new Error('YouTube did not load. Check your connection. An ad blocker may also stop it.')); }, slow = setTimeout(fail, 20000); globalThis.onYouTubeIframeAPIReady = () => { clearTimeout(slow); ok(); }; const s = h('script', { src: 'https://www.youtube.com/iframe_api', onerror: () => { clearTimeout(slow); s.remove(); fail(); } }); document.head.append(s); });
async function load(i, song) {
  const d = decks[i], cue = () => d.player.cueVideoById({ videoId: song.id, startSeconds: part(d).start }); d.song = song; draw();
  try { await api(); } catch (e) { news = e.message; draw(); return; } if (d.song !== song) return;
  if (d.ready) { cue(); apply(); return; } if (d.player) return; // still starting: it picks up the newest song when it is ready
  const spot = h('div'); d.el.frame.replaceChildren(spot); d.player = new YT.Player(spot, { videoId: song.id, width: '100%', height: '100%', playerVars: { playsinline: 1, origin: location.origin, start: Math.floor(part(d).start) }, events: {
    onReady: () => { d.ready = true; if (d.song.id !== song.id) d.player.cueVideoById({ videoId: d.song.id, startSeconds: part(d).start }); apply(); draw(); },
    onStateChange: ({ data }) => { if (data === 1) { if (root.hidden) return d.player.pauseVideo(); quiet(); } draw(); },
    onError: ({ data }) => { broken.set(d.song.id, NO[data] ?? 'It does not play here.'); news = `${named(d.song)} does not play. ${broken.get(d.song.id)}`; if (auto()) follow(i); draw(); },
    onAutoplayBlocked: () => { turn++; busy = ''; news = 'This browser waits for a tap. Press Play.'; draw(); } } });
}
function quiet() { if (set.state === 'playing') { set.hush?.(); set.pause(); } } // never together with the app's own decks
const auto = () => !!my.prefs.ytauto;
const follow = i => { const s = following(my.youtube, decks[1 - i].song?.id ?? decks[i].song?.id, new Set(broken.keys())); if (s && s.id !== decks[1 - i].song?.id) load(i, s); };
// Really playing: the time moves, which it does not while an ad is on
async function moving(d, me) { let was = place(d); for (let t = 0; t < 600; t++) { await wait(150); if (me !== turn || broken.has(d.song.id)) return false; const now = place(d); if (d.player.getPlayerState() === 1 && now > was + .05 && now < was + 1) return true; was = now; } return false; }
function play(d) { quiet(); news = ''; const t = place(d), p = part(d); if (t < p.start - 1 || t >= end(d) - .5 && end(d)) d.player.seekTo(p.start, true); d.player.unMute(); d.player.playVideo(); }
function toggle(i) { const d = decks[i]; if (!d.ready) return; if (on(d)) d.player.pauseVideo(); else { if (!on(decks[1 - i])) { x = i; tail = 1; } apply(); play(d); } draw(); }

// The DJ pressed Fade: the other song starts silently, and when it really plays the two change places
async function fade() {
  const to = 1 - live(), a = decks[live()], b = decks[to]; if (busy) return; if (!on(a)) return toggle(a.song ? live() : to); if (!b.ready || broken.has(b.song.id)) return;
  const me = ++turn; busy = 'waiting'; b.player.seekTo(part(b).start, true); b.own ??= 100; x = 1 - to; apply(); if (phone) b.player.unMute(); play(b); draw();
  if (!await moving(b, me)) { if (me === turn) { busy = ''; b.player.pauseVideo(); news ||= `${named(b.song)} did not start. Try again, or choose another song.`; draw(); } return; }
  busy = 'fading'; draw(); const began = performance.now(), ms = (phone ? .3 : my.prefs.ytfade ?? 4) * 1000;
  for (let u = 0; u < 1;) { u = Math.min(1, (performance.now() - began) / ms); x = to ? u : 1 - u; apply(); $('yt-cross').value = x; await wait(50); if (me !== turn) return; }
  done(a);
}
function done(old) { busy = ''; tail = 1; old.player.pauseVideo(); if (auto()) follow(old.i); draw(); }
function slide(v) { if (busy === 'fading') { turn++; busy = ''; } if (busy) return; x = v; apply(); draw(); } // taking the crossfader stops an automatic fade
function rest() { const [a, b] = decks; if (busy) return; if (x === 0 && on(b)) b.player.pauseVideo(); if (x === 1 && on(a)) a.player.pauseVideo(); }

// Several times a second: the clocks, and what happens when a part ends
const seen = el => { const r = el.getBoundingClientRect(); return Math.min(r.bottom, innerHeight) - Math.max(r.top, 0) > r.height / 2; };
function tick() {
  if (root.hidden) return; const d = decks[live()], o = decks[1 - live()];
  for (const q of decks) { if (!q.song) continue; const L = end(q), t = place(q); put(q.el.clock, long(q) ? `${clockTime(t)} of ${clockTime(long(q))}` : part(q).start ? `Starts at ${clockTime(part(q).start)}` : ''); if (q !== d && on(q) && !busy && L && t >= L) q.player.pauseVideo(); }
  if (busy || !d.ready || !d.song) return words(); const L = end(d), left = L - place(d), playing = d.player.getPlayerState() === 1, over = d.player.getPlayerState() === 0 || playing && L && left <= .15;
  if (auto() && !phone && playing && L) { const v = Math.max(0, Math.min(1, left / TAIL)); if (v !== tail) { tail = v; apply(); } }
  if (over && !d.over) {
    if (d.player.getPlayerState() !== 0) d.player.pauseVideo();
    if (auto() && o.ready && o.song && !broken.has(o.song.id)) { if (document.hidden) return; // it does not start a video that nobody can see
      if (!seen(o.el.frame)) o.el.frame.scrollIntoView({ block: 'center' }); d.over = true; tail = 1; x = o.i; o.player.seekTo(part(o).start, true); apply(); play(o); follow(d.i); draw(); } else { d.over = true; tail = 1; apply(); news = `This part of ${named(d.song)} has ended.`; draw(); }
  } else if (!over) d.over = false;
  words();
}
function words() {
  const d = decks[live()], o = decks[1 - live()], n = inOrder(my.youtube).length; let a, b = '';
  if (busy === 'waiting') { a = `Starting ${named(o.song)}`; b = 'If an ad plays, skip it when you can. The fade begins when the song does.'; } else if (busy) { a = `Fading into ${named(o.song)}`; b = phone ? '' : 'Move the crossfader to take over.'; }
  else if (!d.song && !o.song) { a = n ? 'Load a song on each side' : 'Add your first songs'; b = n ? 'Press Load next in your list below.' : 'Paste two YouTube links below, and they go on the two players.'; }
  else if (on(d)) { const left = end(d) - place(d); a = end(d) ? `${named(d.song)} has ${clockTime(left)} left` : `${named(d.song)} is playing`; b = !o.song ? 'Load the next song below.' : auto() ? `Then ${named(o.song)} starts by itself. Press Fade now to blend them sooner.` : `Press Fade now to blend into ${named(o.song)}.`; }
  else { a = 'Ready when you are'; b = d.song ? `Press Play to start ${named(d.song)}.` : ''; }
  put($('yt-told'), a); put($('yt-hint'), news || b);
}

// ---- What it looks like
for (const d of decks) {
  const e = d.el, small = (text, act, more) => h('button', { type: 'button', onclick: act, ...more }, text); e.when = h('p', { className: 'when' }); e.title = h('h2', {}); e.by = h('p', { className: 'by' }); e.frame = h('div', { className: 'frame' }, h('p', { className: 'quiet' }, 'No song yet'));
  e.play = small('Play', () => toggle(d.i)); e.start = small('Back to start', () => { if (d.ready) { d.over = false; d.player.seekTo(part(d).start, true); if (!on(d) && !busy) { d.player.pauseVideo(); } } }); e.clock = h('span', { className: 'clock' });
  e.volume = h('input', { type: 'range', min: 0, max: 100, value: 100, ariaLabel: `${SIDES[d.i]} volume`, oninput: v => { d.own = +v.target.value; apply(); } });
  e.edit = small('', () => { open = open === d.i ? -1 : d.i; draw(); }); e.parts = h('div', { className: 'parts' });
  e.box = h('section', { className: 'ytdeck', ariaLabel: `${SIDES[d.i]} player` }, e.when, e.title, e.by, e.frame, h('div', { className: 'acts' }, e.play, e.start, e.clock), !phone && h('label', { className: 'vol' }, 'Volume', e.volume), e.edit, e.parts);
}
root.append(h('h1', { className: 'sr' }, 'YouTube'), h('div', { className: 'up' }, h('div', { className: 'ytdecks' }, decks.map(d => d.el.box)),
  h('label', { className: 'ytcross', hidden: phone }, h('span', { className: 'sr' }, 'Crossfader'), h('span', { ariaHidden: 'true' }, 'Left'), h('input', { type: 'range', id: 'yt-cross', min: 0, max: 1, step: .01, value: 0, oninput: e => slide(+e.target.value), onchange: rest }), h('span', { ariaHidden: 'true' }, 'Right')),
  h('div', { className: 'act' }, h('div', { className: 'say' }, h('span', { id: 'yt-told' }), h('small', { id: 'yt-hint', role: 'status' })), h('button', { id: 'yt-go', className: 'main', onclick: fade }), !phone && h('label', { className: 'fadefor' }, 'Fade for', h('select', { id: 'yt-long', onchange: e => { my.prefs.ytfade = +e.target.value; store.put('settings', my.prefs, 'prefs'); dispatchEvent(new Event('saved')); } }, LENGTHS.map(n => h('option', { value: n }, `${n} seconds`)))),
    h('label', { className: 'switch' }, h('span', {}, 'Keep playing'), h('input', { type: 'checkbox', role: 'switch', id: 'yt-auto', onchange: e => { my.prefs.ytauto = e.target.checked; tail = 1; apply(); store.put('settings', my.prefs, 'prefs'); dispatchEvent(new Event('saved')); if (e.target.checked && !busy && decks[live()].song) { const o = decks[1 - live()]; if (!o.song) follow(o.i); } draw(); } }))) ),
  h('div', { className: 'low' }, h('form', { id: 'yt-add', onsubmit: async e => { e.preventDefault(); const q = $('yt-q').value.trim(); if (!q) return; if (/youtu/.test(q) || /^https?:/.test(q)) { if (await add(q)) $('yt-q').value = ''; else { news = 'That link has no video in it. Open one song on YouTube and copy its link.'; draw(); } } } }, h('input', { type: 'text', id: 'yt-q', ariaLabel: 'YouTube link, or a song to look for', placeholder: 'Paste a YouTube link, or type a song name', maxLength: 4000, autocomplete: 'off', enterKeyHint: 'go', oninput: find }), h('button', { id: 'yt-addgo', className: 'main' }, 'Add'), h('a', { id: 'yt-find', className: 'button main', target: '_blank', rel: 'noopener', hidden: true }, 'Look on YouTube')),
    h('p', { className: 'quiet', id: 'yt-how' }), h('div', { className: 'head' }, h('h2', { id: 'yt-count' })), h('ol', { id: 'yt-list', className: 'rows' }),
    h('p', { className: 'quiet keys' }, 'Keys: Space fades, F and J play or pause each side, and the left and right arrows move the crossfader. Click beside the videos first.'),
    h('p', { className: 'quiet' }, phone ? 'On an iPad or iPhone, a web page cannot change the volume of a video, so songs switch over instead of fading.' : 'YouTube songs play through its own player, so they cannot go to your headphones only, and the vocals, bass and speed cannot be changed. Ads may play.')));
// A song name opens YouTube's own search in a new tab. The link comes back by copy and paste.
function find() { const q = $('yt-q').value.trim(), name = q && !/youtu|^https?:/.test(q); $('yt-find').hidden = !name; $('yt-addgo').hidden = !!name; $('yt-find').href = 'https://www.youtube.com/results?' + new URLSearchParams({ search_query: q }); put($('yt-how'), name ? 'This opens YouTube in a new tab. Copy the link of the song you want and paste it here.' : ''); }
$('yt-q').addEventListener('keydown', e => { if (e.key === 'Enter' && !$('yt-find').hidden) { e.preventDefault(); $('yt-find').click(); } });

function editor(d) {
  const { song } = d, p = part(d), show = q => (q === null ? '' : clockTime(q)), save = change => { Object.assign(p, change); keep(song); const b = d.el.parts.querySelector('[aria-pressed=true]'); if (b) put(b, p.name); draw(); }, field = (label, key, none) => h('div', { className: 'mark' }, h('label', {}, label, h('input', { type: 'text', inputMode: 'numeric', value: show(p[key]), 'data-mark': key, placeholder: none, onchange: e => { const v = e.target.value.trim(), s = v || key === 'start' ? seconds(v || '0') : null; if (v && s === null) { news = 'Write a time as 1:23.'; e.target.value = show(p[key]); return draw(); } if (key === 'end' && s !== null && s <= p.start || key === 'start' && p.end !== null && s >= p.end) { news = 'The end has to come after the start.'; e.target.value = show(p[key]); return draw(); } news = ''; save({ [key]: s }); e.target.value = show(p[key]); } })), h('button', { type: 'button', ariaLabel: `Set the ${label.toLowerCase()} to this moment`, onclick: () => { const t = Math.round(place(d) * 10) / 10; if (key === 'start' ? p.end !== null && t >= p.end : t <= p.start) { news = 'The end has to come after the start.'; return draw(); } news = ''; save({ [key]: t }); d.el.parts.querySelector(`[data-mark=${key}]`).value = show(t); } }, 'Set to now'));
  return [h('div', { className: 'chips', role: 'group', ariaLabel: `Parts of ${named(song)}` }, song.parts.map((q, i) => h('button', { type: 'button', ariaPressed: String(q === p), onclick: () => choose(d, i) }, q.name)), h('button', { type: 'button', onclick: () => { const t = Math.floor(place(d)); song.parts.push({ name: `Part ${song.parts.length}`, start: t, end: null }); choose(d, song.parts.length - 1); } }, 'New part')),
    h('div', { className: 'marks2' }, h('label', {}, 'Name', h('input', { type: 'text', value: p.name, maxLength: 40, onchange: e => { save({ name: e.target.value.trim() || 'Part' }); e.target.value = p.name; } })), field('Start', 'start', '0:00'), field('End', 'end', 'End of song')), song.parts.length > 1 && h('button', { type: 'button', className: 'text', onclick: () => { song.parts.splice(song.parts.indexOf(p), 1); choose(d, 0); } }, 'Remove this part')].filter(Boolean);
}
function choose(d, i) { d.song.part = i; keep(d.song); d.over = false; if (d.ready && !on(d)) d.player.cueVideoById({ videoId: d.song.id, startSeconds: part(d).start }); draw(true); } // a song that is playing goes on, and the new part counts from the next start
function row(s, i, n) {
  const at = decks.find(d => d.song?.id === s.id), playing = at && on(at), target = () => { const [a, b] = decks; return !a.song ? 0 : !b.song ? 1 : on(decks[live()]) || busy ? 1 - live() : at ? at.i : 1 - live(); };
  return h('li', { className: at ? 'on' : '' }, h('img', { src: `https://i.ytimg.com/vi/${s.id}/mqdefault.jpg`, alt: '', loading: 'lazy', width: 128, height: 72 }), h('div', {}, h('div', { className: 't' }, h('a', { href: `https://www.youtube.com/watch?v=${s.id}`, target: '_blank', rel: 'noopener' }, named(s))), h('div', { className: 'quiet' }, [s.by, broken.get(s.id) ?? `Plays ${part({ song: s }).name === 'Whole song' ? 'the whole song' : part({ song: s }).name}`].filter(Boolean).join('. '))),
    h('div', { className: 'acts' }, h('button', { disabled: !!at || !!busy, onclick: () => { news = ''; load(target(), s); }, ariaLabel: `Load ${named(s)}` }, at ? playing && at.i === live() ? 'Playing' : 'Loaded' : 'Load next'), h('button', { disabled: !i, ariaLabel: `Move ${named(s)} up`, onclick: () => { move(my.youtube, s.id, -1, Date.now()); keep(); draw(); } }, 'Up'), h('button', { disabled: i === n - 1, ariaLabel: `Move ${named(s)} down`, onclick: () => { move(my.youtube, s.id, 1, Date.now()); keep(); draw(); } }, 'Down'), h('button', { disabled: !!playing, ariaLabel: `Remove ${named(s)}`, onclick: () => { if (!confirm(`Remove ${named(s)} and its saved parts from your list?`)) return; if (at) { at.player?.stopVideo?.(); at.song = null; } remove(my.youtube, s.id, Date.now()); keep(); draw(); } }, 'Remove')));
}
let drawn = '';
function draw(all = false) {
  if (root.hidden) return; const now = live(), any = decks.some(on);
  for (const d of decks) {
    const e = d.el, s = d.song, playing = on(d); if (s && my.youtube.songs[s.id]) d.song = my.youtube.songs[s.id]; e.box.classList.toggle('live', d.i === now); put(e.when, !s ? SIDES[d.i] : playing && d.i === now ? 'Playing now' : busy ? 'Coming in now' : any ? 'Next' : d.i === now ? 'First' : 'Next'); put(e.title, s ? named(s) : 'Empty'); put(e.by, s?.by ?? ''); put(e.play, playing ? 'Pause' : 'Play'); e.play.disabled = !d.ready || !!busy; e.start.disabled = !d.ready || !!busy; e.edit.hidden = !s; if (!s) { e.parts.hidden = true; put(e.clock, ''); continue; }
    put(e.edit, open === d.i ? 'Done' : `Part: ${part(d).name}`); e.edit.setAttribute('aria-expanded', String(open === d.i)); e.parts.hidden = open !== d.i;
    const key = JSON.stringify([s.id, s.part, s.parts.length, open === d.i]); if (open === d.i && (all || e.parts.key !== key)) { const f = e.parts.contains(document.activeElement) && document.activeElement, n = f && [...e.parts.querySelectorAll('button,input')].indexOf(f); e.parts.key = key; e.parts.replaceChildren(...editor(d)); if (f) [...e.parts.querySelectorAll('button,input')][n]?.focus(); }
  }
  const a = decks[now], b = decks[1 - now], go = $('yt-go'); put(go, busy === 'fading' ? 'Fading' : busy ? 'Starting' : on(a) ? phone ? 'Switch now' : 'Fade now' : 'Play'); go.disabled = !!busy || (on(a) ? !b.ready || broken.has(b.song?.id) : !(a.song ? a : b).ready); if (!phone) { $('yt-cross').value = x; $('yt-long').value = my.prefs.ytfade ?? 4; } $('yt-auto').checked = auto(); words();
  const list = inOrder(my.youtube), key = JSON.stringify([list, decks.map(d => [d.song?.id, on(d)]), now, !!busy, [...broken]]); if (key === drawn) return; drawn = key; const f = $('yt-list').contains(document.activeElement) && document.activeElement.ariaLabel;
  put($('yt-count'), list.length ? `Your YouTube songs, ${list.length}` : 'Your YouTube songs'); $('yt-list').replaceChildren(...(list.length ? list.map((s, i) => row(s, i, list.length)) : [h('li', { className: 'none' }, h('p', { className: 'quiet' }, 'The songs you add stay here, with the parts you save, on all your devices.'))])); if (f) [...$('yt-list').querySelectorAll('button')].find(b => b.ariaLabel === f && !b.disabled)?.focus();
}

// Leaving this screen hides the players, so they stop
new MutationObserver(() => { if (!root.hidden) return; turn++; busy = ''; tail = 1; for (const d of decks) if (d.ready && on(d)) d.player.pauseVideo(); }).observe(root, { attributes: true, attributeFilter: ['hidden'] });
addEventListener('keydown', e => {
  if (root.hidden || e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input,select,textarea,button,a')) return; const act = { Space: fade, KeyF: () => toggle(0), KeyJ: () => toggle(1), ArrowLeft: () => { slide(Math.max(0, Math.round((x - .05) * 100) / 100)); rest(); }, ArrowRight: () => { slide(Math.min(1, Math.round((x + .05) * 100) / 100)); rest(); } }[e.code]; if (!act || phone && /Arrow/.test(e.code)) return; e.preventDefault(); act();
});
setInterval(tick, 200);
let renewed = false;
screens.youtube = () => { draw(); if (renewed) return; renewed = true; (async () => { const old = Object.values(my.youtube.songs).filter(s => stale(s, Date.now())); for (const s of old) { if (await name(s) === '') await keep(s); else if (s.named) { s.title = s.by = ''; s.named = 0; await keep(s); } } if (old.length) draw(); })(); };
