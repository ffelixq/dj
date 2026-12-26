// "Who hears what" on the Mix screen: what the speakers and the headphones play, and how to connect them.
import { canPick, choices, ears, outputs, same, test } from './outputs.js';
import { keep, my, set } from './state.js';
import { $, h, say } from './ui.js';

const put = (e, text) => { if (e.textContent !== text) e.textContent = text; };
let all = [], busy = false, news = '';
const named = (id, name, usual) => (id ? name || 'Chosen output' : usual);
function show() {
  if ($('hearing').hidden) return; const p = my.prefs, to = ears(p), now = set.now?.item.song, next = set.next, hearing = set.hearing != null;
  const stopped = set.state === 'paused', cue = set.hearing === 'next';
  put($('roomhas'), set.coming ? `${now.title} and ${set.coming.next.song.title}` : now ? stopped ? 'Paused' : now.title : 'Nothing yet'); $('roomhas').classList.toggle('on', !!now && !stopped);
  put($('roomis'), p.split ? 'Left side of the split cable' : canPick ? named(p.room, p.roomName, 'This device’s usual output') : 'This device’s usual output');
  put($('earshas'), hearing ? cue ? next?.song.title ?? '' : 'The switch between the two songs' : to ? 'Quiet until you press Listen' : 'Not set up yet'); $('earshas').classList.toggle('on', hearing);
  put($('earsare'), p.split ? 'Right side of the split cable' : to ? named(to, p.sinkName, '') : 'Until you set them up, listening pauses the music for everyone.');
  $('listen').hidden = !now; $('listen').disabled = !cue && (set.busy || (next ? !next.item : !guess())); put($('listen'), cue ? 'Stop listening' : 'Listen to the next song');
  put($('setout'), to ? 'Change outputs' : 'Set up headphones');
}
$('listen').onclick = () => { if (set.hearing === 'next') return set.hush(); say(''); ready().then(ok => ok && set.cue(ears(my.prefs))); };
// The app may not have settled on a song yet. Then listening settles it.
const guess = () => set.list.find(p => !p.song.broken);
async function ready() { if (!set.next && guess()) await set.choose(guess().song, { byApp: true }); return !!set.next?.item; }

// ---- Connecting them
async function change(more) { Object.assign(my.prefs, more); news = ''; keep(); if (set.hearing != null) set.hush?.(); await set.route(); show(); panel(); }
async function find(ask) {
  if (busy) return; busy = true; try { all = await outputs(ask); news = ask && choices(all).length < 2 ? 'Only one output is connected. Connect headphones or a speaker, and it shows up here.' : ''; } catch { news = 'The browser did not allow it, so it cannot show your outputs. Allow the microphone for this site, then try again.'; } finally { busy = false; panel(); }
}
const beep = (to, room) => test(to, room).catch(() => { news = 'That output did not answer. Check that it is connected.'; panel(); });
function pick(label, id, key, first, to) {
  const list = choices(all), now = my.prefs[key] ?? '', gone = now && !list.some(d => d.deviceId === now);
  return h('div', { className: 'pick' }, h('label', {}, label, h('select', { id, onchange: e => change({ [key]: e.target.value, [`${key}Name`]: list.find(d => d.deviceId === e.target.value)?.label ?? '' }) }, h('option', { value: '' }, first), list.map(d => h('option', { value: d.deviceId, selected: d.deviceId === now }, d.label)), gone && h('option', { value: now, selected: true }, `${my.prefs[`${key}Name`] || 'Your choice'}, not connected`))), h('button', { type: 'button', disabled: key === 'sink' && !now, onclick: () => beep(...to()), ariaLabel: `Test ${label.toLowerCase()}` }, 'Test'));
}
function panel() {
  const box = $('outset'); if (box.hidden) return; const p = my.prefs, was = box.contains(document.activeElement) ? document.activeElement.id : '';
  const known = choices(all).length > 0, warn = same(all, p) ? 'Both are set to the same output, so everyone will hear what you listen to. Choose a different one for the speakers.' : news;
  box.replaceChildren(...[h('h3', {}, 'Connect your speakers and headphones'),
    canPick ? h('p', {}, 'You need two outputs, such as a Bluetooth or USB speaker and headphones in the headphone socket. Connect both, then choose them here.') : h('p', {}, 'This browser can only play to one output at a time. Use a DJ split cable, or open the app in Chrome or Edge on a computer.'),
    canPick && !p.split && (known ? h('div', { className: 'picks' }, pick('Speakers, for everyone', 'pickroom', 'room', 'This device’s usual output', () => ['room', p.room]), pick('Headphones, only for you', 'pickears', 'sink', 'None', () => [p.sink])) : [h('div', { className: 'acts' }, h('button', { type: 'button', id: 'findout', className: 'main', onclick: () => find(true) }, 'Show my outputs')), h('p', { className: 'quiet' }, 'The browser will ask for the microphone, because it only shows the names after that. The app turns it off straight away and records nothing.')]),
    h('label', { className: 'check' }, h('input', { type: 'checkbox', id: 'split', checked: !!p.split, onchange: e => change({ split: e.target.checked }) }), h('span', {}, 'I use a DJ split cable. ', h('span', { className: 'quiet' }, 'It turns one headphone socket into two. The left side goes to the speakers and the right side to your headphones, both in mono.'))),
    p.split && h('div', { className: 'acts' }, h('button', { type: 'button', onclick: () => beep('left') }, 'Test speakers'), h('button', { type: 'button', onclick: () => beep('split') }, 'Test headphones')),
    warn && h('p', { className: 'warn', role: 'status' }, warn), h('div', { className: 'acts' }, h('button', { type: 'button', id: 'outdone', onclick: toggle }, 'Done'))].flat().filter(Boolean));
  if (was) $(was)?.focus();
}
function toggle() { const box = $('outset'), open = box.hidden; box.hidden = !open; $('setout').setAttribute('aria-expanded', String(open)); if (open) { panel(); find(false); box.scrollIntoView({ block: 'nearest' }); } else $('setout').focus(); }
$('setout').onclick = toggle;
set.addEventListener('change', show); globalThis.addEventListener('saved', show); setInterval(show, 500);
// Something was plugged in or out. If the speakers are gone, the music moves to the usual output instead of going silent.
navigator.mediaDevices?.addEventListener?.('devicechange', async () => {
  const before = all; all = await outputs().catch(() => before); panel(); const { room, split } = my.prefs; if (!room || split || !all.length || !set.ctx) return;
  if (all.some(d => d.deviceId === room)) set.route(); else if (set.ctx.sinkId === room) { await set.ctx.setSinkId('').catch(() => {}); say('Your speakers were disconnected, so the music plays through this device’s usual output.'); }
});
