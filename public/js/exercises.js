// The seven exercises. Each one draws itself into `box` and calls `win` when the learner has got it.
// tools: { say(text, good), win(), status, acts } from the Learn screen. Its buttons go in tools.acts, beside the sentence that says what to do.
import { at, KEYS } from './analyse.js';
import { cuts, leave, planned, rank } from './choose.js';
import { begin, clip, drums, heard, join, lively, mine, own, pairs, progress, quiet, shuffle, simple, two } from './lesson-sound.js';
import { drift, early, offBeat, rub, scoreCut, scoreOrder, scoreSwap, scoreTaps, threeNotes } from './lessons.js';
import { my } from './state.js';
import { h, time } from './ui.js';
import { FONT, tint } from './theme.js';
import { fit } from './waves.js';

const button = (text, onclick, props = {}) => h('button', { type: 'button', onclick, ...props }, text);
const frames = (n, draw) => { const go = () => { if (n.over) return; draw(); requestAnimationFrame(go); }; go(); };
const after = (n, clock, f) => { n.timer = setTimeout(() => !n.over && f(), Math.max(0, (clock - n.ctx.currentTime) * 1000)); };
// A button that starts something and, while it plays, stops it
function player(text, start, tools, props = {}) {
  let n = null, busy = false; const b = button(text, async () => {
    if (n) return quiet(); if (busy) return; busy = true;
    try { b.textContent = 'Getting ready'; n = await begin(() => { n = null; b.textContent = text; start.end?.(); }); if (n) { b.textContent = 'Stop'; await start(n); } else b.textContent = text; }
    catch (e) { quiet(); b.textContent = text; tools.say(`That sound could not play. ${e.message}`); } finally { busy = false; }
  }, props); return b;
}
const MAIN = { className: 'main' };
// Draws once the canvas has a size, and again whenever that changes. Returns a function that stops it.
const drawn = (canvas, draw) => { const seen = new ResizeObserver(draw); seen.observe(canvas); addEventListener('resize', draw); return () => { seen.disconnect(); removeEventListener('resize', draw); }; }; // 'resize' also comes when the colours change
const LOUD = 60; // bars drawn for each join
// The loudness of a song from one time to another, as bars around the middle
function strip(g, item, colour, from, to, x0, x1, H) {
  const { wave } = item.track, D = item.buffer?.duration ?? item.song.seconds, top = Math.max(.01, ...wave), step = Math.max(4, (x1 - x0) / LOUD); g.fillStyle = tint(colour);
  for (let x = x0; x < x1 - 1; x += step) { const s = from + (x - x0) / (x1 - x0) * (to - from), v = s < 0 || s > D ? 0 : wave[Math.min(wave.length - 1, Math.floor(s / D * wave.length))] / top, y = Math.max(2, v * (H - 16)); g.fillRect(x, (H - y) / 2, Math.max(2, step * .6), y); }
}
const from = (item, isOwn) => (isOwn ? `From your library: ${item.song.title}.` : 'Using simple practice sounds.');

