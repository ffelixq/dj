// The Learn screen: seven short lessons and a practice mix, all played by the same engine as the Booth.
import { EXERCISES } from './exercises.js';
import { ask, carryOn, heldSet, listeners, progress, quiet } from './lesson-sound.js';
import { LESSONS } from './lessons.js';
import { practice } from './practice.js';
import { music, screens, view } from './state.js';
import * as store from './store.js';
import { $, h, say as announce } from './ui.js';

const MIX = { id: 'mix', title: 'Practice mix', about: 'Put it all together', text: ['Mix one song into the next with the crossfader and the EQ.', 'Afterwards you see how your timing, bass and loudness compare with the app’s version, and you can hear both.'], ask: 'Can you mix one song into the next?', task: 'Start with song B’s bass down. Move the crossfader to B during the blend, and swap the bass on the way.' };
const ALL = [...LESSONS, MIX], root = $('learn'), keep = () => store.put('settings', { done: progress.done, delay: progress.delay, simple: progress.simple }, 'learn').catch(() => {});
let current = null, clean = null;
const article = h('article', { className: 'up' }), list = h('ol', { className: 'lessons' }), held = h('div', { className: 'held', hidden: true }, h('p', {}, 'Your set is paused while you practise.'), h('button', { onclick: async () => { await carryOn(); view('booth'); } }, 'Carry on with the set'));
const plain = h('input', { type: 'checkbox', role: 'switch', onchange: () => { progress.simple = plain.checked; keep(); open(current, false); } }), mode = h('label', { className: 'switch' }, plain, 'Use simple practice sounds instead of my songs');
root.append(held, article, h('div', { className: 'low' }, h('div', { className: 'head' }, h('h2', {}, 'Seven short lessons and a practice mix'), mode), h('nav', { ariaLabel: 'Lessons' }, list)));

// The lesson on the screen, and what is done
function menu() {
  const next = ALL.find(l => !progress.done[l.id])?.id;
  list.replaceChildren(...ALL.map((l, i) => h('li', {}, h('button', { onclick: () => open(l.id), ...(l.id === current ? { className: 'chosen', 'aria-current': 'true' } : {}) }, h('span', {}, h('strong', {}, `${i + 1}. ${l.title}`), h('span', {}, l.about)), h('span', { className: 'state' }, progress.done[l.id] ? 'Done' : l.id === next && l.id !== current ? 'Next' : '')))));
  plain.checked = progress.simple; mode.hidden = !music.songs.length;
}
function open(id, focus = true) {
  quiet(); clean?.(); clean = null; current = ALL.some(l => l.id === id) ? id : ALL[0].id; const i = ALL.findIndex(l => l.id === current), l = ALL[i], next = ALL[i + 1];
  const heading = h('h1', { tabIndex: -1 }, l.title), box = h('div', { className: 'exercise' }), choice = h('div', { className: 'choice', hidden: true }), status = h('div', { className: 'say', role: 'status' }, l.task), acts = h('div', { className: 'acts' });
  const more = h('button', { className: 'onward', onclick: () => open(next?.id ?? ALL[0].id) }, next ? next === MIX ? 'Go to the practice mix' : 'Next lesson' : 'Back to the first lesson');
  // Once the learner has got it, moving on is the main thing to do
  const win = () => { progress.done[l.id] ??= Date.now(); keep(); for (const b of acts.querySelectorAll('.main')) b.classList.remove('main'); more.classList.add('main'); menu(); };
  const tools = { status, acts, keep, win, say: (text, good) => { status.textContent = text; good === undefined ? delete status.dataset.good : status.dataset.good = good; } };
  // Asks before a lesson may pause the set. Resolves to true only when the learner agrees.
  ask((text, choices) => new Promise(ok => { const end = v => { choice.hidden = true; choice.replaceChildren(); ok(v); }; choice.replaceChildren(h('p', {}, text), h('div', { className: 'acts' }, choices ? [h('button', { className: 'chosen', onclick: () => end(true) }, 'Pause the set and practise'), h('button', { onclick: () => end(false) }, 'Keep playing')] : h('button', { onclick: () => end(false) }, 'OK'))); choice.hidden = false; choice.querySelector('button').focus(); }));
  article.replaceChildren(h('div', { className: 'about' }, heading, h('p', { className: 'why' }, l.text.join(' ')), h('p', { className: 'ask' }, l.ask)), box, choice, h('div', { className: 'act' }, status, acts, more));
  clean = (l === MIX ? practice : EXERCISES[l.id])(box, tools); menu(); if (focus) { heading.focus({ preventScroll: true }); scrollTo(0, 0); }
}
listeners.add(() => { held.hidden = !heldSet(); });
// Leaving the screen stops the lesson's sound
new MutationObserver(() => { if (root.hidden) quiet(); }).observe(root, { attributes: true, attributeFilter: ['hidden'] });
const saved = store.get('settings', 'learn').then(s => { if (s) { Object.assign(progress, s); } }).catch(() => announce('This browser is not saving data, so your lesson progress will be lost when you close the page.'));
screens.learn = async () => { const asked = screens.learn.lesson; delete screens.learn.lesson; await saved; if (root.hidden) return; held.hidden = !heldSet(); open(asked ?? current ?? ALL.find(l => !progress.done[l.id])?.id ?? ALL[0].id, !!asked); };
