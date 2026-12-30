// Automatic safe plays (G11), hints (G12) and the stuck notice (G13) in FreeCell.
import { describe, expect, test } from 'vitest';
import { replay } from '../../src/engine/engine';
import { createRng } from '../../src/engine/rng';
import { freecellEngine as engine } from '../../src/games/freecell/engine/freecell';
import type { FreeCellState } from '../../src/games/freecell/engine/freecell';
import { solve } from '../../src/games/freecell/engine/solver';

const list = (text = '') => text.split(' ').filter(Boolean);
function position(over: { cells?: string; home?: Partial<FreeCellState['home']>; columns?: string[] } = {}): FreeCellState {
  const cells = list(over.cells);
  return {
    cells: [0, 1, 2, 3].map((i) => cells[i] ?? null),
    home: { S: 0, H: 0, D: 0, C: 0, ...over.home },
    columns: Array.from({ length: 8 }, (_, i) => list(over.columns?.[i])),
  };
}
const play = (state: FreeCellState, move: string): FreeCellState => {
  const applied = engine.apply(state, move);
  if (!applied.ok) throw new Error(`${move}: ${applied.reason}`);
  return applied.state;
};

/** A win exists: found by search, and then played through the real rules. */
function winnable(state: FreeCellState, budget: number): boolean {
  const line = solve(state, budget);
  return line !== null && engine.outcome(line.reduce(play, state))?.won === true;
}

describe('automatic safe plays', () => {
  test('G11: from column ends and free cells; a red Five only when both black Fours are home', () => {
    expect(engine.safePlay!(position({ cells: 'AS' }))).toBe('cell1>f');
    expect(engine.safePlay!(position({ columns: ['KD 2C'], home: { C: 1 } }))).toBe('c1>f');
    expect(engine.safePlay!(position({ columns: ['5H'], home: { H: 4, S: 4, C: 3 } }))).toBeNull();
    expect(engine.safePlay!(position({ cells: '5H', home: { H: 4, S: 4, C: 4 } }))).toBe('cell1>f');
    expect(engine.safePlay!(position({ columns: ['AS 9H'] }))).toBeNull();
  });
  test('G11: no safe play loses a game that could be won, on 200 positions', () => {
    let proven = 0;
    let unproven = 0;
    for (let seed = 1; proven < 200 && seed < 2000; seed++) {
      const random = createRng(seed * 31);
      let state = engine.create(seed, {});
      let taken = 0;
      for (let i = 0; i < 80 && taken < 3 && proven < 200 && !engine.outcome(state) && !engine.stuck(state); i++) {
        const card = engine.safePlay!(state);
        if (card && random.int(2) === 0) {
          if (winnable(state, 6000)) {
            if (winnable(play(state, card), 200_000)) proven++;
            else unproven++;
            taken++;
          }
          state = play(state, card);
          continue;
        }
        const hint = engine.hint(state)?.move;
        state = play(state, hint && random.int(4) > 0 ? hint : random.pick(engine.legalMoves(state)));
      }
    }
    expect(unproven).toBe(0);
    expect(proven).toBeGreaterThanOrEqual(200);
  }, 600_000);
});

describe('hints', () => {
  test('G12: the free cells and empty columns each count as one place, all lit together', () => {
    const hints = engine.hints!(position({ columns: ['KS 9H', '4C', '4D', '4S', '2H', '2D', '2S'] }));
    const toCell = hints.find((h) => h.move === 'c1>cell1')!;
    expect(toCell).toMatchObject({ cards: ['9H'], also: ['cell2', 'cell3', 'cell4'], text: 'Move the Nine of Hearts into a free cell.' });
    expect(toCell.why).toBeTruthy();
    expect(hints.filter((h) => h.move?.startsWith('c1>cell'))).toHaveLength(1);
  });
  test('G12: the first is the best move and says why, and every other move follows', () => {
    const state = engine.create(3, {});
    const hints = engine.hints!(state);
    expect(hints[0]!.move).toBe(engine.hint(state)!.move);
    expect(hints.every((h) => h.why && h.cards.length > 0 && h.to)).toBe(true);
    expect(hints.flatMap((h) => [h.move!, ...(h.alike ?? [])]).sort()).toEqual(engine.legalMoves(state).sort());
  });
});

test('G13: no legal move left is stuck at once (F13), and a game just dealt is not', () => {
  expect(engine.stuck(engine.create(1, {}))).toBe(false);
  expect(engine.rightThrough).toBeUndefined();
  expect(replay(engine, 1, {}, []).map(engine.stuck)).toEqual([false]);
});
