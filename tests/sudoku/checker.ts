// A second opinion on every puzzle, written apart from the generator and the engine's solver and sharing
// no code with either: it unpacks the bank itself, counts answers by trying everything, and has its own
// telling of the techniques and the levels.

export const unpack = (line: string): number[] => {
  const grid: number[] = [];
  for (const mark of line) {
    const code = mark.charCodeAt(0);
    if (code >= 97) for (let i = 96; i < code; i++) grid.push(0);
    else grid.push(code - 48);
  }
  return grid;
};

const where = (i: number) => ({ r: (i / 9) | 0, c: i % 9, b: ((i / 27) | 0) * 3 + (((i % 9) / 3) | 0) });
export const ROWS: number[][] = [];
export const COLS: number[][] = [];
export const BOXES: number[][] = [];
for (let n = 0; n < 9; n++) {
  ROWS.push([]);
  COLS.push([]);
  BOXES.push([]);
}
for (let i = 0; i < 81; i++) {
  const { r, c, b } = where(i);
  ROWS[r]!.push(i);
  COLS[c]!.push(i);
  BOXES[b]!.push(i);
}
export const HOUSES = [...ROWS, ...COLS, ...BOXES];
export const together = (a: number, b: number): boolean => a !== b && HOUSES.some((h) => h.includes(a) && h.includes(b));
export const FRIENDS: number[][] = Array.from({ length: 81 }, (_, i) => Array.from({ length: 81 }, (_, j) => j).filter((j) => together(i, j)));

/** Every answer, stopping at `limit`: plain trial and error, the square with fewest choices first. */
export function answers(givens: number[], limit = 2): number[][] {
  const grid = [...givens];
  const used = HOUSES.map(() => 0);
  const housesOf = grid.map((_, i) => HOUSES.flatMap((h, n) => (h.includes(i) ? [n] : [])));
  for (let i = 0; i < 81; i++) {
    if (!grid[i]) continue;
    for (const h of housesOf[i]!) {
      if (used[h]! & (1 << grid[i]!)) return [];
      used[h]! |= 1 << grid[i]!;
    }
  }
  const found: number[][] = [];
  const walk = (): void => {
    let best = -1;
    let choices: number[] = [];
    for (let i = 0; i < 81; i++) {
      if (grid[i]) continue;
      const [a, b, c] = housesOf[i]!;
      const taken = used[a!]! | used[b!]! | used[c!]!;
      const free: number[] = [];
      for (let d = 1; d <= 9; d++) if (!(taken & (1 << d))) free.push(d);
      if (best < 0 || free.length < choices.length) {
        best = i;
        choices = free;
        if (free.length < 2) break;
      }
    }
    if (best < 0) {
      found.push([...grid]);
      return;
    }
    for (const d of choices) {
      grid[best] = d;
      for (const h of housesOf[best]!) used[h]! |= 1 << d;
      walk();
      for (const h of housesOf[best]!) used[h]! &= ~(1 << d);
      grid[best] = 0;
      if (found.length >= limit) return;
    }
  };
  walk();
  return found;
}

// ---------- the techniques, as a second telling ----------

export type Tier = 'box' | 'singles' | 'middle' | 'all';

interface Board {
  grid: number[];
  can: Set<number>[];
}

