// The DJ board: two decks and a mixer, played with the computer's keyboard, a mouse or several fingers.
import { ears } from './outputs.js';
import { Board } from './board-engine.js';
import { my, screens, set, view, music } from './state.js';
import { tint } from './theme.js';
import { $, facts, h, say, sentence, time } from './ui.js';
import { fit, peaks } from './waves.js';

// One list, used for both the labels and the keys. These are places on the keyboard, so other layouts keep the shape.
export const K = [
  { cuts: ['Digit1', 'Digit2', 'Digit3', 'Digit4'], pads: ['KeyQ', 'KeyW', 'KeyE', 'KeyR'], phones: 'KeyT', back: 'KeyA', on: 'KeyS', sync: 'KeyD', play: 'KeyF', eq: ['KeyZ', 'KeyX', 'KeyC'], loop: 'KeyV' },
  { cuts: ['Digit7', 'Digit8', 'Digit9', 'Digit0'], pads: ['KeyU', 'KeyI', 'KeyO', 'KeyP'], phones: 'KeyY', sync: 'KeyH', play: 'KeyJ', back: 'KeyK', on: 'KeyL', eq: ['KeyM', 'Comma', 'Period'], loop: 'KeyN' },
];
const SIGNS = { Comma: ',', Period: '.', Slash: '/', Space: 'Space', ArrowLeft: 'Left', ArrowRight: 'Right' }, EQ = [['high', 'High'], ['mid', 'Mid'], ['low', 'Low']], PADS = [['vocals', 'Vocals'], ['music', 'Music'], ['echo', 'Echo'], ['filter', 'Filter']], SIDE = ['left deck', 'right deck'], TURN = 1.8; // seconds of music in one turn of a wheel
const board = new Board(set), narrow = matchMedia('(max-width: 759px)'); const keyed = matchMedia('(any-hover: hover) and (any-pointer: fine)').matches; let keys = keyed, last = null, printed = null, open = false, mine = [];
const root = $('board'), put = (e, t) => { if (e.textContent !== t) e.textContent = t; }, set1 = (e, k, v) => { if (e.getAttribute(k) !== v) e.setAttribute(k, v); };
const label = code => h('kbd', { className: 'k', 'data-code': code, ariaHidden: 'true' }, SIGNS[code] ?? code.replace(/^(Key|Digit)/, ''));
navigator.keyboard?.getLayoutMap?.().then(m => { printed = m; for (const e of document.querySelectorAll('.k[data-code]')) { const t = m.get(e.dataset.code); if (t && /^(Key|Digit|Comma|Period|Slash)/.test(e.dataset.code)) e.textContent = t.toUpperCase(); } }).catch(() => {});
const svg = (tag, at = {}, ...kids) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(at)) e.setAttribute(k, v); e.append(...kids); return e; };

