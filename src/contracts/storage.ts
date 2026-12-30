// Local storage. One database, "games-drawer", with a fixed set of stores: each part of the app
// writes only to its own. Values must survive structured cloning; everything outside `photos` must
// also be plain JSON, because the backup file is JSON.

export const STORE_NAMES = [
  /** SavedGame by game id: at most one game in progress for each. Owner: shell. */
  'saves',
  /** GameResult by run id. Written once by the shell, read by history and rewards. */
  'results',
  /** Settings and remembered options. Owner: shell. */
  'settings',
  /** Which winnable deals have been used. Owner: src/deals. */
  'deals',
  /** Owner: src/rewards. */
  'rewards',
  /** Pictures and keys. Never in a backup or a bug report. Owner: src/photos. */
  'photos',
  /** Owner: src/history. */
  'history',
  /** Owner: src/report. */
  'report',
] as const;
export type StoreName = (typeof STORE_NAMES)[number];

/** The stores a backup file holds. */
export const BACKUP_STORES: readonly StoreName[] = ['saves', 'results', 'settings', 'deals', 'rewards', 'history'];

export interface StoreReader {
  get<T>(store: StoreName, key: string): Promise<T | undefined>;
  /** Every [key, value], in key order. */
  entries<T>(store: StoreName): Promise<[string, T][]>;
}

/**
 * Inside a transaction: all of it happens or none of it. Await ONLY calls on `tx` in there. Awaiting
 * anything else (a fetch, a timer, crypto) lets the browser close the transaction under you.
 */
export interface StorageTx extends StoreReader {
  put(store: StoreName, key: string, value: unknown): Promise<void>;
  delete(store: StoreName, key: string): Promise<void>;
  clear(store: StoreName): Promise<void>;
}

export interface AppStorage extends StoreReader {
  /** `memory` when the browser refuses storage: everything works, but nothing outlives the page. */
  readonly mode: 'device' | 'memory';
  put(store: StoreName, key: string, value: unknown): Promise<void>;
  delete(store: StoreName, key: string): Promise<void>;
  /** Throws, having changed nothing, if `work` throws or the device refuses the write. */
  transaction<T>(stores: readonly StoreName[], work: (tx: StorageTx) => Promise<T>): Promise<T>;
}

/** Thrown by any write the device refuses. */
export class StorageError extends Error {
  readonly kind: 'full' | 'failed';
  constructor(kind: 'full' | 'failed', cause: unknown) {
    super(kind === 'full' ? 'There is no room left on this device.' : 'The device could not save.', { cause });
    this.name = 'StorageError';
    this.kind = kind;
  }
}
