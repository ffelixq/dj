// The two outputs: speakers for everyone, and headphones for the DJ. Either two devices, or one socket with a DJ split cable.
export const canPick = typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype;
// Where only the DJ listens: a device, 'split' for the right side of a split cable, or '' when headphones are not set up
export const ears = p => (p.split ? 'split' : canPick && p.sink || '');

// One side of the output on its own, in mono: 0 is left, 1 is right
export function side(ctx, i) {
  const one = ctx.createGain(), both = ctx.createChannelMerger(2); one.channelCount = 1; one.channelCountMode = 'explicit'; one.channelInterpretation = 'speakers';
  one.connect(both, 0, i); both.connect(ctx.destination); return one;
}
// Points a sound at the headphones, and returns what to connect it to
export async function toEars(ctx, to) {
  if (to === 'split') return side(ctx, 1);
  if (to) try { await ctx.setSinkId(to); } catch { throw new Error('Your headphones are not connected. Connect them, or choose them again.'); }
  return ctx.destination;
}

// The outputs of this computer. Browsers only give their names after the microphone was allowed once. It is turned off straight away.
export async function outputs(ask = false) {
  const m = globalThis.navigator?.mediaDevices, look = async () => (await m.enumerateDevices()).filter(d => d.kind === 'audiooutput'); if (!m?.enumerateDevices) return [];
  let all = await look(); if (ask && !all.some(d => d.label)) { (await m.getUserMedia({ audio: true })).getTracks().forEach(t => t.stop()); all = await look(); }
  return all.filter(d => d.label && d.deviceId);
}
export const choices = all => all.filter(d => !['default', 'communications'].includes(d.deviceId));
// Do the room and the headphones come out of the same thing? The computer's usual output is also in the list under its own name.
export function same(all, { room = '', sink = '', split = false }) {
  if (split || !sink) return false; if (room) return room === sink;
  const usual = all.find(d => d.deviceId === 'default'), mine = all.find(d => d.deviceId === sink); return !!usual && !!mine && (usual.groupId ? usual.groupId === mine.groupId : usual.label.endsWith(mine.label));
}
// Two short notes, to check that an output is the right one
export async function test(to, room = '') {
  const ctx = new AudioContext(); try {
    if (to === 'room' && room && canPick) await ctx.setSinkId(room); const out = to === 'room' ? ctx.destination : to === 'left' ? side(ctx, 0) : await toEars(ctx, to); await ctx.resume();
    [523, 784].forEach((f, i) => { const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + .1 + i * .35; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.25, t + .02); g.gain.linearRampToValueAtTime(0, t + .3); o.connect(g).connect(out); o.start(t); o.stop(t + .32); });
    setTimeout(() => ctx.close(), 1200);
  } catch (e) { ctx.close(); throw e; }
}
