// The computer at Four Rows, and the Hint. Pure.
//
// Hard values a sheet as the points it has, plus what each row can still expect to grow by (more for a row
// with many crosses and plenty of likely numbers still ahead), less the misses. It takes the choice that
// raises that value most, looking through both steps when it is the thrower. The figures were tuned by
// playing thousands of games.
import type { Move } from '../../../engine/engine';
import type { Rng } from '../../../engine/rng';
import { colourOptions, whiteOptions, whiteSum } from './fourrows';
import type { FourRowsView } from './view';
import {
  COLOUR_NAMES, COLOURS, crossed, crossesIn, lastNumber, MAX_MISSES, MISS_COST, placeOf, pointsFor, reachedIn, scoreOfSheet, TO_CLOSE,
} from './sheet';
import type { Colour, Sheet } from './sheet';

export type Level = 'easy' | 'medium' | 'hard';

export interface Weights {
  /** Crosses an untouched row may expect to gain. */
  grow: number;
  /** How steeply that falls as the likely numbers are passed. */
  steep: number;
  /** Extra for each cross a row already has: a started row is likelier to be fed. */
  feed: number;
  /** What a miss is reckoned to cost, early and late. */
  miss: number;
  /** A choice must raise the sheet's value by more than this to be worth taking. */
  least: number;
}

export const WEIGHTS: Weights = { grow: 4, steep: 0.9, feed: 0, miss: 6, least: 0 };

/** Chance in 36 of two dice making each sum. */
const WAYS = [0, 0, 1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1];

function rowValue(sheet: Sheet, colour: Colour, closed: boolean, weights: Weights): number {
  const crosses = crossesIn(sheet, colour);
  const have = pointsFor(crosses);
  if (closed || sheet.locks.includes(colour)) return have;
  let ahead = 0;
  for (let place = reachedIn(sheet, colour) + 1; place <= 10; place++) {
    // The sums read the same from either end, and so do their chances.
    ahead += WAYS[place + 2]!;
  }
  const more = Math.min(11 - reachedIn(sheet, colour), (weights.grow + weights.feed * crosses) * (ahead / 36) ** weights.steep);
  return have + more * crosses + (more * (more + 1)) / 2;
}

export function sheetValue(sheet: Sheet, closed: readonly Colour[], weights: Weights = WEIGHTS): number {
  const rows = COLOURS.reduce((total, colour) => total + rowValue(sheet, colour, closed.includes(colour), weights), 0);
  return rows - weights.miss * sheet.misses;
}

export interface Take {
  colour: Colour;
  number: number;
}

export interface Line {
  /** What is chosen in this step, or null to leave it. */
  take: Take | null;
  value: number;
  /** The game ends with this choice, and who is ahead. */
  ends: 'won' | 'lost' | null;
}

const closedBy = (closed: readonly Colour[], take: Take | null): Colour[] =>
  take && take.number === lastNumber(take.colour) && !closed.includes(take.colour) ? [...closed, take.colour] : [...closed];

/** The worth of where a sheet ends up, decisively so if the game ends there. */
function judged(view: FourRowsView, sheet: Sheet, closed: readonly Colour[], weights: Weights): { value: number; ends: Line['ends'] } {
  if (closed.length >= 2 || sheet.misses >= MAX_MISSES) {
    const margin = scoreOfSheet(sheet) - scoreOfSheet(view.theirs);
    // Rule D4 gives a tie to the player, who is the other side when the computer is judging; the hint is near enough.
    return { value: (margin > 0 ? 1000 : -1000) + margin, ends: margin > 0 ? 'won' : 'lost' };
  }
  return { value: sheetValue(sheet, closed, weights), ends: null };
}

function step2Options(view: FourRowsView, sheet: Sheet, closed: readonly Colour[]): Take[] {
  return colourOptions(sheet, closed, view.dice).map(({ colour, number }) => ({ colour, number }));
}

const missed = (sheet: Sheet): Sheet => ({ ...sheet, misses: sheet.misses + 1 });

/** Every choice open in this step with what it leads to, the best first. */
export function lines(view: FourRowsView, weights: Weights = WEIGHTS): Line[] {
  const { mine, closed } = view;
  let found: Line[];
  if (view.step === 2) {
    found = [null, ...step2Options(view, mine, closed)].map((take) => {
      const sheet = take ? crossed(mine, take.colour, take.number) : view.crossed ? mine : missed(mine);
      return { take, ...judged(view, sheet, closedBy(closed, take), weights) };
    });
  } else {
    const sum = whiteSum(view.dice);
    const takes = [null, ...whiteOptions(mine, closed, view.dice).map((colour): Take => ({ colour, number: sum }))];
    found = takes.map((take) => {
      const sheet = take ? crossed(mine, take.colour, take.number) : mine;
      const shut = closedBy(closed, take);
      if (!view.thrower || shut.length >= 2) return { take, ...judged(view, sheet, shut, weights) };
      // The thrower has step 2 to come, with the same dice on the table.
      const after = [null, ...step2Options(view, sheet, shut)].map((second) => {
        const end = second ? crossed(sheet, second.colour, second.number) : take ? sheet : missed(sheet);
        return judged(view, end, closedBy(shut, second), weights);
      });
      const best = after.reduce((a, b) => (b.value > a.value ? b : a));
      return { take, value: best.value, ends: best.ends };
    });
  }
  // Leaving it is preferred unless a choice is better by more than `least`.
  const rank = (line: Line) => line.value + (line.take === null ? weights.least : 0);
  return found.sort((a, b) => rank(b) - rank(a));
}

