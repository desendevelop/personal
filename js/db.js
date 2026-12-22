(() => {
  let DB_NAME = "treino-hipertrofia";
  const DB_VERSION = 1;
  const LEGACY_KEY = "treino-hipertrofia-v1";

  function useProfile(profileId) {
    DB_NAME = profileId === "marilia" ? "treino-hipertrofia-marilia" : "treino-hipertrofia";
  }

  function openDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("sessions")) {
          const store = db.createObjectStore("sessions", { keyPath: "id" });
          store.createIndex("date", "date", { unique: false });
          store.createIndex("workoutId", "workoutId", { unique: false });
        }
        if (!db.objectStoreNames.contains("meta")) {
          db.createObjectStore("meta", { keyPath: "key" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function txDone(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }

  async function withStore(storeName, mode, fn) {
    const db = await openDb();
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const result = await fn(store);
    await txDone(tx);
    db.close();
    return result;
  }

  function reqToPromise(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function getMeta(key, fallback = null) {
    const row = await withStore("meta", "readonly", (store) => reqToPromise(store.get(key)));
    return row ? row.value : fallback;
  }

  async function setMeta(key, value) {
    await withStore("meta", "readwrite", (store) => {
      store.put({ key, value });
    });
  }

  async function getAllSessions() {
    const rows = await withStore("sessions", "readonly", (store) => reqToPromise(store.getAll()));
    return rows || [];
  }

  async function putSession(session) {
    await withStore("sessions", "readwrite", (store) => {
      store.put(session);
    });
  }

  async function deleteSession(id) {
    await withStore("sessions", "readwrite", (store) => {
      store.delete(id);
    });
  }

  async function replaceAllSessions(sessions) {
    const db = await openDb();
    const tx = db.transaction("sessions", "readwrite");
    const store = tx.objectStore("sessions");
    store.clear();
    for (const session of sessions) store.put(session);
    await txDone(tx);
    db.close();
  }

  function readLegacy() {
    try {
      const raw = localStorage.getItem(LEGACY_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  async function bootstrap(seedSessions, defaultBlock, { useLegacy = false } = {}) {
    const existing = await getAllSessions();
    const seeded = await getMeta("seeded", false);

    if (!existing.length) {
      const legacy = useLegacy ? readLegacy() : null;
      const fromLegacy = Array.isArray(legacy?.sessions) ? legacy.sessions : [];
      const source = fromLegacy.length ? fromLegacy : seedSessions;
      await replaceAllSessions(source);
      await setMeta("seeded", true);
      await setMeta("seedVersion", 1);
    } else if (!seeded) {
      await setMeta("seeded", true);
    }

    const block = await getMeta("block", null);
    if (!block) await setMeta("block", defaultBlock);

    const draft = await getMeta("draft", null);
    return {
      sessions: await getAllSessions(),
      block: await getMeta("block", defaultBlock),
      draft,
    };
  }

  window.TreinoDB = {
    useProfile,
    getMeta,
    setMeta,
    getAllSessions,
    putSession,
    deleteSession,
    replaceAllSessions,
    bootstrap,
  };
})();