// A pad acts the moment it is touched. Screen readers and Enter use its click.
function pad(props, act, ...kids) {
  let when = -1e9; return h('button', { type: 'button', ...props, className: `pad ${props.className ?? ''}`, onpointerdown: e => { if (e.button) return; when = e.timeStamp; act(e); }, onclick: e => { if (e.timeStamp - when > 1500 || e.detail === 0) act(e); } }, ...kids);
}
// A fader or knob that follows its own finger. get and put use whole steps of `step` between min and max.
function slider({ name, min, max, step, get, put: change, words, kind, reset, className = '' }) {
  const el = h('div', { className: `${kind} ${className}`, role: 'slider', tabIndex: 0, ariaLabel: name, 'aria-valuemin': min, 'aria-valuemax': max, 'aria-orientation': kind === 'fader' ? 'horizontal' : 'vertical' }), me = { el, min, max, step, get, change }; let drag = null, tapped = 0;
  const size = () => { const r = el.getBoundingClientRect(); return kind === 'fader' ? { from: r.left + 14, len: r.width - 28, way: 1 } : kind === 'tall' ? { from: r.bottom - 14, len: r.height - 28, way: -1 } : { from: 0, len: 170, way: -1 }; };
  const snap = v => Math.max(min, Math.min(max, Math.round(v / step) * step));
  el.addEventListener('pointerdown', e => {
    if (e.button || drag) return; e.preventDefault(); el.focus({ preventScroll: true }); el.setPointerCapture(e.pointerId); last = me; const now = e.timeStamp; if (reset !== undefined && now - tapped < 300) { tapped = 0; change(reset); return; } tapped = now;
    const { from, len, way } = size(), p = kind === 'fader' ? e.clientX : e.clientY, u = (get() - min) / (max - min); let v = Math.max(min, Math.min(max, get()));
    if (kind !== 'knob' && Math.abs(p - (from + way * u * len)) > 24) change(v = snap(min + (p - from) * way / len * (max - min))); // away from the handle, so go there
    drag = { id: e.pointerId, p, v };
  });
  el.addEventListener('pointermove', e => { if (drag?.id !== e.pointerId) return; const { len, way } = size(), p = kind === 'fader' ? e.clientX : e.clientY; if (Math.abs(p - drag.p) > 4) tapped = 0; change(snap(drag.v + (p - drag.p) * way / len * (max - min))); });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(t, e => { if (drag?.id === e.pointerId) drag = null; });
  el.addEventListener('focus', () => { last = me; }); if (reset !== undefined) el.title = 'Tap twice to go back to the middle';
  me.show = v => { const u = Math.max(0, Math.min(1, (v - min) / (max - min))); if (el.at !== u) { el.at = u; el.style.setProperty('--at', u.toFixed(4)); set1(el, 'aria-valuenow', String(Math.round(v * 100) / 100)); set1(el, 'aria-valuetext', words(v)); } };
  me.turn = n => change(snap(Math.max(min, Math.min(max, get())) + n * (max - min) / 25)); return me;
}

const ring = (wave, from = 0, to = 1) => { let d = ''; const n = 130; for (let i = 0; i < n; i++) { const p = i / n; if (p < from || p >= to) continue; const a = p * 2 * Math.PI - Math.PI / 2, v = Math.max(...wave.slice(Math.floor(p * 400), Math.floor(p * 400) + 3)), o = 126 + 46 * Math.min(1, v), c = Math.cos(a), s = Math.sin(a); d += `M${(200 + 122 * c).toFixed(1)} ${(200 + 122 * s).toFixed(1)}L${(200 + o * c).toFixed(1)} ${(200 + o * s).toFixed(1)}`; } return d || 'M0 0'; };
const percent = v => `${v > .04 ? '+' : ''}${(Math.abs(v) < .05 ? 0 : v).toFixed(1)}%`;

