// What the whole app shares: the library, the set that is playing, and the DJ's event and preferences.
import { EVENTS } from './choose.js';
import { Collection } from './collection.js';
import { Crowd } from './crowd.js';
import { DJSet } from './set.js';
import * as store from './store.js';

export const my = {
  event: { type: 'party', age: 'mixed', genres: [...EVENTS.party.genres], avoid: [], shape: 'build', minutes: 60, paid: false, dare: 'balanced', clean: false },
  prefs: { style: 'auto', bars: '', play: 'medium', tempo: '8', learned: {}, sink: '' },
};
my.learn = { done: {}, delay: 0, simple: false }; // finished lessons and lesson settings
my.youtube = { songs: {}, gone: {}, pairs: {} }; // YouTube songs with their saved parts, and which ones the DJ mixed into each other
export const tube = () => my.prefs.source !== 'files'; // YouTube is the main music. The DJ's own files and Jamendo are the other source
export const music = new Collection();
export const crowd = new Crowd();
export const set = new DJSet({ songs: () => music.forEvent(my.event), sound: s => music.sound(s), event: () => ({ ...my.event, crowd: crowd.taps }), prefs: () => my.prefs });
music.paid = () => my.event.paid; music.inUse = s => [set.now?.item.song.id, set.next?.song.id, set.coming?.next.song.id].includes(s.id);
// Another copy of this song plays from now on, or its beat was studied again
music.addEventListener('copy', ({ detail: id }) => {
  set.cache.delete(id); const n = set.next, song = music.songs.find(s => s.id === id); if (n?.song.id !== id || set.busy || set.board || !song) return;
  set.clear(); set.suggest(); set.choose(song, { byApp: n.byApp });
});
globalThis.addEventListener?.('online', () => set.online());
export const keep = () => { store.put('settings', my.event, 'event'); store.put('settings', my.prefs, 'prefs'); if (set.now) set.suggest(); globalThis.dispatchEvent?.(new Event('saved')); globalThis.dispatchEvent?.(new Event('plan')); };
export async function open() { await music.open(); for (const k of ['event', 'prefs', 'learn', 'youtube']) Object.assign(my[k], await store.get('settings', k)); }

// Screens register themselves here, so they can open each other without importing each other
export const screens = {};
const YOUTUBE = ['music', 'booth']; // with YouTube these two are one screen, so the players stay in view while the DJ looks for the next song
export function view(name) {
  const shown = tube() && YOUTUBE.includes(name) ? 'youtube' : name;
  for (const v of Object.keys(screens)) { const e = document.getElementById(v); if (e.hidden !== (v !== shown)) e.hidden = v !== shown; const b = document.querySelector(`[data-view=${v}]`); v === name ? b?.setAttribute('aria-current', 'page') : b?.removeAttribute('aria-current'); }
  document.getElementById('opt').replaceChildren(); scrollTo(0, 0); screens[shown](name);
}
// Which music the Music and Mix screens show
export function source(name) { my.prefs.source = name; if (name === 'youtube' && set.state === 'playing') set.pause(); keep(); view('music'); }
