// Reads the title, artist, genre and year stored inside an MP3 (ID3v2), or falls back to the file name.
const WANT = { TIT2: 'title', TT2: 'title', TPE1: 'artist', TP1: 'artist', TCON: 'genre', TCO: 'genre', TYER: 'year', TYE: 'year', TDRC: 'year', TSRC: 'isrc', TRC: 'isrc' };
const words = b => { const kind = b[0], body = b.subarray(1); return new TextDecoder(kind === 3 ? 'utf-8' : kind === 0 ? 'latin1' : kind === 2 ? 'utf-16be' : body[0] === 0xfe ? 'utf-16be' : 'utf-16le').decode(body).replace(/^\uFEFF/, '').split('\0')[0].trim(); };
export function readTags(bytes, fileName = '') {
  const found = {}, b = bytes;
  if (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) {
    const v = b[3], safe = o => b[o] << 21 | b[o + 1] << 14 | b[o + 2] << 7 | b[o + 3], big = o => (b[o] << 24 | b[o + 1] << 16 | b[o + 2] << 8 | b[o + 3]) >>> 0, end = Math.min(b.length, 10 + safe(6)), head = v === 2 ? 6 : 10;
    let o = 10; if (b[5] & 0x40) o += v === 4 ? safe(10) : big(10) + 4;
    while (o + head < end && b[o]) {
      const id = String.fromCharCode(...b.subarray(o, o + (v === 2 ? 3 : 4))), size = v === 2 ? b[o + 3] << 16 | b[o + 4] << 8 | b[o + 5] : v === 4 ? safe(o + 4) : big(o + 4);
      if (!size || o + head + size > b.length) break;
      if (WANT[id] && !found[WANT[id]]) found[WANT[id]] = words(b.subarray(o + head, o + head + size));
      o += head + size;
    }
  }
  const name = fileName.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim(), dash = name.match(/^(?:\d{1,3}[.\s-]+)?(.+?)\s+[-–]\s+(.+)$/);
  return { title: found.title || dash?.[2] || name || 'Untitled', artist: found.artist || dash?.[1] || '', year: Number(found.year?.slice(0, 4)) || null, isrc: found.isrc || null, genres: (found.genre ?? '').replace(/\(\d+\)/g, '').split(/[;/,]/).map(s => s.trim()).filter(s => s && !/^\d+$/.test(s)) };
}
