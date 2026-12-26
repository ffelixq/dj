// The DJ's playlists: { id, name, songs: [song ids in order], tube: true for a list of YouTube songs }. `keep` saves the whole list of playlists.
export class Playlists {
  all = [];
  constructor(keep = () => {}) { this.keep = keep; }
  get(id) { return this.all.find(p => p.id === id); }
  save() { return this.keep(this.all); }
  clean(name, id) {
    const n = String(name ?? '').trim().slice(0, 60); if (!n) throw new Error('Give the playlist a name first.');
    if (this.all.some(p => p.id !== id && p.name.toLowerCase() === n.toLowerCase())) throw new Error(`You already have a playlist called ${n}.`); return n;
  }
  async create(name, more = {}) { const p = { id: 'list:' + crypto.randomUUID(), name: this.clean(name), songs: [], ...more }; this.all.push(p); await this.save(); return p; }
  async rename(id, name) { this.get(id).name = this.clean(name, id); await this.save(); }
  async remove(id) { this.all = this.all.filter(p => p.id !== id); await this.save(); }
  async add(id, song) { const p = this.get(id); if (!p.songs.includes(song)) { p.songs.push(song); await this.save(); } }
  async take(id, song) { const p = this.get(id); p.songs = p.songs.filter(s => s !== song); await this.save(); }
  // Moves a song up (-1) or down (1)
  async move(id, song, by) { const { songs } = this.get(id), i = songs.indexOf(song), j = i + by; if (i < 0 || j < 0 || j >= songs.length) return; [songs[i], songs[j]] = [songs[j], songs[i]]; await this.save(); }
  // A song left the library, or was merged into another
  async swap(old, now = null) { let hit = false; for (const p of this.all) if (p.songs.includes(old)) { hit = true; p.songs = [...new Set(p.songs.map(s => (s === old ? now : s)).filter(Boolean))]; } if (hit) await this.save(); }
}
