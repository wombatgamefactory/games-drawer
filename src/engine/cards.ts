// The card model shared by every card game. A card is two characters, rank then suit ("TS" is the
// ten of spades), as rule G1 sets out. Where a game has two copies of a card, its id carries a
// suffix ("KS-2"); everything here reads only the first two characters.

export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K'] as const;
export const SUITS = ['S', 'H', 'D', 'C'] as const;
export type Rank = (typeof RANKS)[number];
export type Suit = (typeof SUITS)[number];
/** "7H", or "7H-2" for a second copy. */
export type CardId = string;

export const rankOf = (card: CardId): Rank => card[0] as Rank;
export const suitOf = (card: CardId): Suit => card[1] as Suit;
/** Ace 1 up to King 13. */
export const valueOf = (card: CardId): number => RANKS.indexOf(rankOf(card)) + 1;
export const isRed = (card: CardId): boolean => suitOf(card) === 'H' || suitOf(card) === 'D';
export const oppositeColours = (a: CardId, b: CardId): boolean => isRed(a) !== isRed(b);

/** 52 cards in a fixed order: spades, hearts, diamonds, clubs, each Ace to King. */
export function standardDeck(): CardId[] {
  return SUITS.flatMap((suit) => RANKS.map((rank) => `${rank}${suit}`));
}

const RANK_WORDS: Record<Rank, string> = {
  A: 'Ace', '2': 'Two', '3': 'Three', '4': 'Four', '5': 'Five', '6': 'Six', '7': 'Seven',
  '8': 'Eight', '9': 'Nine', T: 'Ten', J: 'Jack', Q: 'Queen', K: 'King',
};
const SUIT_WORDS: Record<Suit, string> = { S: 'Spades', H: 'Hearts', D: 'Diamonds', C: 'Clubs' };

export const rankWord = (rank: Rank): string => RANK_WORDS[rank];
export const suitWord = (suit: Suit): string => SUIT_WORDS[suit];
/** "Seven of Hearts" */
export const cardWords = (card: CardId): string => `${RANK_WORDS[rankOf(card)]} of ${SUIT_WORDS[suitOf(card)]}`;
/** "red Seven" */
export const colourWords = (card: CardId): string => `${isRed(card) ? 'red' : 'black'} ${RANK_WORDS[rankOf(card)]}`;
/** "an Ace", "a Seven", "an Eight" */
export const withArticle = (words: string): string => `${/^[AE]/i.test(words) ? 'an' : 'a'} ${words}`;
/** The rank above, as a word, or null for a King. */
export function rankAbove(card: CardId): Rank | null {
  return RANKS[valueOf(card)] ?? null;
}
