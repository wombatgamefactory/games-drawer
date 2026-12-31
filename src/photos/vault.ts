// The family photos on this device: opening them with the code, keeping them, fetching new ones. No screen
// code here.
//
// What is stored, in the `photos` store (never in a backup or a report):
//   key      the AES key made from the family code, as a CryptoKey that can't be read out. Not the code.
//   index    the published list, still encrypted
//   file:…   each photo, still encrypted
//   saved    the names of those files
//   known    id and size of every family photo there has been, so that each can always be shown in some form
import type { LoadedPhoto, PhotoEntry } from '../contracts/services';
import type { Platform } from '../contracts/platform';
import { deriveKey, INDEX_FILE, openIndex, openPhoto, readIndex } from './format';
import type { IndexFile, Pack, PackPhoto } from './format';

export type UnlockResult = { ok: true; kept: boolean } | { ok: false; reason: 'wrong' | 'offline' | 'none' | 'damaged' | 'unsupported' };

export interface VaultStatus {
  /** Family photos are turned on and their list is open. */
  on: boolean;
  total: number;
  /** How many are stored on this device, ready without a connection. */
  saved: number;
  fetching: boolean;
  /** The published photos are now under a different code. */
  codeChanged: boolean;
}

interface KeyRecord {
  version: 1;
  key: CryptoKey;
  salt: string;
  iterations: number;
}

const WAIT_MS = 30_000;

