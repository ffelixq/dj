// Copies the library, event and preferences between devices that share an account. Sound files are never sent.
// Everything is saved in this browser first. A failed sync changes nothing here and is tried again later.

import { merge } from './youtube.js';
const LISTS = new Set(['wave', 'nov']), PARTS = new Set(['B', 'S']);
const round = (v, n = 3) => (typeof v === 'number' ? Number(v.toPrecision(n)) : Array.isArray(v) ? v.map(x => round(x, n)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'a' || k === 'z' ? x : round(x, n)])) : v);
const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

// A studied song is 40 to 90 KB. Three digits are plenty for the levels and notes, and squeezing leaves 6 to 14 KB. Beat times stay exact.
// A song may have several copies (own file, platforms), each with its own study.
export async function pack({ broken, track, ...song }) {
  const studies = [track, ...(song.copies ?? []).map(c => c.track)]; if (!studies.some(Boolean)) return JSON.stringify(song);
  const small = studies.map(t => t ? Object.fromEntries(Object.entries(t).map(([k, v]) => [k, LISTS.has(k) || PARTS.has(k) ? round(v) : v])) : null), b = await through(new TextEncoder().encode(JSON.stringify(small)), new CompressionStream('deflate-raw'));
  let s = ''; for (const c of b) s += String.fromCharCode(c); return JSON.stringify({ ...song, ...(song.copies && { copies: song.copies.map(({ track, ...c }) => c) }), z: btoa(s) });
}
export async function unpack(text) {
  const { z, ...song } = JSON.parse(text); if (!z) return song;
  const [track, ...rest] = JSON.parse(new TextDecoder().decode(await through(Uint8Array.from(atob(z), c => c.charCodeAt(0)), new DecompressionStream('deflate-raw'))));
  if (song.copies) song.copies = song.copies.map((c, i) => (rest[i] ? { ...c, track: rest[i] } : c)); return track ? { ...song, track } : song;
}
const copies = s => s.copies ?? [{ id: s.key ?? s.id, source: s.source }], hasOwn = s => copies(s).some(c => c.source === 'own'), onlyOwn = s => copies(s).every(c => c.source === 'own');

const ONE_DEVICE = { event: [], prefs: ['sink', 'sinkName', 'room', 'roomName', 'split'], learn: ['delay'], youtube: [] }; // the chosen outputs and the sound delay stay on their device
const MOST = { records: 25, size: 400e3, record: 120e3 };

export class Sync extends EventTarget {
  // store: the browser's storage. music: the library. my: { event, prefs }. api: asks the server.
  // personal: one person owns every device, so a removed song goes everywhere without asking.
  // online: tells whether a sound file is kept online, so its song can play here too.
  constructor({ store, music, my, api, now = Date.now, shown = () => {}, personal = false, online = () => false }) { super(); Object.assign(this, { store, music, my, api, now, shown, personal, online, user: null, status: 'off', note: '', away: [], parted: [], big: [] }); }
  set(status, note = '') { this.status = status; this.note = note; this.dispatchEvent(new Event('status')); }
  // The small things to sync, as text: event, preferences, and playlists and "these are different songs" marks where the library has them
  notes() {
    const out = {}; for (const k in ONE_DEVICE) { if (!this.my[k]) continue; const v = { ...this.my[k] }; for (const own of ONE_DEVICE[k]) delete v[own]; if (k === 'youtube') { for (const [id, s] of Object.entries(v.songs ?? {})) out['tube/' + id] = JSON.stringify(s); delete v.songs; } out['setting/' + k] = JSON.stringify(v); }
    if (this.music.apart) out['setting/apart'] = JSON.stringify([...this.music.apart].sort());
    for (const p of this.music.lists?.all ?? []) out['playlist/' + p.id] = JSON.stringify(p); return out;
  }
  async putNote(id, text) {
    const key = id.slice(id.indexOf('/') + 1), v = text && JSON.parse(text), { lists } = this.music;
    if (id.startsWith('tube/')) { const { songs, gone } = this.my.youtube; if (v) { songs[key] = v; delete gone[key]; } else delete songs[key]; await this.store.put('settings', this.my.youtube, 'youtube'); }
    else if (id.startsWith('playlist/')) { if (!lists) return; const at = lists.all.findIndex(p => p.id === key); if (at < 0) { if (v) lists.all.push(v); } else if (v) lists.all[at] = v; else lists.all.splice(at, 1); await this.store.put('settings', lists.all, 'playlists'); }
    else if (key === 'apart') { if (!this.music.apart) return; this.music.apart = new Set(v); await this.store.put('settings', v, key); }
    else { if (key === 'learn') v.done = { ...this.my.learn.done, ...v.done }; Object.assign(this.my[key], v); // a finished lesson stays finished
      await this.store.put('settings', this.my[key], key); }
    this.changed = true;
  }
  time(song) { return song.updated ?? song.added ?? 1; }

