// The two official YouTube players as two decks, and the set they play. It only uses the controls that YouTube documents for its player.
// Rules it keeps: the sound is never changed or taken out, a playing video is always in view and uncovered, and only one of them ever starts by itself.
import { crowd, music, my, set } from './state.js';
import { EVENTS } from './choose.js';
import * as store from './store.js';
import { $, h } from './ui.js';
import { allowed, learn, PLAYS, planSet, rankTube, see } from './yt-pick.js';
import { broken, songs } from './yt-songs.js';
import { following, NO, volumes } from './youtube.js';

const TAIL = 3, wait = ms => new Promise(ok => setTimeout(ok, ms));
export const phone = /iPad|iPhone/.test(navigator.userAgent) || /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1; // Apple does not let a page change the volume of a video there
export const RATES = [.5, .75, 1, 1.25, 1.5, 2];
export const named = s => s?.title || 'YouTube song';
const root = $('youtube');
const seen = el => { const r = el.getBoundingClientRect(); return r.height > 0 && Math.min(r.bottom, innerHeight) - Math.max(r.top, 0) > r.height / 2; };

class Decks extends EventTarget {
  // frame: the element a player goes in. src: who chose the song: 'dj', 'app', 'set' (a planned set) or 'list' (a playlist in order)
  // song: always the saved song itself, also after another device changed it
  decks = [0, 1].map(i => ({ i, id: null, last: null, get song() { return this.id && (songs.get(this.id) ?? this.last); }, set song(s) { this.id = s?.id ?? null; this.last = s; }, player: null, ready: false, own: 100, rate: 1, loop: null, src: 'dj', reasons: [], frame: h('div', { className: 'frame' }, h('p', { className: 'quiet' }, 'No song yet')) }));
  x = 0; busy = ''; turn = 0; tail = 1; news = ''; goal = 'plan'; played = []; queue = []; order = null; began = 0;
  tell() { this.dispatchEvent(new Event('change')); }
  say(text) { this.news = text; this.tell(); }

  // ---- Reading the decks
  get live() { return this.x < .5 ? 0 : 1; }
  get a() { return this.decks[this.live]; } // the one people hear
  get b() { return this.decks[1 - this.live]; }
  on(d) { return d.ready && !!d.song && [1, 3].includes(d.player.getPlayerState()); }
  get playing() { return this.decks.some(d => this.on(d)); }
  part(d) { return d.song.parts[Math.min(d.song.part, d.song.parts.length - 1)]; }
  place(d) { return d.ready ? d.player.getCurrentTime() || 0 : 0; }
  long(d) { return d.ready ? d.player.getDuration() || 0 : 0; }
  end(d) { const p = this.part(d), L = this.long(d), most = PLAYS[my.prefs.ytplay]?.[1]; return p.end ?? (most && L ? Math.min(L, p.start + most) : L); }
  left(d) { return Math.max(0, (this.end(d) - this.place(d)) / d.rate); }
  get auto() { return my.prefs.ytauto !== false; } // on unless the DJ turned it off
  get through() { return this.began ? Math.min(1, (Date.now() - this.began) / 60000 / (Number(my.event.minutes) || 60)) : 0; }
  // The songs that may be suggested: all of them, or only one playlist
  get pool() { const only = my.event.tubelist && music.lists.get(my.event.tubelist), all = only ? only.songs.map(id => songs.view(id)).filter(Boolean) : songs.all; return all.filter(s => !broken.has(s.id)); }
  ranked() { const a = this.a.song && songs.view(this.a.song.id); return rankTube(this.pool, { song: a, played: this.played, through: this.through, goal: this.goal }, { ...my.event, crowd: crowd.live?.tube ? crowd.taps : [] }, my.youtube.pairs); }

