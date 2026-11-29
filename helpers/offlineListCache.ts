type CacheRecord<T> = { key: string; userId: number; scope: string; value: T; updatedAt: number };

const DB_NAME = "tjs-edu-offline-lists";
const STORE_NAME = "lists";

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("IndexedDB дастрас нест."));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME, { keyPath: "key" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Кушодани кэши офлайнӣ ноком шуд."));
  });
}

function cacheKey(userId: number, scope: string): string {
  return `${userId}|${scope}`;
}

async function read<T>(userId: number, scope: string): Promise<T | null> {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(cacheKey(userId, scope));
      request.onsuccess = () => resolve(request.result ? (request.result as CacheRecord<T>).value : null);
      request.onerror = () => reject(request.error || new Error("Хондани кэши офлайнӣ ноком шуд."));
    });
  } finally {
    db.close();
  }
}

async function write<T>(userId: number, scope: string, value: T): Promise<void> {
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put({ key: cacheKey(userId, scope), userId, scope, value, updatedAt: Date.now() } satisfies CacheRecord<T>);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error("Нигоҳдории кэши офлайнӣ ноком шуд."));
      tx.onabort = () => reject(tx.error || new Error("Нигоҳдории кэши офлайнӣ бекор шуд."));
    });
  } finally {
    db.close();
  }
}

/** Cache is isolated by account and scope. Only network failures may use stale data. */
export async function loadWithOfflineCache<T>(userId: number | undefined, scope: string, loader: () => Promise<T>): Promise<T> {
  if (!Number.isSafeInteger(userId) || !userId || userId <= 0) return loader();
  try {
    const value = await loader();
    await write(userId, scope, value).catch(() => undefined);
    return value;
  } catch (error) {
    const networkFailure = error instanceof TypeError || (typeof navigator !== "undefined" && navigator.onLine === false);
    if (!networkFailure) throw error;
    const cached = await read<T>(userId, scope).catch(() => null);
    if (cached !== null) return cached;
    throw error;
  }
}
