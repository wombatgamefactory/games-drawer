// The long matches: at least 1,000 games for each pairing. Run with GD_LONG=1; the figures go to
// test-output/fourrows-matches.txt.
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { replay } from '../../src/engine/engine';
import { fourrowsEngine } from '../../src/games/fourrows/engine/fourrows';
import { playGame, series } from './matches';

test.skipIf(!process.env.GD_LONG)('many games of each pairing', () => {
  const lines: string[] = [];
  // Every game goes through the engine, which refuses an illegal move; a sample is replayed as well.
  for (let seed = 1; seed <= 1000; seed += 20) {
    const { state, moves } = playGame(seed, { player: 'hard', computer: 'easy' });
    expect(replay(fourrowsEngine, seed, {}, moves).at(-1)).toEqual(state);
  }
  const results = {} as Record<string, ReturnType<typeof series>>;
  for (const [a, b] of [['easy', 'easy'], ['medium', 'medium'], ['hard', 'hard'], ['hard', 'easy'], ['hard', 'medium'], ['medium', 'easy']] as const) {
    const games = a === b ? 1000 : 4000;
    const s = (results[`${a} v ${b}`] = series(a, b, games, 500_000));
    lines.push(`${a} v ${b}: ${s.games} games, half each throwing first; ${a} won ${((100 * s.won) / s.games).toFixed(1)}% (ties halved); average ${s.averages[0].toFixed(1)} v ${s.averages[1].toFixed(1)}; highest ${s.highest}; ${s.throws.toFixed(1)} throws a game`);
  }
  mkdirSync('test-output', { recursive: true });
  writeFileSync('test-output/fourrows-matches.txt', `${lines.join('\n')}\n`);
  console.log(lines.join('\n'));
  expect(results['hard v easy']!.won / 4000).toBeGreaterThan(0.8);
  expect(results['hard v medium']!.won / 4000).toBeGreaterThan(0.55);
}, 1_700_000);
