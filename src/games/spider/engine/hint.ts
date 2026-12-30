// Hints that lead somewhere. In order:
//
//   1. The shortest way (up to four moves) to turn a card over or finish a suit. Neither can be
//      undone by another move, so each step brings that nearer and the hints can't go round.
//   2. A way to a plainly better position: more cards together in suit, more cards in order, or an
//      empty column. No move on the way may make the position worse, so again there is no circle.
//      While there are cards to deal, an empty column only counts if it can be put to use at once,
//      because it has to be filled again before dealing.
//   3. Deal (filling an empty column first if need be).
//   4. Otherwise say honestly that nothing gets further.
import { cardWords, suitOf, suitWord, valueOf } from '../../../engine/cards';
import type { CardId } from '../../../engine/cards';
import type { Hint } from '../../../engine/solitaire';
import { canDeal, completeAt, isEmpty, isRunFrom, sameSuitJoin } from './table';
import type { Column, SpiderState } from './table';

/** How far ahead to look for something certain, and for something merely better. */
const SURE_DEPTH = 4;
const BETTER_DEPTH = 3;
/** Positions looked at in one search, and moves tried to find them, so that a hint is never slow on an iPad. */
const BUDGET = 6000;
const TRIES = 14_000;

interface Tally {
  done: number;
  down: number;
  /** Cards sitting in suit on the card above. */
  suit: number;
  /** Cards sitting in order, but in another suit. */
  other: number;
  empty: number;
}

const worth = (t: Tally): number => t.done * 10_000 - t.down * 100 + t.empty * 60 + t.suit * 10 + t.other;

/** What one column adds to the tally, worked out once, since most columns don't change from move to move. */
interface Facts {
  suit: number;
  other: number;
  /** Two scrambled numbers that stand for the column's cards. */
  a: number;
  b: number;
}
const known = new WeakMap<Column, Facts>();

function facts(column: Column): Facts {
  const held = known.get(column);
  if (held) return held;
  const found: Facts = { suit: 0, other: 0, a: 0x12345, b: 0x54321 };
  const mix = (code: number): void => {
    found.a = Math.imul(found.a ^ code, 0x01000193);
    found.b = Math.imul(found.b ^ code, 0x5bd1e995);
    found.b ^= found.b >>> 15;
  };
  for (const card of column.down) mix((card.charCodeAt(0) << 8) | card.charCodeAt(1));
  mix(1);
  for (let i = 0; i < column.up.length; i++) {
    const over = column.up[i]!;
    mix((over.charCodeAt(0) << 8) | over.charCodeAt(1));
    const under = column.up[i - 1];
    if (under === undefined) continue;
    if (sameSuitJoin(under, over)) found.suit++;
    else if (valueOf(under) === valueOf(over) + 1) found.other++;
  }
  known.set(column, found);
  return found;
}

function tally(columns: readonly Column[], done: number): Tally {
  const t: Tally = { done, down: 0, suit: 0, other: 0, empty: 0 };
  for (const column of columns) {
    t.down += column.down.length;
    if (isEmpty(column)) t.empty++;
    const own = facts(column);
    t.suit += own.suit;
    t.other += own.other;
  }
  return t;
}

export interface Step {
  from: number;
  to: number;
  position: number;
  /** Lands on its own suit. */
  inSuit: boolean;
}

/** Column moves, those building in suit first. Only the first of several empty columns is tried. */
function steps(columns: readonly Column[]): Step[] {
  const found: Step[] = [];
  const empty = columns.findIndex(isEmpty);
  columns.forEach((source, from) => {
    for (let position = source.up.length - 1; position >= 0 && isRunFrom(source, position); position--) {
      const lead = source.up[position]!;
      for (let to = 0; to < columns.length; to++) {
        if (to === from) continue;
        const target = columns[to]!;
        const onto = target.up[target.up.length - 1];
        if (onto === undefined) {
          if (to !== empty || (position === 0 && source.down.length === 0)) continue;
        } else if (valueOf(onto) !== valueOf(lead) + 1) continue;
        found.push({ from, to, position, inSuit: onto !== undefined && suitOf(onto) === suitOf(lead) });
      }
    }
  });
  return found.sort((a, b) => Number(b.inSuit) - Number(a.inSuit));
}

