// What the dice are worth (rules Y1 to Y7). Pure.

export const BOXES = ['ones', 'twos', 'threes', 'fours', 'fives', 'sixes', 'three', 'four', 'full', 'small', 'large', 'yacht', 'chance'] as const;
export type Box = (typeof BOXES)[number];

export const BOX_NAMES: Record<Box, string> = {
  ones: 'Ones',
  twos: 'Twos',
  threes: 'Threes',
  fours: 'Fours',
  fives: 'Fives',
  sixes: 'Sixes',
  three: 'Three of a kind',
  four: 'Four of a kind',
  full: 'Full house',
  small: 'Small straight',
  large: 'Large straight',
  yacht: 'Yacht',
  chance: 'Chance',
};

export const YACHT = 11;
export const UPPER_TARGET = 63;
export const UPPER_BONUS = 35;
export const YACHT_BONUS = 100;

/** One side's thirteen boxes, in the order of BOXES. Null is empty. */
export type Card = (number | null)[];

export const emptyCard = (): Card => BOXES.map(() => null);

const countsOf = (dice: readonly number[]): number[] => {
  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (const die of dice) counts[die]! += 1;
  return counts;
};

export const allSame = (dice: readonly number[]): boolean => dice.length === 5 && dice.every((die) => die === dice[0]);

/** The plain worth of the dice in a box (Y4, Y5). `joker` is the free use of a second Yacht (Y6.3). */
export function worth(box: number, dice: readonly number[], joker = false): number {
  const counts = countsOf(dice);
  const sum = dice.reduce((total, die) => total + die, 0);
  if (box < 6) return counts[box + 1]! * (box + 1);
  const most = Math.max(...counts);
  const run = (from: number, length: number): boolean => counts.slice(from, from + length).every((n) => n > 0);
  switch (BOXES[box]) {
    case 'three':
      return most >= 3 ? sum : 0;
    case 'four':
      return most >= 4 ? sum : 0;
    case 'full':
      return joker || (counts.includes(3) && counts.includes(2)) ? 25 : 0;
    case 'small':
      return joker || run(1, 4) || run(2, 4) || run(3, 4) ? 30 : 0;
    case 'large':
      return joker || run(1, 5) || run(2, 5) ? 40 : 0;
    case 'yacht':
      return most === 5 ? 50 : 0;
    default:
      return sum;
  }
}

/** Five the same with the Yacht box already filled (Y6). */
export const isAnotherYacht = (card: Card, dice: readonly number[]): boolean => allSame(dice) && card[YACHT] !== null;

/** Every box these dice may go in now, with what each would score (Y3, Y6). Keys are box numbers. */
export function openScores(card: Card, dice: readonly number[]): { box: number; points: number }[] {
  const empty = BOXES.map((_, box) => box).filter((box) => card[box] === null);
  if (!isAnotherYacht(card, dice)) return empty.map((box) => ({ box, points: worth(box, dice) }));
  // Y6.2: the upper box for that number must be filled, if it is empty.
  const own = dice[0]! - 1;
  if (card[own] === null) return [{ box: own, points: worth(own, dice) }];
  // Y6.3: any empty lower box, the three patterns scoring in full.
  const lower = empty.filter((box) => box >= 6);
  if (lower.length > 0) return lower.map((box) => ({ box, points: worth(box, dice, true) }));
  // Y6.4: any empty upper box, with nought.
  return empty.map((box) => ({ box, points: 0 }));
}

/** Y6.1: the extra 100 that comes with a second Yacht when the Yacht box holds 50. */
export const bonusFor = (card: Card, dice: readonly number[]): boolean => isAnotherYacht(card, dice) && card[YACHT] === 50;

export const upperTotal = (card: Card): number => card.slice(0, 6).reduce<number>((total, points) => total + (points ?? 0), 0);
export const upperBonus = (card: Card): number => (upperTotal(card) >= UPPER_TARGET ? UPPER_BONUS : 0);

/** The whole card: boxes, the upper bonus and any extra Yachts. */
export const totalOf = (card: Card, extras: number): number =>
  card.reduce<number>((total, points) => total + (points ?? 0), 0) + upperBonus(card) + extras * YACHT_BONUS;

export const isFull = (card: Card): boolean => card.every((points) => points !== null);