  // True when this browser last synced with somebody else's account
  async foreign(user) { const last = await this.store.get('settings', 'lastAccount'); return !!last && last !== user && this.music.songs.length > 0; }
  async start(user) {
    this.user = user; const st = await this.store.get('settings', 'sync');
    if (st?.user !== user) await this.store.put('settings', { user, seq: 0, sent: {}, gone: {}, away: {}, parted: {}, text: {}, time: {} }, 'sync');
    await this.store.put('settings', user, 'lastAccount'); return this.run();
  }
  // forget: a real sign-out. Without it (a session that ran out) changes keep being noted for later.
  async stop({ forget = false } = {}) { this.user = null; clearTimeout(this.timer); this.timer = null; if (forget) await this.alone(() => this.store.remove('settings', 'sync')); this.away = []; this.parted = []; this.set('off'); }
  soon(wait = 1500) { if (this.quiet) return; this.timer ??= setTimeout(() => { this.timer = null; this.run(); }, wait); }

  // One job at a time, also across tabs
  alone(job) { const go = () => (globalThis.navigator?.locks ? navigator.locks.request('dj-sync', job) : job()), run = (this.line ?? Promise.resolve()).then(go); this.line = run.catch(() => {}); return run; }
  run() {
    if (this.running) { this.again = true; return this.running; }
    this.running = (async () => { do { this.again = false; await this.alone(() => this.once()); } while (this.again && this.status === 'done'); })().finally(() => { this.running = null; }); return this.running;
  }
  async once() {
    const st = await this.store.get('settings', 'sync'); if (!st) return; if (!st.tube) { st.tube = 1; st.seq = 0; } /* an older version of the app skipped YouTube songs, so look at everything once more */ const signedIn = this.user && this.user === st.user;
    try {
      await this.notice(st); await this.save(st); if (!signedIn) return;
      this.set('busy', 'Syncing'); await this.pull(st); await this.push(st); this.last = this.now(); this.set('done');
    } catch (e) {
      this.set(e.signin ? 'signin' : e.offline ? 'offline' : 'failed', e.message);
    } finally { this.away = Object.entries(st.away).map(([id, v]) => ({ id: id.slice(5), ...v.about })); this.parted = Object.keys(st.parted).map(id => this.music.songs.find(s => 'song/' + s.id === id)).filter(Boolean); this.dispatchEvent(new Event('status')); }
  }
  save(st) { return this.store.put('settings', st, 'sync'); }
  here(id) { return this.music.songs.find(s => 'song/' + s.id === id); }

