// Reads the title, artist, genre and year stored inside MP3 (ID3v2), M4A, FLAC and Ogg files, or falls back to the file name.
const WANT = { TIT2: 'title', TT2: 'title', TPE1: 'artist', TP1: 'artist', TCON: 'genre', TCO: 'genre', TYER: 'year', TYE: 'year', TDRC: 'year', TSRC: 'isrc', TRC: 'isrc' };
const COMMENT = { TITLE: 'title', ARTIST: 'artist', GENRE: 'genre', DATE: 'year', YEAR: 'year', ISRC: 'isrc' };
const ATOM = { '\xa9nam': 'title', '\xa9ART': 'artist', '\xa9gen': 'genre', '\xa9day': 'year' };
const words = b => { const kind = b[0], body = b.subarray(1); return new TextDecoder(kind === 3 ? 'utf-8' : kind === 0 ? 'latin1' : kind === 2 ? 'utf-16be' : body[0] === 0xfe ? 'utf-16be' : 'utf-16le').decode(body).replace(/^\uFEFF/, '').split('\0')[0].trim(); };
const utf8 = b => new TextDecoder().decode(b), name4 = (b, o) => String.fromCharCode(...b.subarray(o, o + 4));
const big = (b, o) => (b[o] << 24 | b[o + 1] << 16 | b[o + 2] << 8 | b[o + 3]) >>> 0, little = (b, o) => (b[o + 3] << 24 | b[o + 2] << 16 | b[o + 1] << 8 | b[o]) >>> 0;

// What a file is, from its first bytes, or from its name when the bytes are not known. '' means unknown.
export function kind(b, fileName = '') {
  const start = name4(b, 0), ext = fileName.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '', type = b.length > 11 && name4(b, 4) === 'ftyp';
  if (ext === 'm4p' || ext === 'aax' || type && /^M4P/.test(name4(b, 8))) return 'locked';
  if (start === 'fLaC') return 'FLAC'; if (start === 'OggS') return 'Ogg'; if (start === 'RIFF') return 'WAV'; if (start === 'FORM') return 'AIFF'; if (type) return 'M4A'; if (start.startsWith('ID3')) return 'MP3'; if (big(b, 0) === 0x3026b275) return 'WMA';
  if (start === '%PDF' || start.startsWith('PK') || big(b, 0) === 0x89504e47 || big(b, 0) >>> 8 === 0xffd8ff) return 'not sound';
  return { mp3: 'MP3', aac: 'AAC', wma: 'WMA', aif: 'AIFF', aiff: 'AIFF', aifc: 'AIFF', opus: 'Opus', ogg: 'Ogg', webm: 'WebM', wav: 'WAV', flac: 'FLAC', m4a: 'M4A', txt: 'not sound', pdf: 'not sound' }[ext] ?? '';
}

function id3(b, found) {
  const v = b[3], safe = o => b[o] << 21 | b[o + 1] << 14 | b[o + 2] << 7 | b[o + 3], end = Math.min(b.length, 10 + safe(6)), head = v === 2 ? 6 : 10;
  let o = 10; if (b[5] & 0x40) o += v === 4 ? safe(10) : big(b, 10) + 4;
  while (o + head < end && b[o]) {
    const id = String.fromCharCode(...b.subarray(o, o + (v === 2 ? 3 : 4))), size = v === 2 ? b[o + 3] << 16 | b[o + 4] << 8 | b[o + 5] : v === 4 ? safe(o + 4) : big(b, o + 4);
    if (!size || o + head + size > b.length) break;
    if (WANT[id] && !found[WANT[id]]) found[WANT[id]] = words(b.subarray(o + head, o + head + size));
    o += head + size;
  }
}
// "TITLE=Glow" lines, used by FLAC and Ogg
function comments(b, o, found) {
  o += 4 + little(b, o); let n = little(b, o); o += 4;
  for (; n > 0 && o + 4 <= b.length; n--) {
    const size = little(b, o); o += 4; if (o + size > b.length) return;
    if (size < 2000) { const line = utf8(b.subarray(o, o + size)), at = line.indexOf('='), key = COMMENT[line.slice(0, at).toUpperCase()], value = line.slice(at + 1).trim(); if (key && value) found[key] = !found[key] ? value : key === 'genre' || key === 'artist' ? `${found[key]}, ${value}` : found[key]; }
    o += size;
  }
}
function flac(b, found) { let o = 4, last = false; while (!last && o + 4 <= b.length) { last = b[o] > 127; const type = b[o] & 127, size = b[o + 1] << 16 | b[o + 2] << 8 | b[o + 3]; if (type === 4) return comments(b.subarray(0, o + 4 + size), o + 4, found); o += 4 + size; } }
function ogg(b, found) { const end = Math.min(b.length, 65536); for (let o = 0; o + 8 < end; o++) { if (b[o] === 3 && utf8(b.subarray(o + 1, o + 7)) === 'vorbis') return comments(b.subarray(0, end), o + 7, found); if (b[o] === 0x4f && utf8(b.subarray(o, o + 8)) === 'OpusTags') return comments(b.subarray(0, end), o + 8, found); } }
function m4a(b, found) {
  // Boxes inside boxes: moov, udta, meta, ilst, then one box for each fact
  const walk = (from, to, path) => { for (let o = from; o + 8 <= to;) {
    let size = big(b, o), head = 8; const id = name4(b, o + 4);
    if (size === 1) { size = big(b, o + 8) * 2 ** 32 + big(b, o + 12); head = 16; } else if (size === 0) size = to - o;
    if (size < head || o + size > to) return;
    if (id === path[0]) { const inner = o + head + (id === 'meta' ? 4 : 0); if (path.length > 1) walk(inner, o + size, path.slice(1)); else facts(inner, o + size); }
    o += size;
  } };
  const facts = (from, to) => { for (let o = from; o + 24 <= to;) { const size = big(b, o), key = ATOM[name4(b, o + 4)]; if (size < 8 || o + size > to) return; if (key && !found[key] && name4(b, o + 12) === 'data') found[key] = utf8(b.subarray(o + 24, Math.min(o + size, o + 8 + big(b, o + 8)))).trim(); o += size; } };
  walk(0, b.length, ['moov', 'udta', 'meta', 'ilst']);
}

export function readTags(bytes, fileName = '') {
  const found = {}, b = bytes, start = name4(b, 0);
  try { if (start.startsWith('ID3')) id3(b, found); else if (start === 'fLaC') flac(b, found); else if (start === 'OggS') ogg(b, found); else if (name4(b, 4) === 'ftyp') m4a(b, found); } catch { /* damaged tags: use the file name */ }
  const name = fileName.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim(), dash = name.match(/^(?:\d{1,3}[.\s-]+)?(.+?)\s+[-–]\s+(.+)$/);
  return { title: found.title || dash?.[2] || name || 'Untitled', artist: found.artist || dash?.[1] || '', year: Number(found.year?.slice(0, 4)) || null, isrc: found.isrc || null, genres: (found.genre ?? '').replace(/\(\d+\)/g, '').split(/[;/,]/).map(s => s.trim()).filter(s => s && !/^\d+$/.test(s)) };
}