function beats(box, tools) {
  let n, t0, beat, step, taps = [], need = 16; const lights = [0, 1, 2, 3].map(i => h('span', { className: 'beat' }, String(i + 1))), big = h('p', { className: 'reading' }, 'Ready'), source = h('p', { className: 'quiet' });
  const what = h('select', { ariaLabel: 'What to tap', onchange: () => { taps = []; big.textContent = 'Ready'; } }, h('option', { value: '1' }, 'Every beat'), h('option', { value: '4' }, 'Only the first beat of each bar'));
  const press = e => {
    if (e.type === 'keydown') { if (![' ', 'Enter'].includes(e.key)) return; e.preventDefault(); if (e.repeat) return; }
    if (!n || n.over) { big.textContent = 'Press Start first'; return; }
    const t = heard(n.ctx, e.timeStamp); if (t < t0 - .2) return; step = beat * what.value; need = what.value === '1' ? 16 : 6; const off = offBeat(t, t0, step) * 1000; taps.push(t); big.textContent = early(off); big.dataset.good = Math.abs(off) <= 60;
    if (taps.length < need) return; const r = scoreTaps(taps, t0, step); taps = []; quiet(); start.focus();
    big.textContent = `${Math.round(r.average)} ms away on average`; tools.say(r.good ? `Well done. ${need} taps, on average ${Math.round(r.average)} ms from the beat. Under 60 ms sounds together to most people.` : r.steady ? `Your taps were very even, but ${early(r.lean)} each time. That is often a delay in the headphones or speakers.` : `Your taps were ${Math.round(r.average)} ms away on average. Wait for the kick drum and tap with it, not after it.`, r.good);
    if (r.steady) tools.status.append(' ', button('Allow for this delay', () => { progress.delay = Math.max(-.5, Math.min(.5, progress.delay + r.lean / 1000)); tools.keep(); tools.say('Saved. Try again and it will be taken into account.'); })); if (r.good) tools.win();
  };
  const tap = h('button', { type: 'button', className: 'tap', onpointerdown: press, onkeydown: press }, 'Tap');
  const run = async m => { const song = shuffle(mine())[0]; let item, isOwn = !!song; try { item = song ? await own(song) : await simple('a'); } catch { item = await simple('a'); isOwn = false; } if (m.over) return; n = m; const p = lively(item.track); taps = []; beat = item.track.bar / 4; t0 = clip(n, item, p.a, p.bars, { loop: true }).t; source.textContent = `${from(item, isOwn)} ${item.track.bpm.toFixed(0)} beats a minute.`; big.textContent = 'Tap along'; tools.say('Listen for the kick drum and tap with it.'); tap.focus(); frames(n, () => { const k = Math.floor((heard(n.ctx) - t0) / beat); lights.forEach((l, i) => l.classList.toggle('on', k >= 0 && k % 4 === i)); }); };
  run.end = () => lights.forEach(l => l.classList.remove('on'));
  const start = player('Start', run, tools, MAIN); tools.acts.append(start, what); box.append(h('div', { className: 'beats', ariaHidden: 'true' }, lights), tap, big, source);
  if (progress.delay) box.append(h('p', { className: 'quiet' }, `Allowing for a delay of ${Math.round(progress.delay * 1000)} ms. `, button('Forget it', e => { progress.delay = 0; tools.keep(); e.target.parentElement.remove(); }, { className: 'text' })));
}

