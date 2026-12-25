// Records what the room hears, and keeps the list of songs, credits and conditions that go with the recording.
const clock = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`; };
const unique = list => [...new Map(list.map(x => [x.song.id ?? x.song.title, x.song])).values()], cc = list => unique(list).filter(s => s.source !== 'own' && s.licence?.code !== 'own-file');
const name = s => { const code = s.licence.code; if (/^(zero|mark)$/.test(code)) return code === 'zero' ? 'CC0' : 'Public Domain Mark'; const v = String(s.licenceUrl ?? '').match(/\/(\d\.\d)/)?.[1]; return code === 'unknown' ? 'a licence we could not read' : `CC ${code.toUpperCase()}${v ? ` ${v}` : ''}`; };

export const songList = list => list.map(({ song, at }) => `${clock(at)} ${song.title}${song.artist ? ` by ${song.artist}` : ''}`).join('\n');
// The text Creative Commons licences ask for: title, artist, link, licence and what was changed
export function credits(list) {
  const songs = cc(list); if (!songs.length) return '';
  return `This recording uses these songs:\n${songs.map(s => `"${s.title}" by ${s.artist || 'an unknown artist'}${s.page ? `, ${s.page}` : ''}, ${name(s).startsWith('CC BY') || name(s).startsWith('a ') ? 'licensed under ' : ''}${name(s)}${s.licenceUrl ? `, ${s.licenceUrl}` : ''}`).join('\n')}\nThe songs were cut, mixed together and changed in speed and sound.`;
}
// What to know before sharing, in plain words
export function rules(list) {
  const all = unique(list), songs = cc(list), nc = songs.filter(s => s.licence.commercial === false), sa = songs.filter(s => s.licence.shareAlike), out = [], names = l => l.map(s => s.title).join(', ');
  if (all.length > songs.length) out.push('This mix has songs from your own files. Sharing it needs permission from the owners of that music.');
  if (songs.some(s => s.licence.credit !== false)) out.push('The Creative Commons songs must be credited wherever you share this. Copy the credits below.');
  if (nc.length) out.push(`You may not use this recording to make money, because of ${names(nc)}.`);
  const kinds = [...new Set(sa.map(name))];
  if (sa.length) out.push(kinds.length > 1 ? `Some songs ask you to share under the same licence as theirs, but their licences differ (${kinds.join(' and ')}) and one recording cannot both follow. Ask the artists before you share it.` : `If you share this recording, you must share it under the same licence, ${kinds[0]}, because of ${names(sa)}.`);
  return out;
}

const KINDS = [['audio/mp4;codecs=mp4a.40.2', 'm4a'], ['audio/webm;codecs=opus', 'webm'], ['audio/ogg;codecs=opus', 'ogg'], ['audio/mp4', 'm4a']];
export class Recorder extends EventTarget {
  // state: off, waiting (for the music to start) or on. last: the finished recording.
  constructor(set) {
    super(); Object.assign(this, { set, state: 'off', list: [], last: null, long: 0 });
    set.addEventListener('played', () => { if (this.state === 'waiting') this.start(); else if (this.state === 'on') { this.note(); this.tell(); } });
    set.addEventListener('change', () => this.keepUp());
  }
  static get can() { return typeof MediaRecorder !== 'undefined' && KINDS.some(([k]) => MediaRecorder.isTypeSupported(k)); }
  tell() { this.dispatchEvent(new Event('change')); }
  get seconds() { return this.long + (this.since === undefined ? 0 : this.set.clock - this.since); }
  note() { const song = this.set.now.item.song; this.list.push({ song, at: this.seconds }); }
  arm() { if (this.state !== 'off') return; this.set.now ? this.start() : (this.state = 'waiting'); this.tell(); }
  start() {
    const { ctx, mix } = this.set, [type, ext] = KINDS.find(([k]) => MediaRecorder.isTypeSupported(k)); this.tap = ctx.createMediaStreamDestination(); mix.end.connect(this.tap);
    const parts = this.parts = [], r = this.rec = new MediaRecorder(this.tap.stream, { mimeType: type, audioBitsPerSecond: 256000 }); this.list = []; this.long = 0; this.since = undefined; this.problem = '';
    r.ondataavailable = e => { if (e.data.size) parts.push(e.data); }; r.onerror = e => { this.problem = e.error?.message || 'The browser stopped recording.'; this.stop(); };
    r.onstop = () => { this.tap.disconnect(); mix.end.disconnect(this.tap); const blob = new Blob(parts, { type: type.split(';')[0] }); this.finished(blob, ext); };
    r.start(5000); this.since = this.set.clock; this.state = 'on'; this.note(); this.keepUp(); this.tell();
  }
  // Pauses with the set, and finishes when the set ends
  keepUp() {
    if (this.state !== 'on') return; const { state, clock } = this.set;
    if (state === 'idle') return this.stop();
    if (state === 'paused' && this.rec.state === 'recording') { this.long += clock - this.since; this.since = undefined; this.rec.pause(); }
    else if (state === 'playing' && this.rec.state === 'paused') { this.since = clock; this.rec.resume(); }
  }
  stop() { if (this.state === 'on') { this.long = this.seconds; this.since = undefined; this.state = 'saving'; if (this.rec.state !== 'inactive') this.rec.stop(); } else if (this.state === 'waiting') this.state = 'off'; this.tell(); }
  finished(blob, ext) {
    if (this.last) URL.revokeObjectURL(this.last.url); this.state = 'off';
    const d = new Date(), two = n => String(n).padStart(2, '0'), file = `DJ set ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${ext}`;
    this.last = { url: URL.createObjectURL(blob), blob, file, list: this.list, seconds: this.long, problem: this.problem }; this.tell(); this.dispatchEvent(new Event('saved'));
  }
}
