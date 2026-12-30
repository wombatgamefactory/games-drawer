// Sudoku by reasoning alone: the techniques a person uses, easiest first, never a guess. The hints, the
// generator (tools/sudoku) and the tests all work from this. It imports nothing, so that node can load it
// as it stands.
//
// Levels, by the hardest technique needed and the amount of work:
//   gentle  Only "last empty square" and "only place in a box". 38 to 44 squares to fill, with at least
//           five of them findable at the very start.
//   easy    Also "only place in a row or column" or "only number left for a square", and needs at least
//           one of those. At least 46 squares to fill.
//   medium  Gets stuck on singles once or twice, and gets going again with: a box's number held to one
//           row or column (pointing), a row's or column's number held to one box (claiming), or two
//           squares sharing two numbers (naked pair).
//   hard    Needs more than that (hidden pair, three numbers in three squares either way round, X-wing,
//           XY-wing), or gets stuck three times or more.
// A number is a "technique's" only if nothing easier will do: each level's puzzles can't be solved with
// the techniques of the level below.

export type Level = 'gentle' | 'easy' | 'medium' | 'hard';
export const LEVELS: readonly Level[] = ['gentle', 'easy', 'medium', 'hard'];

export type Technique =
  | 'last-square'
  | 'only-place-box'
  | 'only-place-line'
  | 'only-number'
  | 'pointing'
  | 'claiming'
  | 'naked-pair'
  | 'hidden-pair'
  | 'naked-triple'
  | 'hidden-triple'
  | 'x-wing'
  | 'xy-wing';

/** In the order they are tried. */
export const TECHNIQUES: readonly Technique[] = [
  'last-square', 'only-place-box', 'only-place-line', 'only-number',
  'pointing', 'claiming', 'naked-pair',
  'hidden-pair', 'naked-triple', 'hidden-triple', 'x-wing', 'xy-wing',
];
const SINGLES = 4;
const MIDDLE = 7;

// ---------- the board ----------

export const rowOf = (cell: number): number => Math.floor(cell / 9);
export const colOf = (cell: number): number => cell % 9;
export const boxOf = (cell: number): number => Math.floor(rowOf(cell) / 3) * 3 + Math.floor(colOf(cell) / 3);

const NINE = [0, 1, 2, 3, 4, 5, 6, 7, 8];
/** 0 to 8 are the rows, 9 to 17 the columns, 18 to 26 the boxes. */
export const UNITS: readonly (readonly number[])[] = [
  ...NINE.map((r) => NINE.map((c) => r * 9 + c)),
  ...NINE.map((c) => NINE.map((r) => r * 9 + c)),
  ...NINE.map((b) => NINE.map((i) => (Math.floor(b / 3) * 3 + Math.floor(i / 3)) * 9 + (b % 3) * 3 + (i % 3))),
];
export const unitKind = (unit: number): 'row' | 'column' | 'box' => (unit < 9 ? 'row' : unit < 18 ? 'column' : 'box');
export const unitsOf = (cell: number): [number, number, number] => [rowOf(cell), 9 + colOf(cell), 18 + boxOf(cell)];
export const PEERS: readonly (readonly number[])[] = Array.from({ length: 81 }, (_, cell) => [
  ...new Set(unitsOf(cell).flatMap((unit) => UNITS[unit]!).filter((other) => other !== cell)),
]);
export const sees = (a: number, b: number): boolean => a !== b && (rowOf(a) === rowOf(b) || colOf(a) === colOf(b) || boxOf(a) === boxOf(b));

