// Made-up positions for the Four Rows tests.
import { applyFourRows, createFourRows } from '../../src/games/fourrows/engine/fourrows';
import type { Dice, FourRowsState, Seat } from '../../src/games/fourrows/engine/fourrows';
import { emptySheet } from '../../src/games/fourrows/engine/sheet';
import type { Colour, Sheet } from '../../src/games/fourrows/engine/sheet';

export function sheet(rows: Partial<Record<Colour, number[]>> = {}, misses = 0): Sheet {
  const empty = emptySheet();
  return { rows: { ...empty.rows, ...rows }, locks: [], misses };
}

export const dice = (white: [number, number], colours: Partial<Omit<Dice, 'white'>> = {}): Dice => ({ white, red: 1, yellow: 1, green: 1, blue: 1, ...colours });

export interface Parts {
  dice?: Dice;
  mine?: Sheet;
  theirs?: Sheet;
  turn?: Seat;
  closed?: Colour[];
}

/** Just after a throw: step 1 to be chosen. */
export function thrown(parts: Parts = {}): FourRowsState {
  const start = createFourRows(1);
  return {
    ...start,
    opened: true,
    throwNo: 1,
    phase: 'white',
    turn: parts.turn ?? 'player',
    dice: parts.dice ?? dice([3, 3]),
    closed: parts.closed ?? [],
    sheets: { player: parts.mine ?? sheet(), computer: parts.theirs ?? sheet() },
  };
}

export function apply(state: FourRowsState, ...moves: string[]): FourRowsState {
  return moves.reduce((now, move) => {
    const applied = applyFourRows(now, move);
    if (!applied.ok) throw new Error(`${move}: ${applied.reason}`);
    return applied.state;
  }, state);
}

export function reason(state: FourRowsState, move: string): string {
  const applied = applyFourRows(state, move);
  return applied.ok ? '' : applied.reason;
}