function speed(box, tools) {
  let n, a, b, src, item, posB, last, rate = 1, t0, since, moved, gain; const lanes = h('canvas', { className: 'lanes', role: 'img', ariaLabel: 'Beats of both loops. They line up when the speeds match.' }), read = h('p', { className: 'reading' }, 'Loop B: 0.0%'), source = h('p', { className: 'quiet' });
  const slide = h('input', { type: 'range', min: -10, max: 10, step: .1, value: 0, disabled: true, ariaLabel: 'Speed of loop B, in per cent', oninput: () => { step(); rate = 1 + slide.value / 100; src.playbackRate.setValueAtTime(b / 120 * rate, n.ctx.currentTime); moved = n.ctx.currentTime; show(); } });
  const step = () => { const t = Math.max(t0, n.ctx.currentTime); posB += (t - last) * b * rate / 60; last = t; };
  const show = () => { read.textContent = `Loop B: ${slide.value > 0 ? '+' : ''}${Number(slide.value).toFixed(1)}%`; slide.setAttribute('aria-valuetext', `${slide.value} per cent`); };
  const run = async m => {
    const song = shuffle(mine())[0]; let isOwn = !!song; try { item = song ? await own(song) : await simple('a'); } catch { item = await simple('a'); isOwn = false; } const kit = await drums(); if (m.over) return; n = m; a = item.track.bpm;
    const off = (3 + Math.random() * 4) * (Math.random() < .5 ? -1 : 1); b = a * (1 + off / 100); rate = 1; slide.value = 0; slide.disabled = false; since = null; moved = null; posB = 0;
    const p = lively(item.track), c = clip(n, item, p.a, p.bars, { loop: true }); c.gain.gain.value *= .7; t0 = last = c.t; src = n.ctx.createBufferSource(); src.buffer = kit; src.loop = true; src.loopStart = 0; src.loopEnd = 16; src.playbackRate.value = b / 120; gain = n.ctx.createGain(); gain.gain.value = .6; src.connect(gain).connect(n.ctx.destination); src.start(t0);
    source.textContent = `Loop A: ${isOwn ? item.song.title : 'a practice song'}. Loop B: drums.`; tools.say('Listen for the drums sliding away from loop A, then move the slider.'); show(); slide.focus();
    frames(n, () => {
      if (n.ctx.currentTime > t0) step(); const d = drift(a, b, rate), pa = Math.max(0, n.ctx.currentTime - t0) * a / 60; paint(pa, posB);
      if (d.locked) { since ??= n.ctx.currentTime; if (n.ctx.currentTime - since > 1.2 && slide.disabled === false) { slide.disabled = true; // line the beats up, now that the speeds agree
        const next = Math.ceil(pa + 1), when = t0 + next * 60 / a; src.stop(when); const s = n.ctx.createBufferSource(); s.buffer = kit; s.loop = true; s.loopEnd = 16; s.playbackRate.value = a / 120; s.connect(gain); s.start(when, next % 32 * .5); src = s; b = a; rate = 1; posB = pa; 
        tools.say(`Locked at ${slide.value > 0 ? '+' : ''}${slide.value}%. The speeds agree, so the beats now stay together. The app lined up the first beat for you, as a DJ does with a nudge.`, true); tools.win(); after(n, n.ctx.currentTime + 10, quiet); } }
      else { since = null; if (moved && n.ctx.currentTime - moved > .8) { moved = null; tools.say(`Loop B is ${d.off > 0 ? 'too fast' : 'too slow'}. It ${d.off > 0 ? 'gains' : 'loses'} about ${d.perMinute < 1 ? 'half a beat' : `${Math.round(d.perMinute)} ${Math.round(d.perMinute) === 1 ? 'beat' : 'beats'}`} every minute.`); } }
    });
  };
  run.end = () => { slide.disabled = true; };
  function paint(pa, pb) { const { g, w, h: H } = fit(lanes), gap = 90, mid = w * .3; [[pa, 0, 'A', 'now'], [pb, H / 2, 'B', 'next']].forEach(([p, y, name, colour]) => { g.fillStyle = tint(colour); for (let i = Math.max(0, Math.ceil(p - mid / gap)); i < p + (w - mid) / gap; i++) { const big = i % 4 === 0; g.globalAlpha = i < p ? .35 : 1; g.fillRect(mid + (i - p) * gap - (big ? 4 : 2), y + 6, big ? 8 : 4, H / 2 - 12); } g.globalAlpha = 1; g.font = `800 20px ${FONT}`; g.fillStyle = tint('ground'); g.fillRect(0, y, 40, H / 2); g.fillStyle = tint(colour); g.fillText(name, 18, y + H / 4 + 7); }); g.fillStyle = tint('text'); g.fillRect(mid - 1, 0, 2, H); }
  tools.acts.append(player('Start', run, tools, MAIN)); box.append(lanes, read, h('label', { className: 'slide' }, 'Speed of loop B', slide), source); return drawn(lanes, () => { if (!n || n.over) paint(0, .5); });
}

