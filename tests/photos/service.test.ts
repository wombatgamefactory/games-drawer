// The app's side, run on the tool's real output: unlocking, keeping, new pictures, damage and turning off.
import 'fake-indexeddb/auto';
import { resolveObjectURL } from 'node:buffer';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { AppServices, PhotosService } from '../../src/contracts/services';
import type { Platform } from '../../src/contracts/platform';
import type { AppStorage } from '../../src/contracts/storage';
import { STORE_NAMES } from '../../src/contracts/storage';
import { createPhotos } from '../../src/photos/index';
import { createVault } from '../../src/photos/vault';
import { formatCode } from '../../src/photos/code';
import { createIndexedDbStorage } from '../../src/platform/web/indexed-db';
import { rawKey } from '../../tools/photos/pack.mjs';
import { needlesFor } from '../../tools/photos/scan.mjs';
import { addFile, familyCode, opened, picture, published, run, workspace } from './helpers';
import type { Workspace } from './helpers';

let work: Workspace;
let online = true;
let requests: string[] = [];
let printed: string[] = [];
let databases = 0;

beforeEach(async () => {
  work = workspace();
  online = true;
  requests = [];
  printed = [];
  for (const name of ['a.jpg', 'b.jpg', 'c.jpg']) addFile(work, name);
  writeFileSync(path.join(work.input, 'captions.txt'), 'a.jpg | The first caption here\n');
  await run(work);
  for (const method of ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => void printed.push(args.map(String).join(' ')));
  }
  vi.stubGlobal('fetch', async (url: string) => {
    requests.push(url);
    if (!online) throw new TypeError('Load failed');
    const file = url.startsWith('/photos/') ? path.join(work.out, url.slice('/photos/'.length)) : path.resolve('public', url.slice(1));
    try {
      return new Response(readFileSync(file));
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  rmSync(work.root, { recursive: true, force: true });
});

const newStorage = () => createIndexedDbStorage(indexedDB, `games-drawer-test-${++databases}`);

function app(storage: AppStorage) {
  const listeners = { online: [] as ((v: boolean) => void)[], visible: [] as ((v: boolean) => void)[] };
  const toasts: string[] = [];
  const platform = {
    storage,
    isOnline: () => online,
    onOnlineChange: (l: (v: boolean) => void) => (listeners.online.push(l), () => undefined),
    onVisibilityChange: (l: (v: boolean) => void) => (listeners.visible.push(l), () => undefined),
    install: { state: 'other', device: 'ipad', requestPersistence: async () => true },
  } as unknown as Platform;
  const photos = createPhotos({ platform, ui: { toast: (m: string) => void toasts.push(m) } } as unknown as AppServices);
  return {
    photos,
    platform,
    toasts,
    comeBack: () => listeners.visible.forEach((l) => l(true)),
    reconnect: () => listeners.online.forEach((l) => l(true)),
  };
}

/** A device on which the code has arrived in the address. */
async function unlocked(storage?: AppStorage, code = familyCode(work)) {
  const device = app(storage ?? (await newStorage()));
  expect(device.photos.takeFromAddress(formatCode(code))).toBe(true);
  await device.photos.start();
  await vi.waitFor(() => expect(device.photos.source).toBe('family'), { timeout: 20_000 });
  return { ...device, storage: device.platform.storage };
}

const savedCount = async (storage: AppStorage) => ((await storage.get<string[]>('photos', 'saved')) ?? []).length;

async function bytesOf(photos: PhotosService, id: string): Promise<Buffer | string | null> {
  const loaded = await photos.load(id);
  if (!loaded) return null;
  if (!loaded.src.startsWith('blob:')) return loaded.src;
  const bytes = Buffer.from(await resolveObjectURL(loaded.src)!.arrayBuffer());
  loaded.release();
  return bytes;
}

/** Everything stored, as one string that can be searched. */
async function dump(storage: AppStorage): Promise<string> {
  const parts: string[] = [];
  for (const store of STORE_NAMES) {
    for (const [key, value] of await storage.entries<unknown>(store)) {
      parts.push(key, value instanceof ArrayBuffer ? Buffer.from(value).toString('latin1') : Buffer.from(JSON.stringify(value) ?? '').toString('latin1'));
    }
  }
  return parts.join('\n').toLowerCase();
}

describe('the photos service', () => {
  test('starter pictures until the code; then the family’s, which also work offline after starting again', async () => {
    const storage = await newStorage();
    const before = app(storage);
    await before.photos.start();
    expect(before.photos.source).toBe('starter');
    expect((await before.photos.list()).map((p) => p.id)).toContain('starter-01');
    expect(requests.filter((r) => r.startsWith('/photos/'))).toEqual([]); // nothing fetched without a code

    const { photos, toasts } = await unlocked(storage);
    const { key, pack } = await opened(work);
    const list = await photos.list();
    expect(list.map((p) => p.id)).toEqual(pack.photos.map((p) => p.id));
    expect(list[0]).toEqual({ id: pack.photos[0]!.id, width: 1200, height: 900, caption: 'The first caption here' });
    await vi.waitFor(async () => expect(await savedCount(storage)).toBe(3), { timeout: 20_000 });
    expect(toasts.join()).toContain('Family photos are on');
    // A starter picture already on the album can still be shown.
    expect((await photos.load('starter-03'))?.src).toMatch(/^\/starter\/.+/);

    online = false;
    const again = app(storage);
    await again.photos.start();
    expect(again.photos.source).toBe('family');
    for (const photo of pack.photos) expect(await bytesOf(again.photos, photo.id)).toEqual(await picture(work, key, photo.id, photo.file));
  });

  test('the code and key are nowhere in storage or on the console, and the key can’t be read out', async () => {
    const code = familyCode(work);
    const { storage } = await unlocked();
    await vi.waitFor(async () => expect(await savedCount(storage)).toBe(3), { timeout: 20_000 });
    const { salt, iterations } = published(work).kdf;
    const raw = await rawKey(code, salt, iterations);
    const held = await dump(storage);
    for (const { kind, needle } of needlesFor({ code, key: raw, captions: ['The first caption here'], names: [] })) {
      if (kind !== 'metadata') expect(held.includes(needle), `${kind} in storage`).toBe(false);
    }
    const record = (await storage.get<{ key: CryptoKey }>('photos', 'key'))!;
    expect(record.key.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('raw', record.key)).rejects.toThrow();
    expect(record.key.usages).toEqual(['decrypt']);
    expect(Object.keys(record).sort()).toEqual(['iterations', 'key', 'salt', 'version']);
    expect(printed).toEqual([]);
  });

  test('damaged files don’t stop the others being saved, and whoever is watching hears of each one', async () => {
    addFile(work, 'd.jpg');
    addFile(work, 'e.jpg');
    await run(work);
    const { pack } = await opened(work);
    const first = pack.photos[0]!;
    const sound = readFileSync(path.join(work.out, first.file));
    // As many in a row as it takes to give up when it is the connection that fails.
    for (const photo of pack.photos.slice(0, 3)) writeFileSync(path.join(work.out, photo.file), 'damaged');
    // The vault alone, so that nothing else asks for a picture and fetches it by the back door.
    const vault = createVault(app(await newStorage()).platform, '/');
    let heard = 0;
    vault.onStatus(() => (heard = vault.status().saved));
    await expect(vault.unlock(familyCode(work))).resolves.toMatchObject({ ok: true });
    await vi.waitFor(() => expect(vault.status()).toMatchObject({ fetching: false, saved: 2, total: 5 }), { timeout: 20_000 });
    expect(heard).toBe(2);

    // One put right and asked for directly, with no sync running: still heard of.
    writeFileSync(path.join(work.out, first.file), sound);
    (await vault.load(first.id))!.release();
    expect(heard).toBe(3);
  });

  test('photos published later arrive by themselves, and one taken down leaves a stand-in', async () => {
    const { photos, comeBack, storage } = await unlocked();
    await vi.waitFor(async () => expect(await savedCount(storage)).toBe(3), { timeout: 20_000 });
    const first = (await photos.list()).map((p) => p.id);
    let changes = 0;
    photos.onChange(() => changes++);

    addFile(work, 'd.jpg');
    rmSync(path.join(work.input, 'b.jpg'));
    await run(work, { remove: true });
    comeBack();
    await vi.waitFor(async () => expect((await photos.list()).length).toBe(3), { timeout: 20_000 });
    await vi.waitFor(() => expect(changes).toBeGreaterThan(0));
    const next = (await photos.list()).map((p) => p.id);
    expect(next.slice(0, 2)).toEqual([first[0], first[2]]);
    expect(first).not.toContain(next[2]);
    expect(await bytesOf(photos, first[1]!)).toMatch(/^data:image\/svg/);
    await vi.waitFor(async () => expect((await storage.entries('photos')).filter(([k]) => k.startsWith('file:')).length).toBe(3));
  });

  test('a wrong code is refused and nothing is kept', async () => {
    const other = workspace();
    addFile(other, 'x.jpg');
    await run(other);
    const storage = await newStorage();
    const device = app(storage);
    device.photos.takeFromAddress(formatCode(familyCode(other)));
    await device.photos.start();
    await vi.waitFor(() => expect(device.toasts.join()).toContain('didn’t open'), { timeout: 20_000 });
    expect(device.photos.source).toBe('starter');
    expect(await storage.entries('photos')).toEqual([]);
    expect(printed).toEqual([]);
    rmSync(other.root, { recursive: true, force: true });
  });

  test('a truncated list is refused when unlocking, and ignored once unlocked', async () => {
    const good = readFileSync(path.join(work.out, 'index.json'), 'utf8');
    writeFileSync(path.join(work.out, 'index.json'), good.slice(0, 500));
    const first = app(await newStorage());
    first.photos.takeFromAddress(formatCode(familyCode(work)));
    await first.photos.start();
    await vi.waitFor(() => expect(first.toasts.join()).toContain('couldn’t be read'), { timeout: 20_000 });
    expect(first.photos.source).toBe('starter');

    writeFileSync(path.join(work.out, 'index.json'), good);
    const { photos, comeBack } = await unlocked();
    writeFileSync(path.join(work.out, 'index.json'), good.slice(0, good.length - 100));
    const asked = requests.length;
    comeBack();
    await vi.waitFor(() => expect(requests.length).toBeGreaterThan(asked));
    expect((await photos.list()).length).toBe(3);
    expect(printed).toEqual([]);
  });

  test('a tampered or swapped photo is not shown or kept, and is tried again later', async () => {
    const { pack, key } = await opened(work);
    const [a, b, c] = pack.photos as [(typeof pack.photos)[0], (typeof pack.photos)[0], (typeof pack.photos)[0]];
    const file = (p: typeof a) => path.join(work.out, p.file);
    const originals = [a, b, c].map((p) => readFileSync(file(p)));
    const changed = Buffer.from(originals[0]!);
    changed[changed.length - 1]! ^= 1;
    writeFileSync(file(a), changed);
    writeFileSync(file(b), originals[2]!);
    writeFileSync(file(c), originals[1]!);

    const { photos, comeBack, storage } = await unlocked();
    for (const p of [a, b, c]) await expect(photos.load(p.id)).resolves.toBeNull();
    expect(await savedCount(storage)).toBe(0);
    let changes = 0;
    photos.onChange(() => changes++);
    [a, b, c].forEach((p, i) => writeFileSync(file(p), originals[i]!));
    await vi.waitFor(() => (comeBack(), expect(changes).toBeGreaterThan(0)), { timeout: 20_000, interval: 100 });
    for (const p of [a, b, c]) expect(await bytesOf(photos, p.id)).toEqual(await picture(work, key, p.id, p.file));
    expect(printed).toEqual([]);
  });

  test('with no connection a code from a link waits in memory, and works when the connection returns', async () => {
    online = false;
    const device = app(await newStorage());
    device.photos.takeFromAddress(formatCode(familyCode(work)));
    await device.photos.start();
    await vi.waitFor(() => expect(device.toasts.join()).toContain('can’t be reached'));
    online = true;
    device.reconnect();
    await vi.waitFor(() => expect(device.photos.source).toBe('family'), { timeout: 20_000 });
  });

  test('before anything is published a code is answered kindly', async () => {
    writeFileSync(path.join(work.out, 'index.json'), readFileSync('public/photos/index.json'));
    const vault = createVault(app(await newStorage()).platform, '/');
    await expect(vault.unlock(familyCode(work))).resolves.toEqual({ ok: false, reason: 'none' });
  });

  test('a changed code keeps the old pictures until the new one is typed; turning off removes everything', async () => {
    const storage = await newStorage();
    const vault = createVault(app(storage).platform, '/');
    await expect(vault.unlock(familyCode(work))).resolves.toEqual({ ok: true, kept: true });
    await vi.waitFor(() => expect(vault.status().saved).toBe(3), { timeout: 20_000 });
    const ids = vault.list()!.map((p) => p.id);

    await run(work, { newCode: true });
    await vault.sync();
    expect(vault.status()).toMatchObject({ on: true, codeChanged: true, saved: 3 });
    expect((await vault.load(ids[0]!))?.src).toMatch(/^blob:/);

    await expect(vault.unlock(familyCode(work, 'family-code-v2.txt'))).resolves.toMatchObject({ ok: true });
    expect(vault.list()!.map((p) => p.id)).toEqual(ids);
    await vi.waitFor(() => expect(vault.status()).toMatchObject({ codeChanged: false, saved: 3, fetching: false }), { timeout: 20_000 });

    await vault.turnOff();
    expect(vault.list()).toBeNull();
    expect((await storage.entries('photos')).map(([k]) => k)).toEqual(['known']);
    // Anything already on the album is still there in outline.
    expect((await vault.load(ids[0]!))?.src).toMatch(/^data:image\/svg/);
    await expect(vault.load('starter-01')).resolves.toBeUndefined();
    const later = createVault(app(storage).platform, '/');
    await later.restore();
    expect(later.list()).toBeNull();
  });
});
