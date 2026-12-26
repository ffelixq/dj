// The list of YouTube songs and the sums behind the two players. No screen code, so it can be tested on its own.
const ID = /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^\s#]*?&)?v=|embed\/|shorts\/|live\/|v\/))([\w-]{11})/g;
export const goodId = id => /^[\w-]{11}$/.test(id);
// Every video in a pasted text, with the moment the link points at
export function links(text) {
  const found = [], all = [...String(text).matchAll(ID)];
  all.forEach((m, i) => { const rest = text.slice(m.index, all[i + 1]?.index ?? text.length).split(/\s/)[0], t = rest.match(/[?&#](?:t|start)=(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?/), from = t ? (+t[1] || 0) * 3600 + (+t[2] || 0) * 60 + (+t[3] || 0) : 0; if (!found.some(f => f.id === m[1])) found.push({ id: m[1], from }); });
  return found;
}
// The playlist a link points at, unless it is one of YouTube's endless mixes
export const playlist = text => String(text).match(/[?&]list=((?!RD|WL|LL|LM)[\w-]{10,60})/)?.[1] ?? null;
export const clockTime = s => { s = Math.max(0, Math.floor(s + 1e-6)); const p = n => String(n).padStart(2, '0'); return s >= 3600 ? `${Math.floor(s / 3600)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}` : `${Math.floor(s / 60)}:${p(s % 60)}`; };
// "1:23" or "83" in seconds, or null when it is not a time
export function seconds(text) { const t = String(text).trim(); if (!/^\d+(:[0-5]?\d){0,2}$/.test(t)) return null; return t.split(':').reduce((a, b) => a * 60 + +b, 0); }

export const fresh = (id, from, now) => ({ id, title: '', by: '', named: 0, part: 0, order: now, at: now, parts: [{ name: 'Whole song', start: 0, end: null }, ...(from ? [{ name: `From ${clockTime(from)}`, start: from, end: null }] : [])] });
export const inOrder = list => Object.values(list.songs).sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));
// The next song in the list after this one, starting again at the top. Skips songs that do not play.
export function following(list, id, skip = new Set()) { const all = inOrder(list), i = all.findIndex(s => s.id === id); for (let k = 1; k <= all.length; k++) { const s = all[(i + k) % all.length]; if (s.id !== id && !skip.has(s.id)) return s; } return null; }
export function move(list, id, by, now) { const all = inOrder(list), i = all.findIndex(s => s.id === id), a = all[i], b = all[i + by]; if (!a || !b) return; [a.order, b.order] = [b.order, a.order]; if (a.order === b.order) a.order += by; a.at = b.at = now; }
export function remove(list, id, now) { delete list.songs[id]; list.gone[id] = now; }

// Two devices may both have changed the list. The newer version of each song wins, and removed songs stay removed. Pairs are the songs the DJ mixed into each other.
export function merge(a, b) {
  const songs = {}, gone = {}, pairs = { ...a.pairs }, ids = o => Object.keys(o ?? {});
  for (const id of [...new Set([...ids(a.gone), ...ids(b.gone)])].sort()) gone[id] = Math.max(a.gone?.[id] ?? 0, b.gone?.[id] ?? 0);
  for (const id of [...new Set([...ids(a.songs), ...ids(b.songs)])].sort()) {
    const x = a.songs?.[id], y = b.songs?.[id], s = !x ? y : !y ? x : x.at !== y.at ? (x.at > y.at ? x : y) : JSON.stringify(x) >= JSON.stringify(y) ? x : y;
    if (s.at > (gone[id] ?? 0)) { songs[id] = s; delete gone[id]; }
  }
  for (const [k, p] of Object.entries(b.pairs ?? {})) if (!pairs[k] || p.n > pairs[k].n || p.n === pairs[k].n && p.at > pairs[k].at) pairs[k] = p;
  return { songs, gone, pairs: Object.fromEntries(Object.entries(pairs).sort((x, y) => (x[0] < y[0] ? -1 : 1))) };
}

// How loud each player is, 0 to 100. x: the crossfader, 0 is left and 1 is right. The two always add up to the same power.
export const volumes = (x, own = [100, 100], tail = 1) => [Math.cos(x * Math.PI / 2), Math.sin(x * Math.PI / 2)].map((g, i) => Math.round(own[i] * (g < 1e-6 ? 0 : g) * tail));
// YouTube lets a site keep a title for 30 days, so older ones are asked for again
export const stale = (s, now) => now - s.named > 29 * 864e5;
export const NO = { 2: 'The link is not right.', 5: 'This browser could not play it.', 100: 'The video was removed or is private.', 101: 'Its owner only allows it on YouTube itself.', 150: 'Its owner only allows it on YouTube itself.', 153: 'YouTube could not tell which site is asking.' };