function deck(i) {
  const k = K[i], u = {}, side = SIDE[i];
  u.title = h('button', { type: 'button', className: 'song', onclick: () => picker(i) }); u.role = h('strong', { className: 'role' });
  u.ring = svg('path', { class: 'ring' }); u.arc = svg('path', { class: 'arc' }); u.hand = svg('path', { d: 'M200 12V72', class: 'hand' }); u.time = svg('text', { x: 200, y: 202, class: 'time' }); u.of = svg('text', { x: 200, y: 238, class: 'of' });
  const wheel = u.wheel = h('div', { className: 'jog', role: 'img' }, svg('svg', { viewBox: '0 0 400 400', 'aria-hidden': 'true' }, svg('circle', { cx: 200, cy: 200, r: 196, class: 'plate' }), svg('circle', { cx: 200, cy: 200, r: 112, class: 'middle' }), u.ring, u.arc, u.hand, u.time, u.of)); spin(wheel, i);
  u.play = pad({ className: 'play' }, () => board.play(i), u.word = h('span', {}, 'Play'), label(k.play));
  const tool = (name, act, code) => pad({ ariaPressed: 'false' }, act, h('span', {}, name), label(code));
  u.sync = tool('Sync', () => board.sync(i), k.sync); u.loop = tool('Loop', () => board.loop(i), k.loop); u.phones = tool('Headphones', () => board.phones(i, ears(my.prefs)), k.phones);
  const nudge = (name, by, code) => { const stop = () => board.nudge(i, 0); const b = pad({ className: 'small' }, e => { board.nudge(i, by); if (e.pointerId !== undefined && e.type === 'pointerdown') b.setPointerCapture(e.pointerId); else setTimeout(stop, 120); }, h('span', {}, name), label(code)); for (const t of ['pointerup', 'pointercancel']) b.addEventListener(t, stop); return b; };
  u.length = h('select', { ariaLabel: `Loop length, ${side}`, onchange: e => { board.length(i, +e.target.value); e.target.blur(); } }, [[1, '1 beat'], [2, '2 beats'], [4, '4 beats'], [8, '2 bars'], [16, '4 bars'], [32, '8 bars']].map(([value, t]) => h('option', { value }, t)));
  u.speed = slider({ kind: 'fader', name: `Speed, ${side}`, min: -8, max: 8, step: .1, reset: 0, get: () => (board.decks[i].rate - 1) * 100, put: v => board.speed(i, v), words: percent }); u.rate = h('span', {});
  u.cuts = k.cuts.map((code, n) => { const b = pad({ className: 'tall', ariaPressed: 'false' }, () => board.cut(i, n), h('span', { className: 'what' }, h('span', { className: 'cutname' }), h('span', { className: 'word' })), label(code)); return b; });
  u.pads = k.pads.map((code, n) => pad({ className: 'tall', ariaPressed: 'false' }, () => press(i, n), h('span', { className: 'what' }, h('span', {}, PADS[n][1]), h('span', { className: 'word' })), label(code)));
  u.el = h('section', { className: 'bdeck', ariaLabel: side[0].toUpperCase() + side.slice(1) }, h('div', { className: 'bhead' }, h('h2', {}, u.title), u.role), h('div', { className: 'plays' }, wheel, h('div', { className: 'tools' }, u.play, u.sync, u.loop, u.phones)),
    h('div', { className: 'fine' }, nudge('Nudge back', -1, k.back), nudge('Nudge on', 1, k.on), h('label', { className: 'long' }, h('span', {}, 'Loop for'), u.length), h('div', { className: 'speed' }, u.rate, u.speed.el)),
    h('div', { className: 'group' }, h('h3', {}, 'Cuts'), h('div', { className: 'four' }, u.cuts)), h('div', { className: 'group' }, h('h3', {}, 'Parts and effects'), h('div', { className: 'four' }, u.pads)));
  u.knobs = EQ.map(([band, name], n) => { const s = slider({ kind: 'knob', name: `${name}, ${side}`, min: 0, max: 100, step: 1, reset: 50, get: () => board.decks[i].eq[band], put: v => board.eq(i, band, v), words: v => (v ? `${Math.round(v)}` : 'Off') }), t = svg('text', { x: 34, y: 40, class: 'off' }, 'Off');
    s.el.append(svg('svg', { viewBox: '0 0 68 68', 'aria-hidden': 'true' }, svg('circle', { cx: 34, cy: 34, r: 25, class: 'cap' }), svg('circle', { cx: 34, cy: 34, r: 31, class: 'track', pathLength: 100, transform: 'rotate(135 34 34)' }), svg('circle', { cx: 34, cy: 34, r: 31, class: 'level', pathLength: 100, transform: 'rotate(135 34 34)' }), svg('path', { d: 'M34 13V24', class: 'tick' }), t));
    const b = h('button', { type: 'button', className: 'kill', onpointerdown: e => { if (!e.button) { b.when = e.timeStamp; kill(i, n); } }, onclick: e => { if (e.timeStamp - (b.when ?? -1e9) > 1500 || e.detail === 0) kill(i, n); } }, name, label(k.eq[n])); return { ...s, band, b, box: h('div', { className: 'eq' }, s.el, b) }; });
  u.vol = slider({ kind: 'tall', name: `Volume, ${side}`, min: 0, max: 100, step: 1, get: () => board.decks[i].volume * 100, put: v => board.volume(i, v / 100), words: v => `${Math.round(v)}%` });
  return u;
}
const press = (i, n) => [() => board.part(i, 'vocals'), () => board.part(i, 'music'), () => board.echo(i), () => board.filter(i)][n]();
function kill(i, n) { board.kill(i, EQ[n][0]); last = D[i].knobs[n]; }

