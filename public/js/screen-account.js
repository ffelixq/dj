// The Account screen: passkeys, syncing between devices, your data, and clearing this browser.
import * as account from './account.js';
import { music, my, screens, set } from './state.js';
import * as store from './store.js';
import { Sync, unpack } from './sync.js';
import { $, h, say } from './ui.js';

let me = null, trouble = '', code = '', stranger = false, busy = false, typed = { name: '', code: '' };
const tabs = 'BroadcastChannel' in globalThis ? new BroadcastChannel('dj-account') : null;
const sync = new Sync({ store, music, my, api: account.api, shown() { tabs?.postMessage('library'); if (set.now) set.suggest(); if (!$('event').hidden && !$('event').contains(document.activeElement)) screens.event(); } });
const date = t => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
const when = t => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const songs = n => `${n} ${n === 1 ? 'song' : 'songs'}`;

// Runs one action at a time and says what went wrong in plain words
async function act(job, doing) {
  if (busy) return; const e = document.activeElement; draw.from = $('account').contains(e) ? { id: e.id, text: e.textContent } : null; busy = true; if (doing) say(doing); draw();
  let text = ''; try { text = await job(); } catch (e) { if (e.signin) await out(false); text = e.message; } finally { busy = false; draw(); draw.from = null; if (text || doing) say(text); }
}
const button = (text, job, more = {}) => h('button', { type: 'button', disabled: busy, onclick: () => act(job, more.doing), ...(more.solid && { className: 'solid' }), ...(more.label && { ariaLabel: more.label }) }, text);

