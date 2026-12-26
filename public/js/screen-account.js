// The Account screen: passkeys, syncing between devices, your data, and clearing this browser.
import * as account from './account.js';
import { music, my, screens, set } from './state.js';
import * as store from './store.js';
import { Sync, unpack } from './sync.js';
import { follow } from './theme.js';
import { $, h, say } from './ui.js';

let part = 'sync', me = null, trouble = '', code = '', stranger = false, busy = false, typed = { name: '', code: '' };
const tabs = 'BroadcastChannel' in globalThis ? new BroadcastChannel('dj-account') : null;
const sync = new Sync({ store, music, my, api: account.api, shown() { tabs?.postMessage('library'); follow(my.prefs.colours); if (set.now) set.suggest(); if (!$('event').hidden && !$('event').contains(document.activeElement)) screens.event(); } });
// Another tab may be open. It reads playlists and settings again, so neither tab saves old ones over new ones.
if (tabs) { music.addEventListener('kept', () => tabs.postMessage('library')); addEventListener('saved', () => tabs.postMessage('library')); }
const date = t => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
const when = t => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const songs = n => `${n} ${n === 1 ? 'song' : 'songs'}`;

// Runs one action at a time and says what went wrong in plain words
async function act(job, doing) {
  if (busy) return; const e = document.activeElement; draw.from = $('account').contains(e) ? { id: e.id, text: e.textContent } : null; busy = true; if (doing) say(doing); draw();
  let text = ''; try { text = await job(); } catch (e) { if (e.signin) await out(false); text = e.message; } finally { busy = false; draw(); draw.from = null; if (text || doing) say(text); }
}
const button = (text, job, more = {}) => h('button', { type: 'button', disabled: busy, onclick: () => act(job, more.doing), ...(more.main && { className: 'main' }), ...(more.label && { ariaLabel: more.label }) }, text);

