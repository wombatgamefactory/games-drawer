// One side's sheet: four rows of eleven numbers, crosses, locks and misses (rules R1, R2, R7, R10). Pure.

export const COLOURS = ['red', 'yellow', 'green', 'blue'] as const;
export type Colour = (typeof COLOURS)[number];

export const COLOUR_NAMES: Record<Colour, string> = { red: 'Red', yellow: 'Yellow', green: 'Green', blue: 'Blue' };

export const MISS_COST = 5;
export const MAX_MISSES = 4;
/** Crosses a row needs before its last number may be taken (R7). */
export const TO_CLOSE = 5;

export interface Sheet {
  /** The numbers crossed in each row, in the order they were crossed: always left to right. */
  rows: Record<Colour, number[]>;
  /** Rows whose lock this side has. */
  locks: Colour[];
  misses: number;
}

export const emptySheet = (): Sheet => ({ rows: { red: [], yellow: [], green: [], blue: [] }, locks: [], misses: 0 });

/** R1: red and yellow run from 2 up to 12, green and blue from 12 down to 2. */
export const climbs = (colour: Colour): boolean => colour === 'red' || colour === 'yellow';

export const numbersOf = (colour: Colour): number[] => Array.from({ length: 11 }, (_, i) => (climbs(colour) ? 2 + i : 12 - i));

/** Where a number stands in its row, 0 at the left. */
export const placeOf = (colour: Colour, number: number): number => (climbs(colour) ? number - 2 : 12 - number);

export const lastNumber = (colour: Colour): number => (climbs(colour) ? 12 : 2);

/** The place of the last cross in a row, or -1. */
export function reachedIn(sheet: Sheet, colour: Colour): number {
  const last = sheet.rows[colour].at(-1);
  return last === undefined ? -1 : placeOf(colour, last);
}

/** Crosses in a row, the lock included (R7, R10). */
export const crossesIn = (sheet: Sheet, colour: Colour): number => sheet.rows[colour].length + (sheet.locks.includes(colour) ? 1 : 0);

/** R10: 1, 3, 6, 10 and so on. */
export const pointsFor = (crosses: number): number => (crosses * (crosses + 1)) / 2;

export const rowPoints = (sheet: Sheet, colour: Colour): number => pointsFor(crossesIn(sheet, colour));

export const scoreOfSheet = (sheet: Sheet): number => COLOURS.reduce((total, colour) => total + rowPoints(sheet, colour), 0) - MISS_COST * sheet.misses;

/** Why this number can't be crossed off, or null if it can. */
export function whyNot(sheet: Sheet, closed: readonly Colour[], colour: Colour, number: number): string | null {
  const name = COLOUR_NAMES[colour];
  if (sheet.rows[colour].includes(number)) return `${name} ${number} is already crossed off.`;
  if (closed.includes(colour)) return `${name} is closed.`;
  const place = placeOf(colour, number);
  if (place <= reachedIn(sheet, colour)) return `${name} ${number} has been passed: you can only move to the right.`;
  if (number === lastNumber(colour) && sheet.rows[colour].length < TO_CLOSE) {
    return `You need ${TO_CLOSE} crosses in ${name} before you can take its ${number}.`;
  }
  return null;
}

export const canCross = (sheet: Sheet, closed: readonly Colour[], colour: Colour, number: number): boolean => whyNot(sheet, closed, colour, number) === null;

/** A new sheet with the number crossed; taking the last number takes the lock too (R7). */
export function crossed(sheet: Sheet, colour: Colour, number: number): Sheet {
  return {
    rows: { ...sheet.rows, [colour]: [...sheet.rows[colour], number] },
    locks: number === lastNumber(colour) ? [...sheet.locks, colour] : sheet.locks,
    misses: sheet.misses,
  };
}