// The wheel: the middle holds the song like a hand on a record, and the edge pushes it a little faster or slower
function spin(el, i) {
  let g = null; const angle = e => { const r = el.getBoundingClientRect(), x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2; return { a: Math.atan2(y, x), far: Math.hypot(x, y) / (r.width / 2) }; };
  el.addEventListener('pointerdown', e => { if (e.button || g || !board.decks[i].item) return; e.preventDefault(); el.setPointerCapture(e.pointerId); const { a, far } = angle(e); g = { id: e.pointerId, a, t: e.timeStamp, edge: far > .74 && board.decks[i].playing }; if (!g.edge) board.grab(i); el.classList.add('held'); });
  el.addEventListener('pointermove', e => {
    if (g?.id !== e.pointerId) return; const { a, far } = angle(e); if (far < .08) return; let d = a - g.a; d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI; const dt = Math.max(.004, (e.timeStamp - g.t) / 1000), turns = d / (2 * Math.PI); g.a = a; g.t = e.timeStamp;
    if (g.edge) { clearTimeout(g.rest); board.bend(i, Math.max(-.12, Math.min(.12, turns / dt * .12))); g.rest = setTimeout(() => board.bend(i, 0), 70); }
    else { const quick = Math.abs(turns / dt); board.drag(i, turns * TURN * (board.decks[i].playing ? 1 : 1 + Math.min(12, Math.max(0, quick - 1) ** 1.5 * 3))); } // a stopped song moves further when the wheel is spun fast
  });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(t, e => { if (g?.id !== e.pointerId) return; clearTimeout(g.rest); if (g.edge) board.bend(i, 0); else board.drop(i); g = null; el.classList.remove('held'); });
}

const D = [deck(0), deck(1)], strip = h('canvas', { className: 'strip', role: 'img', ariaLabel: 'The sound of both decks around this moment. The left deck is above, the right deck below.' });
const cross = slider({ kind: 'fader', name: 'Crossfader', className: 'cross', min: 0, max: 1, step: .01, get: () => board.riding()?.x ?? board.x, put: v => board.cross(v), words: v => (v < .02 ? 'Left deck only' : v > .98 ? 'Right deck only' : `${Math.round(v * 100)}% towards the right deck`) });
const mix = h('button', { type: 'button', className: 'main mixnow', onclick: () => board.mixNow() }, h('span', {}, 'Mix now'), label('Space')), hint = h('p', { className: 'hint', role: 'status' }), stage = h('div', { className: 'stage' });
stage.append(D[0].el, h('section', { className: 'mixer', ariaLabel: 'Mixer' }, h('div', { className: 'strips' }, h('div', { className: 'eqs' }, D[0].knobs.map(k => k.box)), h('div', { className: 'vol' }, D[0].vol.el, 'Volume'), h('div', { className: 'vol' }, D[1].vol.el, 'Volume'), h('div', { className: 'eqs' }, D[1].knobs.map(k => k.box))), h('div', { className: 'joint' }, mix, h('div', { className: 'crosses' }, h('div', { className: 'names' }, label('ArrowLeft'), h('span', {}, 'Crossfader'), label('ArrowRight')), cross.el))), D[1].el);
const wait = h('p', { className: 'waiting' }), small = h('div', { className: 'toosmall' }, h('h2', {}, 'The board needs a larger screen'), h('p', {}, 'Open it on a tablet or a computer.'), h('button', { className: 'main', onclick: () => view('booth') }, 'Simple view'));
root.append(h('h1', { className: 'sr' }, 'DJ board'), strip, wait, stage, hint, small); root.addEventListener('contextmenu', e => e.preventDefault()); last = cross;

