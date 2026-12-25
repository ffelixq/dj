// Heavy maths, kept off the screen's thread so the music and buttons stay smooth.
import { analyse, energy } from './analyse.js';
import { follow, stretch } from './stretch.js';
onmessage = ({ data: { id, job, args } }) => {
  try {
    if (job === 'analyse') { const track = analyse(...args); postMessage({ id, ok: { track, energy: energy(track) } }); }
    else { const r = (job === 'follow' ? follow : stretch)(...args); postMessage({ id, ok: r }, r.out.map(c => c.buffer)); }
  } catch (e) { postMessage({ id, error: e.message }); }
};
