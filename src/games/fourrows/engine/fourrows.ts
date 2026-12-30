// Four Rows against one computer player (the dice rules, section 2). Pure.
//
// Moves:
//   first:player, first:computer   who throws first (D3), only before anything else
//   throw                          the thrower throws every die still in the game (R3)
//   p:red ... p:blue, p:pass       step 1, the player: the white sum in that row, or leave it (R4)
//   o:red ... o:blue, o:pass       step 1, the computer
//   c:red:9 ..., c:pass            step 2, the thrower only: that number in that row, or leave it (R5)
// The two step 1 moves are made in either order; neither is acted on until both are in (R8, R11).
import type { Applied, Engine, GameOptions, Move } from '../../../engine/engine';
import { rngFor } from '../../../engine/rng';
import {
  canCross, COLOUR_NAMES, COLOURS, crossed, emptySheet, lastNumber, MAX_MISSES, scoreOfSheet, whyNot,
} from './sheet';
import type { Colour, Sheet } from './sheet';

export type Seat = 'player' | 'computer';
export const SEATS: readonly Seat[] = ['player', 'computer'];
export const other = (seat: Seat): Seat => (seat === 'player' ? 'computer' : 'player');

/** 0 for a die not thrown yet, or gone with its closed row. */
export interface Dice {
  white: [number, number];
  red: number;
  yellow: number;
  green: number;
  blue: number;
}

export type Choice = Colour | 'pass';

/** What happened, for the table to tell. */
export type Happening =
  | { kind: 'cross'; seat: Seat; step: 1 | 2; colour: Colour; number: number }
  /** A step left, `stuck` when there was nothing to cross off (R12). */
  | { kind: 'pass'; seat: Seat; step: 1 | 2; stuck: boolean }
  | { kind: 'miss'; seat: Seat }
  | { kind: 'close'; colour: Colour };

export interface FourRowsState {
  seed: number;
  phase: 'throw' | 'white' | 'colour' | 'over';
  /** The thrower. */
  turn: Seat;
  opened: boolean;
  /** Throws made in the whole game: D2. */
  throwNo: number;
  dice: Dice;
  sheets: Record<Seat, Sheet>;
  closed: Colour[];
  /** Step 1 choices made and not yet acted on. */
  pending: Partial<Record<Seat, Choice>>;
  /** Whether the thrower crossed anything off in step 1 (R6). */
  threwAndCrossed: boolean;
  /** This throw's happenings, and the one before's. */
  events: Happening[];
  earlier: Happening[];
}

const noDice = (): Dice => ({ white: [0, 0], red: 0, yellow: 0, green: 0, blue: 0 });

/** D2: a throw is fixed by the game's seed and its number. A closed row's die has left the game (R7). */
export function thrownDice(seed: number, throwNo: number, closed: readonly Colour[]): Dice {
  const rng = rngFor(seed, 'throw', throwNo);
  const die = () => rng.int(6) + 1;
  const dice: Dice = { white: [die(), die()], red: die(), yellow: die(), green: die(), blue: die() };
  for (const colour of closed) dice[colour] = 0;
  return dice;
}

export function createFourRows(seed: number, _options: GameOptions = {}): FourRowsState {
  return {
    seed,
    phase: 'throw',
    // D3: at random, unless the first move says otherwise.
    turn: rngFor(seed, 'first').int(2) === 0 ? 'player' : 'computer',
    opened: false,
    throwNo: 0,
    dice: noDice(),
    sheets: { player: emptySheet(), computer: emptySheet() },
    closed: [],
    pending: {},
    threwAndCrossed: false,
    events: [],
    earlier: [],
  };
}

export const whiteSum = (dice: Dice): number => dice.white[0] + dice.white[1];

/** R4: the rows where a side may cross off the white sum. */
export function whiteOptions(sheet: Sheet, closed: readonly Colour[], dice: Dice): Colour[] {
  const sum = whiteSum(dice);
  return COLOURS.filter((colour) => canCross(sheet, closed, colour, sum));
}

export interface Sum {
  colour: Colour;
  /** The white die used, 0 or 1. */
  white: 0 | 1;
  number: number;
}

