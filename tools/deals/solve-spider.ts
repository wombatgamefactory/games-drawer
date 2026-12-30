// A Spider solver that sees every card, the ten still to be dealt each time included. It works one deal of
// the stock at a time: a best-first search among the positions before the next deal, keeping the few that
// look best once those ten cards have landed. After the last deal it searches for the win. A small effort
// first, then larger ones. It answers in the engine's own moves, which are replayed through the real engine.
import type { SpiderState } from '../../src/games/spider/engine/spider';
import type { Move } from '../../src/engine/engine';
import { RANKS, SUITS } from '../../src/engine/cards';

interface Column {
  cards: Uint8Array;
  down: number;
  score: number;
  a: number;
  b: number;
  /** Where the run at the end starts: these and only these cards can be lifted. */
  run: number;
}

interface Node {
  columns: Column[];
  dealt: number;
  done: number;
  parent: Node | null;
  move: Move;
  /** Moves so far. */
  depth: number;
  score: number;
}

interface Weights {
  suit: number;
  order: number;
  down: number;
  empty: number;
  card: number;
  depth: number;
  /** For a run of one suit, times its length squared. */
  long?: number;
  /** For each place a card in order stands above the two of clubs, so to speak: high joins are worth more. */
  high?: number;
}

export interface Effort {
  /** Positions expanded before each deal. */
  before: number;
  /** Positions expanded after the last one. */
  after: number;
  /** Positions carried across a deal. */
  keep: number;
  weights: Weights;
  /** If set, a beam: this many positions are kept at each depth, for this many moves before each deal. */
  beam?: { width: number; depth: number };
}

const rank = (card: number): number => card % 13;
const suit = (card: number): number => (card / 13) | 0;
const number = (card: string): number => SUITS.indexOf(card[1] as (typeof SUITS)[number]) * 13 + RANKS.indexOf(card[0] as (typeof RANKS)[number]);

function column(cards: Uint8Array, down: number, w: Weights): Column {
  let a = 0x811c9dc5;
  let b = 0x1b873593;
  let score = -down * w.down;
  let run = cards.length - 1;
  const long = w.long ?? 0;
  const high = w.high ?? 0;
  let length = 0;
  for (let i = 0; i < cards.length; i++) {
    const card = cards[i]!;
    a = Math.imul(a ^ (card + 1), 0x01000193);
    b = Math.imul(b ^ (card + 1), 0x5bd1e995);
    b ^= b >>> 15;
    // A card buried deeper is harder to reach.
    score -= w.card * (cards.length - 1 - i);
    if (i <= down) continue;
    const under = cards[i - 1]!;
    if (rank(under) === rank(card) + 1) {
      score += (suit(under) === suit(card) ? w.suit : w.order) + high * rank(card);
      if (suit(under) === suit(card)) score += long * ++length;
      else length = 0;
    } else length = 0;
  }
  while (run > down) {
    const under = cards[run - 1]!;
    const over = cards[run]!;
    if (suit(under) !== suit(over) || rank(under) !== rank(over) + 1) break;
    run--;
  }
  a = Math.imul(a ^ (down + 77), 0x01000193);
  b = Math.imul(b ^ (down + 77), 0x5bd1e995);
  if (cards.length === 0) score += w.empty;
  else if (down === 0 && rank(cards[0]!) === 12) score += w.suit;
  return { cards, down, score, a, b, run: Math.max(run, 0) };
}

/** A best-first queue. */
class Heap {
  private items: Node[] = [];
  get size(): number {
    return this.items.length;
  }
  push(node: Node): void {
    const { items } = this;
    let i = items.push(node) - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (items[up]!.score >= node.score) break;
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
        let high = i * 2 + 1;
        if (high >= items.length) break;
        if (high + 1 < items.length && items[high + 1]!.score > items[high]!.score) high++;
        if (items[high]!.score <= last.score) break;
        items[i] = items[high]!;
        i = high;
      }
      items[i] = last;
    }
    return first;
  }
}

