// Talks to the server about the account, and to the browser about passkeys.
const enc = b => btoa(Array.from(new Uint8Array(b), c => String.fromCharCode(c)).join('')).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const dec = s => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
const ids = list => (list ?? []).map(c => ({ ...c, id: dec(c.id) }));

export async function api(path, body) {
  let r; try { r = await fetch('/api/' + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}); } catch { throw Object.assign(new Error('No connection.'), { offline: true }); }
  let d; try { d = await r.json(); } catch { throw Object.assign(new Error('The server did not answer properly. Reload the page.'), { status: r.status }); }
  if (!r.ok) throw Object.assign(new Error(d.error ?? `The server answered ${r.status}.`), d, { status: r.status }); return d;
}
export const canUse = () => !!globalThis.PublicKeyCredential && !!navigator.credentials;
const explain = e => new Error({ NotAllowedError: 'The passkey step was cancelled or took too long. Nothing was changed.', InvalidStateError: 'This device already has a passkey for this account.', SecurityError: 'Passkeys do not work at this address. On your own computer, open the app at localhost.', NotSupportedError: 'This device cannot make the kind of passkey this app needs.' }[e.name] ?? 'The passkey step did not work. Try again.');
// Tells the password manager that a passkey is of no use, where the browser can do that
const forget = (rpId, credentialId) => globalThis.PublicKeyCredential?.signalUnknownCredential?.({ rpId, credentialId })?.catch(() => {});

async function make({ publicKey: k }) {
  let c; try { c = await navigator.credentials.create({ publicKey: { ...k, challenge: dec(k.challenge), user: { ...k.user, id: dec(k.user.id) }, excludeCredentials: ids(k.excludeCredentials) } }); } catch (e) { throw explain(e); }
  return { rpId: k.rp.id, credential: { id: c.id, response: { clientDataJSON: enc(c.response.clientDataJSON), attestationObject: enc(c.response.attestationObject) } } };
}
async function use({ publicKey: k }) {
  let c; try { c = await navigator.credentials.get({ publicKey: { ...k, challenge: dec(k.challenge), allowCredentials: ids(k.allowCredentials) } }); } catch (e) { throw explain(e); }
  const r = c.response; return { rpId: k.rpId, credential: { id: c.id, response: { clientDataJSON: enc(r.clientDataJSON), authenticatorData: enc(r.authenticatorData), signature: enc(r.signature), userHandle: r.userHandle?.byteLength ? enc(r.userHandle) : null } } };
}
// Sends a new passkey. If the server says no, the device is told to drop it.
async function register(start, path, more) {
  const { rpId, credential } = await make(start);
  try { return await api(path, { ...more, credential }); } catch (e) { if (e.status >= 400 && e.status < 500 && e.status !== 409) forget(rpId, credential.id); throw e; }
}
// Some steps need a passkey used in the last few minutes, so ask for it and carry on
async function sure(job) {
  try { return await job(); } catch (e) { if (!e.confirm) throw e; }
  await api('account/confirm/finish', { credential: (await use(await api('account/confirm/start', {}))).credential }); return job();
}

export const load = () => api('account');
export const signUp = async name => register(await api('account/signup/start', { name }), 'account/signup/finish', { name });
export async function signIn() { const { rpId, credential } = await use(await api('account/signin/start', {})); try { return await api('account/signin/finish', { credential }); } catch (e) { if (e.unknown) forget(rpId, e.unknown); throw e; } }
export const recover = async code => register(await api('account/recover/start', { code }), 'account/recover/finish');
export const addPasskey = () => sure(async () => register(await api('account/passkeys/start', {}), 'account/passkeys/finish'));
export const removePasskey = id => sure(() => api('account/passkeys/remove', { id }));
export const newCode = () => sure(() => api('account/code/new', {}));
export const signOut = everywhere => api(everywhere ? 'account/signout/all' : 'account/signout', {});
export const remove = () => sure(() => api('account/delete', {}));
