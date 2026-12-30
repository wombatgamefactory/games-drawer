// What the computer may know when it decides (D2): the dice on the table and both cards. Not the seed, and
// so not any throw to come.
import type { Card } from './score';
import type { Seat, YachtState } from './yacht';

export interface YachtView {
  seat: Seat;
  dice: number[];
  kept: boolean[];
  throws: number;
  card: Card;
}

export function viewFor(state: YachtState, seat: Seat): YachtView {
  return { seat, dice: [...state.dice], kept: [...state.kept], throws: state.throws, card: [...state.cards[seat]] };
}
