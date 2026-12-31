let connection;
const open = () => connection ??= new Promise((resolve, reject) => {
  const req = indexedDB.open('insights', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('accounts');
  req.onsuccess = () => {
    req.result.onclose = () => { connection = null; };
    resolve(req.result);
  };
  req.onerror = () => { connection = null; reject(req.error); };
});

async function run(mode, action) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('accounts', mode);
    const req = action(tx.objectStore('accounts'));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export const loadAll = () => run('readonly', s => s.getAll());
export const keys = () => run('readonly', s => s.getAllKeys());
export const load = key => run('readonly', s => s.get(key));
export const save = (key, value) => run('readwrite', s => s.put(value, key));
export const remove = key => run('readwrite', s => s.delete(key));
export const clear = () => run('readwrite', s => s.clear());
