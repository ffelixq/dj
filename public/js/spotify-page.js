// The Spotify page. It is a page of its own, so Spotify never sounds together with the decks and its songs stay apart from other music.
import { AGES } from './choose.js';
import { summary } from './event-plan.js';
import { api, arrive, connect, connected, forEvent, goodId, here, inside, leave, playlists, search, token } from './spotify.js';
import * as store from './store.js';
import { colours, follow } from './theme.js';
import { $, h, say, time } from './ui.js';

const saved = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
let queue = saved('dj-spotify-list') ?? [], at = -1, state = null, player = null, mine = '', device = '', tab = 'search', sent = '', busy = false, found = { kind: '' }, prefs = {}, event = null, polling = 0;
const channel = 'BroadcastChannel' in globalThis ? new BroadcastChannel('dj-sound') : null, tabs = 'BroadcastChannel' in globalThis ? new BroadcastChannel('dj-account') : null;
const keepList = () => { try { localStorage.setItem('dj-spotify-list', JSON.stringify(queue)); } catch { /* it lasts until the page closes */ } };
async function settings() { prefs = await store.get('settings', 'prefs').catch(() => null) ?? {}; event = await store.get('settings', 'event').catch(() => null); }
async function savePrefs(change) { await settings(); prefs = { ...prefs, ...change }; await store.put('settings', prefs, 'prefs'); tabs?.postMessage('library'); } // the main app copies it to your other devices
async function safe(job) { try { return await job(); } catch (e) { say(e.message); if (e.signin) screen(); } }

// ---- The player in this page, or another device where Spotify is open ----
let loading = null;
const load = () => loading ??= new Promise((ok, no) => {
  const fail = m => { loading = null; no(new Error(m)); }, slow = setTimeout(() => fail('Spotify’s player did not start in this browser. Open the Spotify app on this device, then choose it under Play on.'), 15000);
  globalThis.onSpotifyWebPlaybackSDKReady = () => {
    player = new Spotify.Player({ name: 'DJ app', volume: .9, enableMediaSession: true, getOAuthToken: give => token().then(give).catch(e => { say(e.message); if (e.signin) screen(); }) });
    player.addListener('ready', ({ device_id }) => { clearTimeout(slow); mine = device_id; ok(); devices(); }); player.addListener('not_ready', () => { mine = ''; say('Spotify’s player lost its connection. It comes back by itself.'); });
    player.addListener('initialization_error', () => { clearTimeout(slow); fail('This browser cannot play Spotify. Open the Spotify app on this device, then choose it under Play on.'); }); player.addListener('authentication_error', e => { clearTimeout(slow); fail(`Spotify did not accept the sign-in. ${e.message}`); });
    player.addListener('account_error', () => { clearTimeout(slow); fail('Playing in the app needs Spotify Premium.'); say('Playing in the app needs Spotify Premium.'); }); player.addListener('playback_error', () => say('Spotify could not play that song. Press Next to skip it.')); player.addListener('autoplay_failed', () => say('This browser waits for a tap. Press Play.'));
    player.addListener('player_state_changed', s => { if (!device) heard(s && { track: s.track_window.current_track, paused: s.paused, position: s.position, duration: s.duration }); }); player.connect();
  };
  const s = h('script', { src: 'https://sdk.scdn.co/spotify-player.js', onerror: () => { clearTimeout(slow); s.remove(); fail('Spotify’s player could not be loaded. Check your connection.'); } }); document.head.append(s);
});
function heard(s) {
  state = s && { ...s, when: Date.now() }; if (s?.track) { const ids = [s.track.uri, s.track.linked_from?.uri], from = Math.max(0, at), i = [...queue.keys()].map(k => (k + from) % queue.length).find(k => ids.includes(queue[k].uri)); at = i ?? -1; }
  if (s && !s.paused) channel?.postMessage('spotify'); draw();
}
async function devices() { const list = await api('me/player/devices').then(d => d.devices, () => []); const box = $('device'); box.replaceChildren(h('option', { value: '' }, 'This browser'), ...list.filter(d => d.id && d.id !== mine && !d.is_restricted).map(d => h('option', { value: d.id }, d.name))); box.value = device; if (box.value !== device) { device = ''; box.value = ''; } }
async function poll() { if (!device || document.hidden) return; const s = await api('me/player').catch(() => null); if (device) heard(s?.item && { track: s.item, paused: !s.is_playing, position: s.progress_ms, duration: s.item.duration_ms }); }
const uris = i => queue.slice(i, i + 100).map(s => s.uri);
const play = (i, position_ms = 0) => safe(async () => {
  if (busy || !queue[i]) return; busy = true; try {
    if (!device) { player?.activateElement(); if (!mine) say('Starting Spotify'); await load(); player.activateElement(); }
    const list = uris(i); await api('me/player/play', { method: 'PUT', query: { device_id: device || mine }, body: { uris: list, position_ms: Math.round(position_ms) } }); at = i; sent = list.join(); say(''); if (device) setTimeout(poll, 800);
  } finally { busy = false; draw(); }
});
const place = () => (state ? Math.min(state.duration, state.position + (state.paused ? 0 : Date.now() - state.when)) : 0);
// The order changed while a song plays: Spotify gets the new list and carries on from the same moment
let later = 0; function changed() { keepList(); draw(); clearTimeout(later); if (!state || state.paused || at < 0) return; later = setTimeout(() => { if (state && !state.paused && at >= 0 && uris(at).join() !== sent) play(at, place()); }, 900); }
const active = () => state && at >= 0;
async function toggle() { if (!active()) return play(Math.max(0, at)); if (state.paused && uris(at).join() !== sent) return play(at, place()); if (device) { await api(`me/player/${state.paused ? 'play' : 'pause'}`, { method: 'PUT', query: { device_id: device } }); return poll(); } await player.activateElement(); await player.togglePlay(); }

