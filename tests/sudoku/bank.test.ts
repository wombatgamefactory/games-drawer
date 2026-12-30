// Every puzzle in the bank, checked by the second opinion in checker.ts, and then by the engine's own
// reasoning solver.
import { statSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { BANK } from '../../src/games/sudoku/engine/bank';
import { LEVELS, solve } from '../../src/games/sudoku/engine/logic';
import { puzzleText } from '../../src/games/sudoku/engine/puzzles';
import { answers, levelOfPuzzle, unpack } from './checker';

test('the bank is compact', () => {
  expect(statSync('src/games/sudoku/engine/bank.ts').size).toBeLessThan(120 * 1024);
});

test('no puzzle appears twice', () => {
  const all = LEVELS.flatMap((level) => BANK[level].trim().split('\n'));
  expect(new Set(all).size).toBe(all.length);
});

for (const level of LEVELS) {
  describe(level, () => {
    const lines = BANK[level].trim().split('\n');

    test('at least 300 puzzles, each well formed, with its clues placed symmetrically', () => {
      expect(lines.length).toBeGreaterThanOrEqual(300);
      for (const [n, line] of lines.entries()) {
        const grid = unpack(line);
        expect(grid).toHaveLength(81);
        expect(puzzleText(level, n)).toBe(grid.join(''));
        expect(grid.every((v, i) => !v === !grid[80 - i])).toBe(true);
      }
    });

    test('every puzzle has exactly one answer', () => {
      expect(lines.filter((line) => answers(unpack(line)).length !== 1)).toEqual([]);
    }, 300_000);

    test('every puzzle needs the techniques of this level, no more and no less', () => {
      const wrong = lines.flatMap((line, n) => (levelOfPuzzle(unpack(line)) === level ? [] : [`${n}: ${levelOfPuzzle(unpack(line))}`]));
      expect(wrong).toEqual([]);
    }, 300_000);

    test('the engine’s reasoning solver finishes every puzzle, and rightly', () => {
      for (const line of lines) {
        const result = solve(unpack(line));
        expect(result.solved, line).toBe(true);
        expect(result.values).toEqual(answers(unpack(line))[0]);
      }
    }, 300_000);
  });
}
