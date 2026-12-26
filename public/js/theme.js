// The colours of theme.css: tint('now') for drawing on a canvas, and the menu that changes the set.
import { h } from './ui.js';

const SETS = [['neon', 'Neon club', '#FF5CA8', '#54D1FF'], ['midnight', 'Midnight city', '#FFB547', '#8EA6FF'], ['demo', 'Demo colours', '#6C8BFF', '#FF7043'], ['red', 'Red room', '#FF5A4F', '#FFD08A']];
export const FONT = "'Red Hat Display', Verdana, sans-serif";
let seen = {};
export const tint = name => seen[name] ??= getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
const root = () => document.documentElement, current = () => (SETS.some(s => s[0] === root().dataset.theme) ? root().dataset.theme : 'neon');

function choose(id, save = true) {
  root().dataset.theme = id; seen = {}; if (save) try { localStorage.setItem('dj-colours', id); } catch { /* it lasts until the page closes */ }
  dispatchEvent(new Event('resize')); // drawings that stand still are drawn again, as when the window changes
  for (const b of document.querySelectorAll('#coloursets button')) b.setAttribute('aria-pressed', String(b.dataset.set === id));
}
const swatch = (a, b) => h('span', { className: 'swatch', ariaHidden: 'true', style: `background:linear-gradient(90deg, ${a} 50%, ${b} 50%)` });
// The account may bring a choice made on another device
export const follow = id => { if (id !== current() && SETS.some(s => s[0] === id)) choose(id); };
// The "Colours" button after the main menu
export function colours(place, picked) {
  const button = h('button', { type: 'button', id: 'colours', ariaExpanded: 'false', 'aria-controls': 'coloursets', onclick: () => show(menu.hidden) }, swatch('var(--now)', 'var(--next)'), h('span', { className: 'word' }, 'Colours'));
  const menu = h('div', { id: 'coloursets', role: 'group', ariaLabel: 'Colours', hidden: true }, SETS.map(([id, name, a, b]) => h('button', { type: 'button', 'data-set': id, ariaPressed: String(id === current()), onclick: () => { choose(id); picked(id); show(false); button.focus(); } }, swatch(a, b), name)));
  const box = h('div', { className: 'colours' }, button, menu), show = on => { menu.hidden = !on; button.ariaExpanded = String(on); if (on) menu.querySelector('[aria-pressed=true]').focus(); };
  place.after(box);
  // The board listens for keys on the whole page, so Escape is caught first
  addEventListener('keydown', e => { if (e.key === 'Escape' && !menu.hidden) { e.stopPropagation(); show(false); button.focus(); } }, true);
  addEventListener('pointerdown', e => { if (!menu.hidden && !box.contains(e.target)) show(false); }, true);
  box.addEventListener('focusout', e => { if (e.relatedTarget && !box.contains(e.relatedTarget)) show(false); });
  addEventListener('storage', e => { if (e.key === 'dj-colours' && SETS.some(s => s[0] === e.newValue)) choose(e.newValue, false); }); // changed in another tab
}