function keys(box, tools) {
  let pair, order, ready, over = false; const source = h('p', { className: 'quiet' });
  async function set() {
    order = shuffle(['fit', 'clash']); const all = pairs(), a = all.find(p => p.notes > .9 && all.some(q => q.a === p.a && q.notes < .65)), bad = a && all.filter(q => q.a === a.a).at(-1);
    if (a) try { const A = await own(a.a); pair = { own: true, a: A, exit: a.exit, fit: a, clash: bad, item: k => own(pair[k].b) }; return; } catch { /* use practice songs */ }
    const [A, fitting, clashing] = await Promise.all([simple('a'), simple('b'), simple('clash')]), exit = leave(A.track, 0); pair = { own: false, a: A, exit, fit: { cut: { bar: 8 } }, clash: { cut: { bar: 8 } }, item: async k => (k === 'fit' ? fitting : clashing) };
  }
  const listen = i => player(`Play join ${i + 1}`, async n => { await ready; const p = pair[order[i]], b = await pair.item(order[i]); if (n.over) return; const j = await join(n, pair.a, b, { exit: pair.exit, bar: p.cut.bar, style: 'fade', bars: 4, before: 2, after: 2 }); if (j) { tools.say(`Join ${i + 1} is playing. The overlap starts in ${Math.round(j.begin - n.ctx.currentTime)} seconds and lasts ${Math.round(j.land - j.begin)}.`); after(n, j.end, quiet); } }, tools);
  const why = k => async n => { // the notes the app hears where the songs overlap: first A, then B, then both
    const b = await pair.item(k); if (n.over) return; const p = threeNotes(pair.a.track, pair.exit - 4, pair.exit), q = threeNotes(b.track, Math.max(0, pair[k].cut.bar - 4), pair[k].cut.bar + 1), t = n.ctx.currentTime + .1;
    const play = (notes, when, shift = 0) => notes.forEach(m => { const o = n.ctx.createOscillator(), g = n.ctx.createGain(); o.type = 'triangle'; o.frequency.value = 261.63 * 2 ** ((m + shift) / 12); g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(.09, when + .03); g.gain.setValueAtTime(.09, when + 1.1); g.gain.linearRampToValueAtTime(0, when + 1.3); o.connect(g).connect(n.ctx.destination); o.start(when); o.stop(when + 1.4); });
    play(p, t); play(q, t + 1.5); play(p, t + 3); play(q, t + 3); const names = v => v.map(i => KEYS[i]).join(', '), bad = rub(p, q); tools.say(`Song A’s strongest notes: ${names(p)}. The next song’s: ${names(q)}. ${bad ? `${bad[0]} and ${bad[1]} are neighbours, so they rub against each other.` : 'None of them rub against each other.'} You hear A, then the next song, then both.`); after(n, t + 4.5, quiet);
  };
  const choose = i => { const right = order[i] === 'clash'; quiet(); tools.say(right ? `Yes, join ${i + 1} clashes. Now hear the notes on their own.` : `Not this time. Join ${2 - i} clashes. Hear the notes on their own, then play both joins again.`, right); if (right) tools.win(); cards.forEach((c, k) => { c.pick.disabled = true; c.box.classList.toggle('picked', k === i); }); tools.acts.replaceChildren(player('Why the clash sounds sour', why('clash'), tools), player('Why the other one fits', why('fit'), tools), button('Try again', () => { quiet(); round(); tools.say('The joins may have changed places.'); cards[0].listen.focus(); })); tools.acts.firstChild.focus(); };
  // Each join as a picture: the end of song A, the overlap, and the start of the next song
  const cards = [0, 1].map(i => { const picture = h('canvas', { ariaHidden: 'true' }), pick = button('This one clashes', () => ready.then(() => choose(i)), { ariaLabel: `Join ${i + 1} clashes` }), hear = listen(i); return { picture, pick, listen: hear, box: h('div', { className: 'card' }, h('h2', {}, `Join ${i + 1}`), picture, h('div', { className: 'acts' }, hear, pick)) }; });
  async function draw() { const p = pair, o = order; if (p) for (const [i, c] of cards.entries()) { const b = await p.item(o[i]), bar = p[o[i]].cut.bar; if (over || p !== pair || o !== order || !c.picture.clientWidth) return; const { g, w, h: H } = fit(c.picture), a = p.a.track; g.fillStyle = tint('zone'); g.fillRect(w / 3, 0, w / 3, H); strip(g, p.a, 'now', at(a, p.exit - 8), at(a, p.exit), 0, w * 2 / 3, H / 2 - 2); g.save(); g.translate(0, H / 2 + 2); strip(g, b, 'next', at(b.track, bar - 4), at(b.track, bar + 4), w / 3, w, H / 2 - 2); g.restore(); } }
  function round() { cards.forEach(c => { c.pick.disabled = false; c.box.classList.remove('picked'); }); tools.acts.replaceChildren(); source.textContent = 'Getting the sounds ready.'; ready = set().then(() => { draw().catch(() => {}); source.textContent = pair.own ? `From your library, starting with ${pair.a.song.title}.` : 'Using simple practice sounds.'; }); ready.catch(e => tools.say(e.message)); }
  round(); box.append(h('div', { className: 'pair' }, cards.map(c => c.box)), source); const stop = drawn(cards[0].picture, () => draw().catch(() => {})); return () => { over = true; stop(); };
}

