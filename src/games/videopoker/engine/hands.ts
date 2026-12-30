// What a five-card hand is and what it pays: the full-pay "9/6" Jacks or Better table (rules V5, V6).
import { rankOf, suitOf, SUITS, valueOf } from '../../../engine/cards';
import type { CardId } from '../../../engine/cards';

/** Best first. A hand is scored as the first of these it fits, and only that one. */
export const HANDS = ['royal', 'straightFlush', 'fourOfAKind', 'fullHouse', 'flush', 'straight', 'threeOfAKind', 'twoPairs', 'jacksOrBetter', 'nothing'] as const;
export type HandKind = (typeof HANDS)[number];
/** Position in `HANDS`: lower is better. */
export type HandRank = number;
export const NOTHING: HandRank = 9;

export const HAND_NAMES: Record<HandKind, string> = {
  royal: 'Royal flush',
  straightFlush: 'Straight flush',
  fourOfAKind: 'Four of a kind',
  fullHouse: 'Full house',
  flush: 'Flush',
  straight: 'Straight',
  threeOfAKind: 'Three of a kind',
  twoPairs: 'Two pairs',
  jacksOrBetter: 'Jacks or better',
  nothing: 'No pay',
};

export const MAX_BET = 5;
/** Coins paid for each coin played. */
const PER_COIN = [250, 50, 25, 9, 6, 4, 3, 2, 1, 0];
/** V5: a royal flush with five coins pays 800 for each. */
const ROYAL_WITH_FIVE = 4000;

export function pays(rank: HandRank, bet: number): number {
  return rank === 0 && bet === MAX_BET ? ROYAL_WITH_FIVE : PER_COIN[rank]! * bet;
}

/** Ace 0, Two 1 ... King 12. */
export const rankIndex = (card: CardId): number => valueOf(card) - 1;
export const suitIndex = (card: CardId): number => SUITS.indexOf(suitOf(card));
/** Jacks, Queens, Kings and Aces: a pair of these pays. */
export const isHigh = (rank: number): boolean => rank === 0 || rank >= 10;

const bit = (rank: number): number => 1 << rank;
export const ROYAL_BITS = bit(0) | bit(9) | bit(10) | bit(11) | bit(12);
/** Every set of five ranks in a row, as bits. The Ace is low or high, never in the middle (V6). */
export const STRAIGHT_BITS: readonly number[] = [...Array.from({ length: 9 }, (_, low) => 0b11111 << low), ROYAL_BITS];

export function evaluate(cards: readonly CardId[]): HandRank {
  const counts = new Array<number>(13).fill(0);
  let bits = 0;
  let pairs = 0;
  let highPairs = 0;
  let flush = true;
  for (const card of cards) {
    const rank = rankIndex(card);
    const before = counts[rank]!;
    pairs += before;
    if (before === 1 && isHigh(rank)) highPairs++;
    counts[rank] = before + 1;
    bits |= bit(rank);
    if (suitOf(card) !== suitOf(cards[0]!)) flush = false;
  }
  if (pairs === 0) {
    const straight = STRAIGHT_BITS.includes(bits);
    if (flush) return bits === ROYAL_BITS ? 0 : straight ? 1 : 4;
    return straight ? 5 : NOTHING;
  }
  // Pairs counted card by card: one pair 1, two pairs 2, three 3, full house 4, four 6.
  if (pairs === 1) return highPairs === 1 ? 8 : NOTHING;
  return pairs === 2 ? 7 : pairs === 3 ? 6 : pairs === 4 ? 3 : 2;
}

/** The cards that make the paying hand, so that only they are marked. Empty if nothing pays. */
export function payingCards(cards: readonly CardId[]): CardId[] {
  const rank = evaluate(cards);
  if (rank === NOTHING) return [];
  const kind = HANDS[rank]!;
  if (kind === 'royal' || kind === 'straightFlush' || kind === 'flush' || kind === 'straight' || kind === 'fullHouse') return [...cards];
  const counts = new Map<string, number>();
  for (const card of cards) counts.set(rankOf(card), (counts.get(rankOf(card)) ?? 0) + 1);
  return cards.filter((card) => counts.get(rankOf(card))! > 1);
}
