// What history says, and the backup file.
import { describe, expect, test } from 'vitest';
import type { GameManifest } from '../../src/contracts/game';
import type { SavedGame } from '../../src/contracts/result';
import { BACKUP_STORES, STORE_NAMES } from '../../src/contracts/storage';
import { GAMES, manifestOf } from '../../src/games/registry';
import { contentsOf, makeBackup, readBackup, restoreBackup } from '../../src/history/backup';
import { endingText, endLines, gameStats, scoreText, settingStats, tallyOf, winRateText } from '../../src/history/stats';
import { createMemoryStorage } from '../../src/platform/memory-storage';
import { manyResults, result, saved } from './data';

describe('figures', () => {
  test('nothing played, nothing said', () => {
    expect(gameStats(GAMES, [])).toEqual([]);
  });

  test('times played, wins and bests, by setting', () => {
    const [klondike] = gameStats(GAMES, [
      result({ id: 'a', measures: { moves: 130, seconds: 300 } }),
      result({ id: 'b', measures: { moves: 110, seconds: 400 } }),
      result({ id: 'c', ending: 'natural', measures: { moves: 9, seconds: 20 } }),
      result({ id: 'd', settingKey: 'draw-3', ending: 'early' }),
    ]);
    // A game left early is neither won nor lost, and isn't counted as played.
    expect(klondike).toMatchObject({ played: 3, won: 2, lost: 1, left: 1, namesSettings: true });
    expect(klondike!.settings[1]).toMatchObject({ played: 0, won: 0, lost: 0, left: 1 });
    expect(klondike!.settings.map((s) => s.settingKey)).toEqual(['draw-1', 'draw-3']);
    expect(klondike!.settings[0]!.bests.map((b) => [b.measure.key, b.value])).toEqual([['moves', 110], ['seconds', 300]]);
    expect(klondike!.settings[1]!.bests).toEqual([]);
  });

  test('played is always won and lost together, and the win rate comes from those', () => {
    const many = manyResults(2000);
    for (const { played, won, lost, left } of [tallyOf(many), ...gameStats(GAMES, many)]) {
      expect(played).toBe(won + lost);
      expect(left).toBeGreaterThanOrEqual(0);
    }
    const rate = (won: number, lost: number) => winRateText({ played: won + lost, won, lost, left: 5 });
    expect(rate(0, 0)).toBe('–');
    expect(rate(2, 1)).toBe('67%');
    expect(rate(1, 1)).toBe('50%');
    expect(rate(3, 0)).toBe('100%');
    expect(rate(0, 3)).toBe('0%');
    // Rounding never hides a loss or a win.
    expect(rate(999, 1)).toBe('99%');
    expect(rate(1, 999)).toBe('1%');
    expect(endingText(result({ ending: 'natural' }))).toBe('Lost');
  });

  test('a game with one setting is not labelled', () => {
    expect(gameStats(GAMES, [result({ gameId: 'freecell', settingKey: 'standard' })])[0]!.namesSettings).toBe(false);
  });

  test('a game that arrives later needs no change: only its manifest is read', () => {
    const sudoku: GameManifest = {
      ...manifestOf('sudoku'),
      status: 'ready',
      options: [{ key: 'grade', label: 'Level', applies: 'new-game', default: 'gentle', choices: [{ value: 'gentle', label: 'Gentle' }, { value: 'tricky', label: 'Tricky' }] }],
      settingKey: (o) => o.grade!,
      settingLabel: (k) => (k === 'tricky' ? 'Tricky' : 'Gentle'),
      measures: [{ key: 'seconds', label: 'Quickest solve', better: 'lower', format: 'duration', winsOnly: true, personalBest: true }],
    };
    const first = result({ id: 's1', gameId: 'sudoku', settingKey: 'gentle', measures: { seconds: 500 } });
    const second = result({ id: 's2', gameId: 'sudoku', settingKey: 'gentle', measures: { seconds: 250 } });
    const [stats] = gameStats([sudoku], [first, second]);
    expect(stats!.settings[0]!.bests[0]!.value).toBe(250);
    expect(endLines(sudoku, second, [first])).toEqual(['Your quickest solve yet']);
  });

  test('the extra lines at the end of a game', () => {
    const klondike = manifestOf('klondike');
    const before = [result({ id: 'a', measures: { moves: 130, seconds: 300 } })];
    expect(endLines(klondike, result({ measures: { moves: 100, seconds: 400 } }), before)).toEqual(['Your fewest moves yet']);
    expect(endLines(klondike, result({ measures: { moves: 100, seconds: 100 } }), before)).toEqual(['Your fewest moves yet', 'Your fastest win yet']);
    expect(endLines(klondike, result({ measures: { moves: 130, seconds: 300 } }), before)).toEqual([]);
    expect(endLines(klondike, result({}), [])).toEqual(['Your first win at Klondike, first time out']);
    expect(endLines(klondike, result({ ending: 'natural' }), before)).toEqual([]);
    expect(endLines(klondike, result({ ending: 'early' }), [])).toEqual([]);
  });

  test('scores', () => {
    expect(scoreText(manifestOf('euchre'), result({ gameId: 'euchre', highlights: { us: 10, them: 7 } }))).toBe('10 to 7');
    expect(scoreText(manifestOf('cribbage'), result({ gameId: 'cribbage', highlights: { you: 98, computer: 121 } }))).toBe('98 to 121');
    expect(scoreText(manifestOf('spider'), result({ gameId: 'spider', measures: { score: 480 } }))).toBe('Score 480');
    expect(scoreText(manifestOf('freecell'), result({ gameId: 'freecell', moves: 1 }))).toBe('1 move');
  });

  test('2,000 results are worked through at once', () => {
    const results = manyResults(2000);
    const from = performance.now();
    const stats = gameStats(GAMES, results);
    settingStats(manifestOf('klondike'), 'draw-1', results);
    expect(performance.now() - from).toBeLessThan(500);
    expect(stats.reduce((sum, s) => sum + s.played + s.left, 0)).toBe(2000);
  });
});

