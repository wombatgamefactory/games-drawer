// The computer players at Four Rows.
import { describe, expect, test } from 'vitest';
import { createRng } from '../../src/engine/rng';
import { chooseMove } from '../../src/games/fourrows/engine/ai';
import type { Level } from '../../src/games/fourrows/engine/ai';
import type { FourRowsState, Seat } from '../../src/games/fourrows/engine/fourrows';
import { viewFor } from '../../src/games/fourrows/engine/view';
import { playGame, series } from './matches';

const LEVELS: Level[] = ['easy', 'medium', 'hard'];

/** Positions from real games where the computer's seat has a choice to make. */
function positions(count: number): [FourRowsState, Seat][] {
  const found: [FourRowsState, Seat][] = [];
  for (let seed = 1; found.length < count; seed++) {
    const { states } = playGame(seed, { player: 'medium', computer: 'medium' }, undefined, true);
    for (let i = seed % 5; i < states.length && found.length < count; i += 7) {
      const state = states[i]!;
      if (state.phase === 'white' && state.pending.computer === undefined) found.push([state, 'computer']);
      else if (state.phase === 'colour') found.push([state, state.turn]);
    }
  }
  return found;
}

describe('what the computer may know', () => {
  test('D2, R11: its choice is the same whatever the throws to come and the player’s step 1 choice', () => {
    for (const [state, seat] of positions(200)) {
      const changed: FourRowsState = { ...state, seed: state.seed + 1000, pending: state.phase === 'white' ? { player: 'blue' } : {} };
      for (const level of LEVELS) {
        const choose = (s: FourRowsState) => chooseMove(viewFor(s, seat), level, createRng(4));
        expect(choose(changed)).toBe(choose(state));
      }
    }
  });

  test('what it is given holds neither the seed nor anyone’s unrevealed choice', () => {
    expect(Object.keys(viewFor(positions(1)[0]![0], 'computer')).sort()).toEqual(['closed', 'crossed', 'dice', 'mine', 'step', 'theirs', 'thrower']);
  });
});

describe('play', () => {
  test('every level finishes legal games', () => {
    for (const level of LEVELS) {
      for (let seed = 1; seed <= 25; seed++) expect(playGame(seed, { player: level, computer: level }).state.phase).toBe('over');
    }
  });

  test('Hard is well ahead of Easy, and ahead of Medium more often than not', () => {
    const easy = series('hard', 'easy', 200);
    const medium = series('hard', 'medium', 600);
    expect(easy.won).toBeGreaterThan(160);
    expect(medium.won).toBeGreaterThan(330);
  }, 120_000);

  test('Hard decides well inside a tenth of a second', () => {
    const all = positions(100);
    const times = all.map(([state, seat]) => {
      const started = performance.now();
      chooseMove(viewFor(state, seat), 'hard', createRng(1));
      return performance.now() - started;
    });
    expect([...times].sort((a, b) => a - b)[95]).toBeLessThan(100);
  });
});
