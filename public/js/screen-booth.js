// The Mix screen: the playing song running into the next one, and what the DJ can do about it.
import { at, clamp } from './analyse.js';
import { opener } from './choose.js';
import { licenceName } from './library.js';
import { Line } from './mixer.js';
import { mixOut, whys } from './screen-crowd.js';
import { keep, music, my, screens, set, view } from './state.js';
import { $, credit, facts, h, say, sentence, time } from './ui.js';
import { DOWNLOAD } from './stems.js';
import { travelled } from './stretch.js';
import { Flow, still, strip } from './waves.js';
import { ears } from './outputs.js';
import './screen-outputs.js';
import { tour, touring } from './tour.js';
import { chosen, how } from './why.js';
import { recorder } from './screen-record.js';

const VERSIONS = [['full', 'Full song'], ['instrumental', 'Instrumental'], ['vocals', 'Vocals only']], MB = Math.round(DOWNLOAD / 1e6);
const KNOBS = [['low', 'Bass', -30, 6, 1], ['mid', 'Mid', -24, 6, 1], ['high', 'High', -30, 6, 1], ['volume', 'Volume', 0, 1, .01]];
const knobs = set.knobs ??= { a: { low: 0, mid: 0, high: 0, volume: 1 }, b: { low: 0, mid: 0, high: 0, volume: 1 } };
const put = (e, text) => { if (e.textContent !== text) e.textContent = text; };
const other = k => (k === 'a' ? 'b' : 'a'), deck = role => (role === 'now' ? set.now?.deck ?? 'a' : other(set.now?.deck ?? 'a'));
// Draws a part again only when something in it changed, and keeps the keyboard's place
function fill(box, key, make) {
  if (box.key === key) return false; box.key = key; const was = box.contains(document.activeElement) && document.activeElement, name = e => e.id || e.ariaLabel || e.textContent;
  box.replaceChildren(...[make()].flat().filter(Boolean)); if (was) [...box.querySelectorAll('button,select,input,summary')].find(e => name(e) === name(was))?.focus(); return true;
}

// ---- The next song, and the clock times of the mix
function next() {
  if (set.coming) { const c = set.coming; return { item: c.voice.item, line: c.voice.line, level: c.voice.level, song: c.next.song, cuts: c.next, begin: c.begin ?? c.land, land: c.land, style: c.style, beat: c.next.plan?.beat, echo: c.next.plan?.echo }; }
  const n = set.next; if (!n) return null; const p = n.plan, s = p?.shape;
  return { item: n.item, song: n.song, cuts: n, ...(p && n.item && { begin: p.begin, land: p.land, style: p.style, beat: p.beat, echo: p.echo, level: clamp(.16 / n.item.track.loud, .2, 2) * .8, line: new Line(p.start, p.from, s, p.made?.seconds ?? (s ? s.hold + s.glide : 0), p.made?.next ?? (s ? p.from + travelled(s.hold + s.glide, s) : p.from)) }) };
}
// The audio clock moves in small jumps, so the picture follows a smoothed copy of it
let smooth = 0, stamp = 0;
function clock() { const now = performance.now(), dt = (now - stamp) / 1000, real = set.clock; stamp = now; if (set.state !== 'playing' || dt > .25 || Math.abs(real - smooth) > .15) smooth = real; else smooth += dt + (real - smooth - dt) * .08; return smooth; }

const flow = new Flow($('stage'));
function draw() {
  const now = set.now, n = next(), t = clock();
  if (!now) return;
  const has = n?.line, begin = has ? n.begin : set.exitClock - 4 * now.item.track.bar, land = has ? n.land : set.exitClock, beat = n?.beat ?? now.item.track.bar / 4, hand = n?.style === 'hand';
  const end = !has ? land : hand ? Math.max(t, land + 32 * beat) : n.style === 'echo' ? land + 8 * n.echo[1] : land;
  flow.draw({ clock: t, begin, land, end, style: n?.style, echo: n?.echo, x: hand ? set.coming?.x ?? 0 : 0, a: { item: now.item, line: now.line, level: now.level * knobs[deck('now')].volume }, b: has && { item: n.item, line: n.line, level: n.level * knobs[deck('next')].volume } });
  // Names the playhead and the shaded part, right below them
  const w = $('stage').clientWidth, from = flow.head + (Math.max(begin, t) - t) * flow.pps, to = Math.max(from, flow.head + (end - t) * flow.pps), on = t >= begin, a = $('mark-now'), b = $('mark-mix'), quick = n?.style === 'cut' || n?.style === 'echo';
  put(b, !n ? 'Good moment to switch' : on ? 'Switching now' : quick || !has ? 'The songs switch here' : 'Both songs play here'); const wide = b.offsetWidth / 2, x = Math.min(w - wide - 12, Math.max(wide + 12, (from + to) / 2)), y = Math.max(a.offsetWidth / 2 + 12, flow.head); $('signs').hidden = false;
  b.style.left = `${x}px`; a.style.left = `${y}px`; a.hidden = on || x - y < wide + a.offsetWidth / 2 + 14;
}

