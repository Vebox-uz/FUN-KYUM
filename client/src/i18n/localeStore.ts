// Device-side cache for downloaded interface-language packs.
//
// Packs live in IndexedDB (`quizblast-locales` / `packs`) so a whole language
// (≈80 KB) is kept off the localStorage quota and survives reloads. A small
// version stamp (`quizblast:locale-pack:<id>`) in localStorage records which
// pack version is cached, which lets the first paint read the pack
// synchronously and show the chosen language without a flash of English.
import type { LocalePack } from './strings';

const DB_NAME = 'quizblast-locales';
const DB_VERSION = 1;
const STORE = 'packs';

const META_PREFIX = 'quizblast:locale-pack:';

export function packMetaKey(locale: string): string {
  return `${META_PREFIX}${locale}`;
}

/** Everything needed to show a cached locale before the network answers. */
export interface LocalePackCacheEntry {
  locale: string;
  etag?: string;
  savedAt: number;
  pack?: LocalePack;
}

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'locale' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('indexeddb open failed'));
    request.onblocked = () => reject(new Error('indexeddb blocked'));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('indexeddb transaction failed'));
    transaction.onabort = () => reject(transaction.error ?? new Error('indexeddb transaction aborted'));
  });
}

/** Reads a cached pack from IndexedDB. Resolves `undefined` when absent. */
export async function readCachedPack(locale: string): Promise<LocalePackCacheEntry | undefined> {
  if (!hasIndexedDb()) return undefined;
  try {
    const db = await openDatabase();
    try {
      const entry = await new Promise<LocalePackCacheEntry | undefined>((resolve, reject) => {
        const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(locale);
        request.onsuccess = () => resolve(request.result as LocalePackCacheEntry | undefined);
        request.onerror = () => reject(request.error ?? new Error('indexeddb read failed'));
      });
      return entry && entry.pack ? entry : undefined;
    } finally {
      db.close();
    }
  } catch {
    return undefined;
  }
}

/** Stores a pack in IndexedDB and records a tiny version stamp in localStorage. */
export async function writeCachedPack(locale: string, pack: LocalePack, etag?: string): Promise<boolean> {
  const savedAt = Date.now();
  try {
    localStorage.setItem(packMetaKey(locale), JSON.stringify({ etag: etag ?? null, savedAt }));
  } catch { /* storage may be full or unavailable; IndexedDB still stores the pack */ }
  if (!hasIndexedDb()) return false;
  try {
    const db = await openDatabase();
    try {
      const transaction = db.transaction(STORE, 'readwrite');
      transaction.objectStore(STORE).put({ locale, etag, savedAt, pack });
      await transactionDone(transaction);
      return true;
    } finally {
      db.close();
    }
  } catch {
    return false;
  }
}

/** Removes one cached pack (used when storage is cleared or a pack is dropped). */
export async function removeCachedPack(locale: string): Promise<void> {
  try {
    localStorage.removeItem(packMetaKey(locale));
  } catch { /* ignore */ }
  if (!hasIndexedDb()) return;
  try {
    const db = await openDatabase();
    try {
      const transaction = db.transaction(STORE, 'readwrite');
      transaction.objectStore(STORE).delete(locale);
      await transactionDone(transaction);
    } finally {
      db.close();
    }
  } catch { /* ignore */ }
}

/** Lists cached locale ids (for the settings screen). */
export async function listCachedLocales(): Promise<string[]> {
  if (!hasIndexedDb()) return [];
  try {
    const db = await openDatabase();
    try {
      const keys = await new Promise<IDBValidKey[]>((resolve, reject) => {
        const request = db.transaction(STORE, 'readonly').objectStore(STORE).getAllKeys();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('indexeddb keys failed'));
      });
      return keys.map(String);
    } finally {
      db.close();
    }
  } catch {
    return [];
  }
}

/** Clears every cached pack (used by "clear device storage"). */
export async function clearCachedPacks(): Promise<void> {
  try {
    for (const locale of ['uz', 'ru', 'es', 'fr', 'de', 'pt']) localStorage.removeItem(packMetaKey(locale));
  } catch { /* ignore */ }
  if (!hasIndexedDb()) return;
  try {
    const db = await openDatabase();
    try {
      const transaction = db.transaction(STORE, 'readwrite');
      transaction.objectStore(STORE).clear();
      await transactionDone(transaction);
    } finally {
      db.close();
    }
  } catch { /* ignore */ }
}