function cut(box, tools) {
  let a, b, exit, bar = 0, shown = false, ready; const picture = h('canvas', { className: 'long', ariaHidden: 'true', onclick: e => { if (b) { bar = Math.round((e.offsetX / e.target.clientWidth * b.buffer.duration - b.track.start) / b.track.bar); slide.value = bar; move(); } } }), read = h('p', { className: 'reading' }, 'Getting ready'), source = h('p', { className: 'quiet' });
  const slide = h('input', { type: 'range', min: 0, max: 10, step: 1, disabled: true, ariaLabel: 'Bar where the next song comes in', oninput: () => { bar = +slide.value; move(); } });
  const move = () => { bar = Math.max(0, Math.min(bar, +slide.max)); shown = false; read.textContent = `Bar ${bar + 1}, ${time(at(b.track, bar))} into the song`; slide.setAttribute('aria-valuetext', read.textContent); draw(); };
  const draw = () => { // the whole song, with the part that follows the cut in a band
    if (!b || !picture.clientWidth) return; const { g, w, h: H } = fit(picture), X = k => at(b.track, k) / b.buffer.duration * w, marks = [...(shown ? b.track.S.filter(s => s.a && s.a !== bar).map(s => ({ bar: s.a, name: 'Part' })) : []), { bar, name: 'Your cut', on: true }];
    g.fillStyle = tint('zone'); g.fillRect(X(bar), 0, X(bar + 8) - X(bar), H); const n = b.track.wave.length, top = Math.max(.01, ...b.track.wave); g.fillStyle = tint('next'); b.track.wave.forEach((v, i) => { const y = Math.max(2, v / top * (H - 44)); g.fillRect(i * w / n, 24 + (H - 24 - y) / 2, Math.max(1, w / n * .65), y); });
    g.font = `700 14px ${FONT}`; for (const m of marks) { const x = X(m.bar), end = x > w - 80; g.fillStyle = tint('text'); g.fillRect(x - (m.on ? 2 : 1), m.on ? 0 : 24, m.on ? 4 : 2, H); g.textAlign = end ? 'right' : 'left'; if (m.on) g.fillText(m.name, x + (end ? -8 : 8), 16); }
  };
  ready = two().then(t => { ({ a, b, exit } = t); slide.max = b.track.n - 8; const starts = b.track.S.map(s => s.a); do bar = 4 + Math.floor(Math.random() * Math.min(28, b.track.n - 14)); while (starts.some(s => Math.abs(s - bar) < 2)); slide.value = bar; slide.disabled = false; source.textContent = t.own ? `From your library: ${a.song.title} into ${b.song.title}.` : 'Using simple practice sounds.'; move(); }).catch(e => tools.say(e.message));
  const listen = player('Listen to my cut', async n => { await ready; const j = await join(n, a, b, { exit, bar, style: 'cut', bars: 0, before: 2, after: 4 }); if (j) after(n, j.end, quiet); }, tools);
  const check = button('Check', async () => { await ready; const r = scoreCut(b.track, bar), list = cuts(a.track, exit, b.track), rank = list.findIndex(c => c.bar === bar); shown = true; draw(); if (r.off === null) return tools.say('The app hears no clear parts in this song. Tick simple practice sounds and try again.'); const label = r.label.toLowerCase();
    tools.say(r.good ? `Right on it. A new part starts at bar ${bar + 1}: ${label}.${rank === 0 ? ' It is also the app’s first choice.' : rank > 0 ? ` The app would put it at number ${rank + 1}. Its first choice is bar ${list[0].bar + 1}.` : ''}` : Math.abs(r.off) > 6 ? `This is the middle of a part. The nearest new part starts at bar ${r.bar + 1}: ${label}. Look for a jump in the picture.` : `${Math.abs(r.off)} ${Math.abs(r.off) === 1 ? 'bar' : 'bars'} ${r.off < 0 ? 'early' : 'late'}. The new part starts at bar ${r.bar + 1}: ${label}. Listen to both and compare.`, r.good); if (r.good) tools.win(); }, MAIN);
  const nudge = (text, by) => button(text, () => { if (b) { bar += by; move(); slide.value = bar; } }, { ariaLabel: `Move the cut one bar ${text.toLowerCase()}` });
  tools.acts.append(listen, check); box.append(picture, h('label', { className: 'slide' }, h('span', { className: 'sr' }, 'Where the next song comes in'), slide), h('div', { className: 'acts' }, nudge('Earlier', -1), nudge('Later', 1), read), source); return drawn(picture, draw);
}