// ---- What happens next, in one sentence
let pressed = null; // the song that Mix now was pressed for
function words() {
  const n = set.next, now = set.now;
  if (set.state === 'loading') return ['Getting the first song ready', ''];
  if (!now) return finding() ? ['Finding songs for your event', 'The music starts by itself when two songs are ready.'] : music.songs.length ? ['Ready when you are', 'Press Play and the app opens with this song.'] : ['Your library is empty', 'Set up your event and the app builds a set for you, or add your own music.'];
  if (set.coming) return set.coming.style === 'hand' ? ['Both songs are playing together', 'Slide the crossfader to the right to finish the mix.'] : [`Switching to ${set.coming.next.song.title}`, how(set.coming.style, set.coming.land - (set.coming.begin ?? set.coming.land))];
  if (set.hearing === 'next') return [`You are listening to ${n?.song.title ?? 'the next song'}`, set.state === 'paused' ? 'The music is paused for everyone and carries on when you stop.' : 'Only you hear it. The music keeps playing for everyone else.'];
  if (set.hearing != null) return [`Listening to cut ${set.hearing + 1}`, set.state === 'paused' ? 'Your set is paused and carries on afterwards.' : ears(my.prefs) ? 'It plays in your headphones. The set keeps playing.' : ''];
  if (set.state === 'paused') return ['Paused', 'Press Resume to carry on.'];
  if (!n) { const left = time(set.exitClock - set.clock); return set.auto ? [`This song plays for about ${left} more`, 'The app settles on the next song in its last minute.'] : ['Choose the next song', `The best moment to switch is in ${left}. If you choose nothing, the app chooses for you.`]; }
  if (!n.plan) return [`Getting ${n.song.title} ready`, ''];
  const left = time(Math.min(n.plan.begin, n.plan.land) - set.clock);
  return [`Switches to ${n.song.title} in ${left}`, how(n.plan.style, n.plan.land - n.plan.begin)];
}
const finding = () => $('build').disabled && !set.now && set.state === 'idle';
function frame() {
  const now = set.now; draw(); const [a, b] = words(); put($('told'), a); put($('hint'), b); put($('because'), set.next && !set.coming && set.hearing == null && set.state === 'playing' ? chosen(set.next.reasons, set.next.byApp) : maybe() && set.state === 'playing' ? chosen(maybe().reasons, true).replace('The app chose it', `${maybe().song.title} fits`) : '');
  const when = $('coming').querySelector('.when'); if (when) put(when, set.coming ? set.clock < (set.coming.begin ?? set.coming.land) ? `Next, in ${time((set.coming.begin ?? set.coming.land) - set.clock)}` : 'Coming in now' : set.next?.plan ? `Next, in ${time(Math.min(set.next.plan.begin, set.next.plan.land) - set.clock)}` : set.next ? 'Next' : maybe() ? 'Probably next' : 'Next');
  if (now) { const place = $('playing').querySelector('.place'); if (place) put(place, `${time(set.place)} of ${time(now.item.buffer.duration)}`); if (tab === 'cuts' && $('fine').open) strips(); }
  if (set.coming && set.coming.style !== 'hand') $('cross').value = clamp((set.clock - set.coming.begin) / Math.max(.1, set.coming.land - set.coming.begin), 0, 1);
}

