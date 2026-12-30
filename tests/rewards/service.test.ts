// The stored side: the shell's own transaction, restarts, pending results and awkward pictures.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import type { GameResult } from '../../src/contracts/result';
import type { PhotoEntry, PhotosService } from '../../src/contracts/services';
import type { AppStorage } from '../../src/contracts/storage';
import { GAMES } from '../../src/games/registry';
import { createMemoryStorage } from '../../src/platform/memory-storage';
import { createRewardsService } from '../../src/rewards/service';
import type { RewardsApp } from '../../src/rewards/service';
import type { State } from '../../src/rewards/engine/state';
import { recordEnd } from '../../src/shell/keeper';
import { noon, pictures } from './helpers';

/** A photos service whose list and pictures can be made late, broken or longer. */
function fakePhotos(list: PhotoEntry[] = pictures(3)) {
  const control = { list, broken: new Set<string>(), offline: false, hang: false };
  const listeners = new Set<() => void>();
  const photos = {
    source: 'starter' as const,
    list: () => (control.hang ? new Promise<PhotoEntry[]>(() => {}) : control.offline ? Promise.reject(new Error('offline')) : Promise.resolve(control.list)),
    load: async (id: string) => {
      const entry = control.list.find((p) => p.id === id);
      return entry ? { ...entry, src: id, release: () => undefined } : null;
    },
    onChange: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  } as unknown as PhotosService;
  return { photos, control, changed: () => listeners.forEach((l) => l()) };
}

async function open(storage: AppStorage, source = fakePhotos(), at = noon(1)) {
  const clock = { at };
  const app = {
    platform: {
      storage,
      now: () => clock.at,
      utcOffsetMinutes: () => 0,
      onOnlineChange: () => () => undefined,
      onVisibilityChange: () => () => undefined,
    },
    games: GAMES,
    photos: source.photos,
  } as unknown as RewardsApp;
  const core = createRewardsService(app, { probe: async (src) => !source.control.broken.has(src), patienceMs: 200, startPatienceMs: 100 });
  await core.start();
  return { core, app, clock, source };
}

let serial = 0;
const result = (changes: Partial<GameResult> = {}): Omit<GameResult, 'award'> => {
  serial += 1;
  return {
    schema: 1,
    id: `run-${serial}`,
    gameId: 'klondike',
    options: { draw: '1' },
    settingKey: 'draw-1',
    seed: serial,
    dealKey: `klondike|draw-1|${serial}`,
    knownWinnable: false,
    ending: 'won',
    startedAt: noon(1) - 60_000,
    endedAt: noon(1),
    utcOffsetMinutes: 0,
    activeSeconds: 400,
    playSeconds: 400,
    moves: 100,
    measures: { moves: 100, seconds: 400 },
    highlights: {},
    appVersion: 'test',
    ...changes,
  };
};

const stored = (storage: AppStorage) => storage.get<State>('rewards', 'state') as Promise<State>;
const quiet = { captureError: () => undefined };