interface Node {
  columns: Column[];
  tally: Tally;
  /** The two halves of the position's key (see `keyOf`). */
  a: number;
  b: number;
  /** The move that started this line. */
  first: Step;
}

function turnUp(column: Column): Column {
  if (column.up.length > 0 || column.down.length === 0) return column;
  return { down: column.down.slice(0, -1), up: [column.down[column.down.length - 1]!] };
}

/** The two columns a move changes, and whether it finishes a suit. */
function carryOut(columns: readonly Column[], step: Step): { left: Column; landed: Column; done: number } {
  const source = columns[step.from]!;
  const target = columns[step.to]!;
  const left = turnUp({ down: source.down, up: source.up.slice(0, step.position) });
  let landed: Column = { down: target.down, up: [...target.up, ...source.up.slice(step.position)] };
  if (!completeAt(landed)) return { left, landed, done: 0 };
  landed = turnUp({ down: landed.down, up: landed.up.slice(0, -13) });
  return { left, landed, done: 1 };
}

/** The same columns in another order are the same position, for this purpose. */
const keyOf = (a: number, b: number): number => (a >>> 0) + (b >>> 11) * 0x100000000;

/**
 * Breadth first: the first move towards the best position of the shortest line that reaches `goal`.
 * `allowed` may rule out a move along the way.
 */
function search(
  s: SpiderState,
  start: Tally,
  goal: (end: Node) => boolean,
  allowed: (before: Tally, after: Tally) => boolean,
  depth: number,
): { first: Step; end: Node; length: number } | null {
  let a = 0;
  let b = 0;
  for (const column of s.columns) {
    a = (a + facts(column).a) | 0;
    b = (b + facts(column).b) | 0;
  }
  let level: Node[] = [{ columns: s.columns, tally: start, a, b, first: { from: 0, to: 0, position: 0, inSuit: false } }];
  const seen = new Set([keyOf(a, b)]);
  let budget = BUDGET;
  let tries = TRIES;
  for (let length = 1; length <= depth && level.length > 0; length++) {
    const next: Node[] = [];
    let best: Node | null = null;
    for (const node of level) {
      for (const step of steps(node.columns)) {
        if (budget <= 0 || tries-- <= 0) break;
        // Only two columns change, so the tally and the key are worked out from the difference.
        const { left, landed, done } = carryOut(node.columns, step);
        const from = node.columns[step.from]!;
        const to = node.columns[step.to]!;
        const [was, on, now, then] = [facts(from), facts(to), facts(left), facts(landed)];
        const nextA = (node.a - was.a - on.a + now.a + then.a) | 0;
        const nextB = (node.b - was.b - on.b + now.b + then.b) | 0;
        const key = keyOf(nextA, nextB);
        if (seen.has(key)) continue;
        const t = node.tally;
        const after: Tally = {
          done: t.done + done,
          down: t.down - from.down.length - to.down.length + left.down.length + landed.down.length,
          suit: t.suit - was.suit - on.suit + now.suit + then.suit,
          other: t.other - was.other - on.other + now.other + then.other,
          empty: t.empty - Number(isEmpty(from)) - Number(isEmpty(to)) + Number(isEmpty(left)) + Number(isEmpty(landed)),
        };
        if (!allowed(node.tally, after)) continue;
        seen.add(key);
        budget--;
        const columns = [...node.columns];
        columns[step.from] = left;
        columns[step.to] = landed;
        const reached: Node = { columns, tally: after, a: nextA, b: nextB, first: length === 1 ? step : node.first };
        if (goal(reached)) {
          if (!best || worth(after) > worth(best.tally)) best = reached;
        } else next.push(reached);
      }
    }
    if (best) return { first: best.first, end: best, length };
    level = next;
  }
  return null;
}

