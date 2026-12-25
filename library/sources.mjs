import { readLicence, ownFile } from '../public/js/library.js';

async function json(url, signal, fetcher) {
  const r = await fetcher(url, { signal });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
const num = v => Number(v) || null;

export const jamendo = (clientId, fetcher = fetch) => {
  const ask = async (params, signal) => {
    const q = new URLSearchParams({ client_id: clientId, format: 'json', include: 'musicinfo', audioformat: 'mp32', ...params });
    const d = await json(`https://api.jamendo.com/v3.0/tracks/?${q}`, signal, fetcher);
    if (d.headers?.status !== 'success') throw new Error(d.headers?.error_message || 'Jamendo refused the request');
    return d.results.map(t => ({ key: `jamendo:${t.id}`, source: 'jamendo', title: t.name, artist: t.artist_name, seconds: num(t.duration), isrc: null, year: num(String(t.releasedate ?? '').slice(0, 4)),
      audio: t.audio, page: t.shareurl, licence: readLicence(t.license_ccurl), licenceUrl: t.license_ccurl, genres: t.musicinfo?.tags?.genres ?? [], kbps: null }));
  };
  return {
    id: 'jamendo',
    search: (query, { limit = 20, signal, tag = false } = {}) => ask({ ...(tag ? { fuzzytags: query, order: 'popularity_total', durationbetween: '90_480' } : { search: query }), limit, ccnd: 'false' }, signal),
    get: async (id, { signal } = {}) => (await ask({ id, limit: 1 }, signal))[0] ?? null,
  };
};

// Openverse also lists Jamendo songs, so those keep their Jamendo key and merge exactly.
export const openverse = (fetcher = fetch) => ({
  id: 'openverse',
  async search(query, { limit, signal } = {}) {
    const q = new URLSearchParams({ q: query, category: 'music', license_type: 'modification', page_size: Math.min(20, limit) });
    const d = await json(`https://api.openverse.org/v1/audio/?${q}`, signal, fetcher);
    return d.results.map(t => {
      const jam = t.source === 'jamendo' && String(t.foreign_landing_url).match(/\/track\/(\d+)/)?.[1];
      return { key: jam ? `jamendo:${jam}` : `openverse:${t.id}`, source: jam ? 'jamendo' : t.source, title: t.title, artist: t.creator, seconds: t.duration ? t.duration / 1000 : null, isrc: null,
        audio: t.url, page: t.foreign_landing_url, licence: readLicence(t.license_url), genres: t.genres ?? [], kbps: t.bit_rate ? t.bit_rate / 1000 : null };
    });
  },
});

export const myMusic = files => ({
  id: 'own',
  async search(query, { limit } = {}) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return files.filter(f => words.every(w => `${f.title} ${f.artist} ${(f.genres ?? []).join(' ')}`.toLowerCase().includes(w))).slice(0, limit)
      .map(f => ({ isrc: null, page: null, genres: [], kbps: null, ...f, key: `own:${f.id}`, source: 'own', licence: ownFile }));
  },
});
