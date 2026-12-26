// The details of one song on the Music screen: put it in playlists, edit it, look after its copies, fix its beat or remove it.
import { KEYS } from './analyse.js';
import { copiesOf, playing } from './copies.js';
import { place } from './library.js';
import { music, set } from './state.js';
import { credit, h, say, time } from './ui.js';

let tab = 'lists'; // the group that is open stays open for the next song
const keyed = (k, e) => { e.dataset.k = k; return e; };
const act = (text, label, work, props = {}) => keyed(label, h('button', { type: 'button', ariaLabel: label, ...props, onclick: async e => { e.target.disabled = true; try { await work(); if (set.now) set.suggest(); } catch (x) { say(x.message); } finally { e.target.disabled = false; } } }, text));
const field = (text, name, value, more = {}) => h('label', {}, text, h('input', { type: 'text', name, value, maxLength: 200, ...more }));

function lists(s) {
  return h('div', { className: 'inlists' }, music.lists.all.some(p => !p.tube) ? music.lists.all.filter(p => !p.tube).map(p => h('label', { className: 'check' }, keyed(`in ${p.id}`, h('input', { type: 'checkbox', checked: p.songs.includes(s.id), onchange: async e => { try { await (e.target.checked ? music.lists.add(p.id, s.id) : music.lists.take(p.id, s.id)); } catch (x) { say(x.message); } } })), p.name)) : h('p', { className: 'quiet' }, 'You have no playlists yet. Press New playlist above your songs to make one.'));
}
function details(s) {
  return h('form', { className: 'fields', onsubmit: async e => {
    e.preventDefault(); const f = e.target.elements, title = f.title.value.trim(); if (!title) return say('A song needs a title.');
    try { await music.edit(s, { title, artist: f.artist.value.trim(), genres: [...new Set(f.genres.value.split(',').map(g => g.trim()).filter(Boolean))].slice(0, 10) }); say(`Saved ${title}.`); if (set.now) set.suggest(); } catch (x) { say(x.message); }
  } }, field('Title', 'title', s.title), field('Artist', 'artist', s.artist), field('Genres, with commas between', 'genres', (s.genres ?? []).join(', ')), keyed('save', h('button', {}, 'Save')));
}
function copies(s) {
  return h('ol', { className: 'rows' }, copiesOf(s).map(c => { const on = c.id === playing(s), name = `${c.title}, from ${place(c)}`; return h('li', {}, h('div', {}, h('div', { className: 't' }, name), h('div', { className: 'quiet' }, credit(c), c.seconds ? `, ${time(c.seconds)}` : '', on ? '. This copy plays.' : '')),
    h('div', { className: 'acts' }, !on && act('Use this copy', `Use the copy ${name}`, async () => { await music.pick(s, c.id); say(`${s.title} now plays from ${place(s)}.`); }), act('Split off', `Split off ${name}`, async () => { await music.divide(s, c.id); say('Split into two songs. They will stay separate.'); }))); }));
}
function beat(s) {
  const turn = by => async () => { await music.rescale(s, by); say(`${s.title} is now ${music.songs.find(x => x.id === s.id).track.bpm.toFixed(0)} BPM.`); };
  return h('div', { className: 'acts' }, h('p', { className: 'quiet' }, `The app hears ${s.track.bpm.toFixed(0)} beats a minute. If that is twice or half of what you count, fix it here.`),
    act('Beat is too fast, halve it', `Halve the beat of ${s.title}`, turn(.5)), act('Beat is too slow, double it', `Double the beat of ${s.title}`, turn(2)));
}

export function panel(s, close) {
  const many = copiesOf(s).length, own = copiesOf(s).some(c => c.source === 'own');
  const groups = [['lists', 'Playlists', lists], ['details', 'Details', details], ...(many > 1 ? [['copies', `Copies, ${many}`, copies]] : []), ['beat', 'Beat', beat]], made = {}, body = h('div', {}), tabs = h('div', { className: 'tabs', role: 'group', ariaLabel: `Options for ${s.title}` });
  const show = id => { const g = groups.find(x => x[0] === id) ?? groups[0]; made[g[0]] ??= g[2](s); body.replaceChildren(made[g[0]]); for (const b of tabs.children) b.setAttribute('aria-pressed', b.dataset.k === `tab ${g[0]}`); };
  tabs.append(...groups.map(([id, name]) => keyed(`tab ${id}`, h('button', { type: 'button', onclick: () => { tab = id; show(id); } }, name)))); show(tab);
  const must = keyed('must', h('input', { type: 'checkbox', role: 'switch', checked: !!s.mustPlay, ariaLabel: `Must play ${s.title}`, onchange: async e => { s.mustPlay = e.target.checked; try { await music.save(s); if (set.now) set.suggest(); say(s.mustPlay ? `The app will suggest ${s.title} sooner.` : `${s.title} is no longer a must play.`); } catch (x) { say(x.message); } } }));
  return h('div', { className: 'more', role: 'group', ariaLabel: `More about ${s.title}`, onkeydown: e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } } },
    h('div', { className: 'head' }, h('p', { className: 'quiet' }, `Key: ${KEYS[s.track.key[0]]} ${s.track.key[1] ? 'minor' : 'major'}${s.genres?.length ? `. Genres: ${s.genres.join(', ')}` : ''}`), h('div', { className: 'acts' }, h('label', { className: 'switch' }, must, 'Must play'),
      act('Remove from library', `Remove ${s.title} from your library`, async () => { if (!own || confirm(`Remove ${s.title} and its saved file from all your devices? This also deletes the online copy.`)) { await music.remove(s); say(`Removed ${s.title}.`); } }, { className: 'text' }))),
    tabs, body);
}