export function createVault(platform: Platform, base: string) {
  const storage = platform.storage;
  const folder = `${base}photos/`;
  let keyed: KeyRecord | null = null;
  let index: IndexFile | null = null;
  let pack: Pack | null = null;
  let known = new Map<string, [number, number]>();
  let saved = new Set<string>();
  let codeChanged = false;
  /** Goes up when the photos are turned on or off, so that work begun before is dropped. */
  let era = 0;
  let syncing: Promise<void> | null = null;
  let again = false;
  /** Photos asked for that couldn't be given; when one arrives, whoever asked is told. */
  const missed = new Set<string>();
  const listListeners = new Set<() => void>();
  const statusListeners = new Set<() => void>();

  const tell = (listeners: Set<() => void>) => {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
        // One screen's trouble mustn't stop the rest hearing.
      }
    }
  };
  const statusChanged = () => tell(statusListeners);
  const listChanged = () => {
    statusChanged();
    tell(listListeners);
  };

  /** Storage that is full or refused costs offline use, nothing else. */
  async function quietly(work: () => Promise<unknown>): Promise<boolean> {
    try {
      await work();
      return true;
    } catch {
      return false;
    }
  }

  const request = (name: string, cache: RequestCache) => fetch(folder + name, { cache, signal: AbortSignal.timeout(WAIT_MS) });

  const signature = (p: Pack | null): string =>
    JSON.stringify([p?.photos.map((x) => [x.id, x.file, x.caption, x.subject]), p?.retired.map((x) => x.id)]);

  function remember(next: Pack): void {
    for (const p of [...next.retired, ...next.photos]) known.set(p.id, [p.width, p.height]);
  }
  const keepKnown = () => storage.put('photos', 'known', [...known]);

  async function forget(files: string[]): Promise<void> {
    if (files.length === 0) return;
    await quietly(() =>
      storage.transaction(['photos'], async (tx) => {
        for (const file of files) await tx.delete('photos', `file:${file}`);
        const kept = ((await tx.get<string[]>('photos', 'saved')) ?? []).filter((name) => !files.includes(name));
        await tx.put('photos', 'saved', kept);
      }),
    );
    for (const file of files) saved.delete(file);
  }

  async function store(file: string, bytes: ArrayBuffer, mine: number): Promise<void> {
    const done = await quietly(() =>
      storage.transaction(['photos'], async (tx) => {
        if (mine !== era) return;
        const names = new Set((await tx.get<string[]>('photos', 'saved')) ?? []);
        names.add(file);
        await tx.put('photos', `file:${file}`, bytes);
        await tx.put('photos', 'saved', [...names]);
      }),
    );
    if (!done || mine !== era) return;
    saved.add(file);
    // Also when the picture was fetched because someone asked for it, outside a sync.
    statusChanged();
  }

  /**
   * The picture itself, from this device or else the site. `bad` if neither has a sound copy, and
   * `unreachable` if the site couldn't be asked.
   */
  async function bytesOf(photo: PackPhoto): Promise<Uint8Array<ArrayBuffer> | 'bad' | 'unreachable'> {
    const mine = era;
    const key = keyed?.key;
    if (!key) return 'bad';
    try {
      const held = await storage.get<ArrayBuffer>('photos', `file:${photo.file}`);
      if (held) return await openPhoto(key, held, photo.id, photo.file);
    } catch {
      await forget([photo.file]);
    }
    try {
      // A second go past the browser's own copy, in case that is the damaged one.
      for (const cache of ['default', 'reload'] as const) {
        const response = await request(photo.file, cache);
        if (!response.ok) return response.status >= 500 ? 'unreachable' : 'bad';
        const sealed = await response.arrayBuffer();
        try {
          const plain = await openPhoto(key, sealed, photo.id, photo.file);
          await store(photo.file, sealed, mine);
          return plain;
        } catch {
          // Changed, cut short or somebody else's: never kept.
        }
      }
    } catch {
      return 'unreachable'; // Tried again later.
    }
    return 'bad';
  }

  async function refreshList(mine: number): Promise<void> {
    if (!keyed) return;
    let next: IndexFile;
    try {
      const response = await request(INDEX_FILE, 'no-cache');
      if (!response.ok) return;
      const published = readIndex(await response.text());
      if (published?.kind !== 'pack') return;
      next = published.index;
    } catch {
      return;
    }
    if (mine !== era || !keyed) return;
    if (next.kdf.salt !== keyed.salt || next.kdf.iterations !== keyed.iterations) {
      if (!codeChanged) {
        codeChanged = true;
        statusChanged();
      }
      return;
    }
    if (codeChanged) {
      codeChanged = false;
      statusChanged();
    }
    if (pack && next.data === index?.data) return;
    let opened: Pack;
    try {
      opened = await openIndex(keyed.key, next);
    } catch {
      return; // Damaged on the way: keep what we have.
    }
    if (mine !== era) return;
    const before = pack;
    index = next;
    pack = opened;
    remember(opened);
    await quietly(() => storage.put('photos', 'index', next));
    await quietly(keepKnown);
    const wanted = new Set(opened.photos.map((p) => p.file));
    await forget([...saved].filter((file) => !wanted.has(file)));
    if (mine !== era) return;
    if (signature(before) !== signature(opened)) listChanged();
  }

  async function fetchAll(mine: number): Promise<void> {
    const wanted = pack?.photos.filter((p) => !saved.has(p.file)) ?? [];
    let failures = 0;
    for (const photo of wanted) {
      // Three in a row means there's no connection to speak of.
      if (mine !== era || failures >= 3) break;
      if (saved.has(photo.file)) continue;
      // A damaged file is no reason to leave the others unfetched.
      failures = (await bytesOf(photo)) === 'unreachable' ? failures + 1 : 0;
      statusChanged();
    }
    if (mine !== era) return;
    const arrived = [...missed].filter((id) => pack?.photos.some((p) => p.id === id && saved.has(p.file)));
    if (arrived.length === 0) return;
    for (const id of arrived) missed.delete(id);
    listChanged();
  }

  /** Look for new photos and store any not yet on this device. One run at a time. */
  function sync(): Promise<void> {
    if (syncing) {
      again = true;
      return syncing;
    }
    if (!keyed) return Promise.resolve();
    syncing = (async () => {
      do {
        again = false;
        const mine = era;
        await refreshList(mine);
        await fetchAll(mine);
      } while (again && keyed);
    })()
      .catch(() => undefined)
      .finally(() => {
        syncing = null;
        statusChanged();
      });
    statusChanged();
    return syncing;
  }

  /** Read what is on this device. Quick: nothing here touches the network. */
  async function restore(): Promise<void> {
    try {
      known = new Map((await storage.get<[string, [number, number]][]>('photos', 'known')) ?? []);
      const record = await storage.get<KeyRecord>('photos', 'key');
      if (!record?.key) return;
      keyed = record;
      saved = new Set((await storage.get<string[]>('photos', 'saved')) ?? []);
      const held = await storage.get<IndexFile>('photos', 'index');
      if (!held) return;
      pack = await openIndex(record.key, held);
      index = held;
      remember(pack);
    } catch {
      // A damaged list is fetched again by the next sync.
    }
  }

  /** Whether there are family photos for a code to open. Those seen here before count, connection or not. */
  async function published(): Promise<boolean> {
    if (known.size > 0) return true;
    try {
      const response = await request(INDEX_FILE, 'no-cache');
      return response.ok && readIndex(await response.text())?.kind === 'pack';
    } catch {
      return false;
    }
  }

  async function unlock(code: string): Promise<UnlockResult> {
    if (!globalThis.crypto?.subtle) return { ok: false, reason: 'unsupported' };
    let next: IndexFile;
    try {
      const response = await request(INDEX_FILE, 'no-cache');
      if (!response.ok) return { ok: false, reason: response.status === 404 ? 'none' : 'offline' };
      const published = readIndex(await response.text());
      if (!published) return { ok: false, reason: 'damaged' };
      if (published.kind === 'empty') return { ok: false, reason: 'none' };
      next = published.index;
    } catch {
      return { ok: false, reason: 'offline' };
    }
    let key: CryptoKey;
    let opened: Pack;
    try {
      key = await deriveKey(code, next.kdf.salt, next.kdf.iterations, ['decrypt']);
      opened = await openIndex(key, next);
    } catch {
      return { ok: false, reason: 'wrong' };
    }
    era++;
    const old = pack?.photos.map((p) => p.file) ?? [];
    keyed = { version: 1, key, salt: next.kdf.salt, iterations: next.kdf.iterations };
    index = next;
    pack = opened;
    codeChanged = false;
    remember(opened);
    const record = keyed;
    const kept =
      storage.mode === 'device' &&
      (await quietly(() =>
        storage.transaction(['photos'], async (tx) => {
          await tx.put('photos', 'key', record);
          await tx.put('photos', 'index', next);
        }),
      ));
    await quietly(keepKnown);
    const wanted = new Set(opened.photos.map((p) => p.file));
    await forget(old.filter((file) => !wanted.has(file)));
    void platform.install.requestPersistence().catch(() => undefined);
    listChanged();
    void sync();
    return { ok: true, kept };
  }

  async function turnOff(): Promise<void> {
    era++;
    keyed = null;
    index = null;
    pack = null;
    codeChanged = false;
    saved = new Set();
    missed.clear();
    await quietly(() =>
      storage.transaction(['photos'], async (tx) => {
        for (const [name] of await tx.entries('photos')) {
          if (name !== 'known') await tx.delete('photos', name);
        }
      }),
    );
    listChanged();
  }

  /** Shown where a family photo used to be, once it has been taken down or the photos turned off. */
  function standIn(id: string, width: number, height: number): LoadedPhoto {
    const unit = Math.min(width, height) / 12;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<rect width="100%" height="100%" fill="#efe5d0"/>
<g transform="translate(${width / 2} ${height / 2 - unit})" fill="none" stroke="#3d7a61" stroke-width="${unit / 6}" stroke-linejoin="round">
<rect x="${-unit * 2}" y="${-unit * 1.5}" width="${unit * 4}" height="${unit * 3}" rx="${unit / 4}"/><path d="M${-unit * 1.5} ${unit}l${unit} ${-unit * 1.3} ${unit * 0.8} ${unit * 0.9} ${unit * 0.6} ${-unit * 0.6} ${unit * 0.9} ${unit}"/></g>
<text x="50%" y="${height / 2 + unit * 2.6}" text-anchor="middle" font-family="sans-serif" font-size="${unit * 0.7}" fill="#22302a">This family photo isn’t here just now</text></svg>`;
    return { id, width, height, src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, release: () => undefined };
  }

  const entry = ({ id, width, height, subject, caption }: PackPhoto): PhotoEntry => ({
    id,
    width,
    height,
    ...(subject ? { subject } : {}),
    ...(caption ? { caption } : {}),
  });

  return {
    restore,
    sync,
    published,
    unlock,
    turnOff,
    status(): VaultStatus {
      return {
        on: pack !== null,
        total: pack?.photos.length ?? 0,
        saved: pack?.photos.filter((p) => saved.has(p.file)).length ?? 0,
        fetching: syncing !== null,
        codeChanged,
      };
    },
    /** Null while family photos are off. */
    list: (): PhotoEntry[] | null => pack?.photos.map(entry) ?? null,
    /** Undefined if `id` was never a family photo. Never rejects. */
    async load(id: string): Promise<LoadedPhoto | null | undefined> {
      const photo = pack?.photos.find((p) => p.id === id);
      if (!photo) {
        const size = known.get(id);
        return size ? standIn(id, ...size) : undefined;
      }
      const bytes = await bytesOf(photo);
      if (typeof bytes === 'string') {
        missed.add(id);
        return null;
      }
      const url = URL.createObjectURL(new Blob([bytes], { type: bytes[0] === 0x89 ? 'image/png' : 'image/jpeg' }));
      return { ...entry(photo), src: url, release: () => URL.revokeObjectURL(url) };
    },
    onList(listener: () => void) {
      listListeners.add(listener);
      return () => void listListeners.delete(listener);
    },
    onStatus(listener: () => void) {
      statusListeners.add(listener);
      return () => void statusListeners.delete(listener);
    },
  };
}

export type Vault = ReturnType<typeof createVault>;