async function arrived(profile) {
  me = profile; if (profile.code) code = profile.code; typed = { name: '', code: '' }; stranger = await sync.foreign(me.user.id); if (!stranger) sync.start(me.user.id); tabs?.postMessage('account');
}
async function out(forget) { me = { on: true }; code = ''; stranger = false; await sync.stop({ forget }); tabs?.postMessage('account'); }
async function clearAll() {
  const db = await new Promise((ok, no) => { const r = indexedDB.open('dj'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }), names = [...db.objectStoreNames];
  await new Promise((ok, no) => { const t = db.transaction(names, 'readwrite'); for (const n of names) t.objectStore(n).clear(); t.oncomplete = ok; t.onerror = t.onabort = () => no(new Error('This browser could not clear its storage.')); }); db.close();
  for (const name of await globalThis.caches?.keys().catch(() => []) ?? []) await caches.delete(name);
  localStorage.removeItem('dj-colours');
}

function status() {
  const box = $('syncstate'); if (!box) return; const ask = sync.parted.length, tab = $('tab-sync'), name = PARTS.sync + (ask ? `, ${ask} to decide` : ''); if (tab.textContent !== name) tab.textContent = name;
  const words = { off: 'Not syncing.', busy: sync.note, done: `Up to date. Last synced ${sync.last ? when(sync.last) : 'just now'}.`, offline: 'No connection. Your changes are saved in this browser and will sync later.', failed: `Not synced yet. ${sync.note} Your changes are saved in this browser and will be tried again.`, signin: 'You were signed out. Your changes are saved in this browser. Sign in again to sync them.' };
  box.textContent = words[sync.status] + (sync.big.length ? ` Too large to sync: ${sync.big.join(', ')}.` : '');
  const list = (id, title, text, rows) => $(id).replaceChildren(...(rows.length ? [h('h2', {}, title), h('p', { className: 'quiet' }, text), h('ul', { className: 'rows' }, rows)] : []));
  if (!$('away')) return;
  const key = JSON.stringify([sync.away, sync.parted.map(s => s.id), busy]); if (status.key === key && $('away').childNodes.length + $('parted').childNodes.length) return; status.key = key;
  list('away', 'On your other device', 'The sound stays on the device where you added it. Choose the same file here in Music and it joins this library, with what the app already knows about it.', sync.away.map(s => h('li', {}, h('div', {}, h('div', { className: 't' }, s.title), h('div', { className: 'quiet' }, s.artist || 'Your file')), button('Remove', async () => { if (confirm(`Remove ${s.title} from your account? The device that has the file will ask before removing it there.`)) { await sync.forgetAway(s.id); return `${s.title} was removed from your account.`; } }, { label: `Remove ${s.title} from your account` }))));
  list('parted', 'Removed on your other device', 'These are your own files, so they stay here until you decide.', sync.parted.map(s => h('li', {}, h('div', {}, h('div', { className: 't' }, s.title), h('div', { className: 'quiet' }, s.artist || 'Your file')), h('div', { className: 'acts' }, button('Keep', async () => { await sync.keepParted(s); await sync.run(); return `${s.title} is back in your account.`; }, { label: `Keep ${s.title}` }), button('Remove here too', async () => { await music.remove(s); await sync.run(); return `${s.title} was removed.`; }, { label: `Remove ${s.title} here too` })))));
}

const browserPart = () => h('div', {}, h('h2', {}, 'This browser'), h('p', { className: 'quiet' }, `${songs(music.songs.length)} and your settings are saved in this browser${me?.user ? '' : ', with or without an account'}.`),
  h('div', { className: 'acts' }, button('Clear this browser', async () => {
    if (!confirm(`Remove ${songs(music.songs.length)}, your saved files, your past sets and your settings from this browser?${me?.user ? ' You will be signed out here. What is in your account stays there, but your own sound files and past sets are only in this browser.' : ' This cannot be undone.'}`)) return;
    if (me?.user) await account.signOut(); await out(true); set.stop(); await clearAll(); tabs?.postMessage('reload'); location.reload();
  })));
// Each state of the screen gives { title, up, low }: the main thing on the dark part, and the rest on the panel
const plain = text => ({ up: [h('p', { className: 'say' }, text)], low: [browserPart()] });

function signedOut() {
  const field = (id, label, key, more) => h('label', {}, label, h('input', { type: 'text', id, value: typed[key], autocomplete: 'off', oninput: e => { typed[key] = e.target.value; }, ...more }));
  const form = (className, job, ...kids) => h('form', { className, onsubmit: e => { e.preventDefault(); act(job, 'Follow the steps from your browser or device'); } }, ...kids);
  if (!account.canUse()) return plain('This browser does not support passkeys, so it cannot use accounts. The rest of the app works.');
  return {
    up: [h('p', { className: 'say' }, 'You do not need an account. With one, your song list, playlists and settings follow you to your other devices.'),
      form('join', async () => { await arrived(await account.signUp(typed.name)); return 'Your account is ready. Save your recovery code now.'; }, field('name', 'Name to show', 'name', { maxLength: 40, required: true }), h('button', { className: 'main', disabled: busy }, 'Create account'),
        button('Sign in with a passkey', async () => { await arrived(await account.signIn()); return `Signed in as ${me.user.name}.`; }, { doing: 'Follow the steps from your browser or device' })),
      h('p', { className: 'quiet' }, 'You sign in with your fingerprint, face or screen lock, using a passkey. There is no password, and the app asks for no email address.')],
    low: [h('div', { className: 'two' },
      h('div', {}, h('h2', {}, 'Cannot sign in?'), h('details', { open: !!typed.code }, h('summary', {}, 'I lost my passkey'), h('p', { className: 'quiet' }, 'Your recovery code lets you make a new passkey. It works once, and you get a new code.'),
        form('fields', async () => { await arrived(await account.recover(typed.code)); return 'You are back in, and signed out everywhere else. Save your new recovery code.'; }, field('codein', 'Recovery code', 'code', { maxLength: 60, required: true, autocapitalize: 'characters', spellcheck: false }), h('button', { disabled: busy }, 'Use this code')))),
      browserPart())],
  };
}

// The code is shown once, so nothing else is on screen until it is saved
const codeScreen = () => ({ title: h('h1', { tabIndex: -1, id: 'codehead' }, 'Save your recovery code'), low: null, up: [h('p', { className: 'say' }, 'If you lose every passkey, this code is the only way back in. It is shown once.'), h('p', { id: 'code' }, code), h('p', { className: 'quiet' }, 'Write it down, or keep it in a password manager.'),
  h('div', { className: 'acts' }, h('button', { type: 'button', className: 'main', onclick: () => { code = ''; draw(); $('accounthead').focus(); } }, 'I have saved it'), h('button', { type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(code); say('Copied.'); } catch { say('This browser would not copy it. Select the code and copy it yourself.'); } } }, 'Copy the code'))] });

