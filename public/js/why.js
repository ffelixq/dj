// Plain sentences about the next song: why it was chosen, and what will happen in the switch.
const SAY = { 'same speed': 'it has the same speed', 'notes fit closely': 'its notes fit this song', 'notes fit fairly well': 'its notes fit fairly well', 'lifts the energy': 'it lifts the energy', 'cools things down': 'it cools things down', 'keeps the energy where you want it': 'it keeps the energy where you want it', 'on your must-play list': 'it is on your must-play list', 'one of your favourites': 'it is one of your favourites' };
const BUT = { 'notes may clash': 'the notes may clash', 'more energetic than planned': 'it has more energy than planned', 'calmer than planned': 'it is calmer than planned' };
const join = l => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`), big = s => s && s[0].toUpperCase() + s.slice(1);
export function chosen(reasons = [], byApp = true) {
  const good = [], but = [];
  for (const r of reasons) {
    if (BUT[r]) but.push(BUT[r]); else if (/% apart/.test(r)) but.push('the speeds are too far apart to blend'); else if (/% speed change$/.test(r)) good.push('its speed is close');
    else good.push(SAY[r] ?? (/suits this event$/.test(r) ? r : `it is ${r}`));
  }
  const top = join(good.slice(0, 3)), who = byApp ? top ? `The app chose it because ${top}.` : 'The app chose it as the best fit in your library.' : `You chose it.${top ? ` ${big(top)}.` : ''}`; return `${who}${but.length ? ` ${big(join(but))}.` : ''}`;
}
export function how(style, seconds) {
  const s = Math.max(1, Math.round(seconds)), long = `for about ${s} ${s === 1 ? 'second' : 'seconds'}`;
  return { bass: `Both songs play together ${long}. The bass moves from the old song to the new one halfway.`, instrumental: `The singing stops, then both songs play together ${long}.`, fade: `One song fades out while the other fades in, ${long}.`, filter: `The old song thins out while the new one fills in, ${long}.`, echo: 'The old song echoes away while the new one starts.', cut: 'The old song stops and the new one starts on the same beat.', hand: 'Both songs start playing together, then you slide the crossfader.' }[style] ?? '';
}