  // ---- What comes next
  next() {
    const now = this.a.song?.id, fits = id => { const s = songs.view(id); return s && id !== now && !s.hidden && !broken.has(id) ? s : null; };
    while (this.queue.length) { const s = fits(this.queue.shift()); if (s) return { s, src: 'set', reasons: this.ranked().find(p => p.song.id === s.id)?.reasons ?? [] }; }
    const list = this.order && music.lists.get(this.order); if (list) { const s = list.songs.map(fits).find(s => s && !this.played.some(p => p.id === s.id)); if (s) return { s, src: 'list', reasons: [] }; this.order = null; }
    const top = this.ranked()[0]; if (top) return { s: top.song, src: 'app', reasons: top.reasons };
    // Everything that fits has played, so start again with the one that played longest ago
    const again = this.played.map(p => fits(p.id)).find(s => s && allowed(s, my.event)); if (again) return { s: again, src: 'app', reasons: ['played longest ago'] };
    const any = following(my.youtube, now, new Set([...broken.keys(), ...songs.all.filter(s => s.hidden).map(s => s.id)])); return any && this.pool.some(s => s.id === any.id) ? { s: see(any), src: 'app', reasons: ['nothing in your library fits this event better'] } : null;
  }
  follow() { const d = this.b, n = this.next(); if (n) this.load(d.i, n.s.id, n.src, n.reasons); else { d.song = null; d.player?.stopVideo?.(); this.tell(); } }
  // A song the app chose can change when the crowd, the plan or the library changes. A song the DJ chose never does.
  rethink() {
    const { a, b } = this; if (this.busy || this.on(b) || b.src !== 'app' && b.song || this.queue.length || this.order || !a.song) return false; if (this.on(a) && this.end(a) && this.left(a) < 10) return false;
    const top = this.ranked()[0]; if (!top || top.song.id === b.song?.id) { if (top) b.reasons = top.reasons; return false; } this.load(b.i, top.song.id, 'app', top.reasons); return true;
  }
  // The DJ chose what plays next
  choose(id) {
    const s = songs.get(id); if (!s || this.busy) return false; const { a, b } = this, d = !a.song && !this.on(b) ? a : b; if (b.song && b.src === 'set' && b.song.id !== id && d === b) this.queue.unshift(b.song.id);
    if (d === b && this.on(b)) b.player.pauseVideo(); this.queue = this.queue.filter(q => q !== id); this.news = ''; this.load(d.i, id, 'dj', this.ranked().find(p => p.song.id === id)?.reasons ?? []); return true;
  }
  // Fills empty sides when the Mix screen opens
  fill() {
    if (!songs.all.length || this.busy) return; for (const d of this.decks) if (d.song && !songs.get(d.song.id)) { d.player?.stopVideo?.(); d.song = null; }
    if (!this.a.song) { const n = this.next(); if (!n) return; this.load(this.a.i, n.s.id, n.src, n.reasons); } if (!this.b.song) this.follow();
  }
  plan() { return planSet(this.pool, my.event, my.youtube.pairs, { play: my.prefs.ytplay }); }
  // Starts a set from the top: `ids` in order, or a playlist
  begin(ids, order = null) { this.finish(); this.queue = [...ids]; this.order = order; const d = this.decks[0]; this.x = 0; this.tail = 1; const first = this.queue.shift(); if (!first) return; this.wish = 0; this.load(0, first, order ? 'list' : 'set'); d.over = false; this.follow(); }
  // Ends the set: both stop, and the crowd notes become a past set. Returns it when it is worth keeping.
  finish() { this.turn++; this.busy = ''; this.tail = 1; this.wish = -1; for (const d of this.decks) { d.loop = null; if (this.on(d)) d.player.pauseVideo(); } this.played = []; this.queue = []; this.order = null; this.began = 0; const s = crowd.live?.tube ? crowd.end() : null; this.tell(); return s; }