// ---- The list ----
function add(songs) { const have = new Set(queue.map(s => s.uri)), fresh = songs.filter(s => !have.has(s.uri)); queue.push(...fresh); changed(); say(fresh.length ? `Added ${fresh.length === 1 ? fresh[0].title : `${fresh.length} songs`}.` : 'Already in the list.'); }
function move(i, by) { const now = queue[at], [s] = queue.splice(i, 1); queue.splice(i + by, 0, s); at = queue.indexOf(now); changed(); }
function drop(i) { const now = queue[at]; queue.splice(i, 1); at = i === at ? -1 : queue.indexOf(now); changed(); }
const name = s => (s.link ? h('a', { href: s.link, target: '_blank', rel: 'noopener', title: `Open ${s.title} on Spotify` }, s.title) : s.title);
const row = (s, acts, more = {}) => h('li', more, s.cover ? h('img', { src: s.cover, alt: '', loading: 'lazy' }) : h('span', {}), h('div', {}, h('div', { className: 't' }, name(s)), h('div', { className: 'quiet' }, `${s.artist}, ${time(s.seconds)}${s.explicit ? ', explicit' : ''}`)), h('div', { className: 'acts' }, acts));
const button = (text, act, more = {}) => h('button', { type: 'button', onclick: () => safe(act), ...more }, text);
let drawn = '';
function draw() {
  const now = active() ? queue[at] : null, t = state?.track, title = now?.title ?? t?.name, sign = JSON.stringify([queue.map(s => s.uri), at]);
  $('title').replaceChildren(now ? name(now) : t ? name({ title: t.name, link: `https://open.spotify.com/track/${t.uri.split(':').at(-1)}` }) : queue.length ? 'Ready when you are' : 'Choose some songs'); $('artist').textContent = now?.artist ?? t?.artists?.map(a => a.name).join(', ') ?? (queue.length ? 'Press Play to start your list.' : 'Search, open a playlist, or let the app pick for your event.');
  const art = now?.art ?? t?.album?.images?.at(-1)?.url ?? ''; if ($('art').dataset.src !== art) { $('art').dataset.src = art; $('art').replaceChildren(...(art ? [h('img', { src: art, alt: `Cover of ${title}` })] : [])); }
  $('toggle').textContent = state && !state.paused ? 'Pause' : 'Play'; $('toggle').disabled = !queue.length && !state; $('back').disabled = at <= 0; $('next').disabled = at < 0 || at >= queue.length - 1; tick();
  if (sign === drawn) return; drawn = sign; const n = queue.length, total = queue.reduce((a, s) => a + s.seconds, 0); $('count').textContent = n ? `Your list, ${n} ${n === 1 ? 'song' : 'songs'}, ${Math.round(total / 60)} min` : 'Your list'; $('clear').hidden = !n;
  const was = document.activeElement?.dataset?.k; $('queue').replaceChildren(...(n ? queue.map((s, i) => row(s, [i !== at && button('Play', () => play(i), { ariaLabel: `Play ${s.title}` }), button('Up', () => move(i, -1), { disabled: !i, ariaLabel: `Move ${s.title} up`, 'data-k': `up ${s.uri}` }), button('Down', () => move(i, 1), { disabled: i === n - 1, ariaLabel: `Move ${s.title} down`, 'data-k': `down ${s.uri}` }), button('Remove', () => drop(i), { ariaLabel: `Remove ${s.title}` })], i === at ? { 'aria-current': 'true' } : {})) : [h('p', { className: 'quiet' }, 'Songs you add show up here, in the order they play.')]));
  if (was) [...$('queue').querySelectorAll('[data-k]')].find(b => b.dataset.k === was && !b.disabled)?.focus(); results();
}
function tick() { const p = place(), d = state?.duration || 0; $('bar').firstElementChild.style.width = d ? `${p / d * 100}%` : '0'; $('time').textContent = d ? `${time(p / 1000)} of ${time(d / 1000)}` : ''; }

