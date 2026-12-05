// IndexedDB only. Holds the non-extractable private key (structured-cloned, never readable)
// and the raw signed strings. Nothing here is trusted on read: ledgers are re-verified by core.
const DB_NAME = 'dihari-proof';
const DB_VERSION = 2;
const STORES = Object.freeze(['identity', 'ledgers', 'settings']);
const WIPED_BY_START_OVER = Object.freeze(['identity', 'ledgers']); // language is kept

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('database blocked'));
  });
}

function assertStore(store) {
  if (!STORES.includes(store)) throw new Error('unknown store');
}

export async function putKV(store, key, value) {
  assertStore(store);
  const db = await open();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).put(value, key);
      tx.oncomplete = resolve;
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function getKV(store, key) {
  assertStore(store);
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const req = db.transaction(store, 'readonly').objectStore(store).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

/** Ask the browser not to evict our data under storage pressure on cheap phones. */
export async function requestPersistence() {
  return (await navigator.storage?.persist?.()) ?? false;
}

/** Wipe identity and ledgers (used by "start over"). One transaction, so it is all or nothing. */
export async function clearAll() {
  const db = await open();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(WIPED_BY_START_OVER, 'readwrite');
      for (const s of WIPED_BY_START_OVER) tx.objectStore(s).clear();
      tx.oncomplete = resolve;
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** The storage interface the app layer depends on, so tests can swap in memory. */
export const kv = Object.freeze({ get: getKV, put: putKV, clear: clearAll });