  // ---- The players
  apply() { const v = volumes(this.x, this.decks.map(d => d.own), this.tail); this.decks.forEach((d, i) => d.ready && d.player.setVolume(v[i])); }
  api() { return this.script ??= new Promise((ok, no) => { const fail = () => { this.script = null; no(new Error('YouTube did not load. Check your connection. An ad blocker may also stop it.')); }, slow = setTimeout(fail, 20000); globalThis.onYouTubeIframeAPIReady = () => { clearTimeout(slow); ok(); }; const s = h('script', { src: 'https://www.youtube.com/iframe_api', onerror: () => { clearTimeout(slow); s.remove(); fail(); } }); document.head.append(s); }); }
  async load(i, id, src = 'dj', reasons = []) {
    const d = this.decks[i], song = songs.get(id); if (!song) return; const cue = () => { d.player.cueVideoById({ videoId: song.id, startSeconds: this.part(d).start }); d.player.setPlaybackRate?.(1); };
    Object.assign(d, { song, src, reasons, rate: 1, loop: null, over: false }); this.tell();
    try { await this.api(); } catch (e) { return this.say(e.message); } if (d.id !== id) return;
    if (d.ready) { cue(); this.apply(); this.want(d); return; } if (d.player) return; // still starting: it picks up the newest song when it is ready
    const spot = h('div'); d.frame.replaceChildren(spot); d.player = new YT.Player(spot, { videoId: song.id, width: '100%', height: '100%', playerVars: { playsinline: 1, origin: location.origin, start: Math.floor(this.part(d).start) }, events: {
      onReady: () => { d.ready = true; if (d.song && d.song.id !== song.id) d.player.cueVideoById({ videoId: d.song.id, startSeconds: this.part(d).start }); this.apply(); this.want(d); this.tell(); },
      onStateChange: ({ data }) => { if (data === 1) { if (root.hidden) return d.player.pauseVideo(); this.quiet(); this.measure(d); } this.tell(); },
      onError: ({ data }) => { if (!d.song) return; broken.set(d.song.id, NO[data] ?? 'It does not play here.'); songs.tell(); this.news = `${named(d.song)} does not play. ${broken.get(d.song.id)}`; if (d === this.b || !this.on(this.b)) { const n = this.next(); if (n && n.s.id !== this.decks[1 - i].song?.id) this.load(i, n.s.id, n.src, n.reasons); } this.tell(); },
      onAutoplayBlocked: () => { this.turn++; this.busy = ''; this.say('This browser waits for a tap. Press Play.'); } } });
  }
  want(d) { if (this.wish !== d.i || root.hidden) return; this.wish = -1; this.start(d); } // a set that was just started plays as soon as its first song is ready
  measure(d) { const L = Math.round(this.long(d)), s = d.song; if (L > 0 && s && Math.abs((s.long ?? 0) - L) > 1) { s.long = L; s.longAt = Date.now(); songs.keep(s); } }
  quiet() { if (set.state === 'playing') { set.hush?.(); set.pause(); } } // never together with the app's own decks
  // Really playing: the time moves, which it does not while an ad is on
  async moving(d, me) { let was = this.place(d); for (let t = 0; t < 600; t++) { await wait(150); if (me !== this.turn || !d.song || broken.has(d.song.id)) return false; const now = this.place(d); if (d.player.getPlayerState() === 1 && now > was + .05 && now < was + 1) return true; was = now; } return false; }
  start(d) { this.quiet(); this.news = ''; const t = this.place(d), p = this.part(d); if (t < p.start - 1 || t >= this.end(d) - .5 && this.end(d)) d.player.seekTo(p.start, true); d.player.unMute(); d.player.playVideo(); }
  toggle(i) { const d = this.decks[i]; if (!d.ready || !d.song) return; if (this.on(d)) d.player.pauseVideo(); else { if (!this.on(this.decks[1 - i])) { this.x = i; this.tail = 1; } this.apply(); this.start(d); } this.tell(); }

  // The DJ pressed Fade: the other song starts silently, and when it really plays the two change places
  async fade() {
    const { a, b } = this, to = b.i; if (this.busy) return; if (!this.on(a)) return this.toggle(a.song ? a.i : to); if (!b.ready || !b.song || broken.has(b.song.id)) return;
    const me = ++this.turn; this.busy = 'waiting'; b.over = false; b.player.seekTo(this.part(b).start, true); this.x = 1 - to; this.apply(); this.start(b); this.tell();
    if (!await this.moving(b, me)) { if (me === this.turn) { this.busy = ''; b.player.pauseVideo(); this.news ||= `${named(b.song)} did not start. Try again, or choose another song.`; this.tell(); } return; }
    this.busy = 'fading'; this.tell(); const began = performance.now(), ms = (phone ? .3 : my.prefs.ytfade ?? 4) * 1000;
    for (let u = 0; u < 1;) { u = Math.min(1, (performance.now() - began) / ms); this.x = to ? u : 1 - u; this.apply(); await wait(50); if (me !== this.turn) return; }
    this.busy = ''; this.tail = 1; a.player.pauseVideo(); this.mixed(a, b); this.note(); if (a.song === this.b.song) this.follow();
  }
  mixed(a, b) { learn(my.youtube.pairs ??= {}, a.song.id, b.song.id, Date.now()); songs.keep(); } // the DJ put these two together, so the app remembers it
  slide(v) { if (this.busy === 'fading') { this.turn++; this.busy = ''; } if (this.busy) return; this.hand = true; this.x = v; this.apply(); this.tell(); } // taking the crossfader stops an automatic fade
  // The crossfader was let go: at an end, the silent song stops. If that finished a mix by hand, the next song is loaded.
  rest() { this.hand = false; const { a, b } = this; if (this.busy || this.x !== 0 && this.x !== 1 || !this.on(b)) return; b.player.pauseVideo(); if (this.on(a) && this.played.at(-1)?.id !== a.song.id) { this.mixed(b, a); this.note(); } }