function draw() {
  if (!open) return; const ride = board.riding(), rest = keys ? 'Left hand plays the left deck, right hand plays the right deck. The up and down arrows turn the last knob or fader you used.' : 'Drag the middle of a wheel to scratch, or its edge to push the song a little. Tap a song title to change it.';
  put(wait, board.waiting); wait.hidden = !board.waiting; stage.inert = !!board.waiting || !board.on; root.classList.toggle('keys', keys);
  board.decks.forEach((d, i) => {
    const u = D[i], lead = i === board.lead, song = d.loading?.song ?? d.song, t = d.item?.track; for (const e of [u.el, u.vol.el, ...u.knobs.map(k => k.box)]) e.style.setProperty('--deck', `var(--${lead ? 'now' : 'next'})`);
    put(u.title, song?.title ?? 'Choose a song'); u.title.title = song ? `${song.title}${song.artist ? ` by ${song.artist}` : ''}. Tap to load another song.` : ''; set1(u.title, 'aria-label', `${song ? song.title : 'No song'}, ${SIDE[i]}. Load a song`);
    put(u.role, d.loading ? 'Loading' : !t ? '' : `${lead && d.playing ? 'Playing' : d.playing ? 'Also playing' : lead ? 'Stopped' : 'Next'}, ${(t.bpm * d.rate).toFixed(1)} BPM`);
    put(u.word, d.playing ? 'Pause' : 'Play'); set1(u.sync, 'aria-pressed', String(d.sync)); set1(u.loop, 'aria-pressed', String(!!d.loop)); set1(u.phones, 'aria-pressed', String(d.phones)); u.length.value = d.beats;
    put(u.rate, `Speed ${percent((d.rate - 1) * 100)}`); u.speed.show((d.rate - 1) * 100);
    u.cuts.forEach((b, n) => { const c = d.cuts[n]; put(b.querySelector('.cutname'), c?.name ?? 'Empty'); put(b.querySelector('.word'), c ? time(c.time) : ''); b.disabled = !c; set1(b, 'aria-pressed', String(!!c && n === d.cut)); });
    u.pads.forEach((b, n) => { const key = PADS[n][0], on = d[key], late = n < 2 && !on && d.vocals !== d.music && (!d.split || d.dry); set1(b, 'aria-pressed', String(on)); put(b.querySelector('.word'), late ? 'Not ready yet' : on ? 'On' : 'Off'); b.classList.toggle('late', late); });
    for (const k of u.knobs) { const v = ride?.low === i && k.band === 'low' ? 0 : d.eq[k.band]; k.show(v); k.el.classList.toggle('zero', !v); set1(k.b, 'aria-label', `${v ? 'Cut' : 'Bring back'} ${k.band}, ${SIDE[i]}`); }
    u.vol.show(d.volume * 100); if (u.shown !== d.item) { u.shown = d.item; u.ring.setAttribute('d', t ? ring(t.wave) : 'M0 0'); u.arcAt = -1; set1(u.wheel, 'aria-label', d.item ? `Wheel for ${d.song.title}. Drag to move through the song.` : 'Empty wheel'); }
  });
  const m = board.mixing, left = m ? (Math.min(m.begin, m.start) - board.frame) / m.sr : 0; put(mix.firstChild, !m ? 'Mix now' : left > 0 ? `Mixing in ${Math.ceil(left)}` : 'Mixing'); if (note && Date.now() > until) note = ''; put(hint, note || board.progress() || rest);
}
let note = '', until = 0; board.addEventListener('say', e => { note = e.detail; until = Date.now() + 7000; draw(); }); board.addEventListener('change', draw); board.addEventListener('tick', draw);
let shownNote = ''; new MutationObserver(() => { const t = $('note').textContent; if (open && t && t !== shownNote) { note = t; until = Date.now() + 7000; } shownNote = t; }).observe($('note'), { childList: true, characterData: true, subtree: true });