function bass(box, tools) {
  let n, j, moves = [], over; const now = { a: 0, b: -30 }, count = h('p', { className: 'reading' }, 'Ready'), lights = [0, 1, 2, 3].map(i => h('span', { className: 'beat' }, String(i + 1))), source = h('p', { className: 'quiet' });
  const deck = k => { const s = h('input', { type: 'range', min: -30, max: 6, value: now[k], step: 1, ariaLabel: `Bass of song ${k.toUpperCase()}`, oninput: () => put(k, +s.value) }), b = button('', () => put(k, now[k] > -12 ? -30 : 0)); return { s, b, box: h('div', { className: `card ${k}` }, h('h2', {}, `Song ${k.toUpperCase()}`), b, h('label', { className: 'slide' }, 'Bass', s)) }; };
  const show = k => { decks[k].s.value = now[k]; decks[k].b.textContent = now[k] > -12 ? 'Turn bass off' : 'Turn bass on'; }, put = (k, v) => { now[k] = v; show(k); if (n && !n.over && j) { j.mix.set(k, 'low', v); if (!over) moves.push({ t: heard(n.ctx), knob: k, value: v }); } };
  const decks = { a: deck('a'), b: deck('b') }; show('a'); show('b');
  const run = async m => {
    const t = await two(); if (m.over) return; n = m; moves = []; over = false; j = null; Object.assign(now, { a: 0, b: -30 }); show('a'); show('b');
    const q = await join(n, t.a, t.b, { exit: t.exit, bar: t.cut.bar, style: 'hand', bars: 4, before: 2, after: 5 }); if (!q) return; j = q; j.mix.set('b', 'low', -30); j.mix.crossfade(.5); source.textContent = t.own ? `From your library: ${t.a.song.title} into ${t.b.song.title}.` : 'Using simple practice sounds.'; tools.say('Song B joins soon, without its bass. Get ready to swap at zero.'); decks.a.b.focus();
    frames(n, () => {
      const left = (j.land - heard(n.ctx)) / j.beat, k = Math.floor(-left); lights.forEach((l, i) => l.classList.toggle('on', (k % 4 + 4) % 4 === i)); const text = left > 16 ? `Song B joins in ${Math.ceil(left - 16)} beats` : left > 0 ? `Swap in ${Math.ceil(left)}` : left > -1 ? 'Swap now' : 'Swapped?'; if (!over && count.textContent !== text) count.textContent = text;
      if (!over && left < -6) { over = true; const r = scoreSwap(moves, j.land, j.beat); count.textContent = r.done ? `${Math.abs(Math.round(r.off * 1000))} ms ${r.off < 0 ? 'early' : 'late'}` : 'Not swapped'; tools.say(r.text + (r.good ? '' : ' Try again.'), r.good); if (r.good) tools.win(); after(n, j.end, quiet); }
    });
  };
  run.end = () => lights.forEach(l => l.classList.remove('on'));
  tools.acts.append(player('Start', run, tools, MAIN)); box.append(count, h('div', { className: 'beats', ariaHidden: 'true' }, lights), h('div', { className: 'pair' }, decks.a.box, decks.b.box), source);
}

