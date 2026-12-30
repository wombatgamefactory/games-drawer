// The rules. A square is named by its row, a to i from the top, and its column, 1 to 9 from the left.
//
// Moves:
//   puzzle:17      play puzzle number 17 instead of the one the seed names (only before anything else)
//   a1=5           put 5 in a1, and rub that 5 out of the notes of the row, column and box
//   a1?5           put 5 in a1 and leave all notes alone (the view uses this for a marked mistake)
//   a1-            clear a1: its number, or if it has none, its notes
//   a1~5           write or rub out the note 5 in a1
//   fill           write every possible note in every empty square
//   out:a1.7,c2.25 rule numbers out of squares, as a hint explained (7 from a1; 2 and 5 from c2)
import type { Engine, GameOptions, Move } from '../../../engine/engine';
import { ALL, bit, candidates, digitsOf, LEVELS, PEERS, UNITS } from './logic';
import type { Level } from './logic';
import { countOf, puzzleText } from './puzzles';

export interface SudokuState {
  level: Level;
  /** The number of the puzzle in its level. */
  puzzle: number;
  /** 81 digits, the clues only; 0 is empty. */
  givens: string;
  /** 81 digits, clues and the player's numbers. */
  cells: string;
  /** Pencil notes, one bit mask for each square (bit d for the number d). */
  notes: number[];
  /** Numbers a hint has reasoned out of each square. */
  ruled: number[];
  /** Squares filled with `?`: their numbers are not taken as evidence when notes are filled in. */
  loose: number[];
}

export const levelOf = (value: string | undefined): Level => LEVELS.find((level) => level === value) ?? 'gentle';

export function cellName(cell: number): string {
  return `${'abcdefghi'[Math.floor(cell / 9)]}${(cell % 9) + 1}`;
}

export function cellAt(name: string): number {
  return 'abcdefghi'.indexOf(name[0]!) * 9 + Number(name[1]) - 1;
}

export const valuesOf = (digits: string): number[] => Array.from(digits, Number);

function fresh(level: Level, puzzle: number): SudokuState {
  const givens = puzzleText(level, puzzle);
  return { level, puzzle, givens, cells: givens, notes: new Array<number>(81).fill(0), ruled: new Array<number>(81).fill(0), loose: [] };
}

/** Nothing entered, noted or ruled out. */
export const untouched = (state: SudokuState): boolean =>
  state.cells === state.givens && state.notes.every((n) => !n) && state.ruled.every((n) => !n);

/** Every row, column and box holds each number once. */
export function isSolved(cells: string): boolean {
  return !cells.includes('0') && UNITS.every((unit) => new Set(unit.map((cell) => cells[cell])).size === 9);
}

/** The squares whose number is also elsewhere in their row, column or box. */
export function clashes(cells: string): number[] {
  return Array.from({ length: 81 }, (_, cell) => cell).filter(
    (cell) => cells[cell] !== '0' && PEERS[cell]!.some((other) => cells[other] === cells[cell]),
  );
}

const put = (cells: string, cell: number, digit: number): string => cells.slice(0, cell) + digit + cells.slice(cell + 1);

type Applied = ReturnType<Engine<SudokuState>['apply']>;
const refuse = (reason: string): Applied => ({ ok: false, reason });
const given = (state: SudokuState, cell: number): boolean => state.givens[cell] !== '0';
const GIVEN = 'That number was there from the start, so it stays.';

function enter(state: SudokuState, cell: number, digit: number, tidy: boolean): Applied {
  if (given(state, cell)) return refuse(GIVEN);
  if (state.cells[cell] === String(digit)) return refuse(`That square already holds a ${digit}.`);
  const cells = put(state.cells, cell, digit);
  const loose = state.loose.filter((c) => c !== cell);
  if (!tidy) return { ok: true, state: { ...state, cells, loose: [...loose, cell].sort((a, b) => a - b) } };
  const notes = [...state.notes];
  notes[cell] = 0;
  for (const other of PEERS[cell]!) notes[other] = notes[other]! & ~bit(digit);
  return { ok: true, state: { ...state, cells, notes, loose } };
}