/** R5: every white die with every coloured die still in the game. */
export function colourSums(dice: Dice, closed: readonly Colour[]): Sum[] {
  return COLOURS.filter((colour) => !closed.includes(colour) && dice[colour] > 0).flatMap((colour) =>
    ([0, 1] as const).map((white) => ({ colour, white, number: dice.white[white] + dice[colour] })),
  );
}

/** What the thrower may cross off in step 2, each number once. */
export function colourOptions(sheet: Sheet, closed: readonly Colour[], dice: Dice): Sum[] {
  return colourSums(dice, closed).filter(
    (sum, i, all) => canCross(sheet, closed, sum.colour, sum.number) && all.findIndex((s) => s.colour === sum.colour && s.number === sum.number) === i,
  );
}

export const scoreOf = (state: FourRowsState, seat: Seat): number => scoreOfSheet(state.sheets[seat]);

/** D4: a tie goes to the player. */
export const winnerOf = (state: FourRowsState): Seat => (scoreOf(state, 'player') >= scoreOf(state, 'computer') ? 'player' : 'computer');

/** R9 */
export const gameEnds = (state: Pick<FourRowsState, 'closed' | 'sheets'>): boolean =>
  state.closed.length >= 2 || SEATS.some((seat) => state.sheets[seat].misses >= MAX_MISSES);

const refuse = (reason: string): Applied<FourRowsState> => ({ ok: false, reason });
const ok = (state: FourRowsState): Applied<FourRowsState> => ({ ok: true, state });

/** Rows newly closed by these crosses, in the order of the sheet. */
function closures(before: readonly Colour[], taken: readonly { colour: Colour; number: number }[]): Colour[] {
  return COLOURS.filter((colour) => !before.includes(colour) && taken.some((t) => t.colour === colour && t.number === lastNumber(colour)));
}

/** R7: close rows, taking their dice out of the game at once. */
function close(state: FourRowsState, colours: readonly Colour[]): FourRowsState {
  if (colours.length === 0) return state;
  const dice = { ...state.dice };
  for (const colour of colours) dice[colour] = 0;
  return {
    ...state,
    dice,
    closed: [...state.closed, ...colours],
    events: [...state.events, ...colours.map((colour) => ({ kind: 'close' as const, colour }))],
  };
}

/** Act on both sides' step 1 choices together (R8). */
function resolveWhite(state: FourRowsState): FourRowsState {
  const sum = whiteSum(state.dice);
  const sheets = { ...state.sheets };
  const events = [...state.events];
  const taken: { colour: Colour; number: number }[] = [];
  // The player first, so that the telling is in a steady order.
  for (const seat of SEATS) {
    const choice = state.pending[seat]!;
    if (choice === 'pass') {
      events.push({ kind: 'pass', seat, step: 1, stuck: whiteOptions(state.sheets[seat], state.closed, state.dice).length === 0 });
    } else {
      sheets[seat] = crossed(sheets[seat], choice, sum);
      events.push({ kind: 'cross', seat, step: 1, colour: choice, number: sum });
      taken.push({ colour: choice, number: sum });
    }
  }
  const next = close(
    { ...state, sheets, events, pending: {}, threwAndCrossed: state.pending[state.turn] !== 'pass', phase: 'colour' },
    closures(state.closed, taken),
  );
  // R9: two rows gone ends it here, with no step 2 and so no miss.
  return gameEnds(next) ? { ...next, phase: 'over' } : next;
}