// ---- Finding songs ----
function results() {
  const box = $('found'), have = new Set(queue.map(s => s.uri)), list = songs => h('ul', { className: 'songs' }, songs.map(s => row(s, [button(have.has(s.uri) ? 'Added' : 'Add', () => add([s]), { disabled: have.has(s.uri), ariaLabel: `Add ${s.title}` })]))), f = found; $('find').hidden = tab !== 'search';
  for (const b of $('tabs').children) b.setAttribute('aria-pressed', String(b.dataset.tab === tab)); if (f.wait) return box.replaceChildren(h('p', {}, f.wait));
  if (tab === 'event') return box.replaceChildren(...[h('p', {}, event ? summary(event) : 'Set up your event in the main app first, so the app knows the genres, ages and length.'), event && h('p', { className: 'quiet' }, 'The app searches Spotify for your genres, from years your guests are likely to know. Spotify does not share speed, key or energy, so check the order yourself.'), event && h('div', { className: 'acts' }, button(f.songs ? 'Find others' : 'Find songs for my event', suggest, { className: f.songs ? '' : 'main' }), f.songs?.length > 0 && button('Add all', () => add(f.songs), { className: 'main' })), f.songs && (f.songs.length ? list(f.songs) : h('p', {}, 'Spotify had no songs for this event. Choose other genres in the main app.'))].filter(Boolean));
  if (f.kind === 'lists') return box.replaceChildren(h('div', { className: 'lists' }, h('button', { type: 'button', onclick: () => open({ id: 'liked', name: 'Liked songs' }) }, 'Liked songs'), f.lists.map(p => h('button', { type: 'button', onclick: () => open(p) }, p.name, p.count !== undefined && h('span', {}, `${p.count}`)))), ...(f.more ? [h('div', { className: 'acts' }, button('Show more playlists', moreLists))] : []));
  if (f.kind === 'songs') return box.replaceChildren(...[f.title && h('h3', {}, f.title), f.title && h('div', { className: 'acts' }, button('Back to playlists', lists), f.songs.length > 0 && button('Add all of it', () => whole(f.id))), f.songs.length ? list(f.songs) : h('p', {}, 'No songs to show.'), f.more && h('div', { className: 'acts' }, button('Show more', f.more))].filter(Boolean)); box.replaceChildren();
}
let turn = 0; // only the newest question may answer
const ask = async (wait, job) => { const me = ++turn; found = { wait }; results(); try { const r = await job(); if (me === turn) found = r; } catch (e) { if (me === turn) found = { kind: '' }; throw e; } finally { if (me === turn) results(); } };
const look = () => safe(async () => {
  const q = $('q').value.trim(); if (!q) return;
  await ask('Searching', async () => { const first = await search(q), f = { kind: 'songs', songs: first.songs }; let next = 10; const more = async () => { const r = await search(q, next); next += 10; f.songs = [...f.songs, ...r.songs]; f.more = r.more && next < 100 && more; if (found === f) results(); }; f.more = first.more && more; return f; });
});
const lists = () => ask('Opening your playlists', async () => { const r = await playlists(); return { kind: 'lists', ...r }; });
const moreLists = async () => { const f = found, r = await playlists(f.lists.length); found = { kind: 'lists', lists: [...f.lists, ...r.lists], more: r.more }; results(); };
const open = p => safe(() => ask(`Opening ${p.name}`, async () => { const first = await inside(p.id), f = { kind: 'songs', id: p.id, title: p.name, songs: first.songs }; let next = first.next; const more = async () => { const r = await inside(p.id, next); next = r.next; f.songs = [...f.songs, ...r.songs]; f.more = r.more && more; if (found === f) results(); }; f.more = first.more && more; return f; }));
async function whole(id) { const all = []; say('Adding the playlist'); for (let o = 0; o < 500; o += 50) { const r = await inside(id, o, 50); all.push(...r.songs); if (!r.more) break; } add(all); }
const suggest = () => ask('Looking for songs that suit your event', async () => ({ kind: 'event', songs: await forEvent(event, AGES[event.age]?.age) }));

