// Euchre's cards: the 24-card pack (E1), bowers (E2 to E4), who beats whom (E21) and what may be played (E20).
import { rankOf, suitOf } from '../../../engine/cards';
import type { CardId, Suit } from '../../../engine/cards';

export const SUIT_ORDER: readonly Suit[] = ['S', 'H', 'C', 'D'];
export const RANK_ORDER = ['9', 'T', 'J', 'Q', 'K', 'A'] as const;

/** E1: 9 to Ace of each suit, no Joker. */
export const euchreDeck = (): CardId[] => SUIT_ORDER.flatMap((suit) => RANK_ORDER.map((rank) => `${rank}${suit}`));

const PARTNER_SUIT: Record<Suit, Suit> = { S: 'C', C: 'S', H: 'D', D: 'H' };
/** The other suit of the same colour. */
export const sameColour = (suit: Suit): Suit => PARTNER_SUIT[suit];

export const isRightBower = (card: CardId, trumps: Suit): boolean => rankOf(card) === 'J' && suitOf(card) === trumps;
export const isLeftBower = (card: CardId, trumps: Suit): boolean => rankOf(card) === 'J' && suitOf(card) === sameColour(trumps);

/** E4: the left bower belongs to the trump suit in every respect. */
export function effectiveSuit(card: CardId, trumps: Suit | null): Suit {
  return trumps && isLeftBower(card, trumps) ? trumps : suitOf(card);
}

const PLAIN: Record<string, number> = { '9': 1, T: 2, J: 3, Q: 4, K: 5, A: 6 };

/** E2 and E3: strength within the card's (effective) suit. Trumps: right 8, left 7, then A K Q 10 9. */
export function strengthInSuit(card: CardId, trumps: Suit | null): number {
  if (trumps && isRightBower(card, trumps)) return 8;
  if (trumps && isLeftBower(card, trumps)) return 7;
  return PLAIN[rankOf(card)]!;
}

/** E21: trumps beat everything, then the suit led; anything else is worth nothing. */
export function power(card: CardId, trumps: Suit, led: Suit): number {
  const suit = effectiveSuit(card, trumps);
  if (suit === trumps) return 100 + strengthInSuit(card, trumps);
  return suit === led ? strengthInSuit(card, trumps) : 0;
}

/** E20: follow the suit led if able, otherwise anything. */
export function legalCards(hand: readonly CardId[], led: CardId | undefined, trumps: Suit): CardId[] {
  if (!led) return [...hand];
  const suit = effectiveSuit(led, trumps);
  const following = hand.filter((card) => effectiveSuit(card, trumps) === suit);
  return following.length > 0 ? following : [...hand];
}

/** The play that is winning so far. */
export function winningPlay<P extends { card: CardId }>(trick: readonly P[], trumps: Suit): P {
  const led = effectiveSuit(trick[0]!.card, trumps);
  return trick.reduce((best, play) => (power(play.card, trumps, led) > power(best.card, trumps, led) ? play : best));
}

/** Trumps first (bowers together), then the other suits in alternating colours, high to low. */
export function sortHand(cards: readonly CardId[], trumps: Suit | null): CardId[] {
  const start = trumps ? SUIT_ORDER.indexOf(trumps) : 0;
  const place = (card: CardId): number => ((SUIT_ORDER.indexOf(effectiveSuit(card, trumps)) - start + 4) % 4) * 10 - strengthInSuit(card, trumps);
  return [...cards].sort((a, b) => place(a) - place(b));
}