// ---- Names
const maybe = () => (set.auto && !set.next && !set.coming ? set.list.find(p => !p.song.broken) : null); // what the app would take if it had to choose now
const tempo = s => { const [bpm, ...rest] = facts(s).split(','); return [bpm, h('span', { className: 'wide' }, `,${rest}`)]; }; // a phone only has room for the speed
function names() {
  const now = set.now, first = !now && music.songs.length && !finding() && set.state !== 'loading' ? opener(music.forEvent(my.event), my.event) : null, s = now?.item.song ?? first, n = next();
  fill($('playing'), `${s?.id} ${!!now} ${set.state === 'loading'} ${finding()} ${music.version}`, () => (s ? [h('p', { className: 'when' }, now ? 'Playing now' : 'First song'), h('h2', { title: s.title }, s.title), h('div', {}, s.artist && 'By ', credit(s)), h('div', {}, tempo(s), now && '. ', now && h('span', { className: 'place' }))] : [h('h2', {}, set.state === 'loading' || finding() ? 'Your set is starting' : 'Let’s play some music')]));
  fill($('coming'), `${n?.song.id} ${!!now} ${set.auto} ${n?.cuts.plan?.rate} ${maybe()?.song.id}`, () => {
    if (!now) return []; const label = h('p', { className: 'when' }), guess = maybe()?.song; if (!n && guess) return [label, h('h2', { title: guess.title, className: 'guess' }, guess.title), h('div', {}, guess.artist && 'By ', credit(guess)), h('div', {}, tempo(guess))]; if (!n) return [label, h('h2', { className: 'guess' }, 'Not chosen yet')];
    const p = n.cuts.plan, d = p ? Math.abs(p.rate - 1) * 100 : 0; return [label, h('h2', { title: n.song.title }, n.song.title), h('div', {}, n.song.artist && 'By ', credit(n.song)), h('div', {}, tempo(n.song), d >= .05 && h('span', { className: 'wide' }, `. Starts ${d.toFixed(1)}% ${p.rate > 1 ? 'faster' : 'slower'} to match`))];
  });
  $('stage').ariaLabel = !now ? 'A picture of the song that opens the set' : n ? `${s.title} plays from the left and runs into ${n.song.title} on the right.` : `${s.title} plays from the left. The shaded part is the best moment to mix.`;
}

// ---- Tabs
const TABS = { songs: 'Next song', cuts: 'Cuts', sound: 'Sound', more: 'More' };
let tab = 'songs', mine = false; // mine: the DJ opened this tab, so the app does not move away from it for a song it chose itself
$('tabs').append(...Object.entries(TABS).map(([k, name]) => h('button', { 'data-tab': k, onclick: () => { mine = true; open(k); } }, name)));
function open(name) { tab = name; tabs(); if (name === 'cuts') { pictures(); if ($('fine').open) strips(); } }
function tabs() {
  const idle = !set.now, shown = idle ? 'more' : tab; $('tabs').hidden = idle;
  for (const b of $('tabs').children) { b.setAttribute('aria-pressed', String(b.dataset.tab === shown)); if (b.dataset.tab === 'more') put(b, recorder.state === 'on' ? 'More, recording' : 'More'); }
  for (const k of Object.keys(TABS)) $('pane-' + k).hidden = k !== shown;
}

