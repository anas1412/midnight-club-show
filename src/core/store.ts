/**
 * What loading builds, kept in the browser between visits (IndexedDB): the baked textures and
 * each guest's meshes. Building them is the same arithmetic every time, so the second visit
 * reads them back instead.
 *
 * Every entry is filed under `version`, which names the code that built it. When that code
 * changes, the version does, old entries are never read again, and the first worker to open
 * the store clears them out. Anything that goes wrong here (private browsing, a full disk, an
 * old browser) only means building again: the store never stops loading.
 */
const DB = 'midnight-movie-club.builds';
const STORE = 'built';

/**
 * The store, and what was in it when it was opened. Each lookup would otherwise wait behind
 * every write begun before it (the store keeps its transactions in order, across workers), so
 * on a first visit every miss would wait on the other workers' writes; with the keys read once
 * up front, only entries known to be there are looked up.
 */
let opened: Promise<{ db: IDBDatabase; keys: Set<string> } | null> | null = null;

function open(version: string): Promise<{ db: IDBDatabase; keys: Set<string> } | null> {
  opened ??= new Promise((done) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => {
        const db = req.result;
        try {
          const all = db.transaction(STORE, 'readonly').objectStore(STORE).getAllKeys();
          all.onsuccess = () => { done({ db, keys: new Set(all.result.map(String)) }); forgetOthers(db, version); };
          all.onerror = () => done(null);
        } catch {
          done(null);
        }
      };
      req.onerror = () => done(null);
      req.onblocked = () => done(null);
    } catch {
      done(null);
    }
  });
  return opened;
}

/** Deletes every entry built by other code than this. */
function forgetOthers(db: IDBDatabase, version: string): void {
  try {
    const store = db.transaction(STORE, 'readwrite').objectStore(STORE);
    const req = store.openKeyCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return;
      if (!String(cursor.key).startsWith(`${version}|`)) store.delete(cursor.key);
      cursor.continue();
    };
  } catch { /* cleared another time */ }
}

/** The entry filed under `key` by this version of the code, or undefined. */
export async function recall<T>(version: string, key: string): Promise<T | undefined> {
  const store = await open(version);
  const full = `${version}|${key}`;
  if (!store?.keys.has(full)) return undefined;
  return new Promise((done) => {
    try {
      const req = store.db.transaction(STORE, 'readonly').objectStore(STORE).get(full);
      req.onsuccess = () => done(req.result as T | undefined);
      req.onerror = () => done(undefined);
    } catch {
      done(undefined);
    }
  });
}

/** Writes still going on. */
const writing = new Set<Promise<void>>();

/**
 * Files `value` under `key` for this version of the code. Resolves as soon as the value has
 * been copied into the write, so it may be changed or handed on; the writing itself carries on
 * (see `written`). A failure only means building it again next time.
 */
export async function keep(version: string, key: string, value: unknown): Promise<void> {
  const store = await open(version);
  if (!store) return;
  const write = new Promise<void>((done) => {
    try {
      // Relaxed: a write lost to a power cut only means building it again.
      const tx = store.db.transaction(STORE, 'readwrite', { durability: 'relaxed' });
      tx.objectStore(STORE).put(value, `${version}|${key}`);
      tx.oncomplete = tx.onerror = tx.onabort = () => done();
    } catch {
      done();
    }
  });
  writing.add(write);
  void write.then(() => writing.delete(write));
}

/** Resolves once every write begun so far is done: what was being written when a worker stops is lost. */
export async function written(): Promise<void> {
  while (writing.size) await Promise.all(writing);
}
