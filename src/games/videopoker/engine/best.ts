// The best cards to hold (V9), worked out exactly: every one of the 32 ways of holding is tried against every
// draw that could follow from the 47 cards not seen. That is 2,598,960 hands in all, so it is written for
// speed: nothing is allocated in the loops.
import { standardDeck } from '../../../engine/cards';
import type { CardId } from '../../../engine/cards';
import { evaluate, HANDS, isHigh, NOTHING, pays, rankIndex, ROYAL_BITS, STRAIGHT_BITS, suitIndex } from './hands';
import type { HandRank } from './hands';

/** How many draws there are when this many cards are wanted: 47 choose k. */
const DRAWS = [1, 47, 1081, 16215, 178365, 1533939];

const STRAIGHTS = new Uint8Array(1 << 13);
for (const bits of STRAIGHT_BITS) STRAIGHTS[bits] = bits === ROYAL_BITS ? 2 : 1;

const restRank = new Int8Array(47);
const restSuit = new Int8Array(47);
const counts = new Int8Array(13);
const found = new Float64Array(HANDS.length);

/** Adds every way of finishing the hand with `need` more cards to `found`. */
function fill(from: number, need: number, pairs: number, highPairs: number, bits: number, suits: number): void {
  for (let i = from; i <= 47 - need; i++) {
    const rank = restRank[i]!;
    const before = counts[rank]!;
    const nowPairs = pairs + before;
    const nowHigh = before === 1 && isHigh(rank) ? highPairs + 1 : highPairs;
    const nowBits = bits | (1 << rank);
    // One bit for each suit seen, so a flush leaves a single bit.
    const nowSuits = suits | restSuit[i]!;
    if (need > 1) {
      counts[rank] = before + 1;
      fill(i + 1, need - 1, nowPairs, nowHigh, nowBits, nowSuits);
      counts[rank] = before;
    } else if (nowPairs === 0) {
      const straight = STRAIGHTS[nowBits]!;
      const flush = (nowSuits & (nowSuits - 1)) === 0;
      found[flush ? (straight === 2 ? 0 : straight === 1 ? 1 : 4) : straight ? 5 : 9]!++;
    } else {
      found[nowPairs === 1 ? (nowHigh === 1 ? 8 : 9) : nowPairs === 2 ? 7 : nowPairs === 3 ? 6 : nowPairs === 4 ? 3 : 2]!++;
    }
  }
}

export interface HoldValue {
  /** Places held, 0 to 4. */
  held: number[];
  /** Coins this wins on average. */
  value: number;
  /** How many of the possible draws end as each hand, in the order of HANDS. */
  chances: number[];
}

/** All 32 ways of holding, each with its exact average return for this many coins. */
export function holdValues(cards: readonly CardId[], bet: number): HoldValue[] {
  const rest = standardDeck().filter((card) => !cards.includes(card));
  rest.forEach((card, i) => {
    restRank[i] = rankIndex(card);
    restSuit[i] = 1 << suitIndex(card);
  });
  const prize = HANDS.map((_, rank) => pays(rank, bet));

  return Array.from({ length: 32 }, (_, mask) => {
    const held = [0, 1, 2, 3, 4].filter((i) => mask & (1 << i));
    counts.fill(0);
    found.fill(0);
    let pairs = 0;
    let highPairs = 0;
    let bits = 0;
    let suits = 0;
    for (const i of held) {
      const rank = rankIndex(cards[i]!);
      pairs += counts[rank]!;
      if (counts[rank] === 1 && isHigh(rank)) highPairs++;
      counts[rank]!++;
      bits |= 1 << rank;
      suits |= 1 << suitIndex(cards[i]!);
    }
    const need = 5 - held.length;
    if (need === 0) found[evaluate(cards)] = 1;
    else fill(0, need, pairs, highPairs, bits, suits);
    let total = 0;
    for (let rank = 0; rank < HANDS.length; rank++) total += found[rank]! * prize[rank]!;
    return { held, value: total / DRAWS[need]!, chances: [...found] };
  });
}

export interface Advice {
  held: number[];
  value: number;
  /** The line of the odds table this is going for, or nothing. */
  aim: HandRank;
  /** What to hold and why, in a few words. */
  text: string;
}