// ---- Cuts
function cutList() {
  const box = $('chosen'), n = set.coming?.next ?? set.next, busy = set.busy; $('fine').hidden = busy || !set.now;
  if (!n) return fill(box, 'none', () => h('div', { className: 'empty' }, h('h2', {}, 'Pick the next song first'), h('p', {}, 'Then you can hear the best places to start it and choose one.'), h('div', { className: 'acts' }, h('button', { onclick: () => open('songs') }, 'See the best next songs'))));
  const made = fill(box, JSON.stringify([n.song.id, n.cut, n.cuts, !!n.item, set.hearing, busy, ears(my.prefs)]), () => [h('ol', { className: 'rows cuts' }, n.cuts.map((c, i) => {
    const on = i === n.cut, t = n.song.track; return h('li', { className: on ? 'on' : '' }, h('div', {}, h('div', { className: 't' }, c.label), h('div', { className: 'quiet' }, `${time(at(t, c.bar))} to ${time(at(t, c.end))}`)), h('canvas', { ariaHidden: 'true' }),
      h('div', { className: 'why-cut' }, i === 0 && !c.moved && h('strong', {}, 'Best fit. '), c.moved ? 'You moved this start point.' : sentence(c.why)),
      h('div', { className: 'acts' }, h('button', { disabled: !n.item || busy, onclick: () => (set.hearing === i ? set.hush() : set.preview(i, { sink: ears(my.prefs) })), ariaLabel: `${set.hearing === i ? 'Stop' : 'Listen to'} cut ${i + 1}, ${c.label}` }, set.hearing === i ? 'Stop' : 'Listen'), h('button', { disabled: busy, ariaPressed: String(on), onclick: () => { set.cut(i); n.byApp = false; }, ariaLabel: `${on ? 'Using' : 'Use'} cut ${i + 1}, ${c.label}` }, on ? 'Using' : 'Use')));
  })), !busy && h('p', { className: 'quiet foot-note' }, ears(my.prefs) ? 'Listen plays the switch in your headphones. ' : 'Listen pauses the music, plays the switch, then carries on. ', h('button', { className: 'text', onclick: () => { set.clear(); mine = false; open('songs'); } }, 'Choose another song'))]);
  if (made) pictures();
}
function pictures() { const n = set.coming?.next ?? set.next; if (!n || $('pane-cuts').hidden) return; const t = n.song.track; $('chosen').querySelectorAll('canvas').forEach((c, i) => { const q = n.cuts[i]; if (q) strip(c, t, n.item?.buffer.duration ?? n.song.seconds, { lit: [at(t, q.bar), at(t, q.end)], step: 4 }); }); }

// ---- Moving the leave point and the start of the cut by hand
const held = {}; // where a line is while it is dragged
const BY = { now: { colour: 'now', item: () => set.now?.item, bar: () => set.exit, move: bar => set.setExit(bar) }, next: { colour: 'next', item: () => set.next?.item, bar: () => set.next.cuts[set.next.cut].bar, move: bar => set.moveCut(bar) } };
for (const k of ['now', 'next']) {
  const { item, move, bar } = BY[k], where = e => { const t = item().track, r = e.currentTarget.getBoundingClientRect(); return clamp(Math.round(((e.clientX - r.left) / r.width * item().buffer.duration - t.start) / t.bar), 0, t.n); };
  const box = BY[k].box = h('div', { className: 'strip' }, h('div', { className: 'what' }), h('canvas', { tabIndex: 0, role: 'slider', ariaLabel: k === 'now' ? 'Where to leave the playing song' : 'Where the next song starts',
    onpointerdown: e => { if (!item() || set.busy) return; e.currentTarget.setPointerCapture(e.pointerId); held[k] = where(e); }, onpointermove: e => { if (held[k] !== undefined) held[k] = where(e); },
    onpointerup: e => { if (held[k] === undefined) return; delete held[k]; move(where(e)); }, onpointercancel: () => { delete held[k]; },
    onkeydown: e => { const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 4, PageDown: -4 }[e.key]; if (d && item() && !set.busy) { e.preventDefault(); move(bar() + d); } } }));
  $('strips').append(box);
}
$('fine').ontoggle = () => $('fine').open && strips();
function strips() {
  for (const k of ['now', 'next']) {
    const q = BY[k], it = q.item(); q.box.hidden = !it || set.busy; if (q.box.hidden) { delete held[k]; continue; }
    const c = q.box.querySelector('canvas'), t = it.track, D = it.buffer.duration, bar = held[k] ?? q.bar(), s = at(t, bar), cut = k === 'next' && set.next.cuts[set.next.cut], word = k === 'now' ? `Leave ${it.song.title} at ${time(s)}` : `Start ${it.song.title} at ${time(s)}`;
    put(q.box.querySelector('.what'), word); strip(c, t, D, { colour: q.colour, lit: k === 'now' ? [set.place, s] : [s, Math.max(s + 4 * t.bar, at(t, cut.end))], line: s });
    c.ariaValueMin = '0'; c.ariaValueMax = String(t.n); c.ariaValueNow = String(bar); c.ariaValueText = word;
  }
}