const board = (givens: number[]): Board => ({
  grid: [...givens],
  can: givens.map((v, i) => new Set(v ? [] : [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((d) => !FRIENDS[i]!.some((j) => givens[j] === d)))),
});

function choose<T>(list: T[], n: number): T[][] {
  if (!n) return [[]];
  return list.flatMap((item, i) => choose(list.slice(i + 1), n - 1).map((rest) => [item, ...rest]));
}

const spots = (b: Board, house: number[], d: number): number[] => house.filter((i) => b.can[i]!.has(d));

/** Squares that must hold a particular number now, by the singles of this tier. */
function singles(b: Board, tier: Tier): Map<number, number> {
  const out = new Map<number, number>();
  for (const [n, house] of HOUSES.entries()) {
    const empty = house.filter((i) => !b.grid[i]);
    if (empty.length === 1 && b.can[empty[0]!]!.size === 1) out.set(empty[0]!, [...b.can[empty[0]!]!][0]!);
    if (n < 18 && tier === 'box') continue;
    for (let d = 1; d <= 9; d++) {
      const at = spots(b, house, d);
      if (at.length === 1) out.set(at[0]!, d);
    }
  }
  if (tier !== 'box') for (let i = 0; i < 81; i++) if (b.can[i]!.size === 1) out.set(i, [...b.can[i]!][0]!);
  return out;
}

type Strike = [cell: number, digit: number];

function middle(b: Board): Strike[] {
  const out: Strike[] = [];
  // A number's places in one house all lying inside another: it goes nowhere else in that other.
  for (const house of HOUSES) {
    for (let d = 1; d <= 9; d++) {
      const at = spots(b, house, d);
      if (at.length < 2) continue;
      for (const other of HOUSES) {
        if (other === house || !at.every((i) => other.includes(i))) continue;
        for (const i of other) if (!house.includes(i) && b.can[i]!.has(d)) out.push([i, d]);
      }
    }
  }
  nakedSets(b, 2, out);
  return out;
}

function nakedSets(b: Board, n: number, out: Strike[]): void {
  for (const house of HOUSES) {
    const empty = house.filter((i) => !b.grid[i]);
    for (const set of choose(empty, n)) {
      const digits = new Set(set.flatMap((i) => [...b.can[i]!]));
      if (digits.size !== n) continue;
      for (const i of empty) if (!set.includes(i)) for (const d of digits) if (b.can[i]!.has(d)) out.push([i, d]);
    }
  }
}

function hiddenSets(b: Board, n: number, out: Strike[]): void {
  for (const house of HOUSES) {
    const open = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((d) => spots(b, house, d).length > 0);
    for (const digits of choose(open, n)) {
      const cells = [...new Set(digits.flatMap((d) => spots(b, house, d)))];
      if (cells.length !== n) continue;
      for (const i of cells) for (const d of b.can[i]!) if (!digits.includes(d)) out.push([i, d]);
    }
  }
}

function harder(b: Board): Strike[] {
  const out: Strike[] = [];
  hiddenSets(b, 2, out);
  nakedSets(b, 3, out);
  hiddenSets(b, 3, out);
  for (const [lines, crosses] of [[ROWS, COLS], [COLS, ROWS]] as const) {
    for (let d = 1; d <= 9; d++) {
      const twos = lines.map((line) => spots(b, line, d)).filter((at) => at.length === 2);
      for (const [x, y] of choose(twos, 2)) {
        const covers = crosses.filter((cross) => [...x!, ...y!].some((i) => cross.includes(i)));
        if (covers.length !== 2) continue;
        for (const cross of covers) for (const i of cross) if (!x!.includes(i) && !y!.includes(i) && b.can[i]!.has(d)) out.push([i, d]);
      }
    }
  }
  const pairs = Array.from({ length: 81 }, (_, i) => i).filter((i) => b.can[i]!.size === 2);
  for (const pivot of pairs) {
    const [x, y] = [...b.can[pivot]!];
    for (const first of pairs.filter((i) => together(i, pivot) && b.can[i]!.has(x!) && !b.can[i]!.has(y!))) {
      const z = [...b.can[first]!].find((d) => d !== x)!;
      for (const second of pairs.filter((i) => together(i, pivot) && b.can[i]!.has(y!) && b.can[i]!.has(z) && !b.can[i]!.has(x!))) {
        for (let i = 0; i < 81; i++) if (i !== pivot && together(i, first) && together(i, second) && b.can[i]!.has(z)) out.push([i, z]);
      }
    }
  }
  return out;
}

export function reason(givens: number[], tier: Tier): { solved: boolean; stuck: number } {
  const b = board(givens);
  let stuck = 0;
  for (;;) {
    if (b.grid.every((v) => v)) return { solved: true, stuck };
    const found = singles(b, tier);
    if (found.size) {
      for (const [cell, d] of found) {
        b.grid[cell] = d;
        b.can[cell]!.clear();
        for (const i of FRIENDS[cell]!) b.can[i]!.delete(d);
      }
      continue;
    }
    if (tier === 'box' || tier === 'singles') return { solved: false, stuck };
    let strikes = middle(b);
    if (!strikes.length && tier === 'all') strikes = harder(b);
    if (!strikes.length) return { solved: false, stuck };
    stuck++;
    for (const [cell, d] of strikes) b.can[cell]!.delete(d);
  }
}

export function levelOfPuzzle(givens: number[]): 'gentle' | 'easy' | 'medium' | 'hard' | null {
  const blanks = givens.filter((v) => !v).length;
  if (reason(givens, 'box').solved) {
    const start = singles(board(givens), 'box').size;
    return blanks >= 38 && blanks <= 44 && start >= 5 ? 'gentle' : null;
  }
  if (reason(givens, 'singles').solved) return blanks >= 46 ? 'easy' : null;
  const mid = reason(givens, 'middle');
  if (mid.solved && mid.stuck <= 2) return 'medium';
  return reason(givens, 'all').solved ? 'hard' : null;
}
