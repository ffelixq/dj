// Small helpers shared by every screen.
import { KEYS } from './analyse.js';
import { licenceName, platform } from './library.js';

export const $ = id => document.getElementById(id);
export const h = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) k.startsWith('on') ? e.addEventListener(k.slice(2), v) : k in e && k !== 'list' ? e[k] = v : e.setAttribute(k, v); e.append(...kids.flat().filter(k => k !== null && k !== undefined && k !== false)); return e; };
export const time = s => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
export const sentence = list => { const s = list.join(', '); return s && s[0].toUpperCase() + s.slice(1) + '.'; };
export const lively = e => (e < .38 ? 'calm' : e < .62 ? 'medium energy' : 'high energy');
export const facts = s => `${s.track.bpm.toFixed(0)} BPM, ${KEYS[s.track.key[0]]} ${s.track.key[1] ? 'minor' : 'major'}, ${lively(s.energy)}`;
export const link = (text, url) => (/^https?:\/\//.test(url ?? '') ? h('a', { href: url, target: '_blank', rel: 'noopener' }, text) : text);
export const credit = s => (s.source !== 'own' ? [s.artist || 'Artist not named', s.by && s.by !== s.artist && ` (credited as ${s.by})`, ', ', link(licenceName(s.licence), s.licenceUrl), ', ', link(`on ${platform(s)}`, s.page)].filter(Boolean) : [s.artist || 'Your file']);
export const say = t => { $('note').textContent = t ?? ''; };

