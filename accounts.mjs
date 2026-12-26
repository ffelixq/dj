// Copies a library between devices. Two ways to run it:
// - Personal (the default): one owner. The passcode in worker.mjs is the only lock, and nobody signs in.
// - ACCOUNTS=on: many people, each with passkeys and sessions.
// Sound files are kept apart, see files.mjs.
// Needs a Cloudflare D1 database as env.DB (see migrations/). Without it, the app works and accounts stay off.
import { ALGS, checkNew, checkUse, dec, enc, readClient, sha } from './passkey.mjs';

const MIN = 60e3, DAY = 864e5, COOKIE = '__Host-dj';
export const LIMITS = { challenge: 5 * MIN, session: 60 * DAY, confirm: 10 * MIN, sessions: 20, passkeys: 10, signupsADay: 100, tries: 40, records: 25, record: 120e3, body: 1.5e6, items: 5000, rows: 15000, bytes: 25e6, ownerBytes: 200e6 };
const random = n => enc(crypto.getRandomValues(new Uint8Array(n))), hash = async s => enc(await sha(s));
class Stop extends Error { constructor(status, message, more) { super(message); this.status = status; this.more = more; } }
const need = (ok, status, message, more) => { if (!ok) throw new Stop(status, message, more); };
const send = (body, cookie) => { const headers = new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); if (cookie) headers.append('set-cookie', cookie); return new Response(JSON.stringify(body), { headers }); };
const cookie = (value, seconds) => `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${seconds}`;

// Counts per running copy of the app, so this only slows down abuse
const hits = new Map();
function slow(key, most) { const now = Date.now(), list = (hits.get(key) ?? []).filter(t => now - t < MIN); need(list.length < most, 429, 'Too many tries. Wait a minute.'); list.push(now); if (hits.size > 5000) hits.clear(); hits.set(key, list); }

// 24 letters and numbers (120 random bits), without I, L, O and U
const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const newCode = () => { const b = crypto.getRandomValues(new Uint8Array(24)); return [...b].map(v => LETTERS[v & 31]).join('').match(/.{4}/g).join('-'); };
const codeHash = s => hash('recovery ' + String(s ?? '').toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/[^0-9A-Z]/g, ''));
const cleanName = s => String(s ?? '').normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').trim();

async function read(req) {
  need(Number(req.headers.get('content-length') ?? 0) <= LIMITS.body, 413, 'That is too much at once.');
  const text = await req.text(); need(text.length <= LIMITS.body, 413, 'That is too much at once.');
  try { const b = JSON.parse(text); if (b && typeof b === 'object' && !Array.isArray(b)) return b; } catch { /* answered below */ }
  throw new Stop(400, 'That request could not be read.');
}