function attempt(state: SpiderState, effort: Effort): Move[] | null {
  const w = effort.weights;
  /** In the order they will be dealt. */
  const stock = [...state.stock].reverse().map(number);
  const deals = Math.ceil(stock.length / 10);
  const DONE = 13 * w.suit + 60 + (w.long ?? 0) * 78 + (w.high ?? 0) * 78;

  /** Before the last deal the order of the columns matters; after it, it doesn't. */
  const keyOf = (columns: Column[], dealt: number): number => {
    let a = dealt;
    let b = 0;
    for (let i = 0; i < 10; i++) {
      const c = columns[i]!;
      if (dealt < deals) {
        a = Math.imul(a ^ c.a, 0x01000193);
        b = Math.imul(b ^ c.b, 0x27d4eb2d);
      } else {
        a = (a + Math.imul(c.a ^ (c.a >>> 16), 0x85ebca6b)) | 0;
        b = (b + Math.imul(c.b ^ (c.b >>> 13), 0xc2b2ae35)) | 0;
      }
    }
    return (a >>> 0) + (b >>> 11) * 0x100000000;
  };

  const judge = (columns: Column[], done: number, depth: number): number => {
    let score = done * DONE - depth * w.depth;
    for (let i = 0; i < 10; i++) score += columns[i]!.score;
    return score;
  };

  /** S8: take away a completed run at the end of this column. */
  const settle = (c: Column): Column | null => {
    const n = c.cards.length;
    if (n - c.run < 13 || rank(c.cards[n - 13]!) !== 12) return null;
    const left = c.cards.slice(0, n - 13);
    const down = left.length > 0 && left.length === c.down ? c.down - 1 : c.down;
    return column(left, down, w);
  };

  const child = (node: Node, columns: Column[], done: number, dealt: number, move: Move): Node => ({
    columns,
    dealt,
    done,
    parent: node,
    move,
    depth: node.depth + 1,
    score: judge(columns, done, node.depth + 1),
  });

  const deal = (node: Node): Node => {
    let done = node.done;
    const columns = node.columns.map((c, i) => {
      const at = node.dealt * 10 + i;
      if (at >= stock.length) return c;
      const cards = new Uint8Array(c.cards.length + 1);
      cards.set(c.cards);
      cards[c.cards.length] = stock[at]!;
      const landed = column(cards, c.down, w);
      const settled = settle(landed);
      if (settled) done++;
      return settled ?? landed;
    });
    return child(node, columns, done, node.dealt + 1, 'deal');
  };

  const line = (node: Node): Move[] => {
    const moves: Move[] = [];
    for (let n: Node | null = node; n?.parent; n = n.parent) moves.push(n.move);
    return moves.reverse();
  };

  const columns = state.columns.map((c) => column(Uint8Array.from([...c.down, ...c.up].map(number)), c.down.length, w));
  let starts: Node[] = [{ columns, dealt: 0, done: state.done.length, parent: null, move: '', depth: 0, score: 0 }];

  for (let phase = 0; phase <= deals; phase++) {
    const last = phase === deals;
    const queue = new Heap();
    const seen = new Set<number>();
    for (const node of starts) {
      if (node.done === 8) return line(node);
      seen.add(keyOf(node.columns, node.dealt));
      queue.push(node);
    }
    /** The best positions from which to deal, judged by how they look afterwards. */
    let after: Node[] = [];
    let worst = -Infinity;
    const afterSeen = new Set<number>();
    const offer = (node: Node): void => {
      let filled = 0;
      let cards = 0;
      for (const c of node.columns) {
        if (c.cards.length > 0) filled++;
        cards += c.cards.length;
      }
      if (filled < 10 && cards >= 10) return;
      const next = deal(node);
      if (next.score <= worst) return;
      const key = keyOf(next.columns, next.dealt);
      if (afterSeen.has(key)) return;
      afterSeen.add(key);
      after.push(next);
      if (after.length >= effort.keep * 4) {
        after.sort((x, y) => y.score - x.score);
        after.length = effort.keep;
        worst = after[after.length - 1]!.score;
      }
    };
    if (!last) for (const node of starts) offer(node);

    let won: Node | null = null;
    const expand = (node: Node, push: (next: Node) => void): void => {
      const from_ = node.columns;
      let empty = -1;
      for (let i = 9; i >= 0; i--) if (from_[i]!.cards.length === 0) empty = i;
      for (let from = 0; from < 10; from++) {
        const source = from_[from]!;
        const n = source.cards.length;
        if (n === 0) continue;
        for (let position = n - 1; position >= source.run; position--) {
          const lead = source.cards[position]!;
          for (let to = 0; to < 10; to++) {
            if (to === from) continue;
            const target = from_[to]!;
            const m = target.cards.length;
            if (m === 0) {
              if (to !== empty || position === 0) continue;
            } else if (rank(target.cards[m - 1]!) !== rank(lead) + 1) continue;
            const left = source.cards.slice(0, position);
            const down = position > 0 && position === source.down ? source.down - 1 : source.down;
            const joined = new Uint8Array(m + n - position);
            joined.set(target.cards);
            joined.set(source.cards.subarray(position), m);
            let landed = column(joined, target.down, w);
            let done = node.done;
            const settled = settle(landed);
            if (settled) {
              landed = settled;
              done++;
            }
            const columns = [...from_];
            columns[from] = column(left, down, w);
            columns[to] = landed;
            const key = keyOf(columns, node.dealt);
            if (seen.has(key)) continue;
            seen.add(key);
            const count = n - position;
            const next = child(node, columns, done, node.dealt, `c${from + 1}>c${to + 1}${count > 1 ? `:${count}` : ''}`);
            if (done === 8) won = next;
            push(next);
            if (!last) offer(next);
          }
        }
      }
    };
    const { beam } = effort;
    if (beam) {
      let level = [...starts];
      // After the last deal there is further to go.
      const depth = last ? beam.depth * 4 : beam.depth;
      for (let d = 0; d < depth && level.length > 0; d++) {
        const next: Node[] = [];
        for (const node of level) {
          expand(node, (child_) => next.push(child_));
          if (won) return line(won);
        }
        next.sort((x, y) => y.score - x.score);
        if (next.length > beam.width) next.length = beam.width;
        level = next;
      }
    } else {
      const limit = last ? effort.after : effort.before;
      for (let expanded = 0; queue.size > 0 && expanded < limit; expanded++) {
        expand(queue.pop(), (next) => queue.push(next));
        if (won) return line(won);
      }
    }
    if (last) return null;
    after.sort((x, y) => y.score - x.score);
    starts = after.slice(0, effort.keep);
    after = [];
    if (starts.length === 0) return null;
  }
  return null;
}

