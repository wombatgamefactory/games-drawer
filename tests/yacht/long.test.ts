// The long matches: 1,000 games for each pairing. Run with GD_LONG=1; the figures go to
// test-output/yacht-matches.txt.
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { replay } from '../../src/engine/engine';
import { yachtEngine } from '../../src/games/yacht/engine/yacht';
import { playGame, series } from './matches';

test.skipIf(!process.env.GD_LONG)('1,000 games of each pairing', () => {
  const lines: string[] = [];
  // Every game goes through the engine, which refuses an illegal move; a sample is replayed as well.
  for (let seed = 1; seed <= 1000; seed += 50) {
    const { state, moves } = playGame(seed, { player: 'hard', computer: 'easy' });
    expect(replay(yachtEngine, seed, {}, moves).at(-1)).toEqual(state);
  }
  const results = {} as Record<string, ReturnType<typeof series>>;
  for (const [a, b] of [['easy', 'easy'], ['medium', 'medium'], ['hard', 'hard'], ['hard', 'easy'], ['hard', 'medium'], ['medium', 'easy']] as const) {
    const s = (results[`${a} v ${b}`] = series(a, b, 1000));
    lines.push(`${a} v ${b}: ${s.games} games, half each going first; ${a} won ${((100 * s.won) / s.games).toFixed(1)}%; average ${s.averages[0].toFixed(1)} v ${s.averages[1].toFixed(1)}; highest ${s.highest}`);
  }
  mkdirSync('test-output', { recursive: true });
  writeFileSync('test-output/yacht-matches.txt', `${lines.join('\n')}\n`);
  console.log(lines.join('\n'));
  expect(results['hard v easy']!.won).toBeGreaterThan(750);
  expect(results['hard v medium']!.won).toBeGreaterThan(500);
  expect(results['hard v hard']!.averages[0]).toBeGreaterThan(230);
}, 1_700_000);
