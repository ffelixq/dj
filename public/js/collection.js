// The DJ's library: adds songs, studies them once, looks after their copies and gets their sound back.
import { SR } from './analyse.js';
import { best, copiesOf, copyOf, Index, merge, playing, remember, setApart, setTogether, split, studied, use } from './copies.js';
import { ownFile, place, platform } from './library.js';
import { Playlists } from './playlists.js';
import * as store from './store.js';
import { kind, readTags } from './tags.js';
import { analyse } from './worker-pool.js';

const hex = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].slice(0, 12).map(v => v.toString(16).padStart(2, '0')).join('');
const problem = async r => { try { return (await r.json()).error; } catch { return `The server answered ${r.status}.`; } };
const LARGEST = 250e6;

export class Collection extends EventTarget {
  songs = []; line = Promise.resolve(); waiting = 0; done = 0;
  version = 0; // goes up whenever a song or playlist changes, so the screen knows when to draw again
  apart = new Set(); failed = new Set();
  lists = new Playlists(async all => { await store.put('settings', all, 'playlists'); this.tell(); this.dispatchEvent(new Event('kept')); });
  fetchOwn = null; dropOwn = async () => {}; // set by online.js, which keeps own files online
  inUse = () => false; paid = () => false; // set by state.js
  async open() {
    this.songs = await store.all('songs'); this.lists.all = await store.get('settings', 'playlists') ?? []; this.apart = new Set(await store.get('settings', 'apart') ?? []); this.version++;
  }
  tell(note) { if (!note) this.version++; this.dispatchEvent(new CustomEvent('change', { detail: note })); }

  // Every platform at once: { songs, problems: platforms that did not answer }
  async lookup(q, { tag = false, paid = false } = {}) {
    const r = await fetch('/api/search?' + new URLSearchParams({ q, tag: tag ? 1 : 0, paid: paid ? 1 : 0 })); if (!r.ok) throw new Error(await problem(r)); return r.json();
  }
  async search(q, options) { return (await this.lookup(q, options)).songs; }
  async sources() { const r = await fetch('/api/sources'); if (!r.ok) throw new Error(await problem(r)); return (await r.json()).sources; }

  // Songs are studied one at a time. Resolves to the song, or to null when it was skipped.
  queue(name, job) {
    this.waiting++;
    const run = this.line.then(async () => { this.tell(`Studying ${name}${this.waiting > 1 ? `, ${this.waiting - 1} more to go` : ''}`); try { return await job(); } finally { this.waiting--; } });
    this.line = run.catch(() => {}); return run;
  }
  get index() { if (this.made !== this.version || this.madeFrom !== this.songs) { this.at = new Index(this.songs, this.apart); this.made = this.version; this.madeFrom = this.songs; } return this.at; }
  twin(song) { return this.index.twin(song); }
  maybe(song) { return this.index.maybe(song); }
  freeId(id) { let n = 1, free = id; while (this.songs.some(s => s.id === free)) free = `${id}~${++n}`; return free; }

  addFile(file) {
    return this.queue(file.name, async () => {
      if (file.size > LARGEST) throw new Error('It is larger than 250 MB.');
      const bytes = await file.arrayBuffer(), id = 'own:' + await hex(bytes), known = this.index.ids.get(id), saveFile = () => store.put('files', new Blob([file], { type: file.type }), id);
      if (known) { if (!await store.get('files', id)) { await saveFile(); this.failed.delete(id); this.tell(`${known.title}: its missing file is back.`); return known; } return this.skip(known, known); }
      const type = kind(new Uint8Array(bytes.slice(0, 64)), file.name), info = readTags(new Uint8Array(bytes), file.name), { data, seconds } = await this.listen(bytes, type);
      const song = { id, key: id, source: 'own', ...info, seconds, licence: ownFile }, twin = this.twin(song);
      if (!twin) return this.finish({ ...song, id: this.freeId(id) }, data, saveFile);
      if (copiesOf(twin).some(c => c.source === 'own')) return this.skip(song, twin);
      const was = platform(twin), study = await analyse(data, 1);
      if (!Number.isFinite(study.track.bpm)) throw new Error('No beat was found.');
      await saveFile(); remember(twin, [{ ...copyOf(song, id), ...study }]);
      const swap = !this.inUse(twin); if (swap) this.switch(twin, id);
      await this.save(twin); this.tell(`${twin.title}: ${swap ? `your own file now plays instead of the ${was} copy.` : 'your own file was added as another copy.'}`); return twin;
    });
  }
  // `found` comes from search and may list copies on several platforms
  addFound(found) {
    const song = { ...found, key: found.id, source: found.source ?? found.id.split(':')[0], isrc: null }, copies = (found.copies ?? [song]).map(c => copyOf(c));
    const known = twin => { const added = remember(twin, copies); if (added) this.save(twin).then(() => this.improve(twin)).catch(() => {}); return this.skip(song, twin, added); };
    const twin = this.twin(song); if (twin) return Promise.resolve(known(twin));
    return this.queue(song.title, async () => {
      const again = this.twin(song); if (again) return known(again);
      song.copies = copies.some(c => c.id === song.key) ? copies : [copyOf(song), ...copies];
      // Start with the chosen copy, then try the others
      let first; for (const c of [...song.copies].sort((a, b) => (b.id === song.key) - (a.id === song.key))) {
        if (this.paid() && c.licence.commercial === false) continue;
        try { const { data, seconds } = await this.listen(await this.bytes(c)); return await this.finish({ ...song, ...copyOf(c), title: song.title, artist: song.artist, by: c.artist, genres: song.genres, year: song.year ?? null, page: c.page ?? null, key: c.id, id: this.freeId(found.id), seconds }, data); } catch (e) { first ??= e; }
      }
      throw first ?? new Error('Its licence does not allow paid events.');
    });
  }
  skip(song, twin, added) { this.tell(`${song.title} is already in your library${twin.source === 'own' ? ' as your own file' : ''}.${added ? ' The copy you found was noted as another copy of it.' : ''}`); return null; }