async function filled() {
  const storage = createMemoryStorage();
  await storage.put('saves', 'klondike', saved());
  await storage.put('results', 'r1', result({ id: 'r1' }));
  await storage.put('settings', 'app', { speed: 'quick' });
  await storage.put('deals', 'klondike.draw-1', [3, 4]);
  await storage.put('rewards', 'state', { version: 1, album: [{ photoId: 'x' }], current: { photoId: 'y', count: 7 } });
  await storage.put('photos', 'key', 'SECRET');
  await storage.put('report', 'log', { errors: [] });
  return storage;
}
const facts = { appVersion: '0.1.0', now: Date.UTC(2026, 11, 30, 11, 30), utcOffsetMinutes: 0 };
const everything = async (storage: ReturnType<typeof createMemoryStorage>) =>
  Object.fromEntries(await Promise.all(STORE_NAMES.map(async (s) => [s, await storage.entries(s)] as const)));

describe('the backup file', () => {
  test('holds what it should, and restores onto a clean device', async () => {
    const storage = await filled();
    const backup = await makeBackup(storage, facts);
    expect(Object.keys(backup.stores)).toEqual([...BACKUP_STORES]);
    expect(JSON.stringify(backup)).not.toContain('SECRET');
    const reading = readBackup(JSON.stringify(backup));
    expect(reading.ok).toBe(true);
    if (!reading.ok) return;
    expect(contentsOf(reading.backup)).toEqual({ finished: 1, inProgress: ['klondike'], pictures: 1, pieces: 7 });
    const clean = createMemoryStorage();
    await clean.put('photos', 'key', 'KEPT');
    await clean.put('results', 'old', result({ id: 'old' }));
    await restoreBackup(clean, reading.backup);
    for (const store of ['saves', 'results', 'settings', 'deals', 'rewards'] as const) {
      expect(await clean.entries(store)).toEqual(await storage.entries(store));
    }
    // The photos here are this device's own, and stay.
    expect(await clean.get('photos', 'key')).toBe('KEPT');
  });

  test.each([
    ['an empty file', () => '', /empty/],
    ['a cut-off file', (good: string) => good.slice(0, good.length / 2), /cut short/],
    ['a photograph', () => '\u0089PNG\r\n…', /isn’t a copy/],
    ['another app’s file', () => '{"app":"something","stores":{}}', /isn’t a copy/],
    ['a changed file', (good: string) => good.replace('"quick"', '"quack"'), /damaged/],
    ['a newer format', (good: string) => good.replace('"format":1', '"format":9'), /newer version/],
  ])('%s is refused and explained', async (_name, spoil, words) => {
    const good = JSON.stringify(await makeBackup(await filled(), facts));
    const reading = readBackup(spoil(good));
    expect(reading).toMatchObject({ ok: false, reason: expect.stringMatching(words) });
  });

  test('a well-summed file with a broken game in it is refused', async () => {
    const storage = await filled();
    await storage.put('saves', 'klondike', { ...saved(), moves: 'none' } as unknown as SavedGame);
    expect(readBackup(JSON.stringify(await makeBackup(storage, facts)))).toMatchObject({ ok: false });
  });

  test('a restore the device refuses changes nothing', async () => {
    const storage = await filled();
    const backup = await makeBackup(storage, facts);
    const target = await filled();
    await target.put('results', 'mine', result({ id: 'mine' }));
    const before = await everything(target);
    backup.stores.rewards = [['state', () => 0]];
    await expect(restoreBackup(target, backup)).rejects.toThrow();
    expect(await everything(target)).toEqual(before);
  });
});