/** Could something go straight into an empty column and turn a card over? */
function emptyIsUseful(end: Node): boolean {
  return steps(end.columns).some((step) => {
    if (!isEmpty(end.columns[step.to]!)) return false;
    return step.position === 0 && end.columns[step.from]!.down.length > 0;
  });
}

export function describe(s: SpiderState, step: Step, why = ''): Hint & { move: string } {
  const source = s.columns[step.from]!;
  const cards = source.up.slice(step.position);
  const lead = cards[0]!;
  const target = s.columns[step.to]!;
  const onto = target.up[target.up.length - 1];
  const what = cards.length > 1 ? `the ${cardWords(lead)} and the cards on it` : `the ${cardWords(lead)}`;
  const where = onto ? `onto the ${cardWords(onto)}` : 'into the empty column';
  return {
    move: `c${step.from + 1}>c${step.to + 1}${cards.length > 1 ? `:${cards.length}` : ''}`,
    cards,
    to: `c${step.to + 1}`,
    text: `Move ${what} ${where}.${why}`,
  };
}

/** The card to put into an empty column so that the stock can be dealt. */
function filler(s: SpiderState): Step | null {
  const to = s.columns.findIndex(isEmpty);
  let best: (Step & { score: number }) | null = null;
  s.columns.forEach((source, from) => {
    for (let position = source.up.length - 1; position >= 0 && isRunFrom(source, position); position--) {
      const lead = source.up[position]!;
      const under: CardId | undefined = source.up[position - 1];
      // Never break up a run of one suit for this, and never swap one empty column for another.
      if ((under !== undefined && sameSuitJoin(under, lead)) || (position === 0 && source.down.length === 0)) continue;
      const inOrder = under !== undefined && valueOf(under) === valueOf(lead) + 1;
      const score = (inOrder ? 0 : 100) + valueOf(lead);
      if (!best || score > best.score) best = { from, to, position, inSuit: false, score };
    }
  });
  return best;
}

export function hint(s: SpiderState, stuck: boolean): Hint | null {
  const start = tally(s.columns, s.done.length);

  const sure = search(
    s,
    start,
    (end) => end.tally.done > start.done || end.tally.down < start.down,
    () => true,
    SURE_DEPTH,
  );
  if (sure) {
    const lead = s.columns[sure.first.from]!.up[sure.first.position]!;
    const finishes = sure.end.tally.done > start.done;
    const why = finishes
      ? sure.length === 1
        ? ` That completes the ${suitWord(suitOf(lead))}.`
        : ' That leads to a finished suit.'
      : sure.length > 1
        ? ' That leads to turning a card over.'
        : '';
    return describe(s, sure.first, why);
  }

  const dealing = s.stock.length > 0;
  const better = search(
    s,
    start,
    (node) => {
      const end = node.tally;
      if (worth(end) <= worth(start)) return false;
      if (!dealing) return true;
      if (end.suit > start.suit) return true;
      if (end.other > start.other && end.empty <= start.empty) return true;
      return end.empty > start.empty && emptyIsUseful(node);
    },
    (before, after) => worth(after) >= worth(before),
    BETTER_DEPTH,
  );
  if (better) return describe(s, better.first);

  if (dealing) {
    if (canDeal(s)) {
      const pile = `st${Math.ceil(s.stock.length / 10)}`;
      return { move: 'deal', cards: [s.stock[s.stock.length - 1]!], to: pile, text: 'Deal the next ten cards from the stock.' };
    }
    const fill = filler(s);
    if (fill) return describe(s, fill, ' Every column needs a card before you can deal.');
    return { cards: [], to: `c${s.columns.findIndex(isEmpty) + 1}`, text: 'Put a card into each empty column, then deal from the stock.' };
  }

  if (stuck) return null;
  return { cards: [], text: 'I can’t see a move that gets you further. You could undo a few moves and try another way.' };
}
