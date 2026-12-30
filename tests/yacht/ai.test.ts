// The computer players at Yacht.
import { describe, expect, test } from 'vitest';
import { createRng } from '../../src/engine/rng';
import { chooseMove, oneTurnValues } from '../../src/games/yacht/engine/ai';
import type { Level } from '../../src/games/yacht/engine/ai';
import { viewFor } from '../../src/games/yacht/engine/view';
import { thrownDice } from '../../src/games/yacht/engine/yacht';
import type { YachtState } from '../../src/games/yacht/engine/yacht';
import { playGame, series } from './matches';

const LEVELS: Level[] = ['easy', 'medium', 'hard'];

/** Positions part-way through real games, with a choice to make. */
function positions(count: number): YachtState[] {
  const found: YachtState[] = [];
  for (let seed = 1; found.length < count; seed++) {
    const { states } = playGame(seed, { player: 'medium', computer: 'medium' }, undefined, true);
    for (let i = seed % 7; i < states.length && found.length < count; i += 11) {
      const state = states[i]!;
      if (state.phase === 'turn' && state.throws > 0) found.push(state);
    }
  }
  return found;
}

describe('what the computer may know', () => {
  test('D2: its choice is the same whatever the throws to come would be', () => {
    const all = positions(60);
    for (const state of all) {
      const changed = { ...state, seed: state.seed + 1000 };
      expect(thrownDice(changed.seed, state.throwNo)).not.toEqual(undefined);
      for (const level of LEVELS) {
        const choose = (s: YachtState) => chooseMove(viewFor(s, s.turn), level, createRng(4));
        expect(choose(changed)).toBe(choose(state));
      }
    }
  });

  test('D2: what it is given holds neither the seed nor the count of throws', () => {
    const state = positions(1)[0]!;
    expect(Object.keys(viewFor(state, 'computer')).sort()).toEqual(['card', 'dice', 'kept', 'seat', 'throws']);
  });
});

describe('play', () => {
  test('every level finishes legal games', () => {
    for (const level of LEVELS) {
      for (let seed = 1; seed <= 15; seed++) expect(playGame(seed, { player: level, computer: level }).state.phase).toBe('over');
    }
  });

  test('a turn aimed at one box is worked out exactly', () => {
    const values = oneTurnValues();
    // Known figures for three throws: a five-of-a-kind about 4.6% of the time, chance about 23.33.
    expect(values[11]! / 50).toBeCloseTo(0.046, 3);
    expect(values[12]!).toBeCloseTo(23.33, 2);
    expect(values[0]!).toBeCloseTo(5 * (1 - (5 / 6) ** 3), 6);
  });

  test('Hard is well ahead of Easy, and ahead of Medium more often than not', () => {
    const easy = series('hard', 'easy', 60);
    const medium = series('hard', 'medium', 60);
    expect(easy.won).toBeGreaterThan(45);
    expect(medium.won).toBeGreaterThan(33);
    expect(medium.averages[0]).toBeGreaterThan(225);
  }, 120_000);

  test('Hard decides well inside a tenth of a second', () => {
    const all = positions(80);
    chooseMove(viewFor(all[0]!, all[0]!.turn), 'hard', createRng(1));
    const times = all.map((state) => {
      const started = performance.now();
      chooseMove(viewFor(state, state.turn), 'hard', createRng(1));
      return performance.now() - started;
    });
    expect([...times].sort((a, b) => a - b)[76]).toBeLessThan(100);
  });
});
