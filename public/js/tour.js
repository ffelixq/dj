// The short walkthrough of the Mix screen. The music keeps playing behind it.
import { $, h } from './ui.js';
const STEPS = [
  ['playing', 'This song is playing now', 'Everyone hears it. The song on the left is always the one that is on.'],
  ['coming', 'This song comes next', 'The app finds songs that suit the one playing. To take another, open Next song further down.'],
  ['picture', 'This is where the songs switch', 'The bright line is this moment. When it reaches the shaded part, the new song takes over.'],
  ['deal', 'It switches by itself', 'Here you can read when and how, and why the app chose the song. Press Mix now to go sooner.'],
  ['outputs', 'Two outputs, for two listeners', 'The speakers are for everyone. Headphones are only for you, so you can hear the next song first.'],
];
let stop = null;
export const touring = () => !!stop;
export function tour(done = () => {}) {
  stop?.(); let i = 0, live = true; const was = document.activeElement, ring = h('div', { className: 'ring', ariaHidden: 'true' }), title = h('h2', { id: 'tour-title', tabIndex: -1 }), text = h('p', { id: 'tour-text' }), count = h('span', { className: 'quiet' });
  const end = () => { if (!live) return; live = false; stop = null; ring.remove(); card.remove(); removeEventListener('keydown', key); was?.isConnected && was.focus?.({ preventScroll: true }); done(); };
  const back = h('button', { onclick: () => go(i - 1) }, 'Back'), next = h('button', { className: 'main', onclick: () => go(i + 1) }), card = h('div', { className: 'tour', role: 'dialog', 'aria-labelledby': 'tour-title', 'aria-describedby': 'tour-text' }, title, text, h('div', { className: 'acts' }, next, back, h('button', { className: 'text', onclick: end }, 'Skip'), count));
  const key = e => { if (e.key === 'Escape') end(); };
  function go(n) {
    if (n >= STEPS.length) return end(); i = n; const [id, a, b] = STEPS[i]; title.textContent = a; text.textContent = b; count.textContent = `${i + 1} of ${STEPS.length}`; back.hidden = !i; next.textContent = i === STEPS.length - 1 ? 'Done' : 'Next'; card.querySelector('.text').hidden = i === STEPS.length - 1;
    const r = $(id).getBoundingClientRect(), tall = card.offsetHeight + 40; if (r.top < 0 || r.bottom + tall > innerHeight) scrollBy({ top: r.top - Math.max(20, innerHeight - r.height - tall), behavior: 'instant' }); title.focus({ preventScroll: true });
  }
  function place() {
    if (!live) return; const target = $(STEPS[i][0]); if (!target.offsetParent) return end(); // another screen was opened
    const r = target.getBoundingClientRect(), pad = 10, x = Math.max(4, r.left - pad), w = Math.min(innerWidth - 4, r.right + pad) - x; Object.assign(ring.style, { left: `${x}px`, top: `${r.top - pad}px`, width: `${w}px`, height: `${r.height + 2 * pad}px` });
    const tall = card.offsetHeight, below = r.bottom + 24, y = below + tall < innerHeight ? below : r.top - tall - 24 > 0 ? r.top - tall - 24 : innerHeight - tall - 12; Object.assign(card.style, { top: `${y}px`, left: `${Math.min(innerWidth - card.offsetWidth - 14, Math.max(14, STEPS[i][0] === 'coming' ? r.right - card.offsetWidth : r.left))}px` }); requestAnimationFrame(place);
  }
  document.body.append(ring, card); addEventListener('keydown', key); stop = end; go(0); place();
}
