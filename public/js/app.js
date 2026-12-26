// Starts the app.
import { crowd, keep, music, my, open, set, view } from './state.js';
import { colours, follow } from './theme.js';
import { say } from './ui.js';
import './screen-event.js';
import './screen-music.js';
import './screen-booth.js';
import './screen-crowd.js';
import './screen-board.js';
import './screen-learn.js';
import { startOnline } from './online.js';

document.querySelectorAll('[data-view]').forEach(b => { b.onclick = () => view(b.dataset.view); });
colours(document.querySelector('.top nav'), id => { my.prefs.colours = id; keep(); });
// Spotify has a page of its own, because its songs may not sound together with the decks
document.getElementById('spotify').onclick = () => { if (set.state !== 'playing' || confirm('This stops the set that is playing. Open Spotify?')) location.href = 'spotify.html'; };
const sound = 'BroadcastChannel' in window ? new BroadcastChannel('dj-sound') : null; let was = '';
if (sound) { sound.onmessage = ({ data }) => { if (data === 'spotify' && set.state === 'playing') { set.pause(); say('Paused, because Spotify is playing in another tab.'); } }; set.addEventListener('change', () => { if (set.state !== was && set.state === 'playing') sound.postMessage('decks'); was = set.state; }); }
window.djApp = { set, music, my, crowd }; // for tests
try { await open(); } catch { say('This browser is not saving data, so your library will be lost when you close the page. Try leaving private mode.'); }
follow(my.prefs.colours);
view(music.songs.length ? 'booth' : 'event');
// ACCOUNTS=on on the server brings the Account screen back. Otherwise the app belongs to one person, also without a connection.
const mode = await fetch('/api/account').then(r => r.json()).catch(() => ({}));
if (mode.on && !mode.personal) {
  const { startAccount } = await import('./screen-account.js'), b = document.createElement('button'); b.textContent = 'Account'; b.dataset.view = 'account'; b.onclick = () => view('account'); document.querySelector('.top nav').append(b); startAccount();
} else startOnline();