const strangerPart = () => [h('p', { className: 'say' }, `This browser holds another account’s library. It has ${songs(music.songs.length)}, saved while a different account was signed in. Nothing is synced until you choose.`),
  h('div', { className: 'acts' }, button('Add them to this account', async () => { stranger = false; await sync.start(me.user.id); return 'Added.'; }, { main: true }), button('Clear them from this browser', async () => { if (!confirm('Remove those songs, the saved files, the past sets and the settings from this browser? This cannot be undone.')) return; set.stop(); await clearAll(); tabs?.postMessage('reload'); location.reload(); }))];

const signOut = () => button('Sign out', async () => { if (!stranger) await sync.run(); const late = !stranger && sync.status !== 'done'; if (late && !confirm('Your latest changes have not synced yet. Sign out anyway? They stay in this browser.')) return; await account.signOut(); await out(true); return 'Signed out. Your library is still in this browser.'; });
const PARTS = { sync: 'Syncing', keys: 'Signing in', data: 'Your data' };
const parts = {
  sync: () => [h('div', { id: 'away' }), h('div', { id: 'parted' }), h('div', { className: 'two' }, h('div', {}, h('h2', {}, 'What is copied to your devices'), h('p', { className: 'quiet' }, 'Your song list and what the app knows about each song, your playlists, your event, how you like to mix, your colours and the lessons you finished.')), h('div', {}, h('h2', {}, 'What stays where it is'), h('p', { className: 'quiet' }, 'Your own sound files and past sets. They are only in the browser where you added or made them. On another device, add the same files once and the app knows them again.')))],
  keys: () => [h('div', { className: 'two' },
    h('div', {}, h('h2', {}, 'Passkeys'), h('ul', { className: 'rows' }, me.passkeys.map(p => h('li', {}, h('div', {}, h('div', { className: 't' }, `Added ${when(p.created)}${p.here ? ', used to sign in here' : ''}`), h('div', { className: 'quiet' }, `${p.synced ? 'Can be shared between your devices by your password manager' : 'Stays on one device'}. ${p.used ? `Last used ${when(p.used)}` : p.here ? 'Made on this device' : 'Not used to sign in yet'}.`)),
      me.passkeys.length > 1 && button('Remove', async () => { if (!confirm('Remove this passkey? Devices signed in with it will be signed out.')) return; me = await account.removePasskey(p.id); return 'Passkey removed.'; }, { label: `Remove the passkey added ${when(p.created)}` })))),
      me.passkeys.length < 2 && h('p', { className: 'quiet' }, 'Add a second one, so losing a device does not lock you out.'), h('div', { className: 'acts' }, button('Add a passkey', async () => { me = await account.addPasskey(); return 'Passkey added.'; }, { doing: 'Follow the steps from your browser or device' }))),
    h('div', {}, h('h2', {}, 'Recovery code'), h('p', { className: 'quiet' }, `Made on ${date(me.user.recoveryMade)}. A new one replaces it.`), h('div', { className: 'acts' }, button('Make a new code', async () => { code = (await account.newCode()).code; me = await account.load(); return 'Your old code no longer works. Save the new one.'; })),
      h('h2', { className: 'more' }, 'Lost a device?'), h('p', { className: 'quiet' }, 'This ends every sign-in, here too. Also remove the passkey that was on it.'), h('div', { className: 'acts' }, button('Sign out everywhere', async () => { if (!stranger) await sync.run(); await account.signOut(true); await out(true); return 'Signed out on every device.'; }))))],
  data: () => [h('div', { className: 'two' },
    h('div', {}, h('h2', {}, 'Download'), h('p', { className: 'quiet' }, 'A file with everything your account holds, apart from the scrambled codes used for checking. Your sound files are not in it, because they are never sent to the server.'), h('div', { className: 'acts' }, button('Download my data', download, { doing: 'Collecting your data' }))),
    browserPart(),
    h('div', {}, h('h2', {}, 'Delete'), h('p', { className: 'quiet' }, 'This removes your account and everything saved in it from the server. Your library stays in this browser.'), h('div', { className: 'acts' }, button('Delete my account', async () => { if (!confirm('Delete your account and everything saved in it, on the server? Your library stays in this browser. This cannot be undone.')) return; await account.remove(); await out(true); return 'Your account and everything in it was deleted. Your library is still in this browser.'; }))))],
};
function signedIn() {
  return { title: h('h1', { id: 'accounthead', tabIndex: -1 }, me.user.name),
    up: stranger ? [strangerPart(), h('div', { className: 'acts' }, signOut())] : [h('p', { id: 'syncstate', className: 'say', role: 'status' }), h('div', { className: 'acts' }, button('Sync now', async () => { await sync.run(); }), signOut())],
    low: [h('div', { className: 'tabs', role: 'group', ariaLabel: 'Account' }, Object.entries(PARTS).map(([k, name]) => h('button', { type: 'button', ariaPressed: String(k === part), id: `tab-${k}`, onclick: () => { part = k; draw(); } }, name))), parts[part]()] };
}