  // Works out what changed in this browser since the last look
  async notice(st) {
    // Another tab may have saved newer playlists or settings, and an old view of them must not count as a change
    for (const k in ONE_DEVICE) if (this.my[k]) { const v = await this.store.get('settings', k); Object.assign(this.my[k], k === 'youtube' && v ? merge(this.my[k], v) : v); } // YouTube songs song by song, because one may be changing right now
    if (this.music.lists) this.music.lists.all = await this.store.get('settings', 'playlists') ?? this.music.lists.all;
    if (this.music.apart) this.music.apart = new Set(await this.store.get('settings', 'apart') ?? this.music.apart);
    for (const id of Object.keys(st.away)) if (this.here(id) || await this.reach(st.away[id])) { // the file was added here too, or is online now, so take what the other device knew about it
      const { data, updated } = st.away[id]; await this.place({ ...await unpack(data), updated }); st.sent[id] = updated; delete st.away[id]; this.changed = true;
    }
    for (const id of Object.keys(st.sent)) if (id.startsWith('song/') && !this.here(id) && !st.away[id] && !st.gone[id] && !await this.store.get('songs', id.slice(5))) { if (st.parted[id]) delete st.parted[id]; else st.gone[id] = this.now(); delete st.sent[id]; }
    for (const s of this.music.songs) if (st.gone['song/' + s.id] <= this.time(s)) delete st.gone['song/' + s.id]; // added again
    const notes = this.notes(); for (const [id, t] of Object.entries(notes)) if (st.text[id] !== t) { st.time[id] = st.text[id] === undefined && !st.seq ? 1 : this.now(); st.text[id] = t; delete st.gone[id]; } // settings already in the account win over a new device's
    for (const id of Object.keys(st.text)) if ((this.music.lists && id.startsWith('playlist/') || this.my.youtube && id.startsWith('tube/')) && !(id in notes)) { if (st.sent[id]) st.gone[id] = this.now(); delete st.text[id]; delete st.time[id]; delete st.sent[id]; }
    this.tellAll();
  }
  async reach({ data }) { return copies(JSON.parse(data)).some(c => this.online(c.id)); }
  async place(song) { await this.store.put('songs', song); this.music.songs = [...this.music.songs.filter(s => s.id !== song.id), song]; this.changed = true; }
  tellAll() { if (!this.changed) return; this.changed = false; this.quiet = true; this.music.tell(); this.quiet = false; this.shown(); }

