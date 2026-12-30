// Yacht against one computer player (the dice rules, section 1). Pure.
//
// Moves:
//   first:player, first:computer   who goes first (D3), only before anything else
//   throw                          throw every die that isn't kept (Y2)
//   keep:0 ... keep:4              keep that die, or let it go again
//   fill:<box>                     put the dice in a box and end the turn (Y3)
// Whose turn it is belongs to the state, so moves name no seat.
import type { Applied, Engine, GameOptions, Move } from '../../../engine/engine';
import { rngFor } from '../../../engine/rng';
import { allSame, bonusFor, BOX_NAMES, BOXES, emptyCard, isAnotherYacht, isFull, openScores, totalOf } from './score';
import type { Box, Card } from './score';

export type Seat = 'player' | 'computer';
export const other = (seat: Seat): Seat => (seat === 'player' ? 'computer' : 'player');

export interface Filled {
  seat: Seat;
  box: number;
  points: number;
  /** An extra Yacht's 100 came with it. */
  bonus: boolean;
}

export interface YachtState {
  seed: number;
  phase: 'turn' | 'over';
  turn: Seat;
  /** Set once who goes first has been settled by a move. */
  opened: boolean;
  /** Empty until the first throw of the game. Between turns, the dice as last thrown. */
  dice: number[];
  kept: boolean[];
  /** Throws made this turn, 0 to 3. */
  throws: number;
  /** Throws made in the whole game: D2. */
  throwNo: number;
  cards: Record<Seat, Card>;
  /** Extra Yacht bonuses of 100 won (Y6). */
  extras: Record<Seat, number>;
  /** Yachts each side has ended a turn with. */
  yachts: Record<Seat, number>;
  last: Filled | null;
}

/** D2: a throw is fixed by the game's seed and its number. Each die's place keeps its own value, kept or not. */
export function thrownDice(seed: number, throwNo: number): number[] {
  const rng = rngFor(seed, 'throw', throwNo);
  return [0, 1, 2, 3, 4].map(() => rng.int(6) + 1);
}

export function createYacht(seed: number, _options: GameOptions = {}): YachtState {
  return {
    seed,
    phase: 'turn',
    // D3: at random, unless the first move says otherwise.
    turn: rngFor(seed, 'first').int(2) === 0 ? 'player' : 'computer',
    opened: false,
    dice: [],
    kept: [false, false, false, false, false],
    throws: 0,
    throwNo: 0,
    cards: { player: emptyCard(), computer: emptyCard() },
    extras: { player: 0, computer: 0 },
    yachts: { player: 0, computer: 0 },
    last: null,
  };
}

export const scoreOf = (state: YachtState, seat: Seat): number => totalOf(state.cards[seat], state.extras[seat]);

/** Y7 and D4: the higher total wins, and a tie goes to the player. */
export const winnerOf = (state: YachtState): Seat => (scoreOf(state, 'player') >= scoreOf(state, 'computer') ? 'player' : 'computer');

/** What the player or computer may fill now. */
export const choicesFor = (state: YachtState): { box: number; points: number }[] =>
  state.phase === 'turn' && state.throws > 0 ? openScores(state.cards[state.turn], state.dice) : [];

const refuse = (reason: string): Applied<YachtState> => ({ ok: false, reason });
const ok = (state: YachtState): Applied<YachtState> => ({ ok: true, state });

/** Why a box can't be taken with these dice. */
function whyNotBox(state: YachtState, box: number): string {
  const card = state.cards[state.turn];
  if (card[box] !== null) return `${BOX_NAMES[BOXES[box]!]} is already filled.`;
  if (isAnotherYacht(card, state.dice)) {
    const own = BOXES[state.dice[0]! - 1]!;
    if (card[state.dice[0]! - 1] === null) return `Another Yacht: it has to go in ${BOX_NAMES[own]}.`;
    return 'Another Yacht: fill one of the lower boxes.';
  }
  return 'That box can’t be filled now.';
}

export function applyYacht(state: YachtState, move: Move): Applied<YachtState> {
  if (state.phase === 'over') return refuse('The game is over.');

  if (move === 'first:player' || move === 'first:computer') {
    if (state.opened || state.throwNo > 0) return refuse('The game has already begun.');
    return ok({ ...state, opened: true, turn: move === 'first:player' ? 'player' : 'computer' });
  }

  if (move === 'throw') {
    if (state.throws >= 3) return refuse('No throws left. Choose a box.');
    if (state.throws > 0 && state.kept.every(Boolean)) return refuse('Every die is kept. Let one go to throw it, or choose a box.');
    const fresh = thrownDice(state.seed, state.throwNo);
    const dice = fresh.map((value, i) => (state.throws > 0 && state.kept[i] ? state.dice[i]! : value));
    return ok({ ...state, dice, throws: state.throws + 1, throwNo: state.throwNo + 1 });
  }

  const [kind, arg] = move.split(':');
  if (kind === 'keep' && arg !== undefined && /^[0-4]$/.test(arg)) {
    if (state.throws === 0) return refuse('Throw the dice first.');
    if (state.throws >= 3) return refuse('No throws left. Choose a box.');
    const kept = [...state.kept];
    kept[Number(arg)] = !kept[Number(arg)];
    return ok({ ...state, kept });
  }

  if (kind === 'fill') {
    const box = BOXES.indexOf(arg as Box);
    if (box < 0) return refuse('There is no such box.');
    if (state.throws === 0) return refuse('Throw the dice first.');
    const choice = choicesFor(state).find((c) => c.box === box);
    if (!choice) return refuse(whyNotBox(state, box));
    const seat = state.turn;
    const card = [...state.cards[seat]];
    const bonus = bonusFor(state.cards[seat], state.dice);
    card[box] = choice.points;
    const cards = { ...state.cards, [seat]: card };
    const next: YachtState = {
      ...state,
      cards,
      extras: bonus ? { ...state.extras, [seat]: state.extras[seat] + 1 } : state.extras,
      yachts: allSame(state.dice) ? { ...state.yachts, [seat]: state.yachts[seat] + 1 } : state.yachts,
      kept: [false, false, false, false, false],
      throws: 0,
      last: { seat, box, points: choice.points, bonus },
    };
    const turn = isFull(cards[other(seat)]) ? seat : other(seat);
    const over = isFull(cards.player) && isFull(cards.computer);
    return ok({ ...next, turn: over ? seat : turn, phase: over ? 'over' : 'turn' });
  }

  return refuse('That isn’t a move in Yacht.');
}

export function legalYachtMoves(state: YachtState): Move[] {
  if (state.phase === 'over') return [];
  const moves: Move[] = [];
  if (!state.opened && state.throwNo === 0) moves.push('first:player', 'first:computer');
  if (state.throws < 3 && !(state.throws > 0 && state.kept.every(Boolean))) moves.push('throw');
  if (state.throws > 0 && state.throws < 3) moves.push('keep:0', 'keep:1', 'keep:2', 'keep:3', 'keep:4');
  moves.push(...choicesFor(state).map(({ box }) => `fill:${BOXES[box]}`));
  return moves;
}

export const yachtEngine: Engine<YachtState> = {
  id: 'yacht',
  version: 1,
  create: createYacht,
  apply: applyYacht,
  legalMoves: legalYachtMoves,
  outcome: (state) => (state.phase === 'over' ? { won: winnerOf(state) === 'player' } : null),
};