  async listen(bytes, type = '') {
    let b; try { b = await new OfflineAudioContext(1, 1, SR).decodeAudioData(bytes); } catch { throw new Error(unreadable(type)); }
    if (b.duration < 60) throw new Error('It is shorter than 1 minute.'); if (b.duration > 900) throw new Error('It is longer than 15 minutes.');
    const data = b.getChannelData(0).slice(); if (b.numberOfChannels > 1) { const r = b.getChannelData(1); for (let i = 0; i < data.length; i++) data[i] = (data[i] + r[i]) / 2; }
    return { data, seconds: b.duration };
  }
  async finish(song, data, before) {
    const r = await analyse(data, song.scale ?? 1); Object.assign(song, r, { added: song.added ?? Date.now(), updated: Date.now() });
    if (!Number.isFinite(song.track.bpm)) throw new Error('No beat was found.');
    await before?.(); await store.put('songs', song); this.songs = [...this.songs.filter(s => s.id !== song.id), song]; this.tell(); return song;
  }

  // The sound of one copy
  async bytes(copy) {
    if (copy.source === 'own') { const f = await store.get('files', copy.id); if (f) return f.arrayBuffer(); if (this.fetchOwn) return this.fetchOwn(copy.id); throw new Error('The saved file is missing. Add it again.'); }
    let r; try { r = await fetch('/api/audio/' + copy.id); } catch { throw new Error('The internet connection failed.'); } if (!r.ok) throw new Error(await problem(r)); return r.arrayBuffer();
  }
  // The sound of a song. If its copy does not load, the next one takes over: it is studied, because its timing can differ.
  async sound(song) {
    const now = playing(song), copies = copiesOf(song); let first;
    try { const b = await this.bytes(copies.find(c => c.id === now) ?? song); this.failed.delete(now); return b; } catch (e) { first = e; this.failed.add(now); }
    const was = place(song), others = new Set(copies.filter(c => c.id !== now).map(c => c.id));
    while (others.size) {
      const id = best({ ...song, copies: copies.filter(c => others.has(c.id)) }, { paid: this.paid(), skip: new Set([now]) }); if (!id) break; others.delete(id);
      try { const b = await this.bytes(copies.find(c => c.id === id)); await this.study(song, id, b.slice(0)); use(song, id); this.failed.delete(id); await this.save(song); this.tell(`${song.title}: the copy from ${was} did not load, so the one from ${place(song)} is used.`); return b; }
      catch { this.failed.add(id); }
    }
    throw first;
  }
  async study(song, id, bytes) {
    if (studied(song, id)) return; const copy = copiesOf(song).find(c => c.id === id), { data, seconds } = await this.listen(bytes ?? await this.bytes(copy)), r = await analyse(data, copy.scale ?? 1);
    if (!Number.isFinite(r.track.bpm)) throw new Error('No beat was found.'); song.copies = copiesOf(song).map(c => (c.id === id ? { ...c, ...r, seconds } : c));
  }
  switch(song, id) { if (id !== playing(song)) { use(song, id); this.dispatchEvent(new CustomEvent('copy', { detail: song.id })); } }
  // Plays the best copy, unless the song is on a deck right now
  async improve(song) {
    const id = best(song, { paid: this.paid(), skip: this.failed }); if (!id || id === playing(song) || this.inUse(song)) return;
    if (!studied(song, id)) await this.queue(song.title, () => this.study(song, id)); if (!this.inUse(song) && this.songs.includes(song)) { this.switch(song, id); await this.save(song); }
  }
  // The DJ picked a copy
  async pick(song, id) { if (this.inUse(song)) throw new Error(`${song.title} is on a deck. Change its copy after it has played.`); if (!studied(song, id)) await this.queue(song.title, () => this.study(song, id)); this.failed.delete(id); this.switch(song, id); await this.save(song); }

