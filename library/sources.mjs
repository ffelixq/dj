// One connection for each music platform. README.md says what each platform allows and what was checked.
// A connection has { id, name, home, hosts, ids, search(words), get(id) }.
//   hosts: the only addresses the server may load sound from.  ids: what a song number looks like there.
import { readLicence, ownFile } from '../public/js/library.js';

// Platforms that are switched on when the MUSIC_SOURCES setting is empty. Only add one after a real answer from it.
export const VERIFIED = ['jamendo'];

async function json(url, signal, fetcher) {
  const r = await fetcher(url, { signal });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
const num = v => Number(v) || null;
// Jamendo sends names as they stand in a web page, sometimes twice over: "Tom &amp;amp; Ann"
const SIGNS = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", '#039': "'" };
export const plain = s => { s = String(s ?? ''); for (let i = 0; i < 2; i++) s = s.replace(/&(amp|lt|gt|quot|apos|#0?39);/g, (_, n) => SIGNS[n]); return s; };

export const jamendo = (clientId, fetcher = fetch) => {
  const ask = async (params, signal) => {
    const q = new URLSearchParams({ client_id: clientId, format: 'json', include: 'musicinfo', audioformat: 'mp32', ...params });
    const d = await json(`https://api.jamendo.com/v3.0/tracks/?${q}`, signal, fetcher);
    if (d.headers?.status !== 'success') throw new Error(d.headers?.error_message || 'Jamendo refused the request');
    return d.results.map(t => ({ key: `jamendo:${t.id}`, source: 'jamendo', title: plain(t.name), artist: plain(t.artist_name), seconds: num(t.duration), isrc: null, year: num(String(t.releasedate ?? '').slice(0, 4)),
      audio: t.audio, page: t.shareurl, licence: readLicence(t.license_ccurl), licenceUrl: t.license_ccurl, genres: t.musicinfo?.tags?.genres ?? [], kbps: 192 })); // mp32 has a varying bit rate, about 192
  };
  return {
    id: 'jamendo', name: 'Jamendo', home: 'https://www.jamendo.com', hosts: ['prod-1.storage.jamendo.com'], ids: /^\d{1,12}$/,
    search: (query, { limit = 20, signal, tag = false } = {}) => ask({ ...(tag ? { fuzzytags: query, order: 'popularity_total', durationbetween: '90_480' } : { search: query }), limit, ccnd: 'false' }, signal),
    get: async (id, { signal } = {}) => (await ask({ id, limit: 1 }, signal))[0] ?? null,
  };
};

// Openverse is a search engine over other platforms. It also lists Jamendo songs, so with withJamendo those keep
// their Jamendo key, merge exactly and are loaded from Jamendo.
export const openverse = (fetcher = fetch, { withJamendo = true } = {}) => {
  const read = t => {
    const jam = withJamendo && t.source === 'jamendo' && String(t.foreign_landing_url).match(/\/track\/(\d+)/)?.[1];
    return { key: jam ? `jamendo:${jam}` : `openverse:${t.id}`, source: jam ? 'jamendo' : 'openverse', title: t.title, artist: t.creator, seconds: t.duration ? t.duration / 1000 : null, isrc: null, year: null,
      audio: t.url, page: t.foreign_landing_url, licence: readLicence(t.license_url), licenceUrl: t.license_url, genres: t.genres ?? [], kbps: t.bit_rate ? t.bit_rate / 1000 : null };
  };
  return {
    id: 'openverse', name: 'Openverse', home: 'https://openverse.org', note: 'This app is made with Openverse but is not endorsed by it.',
    hosts: ['prod-1.storage.jamendo.com', 'upload.wikimedia.org'], ids: /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/,
    async search(query, { limit = 20, signal } = {}) {
      const q = new URLSearchParams({ q: query, category: 'music', license_type: 'modification', page_size: Math.min(20, limit) }); // 20 is the most without an account
      return (await json(`https://api.openverse.org/v1/audio/?${q}`, signal, fetcher)).results.map(read);
    },
    get: async (id, { signal } = {}) => read(await json(`https://api.openverse.org/v1/audio/${id}/`, signal, fetcher)),
  };
};

const text = html => String(html ?? '').replace(/<[^>]*>/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(+n, 0x10ffff))).replace(/&(amp|lt|gt|quot|nbsp);/g, (_, n) => ({ amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' })[n]).replace(/\s+/g, ' ').trim();

// Wikimedia Commons, through the MediaWiki API
export const wikimedia = (fetcher = fetch) => {
  const ask = async (params, signal) => {
    const q = new URLSearchParams({ action: 'query', format: 'json', formatversion: 2, prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiextmetadatafilter: 'LicenseUrl|Artist|ObjectName', ...params });
    const d = await json(`https://commons.wikimedia.org/w/api.php?${q}`, signal, fetcher);
    if (d.error) throw new Error(d.error.info);
    return (d.query?.pages ?? []).filter(p => p.imageinfo?.[0]).sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).filter(p => !/midi/.test(p.imageinfo[0].mime)).map(p => {
      const f = p.imageinfo[0], m = f.extmetadata ?? {}, seconds = num(f.duration), licenceUrl = m.LicenseUrl?.value ?? null;
      return { key: `wikimedia:${p.pageid}`, source: 'wikimedia', title: text(m.ObjectName?.value) || p.title.replace(/^File:|\.[^.]+$/g, ''), artist: text(m.Artist?.value), seconds, isrc: null, year: null,
        audio: f.url, page: f.descriptionurl, licence: readLicence(licenceUrl), licenceUrl, genres: [], kbps: seconds && f.size ? Math.min(320, f.size * 8 / seconds / 1000) : null };
    });
  };
  return {
    id: 'wikimedia', name: 'Wikimedia Commons', home: 'https://commons.wikimedia.org', hosts: ['upload.wikimedia.org'], ids: /^\d{1,12}$/,
    // Most sound on Commons is speech, so "music" is added to the search
    search: (query, { limit = 20, signal } = {}) => ask({ generator: 'search', gsrnamespace: 6, gsrlimit: limit, gsrsearch: `${query} music filetype:audio` }, signal),
    get: async (id, { signal } = {}) => (await ask({ pageids: id }, signal))[0] ?? null,
  };
};

// ccMixter guards its sound files against use by other sites (see README.md). This never works around that, so
// songs will not load until ccMixter allows the server.
export const ccmixter = (fetcher = fetch) => {
  const ask = async (params, signal) => (await json(`https://ccmixter.org/api/query?${new URLSearchParams({ f: 'json', ...params })}`, signal, fetcher)).filter(t => !(t.upload_extra?.nsfw === true || t.upload_extra?.nsfw === '1')).map(t => {
    // A page can also hold separate stems, so take the first file, which is the finished song
    const file = (t.files ?? []).find(f => f.file_format_info?.['default-ext'] === 'mp3'), at = String(file?.file_format_info?.ps ?? '').match(/^(?:(\d+):)?(\d+):(\d\d)$/);
    return { key: `ccmixter:${t.upload_id}`, source: 'ccmixter', title: t.upload_name, artist: t.user_real_name || t.user_name, seconds: at ? (+at[1] || 0) * 3600 + +at[2] * 60 + +at[3] : null, isrc: null, year: null,
      audio: file?.download_url, page: t.file_page_url, licence: readLicence(t.license_url), licenceUrl: t.license_url, genres: String(t.upload_extra?.usertags ?? '').split(',').filter(Boolean).slice(0, 6).map(g => g.replaceAll('_', ' ')), kbps: null };
  });
  return {
    id: 'ccmixter', name: 'ccMixter', home: 'https://ccmixter.org', hosts: ['ccmixter.org'], ids: /^\d{1,12}$/,
    // tags=remix leaves out loose samples and vocals. ccMixter fails on more than 10 at a time.
    search: (query, { limit = 10, signal } = {}) => ask({ tags: 'remix', search: query, limit: Math.min(10, limit) }, signal),
    get: async (id, { signal } = {}) => (await ask({ ids: id }, signal))[0] ?? null,
  };
};

// The platforms this server uses, from its settings
export function connect(env, fetcher = fetch) {
  const wanted = env.MUSIC_SOURCES ? String(env.MUSIC_SOURCES).toLowerCase().split(/[\s,]+/).filter(Boolean) : VERIFIED;
  const agent = `DJApp/0.2${env.APP_CONTACT ? ` (${env.APP_CONTACT})` : ''}`, ask = (u, o = {}) => fetcher(u, { ...o, headers: { 'user-agent': agent, ...o.headers } });
  const jam = wanted.includes('jamendo') && !!env.JAMENDO_CLIENT_ID;
  const all = { jamendo: jam ? jamendo(env.JAMENDO_CLIENT_ID, ask) : null, openverse: openverse(ask, { withJamendo: jam }), wikimedia: wikimedia(ask), ccmixter: ccmixter(ask) };
  return { sources: Object.keys(all).filter(k => all[k] && wanted.includes(k)).map(k => all[k]), ask };
}

export const myMusic = files => ({
  id: 'own',
  async search(query, { limit } = {}) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return files.filter(f => words.every(w => `${f.title} ${f.artist} ${(f.genres ?? []).join(' ')}`.toLowerCase().includes(w))).slice(0, limit)
      .map(f => ({ isrc: null, page: null, genres: [], kbps: null, ...f, key: `own:${f.id}`, source: 'own', licence: ownFile }));
  },
});