export function bestHold(cards: readonly CardId[], bet: number): Advice {
  let best: HoldValue | null = null;
  for (const hold of holdValues(cards, bet)) {
    // Of two that pay the same, keep more: "Keep all five" reads better than throwing a spare card.
    if (!best || hold.value > best.value + 1e-9 || (hold.value > best.value - 1e-9 && hold.held.length > best.held.length)) best = hold;
  }
  return describe(cards, best!);
}

// ---------- the words ----------

const NAMES = ['Ace', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Jack', 'Queen', 'King'];
const many = (rank: number): string => `${NAMES[rank]}s`.replace('Sixs', 'Sixes');

const HAVE: Partial<Record<(typeof HANDS)[number], string>> = {
  royal: 'a royal flush',
  straightFlush: 'a straight flush',
  fourOfAKind: 'four of a kind',
  fullHouse: 'a full house',
  flush: 'a flush',
  straight: 'a straight',
  threeOfAKind: 'three of a kind',
  twoPairs: 'two pairs',
};

function describe(cards: readonly CardId[], hold: HoldValue): Advice {
  const { held, value } = hold;
  const kept = held.map((i) => cards[i]!);
  const ranks = kept.map(rankIndex);
  const dealt = evaluate(cards);
  const made = (text: string, aim: HandRank): Advice => ({ held, value, aim, text });
  const count = held.length;
  const oneSuit = new Set(kept.map(suitIndex)).size === 1;
  const same = new Set(ranks).size === 1;
  const paired = ranks.filter((rank, i) => ranks.indexOf(rank) !== i);

  if (count === 0) return made('Hold nothing: five new cards give you the best chance.', NOTHING);
  if (count === 5) return made(`Keep all five: you have ${HAVE[HANDS[dealt]!] ?? 'a paying hand'}.`, dealt);

  // Pairs and better already in the cards kept.
  if (paired.length === 2 && new Set(paired).size === 2) return made('Hold both pairs: they pay now, and could make a full house.', 7);
  if (count === 4 && same) return made(`Hold the four ${many(ranks[0]!)}: four of a kind.`, 2);
  if (count === 3 && same) return made(`Hold the three ${many(ranks[0]!)}: they pay now, and could make more.`, 6);
  if (count === 2 && same) {
    return isHigh(ranks[0]!)
      ? made(`Hold the pair of ${many(ranks[0]!)}: it already pays.`, 8)
      : made(`Hold the pair of ${many(ranks[0]!)}: it could become three of a kind.`, 6);
  }

  const bits = ranks.reduce((all, rank) => all | (1 << rank), 0);
  const royal = oneSuit && (bits & ~ROYAL_BITS) === 0;
  const fits = STRAIGHT_BITS.filter((run) => (bits & ~run) === 0).length;
  const spare = dealt < NOTHING ? `, worth more than the ${dealt === 8 ? 'pair' : HANDS[dealt] === 'flush' ? 'flush' : HANDS[dealt] === 'straight' ? 'straight' : 'hand'} you have` : '';
  if (count === 4) {
    if (royal) return made(`Hold these four: one card short of a royal flush${spare}.`, 0);
    if (oneSuit && fits > 0) return made(`Hold these four: one card short of a straight flush${spare}.`, 1);
    if (oneSuit) return made('Hold four of one suit: one more makes a flush.', 4);
    if (fits > 0) return made(fits > 1 ? 'Hold four in a row: a card at either end makes a straight.' : 'Hold these four: one more card makes a straight.', 5);
    return made('Hold these four high cards: a pair of any of them pays.', 8);
  }
  if (royal && count === 3) return made(`Hold these three: a chance of a royal flush${spare}.`, 0);
  if (royal && count === 2) return made('Hold these two high cards of one suit: they could go a long way.', 8);
  if (oneSuit && fits > 0 && count === 3) return made('Hold these three: they could make a straight flush.', 1);
  if (oneSuit && count === 3) return made('Hold these three of one suit: they could make a flush.', 4);
  if (ranks.every(isHigh)) {
    if (count === 1) return made(`Hold the ${NAMES[ranks[0]!]}: another one makes a paying pair.`, 8);
    return made(`Hold these high cards: a pair of any of them pays.`, 8);
  }
  if (fits > 0 && !oneSuit) return made('Hold these: they could make a straight.', 5);
  return made('Hold these: they give you the best chance.', NOTHING);
}
