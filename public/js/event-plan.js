// The night in one picture and one sentence, for the Event screen. Pure logic, so it is easy to test.
import { AGES, planned } from './choose.js';

export const LENGTHS = { 30: '30 minutes', 60: '1 hour', 120: '2 hours', 240: '4 hours' };
// The planned energy, 0 to 1, at evenly spaced points through the set. The same plan ranks the next songs.
export const night = (event, points) => Array.from({ length: points }, (_, i) => planned(event, i / (points - 1)));

const small = g => (/[A-Z&].*[A-Z&]|^Latin/.test(g) ? g : g.toLowerCase());
const list = names => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
const MOVES = { build: 'building up over', steady: 'at a steady energy for', waves: 'rising and falling over', down: 'winding down over' };
export function summary(event) {
  const g = event.genres ?? [], shown = (g.length > 4 ? [...g.slice(0, 3), `${g.length - 3} more`] : g).map((x, i) => (i ? small(x) : x)), age = AGES[event.age] ?? AGES.mixed;
  const people = !age.age ? 'mixed ages' : /^\d/.test(age.name) ? `ages ${age.name}` : `${age.name.toLowerCase()}s`;
  return `${list(shown) || 'Any music'}${event.clean ? ', clean songs only,' : ''} for ${event.paid ? 'a paid event with ' : ''}${people}, ${MOVES[event.shape] ?? MOVES.build} ${LENGTHS[event.minutes] ?? `${event.minutes} minutes`}.`;
}
