// AppStorage in memory: for browsers that refuse storage, and for unit tests.
import { STORE_NAMES } from '../contracts/storage';
import type { AppStorage, StorageTx, StoreName } from '../contracts/storage';

type Shelves = Map<StoreName, Map<string, unknown>>;

export function createMemoryStorage(): AppStorage {
  let shelves: Shelves = new Map(STORE_NAMES.map((name) => [name, new Map()]));
  let queue: Promise<unknown> = Promise.resolve();

  const view = (target: () => Shelves): StorageTx => ({
    get: async <T>(store: StoreName, key: string) => {
      const value = target().get(store)!.get(key);
      return value === undefined ? undefined : (structuredClone(value) as T);
    },
    entries: async <T>(store: StoreName) =>
      [...target().get(store)!.entries()]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, value]) => [key, structuredClone(value) as T] as [string, T]),
    put: async (store, key, value) => {
      target().get(store)!.set(key, structuredClone(value));
    },
    delete: async (store, key) => {
      target().get(store)!.delete(key);
    },
    clear: async (store) => {
      target().get(store)!.clear();
    },
  });

  const live = view(() => shelves);
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work);
    queue = next.catch(() => undefined);
    return next;
  };

  return {
    mode: 'memory',
    get: (store, key) => inTurn(() => live.get(store, key)),
    entries: (store) => inTurn(() => live.entries(store)),
    put: (store, key, value) => inTurn(() => live.put(store, key, value)),
    delete: (store, key) => inTurn(() => live.delete(store, key)),
    transaction: (stores, work) =>
      inTurn(async () => {
        const draft: Shelves = new Map([...shelves].map(([name, shelf]) => [name, stores.includes(name) ? new Map(shelf) : shelf]));
        const value = await work(view(() => draft));
        shelves = draft;
        return value;
      }),
  };
}
