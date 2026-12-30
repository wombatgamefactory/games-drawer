// The computer player, at three levels. It sees only a CribbageView.
//
//   easy    keeps a sensible four but chooses loosely, and often misses a chance when pegging.
//   medium  keeps the best hand on average, with rules of thumb for the crib and for pegging.
//   hard    weighs every possible starter for hand and crib, and looks ahead through the rest of the
//           pegging over many guesses at the other hand.
import { standardDeck, suitOf, valueOf } from '../../../engine/cards';
import type { CardId } from '../../../engine/cards';
import type { Move } from '../../../engine/engine';
import type { Rng } from '../../../engine/rng';
import { TARGET } from './cribbage';
import { countShow, pegScores } from './score';
import type { CribbageView } from './view';

export type Level = 'easy' | 'medium' | 'hard';

const worth = (rank: number): number => (rank > 10 ? 10 : rank);

/** The move for the seat in the view: a discard, a cut, a card or "go". */
export function chooseMove(view: CribbageView, level: Level, rng: Rng): Move {
  if (view.phase === 'discard') {
    const [a, b] = chooseDiscard(view, level, rng);
    return `${view.seat}:discard:${a},${b}`;
  }
  if (view.phase === 'starter') return `lift:${4 + rng.int(33)}`;
  const legal = view.hand.filter((card) => view.total + worth(valueOf(card)) <= 31);
  if (legal.length === 0) return `${view.seat}:go`;
  return `${view.seat}:play:${legal.length === 1 ? legal[0]! : choosePlay(view, legal, level, rng)}`;
}

// ---------- the discard ----------

/**
 * Fifteens, pairs and runs for five ranks (1 to 13). Suits don't matter to these, which lets the crib
 * be weighed over ranks alone. Scratch arrays are reused: this runs tens of thousands of times.
 */
const counts = new Int8Array(14);
const sums = new Int16Array(32);

export function rankPoints(a: number, b: number, c: number, d: number, e: number): number {
  const ranks = [a, b, c, d, e];
  let points = 0;
  counts.fill(0);
  let size = 1;
  sums[0] = 0;
  for (const rank of ranks) {
    const value = worth(rank);
    for (let i = 0; i < size; i++) {
      const sum = sums[i]! + value;
      sums[size + i] = sum;
      if (sum === 15) points += 2;
    }
    size *= 2;
    // Each new card pairs with every card of its rank already counted.
    points += 2 * counts[rank]!;
    counts[rank]!++;
  }
  let length = 0;
  let ways = 1;
  for (let rank = 1; rank <= 14; rank++) {
    const held = rank < 14 ? counts[rank]! : 0;
    if (held > 0) {
      length++;
      ways *= held;
    } else {
      if (length >= 3) points += length * ways;
      length = 0;
      ways = 1;
    }
  }
  return points;
}

/** The average hand score of four kept cards over every card that could be turned up. */
export function expectedHand(keep: readonly CardId[], unseen: readonly CardId[]): number {
  let sum = 0;
  for (const starter of unseen) sum += countShow(keep, starter, false).total;
  return sum / unseen.length;
}

/**
 * The average crib score for two discards, over every starter and every pair the other player might
 * add. Suit points (five-card flush, his nob) are worked out directly.
 */
export function expectedCrib(discards: readonly [CardId, CardId], unseen: readonly CardId[]): number {
  const left = new Array<number>(14).fill(0);
  for (const card of unseen) left[valueOf(card)]!++;
  const [x, y] = [valueOf(discards[0]), valueOf(discards[1])];
  let sum = 0;
  let weight = 0;
  for (let r = 1; r <= 13; r++) {
    for (let s = r; s <= 13; s++) {
      const pairs = r === s ? (left[r]! * (left[r]! - 1)) / 2 : left[r]! * left[s]!;
      if (pairs === 0) continue;
      for (let t = 1; t <= 13; t++) {
        const starters = left[t]! - (t === r ? 1 : 0) - (t === s ? 1 : 0);
        if (starters <= 0) continue;
        sum += pairs * starters * rankPoints(x, y, r, s, t);
        weight += pairs * starters;
      }
    }
  }
  let points = sum / weight;

  const n = unseen.length;
  const ofSuit = (suit: string) => unseen.filter((card) => suitOf(card) === suit).length;
  if (suitOf(discards[0]) === suitOf(discards[1])) {
    const k = ofSuit(suitOf(discards[0]));
    points += (5 * k * (k - 1) * (k - 2)) / (n * (n - 1) * (n - 2));
  }
  for (const card of discards) if (valueOf(card) === 11) points += ofSuit(suitOf(card)) / n;
  // A Jack the other player throws in, matching the starter.
  for (const card of unseen) {
    if (valueOf(card) === 11) points += (2 / n) * ((ofSuit(suitOf(card)) - 1) / (n - 1));
  }
  return points;
}