function frame() {
  if (!open) return; const clock = board.ctx?.currentTime ?? 0; cross.show(cross.get());
  if (board.on) { waves(clock); board.decks.forEach((d, i) => {
    const u = D[i], p = d.item ? board.place(i, clock) : 0, D0 = d.item?.buffer.duration ?? 0; u.hand.style.transform = `rotate(${(p / TURN * 360 % 360).toFixed(1)}deg)`; const t = d.item ? time(Math.floor(p)) : ''; if (u.time.textContent !== t) u.time.textContent = t; const of = d.item ? `of ${time(D0)}` : ''; if (u.of.textContent !== of) u.of.textContent = of;
    if (d.item) { const cut = d.cuts[d.cut], bar = d.item.track, from = d.playing || !cut ? 0 : cut.time / D0, to = d.playing || !cut ? p / D0 : (bar.start + cut.end * bar.bar) / D0, key = `${Math.round(from * 130)},${Math.round(to * 130)}`; if (u.arcAt !== key) { u.arcAt = key; u.arc.setAttribute('d', ring(bar.wave, from, to)); } }
  }); }
  requestAnimationFrame(frame);
}
// Both decks around this moment, left above and right below, so matching beats meet in the middle
function waves(clock) {
  const { g, w, h: H } = fit(strip), mid = w * .3, half = H / 2, pps = 90;
  board.decks.forEach((d, i) => {
    if (!d.item) return; const p = peaks(d.item.buffer), t = d.item.track, here = board.place(i, clock), v = d.rate, top = 1 / Math.max(.2, t.loud * 3.2); g.fillStyle = tint(i === board.lead ? 'now' : 'next'); g.globalAlpha = d.playing ? 1 : .6;
    const l = board.now(i).loop, zone = l && [l.a, l.z].map(q => mid + (q / d.item.buffer.sampleRate - here) / v * pps); if (zone) { g.globalAlpha = 1; g.fillStyle = tint('zone'); g.fillRect(zone[0], i * half, zone[1] - zone[0], half); g.fillStyle = tint(i === board.lead ? 'now' : 'next'); }
    const shift = here / v * pps, step = 5; for (let x = mid - shift % step - Math.floor(mid / step) * step; x < w; x += step) { const s = here + (x - mid) / pps * v; if (s < 0 || s >= d.item.buffer.duration) continue; const a = Math.floor(s * 150); let q = 0; for (let j = 0; j < 8; j++) q = Math.max(q, p[a + j] || 0); const y = Math.max(1, Math.min(1, q * top) * (half - 6)); g.fillRect(x, i ? half + 1 : half - 1 - y, 3, y); }
    g.globalAlpha = 1; const beat = t.bar / 4, off = board.now(i).trim / d.item.buffer.sampleRate || 0; for (let b = Math.ceil((here - mid / pps * v - t.start - off) / beat); ; b++) { const x = mid + (t.start + off + b * beat - here) / v * pps; if (x > w) break; const bar = b % 4 === 0; g.fillStyle = tint(bar ? 'text' : 'ring'); g.fillRect(x - 1, i ? half : half - (bar ? 12 : 6), 2, bar ? 12 : 6); }
  });
  g.fillStyle = tint('text'); g.fillRect(mid - 1.5, 0, 3, H);
}

// Loading a song: the best next ones first, then the whole library
function picker(i) {
  const find = h('input', { type: 'search', ariaLabel: 'Search your library', placeholder: 'Search your library' }), box = h('div', { className: 'list' }), dialog = h('dialog', { className: 'picker', ariaLabel: `Load a song on the ${SIDE[i]}` });
  const take = async (song, cut) => { dialog.close(); if (await board.load(i, song, { cut })) say(''); }, row = (s, why, cut) => h('li', {}, h('div', {}, h('div', { className: 't' }, s.title), h('div', { className: 'quiet' }, `${s.artist || 'Your file'}. ${facts(s)}`), why && h('div', {}, why)), h('button', { type: 'button', ariaLabel: `Load ${s.title}`, onclick: () => take(s, cut) }, 'Load'));
  const list = () => { const q = find.value.trim().toLowerCase(), best = q ? [] : board.ideas().slice(0, 5), all = music.songs.filter(s => s.track && !s.hidden && (!q || `${s.title} ${s.artist}`.toLowerCase().includes(q))).sort((a, b) => a.title.localeCompare(b.title));
    box.replaceChildren(...(best.length ? [h('h3', {}, 'Best next songs'), h('ol', { className: 'rows' }, best.map(p => row(p.song, sentence(p.reasons), p.cuts[0])))] : []), h('h3', {}, q ? 'Results' : 'Library'), all.length ? h('ol', { className: 'rows' }, all.slice(0, 200).map(s => row(s))) : h('p', { className: 'quiet' }, q ? 'No song matches.' : 'Your library is empty. Add songs in Music.')); };
  find.oninput = list; list(); dialog.append(h('div', { className: 'head' }, h('h2', {}, `Load the ${SIDE[i]}`), h('button', { type: 'button', onclick: () => dialog.close() }, 'Close')), find, box);
  dialog.addEventListener('close', () => { dialog.remove(); D[i].title.focus({ preventScroll: true }); }); dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); }); root.append(dialog); dialog.showModal(); if (keyed) find.focus();
}

