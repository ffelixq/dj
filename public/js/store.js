// Saves songs, the DJ's own files and settings in this browser.
const open = new Promise((ok, no) => {
  const r = indexedDB.open('dj', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('songs', { keyPath: 'id' }); r.result.createObjectStore('files'); r.result.createObjectStore('settings'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
const run = async (store, mode, fn) => { const tx = (await open).transaction(store, mode), q = fn(tx.objectStore(store)); return new Promise((ok, no) => { tx.oncomplete = () => ok(q?.result); tx.onerror = tx.onabort = () => no(tx.error && tx.error.name !== 'QuotaExceededError' ? tx.error : new Error('This browser could not save. Its storage may be full. Remove some of your own files, or free some space on this device.')); }); };
export const all = store => run(store, 'readonly', s => s.getAll());
export const get = (store, key) => run(store, 'readonly', s => s.get(key));
export const keys = store => run(store, 'readonly', s => s.getAllKeys());
export const put = (store, value, key) => run(store, 'readwrite', s => (key === undefined ? s.put(value) : s.put(value, key)));
export const remove = (store, key) => run(store, 'readwrite', s => { s.delete(key); });