async function download() {
  const d = await account.api('account/data'), records = []; let since = 0;
  for (let more = true; more;) { const p = await account.api('sync?since=' + since); since = p.seq; more = p.more; for (const r of p.records) records.push({ id: r.id, changed: new Date(r.updated).toISOString(), ...(r.deleted ? { deleted: true } : { data: await unpack(r.data) }) }); }
  const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify({ made: new Date().toISOString(), ...d, records }, null, 1)], { type: 'application/json' })), download: 'dj-app-my-data.json' });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); return 'Your data was downloaded.';
}

function draw() {
  const box = $('account'); if (box.hidden) return; const now = document.activeElement, from = draw.from ?? (box.contains(now) ? { id: now.id, text: now.textContent } : null);
  const { title, up, low } = me?.user ? (code ? codeScreen() : signedIn()) : me?.on ? signedOut() : me ? plain('Accounts are not switched on yet. Everything else works, and your library is saved in this browser.') : plain(trouble || 'Loading'), head = title ?? h('h1', { id: 'accounthead', tabIndex: -1 }, 'Your account');
  box.replaceChildren(h('div', { className: 'up' }, h('div', { className: 'title' }, head), h('div', { className: 'me' }, up.flat())), ...(low ? [h('div', { className: 'low' }, low.flat())] : [])); status.key = ''; status();
  if (code && !draw.code) $('codehead').focus(); else if (from && !busy) ((from.id && $(from.id)) || [...box.querySelectorAll('button')].find(b => b.textContent === from.text) || head).focus(); draw.code = code;
}
async function refresh() {
  const was = me?.user?.id;
  try { me = await account.load(); trouble = ''; } catch (e) { trouble = e.offline ? 'No connection, so your account cannot be opened. The app still works with what is saved here.' : e.message; if (!was) me = null; draw(); return; }
  if (!me.user) { if (was) { await sync.stop(); } } else if (me.user.id !== was) { stranger = await sync.foreign(me.user.id); if (!stranger) sync.start(me.user.id); } draw();
}

sync.addEventListener('status', () => { if (sync.status === 'signin') { me = { on: true }; sync.user = null; draw(); say('You were signed out of your account. Your library is still here.'); } else if (!$('account').hidden) status(); });
screens.account = () => { draw(); if (!me || trouble) refresh(); };
export function startAccount() {
  music.addEventListener('change', e => { if (!e.detail) sync.soon(); }); addEventListener('saved', () => sync.soon());
  addEventListener('online', () => (me?.user ? sync.soon(0) : refresh()));
  const look = () => { if (!document.hidden && me?.user && !stranger) sync.soon(0); }; document.addEventListener('visibilitychange', look); setInterval(look, 120000);
  if (tabs) tabs.onmessage = async ({ data }) => { if (data === 'reload') location.reload(); else if (data === 'account') refresh(); else { await music.open(); for (const k of ['event', 'prefs', 'learn']) Object.assign(my[k], await store.get('settings', k)); sync.quiet = true; music.tell(); sync.quiet = false; if (!$('event').hidden && !$('event').contains(document.activeElement)) screens.event(); } };
  refresh();
}