function energy(box, tools) {
  let up = 1, list = [], checked = false; const say = h('p', { className: 'scene' }), rows = h('ol', { className: 'rows five' }), source = h('p', { className: 'quiet' });
  const event = () => ({ type: 'party', shape: up > 0 ? 'build' : 'down' }), plan = i => planned(event(), i / 4);
  async function deal() {
    goal(); source.textContent = 'Getting the sounds ready.';
    const all = mine().sort((p, q) => p.energy - q.energy), picks = all.length >= 5 ? [0, 1, 2, 3, 4].map(i => all[Math.round(i * (all.length - 1) / 4)]) : [], wide = picks.length && picks.every((s, i) => !i || s.energy - picks[i - 1].energy > .03);
    list = shuffle(wide ? picks.map(s => ({ title: s.title, energy: s.energy, load: () => own(s) })) : await Promise.all(['e1', 'e2', 'e3', 'e4', 'e5'].map(async k => { const i = await simple(k); return { title: i.song.title, energy: i.song.energy, load: async () => i }; }))); if (scoreOrder(list.map(x => x.energy), up).good) list.reverse();
    if (!wide) list.forEach((x, i) => { x.title = `Clip ${'ABCDE'[i]}`; }); source.textContent = wide ? 'From your library.' : 'Using simple practice sounds.'; checked = false; draw();
  }
  const swap = (i, d) => { [list[i], list[i + d]] = [list[i + d], list[i]]; checked = false; draw(); const li = rows.children[i + d]; (li.querySelector(`[data-d="${d}"]:not(:disabled)`) ?? li.querySelector('[data-d]:not(:disabled)')).focus(); };
  const goal = () => { say.textContent = up > 0 ? 'Order them for a night that builds up, calmest first.' : 'Order them to wind down, liveliest first.'; };
  function draw() {
    goal();
    rows.replaceChildren(...list.map((x, i) => h('li', {}, h('div', {}, h('div', { className: 't' }, `${i + 1}. ${x.title}`), checked && h('div', { className: 'level', role: 'img', ariaLabel: `Energy ${Math.round(x.energy * 100)} of 100. The app’s plan here is ${Math.round(plan(i) * 100)}.` }, h('span', { style: `width:${x.energy * 100}%` }), h('i', { style: `left:${plan(i) * 100}%` }))), h('div', { className: 'acts' }, player('Listen', async n => { const item = await x.load(); if (n.over) return; clip(n, item, lively(item.track).a, 4, { seconds: 7 }); after(n, n.ctx.currentTime + 7.3, quiet); }, tools), button('Up', () => swap(i, -1), { disabled: !i, 'data-d': -1, ariaLabel: `Move ${x.title} up` }), button('Down', () => swap(i, 1), { disabled: i === 4, 'data-d': 1, ariaLabel: `Move ${x.title} down` })))));
  }
  const check = button('Check my order', () => { if (!list.length) return; quiet(); const r = scoreOrder(list.map(x => x.energy), up); checked = true; draw(); const w = r.wrong[0];
    tools.say(r.good ? `That ${up > 0 ? 'builds' : 'winds down'} smoothly. The bars show each clip’s energy and the lines show the app’s plan for a house party.` : `${list[w].title} is ${up > 0 ? 'calmer' : 'livelier'} than ${list[w - 1].title}, so the energy ${up > 0 ? 'drops' : 'jumps'} there. Move one of them and check again.`, r.good); if (r.good) tools.win(); }, MAIN);
  const other = button('Try the other direction', () => { quiet(); up = -up; deal().catch(e => tools.say(e.message)); }); deal().catch(e => tools.say(e.message)); tools.acts.append(other, check); box.append(say, rows, source);
}