const PLAIN: Weights = { suit: 10, order: 3, down: 14, empty: 45, card: 0.3, depth: 0.2 };
const SUITED: Weights = { suit: 14, order: 2, down: 10, empty: 60, card: 0.6, depth: 0.1 };
const DIGGING: Weights = { suit: 8, order: 3, down: 24, empty: 40, card: 0.2, depth: 0.05 };
// With four suits, what counts most is the length of each run of one suit.
const RUNS: Weights = { suit: 10, order: 5, down: 10, empty: 100, card: 1, depth: 3, long: 20 };
const DEEP_RUNS: Weights = { suit: 10, order: 5, down: 20, empty: 100, card: 2, depth: 5, long: 8 };
const BEAM_RUNS: Weights = { ...DEEP_RUNS, depth: 0 };

export const EFFORTS: Record<1 | 2 | 4, Effort[]> = {
  1: [
    { before: 150, after: 3000, keep: 2, weights: PLAIN },
    { before: 1500, after: 20_000, keep: 4, weights: SUITED },
  ],
  2: [
    { before: 600, after: 6000, keep: 3, weights: SUITED },
    { before: 1500, after: 15_000, keep: 3, weights: RUNS },
    { before: 3000, after: 30_000, keep: 5, weights: PLAIN },
    { before: 8000, after: 60_000, keep: 6, weights: DIGGING },
  ],
  4: [
    { before: 4000, after: 30_000, keep: 4, weights: RUNS },
    { before: 0, after: 0, keep: 4, weights: BEAM_RUNS, beam: { width: 200, depth: 60 } },
    { before: 12_000, after: 80_000, keep: 3, weights: DEEP_RUNS },
  ],
};

export function solveSpider(state: SpiderState, efforts: readonly Effort[] = EFFORTS[state.suits]): Move[] | null {
  for (const effort of efforts) {
    const found = attempt(state, effort);
    if (found) return found;
  }
  return null;
}
