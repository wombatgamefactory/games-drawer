// The next step of the reasoning, in plain words, with the squares it speaks of. Every sentence here is a
// claim about the board that must be true: tests/sudoku/hints.test.ts reads each one and checks it.
import type { Move } from '../../../engine/engine';
import { bit, candidates, digitsOf, findStep, PEERS, sees, solve, unitKind, UNITS } from './logic';
import type { Step, Technique } from './logic';
import { cellName, valuesOf } from './sudoku';
import type { SudokuState } from './sudoku';

export interface Advice {
  /** `fix` removes a mistake, `place` puts a number in, `rule` rules numbers out. */
  kind: 'fix' | 'place' | 'rule';
  technique: Technique | 'mistake';
  move: Move;
  text: string;
  /** The rows, columns and boxes spoken of, as squares. */
  area: number[];
  /** The squares the step is about: where the number goes, or the pattern. */
  focus: number[];
  /** Filled squares that are the reason: the 7s that block the other squares, say. */
  because: number[];
  /** Possible numbers to show in squares of the pattern while the hint is up. */
  show: { cell: number; mask: number }[];
  /** Squares that lose numbers. */
  strike: { cell: number; mask: number }[];
}

/** Squares holding a number that isn't the answer. */
export function mistakes(state: SudokuState): number[] {
  const answer = solve(valuesOf(state.givens)).values;
  return Array.from({ length: 81 }, (_, cell) => cell).filter((cell) => state.cells[cell] !== '0' && Number(state.cells[cell]) !== answer[cell]);
}

const listed = (numbers: number[]): string => `${numbers.slice(0, -1).join(', ')} and ${numbers[numbers.length - 1]}`;

const none = { area: [], because: [], show: [], strike: [] };

/** As few filled squares as will do to show that each of `cells` sees a `digit`. */
function blockers(values: readonly number[], cells: readonly number[], digit: number): number[] {
  const holders = values.flatMap((v, cell) => (v === digit ? [cell] : []));
  let left = cells.filter((cell) => holders.some((h) => sees(cell, h)));
  const chosen: number[] = [];
  while (left.length) {
    const best = holders.reduce((a, b) => (left.filter((c) => sees(c, b)).length > left.filter((c) => sees(c, a)).length ? b : a));
    chosen.push(best);
    left = left.filter((cell) => !sees(cell, best));
  }
  return chosen;
}

function explain(step: Step, values: readonly number[], cand: readonly number[]): Omit<Advice, 'move' | 'kind'> {
  const { technique, cells, digits } = step;
  const unit = step.units[0];
  const word = unit === undefined ? '' : unitKind(unit);
  const area = [...new Set(step.units.flatMap((u) => UNITS[u]!))];
  const show = cells.map((cell) => ({ cell, mask: cand[cell]! }));
  const strike = step.out ?? [];
  const base = { technique, area, focus: cells, because: [] as number[], show: [] as Advice['show'], strike };
  const [d] = digits as [number];

  switch (technique) {
    case 'last-square':
      return { ...base, text: `This is the last empty square in this ${word}, so it must be ${d}.` };
    case 'only-place-box':
    case 'only-place-line': {
      const others = UNITS[unit!]!.filter((cell) => !values[cell] && cell !== cells[0]);
      const seeing = others.filter((cell) => PEERS[cell]!.some((p) => values[p] === d));
      const empty = others.length === 1 ? 'the other empty square' : 'the other empty squares';
      const one = d === 8 ? `an ${d}` : `a ${d}`; // "an eight"
      const why =
        seeing.length === others.length
          ? `because ${empty} can see ${one}`
          : seeing.length === 0
            ? `because an earlier hint ruled it out of ${empty}`
            : `because ${empty} can see ${one} or had it ruled out by an earlier hint`;
      return { ...base, because: blockers(values, seeing, d), text: `In this ${word}, ${d} can only go here, ${why}.` };
    }
    case 'only-number': {
      const cell = cells[0]!;
      const because: number[] = [];
      const found = new Set<number>();
      for (const peer of PEERS[cell]!) {
        const value = values[peer]!;
        if (value && !found.has(value)) {
          found.add(value);
          because.push(peer);
        }
      }
      const why =
        found.size === 8
          ? 'its row, column and box already hold every other number'
          : 'every other number is in its row, column or box, or was ruled out by an earlier hint';
      return { ...base, because, text: `This square can only be ${d}: ${why}.` };
    }
    case 'pointing':
    case 'claiming': {
      const other = unitKind(step.units[1]!);
      const text =
        technique === 'pointing'
          ? `In this box, ${d} can only go in one ${other}. So ${d} can be ruled out of the rest of that ${other}.`
          : `In this ${word}, ${d} can only go inside one box. So ${d} can be ruled out of the rest of that box.`;
      return { ...base, show: cells.map((cell) => ({ cell, mask: bit(d) })), text };
    }
    case 'naked-pair':
      return {
        ...base,
        show,
        text: `In this ${word}, these two squares can only be ${digits[0]} or ${digits[1]}, one each. So those two numbers can be ruled out of the rest of the ${word}.`,
      };
    case 'naked-triple':
      return {
        ...base,
        show,
        text: `In this ${word}, these three squares hold only ${listed(digits)} between them. So those numbers can be ruled out of the rest of the ${word}.`,
      };
    case 'hidden-pair':
    case 'hidden-triple': {
      const many = technique === 'hidden-pair' ? 'two' : 'three';
      return {
        ...base,
        show,
        text: `In this ${word}, ${listed(digits)} can only go in these ${many} squares. So these squares can’t be anything else.`,
      };
    }
    case 'x-wing': {
      const lines = `${word}s`;
      const across = word === 'row' ? 'columns' : 'rows';
      return {
        ...base,
        show: cells.map((cell) => ({ cell, mask: bit(d) })),
        text: `In these two ${lines}, ${d} can only go in the same two ${across}. So ${d} can be ruled out of the rest of those ${across}.`,
      };
    }
    case 'xy-wing':
      return {
        ...base,
        show,
        text: `Whichever number the corner square takes, one of the other two marked squares must be ${d}. So a square that sees both of those can’t be ${d}.`,
      };
  }
}

/** The next thing to do, or null when the puzzle is finished. */
export function advise(state: SudokuState): Advice | null {
  const wrong = mistakes(state);
  if (wrong.length) {
    const cell = wrong[0]!;
    const more = wrong.length - 1;
    const rest = more === 0 ? '' : ` There ${more === 1 ? 'is 1 other like it' : `are ${more} others like it`}.`;
    return {
      ...none,
      kind: 'fix',
      technique: 'mistake',
      move: `${cellName(cell)}-`,
      focus: [cell],
      text: `First, a mistake: the ${state.cells[cell]} in row ${Math.floor(cell / 9) + 1}, column ${(cell % 9) + 1} doesn’t belong there.${rest}`,
    };
  }
  const values = valuesOf(state.cells);
  const cand = candidates(values, state.ruled);
  const step = findStep(values, cand);
  if (!step) return null;
  const said = explain(step, values, cand);
  if (step.place) {
    return { ...said, kind: 'place', move: `${cellName(step.place.cell)}=${step.place.digit}` };
  }
  const move = `out:${step.out!.map(({ cell, mask }) => `${cellName(cell)}.${digitsOf(mask).join('')}`).join(',')}`;
  return { ...said, kind: 'rule', move };
}
