// A hundred whole puzzles played by following the hints, twenty-five a level. At every step each sentence
// is read and its claim checked against the board, with the checker's own idea of who can see what and its
// own answer: none of the reasoning used to write the sentence is used to check it.
import { describe, expect, test } from 'vitest';
import { BANK } from '../../src/games/sudoku/engine/bank';
import { advise } from '../../src/games/sudoku/engine/hint';
import type { Advice } from '../../src/games/sudoku/engine/hint';
import { LEVELS } from '../../src/games/sudoku/engine/logic';
import { countOf } from '../../src/games/sudoku/engine/puzzles';
import { cellAt, cellName, sudokuEngine } from '../../src/games/sudoku/engine/sudoku';
import type { SudokuState } from '../../src/games/sudoku/engine/sudoku';
import { answers, BOXES, COLS, FRIENDS, ROWS, together, unpack } from './checker';

const houses = { row: ROWS, column: COLS, box: BOXES };
const digit = (text: string): number => Number(text);
const list = (text: string): number[] => (text.match(/[1-9]/g) ?? []).map(Number);

/** Check one hint against the board it was given about. Returns the kind of sentence it was. */
function check(state: SudokuState, hint: Advice, answer: number[]): string {
  const values = [...state.cells].map(Number);
  const sees = (cell: number, d: number) => FRIENDS[cell]!.some((i) => values[i] === d);
  const ruled = (cell: number, d: number) => (state.ruled[cell]! & (1 << d)) !== 0;
  /** What could go in an empty square, going by the numbers on the board and the earlier hints. */
  const can = (cell: number) => [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((d) => !values[cell] && !sees(cell, d) && !ruled(cell, d));
  const { text, focus, area } = hint;
  const first = focus[0]!;

  // Nothing ever ruled out is the answer.
  for (let i = 0; i < 81; i++) expect(ruled(i, answer[i]!)).toBe(false);
  expect(text.match(/\./g)!.length, text).toBeLessThanOrEqual(2);

  /** The one house of this kind, lit by the hint, that holds all these squares. */
  const house = (kind: string, cells: number[]): number[] => {
    const found = houses[kind as keyof typeof houses].filter((h) => cells.every((i) => h.includes(i)) && h.every((i) => area.includes(i)));
    expect(found.length, `${text}: no lit ${kind} holds ${cells}`).toBeGreaterThan(0);
    return found[0]!;
  };
  /** The squares struck are exactly those of `from` that could still take one of the numbers. */
  const strikes = (from: number[], digits: number[]) => {
    const expected = from.flatMap((cell) => (can(cell).some((d) => digits.includes(d)) ? [cell] : []));
    expect(hint.strike.map((s) => s.cell).sort((a, b) => a - b), text).toEqual(expected.sort((a, b) => a - b));
    for (const { cell, mask } of hint.strike) {
      expect(can(cell).filter((d) => mask & (1 << d))).toEqual(can(cell).filter((d) => digits.includes(d)));
      expect(mask & (1 << answer[cell]!), `${text}: strikes the answer`).toBe(0);
    }
    expect(hint.kind).toBe('rule');
  };
  const placed = (d: number) => {
    expect(hint.kind).toBe('place');
    expect(hint.move).toBe(`${cellName(first)}=${d}`);
    expect(values[first]).toBe(0);
    expect(answer[first], text).toBe(d);
  };
  let m: RegExpExecArray | null;

  if ((m = /^First, a mistake: the (\d) in row (\d), column (\d) doesn’t belong there\./.exec(text))) {
    const cell = (digit(m[2]!) - 1) * 9 + digit(m[3]!) - 1;
    expect(values[cell]).toBe(digit(m[1]!));
    expect(answer[cell]).not.toBe(digit(m[1]!));
    expect(state.givens[cell]).toBe('0');
    expect(focus).toEqual([cell]);
    expect(hint.move).toBe(`${cellName(cell)}-`);
    const others = values.filter((v, i) => v && v !== answer[i]).length - 1;
    const said = /There (?:is|are) (\d+) other/.exec(text);
    expect(said ? Number(said[1]) : 0).toBe(others);
    return 'mistake';
  }
  // Every other kind is said of a board with no mistakes on it.
  expect(values.every((v, i) => !v || v === answer[i])).toBe(true);

  if ((m = /^This is the last empty square in this (row|column|box), so it must be (\d)\.$/.exec(text))) {
    expect(house(m[1]!, focus).filter((i) => !values[i])).toEqual([first]);
    placed(digit(m[2]!));
    return 'last-square';
  }
  if ((m = /^In this (row|column|box), (\d) can only go here, because (.*)\.$/.exec(text))) {
    const d = digit(m[2]!);
    const others = house(m[1]!, focus).filter((i) => !values[i] && i !== first);
    expect(others.length).toBeGreaterThan(0);
    const why = m[3]!;
    const empty = others.length === 1 ? 'the other empty square' : 'the other empty squares';
    const one = d === 8 ? `an ${d}` : `a ${d}`;
    if (why === `${empty} can see ${one}`) expect(others.every((i) => sees(i, d)), text).toBe(true);
    else if (why === `an earlier hint ruled it out of ${empty}`) expect(others.every((i) => ruled(i, d) && !sees(i, d)), text).toBe(true);
    else {
      expect(why).toBe(`${empty} can see ${one} or had it ruled out by an earlier hint`);
      expect(others.every((i) => sees(i, d) || ruled(i, d)), text).toBe(true);
    }
    // The circled squares are that number, and between them are seen by every square said to see one.
    for (const i of hint.because) expect(values[i]).toBe(d);
    for (const i of others.filter((o) => sees(o, d))) expect(hint.because.some((b) => together(i, b))).toBe(true);
    expect(can(first)).toContain(d);
    placed(d);
    return 'only-place';
  }
  if ((m = /^This square can only be (\d): (.*)\.$/.exec(text))) {
    const d = digit(m[1]!);
    expect(can(first)).toEqual([d]);
    const rest = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((n) => n !== d);
    if (m[2] === 'its row, column and box already hold every other number') expect(rest.every((n) => sees(first, n))).toBe(true);
    else {
      expect(m[2]).toBe('every other number is in its row, column or box, or was ruled out by an earlier hint');
      expect(rest.every((n) => sees(first, n) || ruled(first, n))).toBe(true);
      expect(rest.some((n) => !sees(first, n))).toBe(true);
    }
    placed(d);
    return 'only-number';
  }
  if ((m = /^In this box, (\d) can only go in one (row|column)\. So \d can be ruled out of the rest of that \2\.$/.exec(text))) {
    const d = digit(m[1]!);
    const box = house('box', focus);
    expect(box.filter((i) => can(i).includes(d)).sort()).toEqual([...focus].sort());
    strikes(house(m[2]!, focus).filter((i) => !box.includes(i)), [d]);
    return 'pointing';
  }
  if ((m = /^In this (row|column), (\d) can only go inside one box\. So \d can be ruled out of the rest of that box\.$/.exec(text))) {
    const d = digit(m[2]!);
    const line = house(m[1]!, focus);
    expect(line.filter((i) => can(i).includes(d)).sort()).toEqual([...focus].sort());
    strikes(house('box', focus).filter((i) => !line.includes(i)), [d]);
    return 'claiming';
  }
  if ((m = /^In this (row|column|box), these two squares can only be (\d) or (\d), one each\. So those two numbers can be ruled out of the rest of the \1\.$/.exec(text))) {
    const ds = [digit(m[2]!), digit(m[3]!)];
    expect(focus).toHaveLength(2);
    for (const i of focus) expect(can(i)).toEqual(ds);
    strikes(house(m[1]!, focus).filter((i) => !focus.includes(i)), ds);
    return 'naked-pair';
  }
  if ((m = /^In this (row|column|box), these three squares hold only ([\d, and]+) between them\. So those numbers can be ruled out of the rest of the \1\.$/.exec(text))) {
    const ds = list(m[2]!);
    expect(focus).toHaveLength(3);
    expect([...new Set(focus.flatMap(can))].sort()).toEqual(ds);
    strikes(house(m[1]!, focus).filter((i) => !focus.includes(i)), ds);
    return 'naked-triple';
  }
  if ((m = /^In this (row|column|box), ([\d, and]+) can only go in these (two|three) squares\. So these squares can’t be anything else\.$/.exec(text))) {
    const ds = list(m[2]!);
    const unit = house(m[1]!, focus);
    expect(focus).toHaveLength(m[3] === 'two' ? 2 : 3);
    expect(ds).toHaveLength(focus.length);
    for (const d of ds) for (const i of unit.filter((c) => can(c).includes(d))) expect(focus).toContain(i);
    strikes(focus, [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((d) => !ds.includes(d)));
    return 'hidden-set';
  }
  if ((m = /^In these two (rows|columns), (\d) can only go in the same two (rows|columns)\. So \d can be ruled out of the rest of those \3\.$/.exec(text))) {
    const d = digit(m[2]!);
    const [lines, crosses] = m[1] === 'rows' ? [ROWS, COLS] : [COLS, ROWS];
    expect(m[3]).not.toBe(m[1]);
    const base = lines.filter((line) => focus.some((i) => line.includes(i)));
    const cover = crosses.filter((line) => focus.some((i) => line.includes(i)));
    expect([base.length, cover.length, focus.length]).toEqual([2, 2, 4]);
    for (const line of base) expect(line.filter((i) => can(i).includes(d))).toEqual(line.filter((i) => focus.includes(i)));
    for (const line of [...base, ...cover]) expect(line.every((i) => area.includes(i))).toBe(true);
    strikes(cover.flat().filter((i) => !focus.includes(i)), [d]);
    return 'x-wing';
  }
  if ((m = /^Whichever number the corner square takes, one of the other two marked squares must be (\d)\. So a square that sees both of those can’t be \1\.$/.exec(text))) {
    const d = digit(m[1]!);
    const [corner, a, b] = focus as [number, number, number];
    expect(focus).toHaveLength(3);
    expect(can(corner)).toHaveLength(2);
    // Try each number in the corner: one of the other two is then left with only d.
    for (const v of can(corner)) expect([a, b].some((end) => together(end, corner) && can(end).filter((n) => n !== v).join() === String(d))).toBe(true);
    strikes(Array.from({ length: 81 }, (_, i) => i).filter((i) => i !== corner && together(i, a) && together(i, b)), [d]);
    return 'xy-wing';
  }
  throw new Error(`A sentence with no check: ${text}`);
}

describe('hints', () => {
  const seen = new Map<string, number>();
  for (const level of LEVELS) {
    test(`${level}: 25 whole puzzles, every hint true`, () => {
      for (let n = 0; n < 25; n++) {
        const number = (n * 13) % countOf(level);
        const answer = answers(unpack(BANK[level].trim().split('\n')[number]!))[0]!;
        let state = sudokuEngine.create(number, { level });
        let steps = 0;
        while (!sudokuEngine.outcome(state)) {
          // Now and then, a mistake for the hint to find.
          if (steps % 17 === 5) {
            const empty = [...state.cells].flatMap((v, i) => (v === '0' ? [i] : []));
            const cell = empty[(steps * 7) % empty.length]!;
            const made = sudokuEngine.apply(state, `${cellName(cell)}?${(answer[cell]! % 9) + 1}`);
            if (made.ok) state = made.state;
          }
          const hint = advise(state)!;
          expect(hint).not.toBeNull();
          const kind = check(state, hint, answer);
          seen.set(kind, (seen.get(kind) ?? 0) + 1);
          const applied = sudokuEngine.apply(state, hint.move);
          expect(applied.ok, `${hint.move}: ${hint.text}`).toBe(true);
          if (!applied.ok) return;
          state = applied.state;
          expect(++steps).toBeLessThan(250);
        }
        expect([...state.cells].map(Number)).toEqual(answer);
        expect(advise(state)).toBeNull();
      }
    }, 300_000);
  }

  test('between them they used the mistake warning and each level of reasoning', () => {
    console.log(Object.fromEntries(seen));
    for (const kind of ['mistake', 'last-square', 'only-place', 'only-number', 'pointing', 'claiming', 'naked-pair', 'xy-wing']) {
      expect(seen.get(kind), kind).toBeGreaterThan(0);
    }
  });

  test('the rarer patterns are true too, wherever the bank needs them', () => {
    const rare = new Map<string, number>();
    for (let number = 0; number < countOf('hard') && ['naked-triple', 'hidden-set', 'x-wing'].some((k) => !rare.has(k)); number++) {
      const answer = answers(unpack(BANK.hard.trim().split('\n')[number]!))[0]!;
      let state = sudokuEngine.create(number, { level: 'hard' });
      while (!sudokuEngine.outcome(state)) {
        const hint = advise(state)!;
        const kind = check(state, hint, answer);
        rare.set(kind, (rare.get(kind) ?? 0) + 1);
        const applied = sudokuEngine.apply(state, hint.move);
        if (!applied.ok) throw new Error(applied.reason);
        state = applied.state;
      }
    }
    for (const kind of ['naked-triple', 'hidden-set', 'x-wing']) expect(rare.get(kind), kind).toBeGreaterThan(0);
  }, 300_000);

  test('the check itself throws out a sentence that isn’t so', () => {
    const state = sudokuEngine.create(0, { level: 'easy' });
    const answer = answers(unpack(BANK.easy.trim().split('\n')[0]!))[0]!;
    const hint = advise(state)!;
    expect(() => check(state, hint, answer)).not.toThrow();
    const lies = [
      { ...hint, text: hint.text.replace(/\d/g, (d) => String((Number(d) % 9) + 1)) },
      { ...hint, text: 'This square can only be 1: its row, column and box already hold every other number.' },
      { ...hint, focus: [hint.focus[0]! === 0 ? 1 : 0] },
    ];
    for (const lie of lies) expect(() => check(state, lie, answer), lie.text).toThrow();
  });

  test('a square’s name and number agree', () => {
    for (let i = 0; i < 81; i++) expect(cellAt(cellName(i))).toBe(i);
  });
});
