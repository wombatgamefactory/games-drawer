import { describe, expect, test, vi } from 'vitest';
import type { GameResult, SavedGame } from '../../src/contracts/result';
import type { StorageTx } from '../../src/contracts/storage';
import { StorageError } from '../../src/contracts/storage';
import { createMemoryStorage } from '../../src/platform/memory-storage';
import { dealKeyOf, loadSave, loadSaves, previousResult, recordEnd } from '../../src/shell/keeper';

const result = (over: Partial<GameResult> = {}): Omit<GameResult, 'award'> => ({
  schema: 1, id: 'run-1', gameId: 'klondike', options: { draw: '1' }, settingKey: 'draw-1', seed: 9, dealKey: dealKeyOf('klondike', 'draw-1', 9),
  knownWinnable: false, ending: 'won', startedAt: 1, endedAt: 2, utcOffsetMinutes: 0, activeSeconds: 100, playSeconds: 90, moves: 80,
  measures: { moves: 80, seconds: 90 }, highlights: {}, appVersion: 'test', ...over,
});
const save = (over: Partial<SavedGame> = {}): SavedGame => ({
  schema: 1, runId: 'run-1', gameId: 'klondike', seed: 9, options: {}, settingKey: 'draw-1', knownWinnable: false, engineVersion: 1,
  moves: [], state: {}, startedAt: 1, updatedAt: 1, activeMs: 0, playMs: 0, ...over,
});
const report = () => ({ captureError: vi.fn() });

/** A stand-in for the rewards folder that counts pieces. */
const rewards = (fail = false) => ({
  prepareGameEnd: vi.fn(async () => 'pictures'),
  recordGameEnd: vi.fn(async (tx: StorageTx, _result: GameResult, prepared: unknown) => {
    expect(prepared).toBe('pictures');
    await tx.put('rewards', 'pieces', ((await tx.get<number>('rewards', 'pieces')) ?? 0) + 3);
    if (fail) throw new Error('award failed');
    return { show: true, pieces: 3 };
  }),
});

describe('ending a game (RW14)', () => {
  test('writes the result, deletes the save and adds the award together', async () => {
    const storage = createMemoryStorage();
    await storage.put('saves', 'klondike', save());
    const { award, saved } = await recordEnd(storage, rewards(), report(), result());
    expect(saved).toBe(true);
    expect(award?.pieces).toBe(3);
    expect(await storage.get('saves', 'klondike')).toBeUndefined();
    expect(await storage.get('results', 'run-1')).toMatchObject({ award: 'recorded', dealKey: 'klondike|draw-1|9' });
    expect(await storage.get('rewards', 'pieces')).toBe(3);
  });

  test('recording the same game twice pays once', async () => {
    const storage = createMemoryStorage();
    await recordEnd(storage, rewards(), report(), result());
    const again = await recordEnd(storage, rewards(), report(), result());
    expect(again).toEqual({ award: null, saved: true });
    expect(await storage.get('rewards', 'pieces')).toBe(3);
  });

  test('if the award fails the result is still kept, marked pending, and no part of the award is', async () => {
    const storage = createMemoryStorage();
    await storage.put('saves', 'klondike', save());
    const log = report();
    expect(await recordEnd(storage, rewards(true), log, result())).toEqual({ award: null, saved: true });
    expect(await storage.get('results', 'run-1')).toMatchObject({ award: 'pending' });
    expect(await storage.get('rewards', 'pieces')).toBeUndefined();
    expect(log.captureError).toHaveBeenCalled();
  });

  test('if the device is full the game in progress is left alone', async () => {
    const storage = createMemoryStorage();
    await storage.put('saves', 'klondike', save());
    const full = { ...storage, transaction: async () => { throw new StorageError('full', null); } };
    expect((await recordEnd(full, rewards(), report(), result())).saved).toBe(false);
    expect(await storage.get('saves', 'klondike')).toBeDefined();
  });

  test('a newer game in progress is not deleted', async () => {
    const storage = createMemoryStorage();
    await storage.put('saves', 'klondike', save({ runId: 'run-2' }));
    await recordEnd(storage, rewards(), report(), result());
    expect(await storage.get('saves', 'klondike')).toMatchObject({ runId: 'run-2' });
  });
});

describe('reading', () => {
  test('damaged saves are ignored', async () => {
    const storage = createMemoryStorage();
    await storage.put('saves', 'klondike', { schema: 1, runId: 'x' });
    await storage.put('saves', 'spider', save({ gameId: 'spider', updatedAt: 5 }));
    await storage.put('saves', 'pyramid', save({ gameId: 'pyramid', updatedAt: 9 }));
    expect(await loadSave(storage, 'klondike')).toBeNull();
    expect((await loadSaves(storage)).map((s) => s.gameId)).toEqual(['pyramid', 'spider']);
  });

  test('the previous result is the latest one that reached its own end', async () => {
    const storage = createMemoryStorage();
    for (const [id, endedAt, ending] of [['a', 1, 'won'], ['b', 3, 'natural'], ['c', 9, 'early']] as const) {
      await storage.put('results', id, { ...result({ id, endedAt, ending }), award: 'recorded' });
    }
    expect((await previousResult(storage, 'klondike'))?.id).toBe('b');
    expect(await previousResult(storage, 'euchre')).toBeNull();
  });
});