function erase(state: SudokuState, cell: number): Applied {
  if (given(state, cell)) return refuse(GIVEN);
  if (state.cells[cell] !== '0') {
    return { ok: true, state: { ...state, cells: put(state.cells, cell, 0), loose: state.loose.filter((c) => c !== cell) } };
  }
  if (!state.notes[cell]) return refuse('That square is already empty.');
  const notes = [...state.notes];
  notes[cell] = 0;
  return { ok: true, state: { ...state, notes } };
}

function note(state: SudokuState, cell: number, digit: number): Applied {
  if (state.cells[cell] !== '0') return refuse('Notes go in empty squares.');
  const notes = [...state.notes];
  notes[cell] = notes[cell]! ^ bit(digit);
  return { ok: true, state: { ...state, notes } };
}

/** What `fill` writes: everything not already in the row, column or box, or ruled out. */
export function possibleNotes(state: SudokuState): number[] {
  const trusted = valuesOf(state.cells).map((value, cell) => (state.loose.includes(cell) ? 0 : value));
  const open = candidates(trusted, state.ruled);
  return open.map((mask, cell) => (state.cells[cell] === '0' ? mask : 0));
}

function fill(state: SudokuState): Applied {
  const notes = possibleNotes(state);
  if (notes.every((mask, cell) => mask === state.notes[cell])) return refuse('Every possible note is already there.');
  return { ok: true, state: { ...state, notes } };
}

function rule(state: SudokuState, list: string): Applied {
  const notes = [...state.notes];
  const ruled = [...state.ruled];
  const open = possibleNotes(state);
  let changed = false;
  for (const part of list.split(',')) {
    const match = /^([a-i][1-9])\.([1-9]+)$/.exec(part);
    if (!match) return refuse('That isn’t a Sudoku move.');
    const cell = cellAt(match[1]!);
    if (state.cells[cell] !== '0') return refuse('That square is already filled.');
    let mask = 0;
    for (const d of match[2]!) mask |= bit(Number(d));
    if ((ruled[cell]! | mask) !== ruled[cell]) changed = true;
    ruled[cell] = ruled[cell]! | (mask & ALL);
    // The square's notes are written in if it has none, so that there is something to see.
    notes[cell] = (notes[cell] || open[cell]!) & ~mask;
  }
  return changed ? { ok: true, state: { ...state, notes, ruled } } : refuse('Those are ruled out already.');
}

export const sudokuEngine: Engine<SudokuState> = {
  id: 'sudoku',
  version: 1,
  create(seed: number, options: GameOptions): SudokuState {
    const level = levelOf(options.level);
    return fresh(level, (seed >>> 0) % countOf(level));
  },
  apply(state: SudokuState, move: Move): Applied {
    if (isSolved(state.cells)) return refuse('This puzzle is finished.');
    const pick = /^puzzle:(\d+)$/.exec(move);
    if (pick) {
      const number = Number(pick[1]);
      if (!untouched(state) || number >= countOf(state.level)) return refuse('The puzzle can’t be changed now.');
      return { ok: true, state: fresh(state.level, number) };
    }
    if (move === 'fill') return fill(state);
    if (move.startsWith('out:')) return rule(state, move.slice(4));
    const match = /^([a-i][1-9])(?:([=?~])([1-9])|-)$/.exec(move);
    if (!match) return refuse('That isn’t a Sudoku move.');
    const cell = cellAt(match[1]!);
    const [, , kind, digit] = match;
    if (kind === '=' || kind === '?') return enter(state, cell, Number(digit), kind === '=');
    if (kind === '~') return note(state, cell, Number(digit));
    return erase(state, cell);
  },
  legalMoves(state: SudokuState): Move[] {
    if (isSolved(state.cells)) return [];
    const moves: Move[] = [];
    for (let cell = 0; cell < 81; cell++) {
      if (given(state, cell)) continue;
      const name = cellName(cell);
      const value = state.cells[cell]!;
      for (const digit of digitsOf(ALL)) {
        if (value !== String(digit)) moves.push(`${name}=${digit}`, `${name}?${digit}`);
        if (value === '0') moves.push(`${name}~${digit}`);
      }
      if (value !== '0' || state.notes[cell]) moves.push(`${name}-`);
    }
    if (fill(state).ok) moves.push('fill');
    return moves;
  },
  outcome: (state) => (isSolved(state.cells) ? { won: true } : null),
};