/** Numbers in the row given up by taking this one. */
export const skippedBy = (sheet: Sheet, take: Take): number => placeOf(take.colour, take.number) - reachedIn(sheet, take.colour) - 1;

function plainTakes(view: FourRowsView): Take[] {
  if (view.step === 2) return step2Options(view, view.mine, view.closed);
  return whiteOptions(view.mine, view.closed, view.dice).map((colour) => ({ colour, number: whiteSum(view.dice) }));
}

/** Would missing this step? */
const mustTake = (view: FourRowsView): boolean => view.step === 2 && !view.crossed;

/** Plausible but careless: any small gap will do, and sometimes it doesn't bother. */
function easy(view: FourRowsView, rng: Rng): Take | null {
  const takes = plainTakes(view).filter((take) => skippedBy(view.mine, take) <= (mustTake(view) ? 5 : 2));
  if (takes.length === 0 || (!mustTake(view) && rng.next() < 0.15)) return null;
  return rng.pick(takes);
}

/** Sensible: takes what gives up least, goes further when a miss looms, and always closes a row. */
function medium(view: FourRowsView): Take | null {
  const takes = plainTakes(view);
  const closing = takes.find((take) => take.number === lastNumber(take.colour));
  if (closing) return closing;
  const cost = (take: Take) => skippedBy(view.mine, take) * 10 - view.mine.rows[take.colour].length;
  const best = [...takes].sort((a, b) => cost(a) - cost(b))[0];
  if (!best) return null;
  const long = view.mine.rows[best.colour].length >= TO_CLOSE - 2;
  const allowed = mustTake(view) ? 3 : long ? 2 : 1;
  return skippedBy(view.mine, best) <= allowed ? best : null;
}

export function decide(view: FourRowsView, level: Level, rng: Rng, weights: Weights = WEIGHTS): Take | null {
  if (level === 'easy') return easy(view, rng);
  if (level === 'medium') return medium(view);
  return lines(view, weights)[0]!.take;
}

/** The computer's move in step 1 (`o:`) or step 2 (`c:`). */
export function chooseMove(view: FourRowsView, level: Level, rng: Rng, weights: Weights = WEIGHTS): Move {
  const take = decide(view, level, rng, weights);
  if (view.step === 1) return take ? `o:${take.colour}` : 'o:pass';
  return take ? `c:${take.colour}:${take.number}` : 'c:pass';
}

export interface Hint {
  take: Take | null;
  text: string;
}

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const numbers = (n: number): string => `${WORDS[n] ?? n} ${n === 1 ? 'number' : 'numbers'}`;

/** R13: what the Hard player would do, and why in a few words. */
export function hintFor(view: FourRowsView): Hint {
  const all = lines(view);
  const [best] = all;
  const take = best!.take;
  if (take) {
    const what = `Cross off ${COLOUR_NAMES[take.colour]} ${take.number}`;
    const skipped = skippedBy(view.mine, take);
    let why: string;
    if (best!.ends === 'won') why = 'it ends the game while you’re ahead';
    else if (take.number === lastNumber(take.colour)) why = 'it closes the row and wins you the lock';
    else if (skipped === 0) why = 'it gives up nothing';
    else if (mustTake(view) && skipped > 1) why = `it gives up ${numbers(skipped)}, but saves a miss`;
    else why = `it gives up only ${numbers(skipped)}`;
    return { take, text: `${what}: ${why}.` };
  }
  const takes = plainTakes(view);
  if (takes.length === 0) return { take, text: 'Leave it: there is nothing you can cross off.' };
  const least = Math.min(...takes.map((t) => skippedBy(view.mine, t)));
  let why: string;
  if (all.some((line) => line.take && line.ends === 'lost')) why = 'ending the game now would lose it';
  else if (mustTake(view)) why = `even a miss, at ${MISS_COST} points, is better than giving up so much`;
  else if (view.thrower && view.step === 1) why = 'there is something better to take with a coloured die';
  else why = least === 0 ? 'you can do better with that row later' : `it would give up ${numbers(least)} or more`;
  return { take, text: `Leave it: ${why}.` };
}
