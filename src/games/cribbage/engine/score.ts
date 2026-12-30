// Counting cribbage: the show (C20-C23) and the points for a card laid in the play (C16, C17).
import { rankOf, suitOf, valueOf } from '../../../engine/cards';
import type { CardId } from '../../../engine/cards';

/** C1: A = 1, 2 to 9 as printed, ten and the pictures 10. */
export const pips = (card: CardId): number => Math.min(10, valueOf(card));

export type ItemKind = 'fifteen' | 'pair' | 'run' | 'flush' | 'nobs';

/** One thing that scores in a hand, with the cards that make it. */
export interface ShowItem {
  kind: ItemKind;
  cards: CardId[];
  points: number;
}

export interface ShowCount {
  /** In the order they are called: fifteens, pairs, runs, flush, his nob. */
  items: ShowItem[];
  fifteens: number;
  pairs: number;
  runs: number;
  flush: number;
  nobs: number;
  total: number;
}

/** Every set of the cards: smallest first, then in the order the cards lie. */
function subsets(cards: readonly CardId[]): CardId[][] {
  const out: CardId[][] = [];
  const grow = (chosen: CardId[], from: number, size: number): void => {
    if (chosen.length === size) out.push(chosen);
    else for (let i = from; i < cards.length; i++) grow([...chosen, cards[i]!], i + 1, size);
  };
  for (let size = 1; size <= cards.length; size++) grow([], 0, size);
  return out;
}

/** C20: a hand (or the crib) of four cards with the starter. Without a starter, what the four hold already. */
export function countShow(hand: readonly CardId[], starter: CardId | null, isCrib: boolean): ShowCount {
  const all = starter ? [...hand, starter] : [...hand];
  const items: ShowItem[] = [];
  const sets = subsets(all);

  for (const set of sets) {
    if (set.reduce((sum, card) => sum + pips(card), 0) === 15) items.push({ kind: 'fifteen', cards: set, points: 2 });
  }

  // Two, three or four of a rank are called as one: pair 2, pair royal 6, double pair royal 12.
  for (let value = 1; value <= 13; value++) {
    const same = all.filter((card) => valueOf(card) === value);
    if (same.length >= 2) items.push({ kind: 'pair', cards: same, points: same.length * (same.length - 1) });
  }

  // C22: only runs of the longest length present.
  for (let length = 5; length >= 3; length--) {
    const runs = sets.filter((set) => set.length === length && isRun(set));
    if (runs.length === 0) continue;
    for (const run of runs) items.push({ kind: 'run', cards: [...run].sort((a, b) => valueOf(a) - valueOf(b)), points: length });
    break;
  }

  // C20, C21.
  const suit = suitOf(hand[0]!);
  if (hand.every((card) => suitOf(card) === suit)) {
    if (starter && suitOf(starter) === suit) items.push({ kind: 'flush', cards: all, points: 5 });
    else if (!isCrib) items.push({ kind: 'flush', cards: [...hand], points: 4 });
  }

  // C20, C23: the starter itself never counts.
  const nob = starter && hand.find((card) => rankOf(card) === 'J' && suitOf(card) === suitOf(starter));
  if (nob) items.push({ kind: 'nobs', cards: [nob, starter], points: 1 });

  const of = (kind: ItemKind) => items.filter((i) => i.kind === kind).reduce((sum, i) => sum + i.points, 0);
  return {
    items,
    fifteens: of('fifteen'),
    pairs: of('pair'),
    runs: of('run'),
    flush: of('flush'),
    nobs: of('nobs'),
    total: items.reduce((sum, i) => sum + i.points, 0),
  };
}

function isRun(cards: readonly CardId[]): boolean {
  const values = cards.map(valueOf).sort((a, b) => a - b);
  return values.every((v, i) => i === 0 || v === values[i - 1]! + 1);
}

export interface PegScore {
  what: string;
  points: number;
}

/**
 * C16-C18: what the last card of a sequence scores. `values` are ranks 1 (Ace) to 13, in the order laid.
 * Go and last card are not counted here.
 */
export function pegScores(values: readonly number[]): PegScore[] {
  const out: PegScore[] = [];
  let total = 0;
  for (const v of values) total += v > 10 ? 10 : v;
  if (total === 15) out.push({ what: 'fifteen 2', points: 2 });
  if (total === 31) out.push({ what: '31 for 2', points: 2 });

  const last = values[values.length - 1];
  let same = 1;
  while (same < values.length && values[values.length - 1 - same] === last) same++;
  if (same === 2) out.unshift({ what: 'pair', points: 2 });
  if (same === 3) out.unshift({ what: 'pair royal', points: 6 });
  if (same === 4) out.unshift({ what: 'double pair royal', points: 12 });

  // C17: the longest tail that is all different, consecutive ranks in any order.
  for (let n = values.length; n >= 3; n--) {
    let mask = 0;
    let low = 14;
    let high = 0;
    let distinct = true;
    for (let i = values.length - n; i < values.length; i++) {
      const v = values[i]!;
      if (mask & (1 << v)) {
        distinct = false;
        break;
      }
      mask |= 1 << v;
      if (v < low) low = v;
      if (v > high) high = v;
    }
    if (distinct && high - low === n - 1) {
      out.push({ what: `run ${n}`, points: n });
      break;
    }
  }
  return out;
}
