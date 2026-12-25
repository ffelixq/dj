// Makes and studies a practice sound away from the screen's thread.
import { analyse, energy } from './analyse.js';
import { half, make, SOUNDS } from './lessons.js';
onmessage = ({ data: name }) => { try { const x = make(SOUNDS[name]), track = analyse(half(x)); postMessage({ name, x, track, energy: energy(track) }, [x.buffer]); } catch (e) { postMessage({ name, error: e.message }); } };
