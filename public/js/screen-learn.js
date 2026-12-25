// The Learn screen: seven short lessons and a practice mix, all played by the same engine as the Booth.
import { EXERCISES } from './exercises.js';
import { ask, carryOn, heldSet, listeners, progress, quiet } from './lesson-sound.js';
import { LESSONS } from './lessons.js';
import { practice } from './practice.js';
import { music, screens, view } from './state.js';
import * as store from './store.js';
import { $, h, say as announce } from './ui.js';

const MIX = { id: 'mix', title: 'Practice mix', text: ['Put it all together. Mix one song into the next with the crossfader and the EQ.', 'Afterwards you see how your timing, bass and loudness compare with the app’s version, and you can hear both.'], task: 'Start with song B’s bass down. Move the crossfader to B during the blend, and swap the bass on the way.' };
const ALL = [...LESSONS, MIX], root = $('learn'), keep = () => store.put('settings', { done: progress.done, delay: progress.delay, simple: progress.simple }, 'learn').catch(() => {});
let current = null, clean = null;
const list = h('ol', { className: 'lessons' }), article = h('article', {}), held = h('div', { className: 'empty', hidden: true }, h('p', {}, 'Your set is paused while you practise.'), h('div', { className: 'acts' }, h('button', { onclick: async () => { await carryOn(); view('booth'); } }, 'Carry on with the set')));
const plain = h('input', { type: 'checkbox', onchange: () => { progress.simple = plain.checked; keep(); open(current, false); } }), mode = h('label', { className: 'check' }, plain, 'Use simple practice sounds instead of my songs');
root.append(h('h1', {}, 'Learn to mix'), h('p', { className: 'quiet intro' }, 'Seven short lessons, then a mix of your own. Each one takes a few minutes and uses real sound, so turn your volume up a little.'), held, h('div', { className: 'learn' }, h('nav', { ariaLabel: 'Lessons' }, list, mode), article));

function menu() {
  const next = ALL.find(l => !progress.done[l.id])?.id;
  list.replaceChildren(...ALL.map((l, i) => h('li', {}, h('button', { onclick: () => open(l.id), ...(l.id === current ? { 'aria-current': 'true' } : {}) }, h('span', {}, `${i + 1}. ${l.title}`), h('span', { className: 'state' }, progress.done[l.id] ? 'Done' : l.id === next ? 'Next' : '')))));
  plain.checked = progress.simple; mode.hidden = !music.songs.length;
}
function open(id, focus = true) {
  quiet(); clean?.(); clean = null; current = ALL.some(l => l.id === id) ? id : ALL[0].id; const i = ALL.findIndex(l => l.id === current), l = ALL[i], box = h('div', { className: 'exercise' }), status = h('p', { className: 'result', role: 'status' }), choice = h('div', { className: 'empty', hidden: true }), heading = h('h2', { tabIndex: -1 }, l.title), next = ALL[i + 1];
  const more = h('button', { onclick: () => open(next?.id ?? ALL[0].id) }, next ? `Next: ${next.title.toLowerCase()}` : 'Back to the first lesson');
  const tools = { status, keep, say: (text, good) => { status.textContent = text; good === undefined ? delete status.dataset.good : status.dataset.good = good; }, win: () => { progress.done[l.id] ??= Date.now(); keep(); more.className = 'solid'; menu(); } };
  // Asks before a lesson may pause the set. Resolves to true only when the learner agrees.
  ask((text, choices) => new Promise(ok => { const end = v => { choice.hidden = true; choice.replaceChildren(); ok(v); }; choice.replaceChildren(h('p', {}, text), h('div', { className: 'acts' }, choices ? [h('button', { className: 'solid', onclick: () => end(true) }, 'Pause the set and practise'), h('button', { onclick: () => end(false) }, 'Keep playing')] : h('button', { onclick: () => end(false) }, 'OK'))); choice.hidden = false; choice.querySelector('button').focus(); }));
  article.replaceChildren(heading, ...l.text.map(t => h('p', {}, t)), h('p', { className: 'ask' }, l.task), choice, box, status, h('div', { className: 'acts onward' }, more)); if (progress.done[l.id]) more.className = 'solid';
  clean = (l === MIX ? practice : EXERCISES[l.id])(box, tools); menu(); if (focus) { heading.focus({ preventScroll: true }); if (article.getBoundingClientRect().top < 0 || innerWidth < 901) article.scrollIntoView({ block: 'start' }); }
}
listeners.add(() => { held.hidden = !heldSet(); });
// Leaving the screen stops the lesson's sound
new MutationObserver(() => { if (root.hidden) quiet(); }).observe(root, { attributes: true, attributeFilter: ['hidden'] });
const saved = store.get('settings', 'learn').then(s => { if (s) { Object.assign(progress, s); } }).catch(() => announce('This browser is not saving data, so your lesson progress will be lost when you close the page.'));
screens.learn = async () => { const asked = screens.learn.lesson; delete screens.learn.lesson; await saved; if (root.hidden) return; held.hidden = !heldSet(); open(asked ?? current ?? ALL.find(l => !progress.done[l.id])?.id ?? ALL[0].id, !!asked); };
