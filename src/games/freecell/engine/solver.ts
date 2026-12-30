// A small FreeCell solver, used for hints. Best-first search: it looks first at the positions that seem
// nearest to being won, and gives up after `budget` positions. Its answers are in the engine's grammar.
//
// It has to be quick on an iPad, so a position here is a small block of bytes, not the engine's state:
// home counts, cells, column lengths, then the columns. A card is a number, suit x 13 + rank (0 = Ace).
import { RANKS, SUITS } from '../../../engine/cards';
import type { CardId } from '../../../engine/cards';
import type { Move } from '../../../engine/engine';
import type { FreeCellState } from './freecell';

const HOME = 0; // 4 bytes: how many of each suit are home
const CELL = 4; // 4 bytes: card + 1, or 0 for empty
const LEN = 8; // 8 bytes
const COL = 16; // 8 columns of DEEP bytes, bottom card first
const DEEP = 20;
const SIZE = COL + 8 * DEEP;

const TO_HOME = 12; // places: 0 to 7 columns, 8 to 11 cells, 12 home

const rank = (card: number): number => card % 13;
const suit = (card: number): number => (card / 13) | 0;
/** Suits are in the order spades, hearts, diamonds, clubs: the middle two are red. */
const red = (card: number): boolean => card >= 13 && card < 39;
const goesOn = (card: number, onto: number): boolean => rank(onto) === rank(card) + 1 && red(onto) !== red(card);

/** Two tables of fixed scrambled numbers, for telling positions apart. */
function table(start: number): Int32Array {
  let a = start;
  return Int32Array.from({ length: 53 }, () => {
    a ^= a << 13;
    a ^= a >>> 17;
    a ^= a << 5;
    return a | 1;
  });
}
const A = table(0x2f6a53);
const B = table(0x51ce77);

/** Order within the cells and between the columns makes no difference to whether it can be won. */
function keyOf(p: Uint8Array): number {
  let first = 0;
  let second = 0;
  for (let c = 0; c < 8; c++) {
    let h = 0x12345;
    let g = 0x54321;
    for (let i = COL + c * DEEP, end = i + p[LEN + c]!; i < end; i++) {
      h = Math.imul(h ^ A[p[i]!]!, 0x01000193);
      g = Math.imul(g ^ B[p[i]!]!, 0x5bd1e995);
    }
    first = (first + h) | 0;
    second = (second + (g ^ (g >>> 15))) | 0;
  }
  for (let c = 0; c < 4; c++) {
    const card = p[CELL + c]!;
    if (card) {
      first = (first + Math.imul(A[card]!, 0x27d4eb2d)) | 0;
      second = (second + Math.imul(B[card]!, 0x165667b1)) | 0;
    }
  }
  return (first >>> 0) + (second >>> 11) * 0x100000000;
}

/** Lower is better. */
function judge(p: Uint8Array): number {
  let score = (52 - p[HOME]! - p[HOME + 1]! - p[HOME + 2]! - p[HOME + 3]!) * 2;
  for (let c = 0; c < 8; c++) {
    const length = p[LEN + c]!;
    if (length === 0) score -= 4;
    let lowest = 99;
    let under = -1;
    for (let i = 0; i < length; i++) {
      const card = p[COL + c * DEEP + i]!;
      const value = rank(card);
      // Lies on a lower card, so it has to move before that one can go home.
      if (value > lowest) score += 2;
      else lowest = value;
      if (i > 0 && !goesOn(card, under)) score += 1;
      if (value === p[HOME + suit(card)]!) score += length - 1 - i;
      under = card;
    }
  }
  for (let c = 0; c < 4; c++) if (p[CELL + c]) score += 3;
  return score;
}

const topCard = (p: Uint8Array, column: number): number => p[COL + column * DEEP + p[LEN + column]! - 1]!;

/** Carry out a move in place. */
function move(p: Uint8Array, from: number, to: number, count: number): void {
  if (from < 8 && to < 8) {
    const start = COL + from * DEEP + p[LEN + from]! - count;
    const end = COL + to * DEEP + p[LEN + to]!;
    for (let i = 0; i < count; i++) p[end + i] = p[start + i]!;
    p[LEN + from]! -= count;
    p[LEN + to]! += count;
    return;
  }
  let card: number;
  if (from < 8) {
    card = topCard(p, from);
    p[LEN + from]!--;
  } else {
    card = p[CELL + from - 8]! - 1;
    p[CELL + from - 8] = 0;
  }
  if (to === TO_HOME) p[HOME + suit(card)]!++;
  else if (to >= 8) p[CELL + to - 8] = card + 1;
  else {
    p[COL + to * DEEP + p[LEN + to]!] = card;
    p[LEN + to]!++;
  }
}

/** A card nothing on the table could still need goes home at once, without branching. */
function sendSafeHome(p: Uint8Array, moves: number[]): void {
  const safe = (card: number): boolean => {
    const value = rank(card);
    if (p[HOME + suit(card)] !== value) return false;
    if (value <= 1) return true;
    const [one, other] = red(card) ? [0, 3] : [1, 2];
    return p[HOME + one]! >= value && p[HOME + other]! >= value;
  };
  for (let again = true; again; ) {
    again = false;
    for (let from = 0; from < 12; from++) {
      const card = from < 8 ? (p[LEN + from] ? topCard(p, from) : -1) : p[CELL + from - 8]! - 1;
      if (card < 0 || !safe(card)) continue;
      move(p, from, TO_HOME, 1);
      moves.push((from << 8) | (TO_HOME << 4) | 1);
      again = true;
    }
  }
}