// What each key does, made from the list above. hold: also acts on key repeat, and gets told when the key comes up.
const ACTS = { Space: { act: () => board.mixNow() }, Slash: { act: () => flip() }, ArrowLeft: { hold: true, act: () => { cross.turn(-1); last = cross; } }, ArrowRight: { hold: true, act: () => { cross.turn(1); last = cross; } }, ArrowUp: { hold: true, act: () => last.turn(1) }, ArrowDown: { hold: true, act: () => last.turn(-1) } };
K.forEach((k, i) => {
  k.cuts.forEach((c, n) => { ACTS[c] = { act: () => board.cut(i, n) }; }); k.pads.forEach((c, n) => { ACTS[c] = { act: () => press(i, n) }; }); k.eq.forEach((c, n) => { ACTS[c] = { act: () => kill(i, n) }; });
  ACTS[k.back] = { hold: true, act: () => board.nudge(i, -1), up: () => board.nudge(i, 0) }; ACTS[k.on] = { hold: true, act: () => board.nudge(i, 1), up: () => board.nudge(i, 0) };
  ACTS[k.play] = { act: () => board.play(i) }; ACTS[k.sync] = { act: () => board.sync(i) }; ACTS[k.loop] = { act: () => board.loop(i) }; ACTS[k.phones] = { act: () => board.phones(i, ears(my.prefs)) };
});
const typing = e => e.target?.closest?.('input, textarea, select, [contenteditable], dialog') || document.querySelector('dialog[open]'), down = new Set();
function keydown(e) {
  const a = ACTS[e.code]; if (!a || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || typing(e) || narrow.matches) return; e.preventDefault(); e.stopPropagation(); if (!board.on || board.waiting) { if (e.code === 'Slash' && !e.repeat) flip(); return; }
  if (e.repeat ? a.hold : true) { down.add(e.code); a.act(); }
}
function keyup(e) { if (!down.delete(e.code)) return; e.preventDefault(); e.stopPropagation(); ACTS[e.code].up?.(); } // Space must not also press a focused button
const loose = () => { for (const c of down) ACTS[c].up?.(); down.clear(); };
function flip() { keys = !keys; set1(mine[0], 'aria-pressed', String(keys)); draw(); }

function board_() {
  document.querySelector('[data-view=booth]')?.setAttribute('aria-current', 'page');
  mine = [h('button', { type: 'button', id: 'showkeys', ariaPressed: String(keys), onclick: flip }, 'Show keys', label('Slash')), h('button', { type: 'button', id: 'simple', onclick: () => view('booth') }, 'Simple view')]; if (printed?.get('Slash')) mine[0].querySelector('.k').textContent = printed.get('Slash').toUpperCase(); $('opt').replaceChildren(...mine);
  if (open || narrow.matches) return; open = true; note = ''; addEventListener('keydown', keydown, true); addEventListener('keyup', keyup, true); addEventListener('blur', loose); board.open(); draw(); requestAnimationFrame(frame);
}
function shut() { for (const e of mine) e.remove(); if (!open) return; open = false; loose(); removeEventListener('keydown', keydown, true); removeEventListener('keyup', keyup, true); removeEventListener('blur', loose); root.querySelector('dialog')?.close(); board.close(); }
new MutationObserver(() => { if (root.hidden) shut(); }).observe(root, { attributes: true, attributeFilter: ['hidden'] }); // any way out of the board gives the set back
screens.board = board_; if (window.djApp) window.djApp.board = board; else addEventListener('load', () => { if (window.djApp) window.djApp.board = board; });
