import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, test } from 'vitest';
import { STORE_NAMES, StorageError } from '../../src/contracts/storage';
import type { AppStorage } from '../../src/contracts/storage';
import { createMemoryStorage } from '../../src/platform/memory-storage';
import { createIndexedDbStorage, DATABASE_NAME, MIGRATIONS, openDatabase } from '../../src/platform/web/indexed-db';

const kinds: [string, () => Promise<AppStorage>][] = [
  ['IndexedDB', () => createIndexedDbStorage(new IDBFactory())],
  ['memory', async () => createMemoryStorage()],
];

describe.each(kinds)('storage in %s', (_name, create) => {
  test('keeps values, lists them in key order and deletes them', async () => {
    const storage = await create();
    await storage.put('settings', 'b', { n: 2 });
    await storage.put('settings', 'a', { n: 1 });
    expect(await storage.get('settings', 'a')).toEqual({ n: 1 });
    expect(await storage.entries('settings')).toEqual([['a', { n: 1 }], ['b', { n: 2 }]]);
    await storage.delete('settings', 'a');
    expect(await storage.get('settings', 'a')).toBeUndefined();
  });

  test('a stored value is a copy', async () => {
    const storage = await create();
    const value = { list: [1] };
    await storage.put('rewards', 'x', value);
    value.list.push(2);
    expect(await storage.get('rewards', 'x')).toEqual({ list: [1] });
  });

  test('a transaction that throws changes nothing and passes the error on', async () => {
    const storage = await create();
    await storage.put('saves', 'klondike', 'before');
    await expect(
      storage.transaction(['saves', 'results'], async (tx) => {
        await tx.delete('saves', 'klondike');
        await tx.put('results', 'r1', {});
        throw new RangeError('award failed');
      }),
    ).rejects.toThrow('award failed');
    expect(await storage.get('saves', 'klondike')).toBe('before');
    expect(await storage.get('results', 'r1')).toBeUndefined();
  });

  test('a transaction sees its own writes and returns a value', async () => {
    const storage = await create();
    const seen = await storage.transaction(['rewards'], async (tx) => {
      await tx.put('rewards', 'n', 1);
      await tx.put('rewards', 'n', ((await tx.get<number>('rewards', 'n')) ?? 0) + 1);
      return tx.get<number>('rewards', 'n');
    });
    expect(seen).toBe(2);
    expect(await storage.get('rewards', 'n')).toBe(2);
  });

  test('clear empties one store only', async () => {
    const storage = await create();
    await storage.put('history', 'a', 1);
    await storage.put('rewards', 'a', 1);
    await storage.transaction(['history'], (tx) => tx.clear('history'));
    expect(await storage.entries('history')).toEqual([]);
    expect(await storage.get('rewards', 'a')).toBe(1);
  });
});

describe('IndexedDB', () => {
  test('the name is ours and every store exists', async () => {
    expect(DATABASE_NAME).toMatch(/^games-drawer/);
    const db = await openDatabase(new IDBFactory());
    expect([...db.objectStoreNames].sort()).toEqual([...STORE_NAMES].sort());
  });

  test('migrations run in turn and keep what was there', async () => {
    const factory = new IDBFactory();
    const first = await createIndexedDbStorage(factory);
    await first.put('settings', 'app', { speed: 'fast' });
    const later = [
      ...MIGRATIONS,
      (_db: IDBDatabase, tx: IDBTransaction) => {
        const store = tx.objectStore('settings');
        store.get('app').onsuccess = (event) => {
          const old = (event.target as IDBRequest<{ speed: string }>).result;
          store.put({ ...old, speed: 'quick' }, 'app');
        };
      },
      (db: IDBDatabase) => void db.createObjectStore('extra'),
    ];
    const second = await createIndexedDbStorage(factory, DATABASE_NAME, later);
    expect(await second.get('settings', 'app')).toEqual({ speed: 'quick' });
    const db = await openDatabase(factory, DATABASE_NAME, later);
    expect(db.version).toBe(MIGRATIONS.length + 2);
    expect([...db.objectStoreNames]).toContain('extra');
  });

  test('reopens by itself if the browser drops the connection', async () => {
    const factory = new IDBFactory();
    let live: IDBDatabase | null = null;
    const watched = { open: (...args: Parameters<IDBFactory['open']>) => {
      const request = factory.open(...args);
      request.addEventListener('success', () => (live = request.result));
      return request;
    } } as unknown as IDBFactory;
    const storage = await createIndexedDbStorage(watched);
    await storage.put('settings', 'a', 1);
    live!.close();
    await storage.put('settings', 'a', 2);
    expect(await storage.get('settings', 'a')).toBe(2);
  });

  test('a refused database rejects, so that the app can fall back to memory', async () => {
    const refusing = { open: () => { throw new DOMException('no', 'SecurityError'); } } as unknown as IDBFactory;
    await expect(createIndexedDbStorage(refusing)).rejects.toThrow();
  });

  test('a full device is reported as such', () => {
    expect(new StorageError('full', null).message).toContain('no room');
  });
});