// ---- Songs
function ideas() {
  const n = set.next, rest = set.list.filter(p => p.song.id !== n?.song.id && !p.song.broken).slice(0, 5), top = n && (set.list.find(p => p.song.id === n.song.id) ?? n), list = top ? [top, ...rest] : rest;
  const row = p => { const on = p === top; return h('li', { className: on ? 'on' : '' }, h('div', { className: 't' }, p.song.title), h('div', { className: 'quiet' }, `${p.song.artist || 'Your file'}. ${facts(p.song)}`), h('div', {}, sentence(p.reasons), whys(p)), h('button', { disabled: set.busy, ariaPressed: String(on), onclick: () => (on ? open('cuts') : set.choose(p.song)), ariaLabel: on ? `${p.song.title} plays next. See its cuts` : `Play ${p.song.title} next` }, on ? 'Playing next' : 'Play next')); };
  fill($('ideas'), JSON.stringify([n?.song.id, set.busy, list.map(p => [p.song.id, p.song.title, p.reasons])]), () => (list.length ? [h('ol', { className: 'rows songs' }, list.map(row)), h('div', { className: 'acts' }, h('button', { onclick: () => view('music') }, 'Pick from all your music'))]
    : h('div', { className: 'empty' }, h('h2', {}, 'No other song fits right now'), h('p', {}, 'Add more music, or allow a larger speed change on the Event screen.'), h('div', { className: 'acts' }, h('button', { onclick: () => view('music') }, 'Add music'), h('button', { onclick: () => view('event') }, 'Change the event')))));
}

// ---- Sound
const sides = {};
for (const k of ['now', 'next']) {
  const slide = ([knob, name, min, max, step]) => h('label', {}, name, h('input', { type: 'range', min, max, step, 'data-knob': knob, ariaLabel: `${name}, ${k === 'now' ? 'playing song' : 'next song'}`, oninput: e => { const d = deck(k), v = +e.target.value; knobs[d][knob] = v; if (set.mix) set.mix.set(d, knob, v); } }));
  $('mixer').append(sides[k] = h('div', { className: `side ${k}` }, h('h3', {}), h('div', { className: 'chips versions', role: 'group' }, VERSIONS.map(([name, t]) => h('button', { onclick: () => set.version(deck(k), name), 'data-version': name }, t))), h('p', { className: 'state quiet', role: 'status' }), h('div', { className: 'knobs' }, KNOBS.map(slide))));
}
// How far the separation tool is with a song, in words
function progress(item, from, to) {
  const { state, got, pace } = set.stems; if (state === 'failed') return 'Vocals could not be separated on this device.';
  if (state === 'loading') return got < DOWNLOAD * .97 ? `Loading the separation tool, ${Math.round(got / DOWNLOAD * 100)}% of ${MB} MB` : 'Starting the separation tool';
  const far = item ? set.stems.reach(item, from) : from; return `Separating the vocals, ${Math.round(Math.min(1, (far - from) / Math.max(1, to - from)) * 100)}% done${pace > .9 ? '. This device is slow at it' : ''}`;
}
function versions() {
  for (const k of ['now', 'next']) {
    const box = sides[k], v = k === 'now' ? set.now : set.coming ? set.coming.voice : set.next, want = v?.want ?? 'full', locked = !v || set.busy && set.coming.style !== 'hand', song = v?.item?.song ?? v?.song;
    put(box.querySelector('h3'), song?.title ?? (k === 'now' ? 'Playing song' : 'Next song')); box.querySelector('.versions').ariaLabel = `What to play of ${song?.title ?? 'the next song'}`;
    for (const b of box.querySelectorAll('[data-version]')) { b.setAttribute('aria-pressed', String(!!v && b.dataset.version === want)); b.disabled = locked; }
    for (const e of box.querySelectorAll('[data-knob]')) if (+e.value !== knobs[deck(k)][e.dataset.knob]) e.value = knobs[deck(k)][e.dataset.knob];
    const live = v?.line, item = v?.item, from = live ? v.line.song(set.clock) : v?.plan?.from ?? 0, D = item?.buffer.duration, on = live ? v.part === want : item && set.stems.reach(item, from) >= D - .01;
    put(box.querySelector('.state'), want === 'full' ? set.stems.state === 'failed' ? progress() : '' : on ? want === 'vocals' ? 'Some instruments may still be heard.' : 'Some of the singing may still be heard.' : progress(item, from, D));
  }
  const s = $('blendstate'), n = set.next; if (s && n?.plan) put(s, n.mix.style !== 'instrumental' || !n.plan.match || !set.now || set.coming ? '' : set.split(n.plan) ? ' The instrumental is ready.' : ` ${progress(set.now.item, ...set.blend(n.plan))}. If it is not ready in time, the app uses a bass swap.`);
}
const STYLES = [['bass', 'Bass swap'], ['instrumental', 'Instrumental blend'], ['fade', 'Smooth blend'], ['filter', 'Filter sweep'], ['echo', 'Echo out'], ['cut', 'Hard cut'], ['hand', 'Mix by hand']];
function sound() {
  const n = set.next, busy = set.busy, hand = set.coming?.style === 'hand', style = n?.plan?.style ?? n?.mix.style, apart = n && style !== n.mix.style; // apart: the speeds do not allow the chosen transition
  fill($('how-to'), JSON.stringify([n?.song.id, n?.mix, n?.plan?.match, n?.plan?.rate, style, busy, !!my.prefs.voices]), () => [n && !busy ? [h('div', { className: 'fields' }, h('label', {}, 'Transition', h('select', { id: 'how', onchange: e => set.transition(e.target.value, n.mix.bars || 4) }, STYLES.map(([value, t]) => h('option', { value, selected: value === style, disabled: n.plan?.match === false && value !== 'cut' && value !== 'echo' }, t)))),
    h('label', {}, 'Blend length', h('select', { id: 'long', disabled: !n.mix.bars || apart, onchange: e => set.transition(n.mix.style, e.target.value) }, (!n.mix.bars || apart) && h('option', { selected: true }, 'No blend'), [2, 4, 8].map(v => h('option', { value: v, selected: !apart && v === n.mix.bars }, `${v} bars`))))),
    h('p', {}, apart ? 'A hard cut, because the speeds are too far apart to blend.' : n.mix.why || 'You chose this transition.', h('span', { id: 'blendstate' }), ' ', n.plan ? n.plan.match ? Math.abs(n.plan.rate - 1) < .0005 ? 'Both songs are at the same speed.' : `${n.song.title} starts ${Math.abs((n.plan.rate - 1) * 100).toFixed(1)}% ${n.plan.rate > 1 ? 'faster' : 'slower'} to match, then eases back to its own speed.` : 'It plays at its own speed.' : 'Getting it ready.')] : h('p', {}, busy ? 'The mix is on now. You can choose the next transition when it has finished.' : 'Pick the next song to choose its transition.'),
    h('label', { className: 'check' }, h('input', { type: 'checkbox', id: 'voices', checked: !!my.prefs.voices, onchange: e => { my.prefs.voices = e.target.checked; if (e.target.checked) set.stems.open().catch(() => {}); keep(); if (set.next && !set.busy) set.restyle(); } }), h('span', {}, 'Take the singing out of the old song when the app mixes. ', h('span', { className: 'quiet' }, `Loads a ${MB} MB tool once. The work happens on this device.`)))].flat());
  $('cross').disabled = !hand; if (!set.coming) $('cross').value = 0; put($('crosslabel'), hand ? 'Crossfader. Slide right to finish the mix' : n?.mix.style === 'hand' ? 'Crossfader. It is yours when the mix starts' : 'Crossfader. To use it, choose Mix by hand above');
  versions();
}