// Sets of numbers are bit masks: bit d for the number d.
export const bit = (digit: number): number => 1 << digit;
export const ALL = 0b1111111110;
export const digitsOf = (mask: number): number[] => [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((d) => mask & (1 << d));
export const size = (mask: number): number => {
  let n = 0;
  for (let m = mask; m; m &= m - 1) n++;
  return n;
};

/** What could still go in each square: 0 for a filled one. `ruled` holds numbers already reasoned away. */
export function candidates(values: readonly number[], ruled?: readonly number[]): number[] {
  return values.map((value, cell) => {
    if (value) return 0;
    let seen = 0;
    for (const other of PEERS[cell]!) seen |= bit(values[other]!);
    return ALL & ~seen & ~(ruled?.[cell] ?? 0);
  });
}

// ---------- one step ----------

export interface Removal {
  cell: number;
  /** The numbers that can't go there. */
  mask: number;
}

export interface Step {
  technique: Technique;
  /** Either a number to put in... */
  place?: { cell: number; digit: number };
  /** ...or numbers to rule out. */
  out?: Removal[];
  /** The numbers the step is about. */
  digits: number[];
  /** The squares that make the pattern. XY-wing: the corner first. */
  cells: number[];
  /** The rows, columns and boxes spoken of: the one looked in first. */
  units: number[];
}

type Finder = (values: readonly number[], cand: readonly number[], found: (step: Step) => boolean) => boolean;

const emptyIn = (unit: number, values: readonly number[]): number[] => UNITS[unit]!.filter((cell) => !values[cell]);
const holding = (cells: readonly number[], cand: readonly number[], digit: number): number[] => cells.filter((cell) => cand[cell]! & bit(digit));

const lastSquare: Finder = (values, cand, found) => {
  for (const unit of [...NINE.map((b) => 18 + b), ...NINE, ...NINE.map((c) => 9 + c)]) {
    const empty = emptyIn(unit, values);
    if (empty.length !== 1) continue;
    const cell = empty[0]!;
    const digit = digitsOf(cand[cell]!)[0];
    if (digit && found({ technique: 'last-square', place: { cell, digit }, digits: [digit], cells: [cell], units: [unit] })) return true;
  }
  return false;
};

const onlyPlace = (technique: Technique, units: number[]): Finder => (values, cand, found) => {
  for (const unit of units) {
    const empty = emptyIn(unit, values);
    for (let digit = 1; digit <= 9; digit++) {
      const where = holding(empty, cand, digit);
      if (where.length !== 1) continue;
      const cell = where[0]!;
      if (found({ technique, place: { cell, digit }, digits: [digit], cells: [cell], units: [unit] })) return true;
    }
  }
  return false;
};

const onlyNumber: Finder = (values, cand, found) => {
  for (let cell = 0; cell < 81; cell++) {
    if (values[cell] || size(cand[cell]!) !== 1) continue;
    const digit = digitsOf(cand[cell]!)[0]!;
    if (found({ technique: 'only-number', place: { cell, digit }, digits: [digit], cells: [cell], units: unitsOf(cell) })) return true;
  }
  return false;
};

const removals = (cells: readonly number[], cand: readonly number[], mask: number): Removal[] =>
  cells.filter((cell) => cand[cell]! & mask).map((cell) => ({ cell, mask: cand[cell]! & mask }));

/** A number held to one place where two units cross can't be anywhere else in the second. */
const locked = (technique: 'pointing' | 'claiming'): Finder => (values, cand, found) => {
  const from = technique === 'pointing' ? NINE.map((b) => 18 + b) : [...NINE, ...NINE.map((c) => 9 + c)];
  for (const unit of from) {
    const empty = emptyIn(unit, values);
    for (let digit = 1; digit <= 9; digit++) {
      const where = holding(empty, cand, digit);
      if (where.length < 2) continue;
      const shared = unitsOf(where[0]!).filter((other) => other !== unit && where.every((cell) => unitsOf(cell).includes(other)));
      for (const other of shared) {
        const out = removals(UNITS[other]!.filter((cell) => !UNITS[unit]!.includes(cell)), cand, bit(digit));
        if (out.length && found({ technique, out, digits: [digit], cells: where, units: [unit, other] })) return true;
      }
    }
  }
  return false;
};

function combinations<T>(items: readonly T[], count: number, from = 0): T[][] {
  if (count === 0) return [[]];
  const all: T[][] = [];
  for (let i = from; i <= items.length - count; i++) {
    for (const rest of combinations(items, count - 1, i + 1)) all.push([items[i]!, ...rest]);
  }
  return all;
}

/** `count` squares of a unit that hold only `count` numbers between them. */
const nakedSet = (technique: Technique, count: number): Finder => (values, cand, found) => {
  for (let unit = 0; unit < 27; unit++) {
    const empty = emptyIn(unit, values);
    if (empty.length <= count) continue;
    const small = empty.filter((cell) => size(cand[cell]!) >= 2 && size(cand[cell]!) <= count);
    for (const cells of combinations(small, count)) {
      const mask = cells.reduce((m, cell) => m | cand[cell]!, 0);
      if (size(mask) !== count) continue;
      const out = removals(empty.filter((cell) => !cells.includes(cell)), cand, mask);
      if (out.length && found({ technique, out, digits: digitsOf(mask), cells, units: [unit] })) return true;
    }
  }
  return false;
};

/** `count` numbers that can only go in the same `count` squares of a unit. */
const hiddenSet = (technique: Technique, count: number): Finder => (values, cand, found) => {
  for (let unit = 0; unit < 27; unit++) {
    const empty = emptyIn(unit, values);
    if (empty.length <= count) continue;
    const open = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((d) => {
      const n = holding(empty, cand, d).length;
      return n >= 2 && n <= count;
    });
    for (const digits of combinations(open, count)) {
      const mask = digits.reduce((m, d) => m | bit(d), 0);
      const cells = empty.filter((cell) => cand[cell]! & mask);
      if (cells.length !== count) continue;
      const out = removals(cells, cand, ALL & ~mask);
      if (out.length && found({ technique, out, digits, cells, units: [unit] })) return true;
    }
  }
  return false;
};

/** In two rows a number has the same two columns (or the other way about). */
const xWing: Finder = (values, cand, found) => {
  for (const [base, cross] of [[0, 9], [9, 0]] as const) {
    for (let digit = 1; digit <= 9; digit++) {
      const lines = NINE.map((i) => ({ unit: base + i, where: holding(emptyIn(base + i, values), cand, digit) })).filter((l) => l.where.length === 2);
      const across = (cell: number): number => (cross === 9 ? colOf(cell) : rowOf(cell));
      for (const [a, b] of combinations(lines, 2)) {
        if (!a!.where.every((cell, i) => across(cell) === across(b!.where[i]!))) continue;
        const cells = [...a!.where, ...b!.where];
        const covers = a!.where.map((cell) => cross + across(cell));
        const out = removals(covers.flatMap((u) => UNITS[u]!).filter((cell) => !cells.includes(cell)), cand, bit(digit));
        if (out.length && found({ technique: 'x-wing', out, digits: [digit], cells, units: [a!.unit, b!.unit, ...covers] })) return true;
      }
    }
  }
  return false;
};

/** A corner holding x or y, with a neighbour holding x or z and another holding y or z: z is in one of the two. */
const xyWing: Finder = (values, cand, found) => {
  const two = NINE.flatMap((r) => UNITS[r]!).filter((cell) => !values[cell] && size(cand[cell]!) === 2);
  for (const corner of two) {
    const ends = two.filter((cell) => sees(cell, corner) && size(cand[cell]! & cand[corner]!) === 1);
    for (const [a, b] of combinations(ends, 2)) {
      const z = cand[a!]! & ~cand[corner]!;
      if (z !== (cand[b!]! & ~cand[corner]!)) continue;
      if ((cand[a!]! & cand[corner]!) === (cand[b!]! & cand[corner]!)) continue;
      const out = removals(PEERS[a!]!.filter((cell) => cell !== corner && cell !== b && sees(cell, b!)), cand, z);
      if (out.length && found({ technique: 'xy-wing', out, digits: digitsOf(z), cells: [corner, a!, b!], units: [] })) return true;
    }
  }
  return false;
};

const BOXES = NINE.map((b) => 18 + b);
const LINES = [...NINE, ...NINE.map((c) => 9 + c)];

const FINDERS: Record<Technique, Finder> = {
  'last-square': lastSquare,
  'only-place-box': onlyPlace('only-place-box', BOXES),
  'only-place-line': onlyPlace('only-place-line', LINES),
  'only-number': onlyNumber,
  pointing: locked('pointing'),
  claiming: locked('claiming'),
  'naked-pair': nakedSet('naked-pair', 2),
  'hidden-pair': hiddenSet('hidden-pair', 2),
  'naked-triple': nakedSet('naked-triple', 3),
  'hidden-triple': hiddenSet('hidden-triple', 3),
  'x-wing': xWing,
  'xy-wing': xyWing,
};

/** The easiest step there is, or null if these techniques can't go on. */
export function findStep(values: readonly number[], cand: readonly number[], allowed: readonly Technique[] = TECHNIQUES): Step | null {
  let step: Step | null = null;
  for (const technique of allowed) {
    FINDERS[technique](values, cand, (found) => {
      step = found;
      return true;
    });
    if (step) break;
  }
  return step;
}

// ---------- a whole puzzle ----------

export interface Solved {
  solved: boolean;
  values: number[];
  /** How often each technique was used. */
  used: Partial<Record<Technique, number>>;
  /** How often the singles ran out and something cleverer was needed. */
  stuck: number;
}

/**
 * Solve as far as these techniques go. When the singles run out, every elimination of the easiest kind
 * to hand is made at once, so that `stuck` doesn't depend on the order things were found in.
 */
export function solve(givens: readonly number[], allowed: readonly Technique[] = TECHNIQUES): Solved {
  const values = [...givens];
  const cand = candidates(values);
  const used: Solved['used'] = {};
  let stuck = 0;
  let left = values.filter((v) => !v).length;
  const singles = allowed.filter((t) => TECHNIQUES.indexOf(t) < SINGLES);
  const groups = [allowed.filter((t) => TECHNIQUES.indexOf(t) >= SINGLES && TECHNIQUES.indexOf(t) < MIDDLE), allowed.filter((t) => TECHNIQUES.indexOf(t) >= MIDDLE)];
  while (left > 0) {
    const single = findStep(values, cand, singles);
    if (single) {
      const { cell, digit } = single.place!;
      values[cell] = digit;
      cand[cell] = 0;
      for (const peer of PEERS[cell]!) cand[peer]! &= ~bit(digit);
      used[single.technique] = (used[single.technique] ?? 0) + 1;
      left--;
      continue;
    }
    const steps: Step[] = [];
    for (const group of groups) {
      for (const technique of group) {
        FINDERS[technique](values, cand, (step) => {
          steps.push(step);
          return false;
        });
      }
      if (steps.length) break;
    }
    if (!steps.length) break;
    stuck++;
    for (const step of steps) {
      used[step.technique] = (used[step.technique] ?? 0) + 1;
      for (const { cell, mask } of step.out!) cand[cell]! &= ~mask;
    }
  }
  return { solved: left === 0, values, used, stuck };
}

/** The level of a puzzle, or null if it belongs to none of them. */
export function grade(givens: readonly number[]): Level | null {
  const blanks = givens.filter((v) => !v).length;
  if (solve(givens, TECHNIQUES.slice(0, 2)).solved) {
    return blanks >= 38 && blanks <= 44 && openings(givens) >= 5 ? 'gentle' : null;
  }
  if (solve(givens, TECHNIQUES.slice(0, SINGLES)).solved) return blanks >= 46 ? 'easy' : null;
  const middle = solve(givens, TECHNIQUES.slice(0, MIDDLE));
  if (middle.solved && middle.stuck <= 2) return 'medium';
  return solve(givens).solved ? 'hard' : null;
}

/** How many squares a gentle solver could fill straight away. */
export function openings(givens: readonly number[]): number {
  const cand = candidates(givens);
  const cells = new Set<number>();
  for (const technique of TECHNIQUES.slice(0, 2)) {
    FINDERS[technique](givens, cand, (step) => {
      cells.add(step.place!.cell);
      return false;
    });
  }
  return cells.size;
}
