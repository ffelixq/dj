// The saved YouTube songs: adding, changing and removing them, their names from YouTube, and their facts from the song databases.
import { crowd, music, my } from './state.js';
import * as store from './store.js';
import { nameOf, see } from './yt-pick.js';
import { clockTime, fresh, inOrder, links, merge, playlist, remove, stale } from './youtube.js';

const wait = ms => new Promise(ok => setTimeout(ok, ms)), HOLD = 29 * 864e5;
export const broken = new Map(); // songs that did not play here, and why
class Songs extends EventTarget {
  search = null; version = 0; looking = false; // search: whether the server has a Google key. looking: the facts of a song are being looked up
  tell(note = '') { this.version++; this.dispatchEvent(new CustomEvent('change', { detail: note })); }
  get(id) { return my.youtube.songs[id]; }
  get all() { if (this.seen !== this.version) { this.seen = this.version; this.list = Object.values(my.youtube.songs).map(see); } return this.list; }
  view(id) { const s = this.get(id); return s ? see(s) : null; }
  get lists() { return music.lists.all.filter(p => p.tube); }

  async keep(...songs) { const now = Date.now(); for (const s of songs) s.at = now; Object.assign(my.youtube, merge(my.youtube, { songs: {}, gone: {} })); this.tell(); await store.put('settings', my.youtube, 'youtube'); dispatchEvent(new Event('saved')); }
  // Changes one song. What the DJ sets by hand goes in `mine` and wins over the databases.
  set(id, change) { const s = this.get(id); if (!s) return; Object.assign(s, change); return this.keep(s); }
  mine(id, change) { const s = this.get(id); if (!s) return; s.mine = { ...s.mine, ...change }; for (const [k, v] of Object.entries(s.mine)) if (v === null) delete s.mine[k]; return this.keep(s); }
  async remove(id) { remove(my.youtube, id, Date.now()); for (const k of Object.keys(my.youtube.pairs ?? {})) if (k.split('>').includes(id)) delete my.youtube.pairs[k]; await music.lists.swap(id); await this.keep(); }

  // Asks YouTube for the name of a song. Returns '' when it is fine, a reason when it cannot play, and null when YouTube did not answer.
  async name(song) {
    const r = await fetch('/api/youtube/' + song.id).catch(() => null), d = await r?.json().catch(() => null);
    if (r?.ok) { Object.assign(song, { title: d.title, by: d.by, named: Date.now() }); broken.delete(song.id); return ''; } if (r && [403, 404].includes(r.status)) return d?.error ?? 'It cannot play here.'; return null;
  }
  put(v, more = {}) { // a song with its name already known, from search or a playlist
    const s = { ...fresh(v.id, 0, Date.now()), title: v.title, by: v.by, named: Date.now(), ...(v.seconds && { long: v.seconds, longAt: Date.now() }), ...more }; my.youtube.songs[v.id] = s; return s;
  }
  // Adds every link in a text. Resolves to { added: [ids], notes: [what went wrong or was there already] }, or null when there is no link.
  async add(text, tell = () => {}) {
    const found = links(text), from = playlist(text), added = [], notes = []; if (!found.length && !from) return null;
    if (from && (!found.length || this.search)) {
      if (!this.search) return { added, notes: ['Bringing in a whole playlist needs the free Google key. Until then, paste the links of its songs.'] };
      if (!found.length || confirm('This link is part of a playlist. Add all the songs in the playlist? Press Cancel to add only this song.')) return this.bring(from);
    }
    for (const { id, from } of found) {
      tell(`Adding ${found.length > 1 ? `song ${found.findIndex(f => f.id === id) + 1} of ${found.length}` : 'the song'}`); const have = this.get(id);
      if (have) { if (from && !have.parts.some(p => p.start === from)) { have.parts.push({ name: `From ${clockTime(from)}`, start: from, end: null }); await this.keep(have); } notes.push(`${have.title || 'That song'} is already saved.`); added.push(id); continue; }
      const song = fresh(id, from, Date.now()), why = await this.name(song); if (why) { notes.push(`That video was not added. ${why}`); continue; } my.youtube.songs[id] = song; await this.keep(song); added.push(id); if (found.length > 30) await wait(1100);
    }
    this.facts(); return { added, notes };
  }
  async ask(path) { let r; try { r = await fetch('/api/youtube/' + path); } catch { throw new Error('There is no connection.'); } const d = await r.json().catch(() => ({})); if (!r.ok) { if (d.key === false) this.search = false; throw new Error(d.error ?? 'YouTube did not answer.'); } return d; }
  // A whole YouTube playlist becomes a playlist here
  async bring(id) {
    const r = await this.ask('list?' + new URLSearchParams({ id })), fresh = r.songs.filter(v => !this.get(v.id)); if (!r.songs.length) return { added: [], notes: ['No song in that playlist can play here.'] };
    fresh.forEach((v, i) => { this.put(v).order += i; }); let name = r.name || 'YouTube playlist'; for (let n = 2; music.lists.all.some(p => p.name.toLowerCase() === name.toLowerCase()); n++) name = `${r.name || 'YouTube playlist'} ${n}`;
    await this.keep(...fresh.map(v => this.get(v.id))); const list = await music.lists.create(name, { tube: true }); list.songs = r.songs.map(v => v.id); await music.lists.save(); this.tell(); this.facts();
    return { added: fresh.map(v => v.id), list, notes: [`${r.songs.length} ${r.songs.length === 1 ? 'song is' : 'songs are'} in the playlist ${name}.`, r.blocked && `${r.blocked} cannot play outside YouTube.`, r.more && 'Only the first 200 were added.'].filter(Boolean) };
  }