// ---- The header: the board and Auto
const auto = h('input', { type: 'checkbox', id: 'auto', role: 'switch', onchange: e => { set.auto = e.target.checked; mine = false; booth(); } });
const boardButton = h('button', { id: 'openboard', onclick: () => view('board') }, 'Board'), helpButton = h('button', { id: 'explain', className: 'text', onclick: () => tour() }, 'Help'), option = [helpButton, boardButton, h('label', { className: 'switch' }, h('span', {}, 'Auto'), auto)];

// ---- The whole screen
let drawing = false, shown = '', seen = null, sizes = 0;
function booth() {
  if ($('booth').hidden) return; const on = !!set.now, n = set.next, hand = set.coming?.style === 'hand', empty = !on && !music.songs.length;
  if (!$('opt').contains(auto)) $('opt').replaceChildren(...option); boardButton.hidden = !screens.board; helpButton.hidden = !on; $('signs').hidden = !on; $('hearing').hidden = empty;
  if (on && !my.prefs.toured && !touring()) { my.prefs.toured = true; keep(); requestAnimationFrame(() => set.now && !$('booth').hidden && tour()); } auto.checked = set.auto; $('goal').value = set.goal; $('booth').classList.toggle('idle', !on);
  if (n !== seen) { seen = n; pressed = null; if (n && (!n.byApp || !mine)) tab = 'cuts'; else if (!n && !set.busy && tab === 'cuts') tab = 'songs'; }
  if (hand && booth.hand !== set.coming) { booth.hand = set.coming; tab = 'sound'; requestAnimationFrame(() => { $('cross').scrollIntoView({ block: 'center' }); $('cross').focus({ preventScroll: true }); }); }
  if (set.note !== shown) { shown = set.note; say(shown); }
  put($('heard'), set.coming ? `Switching to ${set.coming.next.song.title}` : '');
  $('mixnow').hidden = !on; $('mixnow').disabled = set.busy || pressed && pressed === n || !n && !set.list.some(p => !p.song.broken) || n && !n.item || set.state === 'paused' && set.hearing == null; put($('mixnow'), set.busy ? 'Mixing' : pressed && pressed === n ? 'Mixing soon' : 'Mix now');
  const pause = $('pause'), waiting = set.state === 'loading' || finding(); pause.hidden = !on && (empty || waiting); pause.classList.toggle('main', !on); put(pause, !on ? 'Play' : set.state === 'paused' ? 'Resume' : 'Pause');
  $('other').hidden = on || waiting; put($('other'), empty ? 'Add music' : 'Choose the first song'); $('end').hidden = !on;
  let plan = $('plan-event'); if (!plan) $('other').before(plan = h('button', { id: 'plan-event', onclick: () => view('event') })); plan.hidden = on || waiting; plan.classList.toggle('main', empty); put(plan, 'Set up the event');
  names(); tabs(); cutList(); ideas(); sound(); past(); if (!on) opening();
  if (!drawing) { drawing = true; const loop = () => { if ($('booth').hidden) { drawing = false; return; } if (set.now) frame(); else if ($('stage').clientWidth !== sizes) opening(); requestAnimationFrame(loop); }; loop(); }
}
function opening() { const [a, b] = words(); put($('told'), a); put($('hint'), b); put($('because'), ''); sizes = $('stage').clientWidth; flow.key = null; const s = music.songs.length && !finding() ? opener(music.forEvent(my.event), my.event) : null; still($('stage'), s?.track); $('stage').classList.toggle('faint', !s); }
let log = [];
function past() { const list = $('history').querySelector('ol'); $('history').hidden = !log.length; fill(list, String(log.map(s => s.id)), () => log.map(s => h('li', {}, s.title, ' by ', credit(s)))); }

