// Making a Euchre position from a few strings, for tests.
import { euchreEngine, SEATS, seatAfter } from '../../src/games/euchre/engine/euchre';
import type { EuchreState, Seat } from '../../src/games/euchre/engine/euchre';

export const cards = (text: string): string[] => text.split(' ').filter(Boolean);

export interface Given {
  dealer?: Seat;
  turn?: Seat;
  phase?: EuchreState['phase'];
  /** South, west, north, east. */
  hands?: [string, string, string, string];
  upcard?: string;
  trumps?: EuchreState['trumps'];
  maker?: Seat | null;
  alone?: boolean;
  /** Cards already in the trick, led by `leader`. */
  trick?: string;
  leader?: Seat;
  score?: [number, number];
}

export function position(given: Given): EuchreState {
  const base = euchreEngine.create(1, {});
  const maker = given.maker ?? null;
  const alone = given.alone ?? false;
  const leader = given.leader ?? 0;
  let seat: Seat = leader;
  const trick = cards(given.trick ?? '').map((card) => {
    const play = { seat, card };
    seat = seatAfter({ maker, alone }, seat);
    return play;
  });
  return {
    ...base,
    dealer: given.dealer ?? 3,
    phase: given.phase ?? 'play',
    turn: given.turn ?? seat,
    hands: given.hands ? given.hands.map(cards) : base.hands,
    upcard: given.upcard ?? base.upcard,
    trumps: given.trumps ?? null,
    maker,
    alone,
    leader,
    trick,
    score: given.score ?? [0, 0],
  };
}

/** Make moves one after another; a refusal fails the test with its reason. */
export function play(state: EuchreState, ...moves: string[]): EuchreState {
  return moves.reduce((now, move) => {
    const applied = euchreEngine.apply(now, move);
    if (!applied.ok) throw new Error(`${move}: ${applied.reason}`);
    return applied.state;
  }, state);
}

/** "south:AH" for whoever's turn it is. */
export const turnMove = (state: EuchreState, word: string): string => `${SEATS[state.turn]}:${word}`;
