// The Record button in the booth, the song list of the recording, and what to know before sharing it.
import { Recorder, credits, rules, songList } from './recorder.js';
import { set } from './state.js';
import { $, h, say, time } from './ui.js';

export const recorder = new Recorder(set);
const button = h('button', { id: 'record', onclick: () => (recorder.state === 'off' ? recorder.arm() : recorder.stop()) }, 'Record'), panel = h('section', { id: 'tape', className: 'booth', hidden: true, ariaLabel: 'Recording' });
$('end').before(button); document.querySelector('#booth .desk').after(panel);
const save = (url, name) => { const a = h('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove(); };
const words = r => [`${r.file.replace(/\.\w+$/, '')}\n\nSongs\n${songList(r.list)}`, credits(r.list) && `Credits\n${credits(r.list)}`, rules(r.list).length && `Before you share\n${rules(r.list).join('\n')}`].filter(Boolean).join('\n\n') + '\n';
const copy = async (text, done) => { try { await navigator.clipboard.writeText(text); say(done); } catch { say('The browser blocked copying. Save the text file instead.'); } };
const songs = list => h('ol', { className: 'rows tracks' }, list.map(({ song, at }) => h('li', {}, h('div', {}, h('span', { className: 't' }, song.title), song.artist ? ` by ${song.artist}` : ''), h('span', { className: 'quiet' }, time(at)))));
const before = list => { const r = rules(list); return r.length ? [h('h3', {}, 'Before you share'), h('ul', { className: 'plain' }, r.map(t => h('li', {}, t)))] : []; };

function show() {
  const { state, last } = recorder, on = state === 'on'; button.classList.toggle('solid', state !== 'off'); button.disabled = !Recorder.can || state === 'saving'; button.title = Recorder.can ? '' : 'This browser cannot record.'; tick();
  panel.hidden = state === 'off' && !last;
  if (state === 'waiting') panel.replaceChildren(h('h2', {}, 'Ready to record'), h('p', {}, 'Recording starts when the first song plays.'));
  else if (on || state === 'saving') panel.replaceChildren(h('h2', {}, on ? 'Recording' : 'Saving the recording'), h('p', { className: 'quiet' }, 'It records what the room hears, not your headphones. Keep this page open. The file is saved when you stop recording or end the set.'), h('div', { className: 'two' }, songs(recorder.list), h('div', {}, before(recorder.list))));
  else if (last) {
    const text = credits(last.list);
    panel.replaceChildren(h('h2', {}, 'Your recording is finished'), h('p', {}, last.problem ? `Recording stopped early. ${last.problem} ` : '', `${time(last.seconds)} long, saved as ${last.file}. If you cannot find it in your downloads, save it again before you close this page.`), h('div', { className: 'two' }, songs(last.list), h('div', {}, before(last.list))),
      ...(text ? [h('h3', {}, 'Credits to include'), h('p', { className: 'credits', tabIndex: 0 }, text)] : []),
      h('div', { className: 'acts' }, h('button', { className: 'solid', onclick: () => save(last.url, last.file) }, 'Save the recording again'), text && h('button', { onclick: () => copy(text, 'Copied the credits.') }, 'Copy the credits'), h('button', { onclick: () => { const url = URL.createObjectURL(new Blob([words(last)], { type: 'text/plain' })); save(url, last.file.replace(/\.\w+$/, ' songs.txt')); setTimeout(() => URL.revokeObjectURL(url), 1000); } }, 'Save the song list'), h('button', { onclick: () => { if (confirm('Close this? If the recording is not in your downloads, it is lost.')) { URL.revokeObjectURL(last.url); recorder.last = null; show(); button.focus(); } } }, 'Close')));
  }
}
function tick() { const t = recorder.state === 'on' ? `Stop recording, ${time(recorder.seconds)}` : { waiting: 'Cancel recording', saving: 'Saving' }[recorder.state] ?? 'Record'; if (button.textContent !== t) button.textContent = t; }
recorder.addEventListener('change', show); recorder.addEventListener('saved', () => { save(recorder.last.url, recorder.last.file); say('Recording saved to your downloads.'); });
setInterval(tick, 500);
addEventListener('beforeunload', e => { if (recorder.state === 'on' || recorder.state === 'saving') e.preventDefault(); });
show();