set.addEventListener('change', booth); set.addEventListener('voices', versions); recorder.addEventListener('change', tabs);
let was = ''; setInterval(() => { if ($('booth').hidden) return; if (set.now) versions(); else { const key = `${finding()} ${music.version}`; if (key !== was) { was = key; booth(); } } }, 500);
addEventListener('resize', () => { if (!$('booth').hidden) pictures(); });
document.fonts?.ready.then(() => !$('booth').hidden && pictures());
set.addEventListener('played', () => { const l = set.last?.next; mine = false; if (set.played.length > 1) say(''); if (set.played.length === 1) log = []; log = [...log, set.played.at(-1)]; if (set.played.length > 1 && l && !l.byApp) { const label = l.cuts[l.cut].label; my.prefs.learned[label] = (my.prefs.learned[label] ?? 0) + 1; keep(); } booth(); });
$('pause').onclick = () => { if (set.now) return set.pause(); set.start(opener(music.forEvent(my.event), my.event) ?? undefined).catch(() => {}); };
$('other').onclick = () => view('music');
$('mixnow').onclick = async () => { set.hush?.(); if (set.next) set.mixNow(); else await mixOut(); pressed = set.busy ? null : set.next; booth(); };
$('end').onclick = () => { set.auto = false; set.stop(); say('Set ended.'); };
$('goal').onchange = e => { set.goal = e.target.value; set.suggest(); };
$('cross').oninput = e => set.crossfade(+e.target.value);
const credited = s => [`${s.title} by ${s.artist || 'unknown'}`, s.source !== 'own' && s.licence && licenceName(s.licence), s.page].filter(Boolean).join(', ');
$('copy').onclick = async () => { try { await navigator.clipboard.writeText(log.map((s, i) => `${i + 1}. ${credited(s)}`).join('\n')); say('Copied the song list.'); } catch { say('The browser blocked copying.'); } };
screens.booth = booth; booth.open = open;
