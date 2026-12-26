// Starts the app.
import { crowd, keep, music, my, open, set, tube, view } from './state.js';
import { colours, follow } from './theme.js';
import { say } from './ui.js';
import './screen-event.js';
import './screen-music.js';
import './screen-booth.js';
import './screen-crowd.js';
import './screen-board.js';
import './screen-learn.js';
import './screen-youtube.js';
import { tube as decks } from './yt-decks.js';
import { songs } from './yt-songs.js';
import { startOnline } from './online.js';

document.querySelectorAll('[data-view]').forEach(b => { b.onclick = () => view(b.dataset.view); });
colours(document.querySelector('.top nav'), id => { my.prefs.colours = id; keep(); });
window.djApp = { set, music, my, crowd, decks, songs }; // for tests
try { await open(); } catch { say('This browser is not saving data, so your library will be lost when you close the page. Try leaving private mode.'); }
follow(my.prefs.colours);
songs.tell(); view(tube() ? songs.all.length ? 'booth' : 'music' : music.songs.length ? 'booth' : 'event');
// ACCOUNTS=on on the server brings the Account screen back. Otherwise the app belongs to one person, also without a connection.
const mode = await fetch('/api/account').then(r => r.json()).catch(() => ({}));
if (mode.on && !mode.personal) {
  const { startAccount } = await import('./screen-account.js'), b = document.createElement('button'); b.textContent = 'Account'; b.dataset.view = 'account'; b.onclick = () => view('account'); document.querySelector('.top nav').append(b); startAccount();
} else startOnline();