// ---- Start ----
function screen() {
  const on = connected(), id = prefs.spotify ?? ''; $('setup').hidden = on; $('player').hidden = !on; $('leave').hidden = !on; if (on) return draw();
  $('clientid').value = id; $('idbox').hidden = $('steps').hidden = !!id; $('other').hidden = !id; $('redirect').textContent = here();
}
$('join').onsubmit = e => { e.preventDefault(); safe(async () => { const id = $('clientid').value.trim(); if (!goodId(id)) throw new Error('That is not a client ID. It has 32 letters and numbers.'); await savePrefs({ spotify: id }); await connect(id); }); };
$('other').onclick = () => { $('idbox').hidden = $('steps').hidden = false; $('other').hidden = true; $('clientid').select(); };
$('copy').onclick = async () => { try { await navigator.clipboard.writeText(here()); say('Copied.'); } catch { say('This browser would not copy it. Select the address and copy it yourself.'); } };
$('leave').onclick = () => { player?.disconnect(); leave(); location.reload(); };
$('find').onsubmit = e => { e.preventDefault(); look(); };
$('tabs').onclick = e => { const t = e.target.dataset.tab; if (!t) return; tab = t; turn++; found = { kind: '' }; results(); if (t === 'lists') safe(lists); };
$('toggle').onclick = () => safe(toggle); $('next').onclick = () => play(at + 1); $('back').onclick = () => play(at - 1);
$('clear').onclick = () => { if (!confirm('Clear the whole list?')) return; queue = []; at = -1; changed(); };
$('device').onfocus = $('device').onpointerdown = () => devices(); $('device').onchange = () => safe(async () => { const to = $('device').value, was = active() && !state.paused ? place() : null, i = at; if (!to) await load(); else if (!device) await player?.pause(); else if (device) await api('me/player/pause', { method: 'PUT', query: { device_id: device } }).catch(() => {}); device = to; clearInterval(polling); if (device) polling = setInterval(poll, 5000); if (was !== null) await play(i, was); });
if (channel) channel.onmessage = ({ data }) => { if (data === 'decks' && !device && state && !state.paused) { player.pause(); say('Paused, because the decks are playing in another tab.'); } };
setInterval(() => { if (state && !state.paused) tick(); }, 500); document.addEventListener('visibilitychange', () => { if (!document.hidden) settings().then(results); });
await settings(); colours(document.querySelector('.top nav'), id => savePrefs({ colours: id })); follow(prefs.colours);
await safe(async () => { if (await arrive()) say('Spotify is connected.'); }); screen(); if (connected()) load().catch(e => { say(e.message); devices(); });
