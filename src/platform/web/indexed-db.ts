// AppStorage on IndexedDB. Two things here are peculiar to iPads: the browser may drop the connection
// while the app is in the background (so a failed call reopens and tries once more), and it may refuse
// storage altogether (so the caller falls back to memory).
import { STORE_NAMES, StorageError } from '../../contracts/storage';
import type { AppStorage, StorageTx, StoreName, StoreReader } from '../../contracts/storage';

export const DATABASE_NAME = 'games-drawer';

/**
 * One step per version, oldest first; step n upgrades version n to n + 1. Never edit a step that has
 * been released: add another. A step runs inside the upgrade transaction and may also rewrite values.
 */
export const MIGRATIONS: ((db: IDBDatabase, tx: IDBTransaction) => void)[] = [
  // Version 1: the first release.
  (db) => {
    for (const name of STORE_NAMES) db.createObjectStore(name);
  },
];

const wrap = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const toStorageError = (error: unknown): StorageError => {
  if (error instanceof StorageError) return error;
  const name = (error as { name?: string } | null)?.name ?? '';
  return new StorageError(name === 'QuotaExceededError' ? 'full' : 'failed', error);
};

/** Errors that mean the connection went away rather than that the work was wrong. */
const connectionLost = (error: unknown): boolean =>
  ['InvalidStateError', 'UnknownError'].includes((error as { name?: string } | null)?.name ?? '');

export function openDatabase(
  factory: IDBFactory,
  name = DATABASE_NAME,
  migrations = MIGRATIONS,
): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(name, migrations.length);
    request.onupgradeneeded = (event) => {
      const tx = request.transaction;
      if (!tx) return;
      for (let version = event.oldVersion; version < migrations.length; version++) {
        migrations[version]!(request.result, tx);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    // Another tab still has an older version open; it closes itself on `versionchange`.
    request.onblocked = () => undefined;
  });
}

function txView(tx: IDBTransaction): StorageTx {
  return {
    get: (store, key) => wrap(tx.objectStore(store).get(key)),
    entries: async <T>(store: StoreName) => {
      const target = tx.objectStore(store);
      const [keys, values] = await Promise.all([wrap(target.getAllKeys()), wrap(target.getAll())]);
      return keys.map((key, i) => [String(key), values[i] as T] as [string, T]);
    },
    put: async (store, key, value) => {
      await wrap(tx.objectStore(store).put(value, key));
    },
    delete: async (store, key) => {
      await wrap(tx.objectStore(store).delete(key));
    },
    clear: async (store) => {
      await wrap(tx.objectStore(store).clear());
    },
  };
}

export async function createIndexedDbStorage(
  factory: IDBFactory,
  name = DATABASE_NAME,
  migrations = MIGRATIONS,
): Promise<AppStorage> {
  let opening: Promise<IDBDatabase> | null = null;
  const connect = (): Promise<IDBDatabase> => {
    opening ??= openDatabase(factory, name, migrations).then(
      (db) => {
        const forget = () => {
          opening = null;
        };
        db.onclose = forget;
        db.onversionchange = () => {
          db.close();
          forget();
        };
        return db;
      },
      (error: unknown) => {
        opening = null;
        throw error;
      },
    );
    return opening;
  };

  async function attempt<T>(
    stores: readonly StoreName[],
    mode: IDBTransactionMode,
    work: (tx: StorageTx) => Promise<T>,
  ): Promise<T> {
    const db = await connect();
    const tx = db.transaction([...stores], mode);
    const finished = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error('The transaction was abandoned.'));
      tx.onerror = () => undefined;
    });
    // Avoids an unhandled rejection when `work` fails first.
    finished.catch(() => undefined);
    let value: T;
    try {
      value = await work(txView(tx));
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // Already over.
      }
      throw error;
    }
    await finished;
    return value;
  }

  async function run<T>(
    stores: readonly StoreName[],
    mode: IDBTransactionMode,
    work: (tx: StorageTx) => Promise<T>,
  ): Promise<T> {
    try {
      return await attempt(stores, mode, work);
    } catch (error) {
      if (!connectionLost(error)) throw toStorageErrorUnlessOurs(error);
      opening = null;
      try {
        return await attempt(stores, mode, work);
      } catch (again) {
        throw toStorageErrorUnlessOurs(again);
      }
    }
  }

  // Fails here, not later, when storage is refused.
  await connect();

  const reader: StoreReader = {
    get: (store, key) => run([store], 'readonly', (tx) => tx.get(store, key)),
    entries: (store) => run([store], 'readonly', (tx) => tx.entries(store)),
  };
  return {
    ...reader,
    mode: 'device',
    put: (store, key, value) => run([store], 'readwrite', (tx) => tx.put(store, key, value)),
    delete: (store, key) => run([store], 'readwrite', (tx) => tx.delete(store, key)),
    transaction: (stores, work) => run(stores, 'readwrite', work),
  };
}

/** An error thrown by the caller's own work passes through unchanged. */
function toStorageErrorUnlessOurs(error: unknown): unknown {
  if (typeof DOMException !== 'undefined' && error instanceof DOMException) return toStorageError(error);
  if (error instanceof StorageError) return error;
  const name = (error as { name?: string } | null)?.name ?? '';
  return ['QuotaExceededError', 'AbortError', 'InvalidStateError', 'UnknownError', 'TransactionInactiveError'].includes(name)
    ? toStorageError(error)
    : error;
}
