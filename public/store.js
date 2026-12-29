// Lessons and courses live in this browser only. Speech is kept in its own database, so it can never block them.
const connect = (name, stores) => new Promise((resolve, reject) => {
  const r = indexedDB.open(name);
  r.onupgradeneeded = () => { for (const s of stores) r.result.createObjectStore(s, { keyPath: 'id' }); };
  r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); resolve(r.result); };
  r.onerror = () => reject(r.error);
  r.onblocked = () => reject(new Error('The app is open in another tab.'));
});
const lessons = connect('personal-tutor', ['lessons', 'courses']), speech = connect('personal-tutor-voice', ['voice']);
speech.catch(() => {});
const run = async (store, mode, fn) => {
  const db = await (store === 'voice' ? speech : lessons);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode), req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
};
export const put = (store, v) => run(store, 'readwrite', s => s.put(v));
export const get = (store, id) => run(store, 'readonly', s => s.get(id));
export const remove = (store, id) => run(store, 'readwrite', s => s.delete(id));
export const all = async store => (await run(store, 'readonly', s => s.getAll())).sort((a, b) => b.updated - a.updated);

// Asks the browser once not to clear the lessons away when the disk gets full.
let asked = false;
export function protect() { if (asked) return; asked = true; navigator.storage?.persist?.().catch(() => {}); }