// The one person of a personal app. The row is made on first use. Its recovery value matches no code, because real ones are hashes.
const OWNER = 'owner';
async function owner(db) {
  const row = () => db.prepare('SELECT * FROM users WHERE id = ?').bind(OWNER).first(); const me = await row(); if (me) return me;
  await db.prepare('INSERT OR IGNORE INTO users (id, name, created, recovery, recovery_made) VALUES (?, ?, ?, ?, ?)').bind(OWNER, 'Owner', Date.now(), OWNER, Date.now()).run(); return row();
}
async function whoIs(req, db) {
  const token = (req.headers.get('cookie') ?? '').split(/;\s*/).find(c => c.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
  if (!/^[\w-]{43}$/.test(token ?? '')) return null;
  return db.prepare('SELECT s.hash, s.passkey_id, s.confirmed, u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.hash = ? AND s.expires > ?').bind(await hash(token), Date.now()).first();
}
const profile = async (db, me) => ({ on: true, user: { id: me.id, name: me.name, created: me.created, recoveryMade: me.recovery_made, items: me.items, bytes: me.bytes },
  passkeys: (await db.prepare('SELECT id, synced, created, used FROM passkeys WHERE user_id = ? ORDER BY created').bind(me.id).all()).results.map(p => ({ ...p, synced: !!p.synced, here: p.id === me.passkey_id })) });

async function challenge(db, kind, userId = null, data = null) {
  const value = random(32), now = Date.now();
  await db.batch([db.prepare('DELETE FROM challenges WHERE expires < ?').bind(now), db.prepare('INSERT INTO challenges (hash, kind, user_id, expires, data) VALUES (?, ?, ?, ?, ?)').bind(await hash(value), kind, userId, now + LIMITS.challenge, data)]);
  return value;
}
// Takes the challenge out of the database before anything else, so it can only ever be tried once
async function spend(db, value, kinds) {
  const row = await db.prepare('DELETE FROM challenges WHERE hash = ? RETURNING kind, user_id, expires, data').bind(await hash(value)).first();
  need(row && kinds.includes(row.kind) && row.expires > Date.now(), 400, 'That took too long or was already used. Try again.'); return row;
}
const refused = e => { if (e instanceof Stop) throw e; console.warn('passkey refused:', e.message); throw new Stop(400, e.message === 'old counter' ? 'This passkey looks like an old copy, so it was refused. Use another passkey or your recovery code.' : 'That passkey could not be checked. Try again.'); };

async function newPasskey(db, site, cred, kinds) {
  try {
    const row = await spend(db, readClient(dec(cred?.response?.clientDataJSON), 'webauthn.create', site.origin), kinds), rawId = dec(cred.id);
    const made = await checkNew({ rawId, attestation: dec(cred.response.attestationObject), rpId: site.rpId });
    need(!await db.prepare('SELECT 1 AS x FROM passkeys WHERE id = ?').bind(enc(rawId)).first(), 409, 'That passkey is already in use.');
    return { row, id: enc(rawId), ...made };
  } catch (e) { return refused(e); }
}
async function usePasskey(db, site, cred, kind) {
  try {
    const clientJson = dec(cred?.response?.clientDataJSON), row = await spend(db, readClient(clientJson, 'webauthn.get', site.origin), [kind]), id = enc(dec(cred.id));
    const key = await db.prepare('SELECT * FROM passkeys WHERE id = ?').bind(id).first();
    need(key && (!row.user_id || row.user_id === key.user_id), 404, 'That passkey does not belong to an account here. It may have been removed.', { unknown: id });
    if (cred.response.userHandle) need(enc(dec(cred.response.userHandle)) === key.user_id, 400, 'That passkey could not be checked. Try again.');
    const counter = await checkUse({ data: dec(cred.response.authenticatorData), clientJson, signature: dec(cred.response.signature), key: JSON.parse(key.key), counter: key.counter, synced: key.synced, rpId: site.rpId });
    // Two uses of one count cannot both pass
    const r = await db.prepare('UPDATE passkeys SET counter = ?, used = ? WHERE id = ? AND counter = ?').bind(counter, Date.now(), id, key.counter).run();
    need(r.meta.changes === 1, 409, 'That passkey was just used somewhere else. Try again.'); return key;
  } catch (e) { return refused(e); }
}
const addKey = (db, k, userId) => db.prepare('INSERT INTO passkeys (id, user_id, key, counter, synced, created) VALUES (?, ?, ?, ?, ?, ?)').bind(k.id, userId, JSON.stringify(k.key), k.counter, k.synced ? 1 : 0, Date.now());
// Returns the statements that start a session, and the cookie for it
async function session(db, userId, passkeyId) {
  const token = random(32), now = Date.now();
  return { cookie: cookie(token, LIMITS.session / 1000), hash: await hash(token), steps: [db.prepare('DELETE FROM sessions WHERE expires < ? AND user_id = ?').bind(now, userId),
    db.prepare('INSERT INTO sessions (hash, user_id, passkey_id, created, expires, confirmed) VALUES (?, ?, ?, ?, ?, ?)').bind(await hash(token), userId, passkeyId, now, now + LIMITS.session, now),
    db.prepare('DELETE FROM sessions WHERE user_id = ?1 AND hash NOT IN (SELECT hash FROM sessions WHERE user_id = ?1 ORDER BY created DESC, rowid DESC LIMIT ?2)').bind(userId, LIMITS.sessions)] };
}
const meAfter = async (db, h) => db.prepare('SELECT s.hash, s.passkey_id, s.confirmed, u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.hash = ?').bind(h).first();

const creation = (site, value, user, exclude = []) => ({ challenge: value, rp: { id: site.rpId, name: 'DJ app' }, user: { id: user.id, name: user.name, displayName: user.name }, pubKeyCredParams: ALGS.map(alg => ({ type: 'public-key', alg })), timeout: LIMITS.challenge, attestation: 'none',
  excludeCredentials: exclude.map(id => ({ type: 'public-key', id })), authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' } });
const asking = (site, value, allow = []) => ({ challenge: value, rpId: site.rpId, timeout: LIMITS.challenge, userVerification: 'required', allowCredentials: allow.map(id => ({ type: 'public-key', id })) });
const keyIds = async (db, id) => (await db.prepare('SELECT id FROM passkeys WHERE user_id = ?').bind(id).all()).results.map(p => p.id);
const goodName = s => { const n = cleanName(s); need(n && n.length <= 40, 400, 'Choose a name of 1 to 40 letters.'); return n; };

// Each action gets { db, site, body, me, ip }. Those in `signedIn` need a session, those in `sure` need a passkey used in the last few minutes.
const actions = {
  async 'signup/start'({ db, site, body }) {
    const name = goodName(body.name), { n } = await db.prepare('SELECT COUNT(*) AS n FROM users WHERE created > ?').bind(Date.now() - DAY).first();
    need(n < LIMITS.signupsADay, 429, 'Too many new accounts today. Try again tomorrow. The app works without one.');
    const id = random(16); return { publicKey: creation(site, await challenge(db, 'signup', id), { id, name }) };
  },
  async 'signup/finish'({ db, site, body }) {
    const name = goodName(body.name), k = await newPasskey(db, site, body.credential, ['signup']), id = k.row.user_id, code = newCode(), s = await session(db, id, k.id), now = Date.now();
    await db.batch([db.prepare('INSERT INTO users (id, name, created, recovery, recovery_made) VALUES (?, ?, ?, ?, ?)').bind(id, name, now, await codeHash(code), now), addKey(db, k, id), ...s.steps]);
    return { ...await profile(db, await meAfter(db, s.hash)), code, cookie: s.cookie };
  },
  async 'signin/start'({ db, site }) { return { publicKey: asking(site, await challenge(db, 'signin')) }; },
  async 'signin/finish'({ db, site, body, me }) {
    const k = await usePasskey(db, site, body.credential, 'signin'), s = await session(db, k.user_id, k.id);
    await db.batch([...(me ? [db.prepare('DELETE FROM sessions WHERE hash = ?').bind(me.hash)] : []), ...s.steps]);
    return { ...await profile(db, await meAfter(db, s.hash)), cookie: s.cookie };
  },
  async 'recover/start'({ db, site, body, ip }) {
    slow(`recover ${ip}`, 10); const h = await codeHash(body.code), u = await db.prepare('SELECT id, name FROM users WHERE recovery = ?').bind(h).first();
    need(u, 404, 'That recovery code is not right, or it was already used.'); return { publicKey: creation(site, await challenge(db, 'recover', u.id, h), u, await keyIds(db, u.id)) };
  },
  // The code works once. Every other session ends, because a device may have been lost.
  async 'recover/finish'({ db, site, body }) {
    const k = await newPasskey(db, site, body.credential, ['recover']), id = k.row.user_id, code = newCode(), fresh = await codeHash(code), s = await session(db, id, k.id), now = Date.now();
    const [r] = await db.batch([db.prepare('UPDATE users SET recovery = ?, recovery_made = ? WHERE id = ? AND recovery = ?').bind(fresh, now, id, k.row.data),
      db.prepare('INSERT INTO passkeys (id, user_id, key, counter, synced, created) SELECT ?, id, ?, ?, ?, ? FROM users WHERE id = ? AND recovery = ?').bind(k.id, JSON.stringify(k.key), k.counter, k.synced ? 1 : 0, now, id, fresh)]);
    need(r.meta.changes === 1, 400, 'That recovery code was already used.');
    await db.batch([db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id), ...s.steps]);
    return { ...await profile(db, await meAfter(db, s.hash)), code, cookie: s.cookie };
  },
  async 'confirm/start'({ db, site, me }) { return { publicKey: asking(site, await challenge(db, 'confirm', me.id), await keyIds(db, me.id)) }; },
  async 'confirm/finish'({ db, site, body, me }) {
    const k = await usePasskey(db, site, body.credential, 'confirm'); need(k.user_id === me.id, 403, 'That passkey belongs to another account.');
    await db.prepare('UPDATE sessions SET confirmed = ? WHERE hash = ?').bind(Date.now(), me.hash).run(); return { ok: true };
  },
  async 'passkeys/start'({ db, site, me }) { const ids = await keyIds(db, me.id); need(ids.length < LIMITS.passkeys, 409, `You already have ${LIMITS.passkeys} passkeys. Remove one first.`); return { publicKey: creation(site, await challenge(db, 'add', me.id), me, ids) }; },
  async 'passkeys/finish'({ db, site, body, me }) { const k = await newPasskey(db, site, body.credential, ['add']); need(k.row.user_id === me.id, 403, 'That passkey belongs to another account.'); await addKey(db, k, me.id).run(); return profile(db, me); },
  // The last passkey stays. Anywhere else signed in with the removed one is signed out.
  async 'passkeys/remove'({ db, body, me }) {
    const id = String(body.id ?? ''), r = await db.prepare('DELETE FROM passkeys WHERE id = ?1 AND user_id = ?2 AND (SELECT COUNT(*) FROM passkeys WHERE user_id = ?2) > 1').bind(id, me.id).run();
    need(r.meta.changes, 409, 'That passkey was not removed. You need to keep at least one.');
    await db.prepare('DELETE FROM sessions WHERE user_id = ? AND passkey_id = ? AND hash <> ?').bind(me.id, id, me.hash).run(); return profile(db, me);
  },
  async 'code/new'({ db, me }) { const code = newCode(); await db.prepare('UPDATE users SET recovery = ?, recovery_made = ? WHERE id = ?').bind(await codeHash(code), Date.now(), me.id).run(); return { code }; },
  async 'signout'({ db, me }) { if (me) await db.prepare('DELETE FROM sessions WHERE hash = ?').bind(me.hash).run(); return { ok: true, cookie: cookie('', 0) }; },
  async 'signout/all'({ db, me }) { await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(me.id).run(); return { ok: true, cookie: cookie('', 0) }; },
  async 'delete'({ db, me }) {
    await db.batch([...['records', 'sessions', 'passkeys', 'challenges'].map(t => db.prepare(`DELETE FROM ${t} WHERE user_id = ?`).bind(me.id)), db.prepare('DELETE FROM users WHERE id = ?').bind(me.id)]);
    return { ok: true, cookie: cookie('', 0) };
  },
  sync: push,
};
const open = ['signup/start', 'signup/finish', 'signin/start', 'signin/finish', 'recover/start', 'recover/finish', 'signout'], sure = ['passkeys/start', 'passkeys/finish', 'passkeys/remove', 'code/new', 'delete'];

// Saves changes. The newest change to each record wins, whatever order they arrive in.
async function push({ db, body, me }) {
  const list = body.records, now = Date.now(); need(Array.isArray(list) && list.length && list.length <= LIMITS.records, 400, 'Send 1 to 25 changes at a time.');
  const clean = list.map(r => {
    need(/^(song|setting|playlist|tube)\/[^\p{C}\s]{1,200}$/u.test(r?.id ?? '') && Number.isSafeInteger(r.updated) && r.updated > 0 && typeof (r.data ?? '') === 'string', 400, 'One of the changes could not be read.');
    const data = r.deleted ? '' : r.data ?? ''; need(r.deleted || data, 400, 'One of the changes is empty.'); need(data.length <= LIMITS.record, 413, 'One of the songs has too much detail to save.');
    return { id: r.id, data, updated: Math.min(r.updated, now), deleted: r.deleted ? 1 : 0 };
  });
  need(new Set(clean.map(r => r.id)).size === clean.length, 400, 'The same thing was sent twice.');
  const had = new Map((await db.prepare('SELECT id, updated, deleted, LENGTH(data) AS size FROM records WHERE user_id = ? AND id IN (SELECT value FROM json_each(?))').bind(me.id, JSON.stringify(clean.map(r => r.id))).all()).results.map(r => [r.id, r]));
  const fresh = clean.filter(r => !(had.get(r.id)?.updated >= r.updated)), live = id => had.has(id) && !had.get(id).deleted, items = fresh.reduce((n, r) => n + !r.deleted - live(r.id), 0), bytes = fresh.reduce((n, r) => n + r.data.length - (had.get(r.id)?.size ?? 0), 0);
  if (!fresh.length) return { saved: 0, from: me.seq, seq: me.seq, now };
  need((items <= 0 || me.items + items <= LIMITS.items) && (bytes <= 0 || me.bytes + bytes <= (me.id === OWNER ? LIMITS.ownerBytes : LIMITS.bytes)), 507, 'Your account is full. Remove some songs to sync more. Everything is still in this browser.');
  // Deleted records keep an empty row, so the rows have a limit of their own
  if (fresh.some(r => !had.has(r.id))) { const rows = await db.prepare('SELECT COUNT(*) AS n FROM (SELECT 1 FROM records WHERE user_id = ? LIMIT ?)').bind(me.id, LIMITS.rows).first(); need(rows.n < LIMITS.rows, 507, 'Your account has reached its limit. Everything is still in this browser.'); }
  const n = fresh.length, [top] = await db.batch([db.prepare('UPDATE users SET seq = seq + ?, items = MAX(0, items + ?), bytes = MAX(0, bytes + ?) WHERE id = ? RETURNING seq').bind(n, items, bytes, me.id),
    ...fresh.map((r, i) => db.prepare('INSERT INTO records (user_id, id, data, updated, deleted, seq) SELECT id, ?2, ?3, ?4, ?5, seq - ?6 FROM users WHERE id = ?1 ON CONFLICT (user_id, id) DO UPDATE SET data = excluded.data, updated = excluded.updated, deleted = excluded.deleted, seq = excluded.seq WHERE excluded.updated > records.updated').bind(me.id, r.id, r.data, r.updated, r.deleted, n - 1 - i))]);
  const seq = top.results[0]?.seq; need(seq, 401, 'You are signed out.', { signin: true }); return { saved: n, from: seq - n, seq, now };
}
async function pull(db, me, since) {
  const { results } = await db.prepare('SELECT id, data, updated, deleted, seq FROM records WHERE user_id = ? AND seq > ? ORDER BY seq LIMIT ?').bind(me.id, since, LIMITS.records + 1).all(), more = results.length > LIMITS.records;
  const records = results.slice(0, LIMITS.records); return { records, more, seq: more ? records.at(-1).seq : Math.max(since, me.seq), now: Date.now() };
}
// Everything the account holds apart from the records, which come through /api/sync
async function everything(db, me) {
  const rows = async sql => (await db.prepare(sql).bind(me.id).all()).results;
  return { account: { id: me.id, name: me.name, created: me.created, recoveryCodeMade: me.recovery_made, items: me.items, bytes: me.bytes }, passkeys: (await rows('SELECT id, key, counter, synced, created, used FROM passkeys WHERE user_id = ?')).map(p => ({ ...p, key: JSON.parse(p.key), synced: !!p.synced })), sessions: await rows('SELECT created, expires, confirmed FROM sessions WHERE user_id = ?') };
}

export const isAccounts = path => path === '/api/sync' || path === '/api/account' || path.startsWith('/api/account/');
export async function accounts(req, env, url, ip) {
  try {
    const db = env.DB, get = req.method === 'GET', name = url.pathname === '/api/sync' ? 'sync' : url.pathname.slice('/api/account/'.length);
    if (!db) { need(get && url.pathname === '/api/account', 503, 'Accounts are not switched on yet.'); return send({ on: false }); }
    // Set APP_ORIGIN to pin the one address passkeys belong to. Otherwise it is the address Cloudflare routed here.
    const site = { origin: env.APP_ORIGIN || url.origin }; site.rpId = new URL(site.origin).hostname;
    const personal = env.ACCOUNTS !== 'on';
    if (get) {
      const me = personal ? await owner(db) : await whoIs(req, db);
      if (personal && url.pathname === '/api/account') return send({ on: true, personal: true, user: { id: me.id } });
      if (url.pathname === '/api/account') return send(me ? await profile(db, me) : { on: true });
      need(name === 'sync' || name === 'data', 404, 'Not found'); need(me, 401, 'You are signed out.', { signin: true }); slow(`pull ${me.id}`, 300);
      if (name === 'data') return send(await everything(db, me));
      const since = Number(url.searchParams.get('since') ?? 0); need(Number.isSafeInteger(since) && since >= 0, 400, 'That request could not be read.'); return send(await pull(db, me, since));
    }
    need(req.method === 'POST', 405, 'Not allowed');
    // Only this app's own pages may change anything
    need(req.headers.get('origin') === site.origin && ['same-origin', null].includes(req.headers.get('sec-fetch-site')) && /^application\/json\b/.test(req.headers.get('content-type') ?? ''), 403, 'That request did not come from this app.');
    need(Object.hasOwn(actions, name) && (!personal || name === 'sync'), 404, 'Not found'); if (name !== 'sync') slow(`account ${ip}`, LIMITS.tries);
    const me = personal ? await owner(db) : await whoIs(req, db); if (!open.includes(name)) need(me, 401, 'You are signed out.', { signin: true });
    if (name === 'sync') slow(`push ${me.id}`, 200);
    if (sure.includes(name)) need(Date.now() - me.confirmed < LIMITS.confirm, 403, 'Use your passkey again to confirm it is you.', { confirm: true });
    const { cookie: set, ...body } = await actions[name]({ db, site, body: await read(req), me, ip }); return send(body, set);
  } catch (e) {
    const known = e instanceof Stop; if (!known) console.error('accounts', e.message); const r = send({ error: known ? e.message : 'Accounts are not answering right now. Your library is safe in this browser.', ...e.more });
    return new Response(r.body, { status: known ? e.status : 503, headers: r.headers });
  }
}