/** A card player's rule of thumb for what two cards are worth in a crib. */
function cribGuess(a: CardId, b: CardId): number {
  const [x, y] = [valueOf(a), valueOf(b)];
  let points = 3;
  if (x === 5) points += 2;
  if (y === 5) points += 2;
  if (x === y) points += 2.5;
  if (worth(x) + worth(y) === 15 || worth(x) + worth(y) === 5) points += 2;
  if (Math.abs(x - y) === 1) points += 1;
  if (Math.abs(x - y) === 2) points += 0.5;
  return points;
}

export function chooseDiscard(view: CribbageView, level: Level, rng: Rng): [CardId, CardId] {
  const { hand } = view;
  const unseen = standardDeck().filter((card) => !hand.includes(card));
  const mine = view.dealer === view.seat;
  const options: { discards: [CardId, CardId]; value: number }[] = [];
  for (let i = 0; i < hand.length; i++) {
    for (let j = i + 1; j < hand.length; j++) {
      const discards: [CardId, CardId] = [hand[i]!, hand[j]!];
      const keep = hand.filter((card) => card !== discards[0] && card !== discards[1]);
      let value: number;
      if (level === 'easy') {
        // Looks only at what is already there, and barely thinks about the crib.
        value = countShow(keep, null, false).total;
        value += keep.filter((c) => valueOf(c) === 5).length + rng.next() * 3;
      } else if (level === 'medium') {
        value = expectedHand(keep, unseen) + (mine ? 0.6 : -0.6) * cribGuess(...discards) + rng.next() * 0.3;
      } else {
        // Low cards are a little more use when pegging.
        const pegging = keep.reduce((sum, c) => sum + (valueOf(c) < 5 ? 0.12 : 0), 0);
        value = expectedHand(keep, unseen) + (mine ? 1 : -1) * expectedCrib(discards, unseen) + pegging;
      }
      options.push({ discards, value });
    }
  }
  options.sort((a, b) => b.value - a.value);
  return options[0]!.discards;
}

// ---------- the play ----------

function choosePlay(view: CribbageView, legal: CardId[], level: Level, rng: Rng): CardId {
  if (level === 'hard') return lookAhead(view, legal, rng);
  const ranks = view.seq.map((p) => valueOf(p.card));
  const gain = (card: CardId) => pegScores([...ranks, valueOf(card)]).reduce((sum, s) => sum + s.points, 0);
  if (level === 'easy') {
    const best = [...legal].sort((a, b) => gain(b) - gain(a))[0]!;
    return gain(best) > 0 && rng.next() < 0.6 ? best : rng.pick(legal);
  }
  const value = (card: CardId): number => {
    const rank = valueOf(card);
    const total = view.total + worth(rank);
    let v = gain(card) * 10;
    // Leaving 5 or 21 invites a ten card; leading a 5 does the same.
    if (total === 5 || total === 21) v -= 8;
    if (view.total === 0 && rank < 5) v += 3;
    // Holding a pair back to answer with a third.
    if (view.total === 0 && legal.filter((c) => valueOf(c) === rank).length > 1 && rank !== 5) v += 1;
    return v + worth(rank) / 10;
  };
  return [...legal].sort((a, b) => value(b) - value(a))[0]!;
}

interface Table {
  /** Cards in hand by rank: mine and theirs. */
  hands: [number[], number[]];
  seq: number[];
  total: number;
  said: [boolean, boolean];
  score: [number, number];
}