  // Looks up speed, key, energy, genre and year, one song at a time. The databases are busy now and then, so a song is tried again later.
  async facts(only) {
    if (only) { const s = this.get(only); if (s) { delete s.facts; s.tries = 0; } } if (this.looking || !navigator.onLine) return; this.looking = true; let missed = 0;
    try {
      for (;;) {
        const s = inOrder(my.youtube).reverse().find(s => s.named && !s.facts && (s.tries ?? 0) < 6 && !this.skip.has(s.id)); if (!s) break;
        const { song, artist } = s.ask ?? nameOf(s.title, s.by), id = s.id; this.now = id; this.tell(); let r = null, d = null; if (song && artist) { r = await fetch('/api/facts?' + new URLSearchParams({ song, artist })).catch(() => null); d = await r?.json().catch(() => null); }
        const live = this.get(id); if (live) { if (!song || !artist || r?.ok && !d.later) { live.facts = { ...(d ?? { found: false }), at: Date.now() }; delete live.tries; await this.keep(live); } else { live.tries = (live.tries ?? 0) + 1; this.skip.add(id); missed++; } }
        await wait(1500);
      }
    } finally { this.looking = false; this.now = null; this.skip.clear(); this.tell(); }
    if (missed) setTimeout(() => this.facts(), 60000);
  }
  skip = new Set();

  // YouTube lets a site keep names and lengths for 30 days. Older ones are asked for again, or taken out.
  async renew() {
    const old = Object.values(my.youtube.songs).filter(s => stale(s, Date.now())), known = new Map();
    if (this.search && old.length) for (let i = 0; i < old.length; i += 50) for (const v of (await this.ask('names?ids=' + old.slice(i, i + 50).map(s => s.id)).catch(() => ({ songs: [] }))).songs) known.set(v.id, v);
    for (const { id } of old) { const s = { ...this.get(id) }, v = known.get(id); if (!s.id) continue; if (v) Object.assign(s, { title: v.title, by: v.by, named: Date.now() }); else { if (await this.name(s) !== '' && s.named) { s.title = s.by = ''; s.named = 0; } if (old.length > 30) await wait(1100); } if (this.get(id)) { Object.assign(this.get(id), { title: s.title, by: s.by, named: s.named }); await this.keep(this.get(id)); } }
    const late = Object.values(my.youtube.songs).filter(s => s.long && Date.now() - s.longAt > HOLD); for (const s of late) { delete s.long; delete s.longAt; } if (late.length) await this.keep(...late);
    let hit = false; for (const set of crowd.past) if (Date.now() - set.at > HOLD) for (const x of [...set.songs, ...set.taps.map(t => t.song)]) if (/youtube\.com/.test(x.page ?? '')) { const t = this.get(x.id)?.title || 'YouTube song'; if (x.title !== t) { x.title = t; hit = true; } } if (hit) crowd.tell();
  }
  async start() { if (this.begun) return; this.begun = true; this.search = await fetch('/api/sources').then(r => r.json()).then(d => !!d.youtube?.search, () => false); this.tell(); await this.renew(); this.facts(); }
}
export const songs = new Songs();