const SCENES = [
  { kind: 'losing', text: 'Three songs ago the floor was full. Now there are gaps in the middle, and small groups keep leaving for the bar.', why: 'A floor that keeps thinning over several songs is a clear sign.' },
  { kind: 'working', text: 'The song has gone quiet. People have stopped jumping, but they face you, hands half up, waiting.', why: 'They stopped because the song is holding its breath. They are waiting for the beat to return, so do not change anything yet.' },
  { kind: 'working', text: 'People at the edge have put their drinks down and are walking in. Friends are pulling each other onto the floor.', why: 'New people joining is one of the best signs there is.' },
  { kind: 'losing', text: 'Everyone is still on the floor, but arms are down, many are chatting, and phones are out.', why: 'They have not left yet, but they have stopped listening. Change something now, before they go.' },
];
function crowdLesson(box, tools) {
  let scenes = shuffle(SCENES), at = 0, right = 0; const text = h('p', { className: 'scene' }), feels = h('div', { className: 'acts feels' }), { acts } = tools, rows = h('ol', { className: 'rows' }), source = h('p', { className: 'quiet' });
  const play = (name, load) => player(name, async n => { const item = await load(); if (n.over) return; clip(n, item, lively(item.track).a, 4, { seconds: 8 }); after(n, n.ctx.currentTime + 8.3, quiet); }, tools);
  async function songs() {
    const all = mine(); if (all.length >= 5 && all.some(s => s.genres?.length)) return { own: true, songs: all, start: shuffle(all)[0], load: s => own(s) };
    const items = (await Promise.all(['a', 'b', 'e3', 'e4', 'e5'].map(simple))).map((i, k) => (k === 1 ? { ...i, song: { ...i.song, genres: ['Funk'] } } : i)); return { own: false, songs: items.map(i => i.song), start: items[3].song, load: async s => items.find(i => i.song === s) };
  }
  async function round() {
    const s = scenes[at % scenes.length]; rows.replaceChildren(); text.textContent = s.text; acts.replaceChildren(); feels.replaceChildren(); const m = await songs().catch(e => { tools.say(e.message); }); if (!m) return; source.textContent = m.own ? 'Songs from your library.' : 'Using simple practice sounds.';
    const feel = kind => { const ok = kind === s.kind; if (ok) right++; tools.say(`${ok ? 'Yes.' : 'Look again.'} ${s.why} Now choose the next song.`, ok); feels.replaceChildren(); next(s, m, ok); rows.querySelector('button')?.focus({ preventScroll: true }); };
    acts.replaceChildren(play('Hear the song that is playing', () => m.load(m.start))); feels.replaceChildren(button('It is working', () => feel('working')), button('Losing them', () => feel('losing')));
  }
  // The choices are ranked by the same code as the Booth, with the same tap
  function next(s, m, first) {
    const start = m.start, turn = 1, list = rank(m.songs, { song: start, track: start.track, exit: leave(start.track, 0), through: .5, goal: 'plan', played: [start] }, { ...(m.own ? my.event : { type: 'party', shape: 'steady', age: 'mixed', genres: [] }), crowd: [{ kind: s.kind, song: start, turn }] }, { ...my.prefs, tempo: '12' });
    if (list.length < 2) { rows.replaceChildren(h('li', {}, 'Your library has too few songs that fit here. Tick simple practice sounds to try this part.')); return; }
    const best = list[0], options = shuffle([...new Set([best, list[list.length >> 1], list.at(-1)])]);
    rows.replaceChildren(...options.map(p => h('li', {}, h('div', {}, h('div', { className: 't' }, p.song.title), h('div', { className: 'quiet' }, `${p.song.genres[0] ?? 'Genre not known'}, ${p.song.track.bpm.toFixed(0)} BPM, energy ${Math.round(p.song.energy * 100)} of 100`)), h('div', { className: 'acts' }, play('Listen', () => m.load(p.song)), button('Play next', () => {
      quiet(); const ok = p === best, r = best.reasons.slice(0, 3).join(', '); at++; const last = at % scenes.length === 0; tools.say(`${ok ? 'The app agrees.' : `The app would play ${best.song.title} first.`} Its reasons: ${r}.${last ? ` You read ${right} of ${scenes.length} moments correctly.` : ''}`, ok);
      if (last) { if (right >= 3) tools.win(); right = 0; scenes = shuffle(SCENES); } rows.querySelectorAll('button').forEach(b => { b.disabled = true; }); acts.replaceChildren(button(last ? 'Start again' : 'Next moment', () => { quiet(); tools.say('Read what is happening, then say how the crowd feels.'); round(); }, MAIN)); acts.firstChild.focus();
    }, { ariaLabel: `Play ${p.song.title} next` })))));
  }
  round(); box.append(text, feels, rows, source);
}

export const EXERCISES = { beats, speed, keys, cut, bass, energy, crowd: crowdLesson };