describe('rewards in storage', () => {
  test('RW12: a first launch has 4 pieces on the first picture, and a restart adds none', async () => {
    const storage = createMemoryStorage();
    await open(storage);
    expect((await stored(storage)).current).toMatchObject({ photoId: 'p01', count: 4 });
    await open(storage);
    expect((await stored(storage)).current!.count).toBe(4);
  });

  test('RW14: the award is saved with the result, and the same result twice pays once', async () => {
    const storage = createMemoryStorage();
    const { core } = await open(storage);
    const game = result();
    const first = await recordEnd(storage, core, quiet, game);
    expect(first.award).toMatchObject({ show: true, pieces: 14 });
    expect((await stored(storage)).current!.count).toBe(18);
    expect(core.state.current!.count).toBe(18);
    const again = await recordEnd(storage, core, quiet, game);
    expect(again.award).toBeNull();
    // Even after a restart, and even if the rewards side is asked directly.
    const restarted = await open(storage);
    expect((await recordEnd(storage, restarted.core, quiet, game)).award).toBeNull();
    const direct = await storage.transaction(['results', 'saves', 'rewards'], async (tx) => restarted.core.recordGameEnd(tx, { ...game, award: 'recorded' }, null));
    expect(direct).toMatchObject({ show: true, pieces: 0 });
    expect((await stored(storage)).current!.count).toBe(18);
  });

  test('RW14: if the transaction fails nothing changes, in storage or in memory', async () => {
    const storage = createMemoryStorage();
    const { core } = await open(storage);
    await expect(
      storage.transaction(['results', 'saves', 'rewards'], async (tx) => {
        await core.recordGameEnd(tx, { ...result(), award: 'recorded' }, null);
        throw new Error('the device gave up');
      }),
    ).rejects.toThrow();
    expect((await stored(storage)).current!.count).toBe(4);
    expect(core.state.current!.count).toBe(4);
  });

  test('a pending result is settled at start-up, once', async () => {
    const storage = createMemoryStorage();
    const first = await open(storage);
    const failing = { ...first.core, recordGameEnd: async () => Promise.reject(new Error('broke')) };
    const game = result();
    await recordEnd(storage, failing, quiet, game);
    expect((await storage.get<GameResult>('results', game.id))!.award).toBe('pending');
    expect((await stored(storage)).current!.count).toBe(4);
    await open(storage);
    expect((await storage.get<GameResult>('results', game.id))!.award).toBe('recorded');
    expect((await stored(storage)).current!.count).toBe(18);
    await open(storage);
    expect((await stored(storage)).current!.count).toBe(18);
  });

  test('killed after the award, the finished picture still waits until its screen is closed', async () => {
    const storage = createMemoryStorage();
    const { core } = await open(storage);
    for (let i = 0; i < 3; i++) await recordEnd(storage, core, quiet, result());
    const restarted = await open(storage);
    expect(restarted.core.state.unseenCompletions).toEqual([{ photoId: 'p01', round: 1 }]);
    expect((await open(storage)).core.state.unseenCompletions).toHaveLength(1);
    await restarted.core.seen('p01', 1);
    expect((await open(storage)).core.state.unseenCompletions).toEqual([]);
  });

  test('a picture that will not load is passed over', async () => {
    const source = fakePhotos();
    source.control.broken.add('p01');
    const storage = createMemoryStorage();
    await open(storage, source);
    expect((await stored(storage)).current!.photoId).toBe('p02');
  });

  test('pictures arriving late: start-up does not wait, pieces are kept and placed when they come', async () => {
    const source = fakePhotos();
    source.control.hang = true;
    const storage = createMemoryStorage();
    const { core } = await open(storage, source);
    expect((await storage.get<State>('rewards', 'state'))!.current).toBeNull();
    const prepared = await core.prepareGameEnd();
    await storage.transaction(['results', 'saves', 'rewards'], (tx) => core.recordGameEnd(tx, { ...result(), award: 'recorded' }, prepared));
    expect((await stored(storage)).owed).toBe(18);
    source.control.hang = false;
    source.changed();
    await core.reconcile();
    expect((await stored(storage)).current).toMatchObject({ photoId: 'p01', count: 18 });
  });

  test('a list that cannot be had never stops a game being recorded', async () => {
    const source = fakePhotos();
    source.control.offline = true;
    const storage = createMemoryStorage();
    const { core } = await open(storage, source);
    expect((await recordEnd(storage, core, quiet, result())).award).toMatchObject({ pieces: 14 });
    expect((await stored(storage)).owed).toBe(18);
  });

  test('pictures running out, then new ones added', async () => {
    const source = fakePhotos(pictures(1));
    const storage = createMemoryStorage();
    const { core } = await open(storage, source);
    for (let i = 0; i < 3; i++) await recordEnd(storage, core, quiet, result());
    expect(core.state.current).toMatchObject({ photoId: 'p01', round: 2 });
    expect(core.state.repeatNotice).toBe(true);
    await core.noticesShown({ repeat: true, added: false });
    expect([core.state.repeatNotice, core.state.repeatNoticeShown]).toEqual([false, true]);
    source.control.list = [...pictures(1), ...pictures(1, 'new')];
    source.changed();
    await core.reconcile();
    expect(core.state.newNotice).toBe(true);
    expect(core.state.current!.photoId).toBe('p01');
    for (let i = 0; i < 12; i++) await recordEnd(storage, core, quiet, result({ endedAt: noon(1, 13) }));
    expect([core.state.current!.photoId, ...core.state.album.map((a) => a.photoId)]).toContain('new01');
  });

  test('RW27: the starter set round and round: longest ago first, one entry each, said once', async () => {
    const starters = JSON.parse(readFileSync('public/starter/list.json', 'utf8')) as PhotoEntry[];
    const ids = starters.map((picture) => picture.id);
    const storage = createMemoryStorage();
    const { core } = await open(storage, fakePhotos(starters));
    const completed: string[] = [];
    const dates = new Map<string, string>();
    let raised = 0;
    for (let day = 1; completed.length < ids.length * 3 && day < 2000; day++) {
      await recordEnd(storage, core, quiet, result({ endedAt: noon(day) }));
      for (const { photoId, round } of core.state.unseenCompletions) {
        completed.push(photoId);
        expect(round).toBe(Math.ceil(completed.length / ids.length));
        await core.seen(photoId, round);
      }
      for (const entry of core.state.album) {
        if (!dates.has(entry.photoId)) dates.set(entry.photoId, entry.firstDoneDate);
        expect(entry.firstDoneDate).toBe(dates.get(entry.photoId));
      }
      expect(core.state.album.length).toBeLessThanOrEqual(ids.length);
      if (core.state.repeatNotice) {
        raised += 1;
        expect(completed.length).toBe(ids.length);
        await core.noticesShown({ repeat: true, added: false });
      }
    }
    expect(completed).toEqual([...ids, ...ids, ...ids]);
    expect(raised).toBe(1);
  });

  test('RW25: the welcome back is said once after 14 days away', async () => {
    const storage = createMemoryStorage();
    await open(storage);
    const back = await open(storage, fakePhotos(), noon(15));
    expect(back.core.statusLine()).toBe('Lovely to see you. Your picture is just as you left it.');
    expect(back.core.statusLine()).toBe('Finish a game today for 6 extra pieces.');
    expect((await open(storage, fakePhotos(), noon(16))).core.statusLine()).toBe('Finish a game today for 6 extra pieces.');
  });

  test('a clock changed between launches pays no day twice', async () => {
    const storage = createMemoryStorage();
    let session = await open(storage, fakePhotos(), noon(10));
    await recordEnd(storage, session.core, quiet, result({ endedAt: noon(10) }));
    for (const day of [3, 20, 10]) {
      session = await open(storage, fakePhotos(), noon(day));
      await recordEnd(storage, session.core, quiet, result({ endedAt: noon(day) }));
    }
    const state = await stored(storage);
    // Days 10, 3 and 20 each paid once: 4 welcome, then 14, 10, 10 and 4.
    expect(state.album.length * 24 + state.current!.count).toBe(4 + 14 + 10 + 10 + 4);
  });
});
