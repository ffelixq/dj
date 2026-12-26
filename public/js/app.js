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
import { startAccount } from './screen-account.js';

document.querySelectorAll('[data-view]').forEach(b => { b.onclick = () => view(b.dataset.view); });
colours(document.querySelector('.top nav'), id => { my.prefs.colours = id; keep(); });
window.djApp = { set, music, my, crowd }; // for tests
try { await open(); } catch { say('This browser is not saving data, so your library will be lost when you close the page. Try leaving private mode.'); }
follow(my.prefs.colours);
view(music.songs.length ? 'booth' : 'event');
startAccount();