  async pull(st) {
    for (let more = true; more;) {
      const page = await this.api('sync?since=' + st.seq); more = page.more; const gap = page.now - this.now(); this.skew = Math.abs(gap) > 3000 ? gap : 0; // a wrong clock here must not win or lose every change
      for (const r of page.records) await this.take(st, r, Math.max(1, r.updated - this.skew));
      this.tellAll(); st.seq = page.seq; await this.save(st);
    }
  }
  async take(st, r, when) {
    if (!r.id.startsWith('song/')) {
      if (r.id === 'setting/youtube' && this.my.youtube && !r.deleted) { // song by song, so two devices never undo each other
        const all = merge(this.my.youtube, JSON.parse(r.data)); if (JSON.stringify(all) !== JSON.stringify(this.my.youtube)) { Object.assign(this.my.youtube, all); await this.store.put('settings', this.my.youtube, 'youtube'); this.changed = true; } const text = this.notes()[r.id];
        st.text[r.id] = text; if (text === r.data) st.time[r.id] = st.sent[r.id] = when; else { st.time[r.id] = Math.max(this.now(), when + 1); delete st.sent[r.id]; } return;
      }
      const now = this.notes()[r.id]; if (now !== st.text[r.id] || st.time[r.id] > when) { delete st.sent[r.id]; return; } // changed here more recently
      if (st.gone[r.id] > when) return; delete st.gone[r.id];
      if (r.deleted) { if (/^(playlist|tube)\//.test(r.id) && now) await this.putNote(r.id, null); delete st.text[r.id]; delete st.time[r.id]; delete st.sent[r.id]; return; }
      if (!/^(playlist|tube)\//.test(r.id) && !(r.id in this.notes())) return; if (r.id.startsWith('tube/') && !this.my.youtube) return; // from a newer version of the app
      if (now && now !== r.data && st.time[r.id] === 1 && r.id.startsWith('playlist/')) { // first sync here: keep the songs of both
        const theirs = JSON.parse(r.data), songs = [...new Set([...theirs.songs, ...JSON.parse(now).songs])];
        if (songs.length > theirs.songs.length) { const text = JSON.stringify({ ...theirs, songs }); await this.putNote(r.id, text); st.text[r.id] = text; st.time[r.id] = this.now(); delete st.sent[r.id]; return; }
      }
      if (now !== r.data) await this.putNote(r.id, r.data); const text = this.notes()[r.id]; if (text === undefined) return; st.text[r.id] = text; st.time[r.id] = st.sent[r.id] = when;
      if (r.id === 'setting/learn' && Object.keys(JSON.parse(text).done).length > Object.keys(JSON.parse(r.data).done ?? {}).length) { st.time[r.id] = this.now(); delete st.sent[r.id]; } // lessons finished here too, so tell the account
      return;
    }
    const have = this.here(r.id), mine = have ? this.time(have) : 0;
    if (r.deleted) {
      delete st.away[r.id]; delete st.gone[r.id]; if (!have) { delete st.sent[r.id]; return; } if (mine > when) { delete st.sent[r.id]; return; }
      // Your own file may be the only copy, so it is not deleted from here without asking
      if (hasOwn(have) && !this.personal) { st.parted[r.id] = when; st.sent[r.id] = mine; } else { delete st.sent[r.id]; this.quiet = true; try { await this.music.remove(have); } finally { this.quiet = false; } this.changed = true; }
      return;
    }
    if (st.gone[r.id] > when) return; delete st.gone[r.id]; delete st.parted[r.id];
    if (mine > when) { delete st.sent[r.id]; return; }
    if (mine < when) {
      const song = { ...await unpack(r.data), updated: when };
      // Your own file was added here and the account does not know yet: keep it with the newer record, and send that back
      if (have && mine > (st.sent[r.id] ?? 0)) { const extra = copies(have).filter(c => c.source === 'own' && !copies(song).some(q => q.id === c.id)); if (extra.length) { song.copies = [...copies(song), ...extra]; song.updated = Math.max(this.now(), when + 1); } }
      if (!have && onlyOwn(song) && !copies(song).some(c => this.online(c.id))) { st.away[r.id] = { data: r.data, updated: when, about: { title: song.title, artist: song.artist } }; st.sent[r.id] = when; return; }
      if (this.here(r.id) !== have || have && this.time(have) !== mine) { delete st.sent[r.id]; return; } await this.place(song);
      // The other device may play a different copy because it lacks your file. Here, the best copy can play again.
      if (this.music.improve && hasOwn(song)) this.music.improve(song).catch(() => {});
    }
    st.sent[r.id] = when;
  }

  async push(st) {
    const todo = [...Object.entries(st.gone).map(([id, when]) => ({ id, when, deleted: true })), ...Object.keys(st.text).map(id => ({ id, when: st.time[id], title: 'a playlist or setting', data: async () => st.text[id] })),
      ...this.music.songs.map(s => ({ id: 'song/' + s.id, when: this.time(s), title: s.title, data: () => pack(s) }))].filter(r => r.deleted || !st.parted[r.id] && r.when > (st.sent[r.id] ?? 0));
    this.big = []; let batch = [], size = 0;
    const send = async () => {
      if (!batch.length) return; const list = batch; batch = []; size = 0;
      const a = await this.api('sync', { records: list.map(r => ({ id: r.id, updated: Math.max(1, r.when + (this.skew ?? 0)), ...(r.deleted ? { deleted: true } : { data: r.text }) })) });
      for (const r of list) if (r.deleted) delete st.gone[r.id]; else st.sent[r.id] = r.when;
      if (a.from === st.seq) st.seq = a.seq; await this.save(st); // nothing came from elsewhere in between, so there is nothing to fetch back
    };
    for (const r of todo) {
      if (!r.deleted) { r.text = await r.data(); if (r.text.length > MOST.record) { this.big.push(r.title); continue; } }
      if (batch.length >= MOST.records || batch.length && batch[0].deleted && !r.deleted ||  size + (r.text?.length ?? 0) > MOST.size) await send();
      batch.push(r); size += r.text?.length ?? 0;
      if (todo.length > MOST.records) this.set('busy', `Syncing, ${todo.length - todo.indexOf(r)} to go`);
    }
    await send();
  }

  // Answers for a file that another device removed: drop it here, or put it back in the account
  async keepParted(song) { await this.edit(st => { delete st.parted['song/' + song.id]; delete st.sent['song/' + song.id]; }); await this.music.save(song); }
  async forgetAway(id) { await this.edit(st => { delete st.away['song/' + id]; delete st.sent['song/' + id]; st.gone['song/' + id] = this.now(); }); return this.run(); }
  edit(fn) { return this.alone(async () => { const st = await this.store.get('settings', 'sync'); if (st) { fn(st); await this.save(st); } }); }
}
