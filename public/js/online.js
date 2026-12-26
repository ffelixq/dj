// The personal app: one owner, no sign-in. The library, settings and own sound files are the same on every device.
import { api } from './account.js';
import { copiesOf } from './copies.js';
import { music, my, screens, set } from './state.js';
import * as store from './store.js';
import { Sync } from './sync.js';
import { follow } from './theme.js';
import { $, h, say } from './ui.js';

const tabs = 'BroadcastChannel' in globalThis ? new BroadcastChannel('dj-account') : null;
let on = null, most = null, there = new Map(), here = new Set(), working = '', failed = new Map(), full = '', going = null, again = false, user = null;
const sync = new Sync({ store, music, my, api, personal: true, online: id => there.has(id), shown() { tabs?.postMessage('library'); if (!$('youtube').hidden) screens.youtube(); follow(my.prefs.colours); if (set.now) set.suggest(); if (!$('event').hidden && !$('event').contains(document.activeElement)) screens.event(); } });
const owned = () => [...new Set(music.songs.flatMap(s => copiesOf(s).filter(c => c.source === 'own').map(c => c.id)))];
const title = id => music.songs.find(s => copiesOf(s).some(c => c.id === id))?.title ?? 'A song';
const said = async r => { try { return (await r.json()).error; } catch { return `The server answered ${r.status}.`; } };
const tell = () => { if (!$('online')) return; draw(); };

// ---- Own sound files ----
async function look() { const r = await api('files'); on = r.on; there = new Map(Object.entries(r.files ?? {})); most = r.most; }
async function fetchOwn(id) {
  let r; try { r = await fetch('/api/files/' + id); } catch { throw new Error('This song is kept online and there is no connection.'); } if (!r.ok) throw new Error(await said(r));
  const b = await r.arrayBuffer(); store.put('files', new Blob([b]), id).then(() => { here.add(id); tell(); }).catch(() => {}); return b; // kept here too, so it plays without internet next time
}
// Removed songs are remembered until their online file is gone too
const drops = async () => await store.get('settings', 'dropped') ?? [];
async function dropOwn(id) { await store.put('settings', [...new Set([...await drops(), id])], 'dropped'); }
async function clean() {
  for (const id of await drops()) {
    if (!owned().includes(id) && there.has(id)) { const r = await fetch('/api/files/' + id, { method: 'DELETE' }); if (!r.ok) throw new Error(await said(r)); there.delete(id); }
    await store.put('settings', (await drops()).filter(d => d !== id), 'dropped');
  }
}
async function upload() {
  here = new Set(await store.keys('files')); full = '';
  for (const id of owned()) {
    if (there.has(id) || !here.has(id) || failed.get(id)?.stays) continue; const f = await store.get('files', id); if (!f) continue;
    if (f.size > most.one) { failed.set(id, { stays: true, why: `is larger than ${Math.round(most.one / 1e6)} MB, so it stays on this device` }); continue; }
    working = `Uploading ${title(id)}`; tell(); const r = await fetch('/api/files/' + id, { method: 'PUT', body: f });
    if (r.ok) { there.set(id, f.size); failed.delete(id); } else { const why = await said(r); if (r.status === 507) { full = why; break; } failed.set(id, { why: `could not be uploaded. ${why}` }); }
  }
}
// The list first, then the files. One tab does this at a time.
function round() {
  if (going) { again = true; return going; }
  const job = async () => {
    try { user ??= (await api('account')).user?.id ?? null; await look(); } catch (e) { sync.set(e.offline ? 'offline' : 'failed', e.message); return; }
    if (user) await (sync.user ? sync.run() : sync.start(user)); if (!on || user && sync.status !== 'done') return;
    try { await clean(); const n = there.size; await upload(); if (there.size > n) tabs?.postMessage('files'); } catch (e) { failed.set('', { why: e instanceof TypeError ? '' : e.message }); } finally { working = ''; }
  };
  going = (async () => { do { again = false; await (navigator.locks ? navigator.locks.request('dj-online', job) : job()); } while (again); })().finally(() => { going = null; tell(); }); return going;
}
let timer = null; const soon = (wait = 1500) => { if (sync.quiet) return; timer ??= setTimeout(() => { timer = null; round(); }, wait); };

// ---- What the Music screen says about it ----
const size = b => (b < 1e6 ? 'less than 1 MB' : b < 1e9 ? `${Math.round(b / 1e6)} MB` : `${(b / 1e9).toFixed(1)} GB`), songs = n => `${n} ${n === 1 ? 'song' : 'songs'}`;
async function bring(e) {
  const ids = owned().filter(id => !here.has(id) && there.has(id)); let n = 0; e.target.disabled = true;
  for (const id of ids) { say(`Saving ${title(id)} on this device, ${++n} of ${ids.length}`); try { await store.put('files', new Blob([await fetchOwn(id)]), id); here.add(id); } catch (x) { say(x.message); tell(); return; } } say('All your own songs are on this device, so they play without internet.'); tell();
}
function draw() {
  const box = $('online'), mine = owned(), up = mine.filter(id => there.has(id)).length, missing = mine.filter(id => !here.has(id) && there.has(id)).length, used = [...there.values()].reduce((a, b) => a + b, 0), bad = [...failed].filter(([id, f]) => f.why && (!id || mine.includes(id)));
  const state = { off: 'Checking your other devices.', busy: 'Saving your song list and settings online.', done: 'Your song list, playlists and settings are saved online and are the same on all your devices.', offline: 'No connection. Your changes are saved here and go online later.', failed: `Not saved online yet. ${sync.note} Your changes are saved here and will be tried again.` }[sync.status] ?? '';
  box.replaceChildren(h('p', {}, state), ...(on === null ? [] : on ? [mine.length > 0 && h('p', {}, `${up} of your ${songs(mine.length)} from your own files ${up === 1 && mine.length === 1 ? 'is' : 'are'} online, using ${size(used)} of ${size(most.all)}. ${working ? working + '.' : full}`),
    ...bad.map(([id, f]) => h('p', {}, id ? `${title(id)} ${f.why}.`.replace('..', '.') : f.why)), missing > 0 && h('p', {}, `${songs(missing)} will load from online when played. `, h('button', { type: 'button', className: 'text', onclick: bring }, 'Save them on this device too'))] : [h('p', {}, 'Your own sound files stay on this device. Online storage for them is not switched on yet.')]).filter(Boolean));
}
export function startOnline() {
  music.fetchOwn = fetchOwn; music.dropOwn = dropOwn; music.keptOnline = () => on === true;
  music.addEventListener('change', e => { if (!e.detail) soon(); tell(); }); music.addEventListener('kept', () => tabs?.postMessage('library')); addEventListener('saved', () => { tabs?.postMessage('library'); soon(); });
  sync.addEventListener('status', tell); addEventListener('online', () => soon(0));
  const back = () => { if (!document.hidden) soon(0); }; document.addEventListener('visibilitychange', back); setInterval(back, 120000);
  if (tabs) tabs.onmessage = async ({ data }) => { if (data === 'files') return soon(0); if (data !== 'library') return; await music.open(); for (const k of ['event', 'prefs', 'learn', 'youtube']) Object.assign(my[k], await store.get('settings', k)); sync.quiet = true; music.tell(); sync.quiet = false; follow(my.prefs.colours); if (!$('event').hidden && !$('event').contains(document.activeElement)) screens.event(); };
  store.keys('files').then(k => { here = new Set(k); tell(); }); draw(); round();
}
