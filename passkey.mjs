// Checks passkeys (WebAuthn Level 3, sections 7.1 and 7.2) with the crypto built into the server.
// No attestation is asked for, so the maker of the device is neither checked nor kept.
export const enc = b => btoa(Array.from(new Uint8Array(b), c => String.fromCharCode(c)).join('')).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
export const dec = s => { if (typeof s !== 'string' || !/^[\w-]*$/.test(s) || s.length > 20000) throw new Error('bad base64url'); return Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0)); };
export const sha = async v => new Uint8Array(await crypto.subtle.digest('SHA-256', typeof v === 'string' ? new TextEncoder().encode(v) : v));
export const ALGS = [-7, -257]; // ES256, and RS256 for Windows Hello
const must = (ok, why) => { if (!ok) throw new Error(why); };
const equal = (a, b) => a.length === b.length && a.reduce((d, v, i) => d | v ^ b[i], 0) === 0;

// The small part of CBOR that passkeys use. Returns [value, next position].
export function cbor(b, at = 0, depth = 0) {
  must(at < b.length && depth < 6, 'bad cbor');
  const major = b[at] >> 5, low = b[at] & 31; at++;
  let n = low;
  if (low >= 24) { must(low <= 26, 'bad cbor'); const size = 1 << (low - 24); must(at + size <= b.length, 'bad cbor'); n = 0; for (let i = 0; i < size; i++) n = n * 256 + b[at++]; }
  if (major === 0) return [n, at];
  if (major === 1) return [-1 - n, at];
  if (major === 2 || major === 3) { must(at + n <= b.length, 'bad cbor'); const v = b.slice(at, at + n); return [major === 2 ? v : new TextDecoder().decode(v), at + n]; }
  if (major === 4) { const list = []; for (let i = 0; i < n; i++) { const [v, next] = cbor(b, at, depth + 1); list.push(v); at = next; } return [list, at]; }
  if (major === 5) { const map = new Map(); for (let i = 0; i < n; i++) { const [k, a] = cbor(b, at, depth + 1), [v, next] = cbor(b, a, depth + 1); must(!map.has(k), 'bad cbor'); map.set(k, v); at = next; } return [map, at]; }
  must(major === 7 && low >= 20 && low <= 22, 'bad cbor'); return [low === 22 ? null : low === 21, at];
}

function publicKey(cose) {
  const alg = cose.get(3), kty = cose.get(1);
  if (alg === -7) { const x = cose.get(-2), y = cose.get(-3); must(kty === 2 && cose.get(-1) === 1 && x?.length === 32 && y?.length === 32, 'bad key'); return { kty: 'EC', crv: 'P-256', x: enc(x), y: enc(y) }; }
  must(alg === -257 && kty === 3, 'algorithm not offered'); const n = cose.get(-1), e = cose.get(-2);
  must(n?.length >= 256 && n.length <= 512 && e?.length >= 1 && e.length <= 8, 'bad key'); return { kty: 'RSA', n: enc(n), e: enc(e) };
}
const load = jwk => crypto.subtle.importKey('jwk', jwk, jwk.kty === 'EC' ? { name: 'ECDSA', namedCurve: 'P-256' } : { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);

// ES256 signatures arrive as ASN.1, and the built-in check wants the two plain numbers
export function plainSignature(b) {
  must(b[0] === 0x30 && b[1] === b.length - 2 && b.length <= 72, 'bad signature'); const out = new Uint8Array(64); let at = 2;
  for (const end of [32, 64]) {
    const size = b[at + 1]; must(b[at] === 2 && size >= 1 && size <= 33 && at + 2 + size <= b.length, 'bad signature');
    let v = b.slice(at + 2, at + 2 + size); if (v[0] === 0 && v.length > 1) v = v.slice(1); must(v.length <= 32, 'bad signature'); out.set(v, end - v.length); at += 2 + size;
  }
  must(at === b.length, 'bad signature'); return out;
}

// What the browser says it did. The challenge is looked up by the caller, once.
export function readClient(json, type, origin) {
  const c = JSON.parse(new TextDecoder().decode(json));
  must(c.type === type, 'wrong type'); must(c.origin === origin, 'wrong origin'); must(!c.crossOrigin && c.topOrigin === undefined, 'inside another site');
  must(typeof c.challenge === 'string' && c.challenge.length >= 22, 'no challenge'); return c.challenge;
}
async function readData(b, rpId) {
  must(b.length >= 37, 'short data'); must(equal(b.slice(0, 32), await sha(rpId)), 'wrong site');
  const f = b[32]; must(f & 1, 'nobody present'); must(f & 4, 'person not verified'); must(f & 8 || !(f & 16), 'bad backup flags');
  return { synced: !!(f & 8), more: !!(f & 64), counter: new DataView(b.buffer, b.byteOffset).getUint32(33) };
}
export async function checkNew({ rawId, attestation, rpId }) {
  const [map, end] = cbor(attestation); must(map instanceof Map && end === attestation.length, 'bad attestation');
  const b = map.get('authData'); must(b instanceof Uint8Array, 'no data'); const d = await readData(b, rpId); must(d.more && b.length > 55, 'no key');
  const size = b[53] * 256 + b[54]; must(size >= 1 && size <= 1023 && equal(b.slice(55, 55 + size), rawId), 'wrong id');
  const [cose] = cbor(b, 55 + size); must(cose instanceof Map, 'bad key'); const key = publicKey(cose); await load(key);
  return { key, counter: d.counter, synced: d.synced };
}
export async function checkUse({ data, clientJson, signature, key, counter, synced, rpId }) {
  const d = await readData(data, rpId), hash = await sha(clientJson), signed = new Uint8Array(data.length + 32); signed.set(data); signed.set(hash, data.length);
  must(d.synced === !!synced, 'backup type changed');
  const how = key.kty === 'EC' ? { name: 'ECDSA', hash: 'SHA-256' } : 'RSASSA-PKCS1-v1_5';
  must(await crypto.subtle.verify(how, await load(key), key.kty === 'EC' ? plainSignature(signature) : signature, signed), 'wrong signature');
  // A passkey that lives on one device must count up. Copies in a password manager do not count together, so theirs is not judged.
  must(synced || !d.counter && !counter || d.counter > counter, 'old counter');
  return d.counter;
}