async function arrived(profile) {
  me = profile; if (profile.code) code = profile.code; typed = { name: '', code: '' }; stranger = await sync.foreign(me.user.id); if (!stranger) sync.start(me.user.id); tabs?.postMessage('account');
}
async function out(forget) { me = { on: true }; code = ''; stranger = false; await sync.stop({ forget }); tabs?.postMessage('account'); }
async function clearAll() {
  const db = await new Promise((ok, no) => { const r = indexedDB.open('dj'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }), names = [...db.objectStoreNames];
  await new Promise((ok, no) => { const t = db.transaction(names, 'readwrite'); for (const n of names) t.objectStore(n).clear(); t.oncomplete = ok; t.onerror = t.onabort = () => no(new Error('This browser could not clear its storage.')); }); db.close();
  for (const name of await globalThis.caches?.keys().catch(() => []) ?? []) await caches.delete(name);
}

function status() {
  const box = $('syncstate'); if (!box) return;
  const words = { off: 'Not syncing.', busy: sync.note, done: `Up to date. Last synced ${sync.last ? when(sync.last) : 'just now'}.`, offline: 'No connection. Your changes are saved in this browser and will sync later.', failed: `Not synced yet. ${sync.note} Your changes are saved in this browser and will be tried again.`, signin: 'You were signed out. Your changes are saved in this browser. Sign in again to sync them.' };
  box.textContent = words[sync.status] + (sync.big.length ? ` Too large to sync: ${sync.big.join(', ')}.` : '');
  const list = (id, title, text, rows) => $(id).replaceChildren(...(rows.length ? [h('h3', {}, title), h('p', { className: 'quiet' }, text), h('ul', { className: 'rows' }, rows)] : []));
  const key = JSON.stringify([sync.away, sync.parted.map(s => s.id), busy]); if (status.key === key && $('away').childNodes.length + $('parted').childNodes.length) return; status.key = key;
  list('away', 'On your other device', 'The sound stays on the device where you added it. Choose the same file here in Music and it joins this library, with what the app already knows about it.', sync.away.map(s => h('li', {}, h('div', {}, h('div', { className: 't' }, s.title), h('div', { className: 'quiet' }, s.artist || 'Your file')), button('Remove', async () => { if (confirm(`Remove ${s.title} from your account? The device that has the file will ask before removing it there.`)) { await sync.forgetAway(s.id); return `${s.title} was removed from your account.`; } }, { label: `Remove ${s.title} from your account` }))));
  list('parted', 'Removed on your other device', 'These are your own files, so they stay here until you decide.', sync.parted.map(s => h('li', {}, h('div', {}, h('div', { className: 't' }, s.title), h('div', { className: 'quiet' }, s.artist || 'Your file')), h('div', { className: 'acts' }, button('Keep', async () => { await sync.keepParted(s); await sync.run(); return `${s.title} is back in your account.`; }, { label: `Keep ${s.title}` }), button('Remove here too', async () => { await music.remove(s); await sync.run(); return `${s.title} was removed.`; }, { label: `Remove ${s.title} here too` })))));
}

const browserPart = () => h('div', { className: 'part' }, h('h2', {}, 'This browser'), h('p', {}, `${songs(music.songs.length)} and your settings are saved in this browser${me?.user ? '' : ', with or without an account'}.`),
  h('div', { className: 'acts' }, button('Clear this browser', async () => {
    if (!confirm(`Remove ${songs(music.songs.length)}, your saved files and your settings from this browser?${me?.user ? ' You will be signed out here. What is in your account stays there, but your own sound files are only in this browser.' : ' This cannot be undone.'}`)) return;
    if (me?.user) await account.signOut(); await out(true); set.stop(); await clearAll(); tabs?.postMessage('reload'); location.reload();
  })));

function signedOut() {
  const field = (id, label, key, more) => h('label', {}, label, h('input', { type: 'text', id, value: typed[key], autocomplete: 'off', oninput: e => { typed[key] = e.target.value; }, ...more }));
  const form = (job, ...kids) => h('form', { className: 'fields', onsubmit: e => { e.preventDefault(); act(job, 'Follow the steps from your browser or device'); } }, ...kids);
  if (!account.canUse()) return [h('p', {}, 'This browser does not support passkeys, so it cannot use accounts. The rest of the app works.')];
  return [h('p', {}, 'You do not need an account. With one, your song list, favourites, event and preferences follow you to your other devices.'),
    h('div', { className: 'two even' },
      h('div', { className: 'part' }, h('h2', {}, 'Create an account'), h('p', { className: 'quiet' }, 'You sign in with your fingerprint, face or screen lock, using a passkey. There is no password, and the app asks for no email address.'),
        form(async () => { await arrived(await account.signUp(typed.name)); return 'Your account is ready. Save your recovery code now.'; }, field('name', 'Name to show', 'name', { maxLength: 40, required: true }), h('button', { className: 'solid', disabled: busy }, 'Create account'))),
      h('div', { className: 'part' }, h('h2', {}, 'Already have one?'), h('div', { className: 'acts' }, button('Sign in with a passkey', async () => { await arrived(await account.signIn()); return `Signed in as ${me.user.name}.`; }, { doing: 'Follow the steps from your browser or device' })),
        h('details', { open: !!typed.code }, h('summary', {}, 'I lost my passkey'), h('p', { className: 'quiet' }, 'Your recovery code lets you make a new passkey. It works once, and you get a new code.'),
          form(async () => { await arrived(await account.recover(typed.code)); return 'You are back in, and signed out everywhere else. Save your new recovery code.'; }, field('codein', 'Recovery code', 'code', { maxLength: 60, required: true, autocapitalize: 'characters', spellcheck: false }), h('button', { disabled: busy }, 'Use this code'))))),
    browserPart()];
}

const codePart = () => h('div', { className: 'code', role: 'group', ariaLabel: 'Recovery code' }, h('h2', { tabIndex: -1, id: 'codehead' }, 'Save your recovery code'), h('p', {}, 'If you lose every passkey, this code is the only way back in. It is shown once. Write it down or keep it in a password manager.'), h('p', { id: 'code' }, code),
  h('div', { className: 'acts' }, h('button', { type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(code); say('Copied.'); } catch { say('This browser would not copy it. Select the code and copy it yourself.'); } } }, 'Copy the code'), h('button', { type: 'button', className: 'solid', onclick: () => { code = ''; draw(); $('accounthead').focus(); } }, 'I have saved it')));