export function applyFourRows(state: FourRowsState, move: Move): Applied<FourRowsState> {
  if (state.phase === 'over') return refuse('The game is over.');

  if (move === 'first:player' || move === 'first:computer') {
    if (state.opened || state.throwNo > 0) return refuse('The game has already begun.');
    return ok({ ...state, opened: true, turn: move === 'first:player' ? 'player' : 'computer' });
  }

  if (move === 'throw') {
    if (state.phase !== 'throw') return refuse('The dice have been thrown.');
    return ok({
      ...state,
      phase: 'white',
      throwNo: state.throwNo + 1,
      dice: thrownDice(state.seed, state.throwNo, state.closed),
      threwAndCrossed: false,
      events: [],
      earlier: state.events,
    });
  }

  const [kind, arg, value] = move.split(':');

  if ((kind === 'p' || kind === 'o') && (arg === 'pass' || (COLOURS as readonly string[]).includes(arg ?? ''))) {
    const seat: Seat = kind === 'p' ? 'player' : 'computer';
    if (state.phase !== 'white') return refuse(state.phase === 'throw' ? 'The dice haven’t been thrown yet.' : 'The white dice have been dealt with.');
    if (state.pending[seat] !== undefined) return refuse('That choice has been made.');
    const choice = arg as Choice;
    if (choice !== 'pass') {
      const reason = whyNot(state.sheets[seat], state.closed, choice, whiteSum(state.dice));
      if (reason) return refuse(reason);
    }
    const next = { ...state, pending: { ...state.pending, [seat]: choice } };
    return ok(next.pending.player !== undefined && next.pending.computer !== undefined ? resolveWhite(next) : next);
  }

  if (kind === 'c' && arg !== undefined) {
    if (state.phase !== 'colour') return refuse('It isn’t time for the coloured dice.');
    const seat = state.turn;
    let next = state;
    if (arg === 'pass') {
      const stuck = colourOptions(state.sheets[seat], state.closed, state.dice).length === 0;
      next = { ...state, events: [...state.events, { kind: 'pass', seat, step: 2, stuck }] };
      // R6: the thrower who crossed off nothing in either step marks a miss.
      if (!state.threwAndCrossed) {
        const sheet = state.sheets[seat];
        next = {
          ...next,
          sheets: { ...state.sheets, [seat]: { ...sheet, misses: sheet.misses + 1 } },
          events: [...next.events, { kind: 'miss', seat }],
        };
      }
    } else {
      const colour = arg as Colour;
      const number = Number(value);
      if (!(COLOURS as readonly string[]).includes(colour)) return refuse('That isn’t a move in Four Rows.');
      if (state.closed.includes(colour)) return refuse(`${COLOUR_NAMES[colour]} is closed.`);
      if (!colourSums(state.dice, state.closed).some((s) => s.colour === colour && s.number === number)) {
        return refuse(`The dice don’t make ${number} in ${COLOUR_NAMES[colour]}.`);
      }
      const reason = whyNot(state.sheets[seat], state.closed, colour, number);
      if (reason) return refuse(reason);
      next = close(
        {
          ...state,
          sheets: { ...state.sheets, [seat]: crossed(state.sheets[seat], colour, number) },
          events: [...state.events, { kind: 'cross', seat, step: 2, colour, number }],
        },
        closures(state.closed, [{ colour, number }]),
      );
    }
    return ok(gameEnds(next) ? { ...next, phase: 'over' } : { ...next, phase: 'throw', turn: other(seat), threwAndCrossed: false });
  }

  return refuse('That isn’t a move in Four Rows.');
}

export function legalFourRowsMoves(state: FourRowsState): Move[] {
  switch (state.phase) {
    case 'throw':
      return [...(!state.opened && state.throwNo === 0 ? ['first:player', 'first:computer'] : []), 'throw'];
    case 'white':
      return SEATS.filter((seat) => state.pending[seat] === undefined).flatMap((seat) => {
        const letter = seat === 'player' ? 'p' : 'o';
        return [...whiteOptions(state.sheets[seat], state.closed, state.dice).map((colour) => `${letter}:${colour}`), `${letter}:pass`];
      });
    case 'colour':
      return [...colourOptions(state.sheets[state.turn], state.closed, state.dice).map((s) => `c:${s.colour}:${s.number}`), 'c:pass'];
    default:
      return [];
  }
}

export const fourrowsEngine: Engine<FourRowsState> = {
  id: 'fourrows',
  version: 1,
  create: createFourRows,
  apply: applyFourRows,
  legalMoves: legalFourRowsMoves,
  outcome: (state) => (state.phase === 'over' ? { won: winnerOf(state) === 'player' } : null),
};
