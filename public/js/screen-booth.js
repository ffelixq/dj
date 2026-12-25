// The Booth screen: the two decks, the next songs and the cuts.
import { at } from './analyse.js';
import { Line } from './mixer.js';
import { whys } from './screen-crowd.js';
import { keep, music, my, screens, set, view } from './state.js';
import { $, credit, facts, h, say, sentence, time } from './ui.js';
import { DOWNLOAD } from './stems.js';
import { travelled } from './stretch.js';
import { moving, whole } from './waves.js';
import './screen-record.js';

const VERSIONS = [['full', 'Full song'], ['instrumental', 'Instrumental'], ['vocals', 'Vocals only']], MB = Math.round(DOWNLOAD / 1e6);
const knobs = set.knobs = { a: { low: 0, mid: 0, high: 0, volume: 1 }, b: { low: 0, mid: 0, high: 0, volume: 1 } };
for (const k of ['a', 'b']) {
  const box = $('deck-' + k), slide = (knob, name, min, max, step) => h('label', {}, name, h('input', { type: 'range', min, max, step, value: knobs[k][knob], ariaLabel: `${name}, deck ${k.toUpperCase()}`, oninput: e => { knobs[k][knob] = +e.target.value; if (set.mix) set.mix.set(k, knob, +e.target.value); } }));
  box.append(h('div', { className: 'info' }, h('div', { className: 'role' }), h('div', { className: 'song' }), h('div', { className: 'by' }), h('div', { className: 'when' })), h('div', { className: 'knobs' }, slide('low', 'Bass', -30, 6, 1), slide('mid', 'Mid', -24, 6, 1), slide('high', 'High', -30, 6, 1), slide('volume', 'Volume', 0, 1, .01)),
    h('div', { className: 'versions', role: 'group', ariaLabel: `What deck ${k.toUpperCase()} plays` }, VERSIONS.map(([name, t]) => h('button', { onclick: () => set.version(k, name), 'data-version': name }, t)), h('span', { className: 'state', role: 'status' })),
    h('canvas', { className: 'whole', tabIndex: 0, role: 'img', onclick: e => mark(k, e.offsetX / e.target.clientWidth), onkeydown: e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); nudge(k, d); } } }), h('canvas', { className: 'wave', ariaHidden: 'true' }));
}
function holds(k) { // what this deck holds right now
  if (!set.now) return null; if (set.now.deck === k) return { role: 'now', item: set.now.item, line: set.now.line };
  if (set.coming) return { role: 'next', item: set.coming.voice.item, line: set.coming.voice.line, cuts: set.coming.next };
  const n = set.next; if (!n) return null; const p = n.plan, s = p?.shape;
  return { role: 'next', item: n.item, song: n.song, cuts: n, line: p && new Line(p.start, p.from, s, p.made?.seconds ?? (s ? s.hold + s.glide : 0), p.made?.next ?? (s ? p.from + travelled(s.hold + s.glide, s) : p.from)) };
}
function mark(k, x) { const d = holds(k); if (!d?.item || set.busy) return; const bar = Math.round((x * d.item.buffer.duration - d.item.track.start) / d.item.track.bar); d.role === 'now' ? set.setExit(bar) : set.moveCut(bar); }
function nudge(k, d) { const q = holds(k); if (!q?.item || set.busy) return; q.role === 'now' ? set.setExit(set.exit + d) : set.moveCut(set.next.cuts[set.next.cut].bar + d); }
// How far the separation tool is with a song, in words
function progress(item, from, to) {
  const { state, got, pace } = set.stems; if (state === 'failed') return 'Vocals could not be separated on this device.';
  if (state === 'loading') return got < DOWNLOAD * .97 ? `Loading the separation tool, ${Math.round(got / DOWNLOAD * 100)}% of ${MB} MB` : 'Starting the separation tool';
  const far = item ? set.stems.reach(item, from) : from; return `Separating the vocals, ${Math.round(Math.min(1, (far - from) / Math.max(1, to - from)) * 100)}% done${pace > .9 ? '. This device is slow at it' : ''}`;
}
function versions() {
  for (const k of ['a', 'b']) {
    const box = $('deck-' + k).querySelector('.versions'), v = set.now?.deck === k ? set.now : set.coming ? set.coming.voice : set.next, want = v?.want ?? 'full', locked = !v || set.busy && set.coming.style !== 'hand';
    box.hidden = !v; for (const b of box.querySelectorAll('button')) { b.setAttribute('aria-pressed', String(b.dataset.version === want)); b.disabled = locked; }
    const live = v?.line, item = v?.item, from = live ? v.line.song(set.clock) : v?.plan?.from ?? 0, D = item?.buffer.duration, on = live ? v.part === want : item && set.stems.reach(item, from) >= D - .01;
    put(box.querySelector('.state'), want === 'full' ? set.stems.state === 'failed' ? progress() : '' : on ? want === 'vocals' ? 'Some instruments may still be heard.' : 'Some of the singing may still be heard.' : progress(item, from, D));
  }
  const s = $('blendstate'), n = set.next; if (s && n?.plan) put(s, n.mix.style !== 'instrumental' || !n.plan.match || !set.now || set.coming ? '' : set.split(n.plan) ? ' The instrumental is ready.' : ` ${progress(set.now.item, ...set.blend(n.plan))}. If it is not ready in time, the app uses a bass swap.`);
}
const put = (e, text) => { if (e.textContent !== text) e.textContent = text; };
function frame() {
  if (set.state === 'idle' && !set.now) return;
  const n = set.now, mix = set.coming ? [set.coming.begin ?? set.coming.land, set.coming.land] : set.next?.plan ? [set.next.plan.begin, set.next.plan.land] : n ? [set.exitClock, set.exitClock] : null;
  for (const k of ['a', 'b']) {
    const box = $('deck-' + k), d = holds(k), wave = box.querySelector('.wave'), full = box.querySelector('.whole'), when = box.querySelector('.when');
    moving(wave, d?.item && d.line ? { item: d.item, line: d.line, mix } : null, set.clock, k === 'a');
    if (d?.role === 'now') { whole(full, d.item, { place: set.place, marks: [{ bar: set.exit, name: 'Leave', on: true }] }); put(when, set.coming ? 'Mixing out' : `${time(set.place)} of ${time(d.item.buffer.duration)}. Leaves in ${time(set.exitClock - set.clock)}`); }
    else { const c = d?.cuts; whole(full, d?.item, { marks: c?.cuts.map((q, i) => ({ bar: q.bar, name: String(i + 1), on: i === c.cut })) ?? [], range: c && [c.cuts[c.cut].bar, c.cuts[c.cut].end] }); put(when, set.coming ? 'Mixing in' : c ? (d.item ? `Comes in at ${time(at(d.item.track, c.cuts[c.cut].bar))} of the song` : 'Loading the song') : ''); }
  }
  if (set.coming && set.coming.style !== 'hand') $('cross').value = Math.min(1, Math.max(0, (set.clock - set.coming.begin) / Math.max(.1, set.coming.land - set.coming.begin)));
}
let drawing = false, shown = '';
function booth() {
  if ($('booth').hidden) return; const on = !!set.now;
  for (const k of ['a', 'b']) { const d = holds(k), box = $('deck-' + k), s = d?.item?.song ?? d?.song, q = c => box.querySelector(c); put(q('.role'), d ? d.role === 'now' ? 'Playing now' : 'Next' : `Deck ${k.toUpperCase()}`); put(q('.song'), s?.title ?? (on ? 'Choose the next song' : set.state === 'loading' ? 'Loading' : 'Empty')); q('.by').replaceChildren(...(s ? [...credit(s), `. ${facts(s)}`].flat() : [])); q('.whole').ariaLabel = d?.role === 'now' ? 'Whole song. Click to choose where to leave it; arrow keys move it by one bar.' : 'Whole song. Click to move the chosen cut; arrow keys move it by one bar.'; if (!s) { put(q('.when'), ''); for (const c of box.querySelectorAll('canvas')) c.getContext('2d').clearRect(0, 0, 1e5, 1e4); } }
  $('pause').textContent = set.state === 'playing' ? 'Pause' : on ? 'Resume' : 'Play'; $('pause').disabled = set.state === 'loading' || !on && !music.songs.length; $('mixnow').disabled = !set.next?.item || set.busy; $('end').disabled = !on; $('auto').checked = set.auto; $('goal').value = set.goal;
  const hand = set.coming?.style === 'hand'; $('cross').disabled = !hand; put($('crosslabel'), hand ? 'Crossfader: slide right to finish the mix' : 'Crossfader'); if (!set.coming) $('cross').value = 0;
  if (set.note !== shown) { shown = set.note; say(shown); }
  ideas(); const spot = [...$('chosen').querySelectorAll('button,select,input')].indexOf(document.activeElement); chosen(); if (spot >= 0) $('chosen').querySelectorAll('button,select,input')[spot]?.focus(); versions(); past(); if (!drawing) { drawing = true; const loop = () => { if ($('booth').hidden) { drawing = false; return; } frame(); requestAnimationFrame(loop); }; loop(); }
}
function ideas() {
  const box = $('ideas'); if (!set.now) { box.replaceChildren(h('div', { className: 'empty' }, h('h2', {}, set.state === 'loading' ? 'Getting the first song ready' : 'Nothing is playing yet'), h('p', {}, music.songs.length ? 'Press Play and the app picks an opening song for your event, or choose one from Music.' : 'Set up your event and the app can build a set for you, or add your own music.'), h('div', { className: 'acts' }, h('button', { onclick: () => view('event') }, 'Set up the event'), h('button', { onclick: () => view('music') }, 'Add music')))); return; }
  const list = set.list.filter(p => p.song.id !== set.next?.song.id && !p.song.broken).slice(0, 5);
  box.replaceChildren(h('h2', {}, 'Best next songs'), list.length ? h('ol', { className: 'rows' }, list.map(p => h('li', {}, h('div', {}, h('div', { className: 't' }, p.song.title), h('div', { className: 'quiet' }, `${p.song.artist || 'Your file'}. ${facts(p.song)}`), h('div', {}, sentence(p.reasons)), whys(p)), h('button', { disabled: set.busy, onclick: () => set.choose(p.song), ariaLabel: `Use ${p.song.title} next` }, 'Use next')))) : h('div', { className: 'empty' }, h('p', {}, 'No other song fits right now. Add more music, or allow a larger speed change.'), h('div', { className: 'acts' }, h('button', { onclick: () => view('music') }, 'Add music'))));
}
function chosen() {
  const box = $('chosen'), n = set.next; if (!set.now) { box.replaceChildren(); return; }
  if (set.busy) { box.replaceChildren(h('h2', {}, `Mixing into ${set.coming.next.song.title}`), h('p', {}, set.coming.style === 'hand' ? 'Both songs are playing in time. Use the crossfader and EQ, and slide right to finish.' : 'The new song is coming in now.')); return; }
  if (!n) { box.replaceChildren(h('h2', {}, 'Cuts'), h('p', { className: 'quiet' }, set.auto ? 'Auto will choose a song and a cut shortly. You can still choose one yourself.' : 'Choose a next song to compare its best cuts here.')); return; }
  const pickCut = i => { set.cut(i); n.byApp = false; };
  box.replaceChildren(h('h2', {}, `Cuts of ${n.song.title}`), h('p', { className: 'quiet' }, my.prefs.sink ? 'Previews play in your headphones.' : 'Listening to a cut pauses the set, then carries on.'),
    h('ol', { className: 'rows' }, n.cuts.map((c, i) => h('li', { className: i === n.cut ? 'on' : '' }, h('div', {}, h('div', { className: 't' }, `${i + 1}. ${c.label}, ${time(at(n.song.track, c.bar))} to ${time(at(n.song.track, c.end))}`), h('div', { className: 'quiet' }, c.moved ? 'You moved this start point.' : sentence(c.why))),
      h('div', { className: 'acts' }, h('button', { disabled: !n.item, onclick: () => (set.hearing === i ? set.hush() : set.preview(i, { sink: my.prefs.sink })), ariaLabel: `${set.hearing === i ? 'Stop' : 'Listen to'} cut ${i + 1}` }, set.hearing === i ? 'Stop' : 'Listen'), h('button', { className: i === n.cut ? 'solid' : '', ariaPressed: String(i === n.cut), onclick: () => pickCut(i), ariaLabel: `Use cut ${i + 1}` }, i === n.cut ? 'Using' : 'Use'))))),
    h('div', { className: 'fields', style: 'grid-template-columns:1fr 1fr' }, h('label', {}, 'Transition', h('select', { id: 'how', onchange: e => set.transition(e.target.value, n.mix.bars || 4) }, [['bass', 'Bass swap'], ['instrumental', 'Instrumental blend'], ['fade', 'Smooth blend'], ['filter', 'Filter sweep'], ['echo', 'Echo out'], ['cut', 'Hard cut'], ['hand', 'Mix by hand']].map(([value, t]) => h('option', { value, selected: value === n.mix.style, disabled: n.plan?.match === false && value !== 'cut' && value !== 'echo' }, t)))),
      h('label', {}, 'Blend length', h('select', { id: 'long', disabled: !n.mix.bars, onchange: e => set.transition(n.mix.style, e.target.value) }, [2, 4, 8].map(v => h('option', { value: v, selected: v === n.mix.bars }, `${v} bars`))))),
    h('p', { className: 'quiet', style: 'margin:10px 0' }, n.mix.why, h('span', { id: 'blendstate' }), ' ', n.plan ? n.plan.match ? Math.abs(n.plan.rate - 1) < .0005 ? 'Both songs are at the same speed.' : `${n.song.title} starts ${Math.abs((n.plan.rate - 1) * 100).toFixed(1)}% ${n.plan.rate > 1 ? 'faster' : 'slower'} to match, then eases back to its own speed.` : 'It plays at its own speed.' : 'Getting it ready.'),
    h('label', { className: 'check', style: 'margin:10px 0' }, h('input', { type: 'checkbox', checked: !!my.prefs.voices, onchange: e => { my.prefs.voices = e.target.checked; if (e.target.checked) set.stems.open().catch(() => {}); keep(); if (set.next && !set.busy) set.restyle(); } }), h('span', {}, 'Let the app take the singing out of the old song when it mixes. ', h('span', { className: 'quiet' }, `Loads a ${MB} MB tool once. The work happens on this device.`))),
    h('div', { className: 'acts' }, h('button', { onclick: () => set.clear() }, 'Choose another song'), 'setSinkId' in AudioContext.prototype && h('button', { onclick: headphones }, my.prefs.sink ? 'Change headphones' : 'Preview in headphones')));
}
async function headphones() {
  try {
    const m = navigator.mediaDevices; if (m.selectAudioOutput) my.prefs.sink = (await m.selectAudioOutput()).deviceId;
    else { let all = (await m.enumerateDevices()).filter(d => d.kind === 'audiooutput'); if (!all.some(d => d.label)) { (await m.getUserMedia({ audio: true })).getTracks().forEach(t => t.stop()); all = (await m.enumerateDevices()).filter(d => d.kind === 'audiooutput'); }
      const pick = h('select', { ariaLabel: 'Headphones', onchange: () => { my.prefs.sink = pick.value; keep(); chosen(); } }, h('option', { value: '' }, 'Same speakers as the set'), all.filter(d => d.deviceId !== 'default').map(d => h('option', { value: d.deviceId, selected: d.deviceId === my.prefs.sink }, d.label || 'Other output'))); $('chosen').append(h('p', { style: 'margin:12px 0 6px' }, 'Play previews through'), pick); pick.focus(); return; }
    keep(); chosen();
  } catch { say('The browser did not allow a second output. Previews will use the same speakers.'); }
}
let log = [];
function past() { $('history').hidden = !log.length; $('history').querySelector('ol').replaceChildren(...log.map(s => h('li', {}, s.title, ' by ', credit(s)))); }
set.addEventListener('change', booth); set.addEventListener('voices', versions); setInterval(() => { if (!$('booth').hidden && set.now) versions(); }, 1000);
set.addEventListener('played', () => { const l = set.last?.next; if (set.played.length === 1) log = []; log = [...log, set.played.at(-1)]; if (set.played.length > 1 && l && !l.byApp) { const label = l.cuts[l.cut].label; my.prefs.learned[label] = (my.prefs.learned[label] ?? 0) + 1; keep(); } booth(); });
$('pause').onclick = () => (set.now ? set.pause() : set.start().catch(() => {}));
$('mixnow').onclick = () => set.mixNow(); $('end').onclick = () => { set.auto = false; set.stop(); say('Set ended.'); };
$('auto').onchange = e => { set.auto = e.target.checked; booth(); };
$('goal').onchange = e => { set.goal = e.target.value; set.suggest(); };
$('cross').oninput = e => set.crossfade(+e.target.value);
$('copy').onclick = async () => { try { await navigator.clipboard.writeText(log.map((s, i) => `${i + 1}. ${s.title} by ${s.artist || 'unknown'}${s.page ? ` ${s.page}` : ''}`).join('\n')); say('Copied the song list.'); } catch { say('The browser blocked copying.'); } };
screens.booth = booth;