function signedIn() {
  const u = me.user;
  return [code && codePart(),
    stranger && h('div', { className: 'code' }, h('h2', {}, 'This browser holds another account’s library'), h('p', {}, `It has ${songs(music.songs.length)}, saved while a different account was signed in. Nothing is synced until you choose.`),
      h('div', { className: 'acts' }, button('Add them to this account', async () => { stranger = false; await sync.start(u.id); return 'Added.'; }), button('Clear them from this browser', async () => { if (!confirm('Remove those songs, the saved files and the settings from this browser? This cannot be undone.')) return; set.stop(); await clearAll(); tabs?.postMessage('reload'); location.reload(); }))),
    h('div', { className: 'two even' },
      h('div', {},
        h('div', { className: 'part' }, h('h2', {}, 'Sync'), h('p', { id: 'syncstate', role: 'status' }), h('div', { className: 'acts' }, button('Sync now', async () => { if (stranger) return 'Choose what to do with the other library first.'; await sync.run(); })), h('div', { id: 'away' }), h('div', { id: 'parted' })),
        h('div', { className: 'part' }, h('h2', {}, 'Your data'), h('p', { className: 'quiet' }, 'A file with everything your account holds. Your sound files are not in it, because they never leave your devices.'), h('div', { className: 'acts' }, button('Download my data', download, { doing: 'Collecting your data' })))),
      h('div', {},
        h('div', { className: 'part' }, h('h2', {}, 'Passkeys'), h('ul', { className: 'rows' }, me.passkeys.map(p => h('li', {}, h('div', {}, h('div', { className: 't' }, `Added ${when(p.created)}${p.here ? ', used to sign in here' : ''}`), h('div', { className: 'quiet' }, `${p.synced ? 'Can be shared between your devices by your password manager' : 'Stays on one device'}. ${p.used ? `Last used ${when(p.used)}` : p.here ? 'Made on this device' : 'Not used to sign in yet'}.`)),
          me.passkeys.length > 1 && button('Remove', async () => { if (!confirm('Remove this passkey? Devices signed in with it will be signed out.')) return; me = await account.removePasskey(p.id); return 'Passkey removed.'; }, { label: `Remove the passkey added ${when(p.created)}` })))),
          h('p', { className: 'quiet' }, me.passkeys.length > 1 ? '' : 'Add a second one, so losing a device does not lock you out.'), h('div', { className: 'acts' }, button('Add a passkey', async () => { me = await account.addPasskey(); return 'Passkey added.'; }, { doing: 'Follow the steps from your browser or device' }))),
        h('div', { className: 'part' }, h('h2', {}, 'Recovery code'), h('p', { className: 'quiet' }, `Made on ${date(u.recoveryMade)}. A new one replaces it.`), h('div', { className: 'acts' }, button('Make a new code', async () => { code = (await account.newCode()).code; me = await account.load(); return 'Your old code no longer works. Save the new one.'; }))))),
    h('div', { className: 'part' }, h('h2', {}, 'Leave'), h('p', { className: 'quiet' }, 'Signing out keeps your library in this browser. Use Clear this browser if others use it too.'), h('div', { className: 'acts' },
      button('Sign out', async () => { if (!stranger) await sync.run(); const late = !stranger && sync.status !== 'done'; if (late && !confirm('Your latest changes have not synced yet. Sign out anyway? They stay in this browser.')) return; await account.signOut(); await out(true); return 'Signed out. Your library is still in this browser.'; }),
      button('Sign out everywhere', async () => { if (!stranger) await sync.run(); await account.signOut(true); await out(true); return 'Signed out on every device.'; }),
      button('Delete my account', async () => { if (!confirm('Delete your account and everything saved in it, on the server? Your library stays in this browser. This cannot be undone.')) return; await account.remove(); await out(true); return 'Your account and everything in it was deleted. Your library is still in this browser.'; }))),
    browserPart()];
}

async function download() {
  const d = await account.api('account/data'), records = []; let since = 0;
  for (let more = true; more;) { const p = await account.api('sync?since=' + since); since = p.seq; more = p.more; for (const r of p.records) records.push({ id: r.id, changed: new Date(r.updated).toISOString(), ...(r.deleted ? { deleted: true } : { data: await unpack(r.data) }) }); }
  const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify({ made: new Date().toISOString(), ...d, records }, null, 1)], { type: 'application/json' })), download: 'dj-app-my-data.json' });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); return 'Your data was downloaded.';
}

function draw() {
  const box = $('account'); if (box.hidden) return; const now = document.activeElement, from = draw.from ?? (box.contains(now) ? { id: now.id, text: now.textContent } : null);
  const head = h('h1', { id: 'accounthead', tabIndex: -1 }, me?.user ? me.user.name : 'Your account');
  box.replaceChildren(head, ...(me?.user ? signedIn() : me?.on ? signedOut() : [h('p', {}, me ? 'Accounts are not switched on yet. Everything else works, and your library is saved in this browser.' : trouble || 'Loading'), browserPart()]).filter(Boolean)); status.key = ''; status();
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
  if (tabs) tabs.onmessage = async ({ data }) => { if (data === 'reload') location.reload(); else if (data === 'account') refresh(); else { await music.open(); for (const k of ['event', 'prefs']) Object.assign(my[k], await store.get('settings', k)); sync.quiet = true; music.tell(); sync.quiet = false; if (!$('event').hidden && !$('event').contains(document.activeElement)) screens.event(); } };
  refresh();
}
