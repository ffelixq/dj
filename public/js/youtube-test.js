// Finds out what two official YouTube players can do together in this browser. It uses only the controls YouTube documents.
import { $ } from './ui.js';
const HITS = [['Blinding Lights', '4NRXx6U8ABQ'], ['Shape of You', 'JGwWNGJdvx8'], ['Uptown Funk', 'OPf0YbXqDm0'], ['Get Lucky', '5NV6Rdv1a3I'], ['One More Time', 'FGBhQbmPwH8'], ['Levitating', 'TUVcZfQe-Kw'], ['Flowers', 'G7KNmW9a75Y'], ['Titanium', 'JRfuAukYTKg'], ['Wake Me Up', 'IcrbM1l_BoI'], ['Billie Jean', 'Zi_XLOBDo_Y'], ['Despacito', 'kJQP7kiw5Fk'], ['Rolling in the Deep', 'rYEDA3JcQqw']];
const FIRST = 'FGBhQbmPwH8', SECOND = '5NV6Rdv1a3I', out = [], wait = ms => new Promise(ok => setTimeout(ok, ms)), say = t => { $('told').textContent = t; }, note = t => out.push(t);
const errors = []; let step = 0, a, b;
const make = (id, video) => new Promise(ok => { const p = new YT.Player(id, { videoId: video, width: '100%', height: '100%', playerVars: { playsinline: 1, origin: location.origin }, events: { onReady: () => ok(p), onError: e => errors.push([id, e.data]), onAutoplayBlocked: () => note(`Autoplay was blocked in the ${id === 'one' ? 'first' : 'second'} player`) } }); });
const until = async (test, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (test()) return true; await wait(200); } return false; };
// Playing for real: the state says so and the time moves, which it does not during an ad
async function moving(p, ms) { let was = p.getCurrentTime(); return until(() => { const now = p.getCurrentTime(), on = p.getPlayerState() === 1 && now > was + .1; was = now; return on; }, ms); }
const ready = t => { $('go').textContent = t; $('go').disabled = false; };

globalThis.onYouTubeIframeAPIReady = async () => { clearTimeout(slow); [a, b] = await Promise.all([make('one', FIRST), make('two', SECOND)]); say('Ready'); ready('1. Play the first song'); };
const slow = setTimeout(() => say('YouTube did not load. Check your connection, or an ad blocker may be stopping it.'), 15000);
const api = document.createElement('script'); api.src = 'https://www.youtube.com/iframe_api'; api.onerror = () => { clearTimeout(slow); say('YouTube could not be loaded. An ad blocker may be stopping it.'); }; document.head.append(api);

async function first() {
  a.setVolume(100); a.playVideo(); say('Starting the first song. If an ad plays, wait for it or skip it.');
  if (!await moving(a, 90000)) { note(`First song did not play. Errors: ${JSON.stringify(errors)}`); return finish('The first song did not play. Copy the result below.'); }
  const rates = a.getAvailablePlaybackRates(); a.setPlaybackRate(1.03); await wait(900); note(`Speeds offered: ${rates.join(', ')}. Asked for 1.03, got ${a.getPlaybackRate()}`); a.setPlaybackRate(1); say('The first song is playing. Now fade in the second one.'); ready('2. Fade to the second song');
}
async function fade() {
  b.setVolume(0); b.playVideo(); say('Starting the second song. If an ad plays in it, wait for it or skip it.');
  const on = await moving(b, 90000); if (!on) { note(`Second song did not play next to the first. Errors: ${JSON.stringify(errors)}`); say('The second song did not start.'); $('heard').hidden = false; return; }
  say('Fading. Listen for both songs.'); let both = 0, low = 100; const N = 40, was = [a.getCurrentTime(), b.getCurrentTime()];
  for (let i = 0; i <= N; i++) { const x = i / N * Math.PI / 2; a.setVolume(Math.round(100 * Math.cos(x))); b.setVolume(Math.round(100 * Math.sin(x))); await wait(200); if (a.getPlayerState() === 1 && b.getPlayerState() === 1) both++; low = Math.min(low, a.getVolume()); }
  note(`Both players said they were playing for ${both} of ${N + 1} checks. First moved ${(a.getCurrentTime() - was[0]).toFixed(1)} s, second ${(b.getCurrentTime() - was[1]).toFixed(1)} s, in about 8 s`); note(`Volume at the end: first ${a.getVolume()}, second ${b.getVolume()}, lowest ${low}`);
  a.pauseVideo(); const t = b.getCurrentTime(); b.seekTo(60, true); await wait(1500); note(`Jumped to 60 s, landed at ${(b.getCurrentTime() - 1.5).toFixed(1)} s, from ${t.toFixed(1)} s`); say('The fade is done. What did you hear?'); $('heard').hidden = false;
}
$('heard').onclick = e => { const t = e.target.dataset.heard; if (!t) return; note(`Heard: ${t}`); $('heard').hidden = true; b.pauseVideo(); say(`Now the app checks ${HITS.length} well-known songs, without sound.`); ready('3. Check the well-known songs'); step = 2; };
async function check() {
  const bad = [], late = []; a.mute(); for (const [i, [name, id]] of HITS.entries()) { say(`Checking ${i + 1} of ${HITS.length}: ${name}`); errors.length = 0; a.loadVideoById(id); await wait(300); const ok = await until(() => errors.length || a.getPlayerState() === 1, 8000); if (errors.length) bad.push(`${name} (${errors[0][1]})`); else if (!ok) late.push(name); }
  a.stopVideo(); a.unMute(); note(`Well-known songs that play here: ${HITS.length - bad.length - late.length} of ${HITS.length}${bad.length ? `. Refused: ${bad.join(', ')}` : ''}${late.length ? `. Did not start in 8 s: ${late.join(', ')}` : ''}`); finish('Done. Copy the result and paste it in our chat.');
}
function finish(t) { say(t); $('go').hidden = true; $('result').textContent = [...out, `Browser: ${navigator.userAgent}, touch points ${navigator.maxTouchPoints}`].join('\n'); $('done').hidden = false; $('done').scrollIntoView({ block: 'nearest' }); }
$('go').onclick = () => { $('go').disabled = true; [first, fade, check][step++](); };
$('copy').onclick = async () => { try { await navigator.clipboard.writeText($('result').textContent); say('Copied. Paste it in our chat.'); } catch { getSelection().selectAllChildren($('result')); say('Press copy on your keyboard, then paste it in our chat.'); } };
