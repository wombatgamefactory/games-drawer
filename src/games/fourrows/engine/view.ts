// What a side may know when it decides (D2, R11): the dice on the table and both sheets as they stand.
// Not the seed, so no throw to come, and not the other side's step 1 choice.
import type { Dice, FourRowsState, Seat } from './fourrows';
import { other } from './fourrows';
import type { Colour, Sheet } from './sheet';

export interface FourRowsView {
  step: 1 | 2;
  thrower: boolean;
  dice: Dice;
  closed: Colour[];
  mine: Sheet;
  theirs: Sheet;
  /** In step 2: whether something was crossed off in step 1. */
  crossed: boolean;
}

export function viewFor(state: FourRowsState, seat: Seat): FourRowsView {
  return structuredCopy({
    step: state.phase === 'colour' ? 2 : 1,
    thrower: state.turn === seat,
    dice: state.dice,
    closed: state.closed,
    mine: state.sheets[seat],
    theirs: state.sheets[other(seat)],
    crossed: state.threwAndCrossed,
  });
}

const structuredCopy = (view: FourRowsView): FourRowsView => JSON.parse(JSON.stringify(view)) as FourRowsView;
