// The Spider position, and the small questions about it that the rules and the hints both ask.
import { suitOf, valueOf } from '../../../engine/cards';
import type { CardId } from '../../../engine/cards';

export const COLUMNS = 10;
export const DEALS = 5;
export const EVERY_SUIT = 8;

export interface Column {
  /** Face-down cards, bottom first. */
  down: CardId[];
  /** Face-up cards, bottom first. */
  up: CardId[];
}

export interface SpiderState {
  suits: 1 | 2 | 4;
  /** Moves made (G6), for the score. */
  moves: number;
  /** Top card last. */
  stock: CardId[];
  /** Completed suits in the order they were finished, each from Ace to King. */
  done: CardId[][];
  columns: Column[];
}

export const isEmpty = (c: Column): boolean => c.up.length === 0 && c.down.length === 0;

/** `over` follows `under` in the same suit, so the two move as one. */
export const sameSuitJoin = (under: CardId, over: CardId): boolean => suitOf(under) === suitOf(over) && valueOf(under) === valueOf(over) + 1;

/** S5: do the face-up cards from `position` to the end make one run? */
export function isRunFrom(column: Column, position: number): boolean {
  if (position < 0 || position >= column.up.length) return false;
  for (let i = position + 1; i < column.up.length; i++) {
    if (!sameSuitJoin(column.up[i - 1]!, column.up[i]!)) return false;
  }
  return true;
}

/** S8: the column ends in a run from King down to Ace. */
export function completeAt(column: Column): boolean {
  const first = column.up.length - 13;
  return first >= 0 && valueOf(column.up[first]!) === 13 && isRunFrom(column, first);
}

/** How many cards in this column sit on the next one up in their own suit. */
export function joins(column: Column): number {
  let count = 0;
  for (let i = 1; i < column.up.length; i++) if (sameSuitJoin(column.up[i - 1]!, column.up[i]!)) count++;
  return count;
}

export const cardsInColumns = (s: SpiderState): number => s.columns.reduce((sum, c) => sum + c.down.length + c.up.length, 0);

/** S10 and S11: no empty column, unless there are too few cards to fill them all. */
export function canDeal(s: SpiderState): boolean {
  return s.stock.length > 0 && (s.columns.every((c) => !isEmpty(c)) || cardsInColumns(s) < COLUMNS);
}
