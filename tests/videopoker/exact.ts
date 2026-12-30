// A second, independent way of working out the best hold, fast enough for every one of the 2,598,960 deals.
// The pay of every five-card hand is added into each set of cards inside it; the pay of all the draws that
// keep K and avoid the thrown cards D then follows by inclusion and exclusion. Cards are numbered as in
// standardDeck: suit times 13 plus rank.
import { standardDeck } from '../../src/engine/cards';
import type { CardId } from '../../src/engine/cards';
import { evaluate, pays } from '../../src/games/videopoker/engine/hands';

const DECK = standardDeck();
const CHOOSE: number[][] = Array.from({ length: 53 }, (_, n) =>
  Array.from({ length: 6 }, (_, k) => {
    let value = 1;
    for (let i = 0; i < k; i++) value = (value * (n - i)) / (i + 1);
    return k > n ? 0 : Math.round(value);
  }),
);
const MASKS = Array.from({ length: 32 }, (_, mask) => [0, 1, 2, 3, 4].filter((i) => mask & (1 << i)));

/** The place of a set of cards, given in rising order, among all sets of that size. */
function indexOf(cards: ArrayLike<number>, places: readonly number[]): number {
  let index = 0;
  for (let i = 0; i < places.length; i++) index += CHOOSE[cards[places[i]!]!]![i + 1]!;
  return index;
}

/** Calls back with every five-card hand, in rising order. The array is reused. */
export function everyHand(call: (cards: number[]) => void): void {
  const hand = [0, 0, 0, 0, 0];
  for (let a = 0; a < 48; a++) {
    for (let b = a + 1; b < 49; b++) {
      for (let c = b + 1; c < 50; c++) {
        for (let d = c + 1; d < 51; d++) {
          for (let e = d + 1; e < 52; e++) {
            hand[0] = a;
            hand[1] = b;
            hand[2] = c;
            hand[3] = d;
            hand[4] = e;
            call(hand);
          }
        }
      }
    }
  }
}

export const idsOf = (cards: readonly number[]): CardId[] => cards.map((c) => DECK[c]!);

export interface Solver {
  /** The exact value of each of the 32 holds (bit i holds the card at place i of `cards`). */
  values(cards: readonly number[], bet: number): number[];
}

export function createSolver(): Solver {
  // For each size of set: the pay for one coin, and the number of royal flushes, over all hands holding it.
  const each = [0, 1, 2, 3, 4, 5].map((k) => new Float64Array(CHOOSE[52]![k]!));
  const royals = [0, 1, 2, 3, 4, 5].map((k) => new Float64Array(CHOOSE[52]![k]!));
  const names = ['', '', '', '', ''];
  everyHand((hand) => {
    for (let i = 0; i < 5; i++) names[i] = DECK[hand[i]!]!;
    const rank = evaluate(names);
    const pay = pays(rank, 1);
    if (pay === 0) return;
    for (const places of MASKS) {
      const index = indexOf(hand, places);
      each[places.length]![index]! += pay;
      if (rank === 0) royals[places.length]![index]!++;
    }
  });

  return {
    values(cards, bet) {
      const order = [0, 1, 2, 3, 4].sort((a, b) => cards[a]! - cards[b]!);
      const sorted = order.map((i) => cards[i]!);
      const extra = pays(0, bet) - bet * pays(0, 1);
      const within = MASKS.map((places) => {
        const index = indexOf(sorted, places);
        return bet * each[places.length]![index]! + extra * royals[places.length]![index]!;
      });
      const out = new Array<number>(32);
      for (let keep = 0; keep < 32; keep++) {
        const thrown = 31 ^ keep;
        let total = 0;
        for (let t = thrown; ; t = (t - 1) & thrown) {
          total += (MASKS[t]!.length % 2 ? -1 : 1) * within[keep | t]!;
          if (t === 0) break;
        }
        // Back to the order the cards were given in.
        let mask = 0;
        for (const place of MASKS[keep]!) mask |= 1 << order[place]!;
        out[mask] = total / CHOOSE[47]![5 - MASKS[keep]!.length]!;
      }
      return out;
    },
  };
}

/** Hands that differ only in the names of their suits play alike: this is the same for all of them. */
export function suitKey(cards: readonly number[]): string {
  const suits = [0, 0, 0, 0];
  for (const card of cards) suits[(card / 13) | 0]! |= 1 << card % 13;
  return suits.sort((a, b) => b - a).join();
}

/** One hand of each kind, with how many deals it stands for. */
export function distinctHands(): { cards: number[]; key: string; weight: number }[] {
  const found = new Map<string, { cards: number[]; key: string; weight: number }>();
  everyHand((hand) => {
    const key = suitKey(hand);
    const held = found.get(key);
    if (held) held.weight++;
    else found.set(key, { cards: [...hand], key, weight: 1 });
  });
  return [...found.values()];
}
