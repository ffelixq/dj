// The DJ's library: adds songs, studies them once, catches duplicates and gets their sound back.
import { SR } from './analyse.js';
import { compare, ownFile } from './library.js';
import * as store from './store.js';
import { readTags } from './tags.js';
import { analyse } from './worker-pool.js';

const hex = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].slice(0, 12).map(v => v.toString(16).padStart(2, '0')).join('');
const problem = async r => { try { return (await r.json()).error; } catch { return `The server answered ${r.status}.`; } };

export class Collection extends EventTarget {
  songs = []; line = Promise.resolve(); waiting = 0; done = 0;
  async open() { this.songs = await store.all('songs'); }
  tell(note) { this.dispatchEvent(new CustomEvent('change', { detail: note })); }
  async search(q, { tag = false, paid = false } = {}) {
    const r = await fetch('/api/search?' + new URLSearchParams({ q, tag: tag ? 1 : 0, paid: paid ? 1 : 0 })); if (!r.ok) throw new Error(await problem(r)); return (await r.json()).songs;
  }
  // Songs are studied one at a time. Resolves to the song, or to null when it was skipped.
  queue(name, job) {
    this.waiting++;
    const run = this.line.then(async () => { this.tell(`Studying ${name}${this.waiting > 1 ? `, ${this.waiting - 1} more to go` : ''}`); try { return await job(); } finally { this.waiting--; } });
    this.line = run.catch(() => {}); return run;
  }
  twin(song) { return this.songs.find(s => s.id === song.id || compare(s, song) === 'same'); }
  addFile(file) {
    return this.queue(file.name, async () => {
      const bytes = await file.arrayBuffer(), id = 'own:' + await hex(bytes), info = readTags(new Uint8Array(bytes), file.name), { data, seconds } = await this.listen(bytes);
      const song = { id, key: id, source: 'own', ...info, seconds, licence: ownFile }, twin = this.twin(song);
      if (twin?.source === 'own') return this.skip(song, twin);
      const saved = await this.finish(song, data, () => store.put('files', new Blob([file], { type: file.type }), id));
      if (twin) { await this.remove(twin); this.tell(`${song.title}: your own file replaced the Jamendo copy.`); }
      return saved;
    });
  }
  addFound(found) {
    const song = { ...found, key: found.id, source: 'jamendo', isrc: null }, twin = this.twin(song);
    if (twin) return Promise.resolve(this.skip(song, twin));
    return this.queue(song.title, async () => { const again = this.twin(song); if (again) return this.skip(song, again); const { data, seconds } = await this.listen(await this.sound(song)); return this.finish({ ...song, seconds }, data); });
  }
  skip(song, twin) { this.tell(`${song.title} is already in your library${twin.source === 'own' ? ' as your own file' : ''}.`); return null; }
  async listen(bytes) {
    let b; try { b = await new OfflineAudioContext(1, 1, SR).decodeAudioData(bytes); } catch { throw new Error('This browser cannot read that sound file.'); }
    if (b.duration < 60) throw new Error('It is shorter than 1 minute.'); if (b.duration > 900) throw new Error('It is longer than 15 minutes.');
    const data = b.getChannelData(0).slice(); if (b.numberOfChannels > 1) { const r = b.getChannelData(1); for (let i = 0; i < data.length; i++) data[i] = (data[i] + r[i]) / 2; }
    return { data, seconds: b.duration };
  }
  async finish(song, data, before) {
    const r = await analyse(data, song.scale ?? 1); Object.assign(song, r, { added: song.added ?? Date.now(), updated: Date.now() });
    if (!Number.isFinite(song.track.bpm)) throw new Error('No beat was found.');
    await before?.(); await store.put('songs', song); this.songs = [...this.songs.filter(s => s.id !== song.id), song]; this.tell(); return song;
  }
  async sound(song) {
    if (song.source === 'own') { const f = await store.get('files', song.id); if (!f) throw new Error('The saved file is missing. Add it again.'); return f.arrayBuffer(); }
    const r = await fetch('/api/audio/' + song.id); if (!r.ok) throw new Error(await problem(r)); return r.arrayBuffer();
  }
  // The beat was read at the wrong speed: study it again at half or double
  rescale(song, by) { return this.queue(song.title, async () => { const { data } = await this.listen(await this.sound(song)); return this.finish({ ...song, scale: (song.scale ?? 1) / by }, data); }); }
  async save(song) { song.updated = Date.now(); const { broken, ...keep } = song; await store.put('songs', keep); this.tell(); }
  async remove(song) { await store.remove('songs', song.id); if (song.source === 'own') await store.remove('files', song.id); this.songs = this.songs.filter(s => s.id !== song.id); this.tell(); }
  maybe(song) { return this.songs.find(s => s.id !== song.id && compare(s, song) === 'maybe'); }
}