const WIN = 500;

const fitsAny = (hand: number[], total: number): boolean => hand.some((rank) => total + worth(rank) <= 31);

/** Lay `rank` for side `who`, returning the difference it and everything after it makes to me. */
function playOut(table: Table, who: 0 | 1, index: number): number {
  const sign = who === 0 ? 1 : -1;
  const them = who === 0 ? 1 : 0;
  const rank = table.hands[who][index]!;
  const hand = table.hands[who].slice();
  hand.splice(index, 1);
  const hands: [number[], number[]] = who === 0 ? [hand, table.hands[1]] : [table.hands[0], hand];
  const seq = [...table.seq, rank];
  const total = table.total + worth(rank);
  let points = 0;
  for (const s of pegScores(seq)) points += s.points;
  const over = total === 31 || (!fitsAny(hands[0], total) && !fitsAny(hands[1], total));
  if (over && total !== 31) points += 1;
  if (table.score[who] + points >= TARGET) return sign * (WIN + points);
  const score: [number, number] = [table.score[0], table.score[1]];
  score[who] += points;
  if (over) {
    if (hands[0].length + hands[1].length === 0) return sign * points;
    const leader = hands[them].length > 0 ? them : who;
    return sign * points + best({ hands, seq: [], total: 0, said: [false, false], score }, leader);
  }
  const next = hands[them].length > 0 && !table.said[them] ? them : who;
  return sign * points + best({ hands, seq, total, said: table.said, score }, next);
}

/** The best the side to move can do: I want the difference high, they want it low. */
function best(table: Table, who: 0 | 1): number {
  const hand = table.hands[who];
  let result: number | null = null;
  for (let i = 0; i < hand.length; i++) {
    const rank = hand[i]!;
    if (table.total + worth(rank) > 31 || hand.indexOf(rank) !== i) continue;
    const value = playOut(table, who, i);
    if (result === null || (who === 0 ? value > result : value < result)) result = value;
  }
  if (result !== null) return result;
  // "Go": the sequence would already have ended if neither could play.
  const said: [boolean, boolean] = [table.said[0], table.said[1]];
  said[who] = true;
  return best({ ...table, said }, who === 0 ? 1 : 0);
}

/** How many guesses at the other hand. Each is solved to the last card. */
const WORLDS = 120;

function lookAhead(view: CribbageView, legal: CardId[], rng: Rng): CardId {
  const seen = new Set([...view.hand, ...view.discards, ...view.laid.mine, ...view.laid.theirs, ...(view.starter ? [view.starter] : [])]);
  const unseen = standardDeck().filter((card) => !seen.has(card));
  // Having said "Go" at 24, they hold nothing of 7 or less.
  const atLeast = view.theirLowGo > 0 ? 32 - view.theirLowGo : 0;
  let possible = unseen.filter((card) => worth(valueOf(card)) >= atLeast);
  if (possible.length < view.theirCount) possible = unseen;
  const pool = possible.map(valueOf);
  const mine = view.hand.map(valueOf);
  const sums = legal.map(() => 0);
  for (let world = 0; world < WORLDS; world++) {
    const theirs: number[] = [];
    for (let i = 0; i < view.theirCount; i++) {
      const at = i + rng.int(pool.length - i);
      const held = pool[at]!;
      pool[at] = pool[i]!;
      pool[i] = held;
      theirs.push(held);
    }
    const table: Table = {
      hands: [mine, theirs],
      seq: view.seq.map((p) => valueOf(p.card)),
      total: view.total,
      said: [false, view.theySaidGo],
      score: [view.score.mine, view.score.theirs],
    };
    legal.forEach((card, i) => {
      sums[i]! += playOut(table, 0, view.hand.indexOf(card));
    });
  }
  let chosen = 0;
  // Ties go to the higher card: low cards are worth keeping.
  for (let i = 1; i < legal.length; i++) {
    const difference = sums[i]! - sums[chosen]!;
    if (difference > 1e-9 || (Math.abs(difference) <= 1e-9 && worth(valueOf(legal[i]!)) > worth(valueOf(legal[chosen]!)))) chosen = i;
  }
  return legal[chosen]!;
}