/** Every move worth trying, packed as from, to and count. */
function choices(p: Uint8Array, found: number[]): void {
  found.length = 0;
  let free = 0;
  let cell = -1;
  for (let c = 3; c >= 0; c--) {
    if (!p[CELL + c]) {
      free++;
      cell = c;
    }
  }
  let empty = 0;
  let firstEmpty = -1;
  for (let c = 7; c >= 0; c--) {
    if (!p[LEN + c]) {
      empty++;
      firstEmpty = c;
    }
  }
  const add = (from: number, to: number, count: number) => found.push((from << 8) | (to << 4) | count);

  for (let from = 0; from < 8; from++) {
    const length = p[LEN + from]!;
    if (!length) continue;
    const base = COL + from * DEEP;
    const end = p[base + length - 1]!;
    if (p[HOME + suit(end)] === rank(end)) add(from, TO_HOME, 1);
    for (let count = 1; count <= length; count++) {
      const lead = p[base + length - count]!;
      if (count > 1 && !goesOn(p[base + length - count + 1]!, lead)) break;
      for (let to = 0; to < 8; to++) {
        if (to === from) continue;
        if (!p[LEN + to]) {
          // All empty columns are alike, and moving a whole column into one changes nothing (G8).
          if (to === firstEmpty && count < length && count <= (free + 1) << (empty - 1)) add(from, to, count);
        } else if (goesOn(lead, topCard(p, to)) && count <= (free + 1) << empty) add(from, to, count);
      }
    }
    if (cell >= 0) add(from, 8 + cell, 1);
  }
  for (let c = 0; c < 4; c++) {
    const card = p[CELL + c]! - 1;
    if (card < 0) continue;
    if (p[HOME + suit(card)] === rank(card)) add(8 + c, TO_HOME, 1);
    for (let to = 0; to < 8; to++) {
      if (p[LEN + to] ? goesOn(card, topCard(p, to)) : to === firstEmpty) add(8 + c, to, 1);
    }
  }
}

const numberOf = (card: CardId): number => SUITS.indexOf(card[1] as (typeof SUITS)[number]) * 13 + RANKS.indexOf(card[0] as (typeof RANKS)[number]);

function pack(state: FreeCellState): Uint8Array {
  const p = new Uint8Array(SIZE);
  SUITS.forEach((s, i) => (p[HOME + i] = state.home[s]));
  state.cells.forEach((card, i) => (p[CELL + i] = card ? numberOf(card) + 1 : 0));
  state.columns.forEach((column, c) => {
    p[LEN + c] = column.length;
    column.forEach((card, i) => (p[COL + c * DEEP + i] = numberOf(card)));
  });
  return p;
}

const place = (n: number): string => (n === TO_HOME ? 'f' : n >= 8 ? `cell${n - 7}` : `c${n + 1}`);
const moveText = (packed: number): Move => {
  const count = packed & 15;
  return `${place(packed >> 8)}>${place((packed >> 4) & 15)}${count > 1 ? `:${count}` : ''}`;
};

interface Node {
  position: Uint8Array;
  parent: Node | null;
  moves: number[];
  depth: number;
  score: number;
}

/** A binary heap, lowest score first. */
class Queue {
  private readonly items: Node[] = [];
  get size(): number {
    return this.items.length;
  }
  push(node: Node): void {
    const { items } = this;
    let i = items.push(node) - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (items[up]!.score <= node.score) break;
      items[i] = items[up]!;
      i = up;
    }
    items[i] = node;
  }
  pop(): Node {
    const { items } = this;
    const first = items[0]!;
    const last = items.pop()!;
    if (items.length > 0) {
      let i = 0;
      for (;;) {
        let low = i * 2 + 1;
        if (low >= items.length) break;
        if (low + 1 < items.length && items[low + 1]!.score < items[low]!.score) low++;
        if (items[low]!.score >= last.score) break;
        items[i] = items[low]!;
        i = low;
      }
      items[i] = last;
    }
    return first;
  }
}

/** Moves that win from here, or null if none was found within the budget. */
export function solve(start: FreeCellState, budget: number): Move[] | null {
  const won = (node: Node): Move[] => {
    const line: number[][] = [];
    for (let n: Node | null = node; n; n = n.parent) line.push(n.moves);
    return line.reverse().flat().map(moveText);
  };
  const root = pack(start);
  const queue = new Queue();
  const seen = new Set<number>([keyOf(root)]);
  queue.push({ position: root, parent: null, moves: [], depth: 0, score: 0 });
  const found: number[] = [];
  const next = new Uint8Array(SIZE);
  for (let looked = 0; queue.size > 0 && looked < budget; looked++) {
    const node = queue.pop();
    choices(node.position, found);
    for (const packed of found) {
      next.set(node.position);
      move(next, packed >> 8, (packed >> 4) & 15, packed & 15);
      const moves = [packed];
      sendSafeHome(next, moves);
      const key = keyOf(next);
      if (seen.has(key)) continue;
      seen.add(key);
      const depth = node.depth + 1;
      const child: Node = { position: next.slice(), parent: node, moves, depth, score: judge(next) + depth * 0.5 };
      if (next[HOME]! + next[HOME + 1]! + next[HOME + 2]! + next[HOME + 3]! === 52) return won(child);
      queue.push(child);
    }
  }
  return null;
}
