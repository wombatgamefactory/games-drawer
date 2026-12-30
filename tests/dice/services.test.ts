// History, statistics, backup and reports know the dice games through their manifests and engines alone.
import { describe, expect, test } from 'vitest';
import type { GameId } from '../../src/contracts/game';
import type { GameResult } from '../../src/contracts/result';
import type { ReportScene } from '../../src/contracts/services';
import { DEFAULT_SETTINGS } from '../../src/contracts/settings';
import type { Engine } from '../../src/engine/engine';
import { fourrowsEngine } from '../../src/games/fourrows/engine/fourrows';
import { GAMES } from '../../src/games/registry';
import { yachtEngine } from '../../src/games/yacht/engine/yacht';
import { readBackup } from '../../src/history/backup';
import { gameStats, scoreText } from '../../src/history/stats';
import { fit, prepare } from '../../src/report/compose';
import { createLog } from '../../src/report/log';
import { takeSnapshot } from '../../src/report/snapshot';
// @ts-expect-error: a plain script, with no types of its own.
import { backupOf, readReport } from '../../tools/report/read.mjs';
import { playGame as playFourRows } from '../fourrows/matches';
import { fakePlatform } from '../report/helpers';
import { playGame as playYacht } from '../yacht/matches';

const games: [GameId, Engine<unknown>, () => { state: unknown; moves: string[] }][] = [
  ['yacht', yachtEngine as Engine<unknown>, () => playYacht(6, { player: 'medium', computer: 'medium' }, 'player')],
  ['fourrows', fourrowsEngine as Engine<unknown>, () => playFourRows(6, { player: 'medium', computer: 'medium' }, 'player')],
];

const result = (gameId: GameId, id: string, ending: GameResult['ending'], you: number): GameResult => ({
  schema: 1, id, gameId, options: { level: 'hard' }, settingKey: 'hard', seed: 6, dealKey: `${gameId}|hard|${id}`, knownWinnable: false, ending,
  startedAt: 1, endedAt: 2, utcOffsetMinutes: 0, activeSeconds: 500, playSeconds: 500, moves: 90,
  measures: { ...(ending === 'won' ? { score: you } : {}), top: you }, highlights: { you, computer: 100 }, appVersion: '0.1.0', award: 'recorded',
});

describe.each(games)('%s', (id, engine, play) => {
  test('statistics show wins, losses, the best winning score and the highest, by level (D5)', () => {
    const [stats] = gameStats(GAMES, [result(id, 'a', 'won', 210), result(id, 'b', 'natural', 230)]);
    expect(stats).toMatchObject({ won: 1, lost: 1, namesSettings: true });
    expect(stats!.settings[0]!.bests.map((b) => [b.measure.label, b.value])).toEqual([['Best winning score', 210], ['Highest score', 230]]);
    expect(scoreText(stats!.manifest, result(id, 'a', 'won', 210))).toBe('210 to 100');
  });

  test('a report made mid-game rebuilds the position, and its copy can be restored', async () => {
    const game = play();
    const moves = game.moves.slice(0, 40);
    const state = moves.reduce((now, move) => {
      const applied = engine.apply(now, move);
      if (!applied.ok) throw new Error(applied.reason);
      return applied.state;
    }, engine.create(6, {}));
    const platform = fakePlatform();
    const scene: ReportScene = { screen: id, game: { gameId: id, runId: 'run', engineVersion: engine.version, seed: 6, options: { level: 'hard' }, moves, state } };
    const payload = await takeSnapshot({ platform, settings: { get: (key) => DEFAULT_SETTINGS[key], onChange: () => () => undefined }, log: createLog(platform), engineFor: async () => engine }, scene);
    const fitted = fit(await prepare(payload), GAMES, 'Something odd.');
    expect(fitted.whole).toBe(true);
    const report = await readReport(fitted.email.body);
    expect(report.game.rebuilt).toBe(true);
    expect(report.game.state).toEqual(state);
    const reading = readBackup(JSON.stringify(await backupOf(report)));
    expect(reading.ok).toBe(true);
    if (reading.ok) expect(reading.backup.stores.saves![0]![1]).toMatchObject({ gameId: id, moves });
  });
});