  // ---- Board controls
  jump(d, to) { if (!d.ready || !d.song) return; d.over = false; d.loop = null; d.player.seekTo(Math.max(0, Math.min(to, (this.long(d) || 1e9) - 1)), true); if (!this.on(d) && !this.busy) d.player.pauseVideo(); this.tell(); }
  repeat(d) { if (!d.ready || !d.song) return; if (d.loop) d.loop = null; else { const t = this.place(d), bpm = songs.view(d.song.id)?.bpm; d.loop = [t, t + (bpm ? 16 * 60 / bpm : 8)]; } this.tell(); }
  speed(d, rate) { if (!d.ready) return; d.player.setPlaybackRate?.(rate); d.rate = rate; this.tell(); }

  // Writes down the song people hear, once
  note() {
    const d = this.a; if (!this.on(d) || this.played.at(-1)?.id === d.song.id) return; const s = songs.view(d.song.id); if (!s) return; if (!this.began) this.began = Date.now();
    if (!crowd.live?.tube) { crowd.begin(EVENTS[my.event.type]?.name ?? 'Set'); crowd.live.tube = true; } this.played.push(s); this.when = Date.now(); s.heard = this.when; crowd.played(s); this.dispatchEvent(new CustomEvent('played', { detail: s }));
    const { b } = this; if (!this.busy && b.song && !this.on(b) && this.played.some(p => p.id === b.song.id)) this.follow(); // the other side still holds a song that has been on
  }
  tap(kind) { const d = this.a, s = d.song && songs.view(d.song.id); return s && crowd.live?.tube ? crowd.tap(kind, { song: { ...s, energy: s.energy ?? undefined }, track: { start: 0, bar: 1, S: [{ a: 0, z: 1e9, label: this.part(d).name }] }, place: this.place(d), turn: this.played.length }) : null; }

  // Several times a second: what happens when a part ends
  tick() {
    if (root.hidden) return; const { a: d, b: o } = this;
    for (const q of this.decks) { if (!q.song || !q.ready) continue; const t = this.place(q); if (q.loop && this.on(q) && t >= q.loop[1]) q.player.seekTo(q.loop[0], true); const L = this.end(q); if (q !== d && this.on(q) && !this.busy && L && t >= L && !q.loop) q.player.pauseVideo(); }
    if (!this.busy && this.on(d) && d.player.getPlayerState() === 1 && this.x === d.i && !this.hand) this.note();
    if (this.busy || !d.ready || !d.song || d.loop) return; const L = this.end(d), left = L - this.place(d), playing = d.player.getPlayerState() === 1, over = d.player.getPlayerState() === 0 || playing && L && left <= .15;
    if (this.auto && !phone && playing && L) { const v = Math.max(0, Math.min(1, left / d.rate / TAIL)); if (v !== this.tail) { this.tail = v; this.apply(); } }
    if (!over) { d.over = false; return; } if (d.over) return; if (d.player.getPlayerState() !== 0) d.player.pauseVideo();
    if (this.auto && o.ready && o.song && !broken.has(o.song.id)) { if (document.hidden) return; // it does not start a video that nobody can see
      d.over = true; this.tail = 1; this.x = o.i; o.over = false; o.player.seekTo(this.part(o).start, true); this.tell(); if (!seen(o.frame)) o.frame.scrollIntoView({ block: 'center' }); this.apply(); this.start(o); this.tell(); }
    else { d.over = true; this.tail = 1; this.apply(); this.say(`This part of ${named(d.song)} has ended.`); }
  }
  leave() { this.turn++; this.busy = ''; this.tail = 1; const was = this.on(this.a) ? this.a.i : -1; for (const d of this.decks) if (this.on(d)) d.player.pauseVideo(); this.back = was; } // leaving the screen hides the players, so they stop
  come() { if (this.back >= 0 && set.state !== 'playing') { const d = this.decks[this.back]; if (d.ready && d.song) this.start(d); } this.back = -1; }
}
export const tube = new Decks();
new MutationObserver(() => { if (root.hidden) tube.leave(); }).observe(root, { attributes: true, attributeFilter: ['hidden'] });
addEventListener('plan', () => tube.rethink()); // the event changed
export const savePrefs = () => { store.put('settings', my.prefs, 'prefs'); dispatchEvent(new Event('saved')); };
setInterval(() => { tube.tick(); if (!root.hidden) tube.dispatchEvent(new Event('tick')); }, 200);