  async join(song, other) {
    if (this.inUse(other)) { if (this.inUse(song)) throw new Error('Both songs are on the decks. Merge them after the set.'); [song, other] = [other, song]; }
    setTogether(this.apart, song, other); merge(song, other); song.updated = Date.now(); this.songs = this.songs.filter(s => s !== other);
    await store.put('songs', bare(song)); await store.remove('songs', other.id); await this.keepApart(); await this.lists.swap(other.id, song.id); this.tell();
    await this.improve(song).catch(() => {}); return song;
  }
  async different(a, b) { setApart(this.apart, a, b); await this.keepApart(); this.tell(); }
  async keepApart() { await store.put('settings', [...this.apart], 'apart'); this.dispatchEvent(new Event('kept')); }
  // Takes one copy out of a merged song again and remembers that they are different
  async divide(song, id) {
    if (this.inUse(song)) throw new Error(`${song.title} is on a deck. Split it after it has played.`);
    const rest = id === playing(song) ? best({ ...song, copies: copiesOf(song).filter(c => c.id !== id) }, { skip: this.failed }) ?? copiesOf(song).find(c => c.id !== id)?.id : null;
    for (const c of [id, rest]) if (c && !studied(song, c)) await this.queue(song.title, () => this.study(song, c));
    if (rest) this.switch(song, rest);
    const part = split(song, id, this.freeId(id)); setApart(this.apart, song, part); song.updated = part.updated = Date.now(); this.songs = [...this.songs, part];
    await store.put('songs', bare(song)); await store.put('songs', part); await this.keepApart(); this.tell(); return part;
  }

  // The songs an event may use: only its playlist if one is chosen, and copies that a paid event allows
  forEvent(event) {
    if (event.paid) for (const s of this.songs) if (s.licence?.commercial === false && s.copies?.length > 1 && !this.inUse(s)) { const id = best(s, { paid: true, skip: this.failed }); if (id && studied(s, id)) { this.switch(s, id); store.put('songs', bare(s)).catch(() => {}); } }
    const list = event.playlist && this.lists.get(event.playlist); if (!list) return this.songs;
    const ids = new Set(list.songs), some = this.songs.filter(s => ids.has(s.id)); return some.length ? some : this.songs;
  }
  // The beat was read at the wrong speed: study it again at half or double
  rescale(song, by) { return this.queue(song.title, async () => { const { data } = await this.listen(await this.sound(song)); const now = await this.finish({ ...song, scale: (song.scale ?? 1) / by }, data); this.dispatchEvent(new CustomEvent('copy', { detail: song.id })); return now; }); }
  async edit(song, { title, artist, genres }) { song.copies = copiesOf(song); song.by ??= song.copies.find(c => c.id === playing(song))?.artist; Object.assign(song, { title, artist, genres }); await this.save(song); }
  async save(song) { song.updated = Date.now(); await store.put('songs', bare(song)); this.tell(); }
  async remove(song) {
    this.songs = this.songs.filter(s => s.id !== song.id); const used = new Set(this.songs.flatMap(s => copiesOf(s).map(c => c.id)));
    await store.remove('songs', song.id); for (const c of copiesOf(song)) if (c.source === 'own' && !used.has(c.id)) { await store.remove('files', c.id); await this.dropOwn(c.id); }
    await this.lists.swap(song.id); this.tell();
  }

  // How much space the saved songs use, and whether the browser promised to keep them
  async space() { const s = navigator.storage; if (!s?.estimate) return null; const [{ usage, quota }, kept] = await Promise.all([s.estimate(), s.persisted?.() ?? false]); return { usage, quota, kept }; }
  async keepStorage() { return await navigator.storage?.persist?.() ?? false; }
}
const bare = ({ broken, ...keep }) => keep;
function unreadable(type) {
  if (type === 'locked') return 'It is copy-protected, so it cannot be opened here. Use a version without protection.';
  if (type === 'not sound') return 'It is not a sound file.';
  return type ? `This browser cannot open this ${type} file. It may be damaged, or this browser may not support ${type}. Try an MP3 version.` : 'This browser cannot open this sound file. Try an MP3 version.';
}
