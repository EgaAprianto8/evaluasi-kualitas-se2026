/** Browser IndexedDB wrapper (zero server DB): persists local Excels and session drafts. */

const DB_NAME = "se2026_3206_workspace";
const DB_VERSION = 1;
const STORE_FILES = "files";
const STORE_STATE = "state";

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("Browser tidak mendukung IndexedDB."));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_FILES)) db.createObjectStore(STORE_FILES);
      if (!db.objectStoreNames.contains(STORE_STATE)) db.createObjectStore(STORE_STATE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Gagal membuka IndexedDB."));
  });
}

async function idbGetAll(storeName) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const store = tx.objectStore(storeName);
    const out = {};
    const curReq = store.openCursor();
    curReq.onsuccess = (e) => {
      const cursor = e.target.result;
      if (cursor) {
        out[cursor.key] = cursor.value;
        cursor.continue();
      } else {
        resolve(out);
      }
    };
    curReq.onerror = () => reject(curReq.error);
  });
}

async function idbPut(storeName, key, val) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).put(val, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbClear(storeName) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function saveInputFileIdb(kind, fileMeta) {
  await idbPut(STORE_FILES, kind, fileMeta);
}

export async function loadAllInputFilesIdb() {
  try {
    return await idbGetAll(STORE_FILES);
  } catch {
    return {};
  }
}

export async function clearInputFilesIdb() {
  await idbClear(STORE_FILES);
}

export async function saveDecisionsIdb(payload) {
  await idbPut(STORE_STATE, "autosave_3206", payload);
}

export async function loadDecisionsIdb() {
  try {
    const all = await idbGetAll(STORE_STATE);
    return all.autosave_3206 || null;
  } catch {
    return null;
  }
}

export async function clearDecisionsIdb() {
  await idbClear(STORE_STATE);
}
