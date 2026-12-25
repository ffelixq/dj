// The details of one song on the Music screen: edit it, put it in playlists, look after its copies, fix its beat or remove it.
import { copiesOf, playing } from './copies.js';
import { place } from './library.js';
import { music, set } from './state.js';
import { credit, h, say, time } from './ui.js';

const act = (text, label, work, props = {}) => h('button', { type: 'button', ariaLabel: label, ...props, onclick: async e => { e.target.disabled = true; try { await work(); if (set.now) set.suggest(); } catch (x) { say(x.message); } finally { e.target.disabled = false; } } }, text);
const field = (text, name, value, more = {}) => h('label', {}, text, h('input', { type: 'text', name, value, maxLength: 200, ...more }));

export function panel(s, close) {
  const copies = copiesOf(s), own = copies.some(c => c.source === 'own'), beat = by => async () => { await music.rescale(s, by); say(`${s.title} is now ${music.songs.find(x => x.id === s.id).track.bpm.toFixed(0)} BPM.`); };
  const edit = h('form', { className: 'fields', onsubmit: async e => {
    e.preventDefault(); const f = e.target.elements, title = f.title.value.trim(); if (!title) return say('A song needs a title.');
    try { await music.edit(s, { title, artist: f.artist.value.trim(), genres: [...new Set(f.genres.value.split(',').map(g => g.trim()).filter(Boolean))].slice(0, 10) }); say(`Saved ${title}.`); if (set.now) set.suggest(); } catch (x) { say(x.message); }
  } }, field('Title', 'title', s.title), field('Artist', 'artist', s.artist), field('Genres, with commas between', 'genres', (s.genres ?? []).join(', ')), h('button', {}, 'Save'));
  return h('div', { className: 'panel', role: 'group', ariaLabel: `Edit ${s.title}`, onkeydown: e => { if (e.key === 'Escape') close(); } }, edit,
    music.lists.all.length > 0 && h('div', {}, h('h3', {}, 'Playlists'), h('div', { className: 'names' }, music.lists.all.map(p => h('label', { className: 'check' }, h('input', { type: 'checkbox', checked: p.songs.includes(s.id), onchange: async e => { try { await (e.target.checked ? music.lists.add(p.id, s.id) : music.lists.take(p.id, s.id)); } catch (x) { say(x.message); } } }), p.name)))),
    copies.length > 1 && h('div', {}, h('h3', {}, 'Copies of this song'), h('ol', { className: 'rows' }, copies.map(c => { const on = c.id === playing(s), name = `${c.title}, from ${place(c)}`; return h('li', {}, h('div', {}, h('div', { className: 't' }, name), h('div', { className: 'quiet' }, credit(c), c.seconds ? `, ${time(c.seconds)}` : '', on ? '. This copy plays.' : '')),
      h('div', { className: 'acts' }, !on && act('Use this copy', `Use the copy ${name}`, async () => { await music.pick(s, c.id); say(`${s.title} now plays from ${place(s)}.`); }), act('Split off', `Split off ${name}`, async () => { await music.divide(s, c.id); say('Split into two songs. They will stay separate.'); }))); }))),
    h('div', {}, h('h3', {}, 'Beat and library'), h('div', { className: 'acts' }, act('Beat is too fast, halve it', `Halve the beat of ${s.title}`, beat(.5)), act('Beat is too slow, double it', `Double the beat of ${s.title}`, beat(2)),
      act('Remove from library', `Remove ${s.title} from your library`, async () => { if (!own || confirm(`Remove ${s.title} and its saved file from this browser?`)) { await music.remove(s); say(`Removed ${s.title}.`); } }))));
}
