// Lessons and courses live in this browser only.
const open = new Promise((resolve, reject) => {
  const r = indexedDB.open('personal-tutor', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('lessons', { keyPath: 'id' }); r.result.createObjectStore('courses', { keyPath: 'id' }); };
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
});
const run = async (store, mode, fn) => {
  const db = await open;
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
